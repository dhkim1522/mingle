import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { leaveDurationSql, movedSql, replacedLeaveSql } from './business-leave'
import { leaveTypeNameSql } from './business-ledger'
import { activeMembers, approvalRules, visiblePolicies } from './business-policy'
import { type Access, audit, check, emit, fail, notify, ok, one, page, tag } from './core'

export type Approval = Schema['Approval']
type Delegation = Schema['Delegation']
type DocumentRow = { document: Omit<Approval, 'etag'>; delegated: string[] }

// A delegate can see a pending document only while a delegated step is actionable.
// A reference or author never obtains decision rights through a second relationship.
export const eligibleDelegate = `
  d.tenant_id=a.tenant_id AND d.grantor_id=s.approver_id AND s.state='active' AND a.state='pending'
  AND d.scope IN (a.kind,'all') AND NOT d.revoked AND d.from_time<=clock_timestamp() AND d.to_time>clock_timestamp()
  AND d.delegate_id<>a.author_id AND NOT d.delegate_id=ANY(a.reference_ids)
  AND EXISTS(SELECT 1 FROM business_policies bp WHERE bp.tenant_id=a.tenant_id AND bp.kind='approval'
       AND bp.version=a.policy_version AND bp.rules->'enabledModes' ? 'delegation')
  AND NOT EXISTS(SELECT 1 FROM approval_steps done WHERE done.tenant_id=a.tenant_id AND done.approval_id=a.id
       AND done.position=s.position AND (done.actual_actor_id=d.delegate_id OR done.approver_id=d.delegate_id))
`

const accessRows = `
  FROM approvals a
  JOIN LATERAL (
    SELECT ARRAY(SELECT s.id FROM approval_steps s JOIN delegations d ON d.grantor_id=s.approver_id
       WHERE s.tenant_id=a.tenant_id AND s.approval_id=a.id AND d.delegate_id=$3 AND ${eligibleDelegate}) AS delegated
  ) permitted ON true
  WHERE a.tenant_id=$1 AND ($4::text IS NULL OR a.id=$4)
    AND ($2::boolean OR a.author_id=$3 OR (a.state<>'draft' AND ($3=ANY(a.reference_ids)
       OR cardinality(permitted.delegated)>0 OR EXISTS(SELECT 1 FROM approval_steps actor
        WHERE actor.tenant_id=a.tenant_id AND actor.approval_id=a.id AND actor.approver_id=$3))))
`

/** Which of these documents and policy releases this person may open, each asked for in one go. */
export async function visibleBusiness(ctx: Access, approvals: string[], releases: string[]) {
  const seen = new Set<string>()
  if (approvals.length) {
    const { rows } = await ctx.db.query<{ id: string }>(
      `SELECT a.id ${accessRows} AND a.id=ANY($5::text[])`,
      [ctx.tenant, false, ctx.member, null, [...new Set(approvals)]],
    )
    for (const { id } of rows) seen.add(id)
  }
  if (releases.length) for (const id of await visiblePolicies(ctx, [...new Set(releases)])) seen.add(id)
  return seen
}

// Documents settled before the column existed have no time of submission.
const submittedAt = 'COALESCE(a.submitted_at,a.updated_at)'

// Only pass internal=true for the scoped owner or the result of a just-authorized transition.
async function documentRows(ctx: Access, id?: string, internal = false, memberId?: string) {
  const { rows } = await ctx.db.query<DocumentRow>(
    `SELECT permitted.delegated,jsonb_strip_nulls(jsonb_build_object(
       'id',a.id,'title',a.title,'authorId',a.author_id,'version',a.version,'kind',a.kind,'body',a.body,
       'amountKrw',a.amount_krw,'policyVersion',a.policy_version,'referenceIds',a.reference_ids,
       'attachmentIds',a.attachment_ids,'state',a.state,'submittedAt',CASE WHEN a.state<>'draft' THEN ${submittedAt} END,'form',a.form,'values',a.form_values,
       'closedReason',CASE WHEN a.state='systemClosed' THEN coalesce(a.closed_reason,'approverSuspended') END,
       'steps',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'order',s.position,'mode',s.mode,
             'approverId',s.approver_id,'actualActorId',s.actual_actor_id,'delegationId',s.delegation_id,
             'state',s.state,'reason',s.reason,'decidedAt',s.decided_at) ORDER BY s.position,s.id)
           FROM approval_steps s WHERE s.tenant_id=a.tenant_id AND s.approval_id=a.id),'[]'::jsonb),
       'leave',(SELECT jsonb_build_object('id',l.id,'approvalId',l.approval_id,'memberId',l.member_id,
          'duration',${leaveDurationSql},'minutesToDebit',l.minutes,'state',a.state,'reason',l.reason,'cancelledAt',l.cancelled_at,
          'leaveTypeName',${leaveTypeNameSql},'replaces',${replacedLeaveSql},'moved',${movedSql},
          'period',jsonb_build_object('leaveType',l.leave_type,'unit',l.unit,'workMode',l.work_mode,'startsAt',l.starts_at,'endsAt',l.ends_at))
          FROM leave_requests l WHERE l.tenant_id=a.tenant_id AND l.approval_id=a.id))) AS document
      ${accessRows}
       AND ($5::text IS NULL OR a.author_id=$5 OR $5=ANY(a.reference_ids) OR EXISTS(
         SELECT 1 FROM approval_steps actor WHERE actor.tenant_id=a.tenant_id AND actor.approval_id=a.id
          AND (actor.approver_id=$5 OR actor.actual_actor_id=$5)))
      ORDER BY CASE WHEN a.state='draft' THEN a.updated_at ELSE ${submittedAt} END DESC,a.id`,
    [ctx.tenant, internal, internal ? null : ctx.member, id, memberId],
  )
  return rows.map(({ document, delegated }) => ({
    item: { ...document, etag: tag(document.version) },
    delegated,
  }))
}

