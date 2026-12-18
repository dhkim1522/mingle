import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// Forwarding copies only visible text, as the forwarder's own message, and stays in one company.
export async function messageForwards(origin, keys) {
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
  // A two-person group, built directly so a colleague is left to invite.
  const room = { id: randomUUID() }
  await fixture(origin, async (db) => {
    await db.query("INSERT INTO rooms (tenant_id,id,kind,name) VALUES ('sand',$1,'group','전달 확인')", [
      room.id,
    ])
    await db.query(
      "INSERT INTO room_members (tenant_id,room_id,member_id) VALUES ('sand',$1,$2),('sand',$1,$3)",
      [room.id, minId, yunId],
    )
  })
  const messages = `/rooms/${room.id}/messages`
  const send = (who, body) => who.post(messages, { clientMessageId: randomUUID(), body })
  const first = await send(yun, '모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?')
  const second = await send(min, '좋아요. 제가 메일 제목도 서비스 이름으로 시작하게 바꿀게요.')

  // System lines are not forwarded. A member invited later cannot forward earlier messages.
  await min.post(`/rooms/${room.id}/members`, { memberIds: [solId] }, 200)
  const line = (await min.get(`${messages}?afterSeq=${second.seq}`)).items[0]
  assert.equal(line.system?.kind, 'invite')
  await min.post(`${messages}/${line.id}/forwards`, { roomIds: [room.id], memberIds: [] }, 422)
  await sol.post(`${messages}/${first.id}/forwards`, { roomIds: [], memberIds: [minId] }, 404)

  // Forwarding copies the text only, as the forwarder's own message.
  const target = await min.post('/rooms', {
    kind: 'group',
    name: '전달 받는 방 ' + randomUUID().slice(0, 6),
    otherMemberIds: [yunId, solId],
  })
  const targetBefore = (await min.get('/rooms')).items.find((r) => r.id === target.id).lastSeq
  // A forward calls nobody by name, so it follows the room's own alert setting.
  await sol.request('PUT', `/rooms/${target.id}/preferences`, { pinned: false, alerts: 'mentions' })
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
  assert.ok(!(await sol.get('/notifications')).items.some((n) => n.targetId === copy[0].id))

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
}
