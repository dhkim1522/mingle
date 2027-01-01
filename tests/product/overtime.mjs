import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { workRules } from './home.mjs'
import { fixture, loginPage } from './managed-login.mjs'
import { lastWeek, longAgo, pastShift } from './missed-shifts.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
const label = (date) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
const ask = (shift) => `/me/shifts/${shift.id}/overtime-requests`
const body = (date, from, to, reason = '분기 정산 마감') => ({
  startsAt: seoul(date, from),
  endsAt: seoul(date, to),
  reason,
})
const decide = (request) => `/me/shift-reviews/${request.id}/decisions`
const notices = async (user) => (await user.get('/notifications')).items.filter((item) => item.overtime)
const waiting = async (user) => (await user.get('/me/home')).shiftReviews.map(({ request }) => request.id)

// What a record offers, who may ask, and who may decide.
async function requests({
  origin,
  admin,
  member,
  peer,
  lead,
  hr,
  outsider,
  week: [mon, tue, wed, thu, , sat],
}) {
  const read = (shift) => member.get('/me/shifts/' + shift.id)
  const late = await pastShift(origin, member, mon, '08:58', '20:10')
  assert.deepEqual(late.overtimeOffer, {
    startsAt: seoul(mon, '18:00'),
    endsAt: seoul(mon, '20:10'),
    plannedStart: seoul(mon, '09:00'),
    plannedEnd: seoul(mon, '18:00'),
  })
  const full = body(mon, '18:00', '20:10')
  for (const other of [peer, lead, hr, outsider]) await other.post(ask(late), full, 404, match(late))
  await member.post(ask(late), full, 428)
  await member.post(ask(late), full, 412, { 'If-Match': '"v99"' })
  for (const [bad, code] of [
    [body(mon, '17:59', '20:10'), 'OUTSIDE_OVERTIME'],
    [body(mon, '18:00', '20:11'), 'OUTSIDE_OVERTIME'],
    [body(mon, '19:00', '19:00'), 'INVALID_SHIFT'],
    [{ ...full, startsAt: `${mon}T09:00:30.000Z` }, 'INVALID_SHIFT'],
  ])
    assert.equal(await member.post(ask(late), bad, 422, match(late)), code)
  await member.post(ask(late), { ...full, reason: ' ' }, 422, match(late))

  // Two presses at once make one request. One lead is asked, and nobody else sees it.
  const key = { ...match(late), 'Idempotency-Key': randomUUID() }
  const [first, again] = await Promise.all([1, 2].map(() => member.post(ask(late), full, 201, key)))
  assert.equal(first.id, again.id)
  assert.deepEqual([first.overtime, first.originalEnd], [true, seoul(mon, '20:10')])
  assert.equal(await member.post(ask(late), full, 409, match(late)), 'CONFLICT')
  const correction = {
    requestedStart: seoul(mon, '09:00'),
    requestedEnd: seoul(mon, '20:00'),
    reason: '정정',
  }
  await member.post(`/me/shifts/${late.id}/correction-requests`, correction, 409, match(late))
  assert.deepEqual(await waiting(lead), [first.id])
  for (const other of [peer, member, outsider]) {
    assert.deepEqual(await waiting(other), [])
    await other.get('/me/shift-reviews/' + first.id, 404)
    await other.post(decide(first), { decision: 'approve' }, [403, 404], match(first))
  }
  assert.deepEqual((await notices(lead)).length, 1)
  assert.deepEqual((await read(late)).overtime, {
    status: 'pending',
    startsAt: seoul(mon, '18:00'),
    endsAt: seoul(mon, '20:10'),
    minutes: 130,
  })

  // A refusal needs a reason, keeps the record and leaves the day open for another request.
  await lead.post(decide(first), { decision: 'reject' }, 422, match(first))
  await lead.post(decide(first), { decision: 'reject', reason: '시각 확인' }, 200, match(first))
  const refused = await read(late)
  assert.deepEqual(
    [refused.overtime, refused.version, refused.endedAt],
    [undefined, late.version, late.endedAt],
  )
  assert.deepEqual(refused.overtimeOffer, late.overtimeOffer)
  assert.equal((await notices(member))[0].result, 'rejected')

  // Two reviewers at once: one decision. Only the approved part counts and the times stay as recorded.
  const second = await member.post(ask(late), body(mon, '18:00', '19:30'), 201, match(late))
  const outcomes = await Promise.all([
    lead.post(decide(second), { decision: 'approve' }, [200, 409, 412], match(second)),
    hr.post(decide(second), { decision: 'reject', reason: '확인' }, [200, 409, 412], match(second)),
  ])
  assert.equal(outcomes.filter((value) => typeof value !== 'string').length, 1)
  if (outcomes[0].status !== 'approved') {
    const third = await member.post(ask(late), body(mon, '18:00', '19:30'), 201, match(late))
    await lead.post(decide(third), { decision: 'approve' }, 200, match(third))
  }
  const approved = await read(late)
  assert.deepEqual(
    [approved.overtime.status, approved.overtime.minutes, approved.overtimeOffer, approved.version],
    ['approved', 90, undefined, late.version],
  )
  assert.deepEqual([approved.endedAt, approved.effectiveEndedAt], [late.endedAt, late.effectiveEndedAt])
  const { rows } = await fixture(origin, (db) =>
    db.query('SELECT 1 FROM staff_corrections WHERE shift_id=$1', [late.id]),
  )
  assert.equal(rows.length, 0)
  assert.equal(await member.post(ask(late), full, 409, match(late)), 'CONFLICT')

  // A correction approved afterwards shortens what counts.
  const shorter = await member.post(
    `/me/shifts/${late.id}/correction-requests`,
    { requestedStart: seoul(mon, '09:00'), requestedEnd: seoul(mon, '19:00'), reason: '퇴근 시각 확인' },
    201,
    match(approved),
  )
  await lead.post(decide(shorter), { decision: 'approve' }, 200, match(shorter))
  assert.equal((await read(late)).overtime.minutes, 60)

  // A record that has changed since the request is not approved for its old hours.
  const other = await pastShift(origin, member, tue, '09:00', '19:00')
  const stale = await member.post(ask(other), body(tue, '18:00', '19:00'), 201, match(other))
  await fixture(origin, (db) => db.query('UPDATE staff_shifts SET version=version+1 WHERE id=$1', [other.id]))
  assert.equal(await lead.post(decide(stale), { decision: 'approve' }, 409, match(stale)), 'SHIFT_CHANGED')
  await lead.post(decide(stale), { decision: 'reject', reason: '기록 변경' }, 200, match(stale))

  // Leaving early is judged from the leave as it is now, and a cancelled one no longer explains it.
  const early = await pastShift(origin, member, wed, '09:03', '14:00')
  assert.equal(early.leftEarly, true)
  await member.post(ask(early), body(wed, '13:00', '14:00'), 409, match(early))
  const approvedLeave = (date, unit, from, to, minutes) =>
    fixture(origin, async (db) => {
      const {
        rows: [{ id }],
      } = await db.query(
        `INSERT INTO approvals(tenant_id,author_id,kind,title,state,policy_version)
          VALUES($1,$2,'leave','휴가','approved',1) RETURNING id`,
        [admin.tenantId, member.id],
      )
      await db.query(
        `INSERT INTO leave_requests(tenant_id,approval_id,member_id,leave_type,unit,starts_at,ends_at,work_version,
          leave_version,minutes,portions,allow_overlap) VALUES($1,$2,$3,'annual',$4,$5,$6,1,1,0,$7,false)`,
        [
          admin.tenantId,
          id,
          member.id,
          unit,
          seoul(date, from),
          seoul(date, to),
          JSON.stringify([{ days: [{ date, minutes }] }]),
        ],
      )
      return id
    })
  const leave = await approvedLeave(wed, 'halfDay', '14:00', '18:00', 240)
  const explained = await read(early)
  assert.deepEqual([explained.leftEarly, explained.leave.unit], [undefined, 'halfDay'])
  await fixture(origin, (db) =>
    db.query(
      "UPDATE leave_requests SET cancelled_at=starts_at-interval '1 hour',cancelled_by=member_id WHERE approval_id=$1",
      [leave],
    ),
  )
  assert.equal((await read(early)).leftEarly, true)

  // Flexible hours: leave taken before the clock-in moves the planned end back to where it was.
  const moved = await pastShift(origin, member, thu, '11:00', '20:00')
  await fixture(origin, (db) =>
    db.query(
      `UPDATE staff_shifts SET mode='flexible',policy=jsonb_set(policy,'{rules,schedules,0}',
        (policy#>'{rules,schedules,0}')||'{"mode":"flexible","flexStartFrom":"08:00","flexStartTo":"11:00"}') WHERE id=$1`,
      [moved.id],
    ),
  )
  assert.equal((await read(moved)).leftEarly, undefined)
  assert.equal((await read(moved)).overtimeOffer, undefined, 'without leave the day lasts until 20:00')
  await approvedLeave(thu, 'quarterDay', '09:00', '11:00', 120)
  assert.equal((await read(moved)).overtimeOffer.startsAt, seoul(thu, '18:00'))
  const flexible = await member.post(ask(moved), body(thu, '18:00', '20:00'), 201, match(moved))
  await lead.post(decide(flexible), { decision: 'approve' }, 200, match(flexible))

  // A lead's own overtime goes past them, and a day off counts from the first minute.
  const own = await pastShift(origin, lead, sat, '10:00', '12:00')
  assert.deepEqual(own.overtimeOffer, { startsAt: seoul(sat, '10:00'), endsAt: seoul(sat, '12:00') })
  const leads = await lead.post(ask(own), body(sat, '10:00', '12:00'), 201, match(own))
  assert.equal(await lead.post(decide(leads), { decision: 'approve' }, 403, match(leads)), 'FORBIDDEN')
  await hr.post(`/hr/shift-corrections/${leads.id}/decisions`, { decision: 'approve' }, 200, match(leads))
  assert.equal((await lead.get('/me/shifts/' + own.id)).overtime.minutes, 120)
}

