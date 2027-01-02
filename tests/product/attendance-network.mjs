import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { age, publish, workRules } from './home.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const path = '/admin/attendance-network'
const match = (item) => ({ 'If-Match': item.etag })
const main = { name: '본사', address: '203.0.113.10' }
const branch = { name: '부산 지점', address: '198.51.100.0/28' }

// Neither a forged header nor the body can name another address.
const forged = [
  {},
  { 'X-Forwarded-For': main.address },
  { 'X-Real-IP': main.address, Forwarded: 'for=' + main.address, 'CF-Connecting-IP': main.address },
]
// The tests always connect from the same address, so moving in or out means registering it or not.
const register = (origin, tenantId, address, others = []) =>
  fixture(origin, (db) =>
    db.query('UPDATE attendance_networks SET networks=$1,version=version+1 WHERE tenant_id=$2', [
      JSON.stringify([{ name: '본사', address }, ...others]),
      tenantId,
    ]),
  )
const inside = '127.0.0.0/28'

async function closeShift(user) {
  const { active } = await user.get('/me/shifts/current')
  if (active) await user.post('/me/shifts/' + active.id + '/end', undefined, 200, match(active))
}

async function registration(admin) {
  const put = (state, body, status = 200) => admin.request('PUT', path, body, status, match(state))
  const start = await admin.get(path)
  assert.equal(start.enabled, false)
  assert.deepEqual(start.networks, [])
  assert.equal(start.currentAddress, '127.0.0.1')
  await put(start, { enabled: true, networks: [] }, 422)
  for (const [address, code] of [
    ['203.0.113', 'INVALID_NETWORK'],
    ['203.0.113.10/33', 'INVALID_NETWORK'],
    ['0.0.0.0/24', 'INVALID_NETWORK'],
    ['::/48', 'INVALID_NETWORK'],
    ['::ffff:0:0/96', 'INVALID_NETWORK'],
    ['2001:db8::/32', 'INVALID_NETWORK'],
    ['192.168.0.10', 'INTERNAL_NETWORK'],
    ['::ffff:10.0.0.1', 'INTERNAL_NETWORK'],
    ['fd00::1', 'INTERNAL_NETWORK'],
    ['203.0.113.0/23', 'WIDE_NETWORK'],
  ])
    assert.equal(await put(start, { enabled: false, networks: [{ name: '본사', address }] }, 422), code)
  assert.equal(
    await put(
      start,
      {
        enabled: false,
        networks: [
          { name: '1층', address: '203.0.113.1/28' },
          { name: '2층', address: '203.0.113.9/28' },
        ],
      },
      422,
    ),
    'DUPLICATE_NETWORK',
  )
  const added = await put(start, { enabled: false, networks: [main] })
  assert.deepEqual(added.networks, [{ ...main, current: false }])
  await put(start, { enabled: false, networks: [] }, 412)
  const two = await put(added, {
    enabled: false,
    networks: [main, { ...branch, address: '198.51.100.9/28' }],
  })
  assert.equal(two.networks[1].address, branch.address)
  const six = await put(two, {
    enabled: false,
    networks: [main, { ...branch, address: '2001:DB8:0:7:a:b:c:d/64' }],
  })
  assert.equal(six.networks[1].address, '2001:db8:0:7::/64')
  const on = await put(six, { enabled: true, networks: [main] })
  assert.equal(on.enabled, true)
  const undone = await put(on, { enabled: false, networks: [main, branch], undo: true })
  assert.equal(undone.enabled, false)
  // Saving the same state again is not a change.
  assert.equal((await put(undone, { enabled: false, networks: [main, branch] })).version, undone.version)
  const log = (await admin.get('/admin/change-history?category=attendanceNetwork')).items
  assert.equal(log[0].detail.kind, 'undo')
  assert.equal(log[0].detail.after, '끔 · 본사 203.0.113.10 · 부산 지점 198.51.100.0/28')
  const first = log.at(-1)
  assert.equal(first.action, 'created')
  assert.deepEqual(first.detail, { kind: 'network', name: '본사', before: null, after: main.address })
  assert.ok(
    log.some(({ detail }) => detail.kind === 'enabled' && detail.before === '끔' && detail.after === '켬'),
  )
  return put(undone, { enabled: true, networks: [main] })
}

