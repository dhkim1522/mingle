import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { stored } from './mail-box.mjs'
import { fixture } from './managed-login.mjs'
import { quick, send } from './saves-go-on.mjs'

const all = (n, work) => Promise.all(Array.from({ length: n }, (_, i) => work(i)))
const at = ({ etag }) => ({ 'If-Match': etag })
function attach(client, fields, name = '자료.txt') {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  form.append('file', new Blob([name], { type: 'text/plain' }), name)
  return client.post('/attachments', form)
}
function attachMail(client, draft, name) {
  const form = new FormData()
  form.append('file', new Blob([name], { type: 'text/plain' }), name)
  return client.post(`/mail/drafts/${draft.id}/files`, form)
}
// Rooms, events, groups, mail, approval drafts and the profile: a save that takes its time holds up only those
// who change the same thing, or the same person's other saves.
export async function savesApart(origin, keys, min, yun, room) {
  const mark = randomUUID().slice(0, 6)
  const mail = (client, subject, more = {}) =>
    client.post('/mail/drafts', { to: [], cc: [], bcc: [], subject, body: '', ...more })
  const event = (title) =>
    min.post('/company/events', {
      kind: 'meeting',
      title: `${title} ${mark}`,
      startsAt: '2031-05-12T01:00:00.000Z',
      endsAt: '2031-05-12T02:00:00.000Z',
      audienceTeamIds: ['product'],
      timeZone: 'Asia/Seoul',
    })
  const rename = (client, target, title) =>
    client.request('PATCH', '/company/events/' + target.id, { title }, 200, at(target))
  const group = (name, status = 201) => min.post('/admin/groups', { name: `${name} ${mark}` }, status)
  const approval = (client, title) => client.post('/approvals', { title: `${title} ${mark}`, body: '' })
  const phone = (client, workPhone) => client.request('PUT', '/me/phone', { workPhone })
  const members = await fixture(origin, (db) =>
    db.query(
      "SELECT account_id,id FROM members WHERE tenant_id='sand' AND account_id IN ('min','yun','sol')",
    ),
  )
  const ids = Object.fromEntries(members.rows.map((row) => [row.account_id, row.id]))
  const { workPhone = null } = await min.get('/members/' + ids.yun)
  const [busy, free] = [await event('붙잡힌 일정'), await event('다른 일정')]
  const [held, other] = [await group('붙잡힌 그룹'), await group('다른 그룹')]
  const crowd = await min.post('/rooms', { kind: 'group', otherMemberIds: [ids.yun, ids.sol] }, 201)
  const draft = await mail(min, '먼저 쓴 메일 ' + mark, { to: [{ address: 'yun@sand.mingle.test' }] })

  await fixture(origin, async (db) => {
    const holding = async (lock, params, work) => {
      await db.query('BEGIN')
      await db.query(lock, params)
      let late
      try {
        late = await work()
      } finally {
        await db.query('ROLLBACK')
      }
      await late.done
    }
    const waits = async (name, start) => {
      let done = false
      const late = start().then(() => (done = true))
      late.catch(() => {})
      await pause(300)
      assert.equal(done, false, name + ' did not wait for a change of the same thing')
      return { done: late }
    }
    const turn = 'SELECT pg_advisory_xact_lock(hashtextextended($1,0))'
    await holding(turn, [`own:${ids.min}:sand`], async () => {
      await quick('a colleague’s mail', () => mail(yun, '다른 사람 메일'))
      await quick('a colleague’s approval', () => approval(yun, '다른 사람 결재'))
      await quick('a colleague’s phone', () => phone(yun, '02-0000-0000'))
      await quick('a colleague’s file', () =>
        attach(yun, { parentType: 'messageDraft', roomId: room.id, clientMessageId: randomUUID() }),
      )
      await quick('my message', () => send(min, room))
      await quick('my event', () => event('내 일정'))
      await quick('a group', () => group('무관한 그룹'))
      return waits('my own mail', () => mail(min, '기다리는 메일'))
    })
    await holding('SELECT 1 FROM company_events WHERE id=$1 FOR NO KEY UPDATE', [busy.id], async () => {
      await quick('another event', () => rename(min, free, '고친 일정'))
      await quick('my mail', () => mail(min, '일정과 무관'))
      return waits('the same event', () => rename(min, busy, '함께 고친 일정'))
    })
    const describe = (target) =>
      min.request('PATCH', '/admin/groups/' + target.id, { description: '설명' }, 200, at(target))
    await holding('SELECT 1 FROM member_groups WHERE id=$1 FOR NO KEY UPDATE', [held.id], async () => {
      await quick('another group', () => describe(other))
      return waits('the same group', () => describe(held))
    })
    await holding('SELECT 1 FROM rooms WHERE id=$1 FOR NO KEY UPDATE', [crowd.id], async () => {
      await quick('another room', () => send(yun, room))
      await quick('a new room', () =>
        yun.post('/rooms', { kind: 'group', otherMemberIds: [ids.min, ids.sol] }, 201),
      )
      return waits('the same room', () =>
        min.request('PATCH', '/rooms/' + crowd.id, { name: '이름 ' + mark, nameVersion: crowd.nameVersion }),
      )
    })

    // A colleague's device is just signing out, or its settings are being saved. Telling them goes on without it.
    const device = randomUUID()
    const row = ['sand', ids.yun, device]
    const types = '{direct,group,mention,calendar,mail}'
    await db.query(
      "INSERT INTO notification_preferences VALUES($1,$2,'{}') ON CONFLICT DO NOTHING",
      row.slice(0, 2),
    )
    await db.query(
      "INSERT INTO notification_devices(tenant_id,member_id,device_id,options,enabled_types) VALUES($1,$2,$3,'{}',$4)",
      [...row, types],
    )
    await db.query(
      `INSERT INTO push_subscriptions(tenant_id,member_id,device_id,session_digest,registration)
       SELECT $1,$2,$3,digest,'{}' FROM sessions WHERE member_id=$2 LIMIT 1`,
      row,
    )
    const pushes = () => db.query('SELECT 1 FROM push_deliveries WHERE device_id=$1', [device])
    await send(min, room)
    assert.equal((await pushes()).rowCount, 1)
    await db.query('BEGIN')
    await db.query('DELETE FROM push_subscriptions WHERE device_id=$1', [device])
    await quick('a message', () => send(min, room))
    await quick('a team event', () =>
      min.post('/teams/product/events', {
        title: '팀 일정 ' + mark,
        startsAt: '2031-05-12T01:00:00.000Z',
        endsAt: '2031-05-12T02:00:00.000Z',
        timeZone: 'Asia/Seoul',
      }),
    )
    await db.query('COMMIT')
    assert.equal((await pushes()).rowCount, 0)
    await db.query('DELETE FROM notification_devices WHERE device_id=$1', [device])

    // Whoever is first on a sent mail wins: it is either delivered or taken back.
    const path = '/mail/drafts/' + draft.id
    await min.request('POST', path + '/send', undefined, 204, at(draft))
    await db.query('BEGIN')
    const { rowCount } = await db.query(
      "UPDATE mail_messages SET state='sent',due_at=NULL WHERE state='queued' AND subject=$1",
      ['먼저 쓴 메일 ' + mark],
    )
    assert.equal(rowCount, 1)
    let answered = false
    const cancel = min.request('POST', path + '/cancel', undefined, 409).then((code) => {
      answered = true
      return code
    })
    await pause(300)
    assert.equal(answered, false, 'a mail was taken back while it was delivered')
    await db.query('COMMIT')
    assert.equal(await cancel, 'MAIL_DELIVERED')
  })

  // The same name or the same pair of people at once.
  const names = await all(4, async () => group('같은 이름', [201, 409]))
  assert.equal(names.filter((made) => made?.id).length, 1)
  assert.ok(names.filter((made) => !made?.id).every((code) => code === 'GROUP_EXISTS'))
  const sol = api(origin)
  await sol.login('sol', keys.sol, 'sand')
  const pairs = await all(6, (i) =>
    (i % 2 ? yun : sol).post(
      '/rooms',
      { kind: 'direct', otherMemberIds: [i % 2 ? ids.sol : ids.yun] },
      [200, 201],
    ),
  )
  assert.equal(new Set(pairs.map(({ id }) => id)).size, 1)
  // Everybody invites the same colleague, and others write meanwhile.
  const trio = await min.post('/rooms', { kind: 'group', otherMemberIds: [ids.yun, ids.sol] }, 201)
  await sol.request('DELETE', `/rooms/${trio.id}/membership`, undefined, 204)
  await Promise.all([
    ...[min, yun, min, yun].map((c) =>
      c.post(`/rooms/${trio.id}/members`, { memberIds: [ids.sol] }, [200, 201]),
    ),
    ...[min, yun].map((c) => send(c, trio)),
  ])
  const said = (await min.get(`/rooms/${trio.id}/messages?limit=20`)).items
  assert.equal(said.filter(({ system }) => system?.kind === 'invite').length, 1)

  // Files added to a message while it is edited.
  const message = await send(min, room)
  await Promise.all([
    ...Array.from({ length: 4 }, (_, i) =>
      attach(min, { parentType: 'message', parentId: message.id }, `추가 ${i}.txt`),
    ),
    ...Array.from({ length: 4 }, (_, i) =>
      min.patch(`/rooms/${room.id}/messages/${message.id}`, { body: '고침 ' + i }),
    ),
  ])

  // While the file waits for the room it holds nothing that an edit of the message needs next.
  await fixture(origin, async (db) => {
    await db.query('BEGIN')
    await db.query("SELECT 1 FROM rooms WHERE tenant_id='sand' AND id=$1 FOR NO KEY UPDATE", [room.id])
    let added = false
    const adding = attach(min, { parentType: 'message', parentId: message.id }, '기다린 파일.txt').then(
      () => (added = true),
    )
    try {
      await pause(500)
      assert.equal(added, false, 'a file passed another change of the room')
      await db.query("SELECT 1 FROM messages WHERE tenant_id='sand' AND id=$1 FOR UPDATE NOWAIT", [
        message.id,
      ])
    } finally {
      await db.query('ROLLBACK')
    }
    await adding
  })

  // My own saves at once: two tabs with one draft, and files up to the limit.
  const mine = await mail(min, '두 탭 ' + mark)
  const saves = await all(3, (i) =>
    min.request(
      'PUT',
      '/mail/drafts/' + mine.id,
      { to: [], cc: [], bcc: [], subject: '탭 ' + i, body: '' },
      [200, 412],
      at(mine),
    ),
  )
  assert.equal(saves.filter((saved) => saved?.id).length, 1)
  await emptiedTogether(origin, { min, yun }, mail, mark)
  // What later tests also look at.
  await phone(yun, workPhone)
  await fixture(origin, (db) => db.query('DELETE FROM member_groups WHERE name LIKE $1', ['%' + mark]))
}
// People who have the same mail, or mails with the same stored file, delete them at the same moment. The last
// one takes the mail and the file along.
async function emptiedTogether(origin, clients, mail, mark) {
  for (let round = 0; round < 6; round++) {
    const subject = `함께 지울 메일 ${round} ${mark}`
    const draft = await mail(clients.min, subject, { to: [{ address: 'yun@sand.mingle.test' }] })
    await attachMail(clients.min, draft, '함께.txt')
    // Sent and delivered, without waiting for the time to take it back.
    await fixture(origin, async (db) => {
      const { rows } = await db.query(
        `UPDATE mail_messages SET state='sent' WHERE subject=$1 AND state='draft' RETURNING id`,
        [subject],
      )
      await db.query("UPDATE mail_entries SET folder='sent' WHERE message_id=$1", [rows[0].id])
      await db.query(
        `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder)
         SELECT 'sand',id,$1,'received','inbox' FROM members WHERE tenant_id='sand' AND account_id='yun'`,
        [rows[0].id],
      )
    })
    const find = async (client, folder) =>
      (await client.get('/mail?folder=' + folder)).items.find((item) => item.subject === subject).id
    // Yun passes it on, so another mail names the same file.
    const received = await find(clients.yun, 'inbox')
    const passed = await mail(clients.yun, '전달 ' + subject, { filesFrom: received })
    const { rows } = await fixture(origin, (db) =>
      db.query(
        'SELECT DISTINCT object_id FROM mail_files f JOIN mail_messages m ON m.id=f.message_id WHERE m.subject=$1',
        [subject],
      ),
    )
    const file = stored(rows[0].object_id)
    assert.ok(existsSync(file))
    const trash = (client, chosen) =>
      client.request('POST', '/mail/changes', { ids: chosen, action: 'trash' }, 204)
    await trash(clients.min, [await find(clients.min, 'sent')])
    await trash(clients.yun, [received, passed.id])
    await Promise.all(
      Object.values(clients).map((client) => client.request('DELETE', '/mail/trash', undefined, 204)),
    )
    const left = await fixture(origin, (db) =>
      db.query('SELECT 1 FROM mail_messages WHERE subject LIKE $1', ['%' + subject]),
    )
    assert.equal(left.rowCount, 0, 'a mail nobody has any more was kept')
    for (let i = 0; existsSync(file) && i < 20; i++) await pause(100)
    assert.ok(!existsSync(file), 'a file nobody has any more was kept')
  }
}
