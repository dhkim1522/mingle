import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seoul = (date, time = '00:00') => `${date}T${time}:00+09:00`
const midnight = (date) => seoul(date)

// 다른 검사는 오늘에서 며칠 뒤의 근무일을 쓴다. 그날이 공휴일이어도 결과가 같도록 모든 공휴일에 근무하게 둔다.
export const workEveryDay = (origin) =>
  fixture(origin, (db) =>
    db.query(`INSERT INTO holiday_workdays(tenant_id,day)
      SELECT t.id,d::date FROM tenants t, generate_series('2026-01-01'::date,'2029-12-31','1 day') d
      ON CONFLICT DO NOTHING`),
  )

async function publicDays({ admin, colleague, employee, outsider }) {
  await employee.get('/admin/holidays?year=2027', 403)
  await employee.request('PUT', '/admin/holidays/2027-05-05', { off: false }, 403)
  const list = await admin.get('/admin/holidays?year=2027')
  assert.deepEqual(list.years, { first: 2026, last: Math.max(2027, new Date().getFullYear()) })
  assert.equal(list.holidays.length, 24)
  assert.ok(list.holidays.every(({ off }) => off))
  assert.deepEqual(
    list.holidays.slice(1, 5).map(({ date, name }) => [date, name]),
    [
      ['2027-02-06', '설날 연휴'],
      ['2027-02-07', '설날'],
      ['2027-02-08', '설날 연휴'],
      ['2027-02-09', '대체공휴일'],
    ],
  )
  await admin.get('/admin/holidays?year=2025', 422)
  await admin.get('/admin/holidays?year=20270', [400, 422])

  const set = (user, date, off, status = 200, headers) =>
    user.request('PUT', '/admin/holidays/' + date, { off }, status, headers)
  assert.equal(await set(admin, '2027-05-06', false, 404), 'NOT_FOUND')
  await set(admin, '2027-02-30', false, [400, 422])
  const receipt = { 'Idempotency-Key': randomUUID() }
  assert.equal((await set(admin, '2027-05-05', false, 200, receipt)).off, false)
  assert.equal((await set(admin, '2027-05-05', false, 200, receipt)).off, false)
  // Two administrators at once, on the same day and on different ones: nothing is lost.
  await Promise.all([
    set(admin, '2027-05-05', false),
    set(colleague, '2027-05-05', false),
    set(colleague, '2027-05-13', false),
  ])
  const off = async (user) =>
    (await user.get('/admin/holidays?year=2027')).holidays.filter((day) => !day.off).map(({ date }) => date)
  assert.deepEqual(await off(admin), ['2027-05-05', '2027-05-13'])
  assert.deepEqual(await off(outsider), [], 'another company keeps its own days')
  await set(admin, '2027-05-13', true)
  const log = (await admin.get('/admin/change-history?category=holiday')).items
  assert.deepEqual(
    log.map(({ detail }) => [detail.name, detail.before, detail.after]),
    [
      ['2027. 5. 13. 부처님오신날', '근무하는 날', '쉬는 날'],
      ['2027. 5. 13. 부처님오신날', '쉬는 날', '근무하는 날'],
      ['2027. 5. 5. 어린이날', '쉬는 날', '근무하는 날'],
    ],
    'saving the same value again is not a change',
  )
  assert.ok(log.every(({ actor }) => actor.kind === 'member' && actor.displayName))
}

