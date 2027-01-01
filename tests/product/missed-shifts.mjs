import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { workRules } from './home.mjs'
import { dayText, fixture, loginPage } from './managed-login.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
const next = (date, days = 1) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
const label = (date) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())

// Last week's Monday to Sunday, as the server counts it.
export function lastWeek() {
  const now = today()
  const monday = next(now, -((new Date(now).getUTCDay() + 6) % 7) - 7)
  return Array.from({ length: 7 }, (_, i) => next(monday, i))
}

const week = { ...workRules, workdays: [1, 2, 3, 4, 5], dailyMinutes: 540 }
const night = {
  ...week,
  enabledModes: ['shiftNight'],
  schedules: [
    { mode: 'shiftNight', window: { start: '22:00', end: '07:00', endsNextDay: true }, breaks: [] },
  ],
}

/** Moves the last checked day back. The next change to a holiday closes the days up to yesterday. */
export async function settleFrom(origin, admin, date) {
  await fixture(origin, (db) =>
    db.query(
      `INSERT INTO attendance_days(tenant_id,settled_through) VALUES($1,$2)
      ON CONFLICT (tenant_id) DO UPDATE SET settled_through=excluded.settled_through`,
      [admin.tenantId, next(date, -1)],
    ),
  )
  await admin.request('PUT', '/admin/holidays/2026-05-05', { off: false })
}
/** People and policies as if they had been there for years, and no public holiday off. */
export const longAgo = (origin, tenant) =>
  fixture(origin, async (db) => {
    await db.query("UPDATE members SET added_at='2020-01-01' WHERE tenant_id=$1", [tenant])
    await db.query("UPDATE business_policies SET effective_from='2020-01-01' WHERE tenant_id=$1", [tenant])
    await db.query(
      `INSERT INTO holiday_workdays(tenant_id,day) SELECT $1,d::date
        FROM generate_series('2026-01-02'::date,'2029-12-31','1 day') d ON CONFLICT DO NOTHING`,
      [tenant],
    )
  })
/** A record of one past day. Without an end it is a forgotten clock-out. */
export async function pastShift(origin, user, date, from, to) {
  const { version } = (await user.get('/me/policies')).work
  const { mode } = (await user.get('/me/policies')).work.schedules[0]
  const shift = await user.post('/me/shifts', { mode, location: 'office', workPolicyVersion: version })
  await fixture(origin, (db) =>
    db.query(
      `UPDATE staff_shifts SET started_at=$2,effective_start=$2,ended_at=$3,effective_end=$3,work_date=$4 WHERE id=$1`,
      [shift.id, seoul(date, from), to ? seoul(date, to) : null, date],
    ),
  )
  return user.get('/me/shifts/' + shift.id)
}
const pastLeave = (origin, admin, user, { from, to, unit = 'day', days, state = 'approved' }) =>
  fixture(origin, async (db) => {
    const {
      rows: [{ id }],
    } = await db.query(
      `INSERT INTO approvals(tenant_id,author_id,kind,title,state,policy_version) VALUES($1,$2,'leave','휴가',$3,1) RETURNING id`,
      [admin.tenantId, user.id, state],
    )
    const portions = JSON.stringify([{ days: days.map((date) => ({ date, minutes: 60 })) }])
    await db.query(
      `INSERT INTO leave_requests(tenant_id,approval_id,member_id,leave_type,unit,starts_at,ends_at,work_version,
        leave_version,minutes,portions,allow_overlap) VALUES($1,$2,$3,'annual',$4,$5,$6,1,1,0,$7,false)`,
      [admin.tenantId, id, user.id, unit, from, to, portions],
    )
    return id
  })
// A change of role or team ends the session, so the same person signs in again.
async function signIn(origin, user) {
  const client = api(origin)
  await client.post('/auth/login', { email: user.email, password: user.password }, 200)
  await client.post('/auth/sessions', { membershipId: user.id })
  Object.assign(user, client)
}
const alerts = async (user) =>
  (await user.get('/notifications')).items.filter((item) => item.kind === 'correction')

