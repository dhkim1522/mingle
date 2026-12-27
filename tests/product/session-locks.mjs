import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { address, fixture, operatorLogin } from './managed-login.mjs'
import { activateLink } from './password-links.mjs'

// Server-side key of a session cookie, computed with the test instance's signing key.
function digestOf(client) {
  const cookie = client.sessionCookie()
  return execFileSync(
    process.execPath,
    [
      '-e',
      "console.log(require('./apps/server/dist/core.js').seal('session',process.argv[1]))",
      // A random token may start with "-", which node would read as its own option.
      '--',
      cookie.slice(cookie.indexOf('=') + 1),
    ],
    { env: { ...process.env, MINGLE_INSTANCE: 'test' } },
  )
    .toString()
    .trim()
}
async function state(promise, ms = 500) {
  return Promise.race([
    promise.then(
      () => 'done',
      () => 'done',
    ),
    pause(ms).then(() => 'waiting'),
  ])
}
// Pin the cookie and CSRF token so a racing logout or rotation cannot swap them mid-request.
async function pin(client) {
  const { token } = await client.get('/auth/csrf?surface=app')
  return { Cookie: client.sessionCookie(), 'X-CSRF-Token': token }
}
// The requests the workspace sends together right after sign-in.
function firstScreen(client, status, headers) {
  const allowed = [status].flat()
  return Promise.all([
    client.get('/notifications?limit=100', allowed, headers),
    client.get('/members?limit=100', allowed, headers),
    client.get('/rooms', allowed, headers),
    client.get('/teams', allowed, headers),
    client.post(
      '/realtime/tickets',
      undefined,
      allowed.map((s) => (s === 200 ? 201 : s)),
      headers,
    ),
  ])
}
const reads = (client, status, headers) =>
  Promise.all(Array.from({ length: 3 }, () => firstScreen(client, status, headers)))

