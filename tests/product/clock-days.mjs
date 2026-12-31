import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { fixture, loginPage, returnToTab } from './managed-login.mjs'

const dayMs = 86_400_000
const hourMs = 3_600_000
const match = (item) => ({ 'If-Match': item.etag })
const window = { start: '00:00', end: '09:00', endsNextDay: false }
const clock = (mode, workPolicyVersion = 1) => ({ mode, location: 'office', workPolicyVersion })

async function company(origin, keys, label, schedule) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, label)
  const { mode } = schedule
  await publish(admin, 'work', {
    ...workRules,
    dailyMinutes: 540,
    enabledModes: [mode],
    schedules: [{ breaks: [], ...schedule }],
  })
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const set = (sql, ...values) => fixture(origin, (db) => db.query(sql, [admin.tenantId, ...values]))
  // The server's clock cannot be moved, so the company moves to a time zone where it is that hour now.
  const moveTo = async (hour) => {
    const offset = ((hour - new Date().getUTCHours() + 36) % 24) - 12
    const zone = `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
    await set('UPDATE tenants SET time_zone=$2 WHERE id=$1', zone)
    await set("UPDATE business_policies SET effective_from='2026-01-01' WHERE tenant_id=$1")
    await set(
      `INSERT INTO holiday_workdays(tenant_id,day) SELECT $1,d::date
        FROM generate_series('2026-01-02'::date,'2029-12-31','1 day') d ON CONFLICT DO NOTHING`,
    )
    return new Date(Date.now() + offset * 3_600_000).toISOString().slice(0, 10)
  }
  const rule = (key, value) =>
    set(
      "UPDATE business_policies SET rules=jsonb_set(rules,$2::text[],$3::jsonb) WHERE tenant_id=$1 AND kind='work'",
      [key],
      JSON.stringify(value),
    )
  return { admin, team, moveTo, rule, set }
}
const after = (date, days = 1) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10)
const without = (date) => [1, 2, 3, 4, 5, 6, 7].filter((one) => one !== (new Date(date).getUTCDay() || 7))
const workDate = (origin, { id }) =>
  fixture(origin, async (db) => {
    const { rows } = await db.query('SELECT work_date::text AS day FROM staff_shifts WHERE id=$1', [id])
    return rows[0].day
  })

/** Which day a clock-in belongs to: days off under flexible hours, hours that begin at midnight, a new day. */
export async function clockDays(browser, origin, keys) {
  await flexibleDayOff(origin, keys)
  await fromMidnight(origin, keys)
  await newDay(browser, origin, keys)
}

export async function flexibleDayOff(origin, keys) {
  // Flexible hours limit the arrival on a work day only. A day off never stops a clock-in.
  const flexible = {
    mode: 'flexible',
    window: { start: '09:00', end: '18:00', endsNextDay: false },
    flexStartFrom: '08:00',
    flexStartTo: '10:00',
  }
  const flex = await company(origin, keys, '유연 휴무일', flexible)
  const [weekend, holiday] = await Promise.all(
    [
      ['ga', '가람'],
      ['na', '나래'],
    ].map(([id, name]) => flex.admin.colleague(id, name, [flex.team.id])),
  )
  const today = await flex.moveTo(14)
  assert.equal(await weekend.post('/me/shifts', clock('flexible'), 422), 'FLEX_WINDOW')
  await flex.rule('workdays', without(today))
  await weekend.post('/me/shifts', clock('flexible'))
  await flex.rule('workdays', [1, 2, 3, 4, 5, 6, 7])
  assert.equal(await holiday.post('/me/shifts', clock('flexible'), 422), 'FLEX_WINDOW')
  const closure = { name: '창립 기념일', startsOn: today, endsOn: today, yearly: false }
  await flex.admin.post('/admin/closures', closure)
  await holiday.post('/me/shifts', clock('flexible'))
}

export async function fromMidnight(origin, keys) {
  // Hours that begin at midnight: coming in shortly before belongs to the day that is about to begin.
  const midnight = await company(origin, keys, '자정 시작', { mode: 'fixed', window })
  const people = await Promise.all(
    [
      ['ga', '가람'],
      ['na', '나래'],
      ['da', '다온'],
      ['ra', '라온'],
      ['ba', '바다'],
    ].map(([id, name]) => midnight.admin.colleague(id, name, [midnight.team.id])),
  )
  const [early, evening, offNext, automatic, blocked] = people
  const eve = await midnight.moveTo(23)
  const shift = await early.post('/me/shifts', clock('fixed'))
  assert.equal(await workDate(origin, shift), after(eve))
  const ended = await early.post(`/me/shifts/${shift.id}/end`, undefined, 200, match(shift))
  assert.equal(ended.late, undefined)
  // Tomorrow is a day off: this is extra work of today.
  await midnight.rule('workdays', without(after(eve)))
  assert.equal(await workDate(origin, await offNext.post('/me/shifts', clock('fixed'))), eve)
  await midnight.rule('workdays', [1, 2, 3, 4, 5, 6, 7])
  // Refused outside the office, the request that follows is about the same day.
  const network = async (enabled) => {
    const path = '/admin/attendance-network'
    const state = await midnight.admin.get(path)
    const networks = [{ name: '본사', address: '203.0.113.10' }]
    await midnight.admin.request('PUT', path, { enabled, networks }, 200, match(state))
  }
  await network(true)
  assert.equal(await blocked.post('/me/shifts', clock('fixed'), 422), 'OUTSIDE_OFFICE')
  const { blockedAt } = await blocked.get('/me/shifts/current')
  await blocked.post('/me/shift-corrections', { requestedStart: blockedAt, reason: '외근' })
  await network(false)
  const { rows: asked } = await midnight.set(
    "SELECT blocked_shift->>'workDate' AS day FROM staff_requests WHERE tenant_id=$1",
  )
  assert.deepEqual(asked, [{ day: after(eve) }])
  // Where the clock-out records itself, today's hours are over but the next ones can begin.
  await midnight.rule('schedules', [{ mode: 'fixed', window, breaks: [], autoClockOut: true }])
  const { auto } = await automatic.get('/me/shifts/current')
  assert.equal(auto.closed, undefined)
  const own = await automatic.post('/me/shifts', clock('fixed'))
  assert.equal(await workDate(origin, own), after(eve))
  assert.equal(own.autoEndsAt, auto.endsAt)
  assert.ok(Date.parse(own.autoEndsAt) > Date.now() + 9 * 3_600_000)
  // Hours before, it is still today.
  await midnight.rule('schedules', [{ mode: 'fixed', window, breaks: [] }])
  const same = await midnight.moveTo(20)
  assert.equal(await workDate(origin, await evening.post('/me/shifts', clock('fixed'))), same)
}

/** The attendance screen is left open while the date changes, here on the last evening of a month. */
export async function newDay(browser, origin, keys) {
  const { admin, team } = await company(origin, keys, '켜 둔 화면', { mode: 'fixed', window })
  const user = await admin.colleague('ma', '마루', [team.id])
  const shift = await user.post('/me/shifts', clock('fixed'))
  await user.post(`/me/shifts/${shift.id}/end`, undefined, 200, match(shift))
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    // The server says it is 23:30 in Seoul on the last day of the month, and an hour later once it has passed.
    let ahead = Date.parse('2027-01-31T23:30:00+09:00') - Date.now()
    const recorded = ahead
    const moved = (at, by) => at && new Date(Date.parse(at) + by).toISOString()
    let asked = 0
    await page.route('**/v1/me/shifts/current', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      const last = json.latestCompleted
      asked++
      await route.fulfill({
        response,
        json: {
          ...json,
          serverTime: moved(json.serverTime, ahead),
          latestCompleted: {
            ...last,
            startedAt: moved(last.startedAt, recorded),
            endedAt: moved(last.endedAt, recorded),
          },
        },
      })
    })
    await page.clock.install()
    await loginPage(page, origin, { [user.email]: user.password }, user.email)
    await page.locator('nav').getByRole('button', { name: '근태', exact: true }).first().click()
    const panel = page.locator('.staff-clock')
    const records = page.locator('.staff-records')
    const month = records.locator('b').first()
    await expect(panel.getByText('퇴근 완료')).toBeVisible()
    await expect(month).toHaveText('2027년 1월')
    ahead += hourMs
    await page.clock.fastForward(hourMs)
    await expect(panel.getByText('출근 전')).toBeVisible()
    await expect(panel.getByRole('button', { name: '출근하기', exact: true })).toBeVisible()
    await expect(month).toHaveText('2027년 2월')
    // Someone looking at an earlier month stays there.
    await records.getByRole('button', { name: '이전 달' }).click()
    await expect(month).toHaveText('2027년 1월')
    ahead += 28 * dayMs
    const before = asked
    await returnToTab(page)
    await expect.poll(() => asked).toBeGreaterThan(before)
    await expect(records.getByRole('button', { name: '다음 달' })).toBeEnabled()
    await expect(month).toHaveText('2027년 1월')
  } finally {
    await context.close()
  }
}