// Which days are written down, and what answers one afterwards.
async function days({ origin, admin, member, nightWorker, lead, outsider, week: w }) {
  const [mon, tue, wed, thu, fri, sat] = w
  const range = `?from=${mon}&to=${next(w[6])}`
  const list = async (user = member) =>
    (await user.get('/me/shift-days' + range)).items.map(({ date, state }) => [date, state])
  const missing = (...dates) => dates.map((date) => [date, 'missing'])

  // The year turns inside one run. 1월 1일 is the only holiday, and weekends are no work days.
  await settleFrom(origin, admin, '2025-12-30')
  const turn = (await member.get('/me/shift-days?from=2025-12-29&to=2026-01-07')).items.map(
    ({ date }) => date,
  )
  assert.deepEqual(turn, ['2026-01-06', '2026-01-05', '2026-01-02', '2025-12-31', '2025-12-30'])
  // A long gap is caught up a month at a time and always ends.
  assert.equal(
    await fixture(
      origin,
      async (db) =>
        (
          await db.query('SELECT settled_through::text AS day FROM attendance_days WHERE tenant_id=$1', [
            admin.tenantId,
          ])
        ).rows[0].day,
    ),
    '2026-01-29',
  )
  await fixture(origin, (db) =>
    db.query('DELETE FROM staff_missing_days WHERE tenant_id=$1', [admin.tenantId]),
  )

  // Friday was closed when the days were checked. Opening it later does not make it a missing one.
  await member.post('/me/shifts/none/end', undefined, 404, { 'If-Match': '"v1"' })
  await pastShift(origin, member, mon, '09:01', '18:02')
  const closure = await admin.post('/admin/closures', {
    name: '임시 휴무',
    startsOn: fri,
    endsOn: fri,
    yearly: false,
  })
  await settleFrom(origin, admin, mon)
  assert.deepEqual(await list(), missing(thu, wed, tue))
  await admin.request('DELETE', '/admin/closures/' + closure.id, undefined, 204, match(closure))
  assert.deepEqual(await list(), missing(thu, wed, tue))
  assert.ok(!(await list()).some(([date]) => date === sat))
  // One closed afterwards is not missing while it stays closed.
  const later = await admin.post('/admin/closures', {
    name: '소급 휴무',
    startsOn: wed,
    endsOn: wed,
    yearly: false,
  })
  assert.deepEqual(await list(), missing(thu, tue))
  await admin.request('DELETE', '/admin/closures/' + later.id, undefined, 204, match(later))

  // Approved leave answers its day, down to an hour. Waiting or cancelled leave does not.
  const hour = await pastLeave(origin, admin, member, {
    from: seoul(tue, '16:00'),
    to: seoul(tue, '18:00'),
    unit: 'hour',
    days: [tue],
  })
  await pastLeave(origin, admin, member, {
    from: seoul(wed, '00:00'),
    to: seoul(thu, '00:00'),
    days: [wed],
    state: 'pending',
  })
  assert.deepEqual(await list(), missing(thu, wed))
  await fixture(origin, (db) =>
    db.query(
      "UPDATE leave_requests SET cancelled_at=starts_at-interval '1 hour',cancelled_by=member_id WHERE approval_id=$1",
      [hour],
    ),
  )
  assert.deepEqual(await list(), missing(thu, wed, tue))

  // A night shift belongs to the day it starts on. Leave on the next day does not answer it.
  const own = (await nightWorker.get('/me/shift-days' + range)).items
  assert.deepEqual(
    own.map(({ date, startsAt, endsAt }) => [date, startsAt, endsAt]),
    [thu, wed, tue, mon].map((date) => [date, seoul(date, '22:00'), seoul(next(date), '07:00')]),
  )
  await pastLeave(origin, admin, nightWorker, {
    from: seoul(wed, '00:00'),
    to: seoul(thu, '00:00'),
    days: [wed],
  })
  assert.deepEqual(await list(nightWorker), missing(thu, tue, mon))
  // It is not missing before the planned hours are over.
  const later48 = (sign) =>
    fixture(origin, (db) =>
      db.query(
        `UPDATE staff_missing_days SET ends_at=ends_at${sign}interval '60 days' WHERE member_id=$1 AND work_date=$2`,
        [nightWorker.id, thu],
      ),
    )
  await later48('+')
  assert.deepEqual(await list(nightWorker), missing(tue, mon))
  await later48('-')

  // Checking again adds nothing, and nobody reads another person's days.
  await settleFrom(origin, admin, mon)
  assert.equal((await list()).length, 4, 'an unclosed Friday is checked only because the test went back')
  await fixture(origin, (db) =>
    db.query('DELETE FROM staff_missing_days WHERE tenant_id=$1 AND work_date=$2', [admin.tenantId, fri]),
  )
  assert.equal((await list(outsider)).length, 0)
  await lead.get('/me/shift-days' + range + '&memberId=' + member.id, 400)
  await member.get(`/me/shift-days?from=${tue}&to=${mon}`, 422)
}

