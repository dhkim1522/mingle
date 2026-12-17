import type { Schema } from '@mingle/contracts'
import type { PoolClient } from 'pg'
import { type Access, type Context, clean, emit, fail, notify, seal, tag } from './core'
import { RoomInvitation } from './groups'

type RoomRow = Schema['Room'] & { version: number }
type Quote = NonNullable<Extract<Schema['Message'], { deleted: false }>['replyTo']>
type MessageRow = {
  client_message_id?: string
  reply_seq?: number | null
  quote?: Quote | null
  id: string
  room_id: string
  seq: number
  sender_id: string
  body: string | null
  file_ids?: string[]
  kind?: 'text' | 'invite' | 'notice' | 'leave' | 'rename'
  mention_ids?: string[] | null
  mention_all?: boolean
  created_at: Date
  edited_at?: Date | null
}

// Senders may correct their own text for a day after sending, even after it was read.
export const EDIT_WINDOW_HOURS = 24

export function messageValue(row: MessageRow): Schema['Message'] {
  if (row.body === null) return { deleted: true, seq: row.seq }
  return {
    id: row.id,
    roomId: row.room_id,
    seq: row.seq,
    senderId: row.sender_id,
    body: row.body,
    ...(row.reply_seq != null ? { replyTo: row.quote ?? null } : {}),
    ...(row.kind === 'leave' || row.kind === 'rename'
      ? { system: { kind: row.kind, actorId: row.sender_id } }
      : {}),
    ...(row.file_ids?.length ? { attachmentIds: row.file_ids } : {}),
    ...(row.mention_ids?.length ? { mentionIds: row.mention_ids } : {}),
    ...(row.mention_all ? { mentionAll: true } : {}),
    createdAt: row.created_at.toISOString(),
    ...(row.edited_at ? { editedAt: row.edited_at.toISOString() } : {}),
    deleted: false,
  }
}

export async function canReceive(db: PoolClient, tenant: string, member: string, roomId: string) {
  const result = await db.query(
    `SELECT 1 FROM room_members rm
       JOIN members m ON m.tenant_id=rm.tenant_id AND m.id=rm.member_id
      WHERE rm.tenant_id=$1 AND rm.member_id=$2 AND rm.room_id=$3 AND m.status='active' FOR SHARE OF rm,m`,
    [tenant, member, roomId],
  )
  return result.rowCount === 1
}

// Owner views have no personal read position and display both sides of a direct room.
// The name everyone sees for a room: its chosen name, else up to three other
// participants by name and '외 N명', else '참여자 없음'. Lists and push share it.
export const roomName = (names: string) =>
  `COALESCE(r.name, NULLIF(CASE WHEN cardinality(${names}) > 3
     THEN array_to_string(${names}[1:3], ', ') || ' 외 ' || (cardinality(${names}) - 3) || '명'
     ELSE array_to_string(${names}, ', ') END, ''), '참여자 없음')`

