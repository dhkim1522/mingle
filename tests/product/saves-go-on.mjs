import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { address, fixture } from './managed-login.mjs'

const send = (client, room) =>
  client.post(`/rooms/${room.id}/messages`, { clientMessageId: randomUUID(), body: '안녕하세요' })
// Somebody's ordinary save takes its time. Colleagues write, read, clock in and sign in meanwhile. A change of
// what they may do is different: they wait for it, so it holds from the moment it is made.
export async function savesGoOn(origin, keys) {
  const min = api(origin)
  const yun = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  const { items } = await min.get('/members?limit=100')
  const other = items.find(({ email, workEmail }) => (email ?? workEmail)?.startsWith('yun')) ?? items.at(-1)
  const room = await min.post('/rooms', { kind: 'direct', otherMemberIds: [other.id] }, [200, 201])
  await send(min, room)
  await yun.get('/auth/csrf?surface=app')
  await fixture(origin, async (db) => {
    const held = async (lock, work) => {
      await db.query(`BEGIN; SELECT 1 FROM tenants WHERE id='sand' ${lock}`)
      try {
        return await work()
      } finally {
        await db.query('ROLLBACK')
      }
    }
    await held('FOR NO KEY UPDATE', async () => {
      const works = {
        send: () => send(min, room),
        read: () => min.request('PUT', `/rooms/${room.id}/read`, { seq: 1 }),
        notices: () => min.request('PUT', '/notifications/read', {}),
        // Whether it is allowed right now is not the point; it was judged without waiting.
        'clock in': () =>
          min.post(
            '/me/shifts',
            { mode: 'fixed', location: 'office', workPolicyVersion: 1 },
            [201, 409, 422],
          ),
        ticket: () => min.post('/realtime/tickets'),
        'sign in': () => api(origin).login('yun', keys.yun, 'sand'),
      }
      for (const [name, work] of Object.entries(works)) {
        const from = performance.now()
        await work()
        const ms = performance.now() - from
        assert.ok(ms < 1500, `${name} waited ${Math.round(ms)}ms for a save`)
      }
    })
    let late
    await held('FOR UPDATE', async () => {
      let done = false
      late = send(min, room).then(() => (done = true))
      await pause(400)
      assert.equal(done, false, 'a message passed a change of permissions')
    })
    await late

    // Sockets go by position, so events become visible in the order of their positions.
    await db.query('BEGIN')
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('events:sand',0))")
    let sent = false
    const queued = send(min, room).then(() => (sent = true))
    await pause(400)
    assert.equal(sent, false, 'an event took a position before an earlier one was committed')
    await db.query('ROLLBACK')
    await queued
  })
}
