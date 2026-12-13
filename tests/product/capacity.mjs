import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture } from './managed-login.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import { api } from './access.mjs'
const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { WebSocket } = server('ws')
export async function openLive(origin, client, receive = () => {}) {
  const { ticket } = await client.post('/realtime/tickets')
  const socket = new WebSocket(origin.replace(/^http/, 'ws') + '/v1/realtime', {
    handshakeTimeout: 8000,
    headers: { Origin: origin, Cookie: client.sessionCookie() },
  })
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      socket.terminate()
      reject(Error('Socket timeout'))
    }, 10000)
    socket.on('error', reject)
    socket.on('close', () => {
      clearTimeout(deadline)
      reject(Error('Socket closed'))
    })
    socket.on('open', () => socket.send(JSON.stringify({ type: 'authenticate', ticket })))
    socket.on('message', (data) => {
      const notice = JSON.parse(data)
      if (notice.type === 'ready') {
        clearTimeout(deadline)
        resolve(socket)
      } else receive(notice)
    })
  })
}

const origin = 'http://127.0.0.1:49850'
const receipt = () => ({ 'Idempotency-Key': randomUUID() })

// Give each run a separate team, room, account, membership and session per participant.
// Only the password fixture is shared, within the disposable test company.
async function provision(db, group, count) {
  await db.query('BEGIN')
  try {
    await db.query(
      `INSERT INTO accounts(id,email,display_name,password_hash,surface,company_id)
       SELECT $1::text||'-'||i,$1||'-'||i||'@sand.mingle.test','시험자 '||i,password_hash,'app','sand'
       FROM accounts,generate_series(1,$2::int) i WHERE id='yun'`,
      [group, count],
    )
    const members = await db.query(
      `INSERT INTO members(tenant_id,account_id,display_name,status,roles)
       SELECT 'sand',id,display_name,'active','{"admin":false,"hrAll":false,"hrTeamIds":[],"leadTeamIds":[]}'::jsonb
       FROM accounts WHERE company_id='sand' AND starts_with(id,$1||'-') RETURNING account_id,id`,
      [group],
    )
    assert.equal(members.rowCount, count)
    await db.query("INSERT INTO teams(tenant_id,id,name) VALUES ('sand',$1,$1)", [group])
    await db.query("INSERT INTO rooms(tenant_id,id,kind,name) VALUES ('sand',$1,'group',$1)", [group])
    for (const [table, column] of [
      ['room_members', 'room_id'],
      ['team_members', 'team_id'],
    ]) {
      await db.query(
        `INSERT INTO ${table}(tenant_id,${column},member_id)
        SELECT 'sand',$1,id FROM members WHERE tenant_id='sand' AND starts_with(account_id,$1||'-')`,
        [group],
      )
    }
    await db.query('COMMIT')
    return members.rows.map(({ account_id, id }) => ({
      client: api(origin),
      alias: account_id,
      id,
      frames: [],
    }))
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  }
}
function p95(values) {
  return Math.ceil(values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1])
}

// Each phase uses a barrier. Settle all in-flight requests before closing sockets,
// reporting failures or starting the next phase.
async function batch(stats, label, users, run) {
  const times = []
  const outcomes = await Promise.allSettled(
    users.map(async (user, i) => {
      const start = performance.now()
      try {
        return await run(user, i)
      } finally {
        times.push(performance.now() - start)
      }
    }),
  )
  const failures = outcomes.filter((item) => item.status === 'rejected')
  stats[label] = p95(times)
  if (failures.length) {
    console.error('FAIL ·', label, failures.length + '/' + users.length, 'failed, p95', stats[label], 'ms')
    throw failures[0].reason
  }
  return outcomes.map((item) => item.value)
}

