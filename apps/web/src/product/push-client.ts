import type { Schema } from '@mingle/contracts'

const scope = '/app'
const key = 'mingle.notification-device.v1'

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

export function pushPermission(): NotificationPermission | 'ios' | 'unsupported' {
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
    const registration = await navigator.serviceWorker?.getRegistration(scope)
    registration?.active?.postMessage({ type: 'mingle-clear-notifications' })
  } catch {
    // Blocked browser storage must not prevent sign-out or disable list settings.
  }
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
  if (!publicKey || pushPermission() !== 'granted') throw new Error('push unavailable')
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
  const registration = await worker()
  const { title, body } = sampleMessage(options.preview)
  await registration.showNotification(title, {
    body,
    icon: '/mingle.svg',
    tag: 'mingle-test',
    silent: !options.sound,
  })
}
