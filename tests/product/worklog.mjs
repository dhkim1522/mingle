import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { pickFilter } from './list-filter.mjs'
import { fixture, loginPage } from './managed-login.mjs'
import { lastWeek, longAgo, settleFrom } from './missed-shifts.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
const after = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
const window = { start: '09:00', end: '18:00', endsNextDay: false }
const lunch = { start: '12:00', end: '13:00', endsNextDay: false }
const rules = {
  ...workRules,
  workdays: [1, 2, 3, 4, 5],
  dailyMinutes: 480,
  schedules: [{ mode: 'fixed', window, breaks: [lunch] }],
}
const row = (list, user) => list.people.find(({ memberId }) => memberId === user.id)
const sums = ({ workedMinutes, overtimeMinutes, late, leftEarly, absent, leaveMinutes }) => [
  workedMinutes,
  overtimeMinutes,
  late,
  leftEarly,
  absent,
  leaveMinutes,
]

/** One record under the policy in force, planted where nobody can clock in any more. */
const shift = (origin, admin, user, date, from, to) =>
  fixture(origin, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO staff_shifts(tenant_id,member_id,mode,location,work_policy_version,policy,time_zone,work_date,
        started_at,ended_at,effective_start,effective_end)
      SELECT p.tenant_id,$2,'fixed','office',p.version,jsonb_build_object('version',p.version,'rules',p.rules),
        'Asia/Seoul',$3,$4,$5,$4,$5 FROM business_policies p WHERE p.tenant_id=$1 AND p.kind='work'
      ORDER BY p.version DESC LIMIT 1 RETURNING id`,
      [admin.tenantId, user.id, date, seoul(date, from), to && seoul(date, to)],
    )
    return rows[0].id
  })
const leave = (origin, admin, user, { unit, from, to, days, state = 'approved' }) =>
  fixture(origin, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO approvals(tenant_id,author_id,kind,title,state,policy_version)
        VALUES($1,$2,'leave','휴가',$3,1) RETURNING id`,
      [admin.tenantId, user.id, state],
    )
    await db.query(
      `INSERT INTO leave_requests(tenant_id,approval_id,member_id,leave_type,unit,starts_at,ends_at,reason,
        work_version,leave_version,minutes,portions,allow_overlap)
      VALUES($1,$2,$3,'annual',$4,$5,$6,'병원 진료',1,1,0,$7,false)`,
      [admin.tenantId, rows[0].id, user.id, unit, from, to, JSON.stringify([{ days }])],
    )
  })
const audits = (origin, tenantId, actorId) =>
  fixture(origin, async (db) => {
    const { rows } = await db.query(
      `SELECT action,target_type AS target,target_id AS id,result FROM audit WHERE tenant_id=$1 AND actor_id=$2
        AND action IN ('getWorkLog','listWorkLogDays') ORDER BY at`,
      [tenantId, actorId],
    )
    return rows
  })

