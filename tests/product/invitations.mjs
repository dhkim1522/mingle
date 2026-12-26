import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { draft } from './boundaries.mjs'
import { fixture } from './managed-login.mjs'

// Invited participants start at the invitation notice. Every read path is
// filtered on the server, and another company can neither be offered nor added.
export async function invitations(origin, keys) {
  const min = api(origin),
    yun = api(origin),
    sol = api(origin),
    jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await sol.login('sol', keys.sol, 'sand')
  const [{ membershipId: moonId }] = await jin.login('jin', keys.jin, 'moon')
  const people = (await min.get('/members')).items
  const id = (name) => people.find((m) => m.displayName === name).id
  const [minId, yunId, solId] = ['김하늘', '이윤서', '박솔'].map(id)
  assert.ok(!people.some((m) => m.id === moonId))

  // A two-person group with history, built directly so a colleague is left to invite.
  const roomId = randomUUID()
  await fixture(origin, async (db) => {
    await db.query("INSERT INTO rooms (tenant_id,id,kind,name) VALUES ('sand',$1,'group','초대 점검')", [
      roomId,
    ])
    await db.query(
      "INSERT INTO room_members (tenant_id,room_id,member_id) VALUES ('sand',$1,$2),('sand',$1,$3)",
      [roomId, minId, yunId],
    )
  })
  const path = '/rooms/' + roomId + '/messages'
  const token = 'INVITE_' + randomUUID()
  const code = randomUUID()
  const file = await min.post('/attachments', draft(roomId, code, '이전 첨부 ' + token, '이전.txt'))
  assert.equal(file.state, 'clean')
  const before = await min.post(path, {
    clientMessageId: code,
    body: token + ' 이전',
    attachmentIds: [file.id],
  })
  // A reply posted before the invitation stays hidden along with its quote.
  const earlyReply = await yun.post(path, {
    clientMessageId: randomUUID(),
    body: token + ' 이전 답장',
    replyToSeq: before.seq,
  })

  // Another company's person, an unknown ID and a non-participant are refused without changes.
  const members = '/rooms/' + roomId + '/members'
  await yun.post(members, { memberIds: [moonId] }, 404)
  await yun.post(members, { memberIds: [solId, moonId] }, 404)
  await jin.post(members, { memberIds: [solId] }, 404)
  await sol.post(members, { memberIds: [solId] }, 404)
  await yun.post(members, { memberIds: [] }, 422)
  const room = async (client) => (await client.get('/rooms')).items.find((r) => r.id === roomId)
  assert.deepEqual((await room(min)).memberIds, [minId, yunId].sort())
  assert.equal((await room(min)).lastSeq, earlyReply.seq)

  // Any participant may invite. The same request key returns the first result.
  const key = { 'Idempotency-Key': randomUUID() }
  const invited = await yun.post(members, { memberIds: [solId] }, 200, key)
  assert.deepEqual(await yun.post(members, { memberIds: [solId] }, 200, key), invited)
  assert.deepEqual(invited.memberIds, [minId, yunId, solId].sort())
  assert.deepEqual(invited.newMemberIds, [solId])
  assert.equal(invited.lastSeq, earlyReply.seq + 1)
  assert.equal(invited.joinedAt, undefined)
  // A second invitation of the same colleague adds nothing.
  assert.equal((await min.post(members, { memberIds: [solId] }, 200)).lastSeq, invited.lastSeq)

  const mine = await room(sol)
  assert.ok(Date.parse(mine.joinedAt) <= Date.now())
  assert.equal(mine.preview.excerpt, '이윤서님이 박솔님을 초대했어요')
  // Notice lines, the invitation included, are not counted as unread messages.
  assert.equal(mine.unreadCount, 0)
  const history = (await sol.get(path + '?afterSeq=0')).items
  assert.equal(history.length, 1)
  assert.ok(!history.some((m) => m.id === earlyReply.id))
  const [notice] = history
  assert.deepEqual(notice.system, { kind: 'invite', actorId: yunId, memberIds: [solId] })
  assert.equal(notice.body, '이윤서님이 박솔님을 초대했어요')
  // Earlier messages, attachments, task sources and quotes stay closed.
  await sol.get('/attachments/' + file.id + '/content', 404)
  await sol.get('/attachments/' + file.id, 404)
  assert.deepEqual(await sol.post('/messages/search', { keyword: token }, 200), {
    items: [],
    nextCursor: null,
  })
  assert.equal((await min.post('/messages/search', { keyword: token }, 200)).items.length, 2)
  // The count per conversation must not reveal earlier messages either.
  const byRoom = async (client) =>
    (await client.post('/messages/search/rooms', { keyword: token }, 200)).items
  assert.deepEqual(await byRoom(sol), [])
  assert.deepEqual(
    (await byRoom(min)).map((line) => line.count),
    [2],
  )
  await sol.post(path, { clientMessageId: randomUUID(), body: '인용', replyToSeq: before.seq }, 404)
  await sol.post(
    '/teams/design/tasks',
    { title: '원문', sourceMessageId: before.id, confirmedTeamId: 'design' },
    404,
  )
  const quoted = await min.post(path, {
    clientMessageId: randomUUID(),
    body: '이전 글 답장',
    replyToSeq: before.seq,
  })
  assert.equal(quoted.replyTo.seq, before.seq)
  // A reply posted after joining shows its quote preview: sender, opening text
  // and an attachment count. The source, its files and search stay closed.
  const newcomer = async () => (await sol.get(path + '?afterSeq=0')).items.find((m) => m.seq === quoted.seq)
  const seen = await newcomer()
  assert.deepEqual(seen.replyTo, {
    seq: before.seq,
    senderId: minId,
    excerpt: token + ' 이전',
    attachmentCount: 1,
  })
  assert.equal(seen.replyBeforeJoin, true)
  assert.ok(!(await sol.get(path + '?afterSeq=' + (before.seq - 1))).items.some((m) => m.seq === before.seq))
  await sol.get('/attachments/' + file.id + '/content', 404)
  assert.deepEqual((await sol.post('/messages/search', { keyword: token }, 200)).items, [])
  await sol.post(path, { clientMessageId: randomUUID(), body: '없는 원문', replyToSeq: 9999 }, 404)
  const regular = (await min.get(path + '?afterSeq=0')).items.find((m) => m.seq === quoted.seq)
  assert.equal(regular.replyBeforeJoin, undefined)
  assert.equal(regular.replyTo.attachmentCount, undefined)
  // The preview follows the source's edits and disappears with it.
  const source = path + '/' + before.id
  await min.request('PATCH', source, { body: token + ' 고친 이전' }, 200)
  assert.equal((await newcomer()).replyTo.excerpt, token + ' 고친 이전')
  await min.request('DELETE', source, undefined, 204)
  const gone = await newcomer()
  assert.equal(gone.replyTo, null)
  assert.equal(gone.replyBeforeJoin, true)

  // Notices are not searchable, quotable, deletable or task sources.
  assert.deepEqual((await min.post('/messages/search', { keyword: '박솔님을 초대' }, 200)).items, [])
  assert.deepEqual((await min.post('/messages/search/rooms', { keyword: '박솔님을 초대' }, 200)).items, [])
  await min.post(path, { clientMessageId: randomUUID(), body: '안내 답장', replyToSeq: notice.seq }, 404)
  await yun.request('DELETE', path + '/' + notice.id, undefined, 403)
  await yun.post(
    '/teams/product/tasks',
    { title: '안내', sourceMessageId: notice.id, confirmedTeamId: 'product' },
    404,
  )
  // Another company still cannot see the room.
  assert.equal(await room(jin), undefined)
  await jin.get(path, 404)

  // In a direct room the history stays with two people and a new group starts.
  const direct =
    (await min.get('/rooms')).items.find((r) => r.kind === 'direct' && r.memberIds.includes(yunId)) ??
    (await min.post('/rooms', { kind: 'direct', otherMemberIds: [yunId] }))
  await min.post('/rooms/' + direct.id + '/messages', { clientMessageId: randomUUID(), body: '둘만의 대화' })
  await min.post('/rooms/' + direct.id + '/members', { memberIds: [yunId] }, 422)
  await min.post('/rooms/' + direct.id + '/members', { memberIds: [moonId] }, 404)
  const group = await min.post('/rooms/' + direct.id + '/members', { memberIds: [solId] }, 201)
  assert.notEqual(group.id, direct.id)
  assert.equal(group.kind, 'group')
  assert.deepEqual(group.memberIds, [minId, yunId, solId].sort())
  // The new group has no name: each person sees the others, as an unnamed new group does.
  assert.equal(group.named, false)
  assert.equal(group.name, '박솔, 이윤서')
  assert.equal((await sol.get('/rooms')).items.find((r) => r.id === group.id).name, '김하늘, 이윤서')
  assert.equal(group.lastSeq, 1)
  assert.equal(group.newMemberIds, undefined)
  assert.deepEqual(
    (await min.get('/rooms')).items.find((r) => r.id === direct.id).memberIds,
    direct.memberIds,
  )
  await sol.get('/rooms/' + direct.id + '/messages', 404)
  const start = (await sol.get('/rooms/' + group.id + '/messages')).items
  assert.deepEqual(
    start.map((m) => m.body),
    ['김하늘님이 박솔님을 초대했어요'],
  )

  // Invitees follow the directory: no account before its first sign-in and no
  // departed member. A departed partner stays in the old direct room only.
  const tag = `inv-${randomUUID().slice(0, 8)}`
  const ids = await fixture(origin, async (db) => {
    // Accounts and members reference each other with deferred keys.
    await db.query('BEGIN')
    await db.query(
      `INSERT INTO accounts(id,email,display_name,password_hash,surface,company_id,temporary_until)
       SELECT $1||'-'||k,$1||'-'||k||'@sand.mingle.test','초대 '||k,password_hash,'app','sand',
              CASE k WHEN 'temp' THEN now()+interval '24 hours' END
       FROM accounts,unnest(ARRAY['temp','left']) k WHERE id='yun'`,
      [tag],
    )
    const made = await db.query(
      `INSERT INTO members(tenant_id,account_id,display_name,status,roles)
       SELECT 'sand',id,display_name,CASE WHEN id LIKE '%-left' THEN 'departed' ELSE 'active' END,
              '{"admin":false,"hrAll":false,"hrTeamIds":[],"leadTeamIds":[]}'::jsonb
       FROM accounts WHERE starts_with(id,$1||'-') RETURNING account_id,id`,
      [tag],
    )
    const by = Object.fromEntries(made.rows.map((r) => [r.account_id.slice(tag.length + 1), r.id]))
    const [low, high] = [minId, by.left].sort()
    const room = await db.query(
      `INSERT INTO rooms (tenant_id,kind,low_id,high_id) VALUES ('sand','direct',$1,$2) RETURNING id`,
      [low, high],
    )
    await db.query(
      `INSERT INTO room_members (tenant_id,room_id,member_id) VALUES ('sand',$1,$2),('sand',$1,$3)`,
      [room.rows[0].id, minId, by.left],
    )
    await db.query('COMMIT')
    return { ...by, room: room.rows[0].id }
  })
  const count = (await room(min)).memberIds.length
  await min.post(members, { memberIds: [ids.temp] }, 404)
  await min.post(members, { memberIds: [ids.left] }, 404)
  assert.equal((await room(min)).memberIds.length, count)
  // With the partner gone, inviting one colleague opens the direct room with
  // them, the existing one when there is one, and leaves no notice.
  const pair = (r) => r.kind === 'direct' && r.memberIds.includes(solId)
  const known = (await min.get('/rooms')).items.find(pair)
  const left = `/rooms/${ids.room}/members`
  const retry = { 'Idempotency-Key': randomUUID() }
  const opened = await min.post(left, { memberIds: [solId] }, known ? 200 : 201, retry)
  assert.deepEqual(await min.post(left, { memberIds: [solId] }, known ? 200 : 201, retry), opened)
  assert.equal(opened.kind, 'direct')
  assert.deepEqual(opened.memberIds, [minId, solId].sort())
  if (known) assert.equal(opened.id, known.id)
  const again = await min.post(left, { memberIds: [solId] }, 200)
  assert.equal(again.id, opened.id)
  assert.equal(again.lastSeq, opened.lastSeq)
  assert.equal((await min.post('/rooms', { kind: 'direct', otherMemberIds: [solId] }, 200)).id, opened.id)
  const said = (await min.get(`/rooms/${opened.id}/messages?afterSeq=0`)).items
  assert.ok(!said.some((m) => m.system))
  assert.equal((await min.get('/rooms')).items.filter(pair).length, 1)
}