async function roomRows(ctx: Context, id?: string, owner = false) {
  // Project only the last visible row. Do not expand operator views, room
  // creation replies, attachments, or text from before this membership began.
  const preview =
    !owner && ctx.op === 'listRooms'
      ? `(SELECT CASE WHEN msg.deleted_at IS NOT NULL OR msg.body IS NULL
                  THEN json_build_object('deleted',true)
                  ELSE json_build_object('excerpt',left(msg.body,100),'at',msg.created_at) END
        FROM messages msg WHERE msg.tenant_id=r.tenant_id AND msg.room_id=r.id
          AND msg.seq=r.last_seq AND msg.seq>=me.first_seq) AS preview,`
      : ''
  const messageVersion =
    ctx.op === 'listRooms' ? '(r.last_seq::float8+r.message_edits) AS "messageVersion",' : ''
  const { rows } = await ctx.db.query<RoomRow>(
    `SELECT r.id, r.kind, r.version, ${messageVersion}
            ${roomName('participants.names')} AS name,
            r.name IS NOT NULL AS named, r.name_version AS "nameVersion",
            me.pinned_at IS NOT NULL AS pinned, COALESCE(me.alerts, 'all') AS alerts,
            ${preview} participants.ids AS "memberIds", r.last_seq AS "lastSeq",
            COALESCE(me.read_seq,0) AS "readSeq",
            (SELECT count(*)::int FROM messages m
              WHERE m.tenant_id=r.tenant_id AND m.room_id=r.id AND m.seq>me.read_seq
                AND m.seq>=me.first_seq AND m.sender_id<>me.member_id AND m.deleted_at IS NULL
                AND m.kind='text') AS "unreadCount",
            (EXISTS (SELECT 1 FROM message_mentions mm
              JOIN messages m ON m.tenant_id=mm.tenant_id AND m.id=mm.message_id
              WHERE mm.tenant_id=r.tenant_id AND mm.member_id=me.member_id AND mm.room_id=r.id
                AND m.seq>me.read_seq AND m.seq>=me.first_seq AND m.deleted_at IS NULL)
            OR EXISTS (SELECT 1 FROM messages m
              WHERE m.tenant_id=r.tenant_id AND m.room_id=r.id AND m.seq>me.read_seq
                AND m.seq>=me.first_seq AND m.sender_id<>me.member_id AND m.deleted_at IS NULL
                AND m.mention_all)) AS "mentioned"
       FROM rooms r
       LEFT JOIN room_members me ON me.tenant_id=r.tenant_id AND me.room_id=r.id AND me.member_id=$2
       JOIN LATERAL (
         SELECT array_agg(p.member_id ORDER BY p.member_id) AS ids,
                array_agg(m.display_name ORDER BY m.display_name, p.member_id)
                  FILTER (WHERE p.member_id IS DISTINCT FROM $2) AS names
           FROM room_members p JOIN members m ON m.tenant_id=p.tenant_id AND m.id=p.member_id
          WHERE p.tenant_id=r.tenant_id AND p.room_id=r.id
       ) participants ON true
      WHERE r.tenant_id=$1 AND ($3::boolean OR (me.member_id IS NOT NULL
        AND (me.hidden_seq IS NULL OR r.last_seq > me.hidden_seq)))
        AND ($4::text IS NULL OR r.id=$4) AND ($5::text IS NULL OR $5=ANY(participants.ids))
        AND ($6::text IS NULL OR r.id=$6)
      ORDER BY r.updated_at DESC, r.id`,
    [
      ctx.tenant,
      owner ? null : ctx.member,
      owner,
      id,
      owner ? ctx.query.memberId : null,
      owner ? ctx.query.roomId : null,
    ],
  )
  return rows
}

export async function rooms(ctx: Context, id?: string) {
  return roomRows(ctx, id)
}

