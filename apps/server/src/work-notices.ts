import type { Schema } from '@mingle/contracts'
import { type Access, type Context, emit, fail, same, seal } from './core'
import { actorName, roomAccess, systemLine } from './work-chat'

// A room notice is a copy of the text. It never points at the source message,
// so later edits, deletions and the reader's join point do not change it.
export type NoticeRow = {
  id: string
  room_id: string
  body: string
  posted_by: string
  posted_at: Date | string
  edited_by: string | null
  edited_at: Date | string | null
  ended_at: Date | string | null
  version: number
}

export const NOTICE_LIMIT = 1000
const columns = 'id,room_id,body,posted_by,posted_at,edited_by,edited_at,ended_at,version'
const iso = (value: Date | string) => new Date(value).toISOString()

export function noticeValue(row: NoticeRow): Schema['RoomNotice'] {
  return {
    id: row.id,
    roomId: row.room_id,
    body: row.body,
    authorId: row.posted_by,
    postedAt: iso(row.posted_at),
    ...(row.edited_by && row.edited_at ? { editorId: row.edited_by, editedAt: iso(row.edited_at) } : {}),
    ...(row.ended_at ? { endedAt: iso(row.ended_at) } : {}),
    version: row.version,
    current: !row.ended_at,
  }
}

function noticeText(raw: string) {
  const body = raw.trim()
  if (!body || body.includes('\0')) fail(422, 'INVALID_INPUT')
  if ([...body].length > NOTICE_LIMIT) fail(422, 'NOTICE_TOO_LONG')
  return body
}

async function noticeRow(ctx: Context, id: string, lock: boolean) {
  const { rows } = await ctx.db.query<NoticeRow>(
    `SELECT ${columns} FROM room_notices WHERE tenant_id=$1 AND room_id=$2 AND id=$3 ${lock ? 'FOR UPDATE' : ''}`,
    [ctx.tenant, ctx.params.id, id],
  )
  return rows[0] ?? fail(404, 'NOT_FOUND')
}

export const NOTICE_PAGE = 20

// Every participant sees the current and past notices, whenever they joined.
// Past notices come newest first in pages. The cursor names the last notice
// read, signed for this session, room and page size, so a notice ending while
// someone scrolls adds to the top and never shifts or repeats a later page.
export async function listNotices(ctx: Context): Promise<Schema['RoomNoticeList']> {
  await roomAccess(ctx, false)
  const limit = Number(ctx.query.limit ?? NOTICE_PAGE)
  const { sid, auth } = ctx as Access
  const cursorFor = (id: string) =>
    `${id}.${seal('room-notices', sid, ctx.tenant, ctx.member, auth.permission_version, ctx.params.id, limit, id)}`
  const cursor = ctx.query.cursor
  const after = cursor?.slice(0, Math.max(0, cursor.lastIndexOf('.')))
  if (cursor && (!after || !same(cursor, cursorFor(after)))) fail(400, 'INVALID_CURSOR')
  const { rows: head } = await ctx.db.query<NoticeRow & { past_count: number }>(
    `SELECT n.*,c.past_count FROM
       (SELECT count(*)::int AS past_count FROM room_notices
         WHERE tenant_id=$1 AND room_id=$2 AND ended_at IS NOT NULL) c
       LEFT JOIN LATERAL (SELECT ${columns} FROM room_notices
         WHERE tenant_id=$1 AND room_id=$2 AND ended_at IS NULL) n ON true`,
    [ctx.tenant, ctx.params.id],
  )
  const { rows } = await ctx.db.query<NoticeRow>(
    `SELECT ${columns} FROM room_notices
      WHERE tenant_id=$1 AND room_id=$2 AND ended_at IS NOT NULL
        AND ($3::text IS NULL OR (posted_at,id) <
          (SELECT posted_at,id FROM room_notices WHERE tenant_id=$1 AND room_id=$2 AND id=$3))
      ORDER BY posted_at DESC, id DESC LIMIT $4`,
    [ctx.tenant, ctx.params.id, after ?? null, limit + 1],
  )
  const current = head[0]?.id ? head[0] : null
  return {
    current: current ? noticeValue(current) : null,
    pastCount: head[0]?.past_count ?? 0,
    items: rows.slice(0, limit).map(noticeValue),
    nextCursor: rows.length > limit ? cursorFor(rows[limit - 1].id) : null,
  }
}