async function screens({ origin, browser, admin, team, week: [mon, tue, wed, thu, fri] }) {
  const user = await admin.colleague('screen', '이윤서', [team.id])
  const lead = await admin.colleague('screenlead', '서지안', [team.id], { leadTeamIds: [team.id] })
  await longAgo(origin, admin.tenantId)
  // The only lead of the team decides, so the form can name them.
  const former = (await admin.get('/admin/members')).items.find((item) => item.displayName === '팀장')
  await admin.patch(
    '/admin/members/' + former.id,
    { roles: { ...former.roles, leadTeamIds: [] } },
    former.etag,
  )
  await pastShift(origin, user, mon, '08:58', '20:10')
  await pastShift(origin, user, tue, '09:00', '17:10')
  await pastShift(origin, user, wed, '09:00', '18:05')
  const open = async (person, width) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, { [person.email]: person.password }, person.email)
    return page
  }
  const page = await open(user, 1440)
  const phone = await open(lead, 390)
  try {
    const btn = (name, root = page) => root.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const row = (date) => page.getByRole('button', { name: new RegExp(`${label(date)} `) })
    let shown = today().slice(0, 7)
    const month = async (date) => {
      if (date.slice(0, 7) !== shown) await btn(date.slice(0, 7) < shown ? '이전 달' : '다음 달').click()
      shown = date.slice(0, 7)
    }
    await btn('근태').click()
    await month(tue)
    await expect(row(tue)).toContainText('조퇴')
    // An ordinary day has only the correction, without tabs.
    await month(wed)
    await expect(row(wed)).not.toContainText(/조퇴|시간/)
    await row(wed).click()
    await expect(dialog).toHaveAccessibleName('근태 정정 요청')
    await expect(btn('연장근무 신청', dialog)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await month(mon)
    await row(mon).click()
    await expect(dialog).toHaveAccessibleName('근무 기록')
    await expect(btn('연장근무 신청', dialog)).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog).toContainText(/근무 08:58 ~ 20:10\s*예정 09:00 ~ 18:00/)
    await expect(dialog).toContainText('서지안 조직장이 승인하면 연장근무로 기록돼요.')
    await expect(dialog.getByLabel('시작')).toHaveValue('18:00')
    await expect(dialog.getByLabel('종료')).toHaveValue('20:10')
    // Nothing written yet, so the other tab opens at once and comes back as it was.
    await btn('시각 정정', dialog).click()
    await expect(dialog.getByLabel('퇴근 시각')).toHaveValue('20:10')
    await btn('연장근무 신청', dialog).click()
    await expect(dialog.getByLabel('종료')).toHaveValue('20:10')
    await btn('신청', dialog).click()
    await expect(dialog.getByText('사유를 입력해 주세요.')).toBeVisible()
    await dialog.getByLabel('사유').fill('분기 정산 마감')
    // Never more than the record.
    await dialog.getByLabel('종료').fill('20:30')
    await btn('신청', dialog).click()
    await expect(dialog.getByText('18:00부터 20:10까지만 신청할 수 있어요.')).toBeVisible()
    // Another tab does not drop what was written without asking.
    await btn('시각 정정', dialog).click()
    await btn('계속 작성').click()
    await expect(dialog.getByLabel('사유')).toHaveValue('분기 정산 마감')
    await dialog.getByLabel('종료').fill('20:00')
    await btn('신청', dialog).click()
    await expect(dialog).toHaveCount(0)
    await expect(row(mon).locator('.staff-over')).toHaveText('+2시간')
    await expect(row(mon).getByText('승인 대기', { exact: true })).toBeVisible()
    await row(mon).click()
    await expect(dialog).toHaveAccessibleName('연장근무 신청')
    await expect(dialog).toContainText('18:00 ~ 20:00')
    await expect(dialog).toContainText('분기 정산 마감')
    await expect(dialog).toContainText('서지안 조직장')
    await page.keyboard.press('Escape')
    await expect(page.getByText('내 정정 요청')).toHaveCount(0)

    await phone.reload()
    await phone.getByRole('button', { name: /연장근무 신청/ }).click()
    const review = phone.getByRole('dialog', { name: '연장근무 신청' })
    await expect(review).toContainText('이윤서')
    await expect(review).toContainText('08:58 ~ 20:10')
    await expect(review).toContainText('18:00 ~ 20:00 · 2시간')
    await expect(review).toContainText('분기 정산 마감')
    await btn('승인', review).click()
    await expect(phone.getByText('연장근무를 승인했어요.')).toBeVisible()
    await expect(review).toHaveCount(0)
    // The member's open screen follows without a reload, and the day opens again for a correction.
    await expect(row(mon)).not.toContainText('승인 대기')
    await expect(row(mon)).toContainText('+2시간')
    await expect(row(mon)).toBeEnabled()
    // A refused day says so, and asking again starts from the reason and what was asked for before.
    const again = await pastShift(origin, user, fri, '09:00', '20:00')
    const turned = await user.post(ask(again), body(fri, '18:00', '19:30'), 201, match(again))
    await lead.post(decide(turned), { decision: 'reject', reason: '저녁 식사 제외' }, 200, match(turned))
    await month(fri)
    await expect(row(fri).locator('.staff-over')).toHaveText('+1시간 30분')
    await expect(row(fri).getByText('반려', { exact: true })).toBeVisible()
    await row(fri).click()
    await expect(dialog).toContainText('저녁 식사 제외')
    await expect(dialog.getByLabel('종료')).toHaveValue('19:30')
    await expect(dialog.getByLabel('사유')).toHaveValue(turned.reason)
    await page.keyboard.press('Escape')
    await month(mon)
    // The record changed while the lead was reading: what to ask for again is overtime, not a correction.
    const changed = await pastShift(origin, user, thu, '09:00', '19:00')
    await user.post(ask(changed), body(thu, '18:00', '19:00'), 201, match(changed))
    await phone.reload()
    await phone.getByRole('button', { name: /연장근무 신청/ }).click()
    await expect(review).toContainText('18:00 ~ 19:00 · 1시간')
    await fixture(origin, (db) =>
      db.query('UPDATE staff_shifts SET version=version+1 WHERE id=$1', [changed.id]),
    )
    await btn('승인', review).click()
    await expect(review.getByRole('alert')).toContainText(
      '반려 사유를 남기고 연장근무 신청을 다시 받아 주세요.',
    )
    await expect(review).not.toContainText('정정')
    await review.getByLabel('처리 의견 (선택)').fill('기록 변경')
    await btn('반려', review).click()
    await expect(review).toHaveCount(0)
    await page.getByRole('button', { name: /^알림/ }).first().click()
    await page
      .getByRole('region', { name: '알림 목록' })
      .getByRole('button', { name: /^연장근무 승인/ })
      .first()
      .click()
    await expect(dialog).toHaveAccessibleName('연장근무 신청 내역')
  } finally {
    await page.close()
    await phone.close()
  }
}

