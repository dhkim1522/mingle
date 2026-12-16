import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createECDH, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { api } from './access.mjs'
import { fixture, localDirectory } from './managed-login.mjs'

const site = 'http://127.0.0.1:49850'
const file = fileURLToPath(import.meta.url)
export function notificationDelivery(origin) {
  assert.equal(origin, site)
  // The worker needs the exact same isolated runtime configuration as the test server.
  execFileSync(process.execPath, [file], {
    stdio: 'inherit',
    env: { ...process.env, MINGLE_INSTANCE: 'test' },
  })
}

async function exercise() {
  assert.equal(process.env.MINGLE_INSTANCE, 'test')
  const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
  const { runtimeDb } = server('./dist/config')
  const { quietAt } = server('./dist/notification-options')
  const { processNotifications, reminders } = server('./dist/notification-worker')
  const pool = new (server('pg').Pool)(runtimeDb())
  const users = JSON.parse(readFileSync(localDirectory('test') + '/accounts.json', 'utf8'))
  const client = api(site)
  const sender = api(site)
  const other = api(site)
  const device = '/notifications/devices/' + randomUUID()
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomUUID(),
    auth: randomBytes(16).toString('base64url'),
    p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
  }
  const sent = []
  const transport = async (target, payload, options) => {
    assert.equal(target.endpoint, subscription.endpoint)
    const data = JSON.parse(payload)
    assert.deepEqual(Object.keys(data).sort(), ['id', 'membershipId'])
    assert.equal(options.topic, data.id.replaceAll('-', ''))
    assert.ok(options.TTL > 0 && options.TTL <= 900)
    sent.push('/notifications/push/' + data.id)
  }
  const run = (send = transport) => processNotifications(pool, 'sand', send)
  try {
    const [{ membershipId }] = await client.login('min', users.min, 'sand')
    await sender.login('yun', users.yun, 'sand')
    await other.login('jin', users.jin, 'moon')
    const { options } = await client.get(device)
    const quiet = (iso) => quietAt({ ...options, quiet: true, days: [7] }, 'Asia/Seoul', new Date(iso))
    assert.equal(quiet('2026-12-13T12:59:00Z'), false)
    assert.equal(quiet('2026-12-13T13:00:00Z'), true)
    assert.equal(quiet('2026-12-13T22:59:00Z'), true)
    assert.equal(quiet('2026-12-13T23:00:00Z'), false)
    assert.equal(quiet('2026-12-14T13:00:00Z'), false)
    const configure = (preview) =>
      client.request('PUT', device, { options: { ...options, preview }, subscription })
    const room = await sender.post('/rooms', { kind: 'direct', otherMemberIds: [membershipId] }, [200, 201])
    const text = '예약 회의 자료 확인 부탁드려요'
    const send = () =>
      sender.post('/rooms/' + room.id + '/messages', { clientMessageId: randomUUID(), body: text })
    await configure('hidden')
    await send()
    await Promise.all([run(), run()])
    assert.equal(sent.length, 1)
    assert.equal((await client.get(sent[0])).title, '밍글')
    assert.equal((await client.get(sent[0])).body, '새 메시지가 도착했어요.')
    await other.get(sent[0], 404)
    await configure('sender')
    await client.get(sent[0], 404)
    await send()
    await run()
    const limited = await client.get(sent.at(-1))
    assert.notEqual(limited.title, '밍글')
    assert.equal(limited.body, '새 메시지가 도착했어요.')
    await configure('full')
    await send()
    let attempts = 0
    await run(async () => {
      attempts++
      throw Object.assign(Error('temporary'), { statusCode: 503 })
    })
    assert.equal(attempts, 1)
    await run()
    assert.equal(sent.length, 2)
    await fixture(site, (db) =>
      db.query("UPDATE push_deliveries SET next_at=now() WHERE tenant_id='sand' AND device_id=$1", [
        device.split('/').pop(),
      ]),
    )
    await run()
    assert.equal(sent.length, 3)
    const detail = await client.get(sent.at(-1))
    assert.equal(detail.body, text)
    await client.request('PUT', '/notifications/' + detail.notificationId + '/read')
    await client.get(sent.at(-1), 404)
    await send()
    await client.request('PUT', '/notifications/read', { kind: 'message' })
    await run()
    assert.equal(sent.length, 3)
    await send()
    await run(async () => {
      throw Object.assign(Error('expired'), { statusCode: 410 })
    })
    assert.equal((await client.get(device)).enabled, false)

    // Exercise the minute job with a fixed company-local calendar and no external delivery.
    const due = { ...options, modes: options.modes.with(8, 'list') }
    await client.request('PUT', device, { options: due, subscription: null })
    const task = await sender.post('/teams/product/tasks', {
      title: '날짜 확인',
      assigneeId: membershipId,
      dueOn: '2030-03-11',
    })
    await fixture(site, async (db) => {
      await db.query('BEGIN')
      try {
        await db.query("UPDATE tenants SET time_zone='Asia/Seoul' WHERE id='sand'")
        const count = async () =>
          (
            await db.query(
              "SELECT id FROM notices WHERE tenant_id='sand' AND category='due' AND target_id=$1",
              [task.id],
            )
          ).rowCount
        const tick = () => reminders(db, 'sand', new Date('2030-03-10T00:00:00Z'))
        await reminders(db, 'sand', new Date('2030-03-09T23:59:00Z'))
        assert.equal(await count(), 0)
        await db.query("UPDATE tasks SET status='done',rank=1000001 WHERE id=$1", [task.id])
        await tick()
        assert.equal(await count(), 0)
        await db.query("UPDATE tasks SET status='todo',assignee_id=NULL WHERE id=$1", [task.id])
        await tick()
        assert.equal(await count(), 0)
        await db.query("UPDATE tasks SET assignee_id=$2,due_on='2030-03-12' WHERE id=$1", [
          task.id,
          membershipId,
        ])
        await tick()
        assert.equal(await count(), 0)
        await db.query("UPDATE tasks SET due_on='2030-03-11' WHERE id=$1", [task.id])
        await tick()
        await tick()
        assert.equal(await count(), 1)
      } finally {
        await db.query('ROLLBACK')
      }
    })
    await configure('hidden')
    await send()
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
    await run()
    assert.equal(sent.length, 3)
    await sender.request('DELETE', '/auth/sessions/current', undefined, 204)
    await other.request('DELETE', '/auth/sessions/current', undefined, 204)
  } finally {
    await pool.end()
  }
}
if (process.argv[1] === file) await exercise()
