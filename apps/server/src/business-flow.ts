import { isDeepStrictEqual } from 'node:util'
import type { Schema } from '@mingle/contracts'
import { type Approval, authorizeStep, editable, getApproval, notifyApproval } from './business-documents'
import { forAuthor } from './business-form-routing'
import { cleanValues, formAmount, requireComplete, type Snapshot, snapshotFor } from './business-forms'
import { finalizeLeave, reviewLeave } from './business-leave'
import { activeMembers, approvalRules } from './business-policy'
import { clearRecovery, requireNoRecovery } from './business-recovery'
import { type Access, ApiFailure, audit, check, clean, fail, ok, one } from './core'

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

async function route(
  ctx: Access,
  doc: Approval,
): Promise<Schema['RoutePreview'] & { completionIds: string[] }> {
  const input = ctx.body as Schema['Submit']
  const policy = await approvalRules(ctx)
  if (!policy) fail(409, 'POLICY_REQUIRED')
  if (input.policyVersion !== policy.version) fail(409, 'POLICY_CHANGED')
  const { amountRoutes, enabledModes } = policy.rules
  const amount = doc.amountKrw
  const automatic = doc.kind === 'general' && amount !== undefined && enabledModes.includes('amountRoute')
  let stages = input.stages
  if (automatic) {
    const rule = amountRoutes.find(
      (r) => amount >= r.minKrw && (r.maxExclusiveKrw === null || amount < r.maxExclusiveKrw),
    )
    if (!rule || (stages && !isDeepStrictEqual(stages, rule.stages))) fail(422, 'INVALID_ROUTE')
    stages = rule.stages
  }
  const referenceIds = [...(input.referenceIds ?? [])]
  if (
    !stages?.length ||
    stages.some((s) => !enabledModes.includes(s.mode)) ||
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
  const form = await requireComplete(ctx, doc)
  const completionIds: string[] = []
  if (form?.routing) {
    const r = form.routing
    if (!automatic && !r.editable) {
      const [current] = await forAuthor(ctx, [form])
      const expected = current.approverIds.map((id) => ({ mode: 'sequential', approverIds: [id] }))
      if (!isDeepStrictEqual(stages, expected)) fail(422, 'INVALID_ROUTE')
    }
    const extra = r.everyone
      ? (
          await ctx.db.query<{ id: string }>(
            `SELECT m.id FROM members m JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id WHERE m.tenant_id=$1 AND m.status='active' AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL ORDER BY m.id`,
            [ctx.tenant],
          )
        ).rows.map((x) => x.id)
      : (input.shareIds ?? r.shared ?? [])
    if (input.shareIds && !r.editShare) fail(422, 'INVALID_ROUTE')
    const eligible = (id: string) => id !== doc.authorId && !approvers.includes(id)
    const immediate = r.after ? [] : extra.filter(eligible)
    if (r.everyone && !r.after) {
      for (const id of immediate) if (!referenceIds.includes(id)) referenceIds.push(id)
    }
    if (!enabledModes.includes('reference') && (referenceIds.length || r.everyone)) fail(422, 'INVALID_ROUTE')
    if (!r.editShare) {
      const allowed = new Set([...form.referenceIds, ...immediate])
      if (referenceIds.some((id) => !allowed.has(id))) fail(422, 'INVALID_ROUTE')
    }
    if (immediate.some((id) => !referenceIds.includes(id))) fail(422, 'INVALID_ROUTE')
    const later = new Set([...(r.receivers ?? []), ...(r.after ? extra : [])])
    for (const id of later) if (eligible(id) && !referenceIds.includes(id)) completionIds.push(id)
    if (completionIds.length && !enabledModes.includes('reference')) fail(422, 'INVALID_ROUTE')
    if (!(await activeMembers(ctx, completionIds))) fail(409, 'APPROVER_UNAVAILABLE')
  } else if (input.shareIds) fail(422, 'INVALID_ROUTE')
  return {
    completionIds,
    stages,
    referenceIds,
    policyVersion: policy.version,
    source: automatic ? 'policy' : 'author',
  }
}

export async function submit(ctx: Access) {
  const doc = await getApproval(ctx)
  editable(ctx, doc)
  check(ctx, doc.version)
  if (doc.kind === 'general') await requireNoRecovery(ctx, doc.id)
  const { completionIds, ...result } = await route(ctx, doc)
  if (ctx.op === 'previewApprovalRoute') return ok(result)
  await ctx.db.query(
    `UPDATE approvals SET state='pending',version=version+1,policy_version=$3,reference_ids=$4,completion_ids=$5,submitted_at=clock_timestamp(),
       updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, doc.id, result.policyVersion, result.referenceIds, completionIds],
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
) {
  if (state !== 'pending') {
    await ctx.db.query(
      `UPDATE approval_steps SET state='cancelled' WHERE tenant_id=$1 AND approval_id=$2 AND state IN ('waiting','active')`,
      [ctx.tenant, id],
    )
  }
  await ctx.db.query(
    `UPDATE approvals SET state=$3,closed_reason=$4,reference_ids=CASE WHEN $3='approved' THEN reference_ids||completion_ids ELSE reference_ids END,version=version+1,updated_at=clock_timestamp()
      WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, id, state, closedReason],
  )
  return notifyApproval(ctx, id)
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
        await notifyApproval(ctx, moved, told)
      }
      state = 'approved'
    }
  }
  await audit(ctx, reject ? 'rejected' : 'approved', 'approvalSteps', step.id, 'allowed', reason)
  return ok(await transition(ctx, doc.id, state))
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