// A request for a day without a record, and who may decide on it.
async function requests({
  origin,
  admin,
  member,
  lead,
  boss,
  hr,
  scoped,
  peer,
  nightWorker,
  outsider,
  week: w,
}) {
  const [mon, tue, wed, thu] = w
  const range = `?from=${mon}&to=${next(w[6])}`
  const day = async (date, user = member) =>
    (await user.get('/me/shift-days' + range)).items.find((item) => item.date === date)
  const ask = (item) => `/me/shift-days/${item.id}/correction-requests`
  const times = (date, from = '09:00', to = '18:00') => ({
    requestedStart: seoul(date, from),
    requestedEnd: seoul(date, to),
    reason: '출근 버튼을 누르지 않고 근무',
  })
  const decide = (id) => `/me/shift-reviews/${id}/decisions`
  const waiting = async (user) => (await user.get('/me/home')).shiftReviews.map(({ request }) => request.id)

  assert.deepEqual((await member.get('/me/shifts/current')).reviewer, { role: 'lead', name: '팀장' })
  const target = await day(tue)
  for (const other of [peer, lead, hr, outsider])
    await other.post(ask(target), times(tue), 404, match(target))
  await member.post(ask(target), times(tue), 428)
  // Only that day, forwards, for a day at most, and never over another record.
  for (const [bad, code] of [
    [times(wed), 'INVALID_SHIFT'],
    [times(tue, '18:00', '09:00'), 'INVALID_SHIFT'],
    [{ ...times(tue), requestedEnd: seoul(thu, '09:00') }, 'INVALID_SHIFT'],
    [{ ...times(tue), requestedEnd: '9999-12-31T00:00:00.000Z' }, 'INVALID_SHIFT'],
  ])
    assert.equal(await member.post(ask(target), bad, 422, match(target)), code)
  const key = { ...match(target), 'Idempotency-Key': randomUUID() }
  const [first, again] = await Promise.all([1, 2].map(() => member.post(ask(target), times(tue), 201, key)))
  assert.equal(first.id, again.id)
  assert.deepEqual([first.missingDate, first.blockedAt, first.originalStart], [tue, undefined, null])
  assert.equal(await member.post(ask(target), times(tue), 409, match(target)), 'CONFLICT')
  assert.equal((await day(tue)).state, 'requested')

  // The team's own lead first. Neither the team above, a colleague nor another company may decide.
  assert.deepEqual(await waiting(lead), [first.id])
  for (const other of [boss, peer, member, outsider]) {
    assert.deepEqual(await waiting(other), [])
    await other.get('/me/shift-reviews/' + first.id, 404)
    await other.post(decide(first.id), { decision: 'approve' }, [403, 404], match(first))
  }
  assert.equal((await alerts(lead)).length, 1)
  assert.equal((await alerts(hr)).length, 0)
  const { displayName, teamName } = (await lead.get('/me/home')).shiftReviews[0]
  assert.deepEqual([displayName, teamName], ['이윤서', '제품팀'])
  await lead.post(decide(first.id), { decision: 'reject' }, 422, match(first))
  await lead.post(decide(first.id), { decision: 'reject', reason: '시각 확인' }, 200, match(first))
  assert.equal((await day(tue)).state, 'missing', 'a refusal leaves the day open')

  // Two reviewers at once: one decision, one shift with the day's own policy.
  const second = await member.post(ask(target), times(tue), 201, match(target))
  const outcomes = await Promise.all(
    [lead, hr].map((user) =>
      user.post(decide(second.id), { decision: 'approve' }, [200, 409, 412], match(second)),
    ),
  )
  assert.equal(outcomes.filter((value) => value.status === 'approved').length, 1)
  assert.equal(await day(tue), undefined)
  const made = (await member.get('/me/shifts' + range)).items.filter(
    (shift) => shift.startedAt === seoul(tue, '09:00'),
  )
  assert.deepEqual(
    made.map(({ endedAt, workPolicyVersion }) => [endedAt, workPolicyVersion]),
    [[seoul(tue, '18:00'), 1]],
  )

  // Without a lead of their own the request goes one team up; the lead's own goes there too.
  const roles = async (user, change) => {
    const now = (await admin.get('/admin/members')).items.find((item) => item.id === user.id)
    await admin.patch('/admin/members/' + user.id, { roles: { ...now.roles, ...change } }, now.etag)
    await signIn(origin, user)
  }
  const own = await day(wed, lead)
  assert.deepEqual((await lead.get('/me/shifts/current')).reviewer, { role: 'lead', name: '본부장' })
  const leads = await lead.post(ask(own), times(wed), 201, match(own))
  assert.deepEqual(await waiting(boss), [leads.id])
  assert.equal(await lead.post(decide(leads.id), { decision: 'approve' }, 403, match(leads)), 'FORBIDDEN')
  const third = await member.post(ask(await day(wed)), times(wed), 201, match(await day(wed)))
  await roles(lead, { leadTeamIds: [] })
  assert.deepEqual(await waiting(lead), [], 'a former lead no longer decides')
  await lead.post(decide(third.id), { decision: 'approve' }, [403, 404], match(third))
  assert.deepEqual((await waiting(boss)).sort(), [leads.id, third.id].sort())
  await roles(boss, { leadTeamIds: [] })
  assert.deepEqual((await member.get('/me/shifts/current')).reviewer.role, 'hr')
  assert.ok((await waiting(hr)).includes(third.id))
  assert.ok(!(await waiting(scoped)).includes(third.id), 'HR of another team is not asked')
  await scoped.get('/me/shift-reviews/' + third.id, 404)
  await roles(lead, { leadTeamIds: [member.team] })
  await roles(boss, { leadTeamIds: [member.division] })
  await boss.post(decide(leads.id), { decision: 'approve' }, 200, match(leads))
  await lead.post(decide(third.id), { decision: 'reject', reason: '다시 확인' }, 200, match(third))

  // Night work may start after midnight, but not after the planned end.
  const dark = await day(mon, nightWorker)
  const late = (from, to) => ({
    ...times(mon),
    requestedStart: seoul(tue, from),
    requestedEnd: seoul(tue, to),
  })
  await nightWorker.post(ask(dark), late('08:00', '12:00'), 422, match(dark))
  const after = await nightWorker.post(ask(dark), late('00:30', '07:00'), 201, match(dark))
  await hr.post(
    '/hr/shift-corrections/' + after.id + '/decisions',
    { decision: 'approve' },
    200,
    match(after),
  )
  assert.equal(await day(mon, nightWorker), undefined)
}