async function clockIns({ origin, admin, employee, hr, outsider, state }) {
  const { work } = await employee.get('/me/policies')
  const clock = (location) => ({ mode: 'fixed', location, workPolicyVersion: work.version })
  await closeShift(employee)
  const shifts = '/me/shifts'
  for (const headers of forged)
    assert.equal(await employee.post(shifts, clock('office'), 422, headers), 'OUTSIDE_OFFICE')
  const blocked = await employee.get('/me/shifts/current')
  assert.equal(blocked.active, null)
  assert.ok(Date.parse(blocked.blockedAt) <= Date.parse(blocked.serverTime))
  assert.ok(!JSON.stringify([blocked, await employee.get('/me/policies')]).includes(main.address))
  await fixture(origin, async (db) => {
    const { rows } = await db.query("SELECT * FROM staff_blocks WHERE tenant_id='sand'")
    assert.equal(rows.length, 1)
    assert.ok(!JSON.stringify(rows).includes('127.0.0.1'))
  })

  // Everyone works at the office for now, so naming another place is no way around the check.
  assert.ok(work.enabledLocations.includes('remote'), 'the sample policy still lists another location')
  for (const location of ['remote', 'field'])
    assert.equal(await employee.post(shifts, clock(location), 422), 'INVALID_SHIFT')

  // The day's first block can be answered with one request, then finished before HR decides.
  const ask = '/me/shift-corrections'
  const body = { requestedStart: blocked.blockedAt, reason: '사무실 와이파이 끊김' }
  const later = new Date(Date.now() + 3_600_000).toISOString()
  assert.equal(await employee.post(ask, { ...body, requestedStart: later }, 422), 'INVALID_SHIFT')
  const old = new Date(Date.parse(blocked.blockedAt) - 172_800_000).toISOString()
  assert.equal(await employee.post(ask, { ...body, requestedStart: old }, 422), 'INVALID_SHIFT')
  assert.equal(await hr.post(ask, body, 409), 'NO_BLOCKED_SHIFT')
  const key = { 'Idempotency-Key': randomUUID() }
  const request = await employee.post(ask, body, 201, key)
  assert.equal((await employee.post(ask, body, 201, key)).id, request.id)
  assert.equal(request.requestedEnd, null)
  assert.equal(request.blockedAt, blocked.blockedAt)
  assert.equal((await employee.get('/me/shifts/current')).blockedAt, undefined)
  assert.equal(await employee.post(ask, body, 409), 'NO_BLOCKED_SHIFT')
  assert.equal(await employee.post(shifts, clock('office'), 409), 'SHIFT_REQUESTED')
  const end = ask + '/' + request.id + '/end'
  await hr.post(end, undefined, 404, match(request))
  // The clock-out of a waiting request is limited like any other, and the request stays as it was.
  for (const headers of forged)
    assert.equal(
      await employee.post(end, undefined, 422, { ...match(request), ...headers }),
      'OUTSIDE_OFFICE',
    )
  const still = (await employee.get(ask)).items.find((item) => item.id === request.id)
  assert.deepEqual([still.etag, still.requestedEnd], [request.etag, null])
  await register(origin, 'sand', inside)
  const left = { ...match(request), 'Idempotency-Key': randomUUID() }
  const ended = await employee.post(end, undefined, 200, left)
  await register(origin, 'sand', main.address)
  assert.equal((await employee.post(end, undefined, 200, left)).requestedEnd, ended.requestedEnd)
  assert.ok(Date.parse(ended.requestedEnd) >= Date.parse(ended.requestedStart))
  await employee.post(end, undefined, 409, match(ended))
  const decide = (id) => '/hr/shift-corrections/' + id + '/decisions'
  await employee.post(decide(request.id), { decision: 'approve' }, 403, match(ended))
  await outsider.post(decide(request.id), { decision: 'approve' }, 403, match(ended))
  await hr.post(decide(request.id), { decision: 'approve' }, 412, match(request))
  const approved = await hr.post(decide(request.id), { decision: 'approve' }, 200, match(ended))
  const shift = await employee.get(shifts + '/' + approved.shiftId)
  assert.equal(shift.startedAt, request.requestedStart)
  assert.equal(shift.endedAt, ended.requestedEnd)
  assert.equal(shift.location, 'office')

  // A rejection creates nothing and the same block can be asked about again.
  await employee.post(shifts, clock('office'), 422)
  const again = await employee.get('/me/shifts/current')
  const second = await employee.post(ask, { requestedStart: again.blockedAt, reason: '다시 막힘' }, 201)
  await hr.post(decide(second.id), { decision: 'reject' }, 422, match(second))
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const count = async () => (await employee.get(`${shifts}?from=${day(-2)}&to=${day(2)}`)).items.length
  const before = await count()
  const rejected = await hr.post(
    decide(second.id),
    { decision: 'reject', reason: '확인 안 됨' },
    200,
    match(second),
  )
  assert.equal(rejected.shiftId, undefined)
  assert.equal(await count(), before)
  assert.equal((await employee.get('/me/shifts/current')).blockedAt, again.blockedAt)

  // The connection the server sees is what counts, so registering it lets the clock-in through.
  await register(origin, 'sand', inside)
  assert.equal((await admin.get(path)).networks[0].current, true)
  const worked = await employee.post(shifts, clock('office'))
  assert.equal((await employee.get('/me/shifts/current')).blockedAt, undefined)
  const finished = await employee.post(shifts + '/' + worked.id + '/end', undefined, 200, match(worked))
  await register(origin, 'sand', main.address)
  // The block is over, so the recorded shift is what gets corrected, back to the blocked time if needed.
  assert.equal(
    await employee.post(ask, { requestedStart: again.blockedAt, reason: '다시 요청' }, 409),
    'NO_BLOCKED_SHIFT',
  )
  const moved = await employee.post(
    `${shifts}/${worked.id}/correction-requests`,
    { requestedStart: again.blockedAt, requestedEnd: finished.endedAt, reason: '사무실에서 막힘' },
    201,
    match(finished),
  )
  await hr.post(decide(moved.id), { decision: 'reject', reason: '검사 종료' }, 200, match(moved))

  // HR cannot decide on their own blocked clock-in.
  await closeShift(hr)
  await hr.post(shifts, clock('office'), 422)
  const own = await hr.post(
    ask,
    { requestedStart: (await hr.get('/me/shifts/current')).blockedAt, reason: '본인 요청' },
    201,
  )
  await hr.post(decide(own.id), { decision: 'approve' }, 403, match(own))
  await outsider.post(decide(own.id), { decision: 'reject', reason: '확인 안 됨' }, [200, 403], match(own))
  return state
}

