import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { request } from 'node:http'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { driveCalls } from './drive.mjs'
import { address, fixture } from './managed-login.mjs'

const timed = async (work) => {
  const from = performance.now()
  const result = await work()
  return { ms: performance.now() - from, result }
}
// One company is held up completely, by more requests than there are connections. The others notice nothing.
export async function companyShare(origin, keys) {
  const min = api(origin)
  const yun = api(origin)
  const jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  // Otherwise the first save would ask for it, and wait twice.
  for (const client of [min, yun, jin]) await client.get('/auth/csrf?surface=app')
  const held = await fixture(origin, async (db) => {
    await db.query("BEGIN; SELECT 1 FROM tenants WHERE id='sand' FOR UPDATE")
    try {
      const stuck = Array.from({ length: 30 }, (_, i) =>
        timed(() => driveCalls([min, yun][i % 2]).folder('막힌 저장 ' + i, undefined, [201, 503])),
      )
      // Signing in waits for the company as well, and counts towards it.
      const signIn = (alias) => () =>
        api(origin).post('/auth/login', { email: address(alias), password: keys[alias] }, [200, 503])
      const late = ['min', 'yun', 'sol'].flatMap((alias) =>
        Array.from({ length: 4 }, () => timed(signIn(alias))),
      )
      await pause(300)
      const elsewhere = await timed(signIn('jin'))
      assert.equal(typeof elsewhere.result, 'object')
      assert.ok(elsewhere.ms < 2500, `signing in elsewhere took ${Math.round(elsewhere.ms)}ms`)
      for (let i = 0; i < 8; i++) {
        const others = await Promise.all([
          timed(() => jin.get('/rooms')),
          timed(() => driveCalls(jin).folder('다른 회사 저장 ' + i)),
          timed(() => jin.get('/notifications')),
          timed(async () => assert.equal((await fetch(origin + '/health/ready')).status, 200)),
        ])
        for (const { ms } of others) assert.ok(ms < 1000, `another company waited ${Math.round(ms)}ms`)
        await pause(200)
      }
      await Promise.all(late)
      return await Promise.all(stuck)
    } finally {
      await db.query('ROLLBACK')
      await db.query('DELETE FROM login_attempts')
    }
  })
  // They give up in time and say so, rather than keep a connection until the statement ends.
  for (const { ms, result } of held) {
    assert.equal(result, 'UNAVAILABLE')
    assert.ok(ms < 9500, `gave up after ${Math.round(ms)}ms`)
  }
  await Promise.all([min.get('/rooms'), yun.get('/rooms')])
  await slowUploads(origin, min, yun, jin)
  turnedAway()
}
// With too many passwords waiting to be checked, signing in is refused before the attempt is counted.
function turnedAway() {
  const code = `const { matches, roomToCheck } = require('./apps/server/dist/password.js')
    roomToCheck()
    for (let i = 0; i < 140; i++) void matches('x')
    try { roomToCheck() } catch (error) { console.log(error.code) }
    process.exit()`
  const env = { ...process.env, MINGLE_INSTANCE: 'test' }
  assert.equal(execFileSync(process.execPath, ['-e', code], { env }).toString().trim(), 'LOGIN_BUSY')
}
/** Starts an upload of the largest size and never sends the rest. Gives the status, once there is one. */
function stalled(origin, cookie) {
  const answer = {}
  const req = request(origin + '/v1/drive/files', {
    method: 'POST',
    headers: {
      Origin: origin,
      Cookie: cookie,
      'X-CSRF-Token': 'x',
      'Content-Type': 'multipart/form-data; boundary=slow',
      'Content-Length': 20 * 1024 * 1024,
    },
  })
  req.on('response', (res) => {
    answer.status = res.statusCode
    res.resume()
  })
  req.on('error', () => {})
  req.write('--slow\r\nContent-Disposition: form-data; name="file"; filename="a.bin"\r\n\r\n')
  return { answer, end: () => req.destroy() }
}
// Places for files are few. Nobody who is not signed in gets one, and one person can not take them all.
async function slowUploads(origin, min, yun, jin) {
  const strangers = Array.from({ length: 4 }, () => stalled(origin, '__Host-mingle=made-up'))
  const own = Array.from({ length: 4 }, () => stalled(origin, min.sessionCookie()))
  try {
    await pause(500)
    assert.deepEqual(
      strangers.map(({ answer }) => answer.status),
      [401, 401, 401, 401],
    )
    for (const client of [yun, jin]) {
      const { ms } = await timed(() => driveCalls(client).upload('다른 사람.txt'))
      assert.ok(ms < 1000, `an upload waited ${Math.round(ms)}ms for somebody else's`)
    }
  } finally {
    for (const { end } of [...strangers, ...own]) end()
  }
  await driveCalls(min).upload('이어서.txt')
}