/** 근무 조회: 본인 화면과 같은 숫자, 조건에 맞는 합계, 담당 범위와 고객사 분리, 열람 기록. */
export async function worklogTest(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '근무 조회')
  const outsider = await freshCompany(origin, operator, keys.owner, '근무 조회 다른 회사')
  for (const company of [admin, outsider]) await publish(company, 'work', rules)
  const product = await admin.post('/admin/teams', { name: '제품팀' })
  const office = await admin.post('/admin/teams', { name: '운영팀' })
  const some = (permissions) => ({ hrTeamIds: [product.id], hrPermissions: permissions })
  const member = await admin.colleague('yun', '이윤서', [product.id])
  const namesake = await admin.colleague('yun2', '이윤서', [product.id])
  const other = await admin.colleague('ops', '한가람', [office.id])
  const lead = await admin.colleague('lead', '서지안', [product.id], { leadTeamIds: [product.id] })
  const hr = await admin.colleague('hr', '인사', [office.id], { hrAll: true })
  const scoped = await admin.colleague('scoped', '제품인사', [product.id], some(['attendance']))
  const records = await admin.colleague('records', '기록인사', [product.id], some(['records', 'leave']))
  const foreign = await outsider.colleague('hr', '인사', [], { hrAll: true })
  await longAgo(origin, admin.tenantId)
  const [mon, tue, wed, thu, fri, , sun] = lastWeek()
  const range = `from=${mon}&to=${after(sun, 1)}`
  const log = (user, more = '', expected = 200) => user.get(`/hr/attendance?${range}${more}`, expected)
  const days = (user, more = '', expected = 200) => user.get(`/hr/attendance/days?${range}${more}`, expected)

  await shift(origin, admin, member, mon, '09:20', '18:00')
  await shift(origin, admin, member, tue, '09:00', '17:00')
  const long = await shift(origin, admin, member, wed, '09:00', '20:00')
  await leave(origin, admin, member, {
    unit: 'day',
    from: seoul(thu, '00:00'),
    to: seoul(fri, '00:00'),
    days: [{ date: thu, minutes: 480 }],
  })
  await shift(origin, admin, member, fri, '09:00', '14:00')
  const half = { unit: 'halfDay', from: seoul(fri, '14:00'), to: seoul(fri, '18:00') }
  await leave(origin, admin, member, { ...half, days: [{ date: fri, minutes: 240 }] })
  // Neither a request nobody has answered nor a clock-out nobody made counts for anything.
  await leave(origin, admin, namesake, { ...half, days: [{ date: fri, minutes: 240 }], state: 'pending' })
  await shift(origin, admin, namesake, tue, '09:00', null)
  await shift(origin, admin, other, mon, '09:00', '18:00')
  await shift(origin, admin, other, mon, '19:00', '20:00')
  // The day before and the day after belong to other periods.
  await shift(origin, admin, other, after(mon, -1), '09:00', '18:00')

  // Overtime counts once it is approved, and goes on counting while more of it waits for an answer.
  const asked = async (from, to) =>
    member.post(
      `/me/shifts/${long}/overtime-requests`,
      { startsAt: seoul(wed, from), endsAt: seoul(wed, to), reason: '정산 마감' },
      201,
      match(await member.get('/me/shifts/' + long)),
    )
  const first = await asked('18:00', '19:30')
  assert.equal(row(await log(hr), member).overtimeMinutes, 0)
  await lead.post(`/me/shift-reviews/${first.id}/decisions`, { decision: 'approve' }, 200, match(first))

  // An absence is what HR settled as one. A day nobody has looked at yet is not.
  await settleFrom(origin, admin, mon)
  const gaps = (await hr.get('/me/shift-gaps')).items.filter((gap) => gap.memberId === namesake.id)
  const gap = gaps.find(({ date }) => date === mon)
  assert.ok(gaps.length > 1)
  await hr.post(
    `/me/shift-gaps/${gap.id}/resolution`,
    { result: 'absent', reason: '연락 없이 결근' },
    204,
    match(gap),
  )

  const all = await log(hr)
  assert.deepEqual(sums(row(all, member)), [460 + 420 + 600 + 240, 90, 1, 1, 0, 720])
  assert.equal(row(all, member).dailyMinutes, 480)
  assert.deepEqual(sums(row(all, namesake)), [0, 0, 0, 0, 1, 0])
  assert.deepEqual(sums(row(all, other)), [540, 0, 0, 0, 0, 0])
  // Everybody in charge of is there, also without a record.
  assert.equal(all.people.length, 8)
  assert.deepEqual(sums(row(all, lead)), [0, 0, 0, 0, 0, 0])
  assert.equal(row(all, member).teamName, '제품팀')
  const added = all.people.map(sums).reduce((a, b) => a.map((value, i) => value + b[i]))
  assert.deepEqual(sums(all.total), added)

  // The same marks as on the member's own screen, and totals that are the sum of the days.
  const own = (await member.get(`/me/shifts?${range}&limit=100`)).items
  const listed = (await days(hr, `&memberId=${member.id}&limit=100`)).items
  assert.deepEqual(
    listed
      .filter((day) => day.startedAt)
      .map((day) => [day.startedAt, day.endedAt, day.late, day.leftEarly, day.overtimeMinutes]),
    own.map((mine) => [
      mine.startedAt,
      mine.endedAt,
      !!mine.late,
      !!mine.leftEarly,
      mine.overtime?.minutes ?? 0,
    ]),
  )
  assert.deepEqual(
    listed.map(({ date, leave }) => [date, leave]),
    [
      [fri, true],
      [thu, true],
      [wed, false],
      [tue, false],
      [mon, false],
    ],
  )
  assert.doesNotMatch(JSON.stringify(await days(hr, '&limit=100')), /병원|결근|연차/)
  const everyone = await days(hr, '&limit=100')
  assert.deepEqual(everyone.total, all.total)
  assert.equal(
    everyone.items.reduce((total, day) => total + (day.workedMinutes ?? 0), 0),
    all.total.workedMinutes,
  )
  // Two records of one day stay two rows, in the order they were worked.
  assert.deepEqual(
    everyone.items.filter((day) => day.memberId === other.id).map((day) => day.workedMinutes),
    [480, 60],
  )
  const open = everyone.items.find((day) => day.memberId === namesake.id && day.startedAt)
  assert.deepEqual([open.endedAt, open.workedMinutes], [undefined, undefined])

  // Pages follow one another and keep the total of the whole.
  const paged = []
  for (let cursor = ''; cursor !== null; ) {
    const page = await days(hr, '&limit=2' + (cursor && '&cursor=' + encodeURIComponent(cursor)))
    assert.deepEqual(page.total, all.total)
    paged.push(...page.items)
    cursor = page.nextCursor
  }
  assert.deepEqual(paged, everyone.items)

  // Conditions narrow the days, the people and the totals alike.
  const late = await log(hr, '&state=late')
  assert.deepEqual(
    late.people.map(({ memberId }) => memberId),
    [member.id],
  )
  assert.deepEqual(sums(late.total), [460, 0, 1, 0, 0, 0])
  for (const [state, dates] of [
    ['leftEarly', [tue]],
    ['overtime', [wed]],
    ['leave', [fri, thu]],
    ['absent', [mon]],
  ])
    assert.deepEqual(
      (await days(hr, '&state=' + state)).items.map(({ date }) => date),
      dates,
    )
  const name = await log(hr, '&q=' + encodeURIComponent('이윤'))
  assert.equal(name.people.length, 2)
  assert.deepEqual((await log(hr, `&memberId=${namesake.id}`)).people.length, 1)
  assert.deepEqual(
    (await log(hr, '&teamId=' + office.id)).people.map(({ memberId }) => memberId).sort(),
    [other.id, hr.id].sort(),
  )

  // A settled absence goes on counting while the member's request to correct it waits for an answer.
  const absence = (await namesake.get(`/me/shift-days?${range}`)).items.find(({ id }) => id === gap.id)
  assert.equal(absence.state, 'absent')
  await namesake.post(
    `/me/shift-days/${gap.id}/correction-requests`,
    {
      requestedStart: seoul(mon, '09:00'),
      requestedEnd: seoul(mon, '18:00'),
      reason: '출근 기록을 남기지 못함',
    },
    201,
    match(absence),
  )
  assert.deepEqual(sums(row(await log(hr), namesake)), [0, 0, 0, 0, 1, 0])

  // At most 92 days at once, and never backwards.
  const span = (from, to, expected) => hr.get(`/hr/attendance?from=${from}&to=${to}`, expected)
  await span('2026-01-01', '2026-04-03', 200)
  for (const [from, to] of [
    ['2026-01-01', '2026-04-04'],
    ['2026-01-02', '2026-01-02'],
    ['2026-01-03', '2026-01-02'],
  ])
    for (const path of ['/hr/attendance', '/hr/attendance/days'])
      assert.equal(await hr.get(`${path}?from=${from}&to=${to}`, 422), 'INVALID_INPUT')

  // HR of one team sees that team and nothing of the others, not even in a total.
  const part = await log(scoped)
  assert.deepEqual(
    part.people.map(({ memberId }) => memberId).sort(),
    [member, namesake, lead, scoped, records].map(({ id }) => id).sort(),
  )
  assert.equal(part.total.workedMinutes, all.total.workedMinutes - 540)
  assert.ok((await days(scoped, '&limit=100')).items.every((day) => day.memberId !== other.id))
  for (const beyond of [
    '&teamId=' + office.id,
    '&memberId=' + other.id,
    '&q=' + encodeURIComponent('한가람'),
  ]) {
    const nobody = await log(scoped, beyond)
    assert.deepEqual([nobody.people, sums(nobody.total)], [[], [0, 0, 0, 0, 0, 0]])
    const none = await days(scoped, beyond)
    assert.deepEqual([none.items, sums(none.total)], [[], [0, 0, 0, 0, 0, 0]])
  }
  // Without HR, without attendance, or in another company.
  // The owner too: people's records need the HR right.
  for (const user of [admin, member, lead, records])
    for (const look of [log, days]) assert.equal(await look(user, '', 403), 'FORBIDDEN')
  for (const beyond of ['', '&memberId=' + member.id, '&teamId=' + product.id]) {
    const theirs = (await log(foreign, beyond)).people.map(({ memberId }) => memberId)
    assert.ok(theirs.every((id) => [outsider.id, foreign.id].includes(id)))
    assert.equal(theirs.length, beyond ? 0 : 2)
    assert.deepEqual((await days(foreign, beyond)).items, [])
  }
  // Every look is on record, with the person it was about.
  const seen = await audits(origin, admin.tenantId, scoped.id)
  assert.deepEqual(seen[0], { action: 'getWorkLog', target: 'attendance', id: null, result: 'allowed' })
  assert.ok(seen.some(({ action, id }) => action === 'listWorkLogDays' && id === other.id))

  // Someone who left stays on the list of the time they worked, and only there.
  const gone = (await admin.get('/admin/members')).items.find(({ id }) => id === other.id)
  await admin.request('PATCH', '/admin/members/' + other.id, { status: 'suspended' }, 200, match(gone))
  assert.ok(row(await log(hr), other))
  assert.equal(row(await span('2026-01-01', '2026-01-08', 200), other), undefined)

  await screens({ origin, browser, hr, scoped, week: { mon, sun } })
}