// Clocking out follows the same rule. Two fresh companies, so each has its own limit and nothing else open.
async function clockOuts(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '퇴근 제한')
  const elsewhere = await freshCompany(origin, operator, keys.owner, '제한 없음')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const otherTeam = await elsewhere.post('/admin/teams', { name: '영업팀' })
  const user = await admin.colleague('ra', '라온', [team.id])
  const lead = await admin.colleague('ma', '마루', [team.id], { leadTeamIds: [team.id] })
  const free = await elsewhere.colleague('ba', '바다', [otherTeam.id])
  for (const company of [admin, elsewhere]) await publish(company, 'work', workRules)
  const limit = async (enabled) =>
    admin.request('PUT', path, { enabled, networks: [main] }, 200, match(await admin.get(path)))
  const start = async (who = user, status = 201) =>
    who.post(
      '/me/shifts',
      {
        mode: 'fixed',
        location: 'office',
        workPolicyVersion: (await who.get('/me/policies')).work.version,
      },
      status,
    )
  const end = (shift, status = 200, headers = {}, who = user) =>
    who.post(`/me/shifts/${shift.id}/end`, undefined, status, { ...match(shift), ...headers })
  const current = () => user.get('/me/shifts/current')

  // Turned on in the middle of a shift, it holds for that shift from then on.
  const first = await start()
  const other = await start(free)
  await limit(true)
  for (const headers of forged) assert.equal(await end(first, 422, headers), 'OUTSIDE_OFFICE')
  let now = await current()
  assert.deepEqual([now.active.id, now.active.etag, now.active.endedAt], [first.id, first.etag, null])
  // Only a clock-in leaves a time behind to ask about.
  assert.equal(now.blockedAt, undefined)

  // The other company has no limit. Once it has one, its own list decides, not this company's.
  await end(other, 200, {}, free)
  const next = await start(free)
  await elsewhere.request(
    'PUT',
    path,
    { enabled: true, networks: [main] },
    200,
    match(await elsewhere.get(path)),
  )
  await register(origin, admin.tenantId, inside)
  assert.equal(await end(next, 422, {}, free), 'OUTSIDE_OFFICE')

  // A refusal is not remembered: the same command goes through at the office. Once it has, a repeat
  // after a lost answer returns the record from anywhere.
  await register(origin, admin.tenantId, main.address)
  const key = { 'Idempotency-Key': randomUUID() }
  assert.equal(await end(first, 422, key), 'OUTSIDE_OFFICE')
  await register(origin, admin.tenantId, inside)
  const ended = await end(first, 200, key)
  await register(origin, admin.tenantId, main.address)
  assert.equal((await end(first, 200, key)).endedAt, ended.endedAt)

  // Turned off, everything works from anywhere again.
  await limit(false)
  await end(await start())

  // Work that ended elsewhere stays open and becomes a missed clock-out. The next day starts as usual,
  // and neither asking for the correction nor approving it needs the office.
  await register(origin, admin.tenantId, inside)
  await limitOn(origin, admin.tenantId)
  const day = await start()
  await register(origin, admin.tenantId, main.address)
  assert.equal(await end(day, 422), 'OUTSIDE_OFFICE')
  await age(origin, day.id, 48)
  await register(origin, admin.tenantId, inside)
  const today = await start()
  await register(origin, admin.tenantId, main.address)
  now = await current()
  assert.equal(now.active.id, today.id)
  assert.deepEqual(
    now.missed.map(({ id }) => id),
    [day.id],
  )
  const [missed] = now.missed
  const left = new Date(Date.parse(missed.startedAt) + 9 * 3_600_000).toISOString()
  const asked = await user.post(
    `/me/shifts/${missed.id}/correction-requests`,
    { requestedStart: missed.startedAt, requestedEnd: left, reason: '외근지에서 퇴근' },
    201,
    match(missed),
  )
  await lead.post(`/me/shift-reviews/${asked.id}/decisions`, { decision: 'approve' }, 200, match(asked))
  assert.equal((await user.get('/me/shifts/' + missed.id)).effectiveEndedAt, left)

  // Both screens say why under the button and keep the shift running.
  const page = await browser.newPage({ viewport: { width: 390, height: 680 } })
  try {
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, { [user.email]: user.password }, user.email)
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const note = page.getByRole('alert').filter({ hasText: '허용 IP에서만 퇴근할 수 있어요.' })
    await expect(btn('퇴근하기')).toBeVisible()
    await expect(note).toHaveCount(0)
    await btn('퇴근하기').click()
    await expect(note).toBeInViewport({ ratio: 1 })
    await expect(btn('퇴근하기')).toBeEnabled()
    await btn('더보기').click()
    await btn('근태').click()
    await expect(note).toHaveCount(0)
    await btn('퇴근하기').click()
    await expect(note).toBeInViewport({ ratio: 1 })
    await expect(page.getByText('근무 중', { exact: true })).toBeVisible()
    await register(origin, admin.tenantId, inside)
    await btn('퇴근하기').click()
    await expect(page.getByText('퇴근 완료', { exact: true })).toBeVisible()
    await expect(note).toHaveCount(0)
    await expect(btn('추가 근무 기록')).toBeVisible()
  } finally {
    await page.close()
  }
}
const limitOn = (origin, tenantId) =>
  fixture(origin, (db) =>
    db.query('UPDATE attendance_networks SET enabled=true,version=version+1 WHERE tenant_id=$1', [tenantId]),
  )