async function load(db, keys, n) {
  const group = 'load-' + n + '-' + randomUUID().slice(0, 8)
  const users = await provision(db, group, n)
  const writers = users.filter((_, i) => i % 20 === 0)
  const stats = {}
  const each = (label, fn) => batch(stats, label, users, fn)
  const messages = '/rooms/' + group + '/messages'
  const board = '/teams/' + group + '/tasks'
  async function connect(user) {
    user.socket = await openLive(origin, user.client, (event) =>
      user.frames.push({ ...event, at: performance.now() }),
    )
  }
  const disconnect = () => {
    for (const user of users) user.socket?.terminate()
  }
  async function received(count) {
    const end = performance.now() + 15000
    while (users.some((user) => user.frames.length < count) && performance.now() < end) await sleep(10)
    const expected = users[0].frames.map((e) => e.eventId)
    assert.equal(expected.length, count, 'missing or extra live event')
    assert.equal(new Set(expected).size, count, 'repeated live event')
    for (const user of users) {
      assert.equal(user.socket.readyState, WebSocket.OPEN)
      assert.deepEqual(
        user.frames.map((e) => e.eventId),
        expected,
        'event loss, reorder or duplicate',
      )
    }
  }
  try {
    await each('login', async ({ client, alias, id }) => {
      const [membership] = await client.login(alias, keys.yun, 'sand')
      assert.equal(membership.membershipId, id)
    })
    await each('connect', connect)
    const { work } = await users[0].client.get('/me/policies')
    const shift = { mode: 'fixed', location: 'office', workPolicyVersion: work.version }
    const receipts = users.map(receipt)
    const shifts = await each('clockIn', ({ client }, i) =>
      client.post('/me/shifts', shift, 201, receipts[i]),
    )
    assert.equal(new Set(shifts.map((s) => s.id)).size, n)
    await each('clockRetry', async ({ client, id }, i) => {
      const replay = await client.post('/me/shifts', shift, 201, receipts[i])
      assert.equal(replay.id, shifts[i].id)
      assert.equal(replay.memberId, id)
    })

    const sentAt = performance.now()
    const sent = await batch(stats, 'message', writers, async ({ client }, i) => {
      const body = { clientMessageId: randomUUID(), body: '전송 확인 ' + i }
      const item = await client.post(messages, body)
      assert.equal((await client.post(messages, body)).id, item.id)
      return item
    })
    await received(writers.length)
    stats.delivery = p95(users.flatMap((u) => u.frames.map((e) => e.at - sentAt)))
    assert.ok(users[0].frames.every((e) => e.type === 'room.changed' && e.resourceId === group))
    const ordered = sent.toSorted((a, b) => a.seq - b.seq)
    assert.deepEqual(
      ordered.map((item) => item.seq),
      writers.map((_, i) => i + 1),
    )
    assert.equal(new Set(ordered.map((item) => item.id)).size, writers.length)
    await each('history', async ({ client }) => assert.deepEqual((await client.get(messages)).items, ordered))

    const cards = await batch(stats, 'createTask', writers, async ({ client }, i) => {
      const body = { title: '업무 ' + i, sourceMessageId: sent[i].id, confirmedTeamId: group }
      const key = receipt()
      const card = await client.post(board, body, 201, key)
      assert.equal((await client.post(board, body, 201, key)).id, card.id)
      return card
    })
    await batch(stats, 'editTask', writers, async ({ client }, i) => {
      const card = cards[i]
      const next = await client.patch('/tasks/' + card.id, { status: 'doing' }, card.etag)
      assert.equal(next.version, card.version + 1)
    })
    await received(3 * writers.length)
    await each('board', async ({ client, frames }) => {
      const { items } = await client.get(board)
      assert.equal(items.length, cards.length)
      for (const card of cards) {
        assert.equal(items.find((item) => item.id === card.id)?.status, 'doing')
        assert.deepEqual(
          frames.filter((e) => e.type === 'task.changed' && e.resourceId === card.id).map((e) => e.version),
          [1, 2],
        )
      }
    })

    disconnect()
    const missed = await users[0].client.post(messages, {
      clientMessageId: randomUUID(),
      body: '오프라인 중 도착',
    })
    await each('reconnect', async (user) => {
      user.frames.length = 0
      await connect(user)
      const { items } = await user.client.get(messages + '?afterSeq=' + ordered.at(-1).seq)
      assert.deepEqual(items, [missed])
    })
    const resumed = await users[0].client.post(messages, {
      clientMessageId: randomUUID(),
      body: '다시 연결됨',
    })
    await received(1)
    await each('resume', async ({ client, frames }) => {
      assert.equal(frames[0].resourceId, group)
      assert.deepEqual((await client.get(messages + '?afterSeq=' + missed.seq)).items, [resumed])
    })
    await received(1)
    const total = await db.query(
      `SELECT count(*)::int AS shifts, count(DISTINCT member_id)::int AS people
      FROM staff_shifts WHERE tenant_id='sand' AND member_id=ANY($1::text[])`,
      [users.map((u) => u.id)],
    )
    assert.deepEqual(total.rows[0], { shifts: n, people: n })
    console.log(
      `PASS · ${n} clients, ${n}/${n} reconnected, 0 failures, 0 duplicates. p95 ms`,
      JSON.stringify(stats),
    )
  } finally {
    disconnect()
  }
}
export async function capacity(keys) {
  await fixture(origin, async (db) => {
    for (const n of [40, 120]) await load(db, keys, n)
  })
}