// The room lock taken by roomAccess orders concurrent posts, so the previous
// notice always ends before the next becomes current.
export async function postNotice(ctx: Context) {
  const input = ctx.body as Schema['RoomNoticeInput']
  const access = await roomAccess(ctx, true)
  let raw: string
  if ('messageId' in input) {
    // Only the text is copied; attachments stay in the conversation.
    const { rows } = await ctx.db.query<{ body: string | null; kind: string }>(
      `SELECT body,kind FROM messages
        WHERE tenant_id=$1 AND room_id=$2 AND id=$3 AND seq>=$4 AND deleted_at IS NULL`,
      [ctx.tenant, ctx.params.id, input.messageId, access.first_seq],
    )
    const source = rows[0] ?? fail(404, 'NOT_FOUND')
    if (source.kind !== 'text' || !source.body?.trim()) fail(422, 'INVALID_INPUT')
    raw = source.body
  } else raw = input.body
  const body = noticeText(raw)
  const actor = await actorName(ctx)
  await ctx.db.query(
    `UPDATE room_notices SET ended_at=clock_timestamp(),ended_by=$3
      WHERE tenant_id=$1 AND room_id=$2 AND ended_at IS NULL`,
    [ctx.tenant, ctx.params.id, ctx.member],
  )
  const { rows } = await ctx.db.query<NoticeRow>(
    `INSERT INTO room_notices (tenant_id,room_id,body,posted_by) VALUES ($1,$2,$3,$4) RETURNING ${columns}`,
    [ctx.tenant, ctx.params.id, body, ctx.member],
  )
  await systemLine(ctx, access.last_seq + 1, 'notice', `${actor}님이 공지를 등록했어요`)
  await emit(ctx, 'room.changed', ctx.params.id, access.version + 1, { roomId: ctx.params.id })
  return noticeValue(rows[0])
}

// Only the current notice can change. The version detects an edit made in the meantime.
export async function editNotice(ctx: Context) {
  const { body: raw, version } = ctx.body as Schema['RoomNoticeEdit']
  const access = await roomAccess(ctx, true)
  const notice = await noticeRow(ctx, ctx.params.noticeId, true)
  if (notice.ended_at) fail(409, 'NOTICE_ENDED')
  const body = noticeText(raw)
  if (notice.body === body) return noticeValue(notice)
  if (notice.version !== version) fail(409, 'NOTICE_CHANGED')
  const actor = await actorName(ctx)
  const { rows } = await ctx.db.query<NoticeRow>(
    `UPDATE room_notices SET body=$4,edited_by=$5,edited_at=clock_timestamp(),version=version+1
      WHERE tenant_id=$1 AND room_id=$2 AND id=$3 RETURNING ${columns}`,
    [ctx.tenant, ctx.params.id, notice.id, body, ctx.member],
  )
  await systemLine(ctx, access.last_seq + 1, 'notice', `${actor}님이 공지를 수정했어요`)
  await emit(ctx, 'room.changed', ctx.params.id, access.version + 1, { roomId: ctx.params.id })
  return noticeValue(rows[0])
}

// Taking a notice down needs no confirmation: it stays readable as a past notice.
export async function endNotice(ctx: Context) {
  const access = await roomAccess(ctx, true)
  const notice = await noticeRow(ctx, ctx.params.noticeId, true)
  if (notice.ended_at) return noticeValue(notice)
  const actor = await actorName(ctx)
  const { rows } = await ctx.db.query<NoticeRow>(
    `UPDATE room_notices SET ended_at=clock_timestamp(),ended_by=$4
      WHERE tenant_id=$1 AND room_id=$2 AND id=$3 RETURNING ${columns}`,
    [ctx.tenant, ctx.params.id, notice.id, ctx.member],
  )
  await systemLine(ctx, access.last_seq + 1, 'notice', `${actor}님이 공지를 내렸어요`)
  await emit(ctx, 'room.changed', ctx.params.id, access.version + 1, { roomId: ctx.params.id })
  return noticeValue(rows[0])
}

// Replays read the notice as it is now, for a caller who is still a participant.
export async function replayNotice(ctx: Context, id: string) {
  await roomAccess(ctx, false)
  return noticeValue(await noticeRow(ctx, id, false))
}
