import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { addColleague } from './fresh-company.mjs'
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
  // A direct room has no mentions, so it cannot be set to mentions only.
  assert.equal(
    await min.request(
      'PUT',
      '/rooms/' + outsider.id + '/preferences',
      { pinned: false, alerts: 'mentions' },
      422,
    ),
    'INVALID_INPUT',
  )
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
  // Notice lines are not counted as unread messages.
  assert.equal((await room(min, group.id)).unreadCount, 0)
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
  // A personal setting leaves the shared room version, so other lists do not redraw.
  const shared = (await room(min, group.id)).version
  await prefs(yun, { pinned: false, alerts: 'mentions' })
  assert.equal((await room(min, group.id)).version, shared)
  const quiet = await send(min, group.id, '알림 설정 확인')
  assert.equal(await notices(solId, quiet.id), 0)
  assert.equal(await notices(yunId, quiet.id), 0)
  assert.equal((await room(sol, group.id)).unreadCount > 0, true)
  await prefs(sol, { pinned: true, alerts: 'all' })
  const loud = await send(min, group.id, '다시 알림')
  assert.equal(await notices(solId, loud.id), 1)

  // Mentions are resolved on the server from the participants who can read the
  // message, and each person's room alert setting decides who is told.
  const calls = (memberId, messageId) =>
    fixture(origin, async (db) => {
      const { rows } = await db.query(
        "SELECT count(*)::int AS n FROM notices WHERE member_id=$1 AND kind='message' AND target_id=$2 AND mention",
        [memberId, messageId],
      )
      return rows[0].n
    })
  const mentioned = async (client) => (await room(client, group.id)).mentioned
  const readAll = async (client) =>
    client.request('PUT', path + '/read', { seq: (await room(client, group.id)).lastSeq }, 200)
  for (const client of [min, yun, sol]) await readAll(client)
  assert.equal(await mentioned(yun), false)
  const { actor: stranger } = await addColleague(
    origin,
    min,
    'outside' + randomUUID().slice(0, 8),
    '정다온',
    ['product'],
  )
  const foreign = (await jin.get('/members')).items.find((m) => m.displayName !== '박솔')
  const named = await send(
    min,
    group.id,
    `@이윤서 시안 봐 주세요 @${stranger.displayName} @${foreign.displayName}`,
  )
  assert.deepEqual(named.mentionIds, [yunId])
  assert.equal(named.mentionAll, undefined)
  // 이윤서 hears only mentions and is called; 박솔 hears everything as a plain message.
  assert.equal(await calls(yunId, named.id), 1)
  assert.equal(await notices(solId, named.id), 1)
  assert.equal(await calls(solId, named.id), 0)
  assert.equal(await notices(stranger.membershipId, named.id), 0)
  assert.equal(await mentioned(yun), true)
  assert.equal(await mentioned(sol), false)
  assert.equal(await mentioned(min), false)
  const listed = (await yun.get(path + '/messages')).items.find((m) => m.id === named.id)
  assert.deepEqual(listed.mentionIds, [yunId])
  const inbox = (await yun.get('/notifications')).items.find((n) => n.targetId === named.id)
  assert.equal(inbox.mention, true)
  await readAll(yun)
  assert.equal(await mentioned(yun), false)

  // @모두 calls every participant, also those who chose mentions only.
  const everyone = await send(sol, group.id, '@모두 회의 시작해요')
  assert.equal(everyone.mentionAll, true)
  assert.equal(await calls(yunId, everyone.id), 1)
  assert.equal(await calls(minId, everyone.id), 1)
  assert.equal(await mentioned(min), true)
  // Turning alerts off stops the notice but keeps the @ marker.
  await prefs(yun, { pinned: false, alerts: 'off' })
  const muted = await send(min, group.id, '@이윤서 알림은 꺼져 있어요')
  assert.equal(await notices(yunId, muted.id), 0)
  assert.equal(await mentioned(yun), true)
  await readAll(yun)
  await prefs(yun, { pinned: false, alerts: 'mentions' })

  // Editing tells only people the message calls for the first time, once.
  const draft = await send(min, group.id, '확인 부탁해요')
  assert.equal(await notices(yunId, draft.id), 0)
  const edit = (body) => min.request('PATCH', path + '/messages/' + draft.id, { body }, 200)
  assert.deepEqual((await edit('@이윤서 확인 부탁해요')).mentionIds, [yunId])
  assert.equal(await calls(yunId, draft.id), 1)
  await edit('@이윤서 확인 부탁해요!')
  assert.equal(await calls(yunId, draft.id), 1)
  assert.equal((await edit('@모두 @이윤서 확인 부탁해요!')).mentionAll, true)
  // @모두 added by an edit reaches everyone it did not call before.
  assert.equal(await calls(solId, draft.id), 1)
  assert.equal(await calls(yunId, draft.id), 1)
  assert.equal(await calls(minId, draft.id), 0)
  await edit('@이윤서 확인 부탁해요')
  await edit('@모두 확인 부탁해요')
  assert.equal(await calls(solId, draft.id), 1)
  // A room that is switched off stays quiet.
  const later = await send(min, group.id, '모두에게 할 말')
  await prefs(yun, { pinned: false, alerts: 'off' })
  await min.request('PATCH', path + '/messages/' + later.id, { body: '@모두 모두에게 할 말' }, 200)
  assert.deepEqual([await calls(yunId, later.id), await calls(solId, later.id)], [0, 1])
  await prefs(yun, { pinned: false, alerts: 'mentions' })
  // Removing a name removes the call and the inbox shows a plain message; adding
  // it back shows the call again without calling twice.
  const called = async () =>
    (await yun.get('/notifications')).items.find((n) => n.targetId === draft.id).mention
  assert.equal(await called(), true)
  assert.equal((await edit('확인 부탁해요')).mentionIds, undefined)
  assert.equal(await called(), undefined)
  assert.deepEqual((await edit('@이윤서 다시 확인 부탁해요')).mentionIds, [yunId])
  assert.equal(await calls(yunId, draft.id), 1)
  assert.equal(await called(), true)
  // Someone already called by @모두 is not called again when named in an edit.
  const together = await send(min, group.id, '@모두 내일 회의')
  assert.equal(await calls(solId, together.id), 1)
  await min.request('PATCH', path + '/messages/' + together.id, { body: '@모두 @박솔 내일 회의' }, 200)
  assert.equal(await calls(solId, together.id), 1)
  // An @ inside a word, as in an address, calls nobody.
  const address = await send(min, group.id, '메일은 team@모두 주소로 보내요')
  assert.equal(address.mentionAll, undefined)
  assert.equal(await calls(yunId, address.id), 0)
  // Deleting the message removes the @ marker.
  await readAll(yun)
  const gone = await send(min, group.id, '@이윤서 지울 메시지')
  assert.equal(await mentioned(yun), true)
  await min.request('DELETE', path + '/messages/' + gone.id, undefined, 204)
  assert.equal(await mentioned(yun), false)
  // Direct rooms have no mentions.
  const plainDirect = await send(min, outsider.id, '@이윤서 1:1에서는 그냥 글자예요')
  assert.equal(plainDirect.mentionIds, undefined)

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

  // A direct room has no leaving: it is hidden for me only, keeping the history.
  const direct = await min.post('/rooms', { kind: 'direct', otherMemberIds: [solId] }, [200, 201])
  await leave(min, direct.id, 422)
  const hide = (client, roomId, hidden, status = 204, headers) =>
    client.request('PUT', '/rooms/' + roomId + '/hidden', { hidden }, status, headers)
  // Groups cannot be hidden; outsiders and another company's members find nothing.
  const kept = await min.post('/rooms', { kind: 'group', otherMemberIds: [yunId, solId] })
  assert.equal(await hide(min, kept.id, true, 422), 'INVALID_INPUT')
  assert.equal(await hide(yun, direct.id, true, 404), 'NOT_FOUND')
  assert.equal(await hide(jin, direct.id, true, 404), 'NOT_FOUND')
  assert.equal(await hide(min, direct.id, 'yes', 422), 'INVALID_INPUT')
  const earlier = await send(sol, direct.id, '숨기기 전 메시지')
  const unreadBefore = (await room(min, direct.id)).unreadCount
  const hideKey = { 'Idempotency-Key': randomUUID() }
  await hide(min, direct.id, true, 204, hideKey)
  await hide(min, direct.id, true, 204, hideKey)
  // The same key with another body is a different request.
  assert.equal(await hide(min, direct.id, false, 409, hideKey), 'KEY_CONFLICT')
  const hiddenRoom = await room(min, direct.id)
  assert.equal(hiddenRoom.hidden, true)
  assert.equal(hiddenRoom.unreadCount, unreadBefore)
  // The partner is not told and sees no hidden flag or system line.
  const partner = await room(sol, direct.id)
  assert.equal(partner.hidden, undefined)
  assert.ok(!(await sol.get('/rooms/' + direct.id + '/messages')).items.some((m) => m.system))
  // Nobody else can see or change my hidden state.
  assert.ok(!(await jin.get('/rooms')).items.some((r) => r.id === direct.id))
  assert.equal(await hide(sol, direct.id, false), undefined)
  assert.equal((await room(min, direct.id)).hidden, true)
  // A hidden room's messages stay readable and searchable, so search can open it.
  assert.ok((await min.get('/rooms/' + direct.id + '/messages')).items.some((m) => m.id === earlier.id))
  const found = await min.post('/messages/search', { keyword: '숨기기 전' }, 200)
  assert.ok(found.items.some((hit) => hit.roomId === direct.id))
  // 되돌리기, as well as opening it from search, shows it again.
  await hide(min, direct.id, false)
  assert.equal((await room(min, direct.id)).hidden, undefined)
  // A new message brings it back with the earlier history.
  await hide(min, direct.id, true)
  const back = await send(sol, direct.id, '다시 연락드려요')
  const returned = await room(min, direct.id)
  assert.equal(returned.hidden, undefined)
  assert.equal(returned.unreadCount, unreadBefore + 1)
  const visible = (await min.get('/rooms/' + direct.id + '/messages')).items.map((m) => m.id)
  assert.ok(visible.includes(earlier.id) && visible.includes(back.id))
  // My own message from another device brings it back too.
  await hide(min, direct.id, true)
  await send(min, direct.id, '제가 먼저 보낼게요')
  assert.equal((await room(min, direct.id)).hidden, undefined)
  // Opening the same partner again also brings a hidden room back.
  await hide(min, direct.id, true)
  const reopened = await min.post('/rooms', { kind: 'direct', otherMemberIds: [solId] }, 200)
  assert.equal(reopened.id, direct.id)
  assert.equal(reopened.hidden, undefined)
  assert.equal((await room(min, direct.id)).hidden, undefined)

  // Another company's same-looking request cannot see or change these rooms.
  assert.ok(!(await jin.get('/rooms')).items.some((r) => [group.id, direct.id].includes(r.id)))
  for (const client of [min, yun, sol, jin])
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
}