// The people who settle attendance: last week's list, one reminder a day, and filling a record in.
async function gaps({ origin, admin, member, lead, hr, hr2, scoped, peer, nightWorker, outsider, week: w }) {
  const [mon, , wed, thu, fri] = w
  const path = '/me/shift-gaps'
  const list = (user = hr) => user.get(path)
  const find = async (user, date, who = hr) =>
    (await list(who)).items.find((item) => item.memberId === user.id && item.date === date)
  const resolve = (gap) => `${path}/${gap.id}/resolution`
  const forgotten = await pastShift(origin, member, fri, '09:00')

  const seen = await list()
  assert.deepEqual([seen.from, seen.through], [w[0], w[6]])
  assert.equal(seen.people, new Set(seen.items.map((item) => item.memberId)).size)
  assert.deepEqual((await hr.get('/me/home')).shiftGaps, {
    from: w[0],
    through: w[6],
    people: seen.people,
  })
  assert.ok(!seen.items.some((item) => item.memberId === hr.id), 'nobody settles their own')
  assert.ok((await list(hr2)).items.some((item) => item.memberId === hr.id))
  assert.deepEqual(
    [...new Set((await list(scoped)).items.map((item) => item.memberId))],
    [nightWorker.id],
    'only the teams in charge',
  )
  // The owner stands in only for people nobody in HR can settle.
  assert.equal((await admin.get('/me/home')).shiftGaps, undefined)
  for (const other of [lead, peer, member, admin, outsider]) {
    assert.deepEqual((await list(other)).items, [])
    assert.equal((await other.get('/me/home')).shiftGaps, undefined)
  }

  const out = await find(member, fri)
  assert.deepEqual(
    [out.kind, out.startsAt, out.endsAt, out.displayName, out.teamName],
    ['clockOut', seoul(fri, '09:00'), seoul(fri, '18:00'), '이윤서', '제품팀'],
  )
  const fill = { result: 'worked', endedAt: seoul(fri, '18:00'), reason: '퇴근 버튼을 누르지 않고 퇴근' }
  for (const other of [lead, peer, admin, outsider, scoped, member])
    await other.post(resolve(out), fill, 404, match(out))
  await hr.post(resolve(out), fill, 428)
  await hr.post(resolve(out), { ...fill, reason: ' ' }, 422, match(out))
  await hr.post(resolve(out), { result: 'absent', reason: '결근' }, 422, match(out))
  await hr.post(resolve(out), { ...fill, endedAt: seoul(fri, '08:00') }, 422, match(out))
  await hr.post(resolve(out), { ...fill, endedAt: '9999-12-31T00:00:00.000Z' }, 422, match(out))

  // One reminder a day for each person, whoever sends it.
  const count = seen.people
  const key = { 'Idempotency-Key': randomUUID() }
  assert.equal((await hr.post(path + '/reminders', undefined, 200, key)).count, count)
  assert.equal((await hr.post(path + '/reminders', undefined, 200, key)).count, count)
  assert.equal((await hr.post(path + '/reminders', undefined, 200)).count, 0)
  const reminder = (await alerts(member)).find((item) => item.subject)
  assert.equal(reminder.subject, `${label(fri)} 퇴근 누락`)

  // The member's own request comes first. Afterwards two managers at once leave one correction.
  const asked = await member.post(
    `/me/shifts/${forgotten.id}/correction-requests`,
    { requestedStart: forgotten.startedAt, requestedEnd: seoul(fri, '17:00'), reason: '퇴근 기록을 잊음' },
    201,
    match(forgotten),
  )
  assert.equal(await find(member, fri), undefined)
  assert.equal(await hr.post(resolve(out), fill, 409, match(out)), 'CONFLICT')
  await lead.post(
    `/me/shift-reviews/${asked.id}/decisions`,
    { decision: 'reject', reason: '확인' },
    200,
    match(asked),
  )
  const race = await Promise.all(
    [hr, hr2].map((user) => user.post(resolve(out), fill, [204, 409, 412], match(out))),
  )
  assert.equal(race.filter((value) => typeof value === 'string').length, 1)
  const fixed = await member.get('/me/shifts/' + forgotten.id)
  assert.deepEqual([fixed.endedAt, fixed.effectiveEndedAt, fixed.missed], [null, fill.endedAt, undefined])
  const { rows } = await fixture(origin, (db) =>
    db.query('SELECT reason,request_ref,actor_id FROM staff_corrections WHERE shift_id=$1', [forgotten.id]),
  )
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].reason, rows[0].request_ref], [fill.reason, null])
  assert.ok([hr.id, hr2.id].includes(rows[0].actor_id))
  const told = (await alerts(member)).filter((item) => item.subject).map((item) => item.subject)
  assert.deepEqual(told, [`${label(fri)} 퇴근 누락 처리`, `${label(fri)} 퇴근 누락`])

  // An absence keeps who said so and why. The member may still ask to correct it.
  const absent = await find(member, thu)
  assert.equal(absent.kind, 'clockIn')
  const once = { ...match(absent), 'Idempotency-Key': randomUUID() }
  for (let i = 0; i < 2; i++)
    await hr.post(resolve(absent), { result: 'absent', reason: '연락 없이 결근' }, 204, once)
  assert.equal(await find(member, thu), undefined)
  const range = `?from=${mon}&to=${next(w[6])}`
  const day = (await member.get('/me/shift-days' + range)).items.find((item) => item.date === thu)
  assert.deepEqual([day.state, day.reason], ['absent', '연락 없이 결근'])
  const body = {
    requestedStart: seoul(thu, '09:00'),
    requestedEnd: seoul(thu, '18:00'),
    reason: '근무했어요',
  }
  const back = await member.post(`/me/shift-days/${day.id}/correction-requests`, body, 201, match(day))
  await lead.post(`/me/shift-reviews/${back.id}/decisions`, { decision: 'approve' }, 200, match(back))
  assert.ok(!(await member.get('/me/shift-days' + range)).items.some((item) => item.date === thu))

  // Someone who has left cannot ask any more, so the day is filled in for them.
  const gone = await find(peer, wed)
  const now = (await admin.get('/admin/members')).items.find((item) => item.id === peer.id)
  await admin.patch('/admin/members/' + peer.id, { status: 'departed' }, now.etag)
  const left = await find(peer, wed)
  assert.equal(left.id, gone.id)
  await hr.post(resolve(left), { result: 'worked', reason: '시각 없음' }, 422, match(left))
  await hr.post(
    resolve(left),
    {
      result: 'worked',
      startedAt: seoul(wed, '09:00'),
      endedAt: seoul(wed, '18:00'),
      reason: '퇴사 전 근무',
    },
    204,
    match(left),
  )
  assert.equal(await find(peer, wed), undefined)

  // The last one in HR has only the owner left.
  const second = (await admin.get('/admin/members')).items.find((item) => item.id === hr2.id)
  await admin.patch('/admin/members/' + hr2.id, { roles: { ...second.roles, hrAll: false } }, second.etag)
  const owners = (await list(admin)).items
  assert.deepEqual([...new Set(owners.map((item) => item.memberId))], [hr.id])
  assert.equal((await admin.get('/me/home')).shiftGaps.people, 1)
  await admin.post(resolve(owners[0]), { result: 'absent', reason: '결근 확인' }, 204, match(owners[0]))
  // The right to attendance decides, not the title.
  const first = (await admin.get('/admin/members')).items.find((item) => item.id === hr.id)
  await admin.patch(
    '/admin/members/' + hr.id,
    { roles: { ...first.roles, hrPermissions: ['records'] } },
    first.etag,
  )
  await hr.get(path, 401)
}

