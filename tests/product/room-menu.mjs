import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// Unnamed groups, renaming with a name version, personal pin and alert settings,
// and leaving. Another company and non-participants change nothing.
export async function roomMenu(origin, keys) {
  const min = api(origin),
    yun = api(origin),
    sol = api(origin),
    jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await sol.login('sol', keys.sol, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  const people = (await min.get('/members')).items
  const id = (name) => people.find((m) => m.displayName === name).id
  const [minId, yunId, solId] = ['김하늘', '이윤서', '박솔'].map(id)
  const room = async (client, roomId) => (await client.get('/rooms')).items.find((r) => r.id === roomId)
  const send = (client, roomId, body) =>
    client.post('/rooms/' + roomId + '/messages', { clientMessageId: randomUUID(), body })
  const notices = (memberId, messageId) =>
    fixture(origin, async (db) => {
      const { rows } = await db.query(
        "SELECT count(*)::int AS n FROM notices WHERE member_id=$1 AND kind='message' AND target_id=$2",
        [memberId, messageId],
      )
      return rows[0].n
    })

  // A group without a name shows the other participants to each person.
  const group = await min.post('/rooms', { kind: 'group', otherMemberIds: [yunId, solId] })
  assert.equal(group.named, false)
  assert.equal(group.nameVersion, 0)
  assert.equal(group.name, ['박솔', '이윤서'].sort().join(', '))
  assert.equal((await room(yun, group.id)).name, ['김하늘', '박솔'].sort().join(', '))
  assert.equal((await room(min, group.id)).pinned, false)
  assert.equal((await room(min, group.id)).alerts, 'all')
  const blank = await min.post('/rooms', { kind: 'group', otherMemberIds: [yunId, solId], name: '   ' })
  assert.equal(blank.named, false)

  // Renaming: participants only, groups only, with the version they saw.
  const path = '/rooms/' + group.id
  const rename = (client, body, status = 200) => client.request('PATCH', path, body, status)
  assert.equal(await rename(jin, { name: '다른 회사', nameVersion: 0 }, 404), 'NOT_FOUND')
  const outsider = await min.post('/rooms', { kind: 'direct', otherMemberIds: [yunId] }, [200, 201])
  // 박솔 is not in this direct room, so it does not exist for them.
  assert.equal(
    await sol.request('PATCH', '/rooms/' + outsider.id, { name: '끼어들기', nameVersion: 0 }, 404),
    'NOT_FOUND',
  )
  await sol.request('PUT', '/rooms/' + outsider.id + '/preferences', { pinned: true, alerts: 'off' }, 404)
  await sol.request('DELETE', '/rooms/' + outsider.id + '/membership', undefined, 404)
  assert.equal(
    await min.request('PATCH', '/rooms/' + outsider.id, { name: '1:1', nameVersion: 0 }, 422),
    'INVALID_INPUT',
  )
  const long = '출시 준비 '.repeat(12).trim()
  const renamed = await rename(yun, { name: '  ' + long + '  ', nameVersion: 0 })
  assert.equal(renamed.name, long)
  assert.equal(renamed.named, true)
  assert.equal(renamed.nameVersion, 1)
  assert.equal((await room(min, group.id)).name, long)
  // A rename made from an older version is refused and leaves the newer name.
  assert.equal(await rename(sol, { name: '늦은 이름', nameVersion: 0 }, 409), 'NAME_CHANGED')
  assert.equal((await room(sol, group.id)).name, long)
  const notice = (await min.get(path + '/messages')).items.at(-1)
  assert.deepEqual(notice.system, { kind: 'rename', actorId: yunId })
  assert.equal(notice.body, `이윤서님이 대화방 이름을 ‘${long}’(으)로 변경했어요`)
  // Notices are not quotable, editable, deletable or searchable.
  await min.post(
    path + '/messages',
    { clientMessageId: randomUUID(), body: '답장', replyToSeq: notice.seq },
    404,
  )
  await yun.request('PATCH', path + '/messages/' + notice.id, { body: '고침' }, 404)
  await yun.request('DELETE', path + '/messages/' + notice.id, undefined, 403)
  const search = await min.post('/messages/search', { keyword: '대화방 이름을' }, 200)
  assert.ok(!search.items.some((item) => item.roomId === group.id))
  // Clearing the name goes back to the participant names. The same name is a no-op.
  const cleared = await rename(min, { name: null, nameVersion: 1 })
  assert.equal(cleared.named, false)
  assert.equal(cleared.nameVersion, 2)
  assert.equal((await rename(min, { name: ' ', nameVersion: 0 })).nameVersion, 2)

  // Pin and alerts are personal and the room's alert setting decides message notices.
  const prefs = (client, body, status = 200) => client.request('PUT', path + '/preferences', body, status)
  assert.equal(await prefs(jin, { pinned: true, alerts: 'off' }, 404), 'NOT_FOUND')
  const pinned = await prefs(sol, { pinned: true, alerts: 'off' })
  assert.equal(pinned.pinned, true)
  assert.equal(pinned.alerts, 'off')
  assert.equal((await room(min, group.id)).pinned, false)
  await prefs(yun, { pinned: false, alerts: 'mentions' })
  const quiet = await send(min, group.id, '알림 설정 확인')
  assert.equal(await notices(solId, quiet.id), 0)
  assert.equal(await notices(yunId, quiet.id), 0)
  assert.equal((await room(sol, group.id)).unreadCount > 0, true)
  await prefs(sol, { pinned: true, alerts: 'all' })
  const loud = await send(min, group.id, '다시 알림')
  assert.equal(await notices(solId, loud.id), 1)

  // Unnamed names follow membership: four or more others are summarized.
  const manyId = randomUUID()
  const others = await fixture(origin, async (db) => {
    const { rows } = await db.query(
      `SELECT id,display_name FROM members WHERE tenant_id='sand' AND id<>$1 ORDER BY display_name,id`,
      [minId],
    )
    await db.query("INSERT INTO rooms (tenant_id,id,kind) VALUES ('sand',$1,'group')", [manyId])
    await db.query(
      "INSERT INTO room_members (tenant_id,room_id,member_id) SELECT 'sand',$1,unnest($2::text[])",
      [manyId, [minId, ...rows.map((r) => r.id)]],
    )
    return rows.map((r) => r.display_name)
  })
  assert.ok(others.length > 3)
  assert.equal((await room(min, manyId)).name, `${others.slice(0, 3).join(', ')} 외 ${others.length - 3}명`)

  // Leaving a group: refused for outsiders, tells the others and hides the history.
  const leave = (client, roomId, status = 204) =>
    client.request('DELETE', '/rooms/' + roomId + '/membership', undefined, status)
  await leave(jin, group.id, 404)
  const key = { 'Idempotency-Key': randomUUID() }
  await sol.request('DELETE', path + '/membership', undefined, 204, key)
  await sol.request('DELETE', path + '/membership', undefined, 204, key)
  assert.equal(await room(sol, group.id), undefined)
  await sol.get(path + '/messages', 404)
  const after = await room(min, group.id)
  assert.deepEqual(after.memberIds, [minId, yunId].sort())
  assert.equal(after.name, '이윤서')
  const left = (await min.get(path + '/messages')).items.at(-1)
  assert.deepEqual(left.system, { kind: 'leave', actorId: solId })
  assert.equal(left.body, '박솔님이 나갔어요')
  await leave(yun, group.id)
  await leave(min, group.id)
  assert.equal(await room(min, group.id), undefined)

  // Leaving a direct room hides it for me only; a new message brings it back
  // without the earlier history, and the partner is not told.
  const direct = await min.post('/rooms', { kind: 'direct', otherMemberIds: [solId] }, [200, 201])
  const earlier = await send(sol, direct.id, '나가기 전 메시지')
  await leave(min, direct.id)
  assert.equal(await room(min, direct.id), undefined)
  const partner = await room(sol, direct.id)
  assert.deepEqual(partner.memberIds, [minId, solId].sort())
  assert.ok(!(await sol.get('/rooms/' + direct.id + '/messages')).items.some((m) => m.system))
  const back = await send(sol, direct.id, '다시 연락드려요')
  const returned = await room(min, direct.id)
  assert.equal(returned.unreadCount, 1)
  const visible = (await min.get('/rooms/' + direct.id + '/messages')).items
  assert.deepEqual(
    visible.map((m) => m.id),
    [back.id],
  )
  assert.ok(!visible.some((m) => m.id === earlier.id))
  // Opening the same partner again also brings a hidden room back.
  await leave(min, direct.id)
  assert.equal(await room(min, direct.id), undefined)
  const reopened = await min.post('/rooms', { kind: 'direct', otherMemberIds: [solId] }, 200)
  assert.equal(reopened.id, direct.id)
  assert.ok(await room(min, direct.id))

  // Another company's same-looking request cannot see or change these rooms.
  assert.ok(!(await jin.get('/rooms')).items.some((r) => [group.id, direct.id].includes(r.id)))
  for (const client of [min, yun, sol, jin])
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
}
