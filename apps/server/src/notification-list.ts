import type { Schema } from '@mingle/contracts'
import { visibleBusiness } from './business'
import type { Access } from './core'
import { openMailbox } from './mail-trash'
import { visibleCorrections } from './review-line'

type Alert = Schema['Notification']
type Row = Alert & { detail: Partial<Alert> }
type Entry = Pick<Alert, 'id' | 'kind' | 'targetId' | 'createdAt' | 'read'> & {
  roomId: string | null
  senderId: string | null
  seq: number | null
}

const columns = `n.id,n.kind,n.target_id AS "targetId",n.created_at AS "createdAt",n.read_at IS NOT NULL AS read`
// Everything that decides whether a notice may be seen. Both queries below read it, so they cannot disagree.
const live = `FROM notices n
      LEFT JOIN messages m ON n.kind='message' AND m.tenant_id=n.tenant_id AND m.id=n.target_id AND m.deleted_at IS NULL
      LEFT JOIN room_members rm ON rm.tenant_id=m.tenant_id AND rm.room_id=m.room_id
          AND rm.member_id=n.member_id AND m.seq>=rm.first_seq
      LEFT JOIN tasks t ON n.kind='task' AND t.tenant_id=n.tenant_id AND t.id=n.target_id
      LEFT JOIN projects p ON n.kind='task' AND p.tenant_id=n.tenant_id AND p.id=n.target_id
      LEFT JOIN events e ON n.kind='calendar' AND e.tenant_id=n.tenant_id AND e.id=n.target_id
      LEFT JOIN teams team ON n.kind='calendar' AND team.tenant_id=n.tenant_id AND team.id=n.target_id
      LEFT JOIN team_members tm ON tm.tenant_id=n.tenant_id AND tm.member_id=n.member_id
          AND tm.team_id=coalesce(t.team_id,p.team_id,e.team_id,team.id)`
const seen = `WHERE n.tenant_id=$1 AND ($2::text IS NULL OR n.member_id=$2) AND ($3::text[] IS NULL OR n.id=ANY($3))
        AND ($4::boolean OR n.category IS DISTINCT FROM 'due' OR
          (t.assignee_id=n.member_id AND t.status<>'done' AND t.due_on=n.reminder_date))
        AND ($4::boolean OR CASE
            WHEN n.kind='message' THEN rm.member_id IS NOT NULL
            WHEN n.kind IN ('task','calendar') THEN tm.member_id IS NOT NULL
            ELSE true END)
        AND (n.kind<>'mail' OR NOT $4::boolean AND $3::text[] IS NOT NULL AND EXISTS(SELECT 1 FROM mail_entries me
          WHERE me.tenant_id=n.tenant_id AND me.id=n.target_id AND me.member_id=n.member_id))
      ORDER BY n.created_at DESC,n.id`

// Corrections, approvals and policies follow rules that live outside this query.
async function permitted<T extends Pick<Alert, 'kind' | 'targetId'>>(ctx: Access, rows: T[]) {
  const targets = (kind: Alert['kind']) => rows.filter((row) => row.kind === kind).map((row) => row.targetId)
  const corrections = await visibleCorrections(ctx, targets('correction'))
  const business = await visibleBusiness(ctx, targets('approval'), targets('policy'))
  return rows.filter(({ kind, targetId }) =>
    kind === 'correction'
      ? corrections.has(targetId)
      : (kind !== 'approval' && kind !== 'policy') || business.has(targetId),
  )
}

/** Every notice this member may see, newest first, without the names and titles only a shown row needs. */
export async function entries(ctx: Access) {
  const { rows } = await ctx.db.query<Entry>(
    `SELECT ${columns},m.room_id AS "roomId",m.sender_id AS "senderId",m.seq ${live} ${seen}`,
    [ctx.tenant, ctx.member, null, false],
  )
  return permitted(ctx, rows)
}

/**
 * Notices of one sender in one room can carry the same minute.
 * Number them in delivery order without exposing any message content.
 */
export function bursts(rows: Entry[]) {
  const groups = new Map<string, Entry[]>()
  for (const row of rows) {
    if (row.kind !== 'message') continue
    const minute = Math.floor(new Date(row.createdAt).getTime() / 60000)
    const key = JSON.stringify([row.roomId, row.senderId, minute])
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  const found = new Map<string, NonNullable<Alert['burst']>>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    group.forEach(({ id }, i) => {
      found.set(id, { index: i + 1, count: group.length })
    })
  }
  return found
}