async function closures({ admin, colleague, employee, outsider }) {
  const path = '/admin/closures'
  const day = { name: '창립기념일', startsOn: '2027-06-11', endsOn: '2027-06-11', yearly: true }
  await employee.post(path, day, 403)
  for (const [bad, status] of [
    [{ ...day, name: ' ' }, 422],
    [{ ...day, name: '가'.repeat(51) }, 422],
    [{ ...day, endsOn: '2027-06-10' }, 422],
    [{ ...day, endsOn: '2028-06-10' }, 422],
    [{ ...day, startsOn: '2025-12-31', endsOn: '2025-12-31' }, 422],
    [{ ...day, startsOn: '2027-02-29' }, 422],
  ])
    await admin.post(path, bad, status)
  const key = { 'Idempotency-Key': randomUUID() }
  const made = await admin.post(path, day, 201, key)
  assert.equal((await admin.post(path, day, 201, key)).id, made.id)
  // Nobody else reads or changes it, not even another company's administrator who knows its ID.
  await employee.request('PUT', `${path}/${made.id}`, day, 403, match(made))
  await outsider.request('PUT', `${path}/${made.id}`, day, 404, match(made))
  await outsider.request('DELETE', `${path}/${made.id}`, undefined, 404, match(made))
  assert.deepEqual((await outsider.get('/admin/holidays?year=2027')).closures, [])

  await admin.request('PUT', `${path}/${made.id}`, day, 428)
  const edits = await Promise.all(
    [admin, colleague].map((user, index) =>
      user.request('PUT', `${path}/${made.id}`, { ...day, name: `창립일 ${index}` }, [200, 412], match(made)),
    ),
  )
  assert.equal(edits.filter((result) => result === 'VERSION_CONFLICT').length, 1)
  const kept = edits.find((result) => result !== 'VERSION_CONFLICT')
  const back = await admin.request('PUT', `${path}/${made.id}`, day, 200, match(kept))

  // A summer break is one entry of five days. A year-end one crosses into the next year.
  const summer = await admin.post(path, {
    name: '여름 휴무',
    startsOn: '2027-07-26',
    endsOn: '2027-07-30',
    yearly: false,
  })
  const winter = await admin.post(path, {
    name: '연말 휴무',
    startsOn: '2026-12-30',
    endsOn: '2027-01-04',
    yearly: true,
  })
  const shown = async (year) =>
    (await admin.get('/admin/holidays?year=' + year)).closures.map(({ from, through, closure }) => [
      closure.name,
      from,
      through,
    ])
  assert.deepEqual(await shown(2026), [['연말 휴무', '2026-12-30', '2027-01-04']])
  assert.deepEqual(await shown(2027), [
    ['연말 휴무', '2026-12-30', '2027-01-04'],
    ['창립기념일', '2027-06-11', '2027-06-11'],
    ['여름 휴무', '2027-07-26', '2027-07-30'],
    ['연말 휴무', '2027-12-30', '2028-01-04'],
  ])

  // Every member sees the same days. A public holiday that is worked is not one of them.
  const month = async (user, from, to) =>
    (await user.get(`/company/calendar?from=${from}&to=${to}`)).holidays.map(({ date, name }) => date + name)
  assert.deepEqual(await month(employee, '2027-05-01', '2027-06-12'), [
    '2027-05-01노동절',
    '2027-05-03대체공휴일',
    '2027-05-13부처님오신날',
    '2027-06-06현충일',
    '2027-06-11창립기념일',
  ])
  assert.deepEqual(await month(employee, '2026-12-31', '2027-01-03'), [
    '2026-12-31연말 휴무',
    '2027-01-01신정',
    '2027-01-01연말 휴무',
    '2027-01-02연말 휴무',
  ])
  // It repeats in years whose public holidays are not known yet, but never before it began.
  assert.deepEqual(await month(employee, '2031-06-01', '2031-07-01'), ['2031-06-11창립기념일'])
  assert.deepEqual(await month(employee, '2026-06-07', '2026-07-01'), [])
  assert.ok((await month(outsider, '2027-05-01', '2027-06-12')).includes('2027-05-05어린이날'))
  assert.ok(!(await month(outsider, '2027-05-01', '2027-06-12')).includes('2027-06-11창립기념일'))

  const leap = await admin.post(
    path,
    {
      name: '윤일 휴무',
      startsOn: '2028-02-29',
      endsOn: '2028-02-29',
      yearly: true,
    },
    new Date().getFullYear() > 2027 ? 201 : 422,
  )
  if (leap.id) await admin.request('DELETE', `${path}/${leap.id}`, undefined, 204, match(leap))
  return { founding: back, summer, winter }
}

