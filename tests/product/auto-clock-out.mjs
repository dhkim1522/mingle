import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, seoulDay, workRules } from './home.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const hourMs = 3_600_000
const match = (item) => ({ 'If-Match': item.etag })
const window = { start: '09:00', end: '18:00', endsNextDay: false }
const fixed = { mode: 'fixed', window, breaks: [], autoClockOut: true }
const rules = { ...workRules, schedules: [fixed] }
const clock = { mode: 'fixed', location: 'office', workPolicyVersion: 1 }

/** 퇴근 자동 기록: 퇴근 버튼이 없는 회사의 하루, 휴가, 연장근무 신청, 휴무일과 고객사 분리. */
export async function autoClockOutTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '자동 퇴근')
  const outsider = await freshCompany(origin, operator, keys.owner, '다른 회사')
  // Only fixed hours have an end to record.
  const flexible = { ...fixed, mode: 'flexible', flexStartFrom: '08:00', flexStartTo: '10:00' }
  const bad = { ...rules, enabledModes: ['flexible'], schedules: [flexible] }
  const policy = { rules: bad, reason: '시험', effectiveFrom: seoulDay() }
  const none = { 'If-Match': '"v0"' }
  assert.equal(await admin.request('PUT', '/admin/policies/work', policy, 422, none), 'INVALID_SCHEDULE')
  // Nor do hours that end the next day: a clock-in at 06:10 would be taken for the coming night.
  const nightly = { ...fixed, window: { start: '21:00', end: '06:00', endsNextDay: true } }
  const overnight = { ...policy, rules: { ...rules, allowOvernight: true, schedules: [nightly] } }
  assert.equal(await admin.request('PUT', '/admin/policies/work', overnight, 422, none), 'INVALID_SCHEDULE')
  await publish(admin, 'work', rules)
  await publish(admin, 'leave', {
    targetTeamIds: [],
    enabledUnits: ['day', 'halfDay', 'hour'],
    allowOverlap: false,
    leaveTypes: [
      {
        code: 'personal',
        name: '개인 휴가',
        paid: false,
        usesBalance: false,
        grantMode: 'none',
        carryLimitMinutes: 0,
        periodBasis: 'hireDate',
      },
    ],
  })
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'delegation', 'reference'],
    parallelRule: 'all',
    amountRoutes: [],
  })
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const lead = await admin.colleague('lead', '서지안', [team.id], { leadTeamIds: [team.id] })
  const [member, half, absent, off, resting, moved, morning, late, early] = await Promise.all(
    [
      ['yun', '이윤서'],
      ['half', '한가람'],
      ['absent', '박솔'],
      ['off', '정다온'],
      ['resting', '최하늘'],
      ['moved', '윤슬'],
      ['morning', '오하린'],
      ['late', '문이든'],
      ['early', '강이레'],
    ].map(([id, name]) => admin.colleague(id, name, [team.id])),
  )
  // The server's clock cannot be moved, so the company moves to a time zone where it is that hour now.
  let date, at
  const moveTo = async (hour) => {
    const offset = ((hour - new Date().getUTCHours() + 36) % 24) - 12
    date = new Date(Date.now() + offset * hourMs).toISOString().slice(0, 10)
    at = (time, days = 0) =>
      new Date(Date.parse(`${date}T${time}:00Z`) + (days * 24 - offset) * hourMs).toISOString()
    await fixture(origin, async (db) => {
      await db.query('UPDATE tenants SET time_zone=$2 WHERE id=$1', [
        admin.tenantId,
        `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`,
      ])
      await db.query("UPDATE business_policies SET effective_from='2026-01-01' WHERE tenant_id=$1", [
        admin.tenantId,
      ])
      await db.query("UPDATE members SET added_at='2020-01-01' WHERE tenant_id=$1", [admin.tenantId])
      await db.query(
        `INSERT INTO holiday_workdays(tenant_id,day) SELECT $1,d::date
          FROM generate_series('2026-01-02'::date,'2029-12-31','1 day') d ON CONFLICT DO NOTHING`,
        [admin.tenantId],
      )
    })
  }
  const day = (days = 0) => new Date(Date.parse(date) + days * 24 * hourMs).toISOString().slice(0, 10)
  // Hours pass by moving the record back.
  const pass = (shift, hours) =>
    fixture(origin, (db) =>
      db.query(
        `UPDATE staff_shifts SET started_at=started_at-$2::interval,effective_start=effective_start-$2::interval,
          auto_end=auto_end-$2::interval WHERE id=$1`,
        [shift.id, `${hours} hours`],
      ),
    )
  const workday = (...days) =>
    fixture(origin, (db) =>
      db.query(
        "UPDATE business_policies SET rules=jsonb_set(rules,'{workdays}',$2::jsonb) WHERE tenant_id=$1 AND kind='work'",
        [admin.tenantId, JSON.stringify(days)],
      ),
    )
  const current = (user) => user.get('/me/shifts/current')
  const state = async (user) =>
    (await lead.get('/members?limit=100')).items.find((m) => m.id === user.id).presence?.state
  async function leaveFrom(user, startsAt, endsAt, unit = 'hour') {
    const period = { leaveType: 'personal', unit, workMode: 'fixed', startsAt, endsAt }
    const { workPolicyVersion, leavePolicyVersion } = await user.post('/me/leave-preview', period, 200)
    const leave = await user.post('/me/leaves', { period, workPolicyVersion, leavePolicyVersion })
    const doc = await user.get('/approvals/' + leave.approvalId)
    const stages = [{ mode: 'sequential', approverIds: [admin.id] }]
    const sent = await user.post(
      `/approvals/${doc.id}/submit`,
      { policyVersion: 1, stages, referenceIds: [] },
      200,
      match(doc),
    )
    await admin.post(
      `/approvals/${doc.id}/decisions`,
      { stepId: sent.steps[0].id, decision: 'approve' },
      200,
      match(sent),
    )
  }

  // Before the hours begin, a whole day of leave already leaves nothing to clock in for.
  await moveTo(7)
  await leaveFrom(early, at('00:00'), at('00:00', 1), 'day')
  assert.equal(await early.post('/me/shifts', clock, 409), 'WORKDAY_OVER')

  // A work day: no clock-out to press, and late by the ten minutes early leaving has too.
  await moveTo(13)
  const shift = await member.post('/me/shifts', clock)
  assert.deepEqual([shift.autoEndsAt, shift.endedAt, shift.late], [at('18:00'), null, undefined])
  assert.equal((await member.get('/me/shifts/' + shift.id)).late, true)
  const open = await current(member)
  assert.deepEqual([open.auto, open.activeHours.endsAt], [{ endsAt: at('18:00') }, at('18:00')])
  assert.equal(await member.post(`/me/shifts/${shift.id}/end`, undefined, 409, match(shift)), 'SHIFT_CLOSED')
  assert.equal(await state(member), 'working')
  assert.equal(
    await member.post(
      '/me/overtime-requests',
      { date, startsAt: at('07:00'), endsAt: at('08:00'), reason: '회의' },
      409,
    ),
    'CONFLICT',
    'nothing beside a record that is still open',
  )

  // Leave approved after the clock-in brings the end forward, and cancelling it puts it back.
  const cut = await half.post('/me/shifts', clock)
  const calendar = async (user) =>
    (await user.get('/notifications')).items.filter((item) => item.kind === 'calendar').length
  const heard = [await calendar(half), await calendar(member)]
  await leaveFrom(half, at('16:00'), at('18:00'))
  assert.equal((await half.get('/me/shifts/' + cut.id)).autoEndsAt, at('16:00'))
  // Their own absence in the team calendar is no second piece of news. The team hears of it.
  assert.deepEqual([await calendar(half), await calendar(member)], [heard[0], heard[1] + 1])
  const taken = (await half.get('/me/leaves')).items[0]
  await half.post(`/me/leaves/${taken.id}/cancel`, { reason: '일정 변경' }, 204, match(taken))
  assert.equal((await half.get('/me/shifts/' + cut.id)).autoEndsAt, at('18:00'))

  // A whole day of leave leaves nothing to clock in for.
  await leaveFrom(resting, `${at('00:00')}`, at('00:00', 1), 'day')
  assert.deepEqual((await current(resting)).auto, { closed: 'leave' })
  assert.equal(await resting.post('/me/shifts', clock, 409), 'WORKDAY_OVER')

  // Afternoon leave ends the day when it begins. A morning without a clock-in is corrected, not lost.
  await leaveFrom(morning, at('13:00'), at('18:00'))
  assert.equal(await morning.post('/me/shifts', clock, 409), 'WORKDAY_OVER')
  const noon = (await current(morning)).auto
  assert.deepEqual(
    [noon.closed, noon.endsAt, noon.missing.startsAt, noon.missing.endsAt],
    ['ended', at('13:00'), at('09:00'), at('13:00')],
  )
  const fixing = await morning.post(
    `/me/shift-days/${noon.missing.id}/correction-requests`,
    { requestedStart: at('09:00'), requestedEnd: at('13:00'), reason: '출근을 누르지 못함' },
    201,
    match(noon.missing),
  )
  assert.equal(fixing.status, 'pending')
  // A whole day of leave approved after the clock-in leaves the record as it is.
  const came = await late.post('/me/shifts', clock)
  await leaveFrom(late, at('00:00'), at('00:00', 1), 'day')
  assert.equal((await late.get('/me/shifts/' + came.id)).autoEndsAt, at('18:00'))

  // The time comes without a press. Whoever looks first writes it down, and tomorrow starts afresh.
  await pass(shift, 24)
  assert.notEqual(await state(member), 'working')
  const looks = await Promise.all([1, 2, 3].map(() => current(member)))
  for (const seen of looks) {
    assert.equal(seen.active, null)
    assert.deepEqual(seen.missed, [])
    assert.equal(seen.latestCompleted.effectiveEndedAt, at('18:00', -1))
    assert.equal(seen.latestCompleted.endedAt, null)
  }
  assert.equal((await member.get('/me/shifts/' + shift.id)).version, shift.version + 1)
  const second = await member.post('/me/shifts', clock)

  // A changed policy leaves yesterday alone, and the open shift still ends as it was told.
  await fixture(origin, (db) =>
    db.query(
      "UPDATE business_policies SET rules=rules #- '{schedules,0,autoClockOut}' WHERE tenant_id=$1 AND kind='work'",
      [admin.tenantId],
    ),
  )
  const button = await moved.post('/me/shifts', clock)
  assert.equal(button.autoEndsAt, undefined)
  assert.equal((await current(moved)).auto, undefined)
  assert.ok((await moved.post(`/me/shifts/${button.id}/end`, undefined, 200, match(button))).endedAt)
  assert.equal((await member.get('/me/shifts/' + second.id)).autoEndsAt, at('18:00'))
  await fixture(origin, (db) =>
    db.query(
      "UPDATE business_policies SET rules=jsonb_set(rules,'{schedules,0,autoClockOut}','true') WHERE tenant_id=$1 AND kind='work'",
      [admin.tenantId],
    ),
  )

  // Overtime beside yesterday's record: typed by hand, judged by the lead, and the clock-out stays.
  await fixture(origin, (db) =>
    db.query('UPDATE staff_shifts SET started_at=$2,effective_start=$2,work_date=$3 WHERE id=$1', [
      shift.id,
      at('08:58', -1),
      day(-1),
    ]),
  )
  const ask = (from, to, on = day(-1), days = -1) => ({
    date: on,
    startsAt: at(from, days),
    endsAt: at(to, days),
    reason: '배포 전 점검',
  })
  const refused = async (body, status, code, why) =>
    assert.equal(await member.post('/me/overtime-requests', body, status), code, why)
  await refused(ask('17:00', '20:00'), 422, 'OUTSIDE_OVERTIME', 'planned hours')
  await refused(ask('20:00', '20:00'), 422, 'INVALID_SHIFT', 'no time at all')
  await refused(ask('20:00', '21:00', day(), 0), 422, 'INVALID_SHIFT', 'later than now')
  await refused(ask('18:00', '20:00', day(-3)), 422, 'INVALID_SHIFT', 'another date')
  await api(origin).post('/me/overtime-requests', ask('18:00', '20:00'), 401, {
    'X-Membership-Id': member.id,
  })
  assert.equal(await outsider.post('/me/overtime-requests', ask('18:00', '20:00'), 409), 'CONFLICT')
  const once = { 'Idempotency-Key': randomUUID() }
  const [first, again] = await Promise.all(
    [1, 2].map(() => member.post('/me/overtime-requests', ask('18:00', '20:00'), 201, once)),
  )
  assert.equal(first.id, again.id)
  assert.deepEqual([first.overtime, first.shiftId], [true, shift.id])
  await refused(ask('21:00', '22:00'), 409, 'CONFLICT', 'one request waits per day')
  const decide = (request) => `/me/shift-reviews/${request.id}/decisions`
  await half.post(decide(first), { decision: 'approve' }, 403, match(first))
  await outsider.post(decide(first), { decision: 'approve' }, [403, 404], match(first))
  await lead.post(decide(first), { decision: 'approve' }, 200, match(first))
  await refused(ask('19:00', '21:00'), 409, 'SHIFT_OVERLAP', 'time that already counts')
  const more = await member.post('/me/overtime-requests', ask('21:00', '22:30'))
  await lead.post(decide(more), { decision: 'approve' }, 200, match(more))
  const worked = await member.get('/me/shifts/' + shift.id)
  assert.deepEqual(
    [worked.effectiveEndedAt, worked.overtime.minutes, worked.leftEarly, worked.late, worked.overtimeOffer],
    [at('18:00', -1), 210, undefined, undefined, undefined],
  )

  // A clock-out someone corrects is theirs, and says so by differing from the recorded one.
  const correction = { requestedStart: at('08:58', -1), requestedEnd: at('17:00', -1), reason: '일찍 퇴근' }
  const fix = await member.post(`/me/shifts/${shift.id}/correction-requests`, correction, 201, match(worked))
  await lead.post(decide(fix), { decision: 'approve' }, 200, match(fix))
  const fixedUp = await member.get('/me/shifts/' + shift.id)
  assert.deepEqual(
    [fixedUp.effectiveEndedAt, fixedUp.autoEndsAt, fixedUp.leftEarly],
    [at('17:00', -1), at('18:00', -1), true],
  )

  // The planned hours are over and nobody clocked in: the day can be corrected right away.
  await fixture(origin, (db) => db.query('DELETE FROM staff_shifts WHERE id=$1', [second.id]))
  await moveTo(21)
  assert.equal(await absent.post('/me/shifts', clock, 409), 'WORKDAY_OVER')
  const { auto } = await current(absent)
  assert.deepEqual([auto.closed, auto.missing.state, auto.missing.date], ['ended', 'missing', date])
  assert.equal((await current(absent)).auto.missing.id, auto.missing.id)
  assert.equal((await current(off)).auto.missing.state, 'missing')
  // Someone who came in after hours asks for those, and approval makes the record.
  const evening = await absent.post('/me/overtime-requests', ask('19:00', '20:30', day(), 0))
  assert.deepEqual([evening.missingDate, evening.originalStart, evening.shiftId], [date, null, undefined])
  assert.equal((await current(absent)).auto.missing.state, 'missing', 'overtime is no correction')
  await lead.post(decide(evening), { decision: 'approve' }, 200, match(evening))
  const [made] = (await absent.get(`/me/shifts?from=${day()}&to=${day(1)}`)).items
  assert.deepEqual(
    [made.effectiveStartedAt ?? made.startedAt, made.effectiveEndedAt ?? made.endedAt, made.overtime.minutes],
    [at('19:00'), at('20:30'), 90],
  )
  // The planned hours are still open, for the member and for a correction of them.
  const { auto: still } = await current(absent)
  assert.equal(still.missing?.state, 'missing', 'approved overtime is no clock-in')
  const range = `/me/shift-days?from=${day()}&to=${day(1)}`
  const [gap] = (await absent.get(range)).items
  assert.equal(gap.date, date)
  const hours = { requestedStart: at('09:00'), requestedEnd: at('18:00'), reason: '출근 기록을 잊음' }
  const filled = await absent.post(`/me/shift-days/${gap.id}/correction-requests`, hours, 201, match(gap))
  await lead.post(decide(filled), { decision: 'approve' }, 200, match(filled))
  assert.deepEqual((await absent.get(range)).items, [])

  const screens = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    screens.setDefaultTimeout(8000)
    await loginPage(screens, origin, { [off.email]: off.password }, off.email)
    const button = (name) => screens.getByRole('button', { name, exact: true })
    await expect(screens.getByText('근무 시간이 끝났어요')).toBeVisible()
    await expect(button('출근하기')).toHaveCount(0)
    await button('근태').click()
    await expect(button('정정 요청').first()).toBeVisible()
    await expect(button('출근하기')).toHaveCount(0)
    await button('연장근무 신청').click()
    const dialog = screens.getByRole('dialog')
    await dialog.getByLabel('시작').fill('19:00')
    await dialog.getByLabel('종료').fill('20:00')
    await dialog.getByLabel('사유').fill('장애 대응')
    await dialog.getByRole('button', { name: '신청', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    const row = screens.locator('.staff-records .staff-row', { hasText: '19:00 ~ 20:00' })
    await expect(row).toContainText('+1시간')
    await expect(row).toContainText('승인 대기')
  } finally {
    await screens.close()
  }

  // A day off has no end to record, so both buttons stay and colleagues see the work.
  const weekday = new Date(date).getUTCDay() || 7
  await workday(...[1, 2, 3, 4, 5, 6, 7].filter((one) => one !== weekday))
  assert.deepEqual((await current(resting)).auto, {})
  const holiday = await moved.post('/me/shifts', clock)
  assert.equal(holiday.autoEndsAt, undefined)
  assert.equal(await state(moved), 'working')
  assert.ok((await moved.post(`/me/shifts/${holiday.id}/end`, undefined, 200, match(holiday))).endedAt)
}

