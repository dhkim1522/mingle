import type { Schema } from '@mingle/contracts'
import { type Access, fail, ok, page, tag } from './core'
import { bursts, entries, list } from './notification-list'
import { notificationSettings } from './notification-options'
import { getPushPreview } from './push-preview'

export async function noticeRows(ctx: Access, id?: string) {
  return (await list(ctx, true, id ? [id] : undefined)).map((value) => ({
    id: value.id,
    etag: tag(value.read ? 2 : 1),
    value,
  }))
}
export async function notices(ctx: Access) {
  if (ctx.op === 'getNotificationSettings' || ctx.op === 'saveNotificationSettings')
    return notificationSettings(ctx)
  if (ctx.op === 'getPushPreview') return getPushPreview(ctx)
  if (ctx.op === 'listNotifications') {
    const { kind, unread } = ctx.query
    const all = await entries(ctx)
    const ofKind = kind ? all.filter((item) => item.kind === kind) : all
    const { items, nextCursor } = page(ctx, unread === 'true' ? ofKind.filter((item) => !item.read) : ofKind)
    const burst = bursts(all)
    // Only the rows of this page are read in full.
    const shown = items.length
      ? await list(
          ctx,
          false,
          items.map((item) => item.id),
        )
      : []
    return ok({
      items: shown.map((item) => ({ ...item, burst: burst.get(item.id) })),
      nextCursor,
      unreadCount: all.filter((item) => !item.read).length,
      kindUnreadCount: ofKind.filter((item) => !item.read).length,
    })
  }
  if (ctx.op === 'readNotifications') {
    const { kind } = ctx.body as Schema['ReadNotifications']
    const ids = (await entries(ctx))
      .filter((item) => !item.read && (!kind || kind === item.kind))
      .map((item) => item.id)
    const result = await ctx.db.query(
      'UPDATE notices SET read_at=now() WHERE tenant_id=$1 AND member_id=$2 AND id=ANY($3::text[]) AND read_at IS NULL',
      [ctx.tenant, ctx.member, ids],
    )
    return ok({ count: result.rowCount })
  }
  const note = (await list(ctx, false, [ctx.params.id]))[0] ?? fail(404, 'NOT_FOUND')
  await ctx.db.query(
    'UPDATE notices SET read_at=coalesce(read_at,now()) WHERE tenant_id=$1 AND member_id=$2 AND id=$3',
    [ctx.tenant, ctx.member, note.id],
  )
  return ok({ ...note, read: true })
}
