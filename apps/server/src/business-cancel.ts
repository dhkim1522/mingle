import type { Schema } from '@mingle/contracts'
import { notifyApproval } from './business-documents'
import { transition } from './business-flow'
import { endLeave, leaveDurationSql, refreshAbsences } from './business-leave'
import { leaveTypeNameSql, managedMember } from './business-ledger'
import { type Access, audit, check, clean, empty, fail, ok, one, page, tag } from './core'
import { moveAutoEnds } from './overtime'

// Limit HR to scheduled absences. Never load the underlying document, its recipients
// or the applicant's reason for this list.
export async function scheduledLeaves(ctx: Access) {
  const member = await managedMember(ctx)
  const { rows } = await ctx.db.query<Omit<Schema['ScheduledLeave'], 'etag'> & { version: number }>(
    `SELECT l.id, ${leaveTypeNameSql} AS "leaveTypeName", a.version,
            l.minutes AS "minutesToDebit", ${leaveDurationSql} AS duration,
            jsonb_strip_nulls(jsonb_build_object(
              'unit',l.unit,'workMode',l.work_mode,'leaveType',l.leave_type,'startsAt',l.starts_at,'endsAt',l.ends_at
            )) AS period
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.member_id=$2 AND a.state='approved'
        AND l.cancelled_at IS NULL AND l.starts_at>statement_timestamp()
      ORDER BY l.starts_at,l.id`,
    [ctx.tenant, member],
  )
  await audit(ctx, 'listed', 'scheduledLeaves', member)
  return ok(
    page(
      ctx,
      rows.map(({ version, ...item }) => ({
        ...item,
        duration: item.duration ?? undefined,
        etag: tag(version),
      })),
    ),
  )
}

const target = (ctx: Access) => (ctx.op === 'cancelManagedLeave' ? managedMember(ctx, true) : ctx.member)

export async function replayCancel(ctx: Access, id: string) {
  const member = await target(ctx)
  await one(
    ctx.db,
    'SELECT 1 FROM leave_requests WHERE tenant_id=$1 AND member_id=$2 AND id=$3 AND cancelled_by=$4',
    [ctx.tenant, member, id, ctx.member],
  )
  return empty
}

export async function cancelLeave(ctx: Access) {
  const member = await target(ctx)
  const id = ctx.params.id
  const reason = clean((ctx.body as Schema['CancelLeave']).reason, 500)
  const current = await one<{
    version: number
    approvalId: string
    state: string
    minutes: number
    typeName: string
  }>(
    ctx.db,
    `SELECT a.state,a.version,l.approval_id AS "approvalId",l.minutes,${leaveTypeNameSql} AS "typeName"
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.member_id=$2 AND l.id=$3 FOR UPDATE OF l,a`,
    [ctx.tenant, member, id],
  )
  check(ctx, current.version)
  const code = 'LEAVE_NOT_CANCELLABLE'
  if (current.state !== 'approved') fail(409, code)
  await endLeave(ctx, member, { ...current, id }, { by: ctx.member, code, reason, entry: '휴가 취소' })
  // Without the approved leave there is nothing left to move.
  const { rows } = await ctx.db.query<{ id: string }>(
    `SELECT a.id FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.replaces_id=$2 AND a.state='pending'`,
    [ctx.tenant, id],
  )
  for (const change of rows) {
    await transition(ctx, change.id, 'systemClosed', 'leaveCancelled')
    await audit(ctx, 'systemClosed', 'approvals', change.id, 'allowed', 'leaveCancelled')
  }
  await moveAutoEnds(ctx, member)
  await refreshAbsences(ctx, member)
  await notifyApproval(ctx, current.approvalId)
  return empty
}
