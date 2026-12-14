import type { Schema } from '@mingle/contracts'
import { canSeeBusinessNotice } from './business'
import { type Access, fail, ok, page, tag } from './core'
import { canSeeCorrection } from './staff'

type Alert = Schema['Notification']
type Row = Alert & { detail: Partial<Alert> }

// Resolve destinations from the live records. A notice never stores a copy of
// a private message, and its id alone is not a capability to open that item.
async function list(ctx: Access, owner = false, id?: string) {
  const { rows } = await ctx.db.query<Row>(
    `SELECT n.id,n.kind,n.target_id AS "targetId",n.created_at AS "createdAt",n.read_at IS NOT NULL AS read,
        jsonb_strip_nulls(jsonb_build_object(
          'roomId',m.room_id,'seq',m.seq,'teamId',tm.team_id,
          'project',CASE WHEN p.id IS NOT NULL AND t.id IS NULL THEN true END,
          'subject',coalesce(t.title,p.name,CASE WHEN cancelled.id IS NOT NULL THEN '취소됨 · ' || e.title ELSE e.title END,team.name,a.title,
             CASE WHEN m.id IS NOT NULL THEN concat_ws(' · ',r.name,person.display_name) END)
        )) AS detail
      FROM notices n
      LEFT JOIN messages m ON n.kind='message' AND m.tenant_id=n.tenant_id AND m.id=n.target_id AND m.deleted_at IS NULL
      LEFT JOIN room_members rm ON rm.tenant_id=m.tenant_id AND rm.room_id=m.room_id
          AND rm.member_id=n.member_id AND m.seq>=rm.first_seq
      LEFT JOIN rooms r ON r.tenant_id=m.tenant_id AND r.id=m.room_id
      LEFT JOIN members person ON person.tenant_id=m.tenant_id AND person.id=m.sender_id
      LEFT JOIN tasks t ON n.kind='task' AND t.tenant_id=n.tenant_id AND t.id=n.target_id
      LEFT JOIN projects p ON n.kind='task' AND p.tenant_id=n.tenant_id AND p.id=n.target_id
      LEFT JOIN events e ON n.kind='calendar' AND e.tenant_id=n.tenant_id AND e.id=n.target_id
      LEFT JOIN audit cancelled ON cancelled.tenant_id=e.tenant_id AND cancelled.target_type='event'
        AND cancelled.target_id=e.id AND cancelled.action='cancelEvent' AND cancelled.result='allowed'
      LEFT JOIN teams team ON n.kind='calendar' AND team.tenant_id=n.tenant_id AND team.id=n.target_id
      LEFT JOIN team_members tm ON tm.tenant_id=n.tenant_id AND tm.member_id=n.member_id
          AND tm.team_id=coalesce(t.team_id,p.team_id,e.team_id,team.id)
      LEFT JOIN approvals a ON n.kind='approval' AND a.tenant_id=n.tenant_id AND a.id=n.target_id
      WHERE n.tenant_id=$1 AND ($2::text IS NULL OR n.member_id=$2) AND ($3::text IS NULL OR n.id=$3)
        AND ($4::boolean OR CASE
            WHEN n.kind='message' THEN rm.member_id IS NOT NULL
            WHEN n.kind IN ('task','calendar') THEN tm.member_id IS NOT NULL
            ELSE true END)
      ORDER BY n.created_at DESC,n.id`,
    [ctx.tenant, owner ? ctx.query.memberId : ctx.member, id, owner],
  )
  const visible: Alert[] = []
  const decisions = new Map<string, boolean>()
  for (const { detail, ...row } of rows) {
    if (owner) {
      visible.push(row)
      continue
    }
    const { kind, targetId } = row
    if (kind === 'approval' || kind === 'policy' || kind === 'correction') {
      const key = kind + ':' + targetId
      const allowed =
        decisions.get(key) ??
        (kind === 'correction'
          ? await canSeeCorrection(ctx, targetId)
          : await canSeeBusinessNotice(ctx, kind, targetId))
      decisions.set(key, allowed)
      if (!allowed) continue
    }
    visible.push({ ...row, ...detail })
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
