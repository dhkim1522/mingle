import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const zone = 'Asia/Seoul'
const match = (item) => ({ 'If-Match': item.etag })
export const seoulDay = (offset = 0) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date(Date.now() + offset * 86_400_000))
const seoulTime = (time, offset = 0) => new Date(`${seoulDay(offset)}T${time}:00+09:00`).toISOString()
const titles = (items) => items.map((item) => item.title)

export const workRules = {
  targetTeamIds: [],
  workdays: [1, 2, 3, 4, 5, 6, 7],
  dailyMinutes: 540,
  allowOvernight: true,
  enabledModes: ['fixed'],
  enabledLocations: ['office'],
  schedules: [{ mode: 'fixed', window: { start: '09:00', end: '18:00', endsNextDay: false }, breaks: [] }],
}
export const publish = async (admin, kind, rules) =>
  admin.request(
    'PUT',
    '/admin/policies/' + kind,
    { rules, reason: '시험 정책', effectiveFrom: seoulDay() },
    200,
    { 'If-Match': (await admin.get('/admin/policies/' + kind)).etag },
  )

// Times pass only in the database. `hours` is how long ago the clock-in happened.
export const age = (origin, id, hours) =>
  fixture(origin, async (db) => {
    const { rowCount } = await db.query(
      `UPDATE staff_shifts SET started_at=t.at,effective_start=t.at,work_date=(t.at AT TIME ZONE time_zone)::date
         FROM (SELECT now()-make_interval(hours=>$2) AS at) t WHERE id=$1`,
      [id, hours],
    )
    assert.equal(rowCount, 1)
  })