async function screens({ origin, browser, admin, week: w }) {
  const team = await admin.post('/admin/teams', { name: '디자인팀' })
  const user = await admin.colleague('screen', '정다온', [team.id])
  const lead = await admin.colleague('screenlead', '서지안', [team.id], { leadTeamIds: [team.id] })
  const manager = await admin.colleague('screenhr', '민하늘', [team.id], { hrAll: true })
  await longAgo(origin, admin.tenantId)
  await settleFrom(origin, admin, w[0])
  await pastShift(origin, user, w[1], '09:00')
  const open = async (person, width = 1440) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, { [person.email]: person.password }, person.email)
    return page
  }
  const pages = []
  try {
    const page = await open(user)
    pages.push(page)
    const btn = (name, root = page) => root.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    await btn('근태').click()
    // The week may start in the month before.
    let shown = today().slice(0, 7)
    const month = async (date) => {
      if (date.slice(0, 7) !== shown) await btn(date.slice(0, 7) < shown ? '이전 달' : '다음 달').click()
      shown = date.slice(0, 7)
    }
    const row = (date, mark) => page.getByRole('button', { name: new RegExp(`${label(date)} .*${mark}`) })
    await month(w[1])
    await expect(row(w[1], '퇴근 누락')).toContainText('09:00 출근')
    await month(w[0])
    // Both kinds can still be corrected, so neither is coloured as refused.
    await expect(row(w[0], '출근 누락').locator('.mg-badge')).toHaveAttribute('data-tone', 'warning')
    await row(w[0], '출근 누락').click()
    await expect(dialog).toContainText('기존 기록 · 출근 누락')
    await expect(dialog).toContainText('서지안 조직장이 승인하면 바뀌어요.')
    await btn('정정 요청', dialog).click()
    for (const text of [
      '출근 시각을 입력해 주세요.',
      '퇴근 시각을 입력해 주세요.',
      '정정 사유를 입력해 주세요.',
    ])
      await expect(dialog.getByText(text)).toBeVisible()
    await dialog.getByLabel('출근 시각').fill('09:00')
    await dialog.getByLabel('퇴근 시각').fill('02:00')
    await expect(dialog.getByText('퇴근 시각 · 다음 날')).toBeVisible()
    await dialog.getByLabel('퇴근 시각').fill('18:00')
    await expect(dialog.getByText('다음 날')).toHaveCount(0)
    await dialog.getByLabel('정정 사유').fill('출근 버튼을 누르지 않고 근무')
    await btn('정정 요청', dialog).click()
    await expect(dialog).toHaveCount(0)
    // The waiting day opens what was asked for instead of another form.
    await row(w[0], '정정 검토 중').click()
    await expect(dialog).toContainText('출근 버튼을 누르지 않고 근무')
    await expect(dialog).toContainText('09:00 ~ 18:00')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // The lead has no HR menu and decides from home.
    const second = await open(lead, 390)
    pages.push(second)
    await second.getByRole('button', { name: /근태 정정 요청/ }).click()
    const review = second.getByRole('dialog', { name: '근태 정정 요청' })
    await expect(review).toContainText('정다온')
    await expect(review).toContainText('09:00 ~ 18:00')
    await btn('반려', review).click()
    await expect(review.getByText('반려 사유를 입력해 주세요.')).toBeVisible()
    await btn('승인', review).click()
    await expect(review).toHaveCount(0)
    await expect(second.getByRole('button', { name: /근태 정정 요청/ })).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: new RegExp(`${label(w[0])} .*09:00 ~ 18:00`) }),
    ).toBeVisible()

    const third = await open(manager)
    pages.push(third)
    const window = third.getByRole('dialog')
    await third.getByRole('button', { name: /지난주 출퇴근 누락/ }).click()
    const item = (date, kind) =>
      window.getByRole('button', { name: new RegExp(`정다온.*${label(date)}.*${kind}`) })
    await item(w[1], '퇴근 누락').click()
    await expect(window).toContainText('09:00 출근')
    await expect(window.getByLabel('퇴근 시각')).toHaveValue('18:00')
    await btn('저장', window).click()
    await expect(window.getByText('사유를 입력해 주세요.')).toBeVisible()
    await window.getByLabel('사유').fill('퇴근 버튼을 누르지 않고 퇴근')
    await btn('저장', window).click()
    await item(w[2], '출근 누락').click()
    await window.getByLabel('결근').check()
    await expect(window.getByLabel('출근', { exact: true })).toHaveCount(0)
    await window.getByLabel('사유').fill('연락 없이 결근')
    await btn('저장', window).click()
    await expect(item(w[2], '출근 누락')).toHaveCount(0)
    await btn('정정 요청 알림 전송', window).click()
    await expect(window).toHaveCount(0)

    // The reminder leads to the list of days.
    await btn('홈').click()
    await page.getByRole('button', { name: /^알림/ }).first().click()
    await page
      .getByRole('region', { name: '알림 목록' })
      .getByRole('button', { name: new RegExp(`^${label(w[4])} 출근 누락`) })
      .first()
      .click()
    await expect(page.getByRole('heading', { name: '근무 기록' })).toBeVisible()
  } finally {
    for (const page of pages) await page.close()
  }
}

async function smallCompany(origin, operator, keys, name) {
  const admin = await freshCompany(origin, operator, keys.owner, name)
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const publish = (rules) =>
    admin.request(
      'PUT',
      '/admin/policies/work',
      { rules, reason: '누락 시험 정책', effectiveFrom: today() },
      200,
      { 'If-Match': '"v0"' },
    )
  const begin = async (from) => {
    await longAgo(origin, admin.tenantId)
    await settleFrom(origin, admin, from)
  }
  return { admin, team, publish, begin }
}
const range = (w) => `?from=${w[0]}&to=${next(w[6])}`
const openPage = async (browser, origin, person, width = 1440) => {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.setDefaultTimeout(8000)
  await loginPage(page, origin, { [person.email]: person.password }, person.email)
  return page
}

