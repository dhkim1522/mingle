import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { driveCalls } from './drive.mjs'
import { address, fixture } from './managed-login.mjs'
import { savesApart } from './saves-apart.mjs'

const { WebSocket } = createRequire(new URL('../../apps/server/package.json', import.meta.url))('ws')
export const send = (client, room) =>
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
        assert.ok(ms < 1000, `${name} waited ${Math.round(ms)}ms for a save`)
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
  await inOrder(origin, min, yun, room)
  await onlyTheSame(origin, min, yun, room)
  await together(origin, min, yun)
  await connected(origin, min, yun, room)
  await savesApart(origin, keys, min, yun, room)
}
// A change that needs the company alone gets its turn however busy the others are, and one save that does not
// finish keeps that change waiting but nobody else for long.
async function inOrder(origin, min, yun, room) {
  const status = () => min.request('PUT', '/me/presence', { choice: null, message: null, keep: 'manual' })
  let going = true
  const busy = Array.from({ length: 8 }, async (_, i) => {
    while (going) await send(i % 2 ? min : yun, room)
  })
  try {
    for (let i = 0; i < 5; i++) await quick('a change of the company', status)
  } finally {
    going = false
    await Promise.all(busy)
  }
  await fixture(origin, async (db) => {
    const { rows } = await db.query("SELECT id FROM members WHERE tenant_id='sand' AND account_id='min'")
    const me = rows[0].id
    // A member's own saves that wait for their turn are not in the way of such a change.
    await db.query('BEGIN')
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`own:${me}:sand`])
    let drafted = false
    const draft = min
      .post('/mail/drafts', { to: [], cc: [], bcc: [], subject: '차례', body: '' })
      .then(() => (drafted = true))
    try {
      await pause(300)
      assert.equal(drafted, false, 'a save did not wait for my other one')
      await quick('a change of the company', status)
    } finally {
      await db.query('ROLLBACK')
    }
    await draft
    await db.query(`BEGIN; SELECT pg_advisory_xact_lock_shared(hashtextextended('gate:sand',0));
      SELECT 1 FROM tenants WHERE id='sand' FOR KEY SHARE`)
    let change
    try {
      change = status()
      await pause(200)
      let sent = false
      const message = send(yun, room).then(() => (sent = true))
      await pause(200)
      assert.equal(sent, false, 'a message overtook a change that was waiting')
      await message
      // The change tries again and again. No attempt holds up the others for longer than the first.
      const until = performance.now() + 3500
      while (performance.now() < until) {
        const from = performance.now()
        await send(yun, room)
        const ms = performance.now() - from
        assert.ok(ms < 1000, `a save that does not finish held up a message for ${Math.round(ms)}ms`)
      }
    } finally {
      await db.query('ROLLBACK')
    }
    await change
    // One save lets go of the gate late and another keeps the row: both waits count as one.
    await fixture(origin, async (other) => {
      await db.query("BEGIN; SELECT 1 FROM tenants WHERE id='sand' FOR KEY SHARE")
      await other.query("BEGIN; SELECT pg_advisory_xact_lock_shared(hashtextextended('gate:sand',0))")
      try {
        change = status()
        await pause(100)
        const message = quick('a message', () => send(yun, room))
        await pause(500)
        await other.query('ROLLBACK')
        await message
      } finally {
        await other.query('ROLLBACK')
        await db.query('ROLLBACK')
      }
      await change
    })
  })
}
export async function quick(name, work) {
  const from = performance.now()
  const result = await work()
  const ms = performance.now() - from
  assert.ok(ms < 1000, `${name} waited ${Math.round(ms)}ms for somebody else's save`)
  return result
}
const drop = (client, task, patch, status = 200) =>
  client.patch('/tasks/' + task.id, patch, task.etag, status)