async function missedShifts({ origin, admin, hr, member, peer, outsider }) {
  const { version } = (await member.get('/me/policies')).work
  const clock = { mode: 'fixed', location: 'office', workPolicyVersion: version }
  const current = () => member.get('/me/shifts/current')
  const status = async () => (await peer.get('/members/' + member.id)).presence?.state
  const decide = (id) => '/hr/shift-corrections/' + id + '/decisions'
  const correct = (shift, hours) => ({
    requestedStart: shift.startedAt,
    requestedEnd: new Date(Date.parse(shift.startedAt) + hours * 3_600_000).toISOString(),
    reason: '퇴근 기록을 잊음',
  })

  // A long night shift past midnight is still in progress and ends normally.
  const night = await member.post('/me/shifts', clock)
  await age(origin, night.id, 17)
  let now = await current()
  assert.equal(now.active.id, night.id)
  assert.deepEqual(now.missed, [])
  assert.equal(await status(), 'working')
  assert.equal(await member.post('/me/shifts', clock, 409), 'SHIFT_OVERLAP')
  await member.post(`/me/shifts/${night.id}/end`, undefined, 200, match(night))
  await fixture(origin, (db) =>
    db.query(
      `UPDATE staff_shifts SET started_at=started_at-interval '9 days',ended_at=ended_at-interval '9 days',
        effective_start=effective_start-interval '9 days',effective_end=effective_end-interval '9 days',
        work_date=work_date-9 WHERE id=$1`,
      [night.id],
    ),
  )

  // A forgotten clock-out neither blocks today nor counts as working.
  const forgotten = await member.post('/me/shifts', clock)
  await age(origin, forgotten.id, 48)
  now = await current()
  assert.equal(now.active, null)
  assert.deepEqual(
    now.missed.map(({ id, missed, endedAt }) => ({ id, missed, endedAt })),
    [{ id: forgotten.id, missed: true, endedAt: null }],
  )
  assert.notEqual(await status(), 'working')
  const old = now.missed[0]
  assert.equal(await member.post(`/me/shifts/${old.id}/end`, undefined, 409, match(old)), 'SHIFT_CLOSED')
  const outcomes = await Promise.all([1, 2].map(() => member.post('/me/shifts', clock, [201, 409])))
  const [today, ...extra] = outcomes.filter((value) => value.id)
  assert.equal(extra.length, 0)
  assert.ok(outcomes.includes('SHIFT_OVERLAP'))
  now = await current()
  assert.equal(now.active.id, today.id)
  assert.equal(now.missed[0].id, old.id)
  assert.equal(await status(), 'working')

  // Only the member asks. The row leaves the list while HR decides and returns after a refusal.
  const ask = `/me/shifts/${old.id}/correction-requests`
  for (const other of [peer, hr, outsider]) await other.post(ask, correct(old, 9), 404, match(old))
  const first = await member.post(ask, correct(old, 9), 201, match(old))
  assert.deepEqual((await current()).missed, [])
  await peer.post(decide(first.id), { decision: 'approve' }, 403, match(first))
  await outsider.post(decide(first.id), { decision: 'approve' }, [403, 404], match(first))
  await hr.post(decide(first.id), { decision: 'reject', reason: '시각 확인 필요' }, 200, match(first))
  assert.equal((await current()).missed[0].id, old.id)
  const second = await member.post(ask, correct(old, 8), 201, match(old))
  await hr.post(decide(second.id), { decision: 'approve' }, 200, match(second))
  now = await current()
  assert.deepEqual(now.missed, [])
  assert.equal(now.active.id, today.id)
  const fixed = await member.get('/me/shifts/' + old.id)
  assert.equal(fixed.effectiveEndedAt, correct(old, 8).requestedEnd)
  assert.equal(fixed.missed, undefined)
  await member.post(`/me/shifts/${today.id}/end`, undefined, 200, match(today))

  // The same rule for a blocked clock-in whose clock-out was never added to the request.
  const network = '/admin/attendance-network'
  const check = async (enabled) =>
    admin.request(
      'PUT',
      network,
      { enabled, networks: [{ name: '본사', address: '203.0.113.10' }] },
      200,
      match(await admin.get(network)),
    )
  await check(true)
  assert.equal(await peer.post('/me/shifts', clock, 422), 'OUTSIDE_OFFICE')
  const { blockedAt } = await peer.get('/me/shifts/current')
  const request = await peer.post(
    '/me/shift-corrections',
    { requestedStart: blockedAt, reason: '사무실 인터넷 끊김' },
    201,
  )
  assert.equal(await peer.post('/me/shifts', clock, 409), 'SHIFT_REQUESTED')
  await fixture(origin, (db) =>
    db.query(
      `UPDATE staff_requests SET requested_start=requested_start-interval '2 days',
        blocked_at=blocked_at-interval '2 days',
        blocked_shift=jsonb_set(blocked_shift,'{workDate}',to_jsonb(((blocked_shift->>'workDate')::date-2)::text))
       WHERE id=$1`,
      [request.id],
    ),
  )
  const waiting = (await peer.get('/me/shift-corrections')).items.find((item) => item.id === request.id)
  assert.equal(waiting.missed, true)
  assert.equal(
    await peer.post(`/me/shift-corrections/${request.id}/end`, undefined, 409, match(waiting)),
    'SHIFT_CLOSED',
  )
  await check(false)
  const next = await peer.post('/me/shifts', clock)
  await hr.post(decide(request.id), { decision: 'approve' }, 200, match(waiting))
  now = await peer.get('/me/shifts/current')
  assert.equal(now.active.id, next.id)
  assert.equal(now.missed.length, 1)
}

