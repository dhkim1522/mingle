import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// Room notices and forwarding: any member pins, only the setter takes it down,
// later members read the notice text only, and forwarding stays in one company.
export async function messageNotices(origin, keys) {
  const min = api(origin),
    yun = api(origin),
    sol = api(origin),
    jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await sol.login('sol', keys.sol, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  const people = (await min.get('/members')).items
  const idOf = (name) => people.find((m) => m.displayName === name).id
  const [minId, yunId, solId] = ['김하늘', '이윤서', '박솔'].map(idOf)
  const jinId = (await jin.get('/members')).items.find((m) => m.displayName !== '김하늘')?.id ?? randomUUID()
  const room = await min.post('/rooms', {
    kind: 'group',
    name: '공지 확인 ' + randomUUID().slice(0, 6),
    otherMemberIds: [yunId, solId],
  })
  const messages = `/rooms/${room.id}/messages`
  const send = (who, body) => who.post(messages, { clientMessageId: randomUUID(), body })
  const listRoom = async (who = min) => (await who.get('/rooms')).items.find((r) => r.id === room.id)
  const notice = `/rooms/${room.id}/notice`
  const first = await send(yun, '모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?')
  const second = await send(min, '좋아요. 제가 메일 제목도 서비스 이름으로 시작하게 바꿀게요.')
  assert.equal((await listRoom()).notice, null)

  // Anyone in the room pins a message. A system line follows in the same sequence.
  const pinned = await min.request('PUT', notice, { messageId: first.id })
  assert.equal(pinned.notice.seq, first.seq)
  assert.equal(pinned.notice.setBy, minId)
  assert.equal(pinned.notice.senderId, yunId)
  assert.equal(pinned.notice.body, first.body)
  assert.equal(pinned.notice.reachable, true)
  assert.equal(pinned.lastSeq, second.seq + 1)
  const line = (await min.get(`${messages}?afterSeq=${second.seq}`)).items[0]
  assert.deepEqual(line.system, { kind: 'notice', actorId: minId })
  assert.equal((await min.request('PUT', notice, { messageId: first.id })).lastSeq, pinned.lastSeq)
  // System lines cannot be pinned, edited, deleted, replied to, forwarded or searched.
  await min.request('PUT', notice, { messageId: line.id }, 422)
  await min.request('PATCH', `${messages}/${line.id}`, { body: '바꾼 안내' }, 404)
  await min.request('DELETE', `${messages}/${line.id}`, undefined, 403)
  await min.post(messages, { clientMessageId: randomUUID(), body: '답장', replyToSeq: line.seq }, 404)
  await min.post(`${messages}/${line.id}/forwards`, { roomIds: [room.id], memberIds: [] }, 422)
  assert.equal((await min.post('/messages/search', { keyword: '공지를 등록' }, 200)).items.length, 0)
  // Another company cannot see or change it.
  await jin.request('PUT', notice, { messageId: first.id }, 404)
  await jin.request('DELETE', `${notice}?seq=${first.seq}`, undefined, 404)
  assert.equal(
    (await jin.get('/rooms')).items.some((r) => r.id === room.id),
    false,
  )

  // A new notice replaces the old one. Only its setter can take it down.
  const replaced = await yun.request('PUT', notice, { messageId: second.id })
  assert.equal(replaced.notice.seq, second.seq)
  assert.equal(replaced.notice.setBy, yunId)
  assert.equal(await min.request('DELETE', `${notice}?seq=${second.seq}`, undefined, 403), 'FORBIDDEN')
  assert.equal((await yun.request('DELETE', `${notice}?seq=${first.seq}`)).notice.seq, second.seq)
  const key = { 'Idempotency-Key': randomUUID() }
  assert.equal((await yun.request('DELETE', `${notice}?seq=${second.seq}`, undefined, 200, key)).notice, null)
  assert.equal((await yun.request('DELETE', `${notice}?seq=${second.seq}`, undefined, 200, key)).notice, null)
  assert.equal((await listRoom()).notice, null)
  assert.equal(
    (await min.get(`${messages}?afterSeq=${second.seq}`)).items.filter((m) => m.seq > second.seq && !m.system)
      .length,
    0,
  )

  // Edits show in the notice. A member who joined later reads only the notice text.
  await min.request('PUT', notice, { messageId: first.id })
  const fixed = await yun.request('PATCH', `${messages}/${first.id}`, {
    body: '체험 신청부터 메일 확인까지 다시 테스트해요.',
  })
  const edited = (await listRoom()).notice
  assert.equal(edited.body, fixed.body)
  assert.equal(edited.editedAt, fixed.editedAt)
  const last = (await listRoom()).lastSeq
  await fixture(origin, (db) =>
    db.query(
      "UPDATE room_members SET first_seq=$3,read_seq=$3-1 WHERE tenant_id='sand' AND room_id=$1 AND member_id=$2",
      [room.id, solId, last + 1],
    ),
  )
  const late = (await listRoom(sol)).notice
  assert.equal(late.body, fixed.body)
  assert.equal(late.reachable, false)
  assert.equal((await sol.get(messages)).items.length, 0)
  await sol.request('PUT', notice, { messageId: first.id }, 404)
  await sol.post(`${messages}/${first.id}/forwards`, { roomIds: [], memberIds: [minId] }, 404)

  // Forwarding copies the text only, as the forwarder's own message.
  const target = await min.post('/rooms', {
    kind: 'group',
    name: '전달 받는 방 ' + randomUUID().slice(0, 6),
    otherMemberIds: [yunId, solId],
  })
  const targetBefore = (await min.get('/rooms')).items.find((r) => r.id === target.id).lastSeq
  const forwardPath = `${messages}/${second.id}/forwards`
  const same = { 'Idempotency-Key': randomUUID() }
  const result = await min.post(forwardPath, { roomIds: [target.id], memberIds: [yunId] }, 201, same)
  assert.equal(result.roomIds.length, 2)
  assert.ok(result.roomIds.includes(target.id))
  assert.deepEqual(
    await min.post(forwardPath, { roomIds: [target.id], memberIds: [yunId] }, 201, same),
    result,
  )
  await min.post(forwardPath, { roomIds: [room.id], memberIds: [] }, 409, same)
  const copy = (await yun.get(`/rooms/${target.id}/messages?afterSeq=${targetBefore}`)).items
  assert.equal(copy.length, 1)
  assert.equal(copy[0].forwarded, true)
  assert.equal(copy[0].senderId, minId)
  assert.equal(copy[0].body, second.body)
  assert.equal(copy[0].replyTo, undefined)
  const directId = result.roomIds.find((id) => id !== target.id)
  const direct = (await yun.get('/rooms')).items.find((r) => r.id === directId)
  assert.equal(direct.kind, 'direct')
  assert.deepEqual([...direct.memberIds].sort(), [minId, yunId].sort())
  const note = (await yun.get('/notifications')).items.find((n) => n.targetId === copy[0].id)
  assert.ok(note)

  // Forwards in opposite directions at once both finish: rooms are locked in one order.
  const back = await min.post(`/rooms/${target.id}/messages`, {
    clientMessageId: randomUUID(),
    body: '반대 방향',
  })
  const crossed = await Promise.all(
    Array.from({ length: 4 }, (_, n) =>
      n % 2
        ? min.post(
            `/rooms/${target.id}/messages/${back.id}/forwards`,
            { roomIds: [room.id], memberIds: [] },
            201,
          )
        : min.post(forwardPath, { roomIds: [target.id], memberIds: [] }, 201),
    ),
  )
  assert.equal(new Set(crossed.map((r) => r.id)).size, 4)

  // Colleagues are handled together: an existing and a new direct room at once, in any order.
  const directs = async () =>
    (await min.get('/rooms')).items.filter((r) => r.kind === 'direct').map((r) => r.id)
  const beforeDirects = await directs()
  const both = await min.post(forwardPath, { roomIds: [], memberIds: [solId, yunId] }, 201)
  assert.equal(both.roomIds.length, 2)
  assert.ok(both.roomIds.includes(directId))
  const solDirect = both.roomIds.find((id) => id !== directId)
  const solRoom = (await sol.get('/rooms')).items.find((r) => r.id === solDirect)
  assert.deepEqual([...solRoom.memberIds].sort(), [minId, solId].sort())
  const solItems = (await sol.get(`/rooms/${solDirect}/messages`)).items
  assert.ok(solItems.some((m) => m.forwarded && m.body === second.body && m.senderId === minId))
  assert.ok(beforeDirects.includes(directId))
  await min.post(forwardPath, { roomIds: [], memberIds: [yunId, yunId] }, 422)
  const reversed = await Promise.all([
    min.post(forwardPath, { roomIds: [], memberIds: [yunId, solId] }, 201),
    min.post(forwardPath, { roomIds: [], memberIds: [solId, yunId] }, 201),
  ])
  for (const r of reversed) assert.deepEqual([...r.roomIds].sort(), [...both.roomIds].sort())

  // Other companies, rooms the forwarder is not in and attachments are refused; nothing is sent.
  const afterSeq = (await min.get('/rooms')).items.find((r) => r.id === target.id).lastSeq
  const moonRoom = (await jin.get('/rooms')).items[0]
  for (const body of [
    { roomIds: [target.id, moonRoom?.id ?? randomUUID()], memberIds: [] },
    { roomIds: [target.id], memberIds: [jinId] },
    { roomIds: [target.id], memberIds: [minId] },
    { roomIds: [], memberIds: [] },
  ])
    await min.post(forwardPath, body, [404, 422])
  await jin.post(forwardPath, { roomIds: [], memberIds: [jinId] }, 404)
  const attached = await send(yun, '첨부파일 1개')
  await fixture(origin, (db) =>
    db.query("UPDATE messages SET file_ids=ARRAY['forward-check'] WHERE tenant_id='sand' AND id=$1", [
      attached.id,
    ]),
  )
  await yun.post(`${messages}/${attached.id}/forwards`, { roomIds: [target.id], memberIds: [] }, 422)
  assert.equal((await min.get('/rooms')).items.find((r) => r.id === target.id).lastSeq, afterSeq)

  // Deleting the original clears the notice.
  await yun.request('DELETE', `${messages}/${first.id}`, undefined, 204)
  assert.equal((await listRoom()).notice, null)
  assert.equal((await listRoom(sol)).notice, null)
}
