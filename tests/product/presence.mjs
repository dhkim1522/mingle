import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { driveCompany } from './drive.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { WebSocket } = server('ws')
const { resolvePresence } = server('./dist/presence.js')
const put = (client, body, status = 200, headers) =>
  client.request('PUT', '/me/presence', body, status, headers)
const find = async (client, id) => (await client.get('/members?limit=100')).items.find((m) => m.id === id)

export async function listen(origin, client) {
  const { ticket } = await client.post('/realtime/tickets')
  const frames = []
  const socket = new WebSocket(`${origin.replace(/^http/, 'ws')}/v1/realtime`, {
    headers: { Origin: origin, Cookie: client.sessionCookie() },
  })
  socket.on('message', (data) => frames.push(JSON.parse(String(data))))
  socket.on('open', () => socket.send(JSON.stringify({ type: 'authenticate', ticket })))
  const until = async (predicate, label) => {
    const deadline = Date.now() + 4000
    while (!frames.some(predicate)) {
      if (Date.now() > deadline) throw Error('directory event timeout · ' + label)
      await pause(20)
    }
  }
  await until((f) => f.type === 'ready', 'ready')
  return { frames, until, close: () => socket.close() }
}

function priorities() {
  const base = {
    working: false,
    off: false,
    leave: false,
    meeting: false,
    choice: null,
    message: null,
    until: null,
  }
  assert.deepEqual(resolvePresence(base), {}, 'no clock-in today shows no status')
  assert.deepEqual(resolvePresence({ ...base, off: true }), { state: 'off' })
  assert.deepEqual(resolvePresence({ ...base, working: true }), { state: 'working', onDuty: true })
  // The company calendar's ongoing meetings come before attendance.
  assert.deepEqual(resolvePresence({ ...base, working: true, meeting: true }), {
    state: 'meeting',
    onDuty: true,
  })
  // The green dot follows attendance: busy keeps it, leave and away turn it off,
  // and nothing turns it on without a clock-in.
  const duty = (facts) => resolvePresence({ ...base, ...facts }).onDuty
  assert.equal(duty({ working: true, choice: 'busy' }), true)
  assert.equal(duty({ working: true, choice: 'away' }), undefined)
  assert.equal(duty({ working: true, leave: true }), undefined)
  assert.equal(duty({ working: true, leave: true, choice: 'busy' }), undefined)
  assert.equal(duty({ meeting: true }), undefined)
  assert.equal(duty({ choice: 'busy' }), undefined)
  assert.equal(duty({ off: true, choice: 'busy' }), undefined)
  const until = new Date('2026-12-15T06:00:00Z')
  assert.deepEqual(resolvePresence({ ...base, meeting: true, choice: 'busy', until }), {
    state: 'busy',
    until: until.toISOString(),
  })
  assert.deepEqual(resolvePresence({ ...base, leave: true, choice: 'away', message: '복귀 후 연락' }), {
    state: 'leave',
    message: '복귀 후 연락',
  })
}