async function screens({ origin, browser, hr, scoped, week: { mon, sun } }) {
  const open = async (user, width) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, { [user.email]: user.password }, user.email)
    await page.goto(origin + '/admin')
    await page.getByRole('button', { name: '근무 조회', exact: true }).click()
    return page
  }
  const page = await open(hr, 1440)
  const phone = await open(scoped, 390)
  try {
    const table = (name) => page.getByRole('row').filter({ hasText: name })
    await page.getByLabel('기간').selectOption('지난주')
    await expect(table('합계')).toContainText('1일 4시간')
    const mine = page.getByRole('row').filter({ hasText: '28시간 40분' }).filter({ hasText: '이윤서' })
    await expect(mine).toContainText('1시간 30분')
    await pickFilter(page, '상태', '지각')
    await expect(page.getByRole('row')).toHaveCount(3)
    await expect(table('합계')).toContainText('1명')
    await pickFilter(page, '상태', '모든 상태')
    // A column's name sorts by it, from the largest, and turns around when pressed again. The total stays on top.
    const over = page.getByRole('columnheader', { name: '연장근무' })
    const minutes = async () => {
      const texts = await page.locator('.worklog tbody tr td[data-label="연장근무"]').allInnerTexts()
      return texts
        .slice(1)
        .map((text) => 60 * (text.match(/(\d+)시간/)?.[1] ?? 0) + Number(text.match(/(\d+)분/)?.[1] ?? 0))
    }
    await expect(table('서지안')).toBeVisible()
    const before = await minutes()
    assert.ok(new Set(before).size > 1)
    await over.getByRole('button').click()
    await expect(over).toHaveAttribute('aria-sort', 'descending')
    // Each name ends where its numbers end.
    const ends = await page.locator('.worklog table').evaluate((table) => {
      const right = (node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return Math.round(range.getBoundingClientRect().right)
      }
      const [head, total] = table.rows
      return [...head.cells].slice(1).map((cell, index) => right(cell) - right(total.cells[index + 1]))
    })
    assert.ok(
      ends.every((gap) => Math.abs(gap) <= 1),
      'column names apart from their numbers: ' + ends,
    )
    assert.deepEqual(
      await minutes(),
      before.toSorted((a, b) => b - a),
    )
    await over.getByRole('button').click()
    await expect(over).toHaveAttribute('aria-sort', 'ascending')
    assert.deepEqual(
      await minutes(),
      before.toSorted((a, b) => a - b),
    )
    await expect(page.getByRole('row').nth(1)).toContainText('합계')
    await page.getByRole('columnheader', { name: '이름' }).getByRole('button').click()
    assert.deepEqual(await minutes(), before)
    // A name opens that person's days. Their namesake stays out until the search is typed again.
    await mine.getByRole('button').click()
    await expect(page.getByRole('searchbox', { name: '구성원 검색' })).toHaveValue('이윤서')
    await expect(page.getByRole('row')).toHaveCount(2 + 5)
    await expect(page.getByRole('row').filter({ hasText: '조퇴' })).toContainText('17:00')
    await page.getByRole('searchbox', { name: '구성원 검색' }).fill('이윤')
    await expect(page.getByRole('row').filter({ hasText: '결근' })).toHaveCount(1)
    await page.getByRole('searchbox', { name: '구성원 검색' }).fill('없는 이름')
    await expect(page.getByText('검색 결과가 없어요')).toBeVisible()
    await page.getByRole('searchbox', { name: '구성원 검색' }).fill('')
    // Dates of one's own start from the period on view.
    await page.getByLabel('기간').selectOption('직접 선택')
    await expect(page.getByLabel('시작일')).toHaveValue(mon)
    await expect(page.getByLabel('종료일')).toHaveValue(sun)
    await page.getByLabel('종료일').fill(mon)
    await expect(page.getByRole('row').filter({ hasText: '결근' })).toHaveCount(1)
    await expect(page.getByRole('row').filter({ hasText: '조퇴' })).toHaveCount(0)
    await page.getByLabel('종료일').fill(after(mon, -1))
    await expect(page.getByText('종료일은 시작일과 같거나 이후로 선택해 주세요.')).toBeVisible()
    await page.getByLabel('종료일').fill(after(mon, 92))
    await expect(page.getByText('기간을 3개월 이내로 선택해 주세요.')).toBeVisible()

    // HR for attendance alone has the list too, of its own team only, and nothing runs off a phone.
    await phone.getByLabel('기간').selectOption('지난주')
    await expect(phone.getByRole('button', { name: /이윤서/ })).toHaveCount(2)
    await expect(phone.getByRole('button', { name: /한가람/ })).toHaveCount(0)
    await expect(phone.getByRole('button', { name: '구성원', exact: true })).toHaveCount(0)
    await phone.getByRole('button', { name: '필터', exact: true }).click()
    const dialog = phone.getByRole('dialog', { name: '필터', exact: true })
    await dialog.getByRole('button', { name: '조직, 모든 조직' }).click()
    await expect(phone.getByRole('menuitemradio')).toHaveText(['모든 조직', '제품팀'])
    await phone.keyboard.press('Escape')
    await dialog.getByRole('button', { name: '지각', exact: true }).click()
    await phone.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(phone.getByRole('button', { name: /이윤서/ })).toHaveCount(1)
    await phone.getByRole('button', { name: '지각 필터 해제' }).click()
    await expect(phone.getByRole('button', { name: /이윤서/ })).toHaveCount(2)
    assert.equal(
      await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      0,
    )

    // A person whose details cannot be read leaves the tabs above as they were.
    const tabs = page.getByRole('group', { name: '인사 관리 메뉴' })
    const whole = await tabs.boundingBox()
    const record = {
      id: 'r',
      version: 1,
      etag: '"v1"',
      memberId: hr.id,
      displayName: '담당',
      employeeNumber: 'S-1',
    }
    const items = [
      { ...record, position: '매니저', joinedOn: '2026-01-02', endedOn: null, department: '제품팀' },
    ]
    await page.route(
      (url) => url.pathname === '/v1/hr/records',
      (route) => route.fulfill({ json: { items, nextCursor: null } }),
    )
    await page.route(/\/v1\/hr\/records\/[^/?]+/, (route) => route.abort())
    // The names are read again on coming to the screen.
    await page.reload()
    await page.getByRole('searchbox', { name: '담당 구성원 찾기' }).fill('S-1')
    await expect(page.getByText('불러오지 못했어요')).toBeVisible()
    const failed = await tabs.boundingBox()
    assert.deepEqual([failed.width, failed.height], [whole.width, whole.height])
  } finally {
    await page.close()
    await phone.close()
  }
}

