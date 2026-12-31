import type { Schema } from '@mingle/contracts'
import type { PoolClient } from 'pg'
import { type Access, fail, type Login, ok } from './core'
import { openMailbox } from './mail-trash'
import { list } from './notification-list'
import { quietAt } from './notification-options'
import { roomName } from './work-chat'

type Delivery = {
  member: string
  device: string
  notice: string
  sid: string
  auth: Login
  roles: Schema['Roles']
  registration: Schema['PushRegistration']
  options: Omit<Schema['NotificationOptions'], 'pushTypes'>
  zone: string
  created: Date
  expires: Date
  attempts: number
}

// Use the same live authorization path before sending a wake-up and when
// resolving it. The push service never receives sender names or text.
export async function delivery(db: PoolClient, tenant: string, id: string, viewer?: Access) {
  await openMailbox(db, viewer?.member ?? '*')
  const {
    rows: [item],
  } = await db.query<Delivery>(
    `SELECT q.member_id AS member,q.device_id AS device,q.notice_id AS notice,q.attempts,q.expires_at AS expires,
           s.session_digest AS sid,s.registration,d.options,to_jsonb(l) AS auth,m.roles,t.time_zone AS zone,n.created_at AS created
      FROM push_deliveries q
      JOIN push_subscriptions s USING(tenant_id,member_id,device_id)
      JOIN notification_devices d USING(tenant_id,member_id,device_id)
      JOIN notification_preferences p USING(tenant_id,member_id)
      JOIN sessions l ON l.digest=s.session_digest AND l.tenant_id=q.tenant_id AND l.member_id=q.member_id
      JOIN tenants t ON t.id=q.tenant_id
      JOIN members m ON m.tenant_id=q.tenant_id AND m.id=q.member_id AND m.account_id=l.account_id
      JOIN accounts a ON a.id=m.account_id AND a.company_id=q.tenant_id
      JOIN notices n ON n.tenant_id=q.tenant_id AND n.id=q.notice_id AND n.member_id=q.member_id
      WHERE q.tenant_id=$1 AND q.id=$2 AND q.expires_at>clock_timestamp() AND q.attempts>0
        AND ($3::text IS NULL OR (s.session_digest=$3 AND q.member_id=$4))
        AND n.read_at IS NULL AND (n.category=ANY(d.enabled_types) AND NOT n.category=ANY(p.muted)
          OR n.mention AND EXISTS(SELECT 1 FROM messages msg WHERE msg.tenant_id=n.tenant_id AND msg.id=n.target_id
            AND (msg.mention_all OR EXISTS(SELECT 1 FROM message_mentions mm WHERE mm.tenant_id=msg.tenant_id
              AND mm.message_id=msg.id AND mm.member_id=n.member_id))))
        -- The room's own setting is read again at sending time: a plain message needs 'all',
        -- and a call by name stays silent once the room is off or the mention was edited away.
        AND (n.kind<>'message' OR EXISTS(SELECT 1 FROM messages msg JOIN room_members rm
          ON rm.tenant_id=msg.tenant_id AND rm.room_id=msg.room_id AND rm.member_id=n.member_id
          WHERE msg.tenant_id=n.tenant_id AND msg.id=n.target_id
            AND (rm.alerts='all' OR rm.alerts='mentions' AND n.mention AND (msg.mention_all OR EXISTS(
              SELECT 1 FROM message_mentions mm WHERE mm.tenant_id=msg.tenant_id AND mm.message_id=msg.id
                AND mm.member_id=n.member_id)))))
        AND t.state='active' AND m.status='active'
        AND l.permission_version=m.version AND l.managed AND l.surface='app' AND l.expires_at>clock_timestamp()
        AND l.idle_until>clock_timestamp() AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL
        AND (n.kind<>'message' OR EXISTS(SELECT 1 FROM messages msg JOIN room_members rm
          ON rm.tenant_id=msg.tenant_id AND rm.room_id=msg.room_id AND rm.member_id=n.member_id
          WHERE msg.tenant_id=n.tenant_id AND msg.id=n.target_id AND msg.seq>rm.read_seq))
        AND (n.category<>'assigned' OR EXISTS(SELECT 1 FROM tasks task WHERE task.tenant_id=n.tenant_id
          AND task.id=n.target_id AND task.assignee_id=n.member_id AND task.status<>'done'))
        AND (n.category<>'approvalRequest' OR EXISTS(SELECT 1 FROM approvals doc WHERE doc.tenant_id=n.tenant_id
          AND doc.id=n.target_id AND doc.state='pending'))
        AND (n.kind<>'mail' OR EXISTS(SELECT 1 FROM mail_entries e WHERE e.tenant_id=n.tenant_id
          AND e.id=n.target_id AND e.member_id=n.member_id AND e.folder='inbox' AND e.read_at IS NULL))`,
    [tenant, id, viewer?.sid, viewer?.member],
  )
  if (!item || quietAt(item.options, item.zone, item.created) || quietAt(item.options, item.zone, new Date()))
    return
  const ctx: Access = viewer ?? {
    tenant,
    db,
    member: item.member,
    sid: item.sid,
    roles: item.roles,
    auth: item.auth,
    op: 'getPushPreview',
    surface: 'app',
    params: { id },
    body: undefined,
    requestId: id,
    query: {},
    events: [],
    source: 'push',
  }
  const [note] = await list(ctx, false, [item.notice])
  if (!note || note.read) return
  return { item, note }
}

