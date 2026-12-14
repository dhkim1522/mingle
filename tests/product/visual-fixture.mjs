// Only the disposable, seeded UI run uses a fixed date. Auth and database clocks stay real.
export const visualInstant = '2026-12-14T03:00:00.000Z'

export async function fixDisplayTime(page, origin) {
  await page.clock.setFixedTime(new Date(visualInstant))
  await page.route(origin + '/v1/me/shifts/current', async (route) => {
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    const snapshot = await response.json()
    await route.fulfill({ response, json: { ...snapshot, serverTime: visualInstant } })
  })
}
