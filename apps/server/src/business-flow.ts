import { isDeepStrictEqual } from 'node:util'
import type { Schema } from '@mingle/contracts'
import { type Approval, authorizeStep, editable, getApproval, notifyApproval } from './business-documents'
import {
  cleanValues,
  formAmount,
  leadStages,
  requireComplete,
  type Snapshot,
  snapshotFor,
} from './business-forms'
import { finalizeLeave, reviewLeave } from './business-leave'
import { activeMembers, approvalRules } from './business-policy'
import { clearRecovery, requireNoRecovery } from './business-recovery'
import { type Access, ApiFailure, audit, check, clean, fail, ok, one } from './core'
import { moveAutoEnds } from './overtime'

export async function draft(ctx: Access) {
  const { title, body, recoveryEtag, formId, formVersion, values } = ctx.body as Schema['Draft']
  let { amountKrw } = ctx.body as Schema['Draft']
  const heading = clean(title, 500)
  if (amountKrw !== undefined && !Number.isSafeInteger(amountKrw)) fail(422, 'INVALID_INPUT')
  if (formId ? formVersion === undefined : formVersion !== undefined || values) fail(422, 'INVALID_INPUT')
  // The snapshot must be the same active version the author used to enter the values.
  let form: Snapshot | undefined
  let entered: Schema['FormValues'] | undefined
  if (formId && formVersion !== undefined) {
    form = await snapshotFor(ctx, formId, formVersion)
    entered = await cleanValues(ctx, form.fields, values ?? {})
    amountKrw = formAmount(form.fields, entered)
  }
  const snapshot = form ? JSON.stringify(form) : null
  const filled = entered ? JSON.stringify(entered) : null
  if (ctx.op === 'createDraft') {
    if (recoveryEtag) await clearRecovery(ctx, 'new', recoveryEtag)
    const { id } = await one<{ id: string }>(
      ctx.db,
      `INSERT INTO approvals(tenant_id,author_id,kind,title,body,amount_krw,form_id,form,form_values)
       VALUES ($1,$2,'general',$3,$4,$5,$6,$7,$8) RETURNING id`,
      [ctx.tenant, ctx.member, heading, body, amountKrw, formId ?? null, snapshot, filled],
    )
    return ok(await getApproval(ctx, id), 201)
  }
  const current = await getApproval(ctx)
  editable(ctx, current)
  check(ctx, current.version)
  if (current.kind !== 'general') fail(409, 'CONFLICT')
  if (recoveryEtag) await clearRecovery(ctx, current.id, recoveryEtag)
  else await requireNoRecovery(ctx, current.id)
  await ctx.db.query(
    `UPDATE approvals SET title=$3,body=$4,amount_krw=$5,form_id=$6,form=$7,form_values=$8,version=version+1,
       updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, current.id, heading, body, amountKrw, formId ?? null, snapshot, filled],
  )
  return ok(await getApproval(ctx))
}

async function route(ctx: Access, doc: Approval): Promise<Schema['RoutePreview']> {
  const input = ctx.body as Schema['Submit']
  const policy = await approvalRules(ctx)
  if (!policy) fail(409, 'POLICY_REQUIRED')
  if (input.policyVersion !== policy.version) fail(409, 'POLICY_CHANGED')
  const { amountRoutes, enabledModes } = policy.rules
  const amount = doc.amountKrw
  const automatic = doc.kind === 'general' && amount !== undefined && enabledModes.includes('amountRoute')
  let stages = input.stages
  let fixed = false
  if (automatic) {
    const rule = amountRoutes.find(
      (r) => amount >= r.minKrw && (r.maxExclusiveKrw === null || amount < r.maxExclusiveKrw),
    )
    if (!rule) fail(422, 'INVALID_ROUTE')
    // Nobody approves their own document, so the others on the route do. One person left agrees with nobody.
    const others = rule.stages.flatMap((s): Schema['StageInput'][] => {
      const approverIds = s.approverIds.filter((id) => id !== doc.authorId)
      if (!approverIds.length) return []
      return [approverIds.length === 1 ? { mode: 'sequential', approverIds } : { ...s, approverIds }]
    })
    fixed = others.length > 0
    if (fixed) {
      if (stages && !isDeepStrictEqual(stages, others)) fail(422, 'INVALID_ROUTE')
      stages = others
    } else if (!stages && ctx.op === 'previewApprovalRoute')
      return { stages: [], referenceIds: [], policyVersion: policy.version, source: 'author' }
  }
  const leads = !automatic && enabledModes.includes('sequential') && (await leadStages(ctx, doc.form))
  if (leads) {
    // The author saw other approvers: someone changed post, or the request was altered.
    if (stages && !isDeepStrictEqual(stages, leads)) fail(409, 'ROUTE_CHANGED')
    stages = leads
  }
  const referenceIds = input.referenceIds ?? []
  if (
    !stages?.length ||
    (!fixed && stages.some((s) => !enabledModes.includes(s.mode))) ||
    (referenceIds.length && !enabledModes.includes('reference'))
  )
    fail(422, 'INVALID_ROUTE')
  const approvers = stages.flatMap((s) => s.approverIds)
  if (
    approvers.includes(doc.authorId) ||
    referenceIds.some((id) => id === doc.authorId || approvers.includes(id))
  )
    fail(422, 'INVALID_ROUTE')
  if (!(await activeMembers(ctx, [...approvers, ...referenceIds]))) fail(409, 'APPROVER_UNAVAILABLE')
  if (doc.leave) await reviewLeave(ctx, doc.leave, doc.attachmentIds.length)
  await requireComplete(ctx, doc)
  return {
    stages,
    referenceIds,
    policyVersion: policy.version,
    source: fixed ? 'policy' : leads ? 'lead' : 'author',
  }
}

export async function submit(ctx: Access) {
  const doc = await getApproval(ctx)
  editable(ctx, doc)
  check(ctx, doc.version)
  if (doc.kind === 'general') await requireNoRecovery(ctx, doc.id)
  const result = await route(ctx, doc)
  if (ctx.op === 'previewApprovalRoute') return ok(result)
  // Leads who can no longer be settled would otherwise file as people the author chose.
  const { source } = ctx.body as Schema['Submit']
  if (source && source !== result.source) fail(409, 'ROUTE_CHANGED')
  await ctx.db.query(
    `UPDATE approvals SET state='pending',version=version+1,policy_version=$3,reference_ids=$4,submitted_at=clock_timestamp(),
       updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, doc.id, result.policyVersion, result.referenceIds],
  )
  await ctx.db.query(
    `INSERT INTO approval_steps(tenant_id,approval_id,position,mode,approver_id,state)
     SELECT $1,$2,n,stage->>'mode',member,CASE WHEN n=1 THEN 'active' ELSE 'waiting' END
       FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS stages(stage,n)
       CROSS JOIN LATERAL jsonb_array_elements_text(stage->'approverIds') AS targets(member)`,
    [ctx.tenant, doc.id, JSON.stringify(result.stages)],
  )
  await audit(ctx, 'submitted', 'approvals', doc.id)
  return ok(await notifyApproval(ctx, doc.id))
}