// The operator reads what was done about the missing records by name.
async function audited({ origin, browser, operator, password, admin }) {
  const { name } = (await operator.get('/platform/tenants')).items.find((item) => item.id === admin.tenantId)
  const page = await browser.newPage()
  try {
    await loginPage(page, origin, { owner: password }, 'owner', '/admin')
    await page.getByRole('button', { name: new RegExp(name) }).click()
    await page.getByRole('button', { name: /회사 자료 열람/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('[name=reason]').fill('누락 처리 확인')
    await dialog.locator('[name=password]').fill(password)
    await dialog.getByRole('button', { name: '열람 시작', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: '설정', exact: true }).click()
    await page.getByRole('combobox', { name: '자료 종류' }).selectOption('audit')
    const rows = page.locator('.ma-records > div')
    for (const title of ['출퇴근 누락 정정 요청', '출퇴근 누락 알림', '출퇴근 누락 처리'])
      await expect(rows.filter({ hasText: title }).first()).toBeVisible()
  } finally {
    await page.close()
  }
}

// One reminder a day for a person, whichever of their days it was about and whatever happened since.
async function reminders({ origin, browser, operator, keys, week: w }) {
  const { admin, team, publish, begin } = await smallCompany(origin, operator, keys, '알림')
  await publish(week)
  const member = await admin.colleague('yun', '이윤서', [team.id])
  const other = await admin.colleague('peer', '한가람', [team.id])
  const hr = await admin.colleague('hr', '인사', [team.id], { hrAll: true })
  await begin(w[0])
  const send = async () => (await hr.post('/me/shift-gaps/reminders', undefined, 200)).count
  const settle = async (user, date) => {
    const { items } = await hr.get('/me/shift-gaps')
    const gap = items.find((item) => item.memberId === user.id && item.date === date)
    await hr.post(
      `/me/shift-gaps/${gap.id}/resolution`,
      { result: 'absent', reason: '결근' },
      204,
      match(gap),
    )
  }
  const subjects = async (user) => (await alerts(user)).map((item) => item.subject)
  // Being told that a day was filled in is no reminder of the others.
  await settle(other, w[4])
  const { people } = await hr.get('/me/shift-gaps')
  const sent = await Promise.all([send(), send()])
  assert.equal(sent[0] + sent[1], people, 'two presses at once reach each person once')
  assert.deepEqual(await subjects(member), [`${label(w[4])} 출근 누락`])
  assert.deepEqual(await subjects(other), [`${label(w[3])} 출근 누락`, `${label(w[4])} 출근 누락 처리`])
  // The day it named is asked for, or filled in by a manager. The older ones wait until tomorrow.
  const { items } = await member.get('/me/shift-days' + range(w))
  const named = items.find((item) => item.date === w[4])
  await member.post(
    `/me/shift-days/${named.id}/correction-requests`,
    { requestedStart: seoul(w[4], '09:00'), requestedEnd: seoul(w[4], '18:00'), reason: '근무' },
    201,
    match(named),
  )
  assert.equal(await send(), 0)
  await settle(other, w[3])
  assert.equal(await send(), 0)
  assert.equal((await subjects(member)).length, 1)
  // Yesterday's reminder does not hold back today's.
  await fixture(origin, (db) =>
    db.query("UPDATE notices SET created_at=created_at-interval '1 day' WHERE member_id=$1", [member.id]),
  )
  assert.equal(await send(), 1)
  await audited({ origin, browser, operator, password: keys.owner, admin })
}

// A night worker who clocked in after midnight: last night's record, corrected on the right day, and tonight's absence.
async function nightWork({ origin, browser, operator, keys, week: w }) {
  const { admin, team, publish, begin } = await smallCompany(origin, operator, keys, '야간')
  await publish(night)
  const worker = await admin.colleague('night', '야간', [team.id])
  const lead = await admin.colleague('lead', '서지안', [team.id], { leadTeamIds: [team.id] })
  await begin(w[0])
  const [mon, tue, wed] = w
  const days = async () =>
    (await worker.get('/me/shift-days' + range(w))).items.map(({ date }) => date).sort()
  await pastShift(origin, worker, tue, '00:30', '07:00')
  const open = [tue, wed, w[3], w[4]]
  assert.deepEqual(await days(), open, 'the record stands for Monday night, not for Tuesday night')
  // Nothing changes when the days are checked with the record already there.
  await fixture(origin, (db) =>
    db.query('DELETE FROM staff_missing_days WHERE tenant_id=$1', [admin.tenantId]),
  )
  await settleFrom(origin, admin, mon)
  assert.deepEqual(await days(), open)

  const page = await openPage(browser, origin, worker)
  const phone = await openPage(browser, origin, lead, 390)
  try {
    const dialog = page.getByRole('dialog')
    await page.getByRole('button', { name: '근태', exact: true }).click()
    if (tue.slice(0, 7) !== today().slice(0, 7))
      await page.getByRole('button', { name: '이전 달', exact: true }).click()
    await page.getByRole('button', { name: new RegExp(`${label(tue)} .*00:30 ~ 07:00`) }).click()
    // Ten minutes before the plan is still the same night.
    await dialog.getByLabel('출근 시각').fill('21:50')
    await expect(dialog.getByText(`출근 시각 · ${dayText(mon)}`)).toBeVisible()
    await expect(dialog.getByText('다음 날')).toHaveCount(0)
    await dialog.getByLabel('정정 사유').fill('출근 버튼을 늦게 누름')
    await dialog.getByRole('button', { name: '정정 요청', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    const [asked] = (await worker.get('/me/shift-corrections')).items
    assert.deepEqual([asked.requestedStart, asked.requestedEnd], [seoul(mon, '21:50'), seoul(tue, '07:00')])

    // The approver sees both dates, because the start is on another day than the record.
    await phone.reload()
    await phone.getByRole('button', { name: /근태 정정 요청/ }).click()
    const review = phone.getByRole('dialog', { name: '근태 정정 요청' })
    await expect(review).toContainText(`${dayText(mon)} 21:50 ~ `)
    await expect(review).toContainText(`${dayText(tue)} 07:00`)
    await review.getByRole('button', { name: '승인', exact: true }).click()
    await expect(review).toHaveCount(0)
  } finally {
    await page.close()
    await phone.close()
  }
  assert.deepEqual(await days(), open, 'the corrected record still stands for Monday night')
}

// HR of one team who leads another: each notice opens where that request can be decided.
async function links({ origin, browser, operator, keys, week: w }) {
  const { admin, team, publish, begin } = await smallCompany(origin, operator, keys, '겸임')
  await publish(week)
  const other = await admin.post('/admin/teams', { name: '운영팀' })
  const led = await admin.colleague('led', '이윤서', [other.id])
  const managed = await admin.colleague('managed', '한가람', [team.id])
  const both = await admin.colleague('both', '민하늘', [other.id], {
    hrTeamIds: [team.id],
    leadTeamIds: [other.id],
  })
  await begin(w[0])
  const asked = []
  for (const user of [led, managed]) {
    const { items } = await user.get('/me/shift-days' + range(w))
    const body = { requestedStart: seoul(w[4], '09:00'), requestedEnd: seoul(w[4], '18:00'), reason: '근무' }
    asked.push(
      await user.post(`/me/shift-days/${items[0].id}/correction-requests`, body, 201, match(items[0])),
    )
  }
  const page = await openPage(browser, origin, both)
  try {
    const dialog = page.getByRole('dialog')
    const notice = async (name) => {
      const inbox = page.getByRole('region', { name: '알림 목록' })
      if (!(await inbox.isVisible())) await page.getByRole('button', { name: /^알림/ }).first().click()
      await inbox
        .getByRole('button', { name: new RegExp(`^근태 정정 요청.*${name}`) })
        .first()
        .click()
    }
    await notice('한가람')
    await expect(dialog.getByRole('button', { name: '인사 관리 보기', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await notice('이윤서')
    await dialog.getByRole('button', { name: '승인', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await page.close()
  }
  const states = await Promise.all(
    asked.map(async (request, at) => {
      const { items } = await [led, managed][at].get('/me/shift-corrections')
      return items.find((item) => item.id === request.id).status
    }),
  )
  assert.deepEqual(states, ['approved', 'pending'])
}

// A server from 047 answers with request_id and its contract refuses an empty one.
async function rollback({ origin, operator, keys, week: w }) {
  const { admin, team, publish, begin } = await smallCompany(origin, operator, keys, '복구')
  await publish(week)
  const member = await admin.colleague('yun', '이윤서', [team.id])
  const hr = await admin.colleague('hr', '인사', [team.id], { hrAll: true })
  await begin(w[0])
  const shift = await pastShift(origin, member, w[4], '09:00')
  const gap = (await hr.get('/me/shift-gaps')).items.find((item) => item.id === shift.id)
  const fill = { result: 'worked', endedAt: seoul(w[4], '18:00'), reason: '퇴근 버튼을 누르지 않고 퇴근' }
  await hr.post(`/me/shift-gaps/${gap.id}/resolution`, fill, 204, match(gap))
  await fixture(origin, async (db) => {
    const { rows } = await db.query('SELECT id,request_id FROM staff_corrections WHERE shift_id=$1', [
      shift.id,
    ])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].request_id, rows[0].id)
    // A request that does not exist is still refused.
    await assert.rejects(
      db.query(
        `INSERT INTO staff_corrections(tenant_id,shift_id,request_id,actor_id,reason,previous_start,started_at,ended_at,decided_at)
        SELECT tenant_id,shift_id,'nowhere',actor_id,reason,previous_start,started_at,ended_at,decided_at
        FROM staff_corrections WHERE shift_id=$1`,
        [shift.id],
      ),
      { code: '23503' },
    )
  })
}

/** 출퇴근 누락: 판정, 정정 승인자 순서, 인사 담당자의 처리. 한 회사에서 지난주를 되돌려 확인한다. */
export async function missedShiftsTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '누락')
  const outsider = await freshCompany(origin, operator, keys.owner, '누락 다른 회사')
  const division = await admin.post('/admin/teams', { name: '사업본부', organizationType: 'division' })
  const team = await admin.post('/admin/teams', { name: '제품팀', parentId: division.id })
  const other = await admin.post('/admin/teams', { name: '운영팀' })
  const lead = await admin.colleague('lead', '팀장', [team.id], { leadTeamIds: [team.id] })
  const boss = await admin.colleague('boss', '본부장', [division.id], { leadTeamIds: [division.id] })
  const member = await admin.colleague('yun', '이윤서', [team.id])
  const peer = await admin.colleague('peer', '한가람', [team.id])
  const nightWorker = await admin.colleague('night', '야간', [other.id])
  const hr = await admin.colleague('hr', '인사', [division.id], { hrAll: true })
  const hr2 = await admin.colleague('hr2', '인사둘', [division.id], { hrAll: true })
  const scoped = await admin.colleague('scoped', '운영인사', [division.id], { hrTeamIds: [other.id] })
  Object.assign(member, { team: team.id, division: division.id })
  const publish = (rules, tag) =>
    admin.request(
      'PUT',
      '/admin/policies/work',
      { rules, reason: '누락 시험 정책', effectiveFrom: today() },
      200,
      { 'If-Match': tag },
    )
  for (const company of [admin, outsider])
    await company.request(
      'PUT',
      '/admin/policies/work',
      { rules: week, reason: '누락 시험 정책', effectiveFrom: today() },
      200,
      { 'If-Match': '"v0"' },
    )
  const nights = await admin.post('/admin/teams', { name: '야간팀', parentId: other.id })
  const worker = (await admin.get('/admin/members')).items.find((item) => item.id === nightWorker.id)
  await admin.patch('/admin/members/' + nightWorker.id, { teamIds: [other.id, nights.id] }, worker.etag)
  await publish({ ...night, targetTeamIds: [nights.id] }, '"v1"')
  await signIn(origin, nightWorker)
  await longAgo(origin, admin.tenantId)
  const people = { origin, browser, admin, outsider, lead, boss, member, peer, nightWorker, hr, hr2, scoped }
  const context = { ...people, week: lastWeek() }
  await days(context)
  await requests(context)
  await gaps(context)
  await screens(context)
  const fresh = { origin, browser, operator, keys, week: context.week }
  await reminders(fresh)
  await nightWork(fresh)
  await links(fresh)
  await rollback(fresh)
}

/** The same screens with made-up answers, so every width shows the people and days of the design. */
export async function missedShiftsLayout({ page, origin, inspect }) {
  const at = seoul
  const id = { id: 'sample', version: 1, etag: '"v1"', memberId: 'sample' }
  const request = {
    ...id,
    shiftId: 'sample',
    shiftVersion: 1,
    status: 'pending',
    originalStart: at('2026-12-14', '09:00'),
    originalEnd: null,
    requestedStart: at('2026-12-14', '09:00'),
    requestedEnd: at('2026-12-14', '18:00'),
    requestedAt: new Date().toISOString(),
    reason: '퇴근 버튼을 누르지 않고 퇴근',
  }
  const gap = (kind, displayName, teamName, date) => ({
    ...id,
    id: displayName,
    kind,
    displayName,
    teamName,
    date,
    startsAt: at(date, '09:00'),
    endsAt: at(date, '18:00'),
  })
  const items = [
    gap('clockIn', '정다온', '디자인팀', '2026-12-10'),
    gap('clockOut', '한가람', '제품팀', '2026-12-09'),
    gap('clockOut', '이도윤', '제품팀', '2026-12-08'),
  ]
  const period = { from: '2026-12-07', through: '2026-12-13', people: 3 }
  const shift = (date, time, end) => ({
    ...id,
    id: date,
    mode: 'fixed',
    location: 'office',
    workPolicyVersion: 1,
    startedAt: at(date, time),
    endedAt: end ? at(date, end) : null,
    ...(end ? {} : { missed: true }),
  })
  const day = (date, state, reason) => ({
    ...id,
    id: date,
    date,
    state,
    startsAt: at(date, '09:00'),
    endsAt: at(date, '18:00'),
    ...(reason ? { reason } : {}),
  })
  const list = (rows) => () => ({ items: rows, nextCursor: null })
  const routes = {
    '/me/home': (now) => ({
      ...now,
      shiftGaps: period,
      shiftReviews: [{ request, displayName: '이윤서', teamName: '제품팀', managed: false }],
    }),
    '/me/shift-gaps': () => ({ ...period, items }),
    '/me/shifts/current': (now) => ({ ...now, reviewer: { role: 'lead', name: '서지안' } }),
    '/me/shifts?*': list([
      shift('2026-12-14', '09:00'),
      shift('2026-12-11', '09:01', '18:01'),
      shift('2026-12-08', '09:02', '18:02'),
    ]),
    '/me/shift-days?*': list([
      day('2026-12-10', 'missing'),
      day('2026-12-09', 'absent', '연락 없이 결근'),
      day('2026-12-07', 'requested'),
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
  await page.goto(origin + '/app')
  await expect(btn(/지난주 출퇴근 누락/)).toContainText('12월 7일 ~ 13일')
  const more = btn(/건 더 보기$/)
  if (await more.count()) await more.click()
  await inspect('today-attendance')
  await btn(/근태 정정 요청/).click()
  await expect(dialog).toContainText('09:00 출근 · 퇴근 누락')
  await inspect('shift-review')
  await shut()
  await btn(/지난주 출퇴근 누락/).click()
  await expect(btn(/한가람/)).toBeVisible()
  await inspect('shift-gaps')
  await btn(/한가람/).click()
  await expect(dialog).toHaveAccessibleName('퇴근 누락 처리')
  await inspect('shift-gap-end')
  await page.keyboard.press('Escape')
  await btn(/정다온/).click()
  await expect(dialog).toHaveAccessibleName('출근 누락 처리')
  await inspect('shift-gap-start')
  await dialog.getByLabel('결근').check()
  await inspect('shift-gap-absent')
  // An edited form asks before it closes.
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '나가기', exact: true }).click()
  await shut()
  if (!(await page.getByRole('button', { name: '근태', exact: true }).isVisible()))
    await page.getByRole('button', { name: '더보기', exact: true }).click()
  await page.getByRole('button', { name: '근태', exact: true }).click()
  await expect(btn(/12월 14일 월요일/)).toContainText('퇴근 누락')
  await inspect('attendance-missed')
  await btn(/12월 14일 월요일/).click()
  await expect(dialog).toContainText('서지안 조직장이 승인하면 바뀌어요.')
  await inspect('attendance-missed-request')
  await shut()
  for (const path of Object.keys(routes)) await page.unroute(origin + '/v1' + path)
  await page.goto(origin + '/app')
}