// Same-session requests must not queue on the session row. Every state transition
// (logout, password, membership, rotation) still excludes requests in flight.
export async function sessionLocks(origin, keys) {
  const manager = api(origin)
  await manager.login('min', keys.min, 'sand')
  const username = 'lk' + randomUUID().slice(0, 8)
  const {
    accounts: [issued],
  } = await manager.post('/admin/accounts', {
    accounts: [
      {
        username,
        personalEmail: username + '@example.com',
        displayName: '세션 잠금 시험',
        teamIds: ['product'],
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
      },
    ],
  })
  let password = randomUUID()
  const first = api(origin)
  await activateLink(origin, first, issued, password)
  await first.post('/auth/sessions', { membershipId: issued.id })
  async function signIn() {
    const client = api(origin)
    await client.post('/auth/login', { email: issued.email, password }, 200)
    await client.post('/auth/sessions', { membershipId: issued.id })
    return client
  }
  const sessions = (db) =>
    db.query(
      `SELECT digest FROM sessions WHERE account_id=(SELECT account_id FROM members WHERE tenant_id='sand' AND id=$1)`,
      [issued.id],
    )

  await fixture(origin, async (db) => {
    const digest = digestOf(first)
    const idle = async () =>
      (
        await db.query(
          'SELECT extract(epoch FROM idle_until-clock_timestamp())::int AS left, xmin::text FROM sessions WHERE digest=$1',
          [digest],
        )
      ).rows[0]
    const age = (minutes) =>
      db.query(`UPDATE sessions SET idle_until=clock_timestamp()+$2::interval WHERE digest=$1`, [
        digest,
        minutes + ' minutes',
      ])

    // 1. Another request is recording use of this session. The first screen, including
    // renewing reads, completes without waiting for it or for each other.
    const headers = await pin(first)
    await age(20)
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM sessions WHERE digest=$1 FOR NO KEY UPDATE', [digest])
    try {
      const screen = reads(first, 200, headers)
      assert.equal(await state(screen, 4000), 'done', 'same-session reads waited on the session row')
      await screen
    } finally {
      await db.query('ROLLBACK')
    }
    assert.ok((await idle()).left < 1250, 'renewal must be skipped while another request holds it')
    // Use is recorded once it is free, then at most once a minute.
    await first.get('/rooms')
    const renewed = await idle()
    assert.ok(renewed.left > 1750, 'renewing request extends the idle limit')
    await first.get('/rooms')
    assert.equal((await idle()).xmin, renewed.xmin, 'no write within a minute of the last renewal')
    await age(20)
    await first.get('/notifications?limit=100')
    assert.ok((await idle()).left < 1250, 'automatic refreshes never extend an idle session')

    // 2. An expired session is refused at once, even by a renewing request, and stays expired.
    await db.query(`UPDATE sessions SET idle_until=clock_timestamp()-interval '1 second' WHERE digest=$1`, [
      digest,
    ])
    await first.get('/rooms', 401)
    assert.ok((await idle()).left < 0, 'an expired session is never renewed')
    await db.query(
      `UPDATE sessions SET idle_until=clock_timestamp()+interval '30 minutes',
      expires_at=clock_timestamp()-interval '1 second' WHERE digest=$1`,
      [digest],
    )
    await first.get('/teams', 401)
    await db.query('DELETE FROM sessions WHERE digest=$1', [digest])

    // An installed app keeps one 30-day session. Browsers and platform owners do not.
    const app = { 'User-Agent': 'Mozilla/5.0 MingleApp/0.1.0 (android)' }
    const lifetime = async (client) =>
      (
        await db.query(
          `SELECT round(extract(epoch FROM expires_at-clock_timestamp())/3600)::int AS hours,
             idle_until=expires_at AS whole FROM sessions WHERE digest=$1`,
          [digestOf(client)],
        )
      ).rows[0]
    const phone = api(origin)
    await phone.post('/auth/login', { email: issued.email, password }, 200, app)
    await phone.post('/auth/sessions', { membershipId: issued.id }, 201, app)
    assert.deepEqual(await lifetime(phone), { hours: 720, whole: true })
    await phone.get('/rooms')
    assert.deepEqual(await lifetime(phone), { hours: 720, whole: true })
    const browser = await signIn()
    assert.deepEqual(await lifetime(browser), { hours: 12, whole: false })
    const kept = Date.parse(phone.issuedCookie().match(/Expires=([^;]+)/)?.[1]) - Date.now()
    assert.equal(Math.round(kept / 3600_000), 720, 'the app cookie survives a restart')
    assert.ok(!/Expires|Max-Age/i.test(browser.issuedCookie()), 'browser cookies end with the browser')
    const owner = api(origin, 'platform')
    await operatorLogin(origin, { email: address('owner'), password: keys.owner }, (body, status) =>
      owner.post('/platform/sessions', body, status, app),
    )
    assert.deepEqual(await lifetime(owner), { hours: 2, whole: false })
    await phone.request('DELETE', '/auth/sessions/current', undefined, 204)
    await phone.request('GET', '/rooms', undefined, 401)
    await browser.request('DELETE', '/auth/sessions/current', undefined, 204)

    // 3. A request in flight delays logout until it commits.
    const reader = await signIn()
    const readerDigest = digestOf(reader)
    const cookie = reader.sessionCookie()
    await pin(reader)
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM sessions WHERE digest=$1 FOR KEY SHARE', [readerDigest])
    const logout = reader.request('DELETE', '/auth/sessions/current', undefined, 204)
    try {
      assert.equal(await state(logout), 'waiting', 'logout must wait for a request in flight')
    } finally {
      await db.query('COMMIT')
    }
    await logout
    await reader.request('GET', '/rooms', undefined, 401, { Cookie: cookie })

    // 4. A transition in flight holds back new requests, which then fail with the old session.
    const late = await signIn()
    const lateDigest = digestOf(late)
    const lateHeaders = await pin(late)
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM sessions WHERE digest=$1 FOR UPDATE', [lateDigest])
    const blocked = firstScreen(late, 401, lateHeaders)
    try {
      assert.equal(await state(blocked), 'waiting', 'requests must wait for a transition in progress')
      await db.query('DELETE FROM sessions WHERE digest=$1', [lateDigest])
    } finally {
      await db.query('COMMIT')
    }
    await blocked
  })

  // 5. Logout among concurrent requests: each one passes or is refused, never both after logout.
  const racing = await signIn()
  const racingHeaders = await pin(racing)
  await Promise.all([
    reads(racing, [200, 401], racingHeaders),
    racing.request('DELETE', '/auth/sessions/current', undefined, 204, racingHeaders),
  ])
  await firstScreen(racing, 401, racingHeaders)

  // 6. Concurrent rotation of one session issues exactly one successor.
  const rotating = await signIn()
  const rotatedFrom = await pin(rotating)
  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      rotating.post('/auth/sessions', { membershipId: issued.id }, [201, 401], rotatedFrom),
    ),
  )
  assert.equal(results.filter((r) => typeof r === 'object').length, 1, 'one rotation wins')
  await rotating.get('/rooms', 401, rotatedFrom)
  await fixture(origin, async (db) => {
    assert.equal((await sessions(db)).rowCount, 1, 'no extra or revived session')
  })

  // 7. Password change from one session while another session of the account is busy.
  const busy = await signIn()
  const busyHeaders = await pin(busy)
  const next = randomUUID()
  await Promise.all([
    reads(busy, [200, 401], busyHeaders),
    rotating.post('/auth/security', { action: 'password', password, newPassword: next }, 204),
  ])
  await firstScreen(busy, 401, busyHeaders)
  await api(origin).post('/auth/login', { email: issued.email, password }, 401)
  password = next
  await fixture(origin, async (db) => assert.equal((await sessions(db)).rowCount, 0))

  // 8. A membership change while the member's first screen is loading.
  const member = await signIn()
  const memberHeaders = await pin(member)
  const record = await manager.get('/admin/members/' + issued.id)
  await Promise.all([
    reads(member, [200, 401, 409], memberHeaders),
    manager.patch('/admin/members/' + issued.id, { teamIds: ['product'] }, record.etag),
  ])
  await firstScreen(member, 401, memberHeaders)
  await fixture(origin, async (db) => assert.equal((await sessions(db)).rowCount, 0))
}
