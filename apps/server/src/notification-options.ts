import { createECDH, ECDH } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Schema } from '@mingle/contracts'
import { local, pilot } from './config'
import { type Access, fail, ok } from './core'
import { firebase } from './phone-push'

type Options = Schema['NotificationOptions']
const defaults: Options = {
  pushTypes: ['direct', 'mail', 'assigned', 'approvalRequest', 'attendance'],
  preview: 'hidden',
  sound: true,
  quiet: false,
  days: [1, 2, 3, 4, 5, 6, 7],
  start: '22:00',
  end: '08:00',
}
type Vapid = { subject: string; publicKey: string; privateKey: string }
let keys: Vapid | null | undefined

export function vapidKeys() {
  if (keys !== undefined) return keys
  try {
    const data: Vapid = JSON.parse(
      pilot ? (process.env.MINGLE_VAPID ?? '') : readFileSync(resolve(local, 'vapid.json'), 'utf8'),
    )
    const pair = createECDH('prime256v1')
    pair.setPrivateKey(Buffer.from(data.privateKey, 'base64url'))
    if (
      pair.getPublicKey().toString('base64url') !== data.publicKey ||
      !/^(mailto:|https:\/\/)\S+$/.test(data.subject)
    )
      throw Error('Invalid VAPID configuration')
    keys = data
  } catch {
    keys = null
  }
  return keys
}

// A subscription must never turn the worker into a generic URL fetcher.
export function validRegistration(registration: Schema['WebPushRegistration']) {
  try {
    const { endpoint, p256dh, auth } = registration
    const url = new URL(endpoint)
    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      url.href !== endpoint ||
      !/^\/[A-Za-z0-9_:/.-]+$/.test(url.pathname)
    )
      return false
    const allowed =
      (url.hostname === 'fcm.googleapis.com' && /^\/(fcm\/send|wp)\/.+/.test(url.pathname)) ||
      (url.hostname === 'updates.push.services.mozilla.com' && url.pathname.startsWith('/wpush/')) ||
      url.hostname === 'web.push.apple.com' ||
      /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname)
    const point = Buffer.from(p256dh, 'base64url')
    return (
      allowed &&
      point.length === 65 &&
      point[0] === 4 &&
      Buffer.from(auth, 'base64url').length === 16 &&
      ECDH.convertKey(point, 'prime256v1', undefined, undefined, 'uncompressed').toString('base64url') ===
        p256dh
    )
  } catch {
    return false
  }
}

/** Whether this server can send to the device now. */
export function reachable(registration: Schema['PushRegistration']) {
  if ('endpoint' in registration) return !!vapidKeys() && validRegistration(registration)
  return registration.platform === 'windows' || !!firebase()
}

export async function notificationSettings(ctx: Access) {
  const params = [ctx.tenant, ctx.member, ctx.params.id]
  const key = vapidKeys()?.publicKey ?? null
  if (ctx.op === 'saveNotificationSettings') {
    const { options, subscription } = ctx.body as Schema['NotificationInput']
    if ((options.quiet && options.start === options.end) || (subscription && !reachable(subscription)))
      fail(422, 'INVALID_INPUT')
    const { pushTypes, ...settings } = options
    const member = [ctx.tenant, ctx.member]
    await ctx.db.query(
      `INSERT INTO notification_preferences(tenant_id,member_id,muted) VALUES ($1,$2,'{}')
       ON CONFLICT DO NOTHING`,
      member,
    )
    // Keep old account-wide opt-outs on every other device when this one changes.
    const {
      rows: [previous],
    } = await ctx.db.query<{ muted: string[] }>(
      'SELECT muted FROM notification_preferences WHERE tenant_id=$1 AND member_id=$2 FOR UPDATE',
      member,
    )
    if (previous.muted.length) {
      await ctx.db.query(
        `UPDATE notification_devices d
         SET enabled_types=ARRAY(SELECT t FROM unnest(d.enabled_types) t WHERE NOT t=ANY($3::text[]))
         WHERE tenant_id=$1 AND member_id=$2 AND enabled_types && $3::text[]`,
        [...member, previous.muted],
      )
      await ctx.db.query(
        "UPDATE notification_preferences SET muted='{}' WHERE tenant_id=$1 AND member_id=$2",
        member,
      )
    }
    await ctx.db.query(
      `INSERT INTO notification_devices(tenant_id,member_id,device_id,options,enabled_types)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,member_id,device_id)
      DO UPDATE SET options=excluded.options,enabled_types=excluded.enabled_types`,
      [...params, settings, pushTypes],
    )
    // Invalidate in-flight references on opt-out, account switch or privacy change.
    await ctx.db.query(
      `DELETE FROM push_subscriptions WHERE tenant_id=$1 AND member_id=$2
      AND (device_id=$3 OR registration->>'endpoint'=$4 OR registration->>'token'=$5)`,
      [
        ...params,
        subscription && 'endpoint' in subscription ? subscription.endpoint : null,
        subscription && 'token' in subscription ? subscription.token : null,
      ],
    )
    if (subscription)
      await ctx.db.query(
        `INSERT INTO push_subscriptions(tenant_id,member_id,device_id,session_digest,registration)
      VALUES($1,$2,$3,$4,$5)`,
        [...params, ctx.sid, subscription],
      )
  }
  const {
    rows: [row],
  } = await ctx.db.query<{
    muted: string[]
    options: Omit<Options, 'pushTypes'> | null
    types: Options['pushTypes'] | null
    registration: Schema['PushRegistration'] | null
  }>(
    `SELECT p.muted,d.options - 'modes' AS options,d.enabled_types AS types,s.registration FROM notification_preferences p
      LEFT JOIN notification_devices d ON d.tenant_id=p.tenant_id AND d.member_id=p.member_id AND d.device_id=$3
      LEFT JOIN push_subscriptions s ON s.tenant_id=d.tenant_id AND s.member_id=d.member_id AND s.device_id=d.device_id AND s.session_digest=$4
      WHERE p.tenant_id=$1 AND p.member_id=$2`,
    [...params, ctx.sid],
  )
  const pushTypes = (row?.types ?? defaults.pushTypes).filter((type) => !row?.muted.includes(type))
  return ok({
    options: { ...(row?.options ?? defaults), pushTypes },
    enabled: !!row?.registration && reachable(row.registration),
    configured: !!row?.options,
    publicKey: key,
    phone: !!firebase(),
  } satisfies Schema['NotificationSettings'])
}

export function quietAt(options: Omit<Options, 'pushTypes'>, zone: string, at: Date) {
  if (!options.quiet) return false
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const part = (name: string) => parts.find((p) => p.type === name)?.value
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(part('weekday') ?? '') || 7
  const time = part('hour') + ':' + part('minute')
  const { start, end, days } = options
  if (start < end) return days.includes(day) && time >= start && time < end
  return (days.includes(day) && time >= start) || (days.includes(day === 1 ? 7 : day - 1) && time < end)
}
