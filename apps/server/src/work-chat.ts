import type { Schema } from '@mingle/contracts'
import type { PoolClient } from 'pg'
import { type Access, type Context, emit, fail, tag, notify } from './core'

type RoomRow = Schema['Room'] & { version: number }
type MessageRow = {
  id: string
  room_id: string
  seq: number
  sender_id: string
  body: string | null
  file_ids?: string[]
  created_at: Date
}

export function messageValue(row: MessageRow): Schema['Message'] {
  if (row.body === null) return { deleted: true, seq: row.seq }
  return {
    id: row.id,
    roomId: row.room_id,
    seq: row.seq,
    senderId: row.sender_id,
    body: row.body,
    ...(row.file_ids?.length ? { attachmentIds: row.file_ids } : {}),
    createdAt: row.created_at.toISOString(),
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
async function roomRows(ctx: Context, id?: string, owner = false) {
  const { rows } = await ctx.db.query<RoomRow>(
    `SELECT r.id, r.kind, r.version, COALESCE(r.name, participants.names) AS name,
            participants.ids AS "memberIds", r.last_seq AS "lastSeq",
            COALESCE(me.read_seq,0) AS "readSeq",
            (SELECT count(*)::int FROM messages m
              WHERE m.tenant_id=r.tenant_id AND m.room_id=r.id AND m.seq>me.read_seq
                AND m.seq>=me.first_seq AND m.sender_id<>me.member_id AND m.deleted_at IS NULL) AS "unreadCount"
       FROM rooms r
       LEFT JOIN room_members me ON me.tenant_id=r.tenant_id AND me.room_id=r.id AND me.member_id=$2
       JOIN LATERAL (
         SELECT array_agg(p.member_id ORDER BY p.member_id) AS ids,
                string_agg(m.display_name, ', ' ORDER BY p.member_id)
                  FILTER (WHERE p.member_id IS DISTINCT FROM $2) AS names
           FROM room_members p JOIN members m ON m.tenant_id=p.tenant_id AND m.id=p.member_id
          WHERE p.tenant_id=r.tenant_id AND p.room_id=r.id
       ) participants ON true
      WHERE r.tenant_id=$1 AND ($3::boolean OR me.member_id IS NOT NULL)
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
  const { db, tenant, member } = ctx
  const input = ctx.body as Schema['RoomInput']
  const ids = [member, ...input.otherMemberIds].sort()
  const name = input.kind === 'group' ? input.name.trim() : null
  if (name === '' || new Set(ids).size !== ids.length) fail(422, 'INVALID_INPUT')
  const participants = await db.query(
    `SELECT id FROM members WHERE tenant_id=$1 AND id=ANY($2::text[]) AND status='active'
      ORDER BY id FOR SHARE`,
    [tenant, ids],
  )
  if (participants.rowCount !== ids.length) fail(404, 'NOT_FOUND')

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
  const body = (await rooms(ctx, roomId))[0] ?? fail(404, 'NOT_FOUND')
  return { status: inserted.rowCount ? 201 : 200, body }
}

async function roomAccess(ctx: Context, write: boolean) {
  const { rows } = await ctx.db.query<{
    first_seq: number
    read_seq: number
    last_seq: number
    version: number
  }>(
    `SELECT rm.first_seq, rm.read_seq, r.last_seq, r.version
       FROM rooms r JOIN room_members rm ON rm.tenant_id=r.tenant_id AND rm.room_id=r.id
      WHERE r.tenant_id=$1 AND r.id=$2 AND rm.member_id=$3
      ${write ? 'FOR NO KEY UPDATE OF r FOR UPDATE OF rm' : 'FOR SHARE OF rm'}`,
    [ctx.tenant, ctx.params.id, ctx.member],
  )
  return rows[0] ?? fail(404, 'NOT_FOUND')
}

export async function listMessages(ctx: Context) {
  const { first_seq } = await roomAccess(ctx, false)
  const after = Number(ctx.query.afterSeq ?? 0)
  if (!Number.isSafeInteger(after) || after < 0) fail(422, 'INVALID_INPUT')
  const { rows } = await ctx.db.query<MessageRow>(
    `SELECT id,room_id,seq,sender_id,body,created_at,file_ids FROM messages
      WHERE tenant_id=$1 AND room_id=$2 AND seq>=$3 AND seq>$4::bigint ORDER BY seq LIMIT $5`,
    // First-page and tail reads only need one extra record to signal a cursor.
    [
      ctx.tenant,
      ctx.params.id,
      first_seq,
      after,
      ctx.query.cursor ? null : Number(ctx.query.limit ?? 30) + 1,
    ],
  )
  return rows.map(messageValue)
}

export async function sendMessage(ctx: Context) {
  const {
    db,
    tenant,
    member,
    params: { id: roomId },
  } = ctx
  const { clientMessageId, body, attachmentIds } = ctx.body as Schema['Send']
  if (!body.trim() || (attachmentIds?.length ?? 0) > 5) fail(422, 'INVALID_INPUT')
  const access = await roomAccess(ctx, true)
  const existing = await db.query<MessageRow>(
    `SELECT id,room_id,seq,sender_id,body,created_at,file_ids FROM messages
      WHERE tenant_id=$1 AND room_id=$2 AND sender_id=$3 AND client_message_id=$4`,
    [tenant, roomId, member, clientMessageId],
  )
  const previous = existing.rows[0]
  if (previous) {
    if (
      previous.seq < access.first_seq ||
      (previous.body !== null &&
        (previous.body !== body || (previous.file_ids ?? []).join() !== (attachmentIds ?? []).join()))
    )
      fail(409, 'CONFLICT')
    return messageValue(previous)
  }
  const ids = attachmentIds ?? []
  const next = access.last_seq + 1
  const { rows } = await db.query<MessageRow>(
    `INSERT INTO messages (tenant_id,room_id,seq,sender_id,client_message_id,body,file_ids)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,room_id,seq,sender_id,body,created_at,file_ids`,
    [tenant, roomId, next, member, clientMessageId, body, ids],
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
  const targets = await db.query(
    'SELECT member_id FROM room_members WHERE tenant_id=$1 AND room_id=$2 AND member_id<>$3',
    [tenant, roomId, member],
  )
  await notify(
    ctx as Access,
    'message',
    rows[0].id,
    targets.rows.map((r) => r.member_id),
  )
  await emit(ctx, 'room.changed', roomId, access.version + 1, { roomId })
  return messageValue(rows[0])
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
  await emit(ctx, 'room.changed', roomId, access.version + 1, { memberId: member })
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
    `SELECT sender_id,body FROM messages WHERE tenant_id=$1 AND room_id=$2 AND id=$3 AND seq>=$4`,
    [tenant, roomId, messageId, access.first_seq],
  )
  const message = rows[0] ?? fail(404, 'NOT_FOUND')
  if (message.sender_id !== member) fail(403, 'FORBIDDEN')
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

export async function ownerChatRows(ctx: Context, collection: string, id?: string) {
  if (collection === 'rooms') {
    const result = await roomRows(ctx, id, true)
    return result.map(({ version, ...value }) => ({ id: value.id, etag: tag(version), value }))
  }
  if (collection !== 'messages') fail(404, 'NOT_FOUND')
  const { rows } = await ctx.db.query<MessageRow>(
    `SELECT id,room_id,seq,sender_id,body,created_at,file_ids FROM messages
      WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) AND ($3::text IS NULL OR room_id=$3)
        AND ($4::text IS NULL OR sender_id=$4) ORDER BY created_at DESC, id`,
    [ctx.tenant, id, ctx.query.roomId, ctx.query.memberId],
  )
  return rows.map((row) => ({ id: row.id, etag: tag(row.body === null ? 2 : 1), value: messageValue(row) }))
}

// Replays dereference the current row, never a cached message body.
export async function replayChat(ctx: Context, id: string) {
  if (ctx.op === 'openRoom') return (await rooms(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
  const access = await roomAccess(ctx, false)
  if (ctx.op === 'advanceRead') return { seq: access.read_seq }
  const { rows } = await ctx.db.query<MessageRow>(
    `SELECT id,room_id,seq,sender_id,body,created_at,file_ids FROM messages
      WHERE tenant_id=$1 AND room_id=$2 AND id=$3 AND seq>=$4 AND sender_id=$5 AND deleted_at IS NULL`,
    [ctx.tenant, ctx.params.id, id, access.first_seq, ctx.member],
  )
  return messageValue(rows[0] ?? fail(404, 'NOT_FOUND'))
}