/** A month of 500 people. Somebody saves while it is being put together. */
export async function worklogPerformance(origin, keys) {
  const viewer = api(origin)
  await viewer.login('min', keys.min, 'sand')
  await fixture(origin, async (db) => {
    await db.query('BEGIN')
    await db.query(
      `INSERT INTO accounts(id,email,display_name,password_hash,surface,company_id,signed_in)
        SELECT 'log-'||n,'log-'||n||'@sand.mingle.test','근무'||n,'!','app','sand',true FROM generate_series(1,500) n`,
    )
    await db.query(
      `INSERT INTO members(tenant_id,id,account_id,display_name,status,roles)
        SELECT 'sand','log-'||n,'log-'||n,'근무'||n,'active',
          '{"admin":false,"hrAll":false,"hrTeamIds":[],"leadTeamIds":[]}'::jsonb FROM generate_series(1,500) n`,
    )
    await db.query(
      `INSERT INTO staff_shifts(tenant_id,member_id,mode,location,work_policy_version,policy,time_zone,work_date,
        started_at,ended_at,effective_start,effective_end)
      SELECT 'sand','log-'||n,'fixed','office',1,$1,'Asia/Seoul',d::date,d+interval '9 hours',d+interval '18 hours',
        d+interval '9 hours',d+interval '18 hours'
      FROM generate_series(1,500) n,generate_series('2026-08-01 00:00+09'::timestamptz,'2026-11-30 00:00+09','1 day') d`,
      [{ version: 1, rules }],
    )
    await db.query('COMMIT; ANALYZE staff_shifts')
  })
  const timed = async (job) => {
    const from = performance.now()
    await job()
    return performance.now() - from
  }
  const month = 'from=2026-10-01&to=2026-11-01'
  // The records are read in parts. Nobody's may be left out or counted twice where two parts meet.
  const look = async (period = month, length = 31) => {
    const { total, people } = await viewer.get('/hr/attendance?' + period)
    const added = people.filter((one) => one.memberId.startsWith('log-'))
    assert.equal(added.length, 500)
    assert.ok(added.every((one) => one.workedMinutes === length * 480))
    return total
  }
  const looks = []
  for (let i = 0; i < 5; i++) looks.push(await timed(() => look()))
  const total = await look()
  const days = await timed(async () => {
    const list = await viewer.get(`/hr/attendance/days?${month}&limit=100`)
    assert.deepEqual(list.total, total)
    // The latest day first, whichever part it came in.
    assert.equal(new Set(list.items.map((day) => day.memberId)).size, 100)
    assert.ok(list.items.every((day) => day.date === '2026-10-31' && day.workedMinutes === 480))
  })
  const quarter = await timed(() => look('from=2026-08-01&to=2026-11-01', 92))
  const saver = api(origin)
  await saver.login('yun', keys.yun, 'sand')
  const busy = Promise.all([look(), look(), look()])
  const saves = []
  for (let i = 0; i < 5; i++)
    saves.push(await timed(() => saver.request('PUT', '/me/presence', { choice: 'busy', keep: 'manual' })))
  await busy
  looks.sort((a, b) => a - b)
  console.log(
    `500 people · 15,500 records in the month · API p75=${Math.ceil(looks[3])}ms · by day ${Math.ceil(days)}ms · ` +
      `three months ${Math.ceil(quarter)}ms · a save meanwhile max=${Math.ceil(Math.max(...saves))}ms`,
  )
  assert.ok(Math.max(...saves) < 1000, 'a save waited for the list')
  await viewer.request('DELETE', '/auth/sessions/current', undefined, 204)
}