async function today({ admin, hr, member, peer, outsider, team, otherTeam }) {
  const home = (user = member) => user.get('/me/home')
  const empty = await home()
  assert.deepEqual([empty.today, empty.tasks, empty.approvals, empty.events], [seoulDay(), [], [], []])

  // My unfinished work that is due, oldest first. Later, finished and other people's work stays out.
  const task = (title, dueOn, assigneeId = member.id, rest = {}) =>
    member.post(`/teams/${team.id}/tasks`, { title, assigneeId, ...(dueOn ? { dueOn } : {}), ...rest })
  const project = await peer.post(`/teams/${team.id}/projects`, { name: '새 서비스' })
  await task('오늘 업무', seoulDay())
  await task('지난 업무', seoulDay(-3), member.id, { projectId: project.id })
  await task('내일 업무', seoulDay(1))
  await task('기한 없는 업무')
  await task('끝낸 업무', seoulDay(), member.id, { status: 'done' })
  await task('동료 업무', seoulDay(), peer.id)
  const { tasks } = await home()
  assert.deepEqual(
    tasks.map(({ title, dueOn, projectName }) => [title, dueOn, projectName]),
    [
      ['지난 업무', seoulDay(-3), '새 서비스'],
      ['오늘 업무', seoulDay(), undefined],
    ],
  )
  assert.deepEqual(titles((await home(peer)).tasks), ['동료 업무'])

  // Company-wide events, meetings I attend and my own teams' schedules. A meeting I can see but do
  // not attend, another team's schedule, a cancelled one and other days stay out.
  const meeting = (title, startsAt, endsAt, attendeeIds, user = peer, audience = team) =>
    user.post('/company/events', {
      kind: 'meeting',
      title,
      startsAt,
      endsAt,
      timeZone: zone,
      attendeeIds,
      audienceTeamIds: [audience.id],
      location: '3층 회의실',
    })
  await meeting('참석 회의', seoulTime('10:00'), seoulTime('11:00'), [member.id])
  await meeting('남의 회의', seoulTime('10:00'), seoulTime('11:00'), [])
  await meeting('어제 회의', seoulTime('10:00', -1), seoulTime('11:00', -1), [member.id])
  // Its creator limited it to another team, so naming the member does not reveal it.
  await meeting('비공개 회의', seoulTime('10:00'), seoulTime('11:00'), [member.id], hr, otherTeam)
  const called = await meeting('취소한 회의', seoulTime('12:00'), seoulTime('13:00'), [member.id])
  await peer.post(`/company/events/${called.id}/cancel`, undefined, 200, match(called))
  await admin.post('/company/events', {
    kind: 'company',
    title: '창립 기념일',
    startsAt: seoulTime('00:00'),
    endsAt: seoulTime('00:00', 1),
    allDay: true,
    timeZone: zone,
    attendeeIds: [],
    audienceTeamIds: [team.id, otherTeam.id],
  })
  const schedule = (user, target, title, start, end) =>
    user.post(`/teams/${target.id}/events`, {
      title,
      startsAt: seoulTime(start),
      endsAt: seoulTime(end),
      timeZone: zone,
    })
  await schedule(peer, team, '팀 일정', '09:00', '09:30')
  const dropped = await schedule(peer, team, '취소한 팀 일정', '14:00', '15:00')
  await peer.post(`/events/${dropped.id}/cancel`, undefined, 200, match(dropped))
  await schedule(hr, otherTeam, '다른 팀 일정', '09:00', '09:30')
  const { events } = await home()
  assert.deepEqual(
    events.map(({ title, type, place, allDay }) => [title, type, place, allDay]),
    [
      ['창립 기념일', 'company', undefined, true],
      ['팀 일정', 'team', team.name, false],
      ['참석 회의', 'company', '3층 회의실', false],
    ],
  )

  // Documents waiting for me, longest wait first, also as a delegate while the delegation lasts.
  const { version: policyVersion } = (await member.get('/me/policies')).approval
  const document = async (title, approver) => {
    const draft = await hr.post('/approvals', { title, body: '검토 요청', amountKrw: 120000 }, 201)
    return hr.post(
      `/approvals/${draft.id}/submit`,
      {
        policyVersion,
        stages: [{ mode: 'sequential', approverIds: [approver.id] }],
        referenceIds: [peer.id],
      },
      200,
      match(draft),
    )
  }
  const one = await document('먼저 올린 결재', member)
  await document('나중 결재', member)
  await document('위임한 결재', admin)
  await hr.post('/approvals', { title: '임시 저장', body: '검토 요청' }, 201)
  let { approvals } = await home()
  assert.deepEqual(titles(approvals), ['먼저 올린 결재', '나중 결재'])
  assert.deepEqual([approvals[0].authorName, approvals[0].amountKrw], ['인사', 120000])
  assert.ok(Math.abs(Date.now() - Date.parse(approvals[0].submittedAt)) < 60_000)
  // Being a reference is not something to do.
  assert.deepEqual((await home(peer)).approvals, [])
  const grant = await admin.post('/me/delegations', {
    delegateId: member.id,
    scope: 'general',
    fromTime: new Date(Date.now() - 60_000).toISOString(),
    toTime: new Date(Date.now() + 3_600_000).toISOString(),
  })
  assert.deepEqual(titles((await home()).approvals), ['먼저 올린 결재', '나중 결재', '위임한 결재'])
  await admin.post(`/me/delegations/${grant.id}/revoke`, undefined, 200, match(grant))
  await member.post(
    `/approvals/${one.id}/decisions`,
    { stepId: one.steps[0].id, decision: 'approve' },
    200,
    match(one),
  )
  approvals = (await home()).approvals
  assert.deepEqual(titles(approvals), ['나중 결재'])
  const inbox = (await member.get('/approvals?box=inbox')).items
  assert.deepEqual(
    inbox.map((item) => item.id),
    approvals.map((item) => item.id),
  )

  // Nothing crosses to another company, and nobody reads it signed out or asks for someone else's.
  assert.deepEqual((({ tasks, approvals, events }) => [tasks, approvals, events])(await home(outsider)), [
    [],
    [],
    [],
  ])
  await member.get('/me/home?memberId=' + peer.id, 400)
}

