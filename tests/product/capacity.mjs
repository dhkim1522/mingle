import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { api } from './access.mjs'
const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { Client } = server('pg')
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
export async function capacity(keys) {
  const origin = 'http://127.0.0.1:49850'
  const db = new Client({
    host: '127.0.0.1',
    database: 'mingle',
    port: 49851,
    user: 'postgres',
    password: JSON.parse(readFileSync('apps/server/.local/test/admin.json')),
  })
  await db.connect()
  const clients = [],
    sockets = [],
    frames = []
  try {
    await db.query(`INSERT INTO accounts(id,email,display_name,password_hash,surface,company_id)
   SELECT 'pilot'||i,'pilot'||i||'@sand.mingle.test','시험자 '||i,password_hash,'app','sand' FROM accounts,generate_series(1,120) AS i WHERE id='yun';
   INSERT INTO members(tenant_id,account_id,display_name,status,roles)
   SELECT 'sand',id,display_name,'active','{"admin":false,"hrAll":false,"hrTeamIds":[],"leadTeamIds":[]}'::jsonb FROM accounts WHERE id LIKE 'pilot%';
   INSERT INTO rooms(tenant_id,id,kind,name) VALUES ('sand','load','group','동시 수신 확인');
   INSERT INTO room_members(tenant_id,room_id,member_id) SELECT tenant_id,'load',id FROM members WHERE account_id LIKE 'pilot%' AND tenant_id='sand';`)
    for (const n of [40, 120]) {
      while (clients.length < n) {
        const i = clients.length,
          client = api(origin)
        await client.login('pilot' + (i + 1), keys.yun, 'sand')
        clients.push(client)
        frames.push([])
        sockets.push(await openLive(origin, client, (event) => frames[i].push(event.eventId)))
      }
      for (const seen of frames) seen.length = 0
      const start = Date.now(),
        path = '/rooms/load/messages',
        body = { clientMessageId: randomUUID(), body: '테스트 ' + n }
      const msg = await clients[0].post(path, body)
      assert.equal((await clients[0].post(path, body)).id, msg.id)
      while (frames.some((f) => !f.length) && Date.now() < start + 10000) await sleep(10)
      const elapsed = Date.now() - start
      const times = await Promise.all(
        clients.map(async (client) => {
          const then = Date.now()
          const { items } = await client.get(path)
          assert.equal(items.filter((item) => item.id === msg.id).length, 1)
          return Date.now() - then
        }),
      )
      assert.ok(frames.every((f) => f.length === 1 && f[0] === frames[0][0]))
      console.log(
        'PASS · ' +
          n +
          ' sessions, one delivery each in ' +
          elapsed +
          ' ms, list p95 ' +
          times.sort((a, b) => a - b)[Math.ceil(n * 0.95) - 1] +
          ' ms',
      )
    }
  } finally {
    for (const socket of sockets) socket.terminate()
    await db.end()
  }
}
