import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { WebSocket } = server('ws')
const { companyQueue } = server('./dist/connections')

/** A server told to stop finishes what it was asked before, and takes nothing new. */
export async function gracefulStop(origin, keys, process) {
  const min = api(origin)
  await min.login('min', keys.min, 'sand')
  const { ticket } = await min.post('/realtime/tickets')
  const socket = new WebSocket(`${origin.replace(/^http/, 'ws')}/v1/realtime`, {
    headers: { Origin: origin, Cookie: min.sessionCookie() },
  })
  await once(socket, 'open')
  socket.send(JSON.stringify({ type: 'authenticate', ticket }))
  await once(socket, 'message')
  const closed = once(socket, 'close')
  const exited = once(process, 'exit')
  const message = '종료 중에 저장한 상태'
  await fixture(origin, async (db) => {
    await db.query('BEGIN; LOCK TABLE member_presence IN ACCESS EXCLUSIVE MODE')
    let saving
    try {
      saving = min.request('PUT', '/me/presence', { choice: 'busy', message, keep: 'manual' }, 200)
      await pause(500)
      process.kill('SIGTERM')
      assert.equal((await closed)[0], 1001)
      await assert.rejects(fetch(origin + '/login', { signal: AbortSignal.timeout(3000) }))
      assert.equal(process.exitCode, null)
    } finally {
      await db.query('ROLLBACK')
    }
    assert.equal((await saving).message, message)
  })
  assert.deepEqual(await exited, [0, null])
}

/** One company whose push service hangs takes one place, and stopping waits for it. */
export async function companiesTakeTurns() {
  const held = Promise.withResolvers()
  const done = []
  let most = 0
  let now = 0
  const queue = companyQueue(2, async (company) => {
    most = Math.max(most, ++now)
    await (company === 'slow' ? held.promise : pause(5))
    now--
    done.push(company)
  })
  queue.add(['slow', 'a', 'b', 'c'])
  queue.add(['slow', 'a'])
  await pause(100)
  assert.deepEqual(done, ['a', 'b', 'c'])
  assert.equal(most, 2)
  let stopped = false
  const stop = queue.stop().then(() => {
    stopped = true
  })
  await pause(20)
  assert.equal(stopped, false)
  held.resolve()
  await stop
  assert.deepEqual(done, ['a', 'b', 'c', 'slow'])
}