export async function getPushPreview(ctx: Access) {
  const entry = (await delivery(ctx.db, ctx.tenant, ctx.params.id, ctx)) ?? fail(404, 'NOT_FOUND')
  const text = (await pushText(ctx.db, ctx.tenant, entry)) ?? fail(404, 'NOT_FOUND')
  return ok({
    notificationId: entry.note.id,
    ...text,
    sound: entry.item.options.sound,
  } satisfies Schema['PushPreview'])
}

type Entry = NonNullable<Awaited<ReturnType<typeof delivery>>>
/** What the device may show. Nothing when the message was deleted in the meantime. */
export async function pushText(
  db: PoolClient,
  tenant: string,
  { item, note }: Entry,
  preview = item.options.preview,
) {
  const labels = {
    approval: '결재 알림이 도착했어요.',
    correction: '근태 알림이 도착했어요.',
    task: note.category === 'due' ? '내일 마감인 업무가 있어요.' : '업무 알림이 도착했어요.',
    message: '새 메시지가 도착했어요.',
    calendar: '일정이 변경됐어요.',
    policy: '정책 알림이 도착했어요.',
    mail: '새 메일이 도착했어요.',
  }
  let title = '밍글'
  let body = labels[note.kind]
  if (note.kind === 'message' && note.mention && preview === 'hidden')
    body = '회원님을 멘션한 메시지가 도착했어요.'
  if (note.kind === 'message' && preview !== 'hidden') {
    const {
      rows: [row],
    } = await db.query<{ sender: string; room: string; excerpt: string | null }>(
      // An unnamed group reads as it does in the list: the other participants.
      `SELECT m.display_name AS sender,${roomName('others.names')} AS room,
              CASE WHEN $3 THEN left(msg.body,80) END AS excerpt
        FROM messages msg JOIN members m ON m.tenant_id=msg.tenant_id AND m.id=msg.sender_id
        JOIN rooms r ON r.tenant_id=msg.tenant_id AND r.id=msg.room_id
        JOIN LATERAL (
          SELECT array_agg(pm.display_name ORDER BY pm.display_name, p.member_id)
                   FILTER (WHERE p.member_id IS DISTINCT FROM $4) AS names
            FROM room_members p JOIN members pm ON pm.tenant_id=p.tenant_id AND pm.id=p.member_id
           WHERE p.tenant_id=r.tenant_id AND p.room_id=r.id
        ) others ON true
        WHERE msg.tenant_id=$1 AND msg.id=$2 AND msg.deleted_at IS NULL`,
      [tenant, note.targetId, preview === 'full', item.member],
    )
    if (!row) return
    title = row.sender
    if (row.excerpt) body = row.excerpt
    // A call by name says who called, then the room and the start of the message.
    if (note.mention) {
      title = `${row.sender}님이 회원님을 멘션했어요`
      body = row.excerpt ? `${row.room}\n${row.excerpt}` : row.room
    }
  }
  return { title, body }
}