// Resolve destinations from the live records. A notice never stores a copy of
// a private message, and its id alone is not a capability to open that item.
// A mention removed by an edit reads as a plain new message; the stored flag
// only keeps that person from being called twice by the same message.
// Only the notice sent with the final decision names it, not the ones from earlier steps.
// The member who asked for a correction is only told its decision, and the reviewer only that it was asked for.
// A notice about a forgotten record names its day, and says so once a manager has filled it in.
// New mail is only pushed: its notice opens the mail by id and is never listed, because the mailbox counts it.
// Cancelled leave keeps its approved document, so the notice of the cancellation names no decision.
export async function list(ctx: Access, owner = false, ids?: string[]) {
  if (ids && !owner) await openMailbox(ctx.db, ctx.member)
  const { rows } = await ctx.db.query<Row & { category: Schema['NotificationCategory'] }>(
    `SELECT coalesce(n.category, CASE n.kind
          WHEN 'message' THEN r.kind WHEN 'approval' THEN 'approvalResult' WHEN 'task' THEN 'team'
          WHEN 'correction' THEN 'attendance' ELSE n.kind END) AS category,
        ${columns},
        jsonb_strip_nulls(jsonb_build_object(
          'roomId',m.room_id,'seq',m.seq,'teamId',tm.team_id,
          'mention',CASE WHEN n.mention AND m.id IS NOT NULL AND (m.mention_all OR EXISTS(SELECT 1 FROM message_mentions mm
              WHERE mm.tenant_id=m.tenant_id AND mm.message_id=m.id AND mm.member_id=n.member_id)) THEN true END,
          'project',CASE WHEN p.id IS NOT NULL AND t.id IS NULL THEN true END,
          'subject',coalesce(t.title,p.name,forgotten.subject,CASE WHEN cancelled.id IS NOT NULL THEN '취소됨 · ' || e.title ELSE e.title END,team.name,a.title,
             CASE WHEN m.id IS NOT NULL THEN concat_ws(' · ',r.name,person.display_name) END),
          'overtime',CASE WHEN c.kind='overtime' THEN true END,
          'result',CASE WHEN decided.display_name IS NOT NULL THEN a.state WHEN c.member_id=n.member_id THEN c.status END,
          'person',CASE WHEN n.category='approvalRequest' THEN author.display_name
             ELSE coalesce(decided.display_name,corrected.display_name) END
        )) AS detail
      ${live}
      LEFT JOIN rooms r ON r.tenant_id=m.tenant_id AND r.id=m.room_id
      LEFT JOIN members person ON person.tenant_id=m.tenant_id AND person.id=m.sender_id
      LEFT JOIN audit cancelled ON cancelled.tenant_id=e.tenant_id AND cancelled.target_type='event'
        AND cancelled.target_id=e.id AND cancelled.action='cancelEvent' AND cancelled.result='allowed'
      LEFT JOIN approvals a ON n.kind='approval' AND a.tenant_id=n.tenant_id AND a.id=n.target_id
      LEFT JOIN members author ON author.tenant_id=a.tenant_id AND author.id=a.author_id
      LEFT JOIN LATERAL (SELECT actor.display_name,s.decided_at FROM approval_steps s
          JOIN members actor ON actor.tenant_id=s.tenant_id AND actor.id=s.actual_actor_id
          WHERE s.tenant_id=a.tenant_id AND s.approval_id=a.id
          ORDER BY s.decided_at DESC,s.position DESC LIMIT 1) decided
        ON n.category IS DISTINCT FROM 'approvalRequest' AND a.state IN ('approved','rejected')
          AND n.created_at>=decided.decided_at AND NOT EXISTS(SELECT 1 FROM leave_requests l
            WHERE l.tenant_id=a.tenant_id AND l.approval_id=a.id AND l.cancelled_at<=n.created_at)
      LEFT JOIN staff_requests c ON n.kind='correction' AND c.tenant_id=n.tenant_id AND c.id=n.target_id
      LEFT JOIN members corrected ON corrected.tenant_id=c.tenant_id
        AND corrected.id=CASE WHEN c.member_id=n.member_id THEN c.decided_by ELSE c.member_id END
      LEFT JOIN LATERAL (
        SELECT to_char(day,'FMMM"월 "FMDD"일 "') || label || CASE WHEN settled<=n.created_at THEN ' 처리' ELSE '' END AS subject
        FROM (SELECT s.work_date AS day,'퇴근 누락' AS label,(SELECT x.decided_at FROM staff_corrections x
              WHERE x.tenant_id=s.tenant_id AND x.shift_id=s.id AND x.request_ref IS NULL ORDER BY x.decided_at LIMIT 1) AS settled
            FROM staff_shifts s WHERE s.tenant_id=n.tenant_id AND s.id=n.target_id AND s.member_id=n.member_id
          UNION ALL SELECT d.work_date,'출근 누락',d.resolved_at FROM staff_missing_days d
            WHERE d.tenant_id=n.tenant_id AND d.id=n.target_id AND d.member_id=n.member_id) gap
        ) forgotten ON n.kind='correction' AND c.id IS NULL
      ${seen}`,
    [ctx.tenant, owner ? ctx.query.memberId : ctx.member, ids, owner],
  )
  if (owner) return rows.map(({ detail: _, category: __, ...row }): Alert => row)
  return (await permitted(ctx, rows)).map(
    ({ detail, category, ...row }): Alert => ({ ...row, ...detail, category }),
  )
}
