import type { Schema } from '@mingle/contracts'
import { notifyApproval } from './business-documents'
import { leaveDurationSql, refreshAbsences } from './business-leave'
import { managedMember, reverseDebits } from './business-ledger'
import { type Access, audit, check, clean, emit, empty, fail, ok, one, page, tag } from './core'

// Limit HR to scheduled absences. Never load the underlying document, its recipients
// or the applicant's reason for this list.
export async function scheduledLeaves(ctx: Access) {
  const member = await managedMember(ctx)
  const { rows } = await ctx.db.query<Omit<Schema['ScheduledLeave'], 'etag'> & { version: number }>(
    `SELECT l.id, regexp_replace(a.title,' 신청$','') AS "leaveTypeName", a.version,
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
    approval_id: string
    state: string
    minutes: number
    type_name: string
  }>(
    ctx.db,
    `SELECT a.state,a.version,l.approval_id,l.minutes,regexp_replace(a.title,' 신청$','') AS type_name
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.member_id=$2 AND l.id=$3 FOR UPDATE OF l,a`,
    [ctx.tenant, member, id],
  )
  check(ctx, current.version)
  if (current.state !== 'approved') fail(409, 'LEAVE_NOT_CANCELLABLE')
  // The original decision remains approved. Change the document version so another
  // browser cannot apply an operation against the pre-cancellation view.
  const changed = await ctx.db.query(
    `UPDATE leave_requests SET cancelled_at=statement_timestamp(),cancelled_by=$4
      WHERE tenant_id=$1 AND member_id=$2 AND id=$3
        AND cancelled_at IS NULL AND starts_at>statement_timestamp()`,
    [ctx.tenant, member, id, ctx.member],
  )
  if (!changed.rowCount) fail(409, 'LEAVE_NOT_CANCELLABLE')
  await reverseDebits(ctx, member, id, current.minutes, current.type_name)
  await ctx.db.query(
    'UPDATE approvals SET version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, current.approval_id],
  )
  await audit(ctx, 'cancelled', 'leaves', id, 'allowed', reason)
  await emit(ctx, 'leave.changed', id, current.version + 1, { memberId: member })
  await refreshAbsences(ctx, member)
  await notifyApproval(ctx, current.approval_id)
  return empty
}