// Member status: automatic attendance and leave, own busy/away choice with a
// message, and strict same-company visibility.
export async function presence(origin, keys) {
  priorities()
  const sol = api(origin),
    yun = api(origin),
    moon = api(origin)
  const solId = (await sol.login('sol', keys.sol, 'sand'))[0].membershipId
  const yunId = (await yun.login('yun', keys.yun, 'sand'))[0].membershipId
  await moon.login('jin', keys.jin, 'moon')

  // Start from automatic state only.
  await put(sol, { choice: null, message: null, keep: 'manual' })
  const now = await sol.get('/me/shifts/current')
  if (now.active)
    await sol.post('/me/shifts/' + now.active.id + '/end', undefined, 200, { 'If-Match': now.active.etag })

  // A restricted meeting must not be detectable through profile or directory
  // lookups by someone who could not open it, even a named attendee.
  const live = await yun.post('/company/events', {
    title: '제품팀 진행 회의',
    kind: 'meeting',
    startsAt: new Date(Date.now() - 60_000).toISOString(),
    endsAt: new Date(Date.now() + 60_000).toISOString(),
    timeZone: 'Asia/Seoul',
    attendeeIds: [solId],
    audienceTeamIds: ['product'],
  })
  try {
    assert.equal((await yun.get('/me/presence')).auto, 'meeting')
    assert.notEqual((await sol.get('/me/presence')).auto, 'meeting')
    assert.notEqual((await find(sol, yunId)).presence?.state, 'meeting')
    assert.notEqual((await sol.get('/members/' + yunId)).presence?.state, 'meeting')
    assert.notEqual((await yun.get('/members/' + solId)).presence?.state, 'meeting')
  } finally {
    await yun.post('/company/events/' + live.id + '/cancel', undefined, 200, { 'If-Match': live.etag })
  }

  // Choose busy for 30 minutes with a message.
  const watcher = await listen(origin, yun)
  const outsider = await listen(origin, moon)
  const body = { choice: 'busy', message: '  오후 3시까지 외근  ', keep: '30m' }
  const key = { 'Idempotency-Key': randomUUID() }
  const mine = await put(sol, body, 200, key)
  assert.equal(mine.choice, 'busy')
  assert.equal(mine.message, '오후 3시까지 외근')
  assert.equal(mine.presence.state, 'busy')
  const until = Date.parse(mine.until)
  assert.ok(until > Date.now() + 29 * 60_000 && until <= Date.now() + 30 * 60_000)
  // A retried command returns the stored result instead of changing it again.
  assert.equal((await put(sol, body, 200, key)).until, mine.until)
  await put(sol, { ...body, choice: 'away' }, 409, key)
  await watcher.until((f) => f.type === 'presence.changed' && f.resourceId === solId, 'colleague')
  assert.deepEqual(Object.keys(watcher.frames.find((f) => f.type === 'presence.changed')).sort(), [
    'eventId',
    'resourceId',
    'type',
    'version',
  ])
  await pause(300)
  assert.ok(!outsider.frames.some((f) => f.type === 'presence.changed'), 'other company receives no event')
  watcher.close()
  outsider.close()

  const seen = await find(yun, solId)
  // A colleague sees the status but never when it ends. The member sees both.
  const visible = { state: 'busy', message: '오후 3시까지 외근' }
  assert.deepEqual(seen.presence, visible)
  assert.deepEqual((await yun.get('/members/' + solId)).presence, visible)
  assert.deepEqual((await find(sol, solId)).presence, { ...visible, until: mine.until })

  // Another company cannot list, open or infer the member or the status.
  const outside = await moon.get('/members?limit=100')
  assert.ok(!outside.items.some((m) => m.id === solId || m.id === yunId))
  assert.ok(!JSON.stringify(outside).includes('오후 3시까지 외근'))
  await moon.get('/members/' + solId, 404)
  // Only the member changes their own status. A colleague's PUT changes only themselves.
  await put(yun, { choice: 'away', keep: '1h' })
  assert.equal((await find(sol, solId)).presence.state, 'busy')
  assert.equal((await find(sol, yunId)).presence.state, 'away')
  await put(yun, { choice: null, message: null, keep: 'manual' })
  assert.notEqual((await find(sol, yunId)).presence?.state, 'away')

  // Invalid input is rejected and leaves the current status unchanged.
  await put(sol, { choice: 'working', keep: '1h' }, 422)
  await put(sol, { choice: 'busy', keep: 'forever' }, 422)
  await put(sol, { choice: 'busy', message: '가'.repeat(61), keep: '1h' }, 422)
  await put(sol, { choice: 'busy', keep: '1h', memberId: yunId }, 422)
  assert.equal((await sol.get('/me/presence')).message, '오후 3시까지 외근')

  const messageOnly = await put(sol, { choice: 'busy', message: '복귀 예정', keep: 'unchanged' })
  assert.equal(messageOnly.until, mine.until)
  assert.equal(messageOnly.message, '복귀 예정')
  assert.equal((await find(yun, solId)).presence.message, '복귀 예정')

  // Automatic states: working after clock-in, off after clock-out.
  await put(sol, { choice: null, message: null, keep: 'manual' })
  const { work } = await sol.get('/me/policies')
  const shift = await sol.post('/me/shifts', {
    mode: 'fixed',
    location: 'office',
    workPolicyVersion: work.version,
  })
  assert.deepEqual((await find(yun, solId)).presence, { state: 'working', onDuty: true })
  assert.equal((await sol.get('/me/presence')).auto, 'working')
  // An expired choice falls back to the automatic state.
  await put(sol, { choice: 'away', keep: '30m' })
  assert.deepEqual((await find(yun, solId)).presence, { state: 'away' })
  await fixture(origin, (db) =>
    db.query(
      "UPDATE member_presence SET until=now()-interval '1 second' WHERE tenant_id='sand' AND member_id=$1",
      [solId],
    ),
  )
  assert.equal(
    await put(sol, { choice: 'away', message: '만료 후 편집', keep: 'unchanged' }, 409),
    'PRESENCE_EXPIRED',
  )
  assert.deepEqual((await find(yun, solId)).presence, { state: 'working', onDuty: true })
  await sol.post('/me/shifts/' + shift.id + '/end', undefined, 200, { 'If-Match': shift.etag })
  assert.deepEqual((await find(yun, solId)).presence, { state: 'off' })

  // Approved leave shows only "leave": no type, reason or period. It wins over a choice.
  await put(sol, { choice: 'busy', keep: 'today' })
  const reason = '사유-' + randomUUID()
  const leaveType = '종류-' + randomUUID()
  await fixture(origin, async (db) => {
    const {
      rows: [approval],
    } = await db.query(
      `INSERT INTO approvals(tenant_id,author_id,kind,title,state,policy_version)
       VALUES('sand',$1,'leave','휴가 신청','approved',1) RETURNING id`,
      [solId],
    )
    await db.query(
      `INSERT INTO leave_requests(tenant_id,approval_id,member_id,leave_type,unit,starts_at,ends_at,reason,
         work_version,leave_version,minutes,portions,allow_overlap)
       VALUES('sand',$1,$2,$3,'day',now()-interval '1 hour',now()+interval '1 hour',$4,1,1,0,'[]',true)`,
      [approval.id, solId, leaveType, reason],
    )
  })
  try {
    const away = await find(yun, solId)
    assert.equal(away.presence.state, 'leave')
    const listed = JSON.stringify(await yun.get('/members?limit=100'))
    assert.ok(!listed.includes(reason) && !listed.includes(leaveType))
    assert.equal((await sol.get('/me/presence')).auto, 'leave')
    await fixture(origin, (db) =>
      db.query(
        "UPDATE member_presence SET until=now()-interval '1 second' WHERE tenant_id='sand' AND member_id=$1",
        [solId],
      ),
    )
    const expired = await sol.get('/me/presence')
    assert.equal(expired.presence.state, 'leave')
    assert.equal(expired.choice, null)
    assert.equal(expired.until, null)
  } finally {
    await fixture(origin, async (db) => {
      const { rows } = await db.query(
        "DELETE FROM leave_requests WHERE tenant_id='sand' AND reason=$1 RETURNING approval_id",
        [reason],
      )
      await db.query("DELETE FROM approvals WHERE tenant_id='sand' AND id=$1", [rows[0].approval_id])
    })
  }
  // Row level security: the application role sees no other company's rows.
  const leak = await fixture(origin, async (db) => {
    await db.query('BEGIN')
    try {
      await db.query('SET LOCAL ROLE mingle_runtime')
      const count = async (tenant) => {
        await db.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
        return (await db.query('SELECT count(*)::int AS n FROM member_presence')).rows[0].n
      }
      return { moon: await count('moon'), sand: await count('sand') }
    } finally {
      await db.query('ROLLBACK')
    }
  })
  assert.equal(leak.moon, 0)
  assert.ok(leak.sand >= 1)
  await put(sol, { choice: null, message: null, keep: 'manual' })
}

