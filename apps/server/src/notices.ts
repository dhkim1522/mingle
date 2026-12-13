import type { Schema } from '@mingle/contracts'
import { type Access, fail, ok, page, tag } from './core'
import { canSeeBusinessNotice } from './business'
import { canSeeCorrection } from './staff'

type Alert = Schema['Notification']
async function list(ctx: Access, owner = false, id?: string) {
  const { rows } = await ctx.db.query<Alert>(
    `SELECT n.id,n.kind,n.target_id AS "targetId",n.created_at AS "createdAt",n.read_at IS NOT NULL AS read
  FROM notices n WHERE n.tenant_id=$1 AND ($2::text IS NULL OR n.member_id=$2) AND ($3::text IS NULL OR n.id=$3)
  AND ($4::boolean OR CASE WHEN kind='message' THEN EXISTS(
  SELECT 1 FROM messages m JOIN room_members r ON r.tenant_id=m.tenant_id AND r.room_id=m.room_id
  WHERE m.tenant_id=n.tenant_id AND m.id=n.target_id AND r.member_id=n.member_id AND m.seq>=r.first_seq AND m.deleted_at IS NULL)
  WHEN kind IN ('task','calendar') THEN EXISTS(SELECT 1 FROM team_members tm WHERE tm.tenant_id=n.tenant_id AND tm.member_id=n.member_id AND
   tm.team_id IN (SELECT team_id FROM tasks WHERE tenant_id=n.tenant_id AND id=n.target_id UNION ALL
    SELECT team_id FROM events WHERE tenant_id=n.tenant_id AND id=n.target_id UNION ALL
    SELECT team_id FROM projects WHERE tenant_id=n.tenant_id AND id=n.target_id)) ELSE true END)
  ORDER BY n.created_at DESC,n.id`,
    [ctx.tenant, owner ? ctx.query.memberId : ctx.member, id, owner],
  )
  if (owner) return rows
  const visible: Alert[] = []
  for (const row of rows) {
    if (row.kind === 'approval' || row.kind === 'policy') {
      if (!(await canSeeBusinessNotice(ctx, row.kind, row.targetId))) continue
    }
    if (row.kind === 'correction' && !(await canSeeCorrection(ctx, row.targetId))) continue
    visible.push(row)
  }
  return visible
}

export async function noticeRows(ctx: Access, id?: string) {
  return (await list(ctx, true, id)).map((value) => ({ id: value.id, etag: tag(value.read ? 2 : 1), value }))
}
export async function notices(ctx: Access) {
  if (ctx.op === 'listNotifications') return ok(page(ctx, await list(ctx)))
  const note = (await list(ctx, false, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
  await ctx.db.query(
    'UPDATE notices SET read_at=coalesce(read_at,now()) WHERE tenant_id=$1 AND member_id=$2 AND id=$3',
    [ctx.tenant, ctx.member, note.id],
  )
  return ok({ ...note, read: true })
}
