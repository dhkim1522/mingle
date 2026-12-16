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

  // Another company's person, an unknown ID and a non-participant are refused without changes.
  const members = '/rooms/' + roomId + '/members'
  await yun.post(members, { memberIds: [moonId] }, 404)
  await yun.post(members, { memberIds: [solId, moonId] }, 404)
  await jin.post(members, { memberIds: [solId] }, 404)
  await sol.post(members, { memberIds: [solId] }, 404)
  await yun.post(members, { memberIds: [] }, 422)
  const room = async (client) => (await client.get('/rooms')).items.find((r) => r.id === roomId)
  assert.deepEqual((await room(min)).memberIds, [minId, yunId].sort())
  assert.equal((await room(min)).lastSeq, before.seq)

  // Any participant may invite. The same request key returns the first result.
  const key = { 'Idempotency-Key': randomUUID() }
  const invited = await yun.post(members, { memberIds: [solId] }, 200, key)
  assert.deepEqual(await yun.post(members, { memberIds: [solId] }, 200, key), invited)
  assert.deepEqual(invited.memberIds, [minId, yunId, solId].sort())
  assert.deepEqual(invited.newMemberIds, [solId])
  assert.equal(invited.lastSeq, before.seq + 1)
  assert.equal(invited.joinedAt, undefined)
  // A second invitation of the same colleague adds nothing.
  assert.equal((await min.post(members, { memberIds: [solId] }, 200)).lastSeq, invited.lastSeq)

  const mine = await room(sol)
  assert.ok(Date.parse(mine.joinedAt) <= Date.now())
  assert.equal(mine.preview.excerpt, '이윤서님이 박솔님을 초대했어요')
  assert.equal(mine.unreadCount, 1)
  const history = (await sol.get(path + '?afterSeq=0')).items
  assert.equal(history.length, 1)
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
  assert.equal((await min.post('/messages/search', { keyword: token }, 200)).items.length, 1)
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
  const seen = (await sol.get(path + '?afterSeq=0')).items.find((m) => m.seq === quoted.seq)
  assert.equal(seen.replyTo, null)
  assert.equal(seen.replyBeforeJoin, true)
  assert.equal(
    (await min.get(path + '?afterSeq=0')).items.find((m) => m.seq === quoted.seq).replyBeforeJoin,
    undefined,
  )

  // Notices are not searchable, quotable, deletable or task sources.
  assert.deepEqual((await min.post('/messages/search', { keyword: '박솔님을 초대' }, 200)).items, [])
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
}