async function deductions({ origin, admin, employee, employeeId, adminId, made }) {
  const count = (period, status = 200) =>
    employee.post('/me/leave-preview', { leaveType: 'personal', unit: 'day', ...period }, status)
  const days = (from, to) => ({ startsAt: midnight(from), endsAt: midnight(to) })
  const worth = async (period) => {
    const { workdays, scheduledMinutes } = await count(period)
    return [workdays, scheduledMinutes]
  }
  // Friday to Wednesday over 설날: the weekend, 월 and the substitute 화 are all off.
  assert.deepEqual(await worth(days('2027-02-05', '2027-02-11')), [2, 960])
  assert.equal(await count(days('2027-02-08', '2027-02-10'), 422), 'INVALID_LEAVE_PERIOD')
  // 어린이날 is worked here, 부처님오신날 is not.
  assert.deepEqual(await worth(days('2027-05-05', '2027-05-06')), [1, 480])
  await count(days('2027-05-13', '2027-05-14'), 422)
  assert.deepEqual(await worth(days('2027-07-23', '2027-08-03')), [2, 960])
  // The year-end break takes 12-30 to 1-4; the 5th is the first day back.
  assert.deepEqual(await worth(days('2026-12-29', '2027-01-06')), [2, 960])
  // The last day a date can hold, inside a yearly closure, is refused instead of counted without an end.
  const yearEnd = await admin.post('/admin/closures', {
    name: '연말 휴무',
    startsOn: '2026-12-28',
    endsOn: '2026-12-31',
    yearly: true,
  })
  await count(days('9999-12-30', '9999-12-31'), 422)
  await count(days('2027-01-04', '2031-01-04'), 422)
  await employee.get('/company/calendar?from=9999-12-01&to=9999-12-31')
  await admin.request('DELETE', '/admin/closures/' + yearEnd.id, undefined, 204, match(yearEnd))
  // Half days and hours on a day off have nothing to take.
  const hours = (date, from, to, unit) => ({ unit, startsAt: seoul(date, from), endsAt: seoul(date, to) })
  for (const [unit, from, to] of [
    ['halfDay', '09:00', '14:00'],
    ['hour', '14:00', '16:00'],
  ]) {
    assert.equal(await count(hours('2027-06-11', from, to, unit), 422), 'INVALID_LEAVE_PERIOD')
    await count(hours('2027-06-10', from, to, unit))
  }
  // A night shift belongs to the day it starts on: 5-12 runs into the holiday, 5-13 is the holiday's own.
  const night = (from, to) => ({
    workMode: 'shiftNight',
    startsAt: seoul(from, '22:00'),
    endsAt: seoul(to, '06:00'),
  })
  assert.deepEqual(await worth(night('2027-05-12', '2027-05-13')), [1, 420])
  await count(night('2027-05-13', '2027-05-14'), 422)
  // So do its hours after midnight, although the day they are on is worked.
  const early = (date) => ({ workMode: 'shiftNight', ...hours(date, '04:00', '06:00', 'hour') })
  assert.deepEqual(await worth(early('2027-05-13')), [1, 120])
  assert.equal(await count(early('2027-05-14'), 422), 'INVALID_LEAVE_PERIOD')
  // The company's own midnight decides, whatever offset the instants are written in.
  assert.deepEqual(
    await worth({ startsAt: '2027-02-04T15:00:00.000Z', endsAt: '2027-02-05T15:00:00.000Z' }),
    [1, 480],
  )
  await fixture(origin, (db) => db.query("UPDATE tenants SET time_zone='America/New_York' WHERE id='sand'"))
  try {
    assert.deepEqual(
      await worth({ startsAt: '2027-02-04T00:00:00-05:00', endsAt: '2027-02-11T00:00:00-05:00' }),
      [3, 1440],
    )
  } finally {
    await fixture(origin, (db) => db.query("UPDATE tenants SET time_zone='Asia/Seoul' WHERE id='sand'"))
  }

  // Approved leave keeps its days and its deduction when a holiday is added or removed afterwards.
  const base = `/hr/records/${employeeId}`
  const balance = async () =>
    (await admin.get(base + '/leave-balances')).items.find(
      (item) => item.leaveType === 'manual' && item.fromDate <= '2027-08-11' && item.untilDate > '2027-08-11',
    )
  const adjust = async (minutes) => {
    const now = await balance()
    const { fromDate, untilDate } = now
    const body = {
      kind: 'adjustment',
      minutes,
      leaveType: 'manual',
      fromDate,
      untilDate,
      reason: '휴일 검증',
    }
    await admin.post(base + '/leave-entries', body, 201, match(now))
  }
  await adjust(2400)
  const period = { leaveType: 'manual', unit: 'day', ...days('2027-08-11', '2027-08-13') }
  const request = async () => {
    const seen = await employee.post('/me/leave-preview', period, 200)
    const { workPolicyVersion, leavePolicyVersion } = seen
    return employee.post('/me/leaves', { period, workPolicyVersion, leavePolicyVersion })
  }
  const { approval } = await employee.get('/me/policies')
  const submit = async (leave, status = 200) => {
    const doc = await employee.get('/approvals/' + leave.approvalId)
    const stages = [{ mode: 'sequential', approverIds: [adminId] }]
    const body = { policyVersion: approval.version, stages, referenceIds: [] }
    return employee.post(`/approvals/${doc.id}/submit`, body, status, match(doc))
  }
  const leave = await request()
  assert.equal(leave.minutesToDebit, 960)
  const closed = { name: '임시 휴무', startsOn: '2027-08-12', endsOn: '2027-08-12', yearly: false }
  // A draft counted before the change has to be looked at again before it is sent.
  let closure = await admin.post('/admin/closures', closed)
  assert.equal(await submit(leave, 409), 'POLICY_CHANGED')
  await admin.request('DELETE', '/admin/closures/' + closure.id, undefined, 204, match(closure))
  const sent = await submit(leave)
  // Once sent, the approvers decide on what they were shown.
  closure = await admin.post('/admin/closures', closed)
  const before = (await balance()).remainingMinutes
  await admin.post(
    `/approvals/${sent.id}/decisions`,
    { stepId: sent.steps[0].id, decision: 'approve' },
    200,
    match(sent),
  )
  const settled = async () => {
    const { state, duration, minutesToDebit } = await employee.get('/me/leaves/' + leave.id)
    return [state, duration, minutesToDebit, (await balance()).remainingMinutes]
  }
  const approved = ['approved', { days: 2, minutes: 960 }, 960, before - 960]
  assert.deepEqual(await settled(), approved)
  await admin.request('DELETE', '/admin/closures/' + closure.id, undefined, 204, match(closure))
  assert.deepEqual(await settled(), approved)
  const live = await employee.get('/me/leaves/' + leave.id)
  await employee.post(
    `/me/leaves/${leave.id}/cancel`,
    { reason: '휴일 검증 끝' },
    [204, 200, 409],
    match(live),
  )
  const left = (await balance()).remainingMinutes
  if (left) await adjust(-left + (before - 2400))

  for (const item of [made.summer, made.winter])
    await admin.request('DELETE', '/admin/closures/' + item.id, undefined, 204, match(item))
  await admin.request('DELETE', '/admin/closures/' + made.summer.id, undefined, 404, match(made.summer))
}