// The first screen: clock in, ask for a forgotten clock-out, open today's work and clock out.
async function screen({ origin, browser, admin, team }) {
  const user = await admin.colleague('da', '다온', [team.id])
  const { version } = (await user.get('/me/policies')).work
  const shift = await user.post('/me/shifts', {
    mode: 'fixed',
    location: 'office',
    workPolicyVersion: version,
  })
  await age(origin, shift.id, 48)
  await user.post(`/teams/${team.id}/tasks`, { title: '안내문 확인', assigneeId: user.id, dueOn: seoulDay() })
  const page = await browser.newPage()
  try {
    await loginPage(page, origin, { [user.email]: user.password }, user.email)
    await expect(page.getByRole('heading', { name: '홈', exact: true })).toBeVisible()
    const button = (name) => page.getByRole('button', { name, exact: true })
    const work = page.getByRole('region', { name: '오늘의 근무' })
    await button('출근하기').click()
    await expect(work).toContainText('근무 중')

    const missed = page.getByRole('button', { name: /퇴근 시각 입력/ })
    await missed.click()
    const dialog = page.getByRole('dialog', { name: '근태 정정 요청' })
    await expect(dialog).toContainText('퇴근 누락')
    const from = await dialog.locator('[name=start]').inputValue()
    const until = new Date(Date.parse(`2026-01-01T${from}Z`) + 9 * 3_600_000).toISOString().slice(11, 16)
    await dialog.locator('[name=end]').fill(until)
    await dialog.locator('[name=reason]').fill('퇴근 기록을 잊음')
    await dialog.locator('button[type=submit]').click()
    await expect(dialog).toHaveCount(0)
    await expect(missed).toHaveCount(0)
    await expect(work).toContainText('근무 중')

    await page.getByRole('button', { name: /안내문 확인/ }).click()
    await expect(page.getByRole('dialog').locator('#msw-title')).toHaveValue('안내문 확인')
    await page.keyboard.press('Escape')
    await button('홈').click()
    // The next step of the day is the main button, in and out alike.
    await expect(button('퇴근하기')).toHaveAttribute('data-variant', 'primary')
    await button('퇴근하기').click()
    await expect(work).toContainText('퇴근 완료')
    await expect(button('출근하기')).toHaveCount(0)
  } finally {
    await page.close()
  }
}

// Without a policy an administrator opens its settings from here. Everyone else is told whom to ask.
async function unset({ origin, browser, admin, member }) {
  const open = async (user) => {
    const context = await browser.newContext({ locale: 'ko-KR' })
    const page = await context.newPage()
    await loginPage(page, origin, { [user.email]: user.password }, user.email)
    const work = page.getByRole('region', { name: '오늘의 근무' })
    await expect(work).toContainText('적용할 근무 정책이 없어요.')
    return { context, page, work, settings: work.getByRole('button', { name: '설정하기', exact: true }) }
  }
  const owner = await open(admin)
  try {
    await expect(owner.work).not.toContainText('요청해 주세요')
    const opened = owner.page.waitForEvent('popup')
    await owner.settings.click()
    const settings = await opened
    await expect(settings.getByRole('heading', { name: '근태 설정', exact: true })).toBeVisible()
  } finally {
    await owner.context.close()
  }
  const other = await open(member)
  try {
    await expect(other.work).toContainText('관리자에게 설정을 요청해 주세요.')
    await expect(other.settings).toHaveCount(0)
  } finally {
    await other.context.close()
  }
}