async function isolation(origin, keys, employee) {
  await employee.get(path, 403)
  const other = api(origin)
  await other.login('jin', keys.jin, 'moon')
  const theirs = await other.get(path)
  assert.equal(theirs.enabled, false)
  assert.deepEqual(theirs.networks, [])
  assert.ok(!(await other.get('/admin/change-history')).items.some((c) => c.category === 'attendanceNetwork'))
}

async function adminScreen(browser, origin, keys, admin) {
  const page = await browser.newPage()
  try {
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, keys, 'min')
    await page.goto(origin + '/admin')
    const btn = (name, root = page) => root.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const limit = page.getByRole('switch', { name: 'IP 출퇴근 제한' })
    await btn('근태 설정').first().click()
    await btn('출퇴근 제한').click()
    await expect(page.getByRole('switch', { name: 'GPS 출퇴근 제한' })).toBeDisabled()
    await expect(page.getByRole('button').filter({ hasText: main.address })).toBeVisible()
    await limit.click()
    await expect(page.getByText('출퇴근 제한을 껐어요.')).toBeVisible()
    // Off, the list folds away. Nothing registered is lost.
    await expect(btn('IP 추가')).toHaveCount(0)
    await btn('되돌리기').click()
    await expect(page.getByText('되돌렸어요.')).toBeVisible()
    await expect(limit).toBeChecked()
    await btn('IP 추가').click()
    await expect(dialog.getByLabel('IP 주소')).toHaveValue('')
    await btn('현재 IP 설정', dialog).click()
    await expect(dialog.getByLabel('IP 주소')).toHaveValue('127.0.0.1')
    await dialog.getByLabel('이름').fill('부산 지점')
    await btn('추가', dialog).click()
    await expect(dialog.getByText(/사내망에서만 쓰는 IP예요/)).toBeVisible()
    await dialog.getByLabel('IP 주소').fill(main.address)
    await btn('추가', dialog).click()
    await expect(dialog.getByText('이미 등록한 IP예요.')).toBeVisible()
    await dialog.getByLabel('IP 주소').fill(branch.address)
    await btn('추가', dialog).click()
    await expect(page.getByText('부산 지점 IP를 추가했어요.')).toBeVisible()
    // Another administrator removes the entry being edited. Trying again must not touch the next one.
    await page.getByRole('button').filter({ hasText: main.address }).click()
    const latest = await admin.get(path)
    const replaced = { name: '대구 지점', address: '192.0.2.10' }
    const kept = [replaced, branch]
    await admin.request('PUT', path, { enabled: true, networks: kept }, 200, match(latest))
    await dialog.getByLabel('이름').fill('본사 2층')
    for (const name of ['저장', '저장', '삭제']) {
      const refused = page.waitForResponse((r) => r.url().endsWith(path) && r.status() === 412)
      await btn(name, dialog).click()
      await refused
      await expect(dialog.getByText(/다른 사람이 먼저 수정했어요/)).toBeVisible()
    }
    const after = await admin.get(path)
    assert.deepEqual(
      after.networks.map(({ name, address }) => ({ name, address })),
      kept,
    )
    await page.keyboard.press('Escape')
    await btn('나가기').click()
    await expect(page.getByRole('button').filter({ hasText: replaced.address })).toBeVisible()
    await admin.request('PUT', path, { enabled: true, networks: [main, branch] }, 200, match(after))
    await page.reload()
    await btn('근태 설정').first().click()
    await btn('출퇴근 제한').click()
    for (const name of ['부산 지점', '본사']) {
      await page.getByRole('button').filter({ hasText: name }).click()
      await btn(name === '본사' ? '삭제하고 출퇴근 제한 끄기' : '삭제', dialog).click()
      await expect(dialog).toHaveCount(0)
      // The next one is the last only once this one has left the list.
      await expect(page.getByRole('button').filter({ hasText: name })).toHaveCount(0)
    }
    await expect(limit).not.toBeChecked()
    // Turning it on with nothing registered starts with the first address.
    await limit.click()
    await dialog.getByLabel('이름').fill('본사')
    await dialog.getByLabel('IP 주소').fill(main.address)
    // From outside that address it asks first. Going back keeps what was typed, and nothing is saved.
    const confirm = page.getByRole('dialog', { name: '허용 IP를 확인해 주세요' })
    await btn('추가하고 켜기', dialog).click()
    await expect(confirm).toContainText('켜면 여기서는 출퇴근할 수 없어요.')
    await btn('취소', confirm).click()
    await expect(confirm).toHaveCount(0)
    await expect(dialog.getByLabel('IP 주소')).toHaveValue(main.address)
    assert.equal((await admin.get(path)).enabled, false)
    await btn('추가하고 켜기', dialog).click()
    await btn('켜기', confirm).click()
    await expect(limit).toBeChecked()
    await limit.click()
    await expect(limit).not.toBeChecked()
    await limit.click()
    await expect(dialog).toHaveAccessibleName('허용 IP를 확인해 주세요')
    await btn('켜기', dialog).click()
    await expect(limit).toBeChecked()
    // An edit or a removal that leaves this connection outside asks too.
    const reopen = async () => {
      await page.reload()
      await btn('근태 설정').first().click()
      await btn('출퇴근 제한').click()
      await page.getByRole('button').filter({ hasText: inside }).click()
    }
    const saved = async () => (await admin.get(path)).networks.map(({ address }) => address)
    await register(origin, 'sand', inside)
    await reopen()
    await dialog.getByLabel('IP 주소').fill(main.address)
    await btn('저장', dialog).click()
    await expect(confirm).toContainText('현재 IP(127.0.0.1)는 허용 IP가 아니에요.')
    assert.deepEqual(await saved(), [inside])
    await btn('저장', confirm).click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(await saved(), [main.address])
    await register(origin, 'sand', inside, [branch])
    await reopen()
    await btn('삭제', dialog).click()
    await expect(confirm).toBeVisible()
    assert.deepEqual(await saved(), [inside, branch.address])
    await btn('삭제', confirm).click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(await saved(), [branch.address])
    await admin.request('PUT', path, { enabled: true, networks: [main] }, 200, match(await admin.get(path)))
    await page.reload()
    await btn('보안').first().click()
    await expect(page.getByText('본사 IP 추가').first()).toBeVisible()
  } finally {
    await page.close()
  }
}

