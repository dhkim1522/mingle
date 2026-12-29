// Only the disposable, seeded UI run uses a fixed date. Auth and database clocks stay real.
export const visualInstant = '2026-12-14T03:00:00.000Z'

export async function fixDisplayTime(page, origin) {
  await page.clock.setFixedTime(new Date(visualInstant))
  // On the context, so page.unrouteAll() between screens leaves these in place.
  const context = page.context()
  // The audit trail would include the login time and the previous test profile's logout.
  await context.route(origin + '/v1/platform/audit?*', (route) =>
    route.fulfill({
      json: {
        items: [
          { id: 'visual-login', ownerId: 'owner', action: 'login', result: 'allowed', at: visualInstant },
        ],
        nextCursor: null,
      },
    }),
  )
  // An access ends ten minutes after the shown time, not after the server's.
  await context.route(origin + '/v1/platform/tenant-sessions', async (route) => {
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    const expiresAt = new Date(Date.parse(visualInstant) + 600_000).toISOString()
    await route.fulfill({ response, json: { ...(await response.json()), expiresAt } })
  })
  const serverYear = Number(
    new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date()),
  )
  const delta = Number(visualInstant.slice(0, 4)) - serverYear
  const shift = (date, years) => String(Number(date.slice(0, 4)) + years) + date.slice(4)
  await context.route(/\/v1\/(me|hr\/records\/[^/]+)\/leave-(balances|entries)(\?|$)/, async (route) => {
    const url = new URL(route.request().url())
    for (const key of ['from', 'to']) {
      const date = url.searchParams.get(key)
      if (date) url.searchParams.set(key, shift(date, -delta))
    }
    const response = await route.fetch({ url: url.href })
    if (!response.ok()) return route.fulfill({ response })
    const data = await response.json()
    for (const item of data.items) {
      item.fromDate = shift(item.fromDate, delta)
      item.untilDate = shift(item.untilDate, delta)
      if (item.at) item.at = visualInstant
    }
    await route.fulfill({ response, json: data })
  })
  await context.route(origin + '/v1/me/shifts/current', async (route) => {
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    const snapshot = await response.json()
    await route.fulfill({ response, json: { ...snapshot, serverTime: visualInstant } })
  })
  await context.route(origin + '/v1/me/home', async (route) => {
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    const today = visualInstant.slice(0, 10)
    await route.fulfill({ response, json: { ...(await response.json()), today, serverTime: visualInstant } })
  })
}