// An approved correction fills in the missing clock-out in the operator's records too.
async function operatorRecords({ origin, browser, operator, password, admin, member }) {
  const { name } = (await operator.get('/platform/tenants')).items.find((item) => item.id === admin.tenantId)
  const period = new URLSearchParams({ from: seoulDay(-7), to: seoulDay(1) })
  const { items } = await member.get('/me/shifts?' + period)
  const { effectiveEndedAt } = items.find((item) => item.correctionId)
  const ended = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
  const page = await browser.newPage()
  try {
    await loginPage(page, origin, { owner: password }, 'owner', '/admin')
    await page.getByRole('button', { name: new RegExp(name) }).click()
    await page.getByRole('button', { name: /회사 자료 열람/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('[name=reason]').fill('정정한 근무 확인')
    await dialog.locator('[name=password]').fill(password)
    await dialog.getByRole('button', { name: '열람 시작', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: '근태', exact: true }).click()
    const rows = page.locator('.ma-records > div').filter({ hasText: member.actor.displayName })
    await expect(rows).toHaveCount(3)
    await expect(rows.filter({ hasText: '근무 중' })).toHaveCount(0)
    await expect(rows.filter({ hasText: ended.format(new Date(effectiveEndedAt)) }).first()).toContainText(
      '퇴근',
    )
  } finally {
    await page.close()
  }
}

/** Presses the clock as if from outside the allowed networks. */
export async function press(page, url, name) {
  await page.route(url, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 422, json: { code: 'OUTSIDE_OFFICE', requestId: randomUUID() } })
      : route.fallback(),
  )
  await page.getByRole('button', { name, exact: true }).click()
  const note = `허용 IP에서만 ${name.slice(0, 2)}할 수 있어요.`
  await expect(page.getByText(note)).toBeInViewport({ ratio: 1 })
  await page.unroute(url)
}

// Screens the sample company does not reach by itself. Only the two responses are replaced.
export async function homeLayout({ page, origin, inspect }) {
  const open = async (change, shown) => {
    const routes = ['home', 'shifts/current'].map((path) => origin + '/v1/me/' + path)
    for (const url of routes)
      await page.route(url, async (route) => {
        // A refresh still in flight when the page moves on or the route is removed needs no answer from here.
        try {
          const response = await route.fetch()
          const now = await response.json()
          await route.fulfill({ response, json: { ...now, ...change(now) } })
        } catch {}
      })
    await page.goto(origin + '/app')
    await expect(page.locator('.home')).toContainText(shown)
    return async () => {
      for (const url of routes) await page.unroute(url)
    }
  }
  const shift = (now, from, to) => {
    const at = (hours) => new Date(Date.parse(now.serverTime) - hours * 3_600_000).toISOString()
    return {
      id: 'sample',
      memberId: 'sample',
      version: 1,
      etag: '"v1"',
      mode: 'fixed',
      location: 'office',
      workPolicyVersion: 1,
      startedAt: at(from),
      endedAt: to === undefined ? null : at(to),
    }
  }
  const none = { active: null, latestCompleted: null, missed: [], blockedAt: undefined }
  let close = await open(
    (now) =>
      now.tasks
        ? {
            tasks: Array.from({ length: 8 }, (_, i) => ({
              id: 'sample-' + i,
              teamId: 'product',
              title: i ? `반복 업무 ${i}` : '이름이 길어 두 줄로 넘어가는 분기 운영 보고서 초안 검토와 수정',
              projectName: '신규 서비스 출시',
              dueOn: i ? now.today : '2026-01-05',
            })),
            mail: {
              unread: 128,
              items: Array.from({ length: 3 }, (_, i) => ({
                id: 'sample-' + i,
                fromName: i ? '서지안' : '이름이 아주 긴 바깥 협력사의 고객 지원 담당자',
                subject: i ? '' : '이름이 길어 두 줄로 넘어가는 분기 행사 장소 후보와 견적서 전달',
                at: i ? now.serverTime : '2026-01-05T00:00:00.000Z',
              })),
            },
          }
        : { ...none, missed: [{ ...shift(now, 24), missed: true }] },
    '퇴근 시각 입력',
  )
  await inspect('today-missed')
  await page.getByRole('button', { name: /건 더 보기$/ }).click()
  await expect(page.locator('.home-row').nth(5)).toBeFocused()
  await inspect('today-all')
  await close()
  close = await open(
    (now) => (now.tasks ? { tasks: [], approvals: [], events: [], mail: undefined } : none),
    '출근 전',
  )
  await expect(page.locator('.home')).toContainText('할 일이 없어요')
  await press(page, origin + '/v1/me/shifts', '출근하기')
  await inspect('today-blocked')
  await close()
  close = await open((now) => (now.tasks ? {} : { ...none, active: shift(now, 3) }), '근무 중')
  await press(page, origin + '/v1/me/shifts/sample/end', '퇴근하기')
  await inspect('today-on-blocked')
  await close()
}

