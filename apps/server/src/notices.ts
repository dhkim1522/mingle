import type { Schema } from '@mingle/contracts'
import { type Access, fail, ok, page, tag } from './core'
import { list } from './notification-list'
import { notificationSettings } from './notification-options'
import { getPushPreview } from './push-preview'

export async function noticeRows(ctx: Access, id?: string) {
  return (await list(ctx, true, id)).map((value) => ({ id: value.id, etag: tag(value.read ? 2 : 1), value }))
}
export async function notices(ctx: Access) {
  if (ctx.op === 'getNotificationSettings' || ctx.op === 'saveNotificationSettings')
    return notificationSettings(ctx)
  if (ctx.op === 'getPushPreview') return getPushPreview(ctx)
  if (ctx.op === 'listNotifications') {
    const items = await list(ctx)
    return ok({ ...page(ctx, items), unreadCount: items.filter((item) => !item.read).length })
  }
  if (ctx.op === 'readNotifications') {
    const { kind } = ctx.body as Schema['ReadNotifications']
    const ids = (await list(ctx))
      .filter((item) => !item.read && (!kind || kind === item.kind))
      .map((item) => item.id)
    const result = await ctx.db.query(
      'UPDATE notices SET read_at=now() WHERE tenant_id=$1 AND member_id=$2 AND id=ANY($3::text[]) AND read_at IS NULL',
      [ctx.tenant, ctx.member, ids],
    )
    return ok({ count: result.rowCount })
  }
  const note = (await list(ctx, false, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
  await ctx.db.query(
    'UPDATE notices SET read_at=coalesce(read_at,now()) WHERE tenant_id=$1 AND member_id=$2 AND id=$3',
    [ctx.tenant, ctx.member, note.id],
  )
  return ok({ ...note, read: true })
}