async function employeeScreen({ browser, origin, keys, employee, hr }) {
  const phone = await browser.newPage({ viewport: { width: 390, height: 680 } })
  try {
    phone.setDefaultTimeout(8000)
    await loginPage(phone, origin, keys, 'yun')
    const btn = (name, root = phone) => root.getByRole('button', { name, exact: true })
    await btn('더보기').click()
    await btn('근태').click()
    await btn('추가 근무 기록').click()
    const note = phone.getByRole('alert')
    for (let press = 0; press < 2; press++) {
      await btn('출근하기').click()
      await expect(note).toHaveText('허용 IP에서만 출근할 수 있어요.')
      await expect(note).toBeInViewport({ ratio: 1 })
    }
    // Leaving that step drops the reason. It returns only with another press.
    await btn('취소').click()
    await btn('추가 근무 기록').click()
    await expect(btn('출근하기')).toBeVisible()
    await expect(note).toHaveCount(0)
    // Only the reason is shown there. A request sent before still waits, and its clock-out is limited too.
    await expect(btn('정정 요청')).toHaveCount(0)
    const { blockedAt } = await employee.get('/me/shifts/current')
    const request = await employee.post(
      '/me/shift-corrections',
      { requestedStart: blockedAt, reason: '휴대폰으로 접속' },
      201,
    )
    await phone.reload()
    await expect(phone.getByText('승인 대기', { exact: true })).toBeVisible()
    await btn('퇴근하기').click()
    await expect(note).toHaveText('허용 IP에서만 퇴근할 수 있어요.')
    await register(origin, 'sand', inside)
    await btn('퇴근하기').click()
    await expect(phone.getByText(/퇴근 시각도 요청에 담았어요/)).toBeVisible()
    await expect(note).toHaveCount(0)
    const waiting = (await hr.get('/hr/shift-corrections')).items.find((r) => r.id === request.id)
    assert.ok(waiting.requestedEnd)
    await hr.post(
      '/hr/shift-corrections/' + request.id + '/decisions',
      { decision: 'approve' },
      200,
      match(waiting),
    )
  } finally {
    await phone.close()
  }
}

export async function attendanceNetworkTest(origin, keys, browser) {
  const [admin, employee, outsider] = [api(origin), api(origin), api(origin)]
  await admin.login('min', keys.min, 'sand')
  await employee.login('yun', keys.yun, 'sand')
  const people = (await admin.get('/admin/members')).items
  const sol = people.find((m) => m.email === 'sol@sand.mingle.test')
  const scoped = await admin.patch(
    '/admin/members/' + sol.id,
    { roles: { ...sol.roles, hrAll: false, hrTeamIds: ['design'] } },
    sol.etag,
  )
  try {
    await outsider.login('sol', keys.sol, 'sand')
    const state = await registration(admin)
    await clockIns({ origin, admin, employee, hr: admin, outsider, state })
    await isolation(origin, keys, employee)
    await clockOuts(origin, keys, browser)
    await adminScreen(browser, origin, keys, admin)
    await employeeScreen({ browser, origin, keys, employee, hr: admin })
  } finally {
    const last = await admin.get(path)
    await admin.request('PUT', path, { enabled: false, networks: [] }, 200, match(last))
    await admin.patch('/admin/members/' + sol.id, { roles: sol.roles }, scoped.etag)
  }
}