// Unread mail in my own inbox only, newest first, three at most with the exact number.
async function mail({ origin, browser, member, peer, outsider }) {
  const home = (user = member) => user.get('/me/home')
  assert.equal((await home()).mail, undefined)
  const put = (user, subject, minutes, { folder = 'inbox', read = false } = {}) =>
    fixture(origin, async (db) => {
      const message = randomUUID()
      const {
        rows: [{ tenantId }],
      } = await db.query('SELECT tenant_id AS "tenantId" FROM members WHERE id=$1', [user.id])
      await db.query(
        `INSERT INTO mail_messages(tenant_id,id,from_name,from_address,subject,body,state)
         VALUES($1,$2,'서지안','jian@example.com',$3,'본문에만 있는 말','sent')`,
        [tenantId, message, subject],
      )
      const { rows } = await db.query(
        `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder,read_at,at)
         VALUES($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END,now()-make_interval(mins=>$7)) RETURNING id`,
        [tenantId, user.id, message, folder === 'sent' ? 'sent' : 'received', folder, read, minutes],
      )
      return rows[0].id
    })
  await put(member, '네 번째', 40)
  await put(member, '', 30)
  await put(member, '두 번째', 20)
  const newest = await put(member, '첫 번째', 10)
  await put(member, '읽은 메일', 5, { read: true })
  await put(member, '스팸', 5, { folder: 'spam' })
  await put(member, '보낸 메일', 5, { folder: 'sent' })
  await put(peer, '동료의 메일', 1)
  const found = (await home()).mail
  assert.equal(found.unread, 4)
  assert.deepEqual(
    found.items.map((item) => item.subject),
    ['첫 번째', '두 번째', ''],
  )
  assert.deepEqual(Object.keys(found.items[0]).sort(), ['at', 'fromName', 'id', 'subject'])
  assert.deepEqual([found.items[0].id, found.items[0].fromName], [newest, '서지안'])
  assert.deepEqual(
    (await home(peer)).mail.items.map((item) => item.subject),
    ['동료의 메일'],
  )
  assert.equal((await home(outsider)).mail, undefined)

  // Opening one from home reads it, so home then counts one less. Reading the rest removes the card.
  const page = await browser.newPage()
  try {
    await loginPage(page, origin, { [member.email]: member.password }, member.email)
    const card = page.getByRole('region', { name: '새 메일' })
    const button = (name) => page.getByRole('button', { name, exact: true })
    await expect(card).toContainText('4건')
    await expect(card).toContainText('제목 없음')
    await card.getByRole('button', { name: /첫 번째/ }).click()
    await expect(page.getByRole('heading', { name: '첫 번째' })).toBeVisible()
    await button('홈').click()
    await expect(card).toContainText('3건')
    await expect(card).toContainText('네 번째')
    await button('새 메일 전체 보기').click()
    await expect(page.getByRole('heading', { name: /받은 메일/ })).toBeVisible()
    await button('홈').click()
    await expect(card).toBeVisible()
    const { items } = await member.get('/mail?folder=inbox')
    await member.request('POST', '/mail/changes', { ids: items.map(({ id }) => id), action: 'read' }, 204)
    // The change arrives without reloading the screen.
    await expect(card).toHaveCount(0)
  } finally {
    await page.close()
  }
}

// Two fresh companies, so the day starts empty and the clock can be moved.
export async function homeTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '홈')
  const outsider = await freshCompany(origin, operator, keys.owner, '다른 회사')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const otherTeam = await admin.post('/admin/teams', { name: '영업팀' })
  const member = await admin.colleague('ga', '가람', [team.id])
  const peer = await admin.colleague('na', '나래', [team.id], { leadTeamIds: [team.id] })
  const hr = await admin.colleague('hr', '인사', [otherTeam.id], { hrAll: true, leadTeamIds: [otherTeam.id] })
  await unset({ origin, browser, admin, member })
  await publish(admin, 'work', workRules)
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'delegation', 'reference'],
    parallelRule: 'all',
    amountRoutes: [],
  })
  const people = { origin, browser, admin, outsider, member, peer, hr, team, otherTeam }
  await api(origin).get('/me/home', 401, { 'X-Membership-Id': member.id })
  await screen(people)
  await missedShifts(people)
  await operatorRecords({ ...people, operator, password: keys.owner })
  await today(people)
  await mail(people)
}