/** The recorded clock-out on both screens, with every answer of the server made up. */
export async function autoClockOutLayout({ page, origin, inspect }) {
  const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
  const id = { id: 'sample', version: 1, etag: '"v1"', memberId: 'sample' }
  const shift = (date, from, rest = {}) => ({
    ...id,
    id: date,
    mode: 'fixed',
    location: 'office',
    workPolicyVersion: 1,
    startedAt: seoul(date, from),
    endedAt: null,
    effectiveStartedAt: seoul(date, from),
    effectiveEndedAt: seoul(date, '18:00'),
    autoEndsAt: seoul(date, '18:00'),
    ...rest,
  })
  const active = shift(today, '08:58')
  delete active.effectiveEndedAt
  const missing = {
    ...id,
    id: 'missing',
    date: today,
    startsAt: seoul(today, '09:00'),
    endsAt: seoul(today, '18:00'),
    state: 'missing',
  }
  const states = {
    working: {
      active,
      activeHours: { startsAt: seoul(today, '09:00'), endsAt: seoul(today, '18:00') },
      latestCompleted: null,
      auto: { endsAt: seoul(today, '18:00') },
    },
    ended: {
      latestCompleted: shift(today, '08:58'),
      auto: { endsAt: seoul(today, '18:00'), closed: 'ended' },
    },
    missing: { latestCompleted: null, auto: { endsAt: seoul(today, '18:00'), closed: 'ended', missing } },
    leave: { latestCompleted: null, auto: { closed: 'leave' } },
  }
  let state = 'working'
  const list = (rows) => () => ({ items: rows, nextCursor: null })
  const records = [
    shift('2026-12-14', '08:59', {
      overtime: {
        status: 'approved',
        startsAt: seoul('2026-12-14', '18:00'),
        endsAt: seoul('2026-12-14', '20:00'),
        minutes: 120,
      },
    }),
    shift('2026-12-11', '08:57'),
    shift('2026-12-10', '09:24', { late: true }),
    shift('2026-12-09', '09:24', {
      late: true,
      leftEarly: true,
      effectiveEndedAt: seoul('2026-12-09', '16:00'),
    }),
  ]
  const routes = {
    '/me/shifts/current': (current) => ({
      ...current,
      active: null,
      missed: [],
      reviewer: { role: 'lead', name: '서지안' },
      ...states[state],
    }),
    '/me/shift-corrections?*': list([]),
    '/me/shift-days?*': () => ({ items: state === 'missing' ? [missing] : [], nextCursor: null }),
    '/me/shifts?*': (_, url) => {
      const day = url.searchParams.get('from')
      const one = Date.parse(url.searchParams.get('to')) - Date.parse(day) === 24 * hourMs
      const mine = state === 'ended' ? [shift(today, '08:58'), ...records] : records
      return { items: one ? mine.filter((row) => row.id === day) : mine, nextCursor: null }
    },
  }
  for (const [path, change] of Object.entries(routes))
    await page.route(origin + '/v1' + path, async (route) => {
      const response = await route.fetch()
      const json = change(await response.json(), new URL(route.request().url()))
      await route.fulfill({ response, json }).catch(() => {})
    })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const shut = async () => {
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  const home = async (next) => {
    state = next
    await page.goto(origin + '/app')
    await page.locator('.home-punch').waitFor()
  }
  const attendance = async () => {
    if (!(await button('근태').isVisible())) await button('더보기').click()
    await button('근태').click()
    await page.locator('.staff-records .staff-row').nth(1).waitFor()
  }
  await home('working')
  await expect(page.locator('.home-punch')).toContainText('근무 중')
  await expect(button('퇴근하기')).toHaveCount(0)
  await inspect('today-auto')
  await home('leave')
  await expect(page.locator('.home-punch')).toContainText('오늘은 휴가예요')
  await expect(button('출근하기')).toHaveCount(0)
  await inspect('today-leave')
  await attendance()
  await expect(page.locator('.staff-clock')).toContainText('오늘은 휴가예요')
  await expect(page.locator('.staff-clock')).not.toContainText('출근 전')
  await inspect('attendance-leave')
  await home('ended')
  await attendance()
  await expect(button('추가 근무 기록')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /12월 10일 목요일/ })).toContainText('지각')
  await expect(page.getByRole('button', { name: /12월 9일 수요일/ })).toContainText('지각조퇴')
  await inspect('attendance-auto')
  await button('연장근무 신청').click()
  await expect(dialog.getByLabel('시작')).toHaveValue('18:00')
  await expect(dialog.getByLabel('종료')).toHaveValue('')
  await expect(dialog).toContainText('근무 08:58 ~ 18:00')
  await inspect('overtime-day')
  // A day without a record leaves both times to the person.
  await dialog.getByLabel('날짜').fill('2026-12-12')
  await expect(dialog.getByLabel('시작')).toHaveValue('')
  await expect(dialog).not.toContainText('근무 08:58')
  await dialog.getByRole('button', { name: '신청', exact: true }).click()
  await expect(dialog).toContainText('시작 시각을 입력해 주세요.')
  await inspect('overtime-day-off')
  await dialog.getByRole('button', { name: '취소', exact: true }).click()
  await button('나가기').click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: /12월 11일 금요일/ }).click()
  await expect(dialog).toContainText('퇴근 시각 자동 기록')
  await inspect('correct-auto')
  await shut()
  await page.getByRole('button', { name: /12월 9일 수요일/ }).click()
  await expect(dialog).not.toContainText('퇴근 시각 자동 기록')
  await shut()
  await home('missing')
  await expect(page.locator('.home-punch')).toContainText('출근 누락')
  await attendance()
  await inspect('attendance-absent')
  await page.locator('.staff-clock').getByRole('button', { name: '정정 요청', exact: true }).click()
  await expect(dialog.getByLabel('출근 시각')).toHaveValue('09:00')
  await expect(dialog.getByLabel('퇴근 시각')).toHaveValue('18:00')
  await shut()
  for (const path of Object.keys(routes)) await page.unroute(origin + '/v1' + path)
  await page.goto(origin + '/app')
}