export async function openRoom(ctx: Context) {
  const { db, tenant } = ctx
  const input = ctx.body as Schema['RoomInput']
  // An unnamed group shows the other participants and follows membership changes.
  const name = input.kind === 'group' ? input.name?.trim() || null : null
  const ids = await new RoomInvitation(ctx, input).participants()

  const direct = input.kind === 'direct'
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO rooms (tenant_id, kind, name, low_id, high_id) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id,low_id,high_id) DO NOTHING RETURNING id`,
    [tenant, input.kind, name, direct ? ids[0] : null, direct ? ids[1] : null],
  )
  let roomId: string
  if (inserted.rowCount) {
    roomId = inserted.rows[0].id
    await db.query(
      `INSERT INTO room_members (tenant_id,room_id,member_id)
       SELECT $1,$2,unnest($3::text[])`,
      [tenant, roomId, ids],
    )
    await emit(ctx, 'room.changed', roomId, 1, { roomId })
  } else {
    // A concurrent creator committed both participants before our insert returned.
    const existing = await db.query<{ id: string }>(
      'SELECT id FROM rooms WHERE tenant_id=$1 AND low_id=$2 AND high_id=$3',
      [tenant, ...ids],
    )
    roomId = existing.rows[0]?.id ?? fail(404, 'NOT_FOUND')
  }
  // Starting the conversation again brings a direct room the caller left back to the list.
  if (direct)
    await db.query(
      'UPDATE room_members SET hidden_seq=NULL WHERE tenant_id=$1 AND room_id=$2 AND member_id=$3 AND hidden_seq IS NOT NULL',
      [tenant, roomId, ctx.member],
    )
  const body = (await rooms(ctx, roomId))[0] ?? fail(404, 'NOT_FOUND')
  return { status: inserted.rowCount ? 201 : 200, body }
}

async function roomAccess(ctx: Context, write: boolean) {
  const { rows } = await ctx.db.query<{
    first_seq: number
    read_seq: number
    last_seq: number
    version: number
    kind: 'direct' | 'group'
  }>(
    `SELECT rm.first_seq, rm.read_seq, r.last_seq, r.version, r.kind
       FROM rooms r JOIN room_members rm ON rm.tenant_id=r.tenant_id AND rm.room_id=r.id
      WHERE r.tenant_id=$1 AND r.id=$2 AND rm.member_id=$3
      ${write ? 'FOR NO KEY UPDATE OF r FOR UPDATE OF rm' : 'FOR SHARE OF rm'}`,
    [ctx.tenant, ctx.params.id, ctx.member],
  )
  return rows[0] ?? fail(404, 'NOT_FOUND')
}

// Search uses a read-only POST so keywords don't end up in access logs. The
// token points at the last row, not an offset that shifts on sends/deletions.
export async function searchMessages(ctx: Context): Promise<Schema['MessageSearchPage']> {
  const { keyword: raw } = ctx.body as Schema['MessageSearch']
  const keyword = clean(raw)
  const limit = Number(ctx.query.limit ?? 30)
  const { sid, auth } = ctx as Access
  const cursorFor = (id: string) =>
    id +
    '.' +
    seal('message-search', sid, ctx.tenant, ctx.member, auth.permission_version, keyword, limit, id)
  const cursor = ctx.query.cursor
  const before = cursor?.slice(0, cursor.lastIndexOf('.'))
  if (cursor && (!before || cursor !== cursorFor(before))) fail(400, 'INVALID_CURSOR')
  const { rows } = await ctx.db.query<{
    id: string
    room_id: string
    seq: number
    sender_id: string
    excerpt: string
    created_at: Date
  }>(
    `SELECT m.id, m.room_id, m.seq, m.sender_id, m.created_at,
            substring(m.body FROM greatest(1, strpos(lower(m.body), lower($3)) - 16) FOR 156) AS excerpt
       FROM messages m
       JOIN room_members rm ON rm.tenant_id=m.tenant_id AND rm.room_id=m.room_id
                          AND rm.member_id=$2 AND m.seq>=rm.first_seq
      WHERE m.tenant_id=$1 AND m.deleted_at IS NULL AND m.kind='text' AND strpos(lower(m.body),lower($3))>0
        AND ($4::text IS NULL OR (m.created_at,m.id) <
          (SELECT created_at,id FROM messages WHERE tenant_id=$1 AND id=$4))
      ORDER BY m.created_at DESC,m.id DESC LIMIT $5`,
    [ctx.tenant, ctx.member, keyword, before, limit + 1],
  )
  return {
    items: rows.slice(0, limit).map(({ room_id, seq, sender_id, excerpt, created_at }) => ({
      roomId: room_id,
      seq,
      senderId: sender_id,
      excerpt,
      createdAt: created_at.toISOString(),
    })),
    nextCursor: rows.length > limit ? cursorFor(rows[limit - 1].id) : null,
  }
}

// Only project one level. No quoted text or attachments are copied to the reply.
// The source's visibility is checked even on replay and after a member rejoins.
const visibleMessages = `SELECT m.client_message_id,m.id,m.room_id,m.seq,m.sender_id,m.body,m.created_at,m.edited_at,m.file_ids,m.reply_seq,
  m.kind,m.mention_all,
  (SELECT array_agg(mm.member_id ORDER BY mm.member_id) FROM message_mentions mm
    WHERE mm.tenant_id=m.tenant_id AND mm.message_id=m.id) AS mention_ids,
  CASE WHEN src.id IS NOT NULL THEN json_build_object(
    'seq',src.seq,'senderId',src.sender_id,'excerpt',left(src.body,120)) END AS quote
  FROM messages m LEFT JOIN messages src
    ON src.tenant_id=m.tenant_id AND src.room_id=m.room_id AND src.seq=m.reply_seq
   AND src.seq>=$3 AND src.deleted_at IS NULL AND src.kind='text'
  WHERE m.tenant_id=$1 AND m.room_id=$2 AND m.seq>=$3`

export async function listMessages(ctx: Context) {
  const { first_seq } = await roomAccess(ctx, false)
  if (ctx.query.clientMessageId) {
    // Only the sender can reconcile a lost acknowledgement in this room.
    const { rows } = await ctx.db.query<MessageRow>(
      `${visibleMessages} AND m.sender_id=$4 AND m.client_message_id=$5`,
      [ctx.tenant, ctx.params.id, first_seq, ctx.member, ctx.query.clientMessageId],
    )
    return rows.map(messageValue)
  }
  const after = Number(ctx.query.afterSeq ?? 0)
  if (!Number.isSafeInteger(after) || after < 0) fail(422, 'INVALID_INPUT')
  const { rows } = await ctx.db.query<MessageRow>(
    `${visibleMessages} AND m.seq>$4::bigint ORDER BY m.seq LIMIT $5`,
    // First-page and tail reads only need one extra record to signal a cursor.
    [
      ctx.tenant,
      ctx.params.id,
      first_seq,
      after,
      ctx.query.cursor ? null : Number(ctx.query.limit ?? 30) + 1,
    ],
  )
  return rows.map((row) => {
    const message = messageValue(row)
    if (ctx.query.includeOwnIds === 'true' && !message.deleted && row.sender_id === ctx.member)
      message.clientMessageId = row.client_message_id
    return message
  })
}

export async function sendMessage(ctx: Context) {
  const {
    db,
    tenant,
    member,
    params: { id: roomId },
  } = ctx
  const { clientMessageId, body, attachmentIds, replyToSeq } = ctx.body as Schema['Send']
  if (!body.trim() || (attachmentIds?.length ?? 0) > 5) fail(422, 'INVALID_INPUT')
  const access = await roomAccess(ctx, true)
  const existing = await db.query<MessageRow>(
    `${visibleMessages} AND m.sender_id=$4 AND m.client_message_id=$5`,
    [tenant, roomId, access.first_seq, member, clientMessageId],
  )
  const previous = existing.rows[0]
  if (previous) {
    if (
      (previous.reply_seq ?? undefined) !== replyToSeq ||
      (previous.body !== null &&
        (previous.body !== body || (previous.file_ids ?? []).join() !== (attachmentIds ?? []).join()))
    )
      fail(409, 'CONFLICT')
    return messageValue(previous)
  }
  const quote =
    replyToSeq === undefined
      ? undefined
      : ((
          await db.query<Quote>(
            `SELECT seq,sender_id AS "senderId",left(body,120) AS excerpt FROM messages
      WHERE tenant_id=$1 AND room_id=$2 AND seq=$3 AND seq>=$4 AND deleted_at IS NULL AND kind='text'`,
            [tenant, roomId, replyToSeq, access.first_seq],
          )
        ).rows[0] ?? fail(404, 'NOT_FOUND'))
  const ids = attachmentIds ?? []
  const next = access.last_seq + 1
  const { rows } = await db.query<MessageRow>(
    `INSERT INTO messages (tenant_id,room_id,seq,sender_id,client_message_id,body,file_ids,reply_seq)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,room_id,seq,sender_id,body,created_at,file_ids,reply_seq`,
    [tenant, roomId, next, member, clientMessageId, body, ids, replyToSeq],
  )
  await db.query(
    'UPDATE rooms SET last_seq=$3,version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2',
    [tenant, roomId, next],
  )
  if (ids.length) {
    const result = await db.query(
      `UPDATE attachments SET draft_key=NULL,room_id=NULL,message_id=$6 WHERE tenant_id=$1
    AND room_id=$2 AND draft_key=$3 AND uploaded_by=$4 AND id=ANY($5::text[]) AND state='clean' AND created_at>now()-interval '1 day'`,
      [tenant, roomId, clientMessageId, member, ids, rows[0].id],
    )
    if (result.rowCount !== ids.length) fail(409, 'FILE_BLOCKED')
  }
  // A message without @ cannot call anyone, so it skips the mention queries.
  const called =
    access.kind === 'group' && body.includes('@')
      ? await saveMentions(ctx, rows[0].id, next, body)
      : { ids: [], all: false }
  // A room's own alert setting outranks the notification types in settings:
  // 'all' hears every message, 'mentions' only a call by name or @모두, 'off' nothing.
  const targets = await db.query<{ member_id: string; alerts: string }>(
    "SELECT member_id,alerts FROM room_members WHERE tenant_id=$1 AND room_id=$2 AND member_id<>$3 AND alerts<>'off'",
    [tenant, roomId, member],
  )
  const isCalled = (id: string) => called.all || called.ids.includes(id)
  const plain = targets.rows.filter((r) => r.alerts === 'all' && !isCalled(r.member_id))
  const mentioned = targets.rows.filter((r) => isCalled(r.member_id))
  const memberIds = (list: typeof plain) => list.map((r) => r.member_id)
  await notify(ctx as Access, 'message', rows[0].id, memberIds(plain), access.kind)
  await notify(ctx as Access, 'message', rows[0].id, memberIds(mentioned), access.kind, [], access.kind, true)
  await emit(ctx, 'room.changed', roomId, access.version + 1, { roomId })
  return messageValue({ ...rows[0], quote, mention_ids: called.ids, mention_all: called.all })
}

export async function advanceRead(ctx: Context) {
  const {
    db,
    tenant,
    member,
    params: { id: roomId },
  } = ctx
  const access = await roomAccess(ctx, true)
  const { seq } = ctx.body as Schema['Read']
  if (seq > access.last_seq) fail(422, 'INVALID_INPUT')
  if (seq <= access.read_seq) return { seq: access.read_seq }
  await db.query('UPDATE room_members SET read_seq=$4 WHERE tenant_id=$1 AND room_id=$2 AND member_id=$3', [
    tenant,
    roomId,
    member,
    seq,
  ])
  await db.query('UPDATE rooms SET version=version+1 WHERE tenant_id=$1 AND id=$2', [tenant, roomId])
  await emit(ctx, 'room.changed', roomId, access.version + 1, { memberId: member, readSeq: seq })
  return { seq }
}

export async function removeMessage(ctx: Context) {
  const {
    db,
    tenant,
    member,
    params: { id: roomId, messageId },
  } = ctx
  const access = await roomAccess(ctx, true)
  const { rows } = await db.query<MessageRow>(
    `SELECT sender_id,body,kind FROM messages WHERE tenant_id=$1 AND room_id=$2 AND id=$3 AND seq>=$4`,
    [tenant, roomId, messageId, access.first_seq],
  )
  const message = rows[0] ?? fail(404, 'NOT_FOUND')
  if (message.sender_id !== member || message.kind !== 'text') fail(403, 'FORBIDDEN')
  if (message.body !== null) {
    await db.query(
      'UPDATE messages SET body=NULL,deleted_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2',
      [tenant, messageId],
    )
    await db.query('UPDATE rooms SET version=version+1 WHERE tenant_id=$1 AND id=$2', [tenant, roomId])
    await emit(ctx, 'room.changed', roomId, access.version + 1, { roomId })
  }
  return { status: 204 }
}

type Called = { ids: string[]; all: boolean }

// An @ counts only at the start or after a space, as in the composer, so an
// address such as abc@모두 calls nobody. At each @ the longest participant name
// wins, so "@박솔이" does not also call "박솔". People who share that name are
// all called. @모두 calls the group.
export function findMentions(body: string, people: { id: string; name: string }[]): Called {
  const ids = new Set<string>()
  let all = false
  for (let at = body.indexOf('@'); at >= 0; at = body.indexOf('@', at + 1)) {
    if (at > 0 && !/\s/.test(body[at - 1])) continue
    const rest = body.slice(at + 1)
    const length = Math.max(
      0,
      ...people.filter((p) => p.name && rest.startsWith(p.name)).map((p) => p.name.length),
    )
    if (length) {
      for (const p of people) if (p.name.length === length && rest.startsWith(p.name)) ids.add(p.id)
    } else if (rest.startsWith('모두')) all = true
  }
  return { ids: [...ids].sort(), all }
}

// Only people who can read this message are callable: active participants
// whose history includes its sequence. The sender never calls themself.
async function saveMentions(ctx: Context, messageId: string, seq: number, body: string) {
  const { rows } = await ctx.db.query<{ id: string; name: string }>(
    `SELECT p.member_id AS id, m.display_name AS name FROM room_members p
       JOIN members m ON m.tenant_id=p.tenant_id AND m.id=p.member_id
      WHERE p.tenant_id=$1 AND p.room_id=$2 AND p.member_id<>$3 AND p.first_seq<=$4 AND m.status='active'`,
    [ctx.tenant, ctx.params.id, ctx.member, seq],
  )
  const called = findMentions(body, rows)
  await ctx.db.query('DELETE FROM message_mentions WHERE tenant_id=$1 AND message_id=$2', [
    ctx.tenant,
    messageId,
  ])
  if (called.ids.length)
    await ctx.db.query(
      `INSERT INTO message_mentions (tenant_id,message_id,room_id,member_id)
       SELECT $1,$2,$3,unnest($4::text[])`,
      [ctx.tenant, messageId, ctx.params.id, called.ids],
    )
  await ctx.db.query('UPDATE messages SET mention_all=$3 WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    messageId,
    called.all,
  ])
  return called
}

async function actorName(ctx: Context) {
  const { rows } = await ctx.db.query<{ display_name: string }>(
    'SELECT display_name FROM members WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, ctx.member],
  )
  return rows[0]?.display_name ?? fail(404, 'NOT_FOUND')
}

// A notice line shares the room sequence like any message, so every
// participant sees it in order and the list preview follows it.
async function systemLine(ctx: Context, seq: number, kind: 'leave' | 'rename', body: string) {
  await ctx.db.query(
    `INSERT INTO messages (tenant_id,room_id,seq,sender_id,client_message_id,body,kind)
     VALUES ($1,$2,$3,$4,gen_random_uuid()::text,$5,$6)`,
    [ctx.tenant, ctx.params.id, seq, ctx.member, body, kind],
  )
  await ctx.db.query(
    'UPDATE rooms SET last_seq=$3,version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, ctx.params.id, seq],
  )
}

// Any participant of a group may rename it. The name version, not the room
// version that reads and sends advance, detects a rename made in the meantime.
export async function renameRoom(ctx: Context) {
  const { name: input, nameVersion } = ctx.body as Schema['RoomRename']
  const access = await roomAccess(ctx, true)
  if (access.kind !== 'group') fail(422, 'INVALID_INPUT')
  const { rows } = await ctx.db.query<{ name: string | null; name_version: number }>(
    'SELECT name,name_version FROM rooms WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, ctx.params.id],
  )
  const current = rows[0] ?? fail(404, 'NOT_FOUND')
  const name = input?.trim() || null
  if (current.name !== name) {
    if (current.name_version !== nameVersion) fail(409, 'NAME_CHANGED')
    const actor = await actorName(ctx)
    await systemLine(
      ctx,
      access.last_seq + 1,
      'rename',
      name
        ? `${actor}님이 대화방 이름을 ‘${name}’(으)로 변경했어요`
        : `${actor}님이 대화방 이름을 참여자 이름으로 변경했어요`,
    )
    await ctx.db.query('UPDATE rooms SET name=$3,name_version=name_version+1 WHERE tenant_id=$1 AND id=$2', [
      ctx.tenant,
      ctx.params.id,
      name,
    ])
    await emit(ctx, 'room.changed', ctx.params.id, access.version + 1, { roomId: ctx.params.id })
  }
  return (await rooms(ctx, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
}

// Pinning and alerts are personal. Only the caller's own sessions hear about it.
export async function setRoomPreferences(ctx: Context) {
  const { pinned, alerts } = ctx.body as Schema['RoomPreferences']
  const access = await roomAccess(ctx, true)
  // A direct room has no mentions, so 'mentions' would silence it unnoticed.
  if (access.kind === 'direct' && alerts === 'mentions') fail(422, 'INVALID_INPUT')
  await ctx.db.query(
    `UPDATE room_members SET alerts=$5,
       pinned_at=CASE WHEN $4::boolean THEN COALESCE(pinned_at,clock_timestamp()) END
     WHERE tenant_id=$1 AND room_id=$2 AND member_id=$3`,
    [ctx.tenant, ctx.params.id, ctx.member, pinned, alerts],
  )
  // The shared room version stays, so the other participants' lists do not redraw.
  await emit(ctx, 'room.changed', ctx.params.id, access.version, { memberId: ctx.member })
  return (await rooms(ctx, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
}

// Leaving a group removes the membership and tells the others. A direct room
// only disappears from the caller's list and the partner is not told; a later
// message brings it back without the history from before leaving.
export async function leaveRoom(ctx: Context) {
  const access = await roomAccess(ctx, true)
  if (access.kind === 'direct') {
    await ctx.db.query(
      `UPDATE room_members SET first_seq=$4+1,read_seq=$4,hidden_seq=$4,pinned_at=NULL
        WHERE tenant_id=$1 AND room_id=$2 AND member_id=$3`,
      [ctx.tenant, ctx.params.id, ctx.member, access.last_seq],
    )
    await emit(ctx, 'room.changed', ctx.params.id, access.version, { memberId: ctx.member })
    return { status: 204 }
  }
  const actor = await actorName(ctx)
  await systemLine(ctx, access.last_seq + 1, 'leave', `${actor}님이 나갔어요`)
  await ctx.db.query('DELETE FROM room_members WHERE tenant_id=$1 AND room_id=$2 AND member_id=$3', [
    ctx.tenant,
    ctx.params.id,
    ctx.member,
  ])
  await emit(ctx, 'room.changed', ctx.params.id, access.version + 1, { roomId: ctx.params.id })
  return { status: 204 }
}

// Only the latest text is kept. The room's message version changes through the
// edited_at trigger, so open rooms in every session reconcile the row.
export async function editMessage(ctx: Context) {
  const {
    db,
    tenant,
    member,
    params: { id: roomId, messageId },
  } = ctx
  const { body } = ctx.body as Schema['MessageEdit']
  if (!body.trim()) fail(422, 'INVALID_INPUT')
  const access = await roomAccess(ctx, true)
  const { rows } = await db.query<MessageRow & { expired: boolean }>(
    `SELECT sender_id,body,seq,created_at < clock_timestamp() - make_interval(hours => $5) AS expired,
            mention_all,(SELECT array_agg(member_id) FROM message_mentions mm WHERE mm.tenant_id=messages.tenant_id
              AND mm.message_id=messages.id) AS mention_ids
       FROM messages WHERE tenant_id=$1 AND room_id=$2 AND id=$3 AND seq>=$4 AND kind='text' FOR UPDATE`,
    [tenant, roomId, messageId, access.first_seq, EDIT_WINDOW_HOURS],
  )
  const message = rows[0] ?? fail(404, 'NOT_FOUND')
  if (message.sender_id !== member) fail(403, 'FORBIDDEN')
  if (message.body === null) fail(404, 'NOT_FOUND')
  if (message.body !== body) {
    if (message.expired) fail(409, 'EDIT_EXPIRED')
    await db.query('UPDATE messages SET body=$3,edited_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2', [
      tenant,
      messageId,
      body,
    ])
    const mentioned = message.mention_all || Boolean(message.mention_ids?.length)
    if (access.kind === 'group' && (mentioned || body.includes('@'))) {
      // Only people never told about this message as a mention hear about an
      // edit: @모두 and a name removed and added again do not notify twice.
      const before = new Set(message.mention_ids ?? [])
      const called = await saveMentions(ctx, messageId, message.seq, body)
      const added = called.ids.filter((id) => !before.has(id))
      if (added.length) {
        const targets = await db.query<{ member_id: string }>(
          `SELECT p.member_id FROM room_members p WHERE p.tenant_id=$1 AND p.room_id=$2
              AND p.member_id=ANY($3::text[]) AND p.alerts<>'off'
              AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.tenant_id=p.tenant_id AND n.member_id=p.member_id
                AND n.kind='message' AND n.target_id=$4 AND n.mention)`,
          [tenant, roomId, added, messageId],
        )
        const ids = targets.rows.map((r) => r.member_id)
        await notify(ctx as Access, 'message', messageId, ids, access.kind, [], access.kind, true)
      }
    }
    await db.query('UPDATE rooms SET version=version+1 WHERE tenant_id=$1 AND id=$2', [tenant, roomId])
    await emit(ctx, 'room.changed', roomId, access.version + 1, { roomId })
  }
  const updated = await db.query<MessageRow>(`${visibleMessages} AND m.id=$4`, [
    tenant,
    roomId,
    access.first_seq,
    messageId,
  ])
  return messageValue(updated.rows[0] ?? fail(404, 'NOT_FOUND'))
}

export async function ownerChatRows(ctx: Context, collection: string, id?: string) {
  if (collection === 'rooms') {
    const result = await roomRows(ctx, id, true)
    return result.map(({ version, ...value }) => ({ id: value.id, etag: tag(version), value }))
  }
  if (collection !== 'messages') fail(404, 'NOT_FOUND')
  const { rows } = await ctx.db.query<MessageRow>(
    `SELECT id,room_id,seq,sender_id,body,created_at,edited_at,file_ids,kind,mention_all,
            (SELECT array_agg(mm.member_id ORDER BY mm.member_id) FROM message_mentions mm
              WHERE mm.tenant_id=messages.tenant_id AND mm.message_id=messages.id) AS mention_ids FROM messages
      WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) AND ($3::text IS NULL OR room_id=$3)
        AND ($4::text IS NULL OR sender_id=$4) ORDER BY created_at DESC, id`,
    [ctx.tenant, id, ctx.query.roomId, ctx.query.memberId],
  )
  return rows.map((row) => ({ id: row.id, etag: tag(row.body === null ? 2 : 1), value: messageValue(row) }))
}

// Replays dereference the current row, never a cached message body.
export async function replayChat(ctx: Context, id: string) {
  if (ctx.op === 'openRoom' || ctx.op === 'renameRoom' || ctx.op === 'setRoomPreferences')
    return (await rooms(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
  const access = await roomAccess(ctx, false)
  if (ctx.op === 'advanceRead') return { seq: access.read_seq }
  const { rows } = await ctx.db.query<MessageRow>(
    `${visibleMessages} AND m.id=$4 AND m.sender_id=$5 AND m.deleted_at IS NULL`,
    [ctx.tenant, ctx.params.id, access.first_seq, id, ctx.member],
  )
  return messageValue(rows[0] ?? fail(404, 'NOT_FOUND'))
}
