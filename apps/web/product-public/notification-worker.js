// No fetch handler or cached account data. A push only identifies a delivery.
// Always ask the current session what can be displayed, including on click.
const identifier = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)
let generation = 0

async function preview(data) {
  if (!data || !identifier(data.id) || !identifier(data.membershipId)) return
  const response = await fetch('/v1/notifications/push/' + data.id, {
    credentials: 'same-origin',
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'X-Membership-Id': data.membershipId },
  })
  if (response.ok) return response.json()
}

async function show(data) {
  const version = generation
  const value = await preview(data)
  if (!value || !identifier(value.notificationId) || version !== generation) return
  const tag = 'mingle-' + value.notificationId
  await self.registration.showNotification(value.title, {
    body: value.body,
    tag,
    icon: '/mingle.svg',
    silent: !value.sound,
    data: { id: data.id, membershipId: data.membershipId },
  })
  // The account can change while the OS is presenting the notification.
  if (generation !== version) await clearNotifications({ tag })
}

async function clearNotifications(filter) {
  for (const item of await self.registration.getNotifications(filter)) item.close()
}

async function openNotification(data) {
  const version = generation
  const value = await preview(data)
  if (!value || !identifier(value.notificationId) || version !== generation) return
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const client = windows.find(({ url }) => {
    const target = new URL(url)
    return target.origin === self.location.origin && target.pathname === '/app'
  })
  if (client) {
    client.postMessage({ type: 'mingle-open-notification', notificationId: value.notificationId })
    return client.focus()
  }
  return self.clients.openWindow('/app#notification=' + value.notificationId)
}

self.addEventListener('push', (event) => {
  if (event.data) event.waitUntil(show(event.data.json()))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  if (event.notification.data) event.waitUntil(openNotification(event.notification.data))
})
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'mingle-clear-notifications') return
  generation++
  event.waitUntil(clearNotifications())
})