// 예정 근무: 오늘이 휴일이면 홈에서 늦었다고 하지 않는다.
async function today({ admin, employee }) {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
  const { daysOff } = (await employee.get('/me/policies')).work
  const closure = await admin.post('/admin/closures', {
    name: '오늘 휴무',
    startsOn: date,
    endsOn: date,
    yearly: false,
  })
  const after = (await employee.get('/me/policies')).work.daysOff
  assert.deepEqual(after, [...new Set([...daysOff, date])].sort())
  // Closing for the day never stops someone who does work.
  return closure
}

async function screens({ browser, origin, keys, admin }) {
  const page = await browser.newPage()
  const member = await browser.newPage()
  try {
    for (const one of [page, member]) one.setDefaultTimeout(8000)
    // Earlier checks may have clocked in and out today. The day is shown as before the first clock-in.
    await member.route('**/v1/me/shifts/current', async (route) => {
      const response = await route.fetch()
      const none = { active: null, latestCompleted: null }
      await route.fulfill({ response, json: { ...(await response.json()), ...none } })
    })
    await loginPage(member, origin, keys, 'yun')
    // The usual hours are not shown on a day off, and working is still possible.
    await expect(member.getByRole('button', { name: '출근하기', exact: true })).toBeVisible()
    await expect(member.locator('.home-meter small')).toHaveText(['', ''])
    await loginPage(page, origin, keys, 'min')
    await page.goto(origin + '/admin')
    const btn = (name, root = page) => root.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const row = (text) => page.locator('.ma-holidays li').filter({ hasText: text })
    await btn('회사 설정').first().click()
    await btn('휴일').click()
    const year = page.locator('.ma-holidays h2')
    while ((await year.textContent()) !== '2026년') await btn('이전 해').click()
    await expect(btn('이전 해')).toBeDisabled()
    await btn('다음 해').click()
    await expect(year).toHaveText('2027년')
    await expect(row('어린이날')).toContainText('5월 5일수어린이날')
    const children = page.getByRole('switch', { name: '5월 5일 어린이날 휴일' })
    await expect(children).not.toBeChecked()
    await children.click()
    await expect(children).toBeChecked()
    await expect
      .poll(
        async () =>
          (await admin.get('/admin/holidays?year=2027')).holidays.find((d) => d.date === '2027-05-05').off,
      )
      .toBe(true)
    // A failed save puts the switch back and says so.
    await page.route('**/v1/admin/holidays/2027-05-05', (route) => route.abort())
    await children.click()
    await expect(page.locator('.ma-holidays').getByRole('alert')).toBeVisible()
    await expect(children).toBeChecked()
    await page.unroute('**/v1/admin/holidays/2027-05-05')

    // Two dates, one name. The end follows the start until it is chosen.
    await btn('휴무일 추가').click()
    await btn('추가', dialog).click()
    for (const text of ['이름을 입력해 주세요.', '시작 날짜를 선택해 주세요.', '끝 날짜를 선택해 주세요.'])
      await expect(dialog.getByText(text)).toBeVisible()
    await dialog.getByLabel('이름').fill('여름 휴무')
    await dialog.getByLabel('시작 날짜').fill('2025-07-26')
    await btn('추가', dialog).click()
    await expect(dialog.getByText(/^2026년부터 \d{4}년 사이로 선택해 주세요\.$/)).toBeVisible()
    await dialog.getByLabel('시작 날짜').fill('2027-07-26')
    await expect(dialog.getByLabel('끝 날짜')).toHaveValue('2027-07-26')
    await dialog.getByLabel('끝 날짜').fill('2027-07-25')
    await btn('추가', dialog).click()
    await expect(dialog.getByText(/^끝 날짜는 시작 날짜와 같거나/)).toBeVisible()
    await dialog.getByLabel('끝 날짜').fill('2027-07-30')
    await btn('추가', dialog).click()
    await expect(dialog).toHaveCount(0)
    await expect(row('여름 휴무')).toContainText('7월 26일월여름 휴무7월 30일까지회사 휴무일')

    // Someone else changed it first: refused, and the list behind is read again.
    const { closure } = (await admin.get('/admin/holidays?year=2027')).closures.find(
      (item) => item.closure.name === '여름 휴무',
    )
    await btn('여름 휴무 수정').click()
    const { id, version: _version, etag: _etag, ...rest } = closure
    await admin.request('PUT', '/admin/closures/' + id, { ...rest, name: '하계 휴무' }, 200, match(closure))
    await dialog.getByLabel('이름').fill('내 이름')
    await btn('저장', dialog).click()
    await expect(dialog.getByText(/다른 사람이 먼저 수정했어요/)).toBeVisible()
    await page.keyboard.press('Escape')
    await btn('나가기').click()
    await btn('하계 휴무 수정').click()
    await btn('삭제', dialog).click()
    await expect(row('하계 휴무')).toHaveCount(0)
    await btn('되돌리기').click()
    await expect(row('하계 휴무')).toBeVisible()
    await btn('보안').first().click()
    await expect(page.getByText('하계 휴무 휴무일 추가').first()).toBeVisible()

    // The same days on everyone's calendar, in red with their names, without a reload.
    await member.getByRole('button', { name: '일정', exact: true }).click()
    const heading = member.locator('.msw-month h2')
    const step = (name) => member.getByRole('button', { name, exact: true }).click()
    const target = 2027 * 12 + 7
    for (;;) {
      const [y, m] = (await heading.textContent()).match(/\d+/g).map(Number)
      if (y * 12 + m === target) break
      await step(y * 12 + m < target ? '다음 달' : '이전 달')
    }
    const day = (date) => member.locator(`section[aria-label="${date}"]`)
    await expect(day('2027-07-26').getByText('하계 휴무')).toBeVisible()
    await expect(day('2027-07-19').getByText('대체공휴일')).toBeVisible()
    const color = (date) =>
      day(date)
        .locator('.msw-date')
        .evaluate((node) => getComputedStyle(node).color)
    assert.equal(await color('2027-07-19'), 'rgb(183, 48, 76)')
    assert.notEqual(await color('2027-07-20'), await color('2027-07-19'))
    await admin.request('PUT', '/admin/holidays/2027-07-19', { off: false })
    await expect(day('2027-07-19').getByText('대체공휴일')).toHaveCount(0)
    assert.equal(await color('2027-07-19'), await color('2027-07-20'))
  } finally {
    await page.close()
    await member.close()
  }
}

// 휴일: 연도별 공휴일과 회사 휴무일이 캘린더, 예정 근무, 휴가 차감에 똑같이 반영되는지 확인한다.
export async function holidaysTest(origin, keys, browser) {
  const [admin, colleague, employee, outsider] = [api(origin), api(origin), api(origin), api(origin)]
  const adminId = (await admin.login('min', keys.min, 'sand'))[0].membershipId
  await colleague.login('min', keys.min, 'sand')
  const employeeId = (await employee.login('yun', keys.yun, 'sand'))[0].membershipId
  await outsider.login('jin', keys.jin, 'moon')
  await fixture(origin, (db) => db.query('DELETE FROM holiday_workdays'))
  const people = { origin, browser, keys, admin, colleague, employee, employeeId, adminId, outsider }
  try {
    await publicDays(people)
    const made = await closures(people)
    await deductions({ ...people, made })
    await today(people)
    await screens(people)
  } finally {
    await fixture(origin, (db) => db.query('DELETE FROM company_closures'))
    await workEveryDay(origin)
  }
}
