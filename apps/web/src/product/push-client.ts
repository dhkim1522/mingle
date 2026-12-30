import type { Schema } from '@mingle/contracts'
import type { Client } from './api'
import { appBeforePush, appPush } from './device'

const scope = '/app'
const key = 'mingle.notification-device.v1'
// An app turns push on by itself after every login, unless the person turned it off on this device.
const offKey = 'mingle.app-push-off.v1'
const tokenKey = 'mingle.app-push-token.v1'
type Settings = Schema['NotificationSettings']
/** `waiting`: the server cannot send to phones yet. `update`: the app is from before push. */
type Permission = NotificationPermission | 'ios' | 'unsupported' | 'waiting' | 'update'

// One browser installation can switch companies. The server separately binds
// this id to a membership, the current session and the browser subscription.
export function devicePath() {
  let id = localStorage.getItem(key)
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
    id = crypto.randomUUID()
    localStorage.setItem(key, id)
  }
  return '/notifications/devices/' + id
}

/** What this device allows now, or why it cannot have push. */
export async function pushPermission({
  publicKey,
  phone,
}: Pick<Settings, 'publicKey' | 'phone'>): Promise<Permission> {
  const app = appPush()
  if (app) {
    if (!app.windows && !phone) return 'waiting'
    if (appBeforePush()) return 'update'
    // Version 0.2.0 of the Windows app refuses these commands outside its first window.
    return app.permission().catch(() => 'update' as const)
  }
  return publicKey ? browserPermission() : 'unsupported'
}
export async function requestPermission(): Promise<NotificationPermission> {
  const app = appPush()
  if (app) return app.request()
  return Notification.permission === 'default' ? Notification.requestPermission() : Notification.permission
}

function browserPermission(): Permission {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (ios && !matchMedia('(display-mode: standalone)').matches) return 'ios'
  if (
    !window.isSecureContext ||
    !('Notification' in window) ||
    !('PushManager' in window) ||
    !('serviceWorker' in navigator)
  )
    return 'unsupported'
  return Notification.permission
}

async function worker() {
  const registration = await navigator.serviceWorker.register('/notification-worker.js', { scope })
  // Admin can also open personal settings. Container.ready may never resolve
  // there because only /app is controlled by the push worker.
  const pending = registration.installing ?? registration.waiting
  if (!registration.active && pending) {
    await new Promise<void>((resolve, reject) => {
      function check() {
        if (pending?.state !== 'activated' && pending?.state !== 'redundant') return
        pending.removeEventListener('statechange', check)
        if (pending.state === 'activated') resolve()
        else reject(new Error('push worker unavailable'))
      }
      pending.addEventListener('statechange', check)
      check()
    })
  }
  return registration
}

export async function clearPushNotifications() {
  try {
    const app = appPush()
    if (app) return void (await app.clear())
    const registration = await navigator.serviceWorker?.getRegistration(scope)
    registration?.active?.postMessage({ type: 'mingle-clear-notifications' })
  } catch {
    // Blocked browser storage must not prevent sign-out or disable list settings.
  }
}

/** After signing out there is nothing to receive, so closing the window ends the Windows app again. */
export async function leavePush() {
  await clearPushNotifications()
  await appPush()
    ?.keepRunning(false)
    .catch(() => undefined)
}

/** Remembers that the person turned push on or off here. A login alone never turns it back on. */
export async function rememberPush(
  enabled: boolean,
  subscription: Schema['NotificationInput']['subscription'],
) {
  const app = appPush()
  if (!app) return
  if (enabled) localStorage.removeItem(offKey)
  else localStorage.setItem(offKey, '1')
  if (subscription && 'token' in subscription) localStorage.setItem(tokenKey, subscription.token)
  await app.keepRunning(enabled).catch(() => undefined)
}

export async function startAppPush(client: Client) {
  const app = appPush()
  if (!app || localStorage.getItem(offKey)) return
  const path = devicePath()
  const settings = await client.request<Settings>(path)
  let permission = await pushPermission(settings)
  if (permission === 'default') permission = await app.request()
  if (permission !== 'granted') return
  const subscription = await app.register()
  // A login ends the previous registration, and Firebase replaces a phone's token now and then.
  if (
    !settings.enabled ||
    ('token' in subscription && subscription.token !== localStorage.getItem(tokenKey))
  ) {
    const body: Schema['NotificationInput'] = { options: settings.options, subscription }
    await client.request(path, { method: 'PUT', body, key: crypto.randomUUID() })
  }
  await rememberPush(true, subscription)
}

/** The Windows app hears only an identifier. The server decides now whether and what it may show. */
export async function showAppPush(client: Client, id: string) {
  const app = appPush()
  if (!app?.windows) return
  const { notificationId, ...note } = await client.request<Schema['PushPreview']>('/notifications/push/' + id)
  await app.show({ id: notificationId, ...note })
}

export async function unsubscribeDevice() {
  try {
    const registration = await navigator.serviceWorker?.getRegistration(scope)
    const current = await registration?.pushManager.getSubscription()
    await current?.unsubscribe()
  } catch {
    // The server has already revoked this device. Permissions may also be gone.
  }
}

export async function subscribeDevice(
  publicKey: string | null,
): Promise<{ subscription: Schema['PushRegistration']; created?: PushSubscription }> {
  const app = appPush()
  if (app) return { subscription: await app.register() }
  if (!publicKey || browserPermission() !== 'granted') throw new Error('push unavailable')
  const registration = await worker()
  const manager = registration.pushManager
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  let subscription = await manager.getSubscription()
  const current = subscription?.options?.applicationServerKey
  if (
    subscription &&
    current &&
    (current.byteLength !== key.length || new Uint8Array(current).some((byte, i) => byte !== key[i]))
  ) {
    await subscription.unsubscribe()
    subscription = null
  }
  const active =
    subscription ?? (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  const { endpoint, keys } = active.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) {
    if (!subscription) await active.unsubscribe()
    throw new Error('invalid subscription')
  }
  return {
    subscription: { endpoint, p256dh: keys.p256dh, auth: keys.auth },
    created: subscription ? undefined : active,
  }
}

export function sampleMessage(mode: Schema['NotificationOptions']['preview']) {
  return {
    title: mode === 'hidden' ? '밍글' : '이윤서',
    body: mode === 'full' ? '회의 자료 확인 부탁드려요.' : '새 메시지가 도착했어요.',
  }
}

export async function testNotification(options: Schema['NotificationOptions']) {
  const { title, body } = sampleMessage(options.preview)
  const app = appPush()
  if (app) return void (await app.show({ title, body, sound: options.sound }))
  const registration = await worker()
  await registration.showNotification(title, {
    body,
    icon: '/mingle.svg',
    tag: 'mingle-test',
    silent: !options.sound,
  })
}