/** 조퇴와 연장근무: 판정, 신청, 승인·반려와 정정 뒤의 처리. 자체 고객사의 지난주 기록으로 확인한다. */
export async function overtimeTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '연장')
  const outsider = await freshCompany(origin, operator, keys.owner, '연장 다른 고객사')
  for (const company of [admin, outsider])
    await company.request(
      'PUT',
      '/admin/policies/work',
      {
        rules: { ...workRules, workdays: [1, 2, 3, 4, 5] },
        reason: '연장 시험 정책',
        effectiveFrom: today(),
      },
      200,
      { 'If-Match': '"v0"' },
    )
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const member = await admin.colleague('yun', '정다온', [team.id])
  const peer = await admin.colleague('peer', '한가람', [team.id])
  const lead = await admin.colleague('lead', '팀장', [team.id], { leadTeamIds: [team.id] })
  const hr = await admin.colleague('hr', '인사', [team.id], { hrAll: true })
  await longAgo(origin, admin.tenantId)
  const context = { origin, browser, admin, team, member, peer, lead, hr, outsider, week: lastWeek() }
  await requests(context)
  await screens(context)
}

/** The day of the design with made-up answers: after the clock-out, the form, and the lead's review. */
export async function overtimeLayout({ page, origin, inspect }) {
  const now = today()
  const id = { id: 'sample', version: 1, etag: '"v1"', memberId: 'sample' }
  const shift = (date, from, to, rest = {}) => ({
    ...id,
    id: date,
    mode: 'fixed',
    location: 'office',
    workPolicyVersion: 1,
    startedAt: seoul(date, from),
    endedAt: seoul(date, to),
    ...rest,
  })
  const offer = (date) => ({
    startsAt: seoul(date, '18:00'),
    endsAt: seoul(date, '20:10'),
    plannedStart: seoul(date, '09:00'),
    plannedEnd: seoul(date, '18:00'),
  })
  const overtime = (date, status) => ({
    status,
    startsAt: seoul(date, '18:00'),
    endsAt: seoul(date, '20:10'),
    minutes: 130,
  })
  const request = {
    ...id,
    shiftId: 'sample',
    shiftVersion: 1,
    status: 'pending',
    overtime: true,
    originalStart: seoul('2026-12-15', '09:00'),
    originalEnd: seoul('2026-12-15', '20:10'),
    requestedStart: seoul('2026-12-15', '18:00'),
    requestedEnd: seoul('2026-12-15', '20:10'),
    requestedAt: new Date().toISOString(),
    reason: '분기 정산 마감',
  }
  const list = (rows) => () => ({ items: rows, nextCursor: null })
  let asked = false
  const routes = {
    '/me/home': (home) => ({
      ...home,
      shiftReviews: [{ request, displayName: '이윤서', teamName: '제품팀', managed: false }],
    }),
    '/me/shifts/current': (current) => ({
      ...current,
      active: null,
      missed: [],
      latestCompleted: shift(
        now,
        '08:58',
        '20:10',
        asked ? { overtime: overtime(now, 'pending') } : { overtimeOffer: offer(now) },
      ),
      reviewer: { role: 'lead', name: '서지안' },
    }),
    '/me/shift-corrections?*': list([
      { ...request, id: 'waiting', shiftId: '2026-12-15' },
      {
        ...request,
        id: 'refused',
        shiftId: '2026-12-08',
        status: 'rejected',
        originalStart: seoul('2026-12-08', '09:02'),
        originalEnd: seoul('2026-12-08', '20:10'),
        requestedStart: seoul('2026-12-08', '18:00'),
        requestedEnd: seoul('2026-12-08', '19:30'),
        decidedAt: new Date().toISOString(),
        decisionReason: '저녁 식사 30분을 빼고 신청해 주세요.',
      },
      // Turned down before a correction made the record end at 19:00.
      {
        ...request,
        id: 'shortened',
        shiftId: '2026-12-07',
        status: 'rejected',
        requestedStart: seoul('2026-12-07', '18:00'),
        requestedEnd: seoul('2026-12-07', '20:10'),
        decisionReason: '기록 확인',
      },
      // An older request from outside the office has the blocked time instead of the missing day.
      {
        ...request,
        id: 'blocked',
        shiftId: undefined,
        overtime: undefined,
        originalStart: null,
        originalEnd: null,
        blockedAt: seoul('2026-12-04', '08:52'),
        requestedStart: seoul('2026-12-04', '08:52'),
        requestedEnd: seoul('2026-12-04', '18:00'),
        reason: '휴대폰으로 접속',
      },
    ]),
    '/me/shift-days?*': list([
      {
        ...id,
        id: 'blocked',
        date: '2026-12-04',
        startsAt: seoul('2026-12-04', '09:00'),
        endsAt: seoul('2026-12-04', '18:00'),
        state: 'requested',
      },
    ]),
    '/me/shifts?*': list([
      shift('2026-12-15', '08:58', '20:10', { overtime: overtime('2026-12-15', 'pending') }),
      shift('2026-12-14', '09:00', '20:10', { overtimeOffer: offer('2026-12-14') }),
      shift('2026-12-11', '09:01', '16:20', { leftEarly: true }),
      shift('2026-12-10', '09:02', '20:12', { overtime: overtime('2026-12-10', 'approved') }),
      shift('2026-12-09', '09:03', '14:00', { leave: { unit: 'halfDay', leaveTypeName: '연차' } }),
      shift('2026-12-08', '09:02', '20:10', { overtimeOffer: offer('2026-12-08') }),
      shift('2026-12-07', '09:00', '19:00', {
        overtimeOffer: { ...offer('2026-12-07'), endsAt: seoul('2026-12-07', '19:00') },
      }),
    ]),
  }
  for (const [path, change] of Object.entries(routes))
    await page.route(origin + '/v1' + path, async (route) => {
      // A page that moves on meanwhile drops the answer, and then there is nothing to change.
      try {
        const response = await route.fetch()
        await route.fulfill({ response, json: change(await response.json()) })
      } catch {}
    })
  const btn = (name) => page.getByRole('button', { name })
  const dialog = page.getByRole('dialog')
  const shut = async () => {
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  const attendance = async () => {
    const menu = page.getByRole('button', { name: '근태', exact: true })
    if (!(await menu.isVisible())) await page.getByRole('button', { name: '더보기', exact: true }).click()
    await menu.click()
  }
  await page.goto(origin + '/app')
  const more = btn(/건 더 보기$/)
  if (await more.count()) await more.click()
  await expect(btn(/연장근무 신청/)).toContainText('이윤서')
  await inspect('today-overtime')
  await btn(/연장근무 신청/).click()
  await expect(dialog).toContainText('18:00 ~ 20:10 · 2시간 10분')
  await inspect('overtime-review')
  await shut()
  await attendance()
  await expect(btn(/12월 11일 금요일/)).toContainText('조퇴')
  await expect(btn(/12월 9일 수요일/)).toContainText('09:03 ~ 14:00 · 오후 반차')
  await inspect('attendance-overtime')
  await page.getByRole('button', { name: '연장근무 신청', exact: true }).click()
  await expect(dialog).toContainText('서지안 조직장이 승인하면 연장근무로 기록돼요.')
  await inspect('overtime-request')
  await shut()
  await btn(/12월 14일 월요일/).click()
  await expect(dialog).toHaveAccessibleName('근무 기록')
  await inspect('overtime-past')
  await shut()
  await btn(/12월 15일 화요일/).click()
  await expect(dialog).toContainText('서지안 조직장')
  await inspect('overtime-waiting')
  await shut()
  await btn(/12월 8일 화요일/).click()
  await expect(dialog.getByLabel('종료')).toHaveValue('19:30')
  await inspect('overtime-again')
  await shut()
  await expect(btn(/12월 7일 월요일/).locator('.staff-over')).toHaveText('+1시간')
  await btn(/12월 4일 금요일/).click()
  await expect(dialog).toContainText('휴대폰으로 접속')
  await shut()
  asked = true
  await page.reload()
  await page.locator('.home-columns').waitFor()
  await attendance()
  // The length and its state are two things: the length keeps its colour and the label ends the line.
  const waiting = page.locator('.staff-over-day')
  await expect(waiting.locator('.staff-over')).toHaveText('+2시간 10분')
  await expect(waiting.getByText('승인 대기', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '연장근무 신청', exact: true })).toHaveCount(0)
  await inspect('attendance-overtime-waiting')
  for (const path of Object.keys(routes)) await page.unroute(origin + '/v1' + path)
  await page.goto(origin + '/app')
}