export async function getApproval(ctx: Access, id = ctx.params.id) {
  return (await documentRows(ctx, id))[0]?.item ?? fail(404, 'NOT_FOUND')
}

export async function ownerApprovals(ctx: Access, id?: string) {
  const rows = await documentRows(ctx, id, true, ctx.query.memberId)
  return rows.map(({ item }) => ({ id: item.id, etag: item.etag, value: item }))
}

export async function listApprovals(ctx: Access) {
  const rows = await documentRows(ctx)
  const selected = rows.filter(({ item, delegated }) => {
    const authored = item.authorId === ctx.member
    switch (ctx.query.box) {
      case 'drafts':
        return authored && item.state === 'draft'
      case 'sent':
        return authored && item.state !== 'draft'
      case 'reference':
        return item.referenceIds.includes(ctx.member)
      case 'inbox':
        return (
          item.state === 'pending' &&
          item.steps.some(
            (step) =>
              step.state === 'active' && (step.approverId === ctx.member || delegated.includes(step.id)),
          )
        )
      case 'history':
        // What I answered, and what ended before my turn. Documents I wrote or only read have their own box.
        return item.steps.some(
          (step) =>
            step.actualActorId === ctx.member || (item.state !== 'pending' && step.approverId === ctx.member),
        )
      default:
        return false
    }
  })
  const { approver } = await one<{ approver: boolean }>(
    ctx.db,
    `SELECT EXISTS(SELECT 1 FROM approval_steps WHERE tenant_id=$1 AND approver_id=$2)
         OR EXISTS(SELECT 1 FROM delegations WHERE tenant_id=$1 AND delegate_id=$2) AS approver`,
    [ctx.tenant, ctx.member],
  )
  const items = selected.map((row) => row.item)
  return ok({ ...page(ctx, items), approver })
}

export function editable(ctx: Access, doc: Approval) {
  if (doc.authorId !== ctx.member) fail(403, 'FORBIDDEN')
  if (doc.state !== 'draft') fail(409, 'NOT_DRAFT')
}

export async function approvalFile(ctx: Access, approvalId: string, attachId?: string) {
  const doc = await getApproval(ctx, approvalId)
  if (ctx.op === 'upload' || attachId) editable(ctx, doc)
  if (!attachId) return
  const result = await ctx.db.query(
    `UPDATE approvals a SET attachment_ids=array_append(attachment_ids,$3),version=version+1,updated_at=clock_timestamp()
       WHERE a.tenant_id=$1 AND a.id=$2 AND a.state='draft' AND NOT $3=ANY(a.attachment_ids)
         AND EXISTS(SELECT 1 FROM attachments f WHERE f.tenant_id=a.tenant_id AND f.approval_id=a.id AND f.id=$3
                     AND f.uploaded_by=$4 AND f.state='clean')`,
    [ctx.tenant, approvalId, attachId, ctx.member],
  )
  if (!result.rowCount) fail(409, 'FILE_BLOCKED')
}

export async function authorizeStep(ctx: Access, doc: Approval, step: Schema['Step'], delegationId?: string) {
  if (ctx.member === doc.authorId || doc.referenceIds.includes(ctx.member)) fail(403, 'FORBIDDEN')
  if (step.approverId === ctx.member && !delegationId) return
  if (!delegationId) fail(403, 'FORBIDDEN')
  const result = await ctx.db.query(
    `SELECT 1 FROM approvals a JOIN approval_steps s ON s.tenant_id=a.tenant_id AND s.approval_id=a.id
       JOIN delegations d ON d.tenant_id=s.tenant_id AND d.grantor_id=s.approver_id
      WHERE a.tenant_id=$1 AND a.id=$2 AND s.id=$3 AND d.id=$4 AND d.delegate_id=$5 AND ${eligibleDelegate}`,
    [ctx.tenant, doc.id, step.id, delegationId, ctx.member],
  )
  if (!result.rowCount) fail(403, 'DELEGATION_EXPIRED')
}

/**
 * Tells everybody whose turn it is now, and once it is over how it ended. The author and those in reference hear
 * nothing of the steps between, and nobody hears of what they just did themselves. `asked` are the steps that
 * were already waiting before, `told` the members another notice of the same decision already reaches.
 */