/** One arrival costs a colleague one name card where status is on screen, and nothing elsewhere. */
export async function statusReads(browser, origin, keys) {
  const { leader, people } = await driveCompany(origin, keys, [
    ['yun', '이윤서', true],
    ['sol', '박솔', true],
  ])
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const reads = []
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (/^\/v1\/members(\/[^/]+)?$/.test(pathname)) reads.push(pathname)
    })
    const quiet = async () => {
      for (let seen = -1; seen !== reads.length; ) {
        seen = reads.length
        await pause(1500)
      }
    }
    await loginPage(page, origin, { [leader.email]: leader.password }, leader.email)
    const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
    await expect(page.locator('.home-punch')).toBeVisible()
    // The live connection reads once more when it opens. Home shows nobody's status after that.
    await quiet()
    reads.length = 0
    await put(people[0], { choice: 'busy', message: '회의 준비', keep: 'manual' })
    await pause(2500)
    assert.deepEqual(reads, [])
    // Opening a screen with statuses reads what was missed.
    await button('주소록').click()
    await page
      .getByRole('button', { name: /이윤서/ })
      .first()
      .click()
    const card = page.getByRole('dialog')
    await expect(card.getByText('회의 준비')).toBeVisible()
    await quiet()
    // The list is read again every minute here, so one of a few tries has to go without.
    const cards = people.map((one) => '/v1/members/' + one.id).sort()
    for (let tries = 0; ; tries++) {
      reads.length = 0
      const message = '바뀐 상태 ' + tries
      await Promise.all(people.map((one) => put(one, { choice: 'busy', message, keep: 'manual' })))
      await expect(card.getByText(message)).toBeVisible()
      await quiet()
      if (!reads.includes('/v1/members')) break
      assert.ok(tries < 3, '상태가 바뀔 때마다 명단을 모두 다시 읽습니다')
    }
    assert.deepEqual([...new Set(reads)].sort(), cards)
  } finally {
    await context.close()
  }
}