// A save that takes its time holds up only those who change the same thing.
async function onlyTheSame(origin, min, yun, room) {
  const mine = driveCalls(min)
  const theirs = driveCalls(yun)
  const mark = randomUUID().slice(0, 6)
  const { items } = await min.get('/teams')
  const team = items.find(({ id }) => id === 'product') ?? items[0]
  const add = (title, more = {}) =>
    min.post(`/teams/${team.id}/tasks`, { title: `${title} ${mark}`, ...more })
  const [busy, free] = [await add('붙잡힌 업무'), await add('다른 업무')]
  const shared = await mine.share('함께 쓰는 폴더 ' + mark, [{ kind: 'everyone', id: null, role: 'edit' }])
  await fixture(origin, async (db) => {
    const holding = async (lock, params, work) => {
      await db.query('BEGIN')
      await db.query(lock, params)
      try {
        return await work()
      } finally {
        await db.query('ROLLBACK')
      }
    }
    const waits = async (name, start) => {
      let done = false
      const late = start().then((result) => {
        done = true
        return result
      })
      late.catch(() => {})
      await pause(300)
      assert.equal(done, false, name + ' did not wait for a change of the same thing')
      // Not the promise itself, or whoever waits for this would wait for that.
      return { done: late }
    }
    let late
    await holding(
      "SELECT 1 FROM tasks WHERE tenant_id='sand' AND id=$1 FOR NO KEY UPDATE",
      [busy.id],
      async () => {
        await quick('another task', () => drop(min, free, { status: 'doing' }))
        await quick('a new task', () => add('새 업무'))
        await quick('a new project', () =>
          min.post(`/teams/${team.id}/projects`, { name: '프로젝트 ' + mark }, [201, 403]),
        )
        await quick('a folder', () => mine.folder('폴더 ' + mark))
        late = await waits('the same task', () => drop(min, busy, { title: '고친 업무 ' + mark }))
      },
    )
    await late.done
    const space = (id) => [`drive:${id}:sand`]
    const turn = 'SELECT pg_advisory_xact_lock(hashtextextended($1,0))'
    await holding(turn, space('my:' + shared.createdById), async () => {
      await quick('a colleague’s drive', () => theirs.upload(`내 파일 ${mark}.txt`))
      await quick('a shared folder', () => mine.upload(`함께 ${mark}.txt`, undefined, shared.id))
      await quick('a task', () => add('드라이브와 무관'))

      // My own save waits, and news still reaches the windows of the company, mine included.
      const windows = await open(origin, [min, yun])
      try {
        const own = await waits('my drive', () => mine.folder('기다리는 폴더 ' + mark))
        await quick('a message', () => send(yun, room))
        await pause(500)
        for (const { told } of windows) assert.ok(told >= 2, 'news waited for a save')
        late = own
      } finally {
        for (const { socket } of windows) socket.terminate()
      }
    })
    await late.done
  })
}
// What the company's lock used to rule out must still be impossible.
async function together(origin, min, yun) {
  const mine = driveCalls(min)
  const theirs = driveCalls(yun)
  const mark = randomUUID().slice(0, 6)
  const all = (n, work) => Promise.all(Array.from({ length: n }, (_, i) => work(i)))

  // Cards added and dropped at once each get a place of their own.
  const cards = await all(8, (i) => min.post('/teams/product/tasks', { title: `카드 ${i} ${mark}` }))
  assert.equal(new Set(cards.map(({ rank }) => rank)).size, 8)
  const dropped = await Promise.all(cards.slice(1).map((c) => drop(min, c, { beforeTaskId: cards[0].id })))
  assert.equal(new Set(dropped.map(({ rank }) => rank)).size, 7)
  // One of two changes of the same task wins, and the other hears of it.
  const same = await all(2, (i) => drop(min, cards[0], { title: `둘이 함께 ${i} ${mark}` }, [200, 412]))
  assert.equal(same.filter(({ id }) => id).length, 1)

  const shared = await mine.share('함께 저장 ' + mark, [{ kind: 'everyone', id: null, role: 'edit' }])
  // The same name, by two people.
  const files = await all(6, (i) => (i % 2 ? mine : theirs).upload('같은 이름.txt', undefined, shared.id))
  assert.equal(new Set(files.map(({ name }) => name)).size, 6)
  // Two folders moved into each other: one move wins, or they would both be lost.
  for (let round = 0; round < 5; round++) {
    const [a, b] = [await mine.folder(`가 ${round}`, shared.id), await mine.folder(`나 ${round}`, shared.id)]
    const moved = await Promise.all([
      mine.move(a, b.id, [200, 404, 422]),
      theirs.move(b, a.id, [200, 404, 422]),
    ])
    assert.equal(moved.filter((reply) => reply?.id).length, 1, 'both folders moved into each other')
  }
  // Files on their way in while the folder leaves for somebody's own drive go along or are refused.
  for (let round = 0; round < 5; round++) {
    const folder = await mine.folder(`옮길 폴더 ${round}`, shared.id)
    const [, sent] = await Promise.all([
      mine.move(folder, null),
      theirs.upload(`도착 ${round}.txt`, undefined, folder.id, [201, 404]),
    ])
    const names = await mine.names(folder.id)
    assert.deepEqual(names, sent?.id ? [sent.name] : [])
    if (sent?.id) await theirs.content(sent, 404)
  }
  // Nobody adds to a folder they were just taken off.
  const shares = await mine.shares()
  const top = shares.find(({ id }) => id === shared.id)
  await Promise.all([
    mine.people(top, []),
    ...Array.from({ length: 4 }, (_, i) =>
      theirs.upload(`늦은 ${i}.txt`, undefined, shared.id, [201, 403, 404]),
    ),
  ])
  await theirs.upload('이제는 안 됨.txt', undefined, shared.id, 404)
}
async function open(origin, clients) {
  const windows = []
  for (const client of clients) {
    const { ticket } = await client.post('/realtime/tickets')
    const socket = new WebSocket(origin.replace(/^http/, 'ws') + '/v1/realtime', {
      headers: { Origin: origin, Cookie: client.sessionCookie() },
    })
    const state = { socket, told: 0 }
    socket.on('close', (code) => (state.closed = code))
    socket.on('message', () => state.told++)
    socket.on('open', () => socket.send(JSON.stringify({ type: 'authenticate', ticket })))
    windows.push(state)
  }
  await pause(500)
  return windows
}
// Telling open windows about a save locks sessions, and so do saves. Neither may wait for the other in turn.
async function connected(origin, min, yun, room) {
  const windows = await open(origin, [min, yun])
  try {
    for (let i = 0; i < 12; i++) {
      const from = performance.now()
      await Promise.all(
        [min, yun].flatMap((client) => [
          driveCalls(client).folder(`함께 저장 ${i} ${randomUUID()}`),
          send(client, room),
        ]),
      )
      const ms = performance.now() - from
      assert.ok(ms < 1000, `saves held each other up for ${Math.round(ms)}ms`)
    }
    await pause(500)
    for (const { closed, told } of windows) {
      assert.equal(closed, undefined, 'a window lost its connection')
      assert.ok(told >= 24, `a window heard of ${told} messages`)
    }
  } finally {
    for (const { socket } of windows) socket.terminate()
  }
}