export async function notifyApproval(
  ctx: Access,
  docId: string,
  { asked, told = [] }: { asked?: string[]; told?: string[] } = {},
) {
  const doc = (await documentRows(ctx, docId, true))[0].item
  const { rows } = await ctx.db.query<{ step: string; delegate: string }>(
    `SELECT s.id AS step,d.delegate_id AS delegate FROM approvals a
       JOIN approval_steps s ON s.tenant_id=a.tenant_id AND s.approval_id=a.id
       JOIN delegations d ON d.tenant_id=s.tenant_id AND d.grantor_id=s.approver_id
      WHERE a.tenant_id=$1 AND a.id=$2 AND ${eligibleDelegate}`,
    [ctx.tenant, docId],
  )
  const pending = doc.state === 'pending'
  const active = doc.steps.filter((step) => step.state === 'active')
  const deciding = (steps: Schema['Step'][]) => [
    ...steps.map((step) => step.approverId),
    ...rows.filter((row) => steps.some((step) => step.id === row.step)).map((row) => row.delegate),
  ]
  const turn = pending ? deciding(active.filter((step) => !asked?.includes(step.id))) : []
  const others = pending
    ? asked
      ? []
      : doc.referenceIds
    : [doc.authorId, ...doc.referenceIds, ...doc.steps.map((step) => step.approverId)]
  // What the system closed is news to everybody, also to whoever caused it with something else.
  const own = doc.closedReason ? [] : [ctx.member]
  const recipients = new Set([...turn, ...others].filter((member) => ![...told, ...own].includes(member)))
  await notify(
    ctx,
    'approval',
    docId,
    [...recipients],
    doc.kind === 'leave' && !pending ? 'attendance' : 'approvalResult',
    turn,
    'approvalRequest',
  )
  // The open screens of the others follow without a notice.
  const watching = new Set([ctx.member, doc.authorId, ...doc.referenceIds, ...deciding(active)])
  for (const memberId of watching)
    if (memberId && !recipients.has(memberId) && !told.includes(memberId))
      await emit(ctx, 'approval.changed', randomUUID(), 1, { memberId })
  return doc
}

export async function delegations(ctx: Access, id?: string, owner = false) {
  const { rows } = await ctx.db.query<
    Omit<Delegation, 'etag' | 'fromTime' | 'toTime'> & { fromTime: Date; toTime: Date }
  >(
    `SELECT id,version,grantor_id AS "grantorId",delegate_id AS "delegateId",from_time AS "fromTime",
        to_time AS "toTime",scope,revoked FROM delegations
      WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) AND ($3::text IS NULL OR grantor_id=$3 OR delegate_id=$3)
      ORDER BY from_time DESC,id`,
    [ctx.tenant, id, owner ? ctx.query.memberId : ctx.member],
  )
  return rows.map(
    (row): Delegation => ({
      ...row,
      etag: tag(row.version),
      fromTime: row.fromTime.toISOString(),
      toTime: row.toTime.toISOString(),
    }),
  )
}

export async function getDelegation(ctx: Access, id: string) {
  return (await delegations(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
}

export async function createDelegation(ctx: Access) {
  const input = ctx.body as Schema['DelegationInput']
  const policy = await approvalRules(ctx)
  if (!policy?.rules.enabledModes.includes('delegation')) fail(409, 'POLICY_REQUIRED')
  if (
    ctx.member === input.delegateId ||
    !(await activeMembers(ctx, [input.delegateId])) ||
    !(Date.parse(input.fromTime) < Date.parse(input.toTime)) ||
    Date.parse(input.toTime) <= Date.now()
  )
    fail(422, 'INVALID_INPUT')
  const conflict = await ctx.db.query(
    `SELECT 1 FROM delegations WHERE tenant_id=$1 AND grantor_id=$2 AND NOT revoked
       AND (scope='all' OR $3='all' OR scope=$3) AND from_time<$5 AND to_time>$4 LIMIT 1`,
    [ctx.tenant, ctx.member, input.scope, input.fromTime, input.toTime],
  )
  if (conflict.rowCount) fail(409, 'DELEGATION_OVERLAP')
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO delegations(tenant_id,grantor_id,delegate_id,scope,from_time,to_time)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [ctx.tenant, ctx.member, input.delegateId, input.scope, input.fromTime, input.toTime],
  )
  await audit(ctx, 'created', 'delegations', id)
  await emit(ctx, 'approval.changed', id, 1, { memberId: input.delegateId })
  return ok(await getDelegation(ctx, id), 201)
}

export async function revokeDelegation(ctx: Access) {
  const item = await getDelegation(ctx, ctx.params.id)
  if (item.grantorId !== ctx.member) fail(403, 'FORBIDDEN')
  check(ctx, item.version)
  if (item.revoked) fail(409, 'CONFLICT')
  await ctx.db.query('UPDATE delegations SET revoked=true,version=version+1 WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    item.id,
  ])
  await audit(ctx, 'revoked', 'delegations', item.id)
  await emit(ctx, 'approval.changed', item.id, item.version + 1, { memberId: item.delegateId })
  return ok(await getDelegation(ctx, item.id))
}
