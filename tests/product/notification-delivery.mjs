import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { api } from './access.mjs'
import { blank } from './mail.mjs'
import { address, fixture, localDirectory, testSite as site } from './managed-login.mjs'
import { registration } from './notifications.mjs'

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
  const subscription = registration()
  const sent = []
  const transport = async (target, payload, options) => {
    assert.equal(target.endpoint, subscription.endpoint)
    const data = JSON.parse(payload)
    assert.deepEqual(Object.keys(data).sort(), ['id', 'membershipId'])
    assert.equal(options.topic, data.id.replaceAll('-', ''))
    assert.ok(options.TTL > 0 && options.TTL <= 900)
    sent.push('/notifications/push/' + data.id)
  }
  const noPhone = () => assert.fail('No phone is registered here')
  const run = (send = transport) => processNotifications(pool, 'sand', send, false, noPhone)
  try {
    const [{ membershipId }] = await client.login('min', users.min, 'sand')
    await sender.login('yun', users.yun, 'sand')
    await other.login('jin', users.jin, 'moon')
    // Earlier checks close their app without signing out, so its registration is still there.
    await fixture(site, (db) => db.query("DELETE FROM push_subscriptions WHERE tenant_id='sand'"))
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
    // In quiet hours the notice is only listed. It is not sent late either, when they are over.
    // From noon to just before the next noon, so that no run meets the minute that is left out.
    const noon = new Date().getUTCHours() % 12 === 2 ? '18:00' : '12:00'
    const end = noon === '12:00' ? '11:59' : '17:59'
    const always = { quiet: true, start: noon, end, days: [1, 2, 3, 4, 5, 6, 7] }
    await client.request('PUT', device, { options: { ...options, ...always }, subscription })
    await send()
    await run()
    assert.equal(sent.length, 3)
    await configure('full')
    await run()
    assert.equal(sent.length, 3)
    await client.request('PUT', '/notifications/read', { kind: 'message' })
    await send()
    await run(async () => {
      throw Object.assign(Error('expired'), { statusCode: 410 })
    })
    assert.equal((await client.get(device)).enabled, false)

    // An enabled subscription with no selected categories still receives the full list.
    const silent = { ...options, pushTypes: [] }
    await client.request('PUT', device, { options: silent, subscription })
    const inbox = () => client.get('/notifications?limit=100')
    const assertListedOnly = async () => {
      const before = (await inbox()).unreadCount
      const message = await send()
      await run()
      assert.equal(sent.length, 3)
      const list = await inbox()
      assert.equal(list.unreadCount, before + 1)
      assert.equal(list.items.find((item) => item.targetId === message.id).read, false)
    }
    await assertListedOnly()

    // A pre-upgrade account muted direct messages after saving an older device.
    // Neither pending deliveries nor a newly selected device may re-enable that device.
    await configure('hidden')
    await send()
    await fixture(site, async (db) => {
      const modes = ['push', 'list', 'push', 'list', 'push', 'list', 'push', 'list', 'off']
      const saved = await db.query(
        `UPDATE notification_devices SET options=options || jsonb_build_object('modes',$3::text[])
          WHERE tenant_id='sand' AND member_id=$1 AND device_id=$2`,
        [membershipId, device.split('/').pop(), modes],
      )
      assert.equal(saved.rowCount, 1)
      await db.query(
        "UPDATE notification_preferences SET muted='{direct}' WHERE tenant_id='sand' AND member_id=$1",
        [membershipId],
      )
    })
    const tablet = '/notifications/devices/' + randomUUID()
    const restricted = { ...options, pushTypes: options.pushTypes.filter((type) => type !== 'direct') }
    const existing = await client.get(device)
    assert.equal(existing.enabled, true)
    assert.equal(existing.configured, true)
    assert.deepEqual(existing.options, restricted)
    const initial = await client.get(tablet)
    assert.equal(initial.configured, false)
    assert.deepEqual(initial.options, restricted)
    await assertListedOnly()
    const second = registration()
    const saved = await client.request('PUT', tablet, { options, subscription: second })
    assert.equal(saved.enabled, true)
    assert.deepEqual((await client.get(tablet)).options, options)
    assert.deepEqual(await client.get(device), existing)
    assert.deepEqual((await client.get('/notifications/devices/' + randomUUID())).options, options)
    const endpoints = []
    await send()
    await run(async (target) => endpoints.push(target.endpoint))
    assert.deepEqual(endpoints, [second.endpoint])
    await client.request('PUT', tablet, { options, subscription: null })
    await assertListedOnly()
    await client.request('PUT', device, { options, subscription: null })

    // A call by name in a room that allows alerts arrives even with the group
    // type off; a plain group message does not. An unnamed group reads as listed.
    await client.request('PUT', device, {
      options: { ...silent, preview: 'full' },
      subscription: registration(),
    })
    const people = (await sender.get('/members')).items
    const solId = people.find((m) => m.displayName === '박솔').id
    const group = await sender.post('/rooms', { kind: 'group', otherMemberIds: [membershipId, solId] })
    const talk = (body) =>
      sender.post('/rooms/' + group.id + '/messages', { clientMessageId: randomUUID(), body })
    const pushed = []
    await talk('그룹 소식이에요')
    await run(async (_target, payload) => pushed.push('/notifications/push/' + JSON.parse(payload).id))
    assert.equal(pushed.length, 0)
    await talk('@김하늘 확인 부탁해요')
    await run(async (_target, payload) => pushed.push('/notifications/push/' + JSON.parse(payload).id))
    assert.equal(pushed.length, 1)
    const call = await client.get(pushed[0])
    assert.equal(call.title, '이윤서님이 회원님을 멘션했어요')
    assert.equal(call.body, '박솔, 이윤서\n@김하늘 확인 부탁해요')
    // With the group type on but the room on mentions only, a mention edited away
    // before sending no longer reaches the device as a plain message.
    await client.request('PUT', device, {
      options: { ...options, preview: 'full', pushTypes: [...options.pushTypes, 'group'] },
      subscription: registration(),
    })
    await client.request('PUT', '/rooms/' + group.id + '/preferences', { pinned: false, alerts: 'mentions' })
    const edited = await talk('@김하늘 다시 볼게요')
    await sender.request(
      'PATCH',
      '/rooms/' + group.id + '/messages/' + edited.id,
      { body: '다시 볼게요' },
      200,
    )
    const later = []
    await run(async (_target, payload) => later.push(JSON.parse(payload).id))
    assert.equal(later.length, 0)
    await client.request('PUT', device, { options, subscription: null })

    // Exercise the minute job with a fixed company-local calendar and no external delivery.
    const task = await sender.post('/teams/product/tasks', {
      title: '날짜 확인',
      assigneeId: membershipId,
      dueOn: '2030-03-11',
    })
    await fixture(site, async (db) => {
      await db.query('BEGIN')
      try {
        await db.query("UPDATE tenants SET time_zone='Asia/Seoul' WHERE id='sand'")
        // No preference, subscription, or device is required for a deadline notice.
        await db.query("DELETE FROM notification_devices WHERE tenant_id='sand' AND member_id=$1", [
          membershipId,
        ])
        await db.query("DELETE FROM notification_preferences WHERE tenant_id='sand' AND member_id=$1", [
          membershipId,
        ])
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
        const queued = await db.query(
          `SELECT 1 FROM push_deliveries d JOIN notices n ON d.tenant_id=n.tenant_id AND n.id=d.notice_id
            WHERE n.tenant_id='sand' AND n.category='due' AND n.target_id=$1`,
          [task.id],
        )
        assert.equal(queued.rowCount, 0)
      } finally {
        await db.query('ROLLBACK')
      }
    })
    await configure('full')
    await appPush({ client, sender, device, options, configure, send, text, pool, processNotifications })
    await mailPush({ client, sender, other, device, membershipId, run, sent, pool, server })

    // Signing out, a changed permission and another person on the same browser each stop what was waiting.
    const waiting = sent.length
    await configure('hidden')
    await send()
    const ended = async (step) => {
      await run()
      assert.equal(sent.length, waiting, step)
    }
    const version = (by) =>
      fixture(site, (db) =>
        db.query("UPDATE members SET version=version+$2 WHERE tenant_id='sand' AND id=$1", [
          membershipId,
          by,
        ]),
      )
    await version(1)
    await ended('permission')
    await version(-1)
    await send()
    await client.login('sol', users.sol, 'sand')
    await ended('account')
    assert.equal((await client.get(device)).enabled, false)
    await client.login('min', users.min, 'sand')
    await configure('hidden')
    await send()
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
    await ended('sign out')
    await sender.request('DELETE', '/auth/sessions/current', undefined, 204)
    await other.request('DELETE', '/auth/sessions/current', undefined, 204)
  } finally {
    await pool.end()
  }
}
// Phones get the text sealed for the app, and the Windows app gets only an identifier over its own connection.
async function appPush({
  client,
  sender,
  device,
  options,
  configure,
  send,
  text,
  pool,
  processNotifications,
}) {
  const deviceId = device.split('/').pop()
  const key = randomBytes(32)
  const phone = { token: 'check_' + randomBytes(40).toString('hex'), key: key.toString('base64url') }
  const messages = []
  const run = (sendPhone = async (message) => messages.push(message)) =>
    processNotifications(pool, 'sand', () => assert.fail('A phone is not a browser'), false, sendPhone)
  const open = (box) => {
    const bytes = Buffer.from(box, 'base64')
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(-16))
    return JSON.parse(decipher.update(bytes.subarray(12, -16), undefined, 'utf8') + decipher.final('utf8'))
  }
  const register = (subscription, status) =>
    client.request('PUT', device, { options: { ...options, preview: 'full' }, subscription }, status)
  for (const platform of ['android', 'ios']) {
    const saved = await register({ platform, ...phone })
    assert.deepEqual([saved.enabled, saved.phone], [true, true])
    assert.equal(JSON.stringify(saved).includes(phone.token), false)
    await send()
    await run()
    const message = messages.pop()
    assert.equal(messages.length, 0)
    const box = platform === 'android' ? message.data.box : message.apns.payload.box
    const { id, title, body, sound } = open(box)
    assert.equal(body, text)
    assert.equal(sound, true)
    const { items } = await client.get('/notifications?limit=100')
    assert.ok(items.some((item) => item.id === id))
    // Google and Apple can read everything outside the box.
    const visible = JSON.stringify(message)
    assert.ok(visible.includes('새 메시지가 도착했어요.'))
    for (const hidden of [text, title, id]) assert.equal(visible.includes(hidden), false)
  }
  for (const wrong of [{ token: 'short' }, { key: 'x' }, { platform: 'macos' }])
    await register({ platform: 'ios', ...phone, ...wrong }, 422)
  await send()
  await run(async () => {
    throw Object.assign(Error('removed app'), { statusCode: 410 })
  })
  assert.equal((await client.get(device)).enabled, false)

  await register({ platform: 'windows' })
  const { id } = await send()
  await run(() => assert.fail('Windows needs no push service'))
  const event = await fixture(site, async (db) => {
    const { rows } = await db.query(
      `SELECT e.* FROM realtime_events e JOIN push_deliveries q ON q.tenant_id=e.tenant_id AND q.id::text=e.resource_id
        JOIN notices n ON n.tenant_id=q.tenant_id AND n.id=q.notice_id
        WHERE e.tenant_id='sand' AND e.topic='push.ready' AND q.device_id=$1 AND n.target_id=$2`,
      [deviceId, id],
    )
    assert.equal(rows.length, 1)
    return rows[0]
  })
  assert.deepEqual(Object.keys(event.audience), ['memberId'])
  const path = '/notifications/push/' + event.resource_id
  assert.equal((await client.get(path)).body, text)
  await sender.get(path, 404)
  await configure('full')
}
// New mail is pushed without its sender or text, only while it is unread in the inbox, and is never listed.
async function mailPush({ client, sender, other, device, membershipId, run, sent, pool, server }) {
  const { startMailDelivery } = server('./dist/mail-delivery')
  const deliver = startMailDelivery(pool, () => {})
  const mail = async (from, to, subject) => {
    const input = { ...blank, to: to.map((name) => ({ address: address(name) })), subject, body: '본문' }
    const draft = await from.request('POST', '/mail/drafts', input, 201)
    await from.request('POST', `/mail/drafts/${draft.id}/send`, undefined, 204, { 'If-Match': draft.etag })
    await fixture(site, (db) =>
      db.query("UPDATE mail_messages SET due_at=now() WHERE tenant_id='sand' AND state='queued'"),
    )
    await deliver('sand')
    return (await client.get('/mail?folder=inbox')).items.find((item) => item.subject === subject)
  }
  const list = () => client.get('/notifications?limit=100')
  const before = await list()
  const count = sent.length
  const received = await mail(sender, ['min'], '공동 검토 자료')
  await run()
  assert.equal(sent.length, count + 1)
  const path = sent.at(-1)
  const { notificationId, title, body } = await client.get(path)
  assert.deepEqual([title, body], ['밍글', '새 메일이 도착했어요.'])
  await other.get(path, 404)
  await sender.get(path, 404)
  const after = await list()
  assert.equal(after.unreadCount, before.unreadCount)
  assert.ok(!after.items.some((item) => item.kind === 'mail'))
  const read = '/notifications/' + notificationId + '/read'
  await sender.request('PUT', read, undefined, 404)
  const opened = await client.request('PUT', read)
  assert.deepEqual([opened.kind, opened.targetId], ['mail', received.id])
  await client.get(path, 404)

  // Read or moved before the push leaves: nothing is sent.
  for (const action of ['read', 'trash']) {
    const { id } = await mail(sender, ['min'], '먼저 처리한 메일 ' + action)
    await client.request('POST', '/mail/changes', { ids: [id], action }, 204)
    await run()
    assert.equal(sent.length, count + 1, action)
  }
  // A mail to oneself, and a device that turned mail off, make no notice at all.
  const notices = () =>
    fixture(site, async (db) => {
      const sql = "SELECT 1 FROM notices WHERE tenant_id='sand' AND member_id=$1 AND kind='mail'"
      return (await db.query(sql, [membershipId])).rowCount
    })
  const written = await notices()
  await mail(client, ['min'], '나에게 쓴 메일')
  const { options } = await client.get(device)
  const pushTypes = options.pushTypes.filter((type) => type !== 'mail')
  await client.request('PUT', device, { options: { ...options, pushTypes }, subscription: registration() })
  await mail(sender, ['min'], '메일 푸시를 끈 뒤')
  assert.equal(await notices(), written)
}
if (process.argv[1] === file) await exercise()