export async function transition(
  ctx: Access,
  id: string,
  state: Schema['ApprovalState'],
  closedReason?: Approval['closedReason'],
  asked?: string[],
) {
  if (state !== 'pending') {
    await ctx.db.query(
      `UPDATE approval_steps SET state='cancelled' WHERE tenant_id=$1 AND approval_id=$2 AND state IN ('waiting','active')`,
      [ctx.tenant, id],
    )
  }
  await ctx.db.query(
    `UPDATE approvals SET state=$3,closed_reason=$4,version=version+1,updated_at=clock_timestamp()
      WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, id, state, closedReason],
  )
  return notifyApproval(ctx, id, { asked })
}

export async function withdraw(ctx: Access) {
  const doc = await getApproval(ctx)
  if (doc.authorId !== ctx.member) fail(403, 'FORBIDDEN')
  check(ctx, doc.version)
  if (doc.state !== 'pending' || doc.steps.some((step) => step.decidedAt)) fail(409, 'ALREADY_DECIDED')
  const result = await transition(ctx, doc.id, 'withdrawn')
  await audit(ctx, 'withdrawn', 'approvals', doc.id)
  return ok(result)
}

export async function decide(ctx: Access) {
  const doc = await getApproval(ctx)
  const choice = ctx.body as Schema['Decision']
  if (doc.authorId === ctx.member || doc.referenceIds.includes(ctx.member)) fail(403, 'FORBIDDEN')
  check(ctx, doc.version)
  const step = doc.steps.find((s) => s.id === choice.stepId)
  if (!step) fail(404, 'NOT_FOUND')
  if (doc.state !== 'pending' || step.state !== 'active') fail(409, 'ALREADY_DECIDED')
  await authorizeStep(ctx, doc, step, choice.delegationId)
  if (doc.steps.some((s) => s.order === step.order && s.actualActorId === ctx.member))
    fail(409, 'ALREADY_DECIDED')

  const reject = choice.decision === 'reject'
  const reason = reject ? clean(choice.reason, 2000) : undefined
  const change = await ctx.db.query(
    `UPDATE approval_steps SET state=$4,reason=$5,actual_actor_id=$6,delegation_id=$7,decided_at=clock_timestamp()
      WHERE tenant_id=$1 AND approval_id=$2 AND id=$3 AND state='active'`,
    [ctx.tenant, doc.id, step.id, reject ? 'rejected' : 'approved', reason, ctx.member, choice.delegationId],
  )
  if (!change.rowCount) fail(409, 'ALREADY_DECIDED')
  let state: Schema['ApprovalState'] = reject ? 'rejected' : 'pending'
  const others = doc.steps.some((s) => s.id !== step.id && s.state === 'active')
  if (!reject && !others) {
    const next = await ctx.db.query(
      `UPDATE approval_steps SET state='active' WHERE tenant_id=$1 AND approval_id=$2 AND position=$3 AND state='waiting'`,
      [ctx.tenant, doc.id, step.order + 1],
    )
    if (!next.rowCount) {
      const moved = doc.leave && (await finalizeLeave(ctx, doc.leave))
      if (moved) {
        // Whoever approved the earlier dates may not be in this route.
        const told = [doc.authorId, ...doc.referenceIds, ...doc.steps.map((s) => s.approverId)]
        await notifyApproval(ctx, moved, { told })
      }
      state = 'approved'
    }
  }
  await audit(ctx, reject ? 'rejected' : 'approved', 'approvalSteps', step.id, 'allowed', reason)
  const asked = doc.steps.filter((s) => s.state === 'active').map((s) => s.id)
  const decided = await transition(ctx, doc.id, state, undefined, asked)
  if (state === 'approved' && doc.leave) await moveAutoEnds(ctx, doc.authorId)
  return ok(decided)
}

// Deciding ends a delegate's access to the document, so a retry says it is decided instead of missing.
export async function replayDecision(ctx: Access, id: string) {
  try {
    return ok(await getApproval(ctx, id))
  } catch (error) {
    if (error instanceof ApiFailure && error.code === 'NOT_FOUND') fail(409, 'ALREADY_DECIDED')
    throw error
  }
}

// Called by membership administration in the same transaction as suspension.
export async function suspended(ctx: Access, memberId: string) {
  await ctx.db.query('DELETE FROM approval_recoveries WHERE tenant_id=$1 AND member_id=$2', [
    ctx.tenant,
    memberId,
  ])
  await ctx.db.query(
    `UPDATE delegations SET revoked=true,version=version+1 WHERE tenant_id=$1
       AND NOT revoked AND (grantor_id=$2 OR delegate_id=$2)`,
    [ctx.tenant, memberId],
  )
  const { rows } = await ctx.db.query<{ id: string }>(
    `SELECT a.id FROM approvals a WHERE a.tenant_id=$1 AND a.state='pending'
       AND EXISTS(SELECT 1 FROM approval_steps s WHERE s.tenant_id=a.tenant_id AND s.approval_id=a.id
         AND s.approver_id=$2 AND s.state IN ('waiting','active')) ORDER BY a.id FOR UPDATE`,
    [ctx.tenant, memberId],
  )
  for (const { id } of rows) {
    await transition(ctx, id, 'systemClosed', 'approverSuspended')
    await ctx.db.query(
      `INSERT INTO audit(tenant_id,actor_type,actor_id,action,target_type,target_id,reason,result,request_id)
       VALUES($1,'system','system','systemClosed','approvals',$2,'approverSuspended','allowed',$3)`,
      [ctx.tenant, id, ctx.requestId],
    )
  }
}
