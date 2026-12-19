import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// Room notices: a copied text with one current notice per room and read-only
// past notices. Any participant posts, edits and takes it down. Other
// companies, non-participants and messages the caller cannot see are refused.
export async function roomNotices(origin, keys) {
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

  // A two-person group built directly, so a colleague is left to invite later.
  const group = { id: randomUUID() }
  await fixture(origin, async (db) => {
    await db.query("INSERT INTO rooms (tenant_id,id,kind,name) VALUES ('sand',$1,'group','공지 점검')", [
      group.id,
    ])
    await db.query(
      "INSERT INTO room_members (tenant_id,room_id,member_id) VALUES ('sand',$1,$2),('sand',$1,$3)",
      [group.id, minId, yunId],
    )
  })
  const path = `/rooms/${group.id}/notices`
  assert.deepEqual(await min.get(path), { current: null, pastCount: 0, items: [], nextCursor: null })
  assert.equal((await room(min, group.id)).notice, undefined)

  // Only participants of this company see or change notices.
  const early = await send(min, group.id, '참여 전 메시지')
  assert.equal(await jin.request('GET', path, undefined, 404), 'NOT_FOUND')
  assert.equal(await jin.request('POST', path, { body: '다른 회사' }, 404), 'NOT_FOUND')
  assert.equal(await sol.request('GET', path, undefined, 404), 'NOT_FOUND')
  assert.equal(await sol.request('POST', path, { body: '끼어들기' }, 404), 'NOT_FOUND')

  // Writing directly. The text is trimmed and limited to 1,000 characters.
  assert.equal(await min.request('POST', path, { body: '가'.repeat(1001) }, 422), 'INVALID_INPUT')
  assert.equal(await min.request('POST', path, { body: '   ' }, 422), 'INVALID_INPUT')
  const before = (await room(yun, group.id)).unreadCount
  const roomEvents = () =>
    fixture(origin, async (db) => {
      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM realtime_events
          WHERE tenant_id='sand' AND topic='room.changed' AND resource_id=$1 AND audience->>'roomId'=$1`,
        [group.id],
      )
      return rows[0].n
    })
  const eventsBefore = await roomEvents()
  const same = { 'Idempotency-Key': randomUUID() }
  const first = await min.post(path, { body: '  12/21 공개 예정\n' + '가'.repeat(980) + '  ' }, 201, same)
  assert.equal(first.body, '12/21 공개 예정\n' + '가'.repeat(980))
  assert.equal(first.authorId, minId)
  assert.equal(first.current, true)
  assert.equal(first.version, 1)
  // A retry with the same key returns the first result and posts nothing more.
  assert.deepEqual(
    await min.post(path, { body: '  12/21 공개 예정\n' + '가'.repeat(980) + '  ' }, 201, same),
    first,
  )
  await min.post(path, { body: '다른 본문' }, 409, same)
  assert.equal((await min.get(path)).pastCount, 0)
  const shown = await room(yun, group.id)
  assert.deepEqual(shown.notice, first)
  // The notice line is a system line and does not count as unread.
  assert.equal(shown.unreadCount, before)
  const line = (await yun.get(`/rooms/${group.id}/messages`)).items.at(-1)
  assert.deepEqual(line.system, { kind: 'notice', actorId: minId })
  assert.equal(line.body, '김하늘님이 공지를 등록했어요')
  await yun.post(`/rooms/${group.id}/messages/${line.id}/forwards`, { roomIds: [], memberIds: [minId] }, 422)
  // The change goes to this room's audience, which the socket limits to its participants.
  assert.equal(await roomEvents(), eventsBefore + 1)

  // Posting from a message copies the text the caller can see.
  const source = await send(yun, group.id, '회의는 월요일 오전 10시예요.')
  const copied = await yun.post(path, { messageId: source.id })
  assert.equal(copied.body, source.body)
  assert.equal(copied.authorId, yunId)
  let list = await min.get(path)
  assert.equal(list.current.id, copied.id)
  assert.equal(list.pastCount, 1)
  assert.equal(list.items[0].id, first.id)
  assert.equal(list.items[0].current, false)
  assert.ok(list.items[0].endedAt)
  // Editing or deleting the source later leaves the notice unchanged.
  await yun.request('DELETE', `/rooms/${group.id}/messages/${source.id}`, undefined, 204)
  assert.equal((await min.get(path)).current.body, '회의는 월요일 오전 10시예요.')
  // Deleted, system and other rooms' messages are refused.
  assert.equal(await min.request('POST', path, { messageId: source.id }, 404), 'NOT_FOUND')
  assert.equal(await min.request('POST', path, { messageId: line.id }, 422), 'INVALID_INPUT')
  const other = await min.post('/rooms', { kind: 'direct', otherMemberIds: [solId] }, [200, 201])
  const elsewhere = await send(min, other.id, '다른 방 메시지')
  assert.equal(await min.request('POST', path, { messageId: elsewhere.id }, 404), 'NOT_FOUND')
  assert.equal(
    await yun.request('POST', `/rooms/${other.id}/notices`, { messageId: elsewhere.id }, 404),
    'NOT_FOUND',
  )
  const long = await send(min, group.id, '나'.repeat(1001))
  assert.equal(await min.request('POST', path, { messageId: long.id }, 422), 'NOTICE_TOO_LONG')

  // A participant invited later sees the current and past notices, but cannot
  // post a message from before they joined.
  await min.post(`/rooms/${group.id}/members`, { memberIds: [solId] }, 200)
  list = await sol.get(path)
  assert.equal(list.current.id, copied.id)
  assert.equal(list.pastCount, 1)
  assert.equal((await room(sol, group.id)).notice.id, copied.id)
  assert.equal(await sol.request('POST', path, { messageId: early.id }, 404), 'NOT_FOUND')

  // Editing: only the current notice, with the version the editor saw.
  const edit = (client, noticeId, body, status = 200) =>
    client.request('PATCH', `${path}/${noticeId}`, body, status)
  const edited = await edit(sol, copied.id, { body: '회의는 화요일 오전 10시예요.', version: 1 })
  assert.equal(edited.version, 2)
  assert.equal(edited.editorId, solId)
  assert.ok(edited.editedAt)
  assert.equal(await edit(min, copied.id, { body: '늦은 수정', version: 1 }, 409), 'NOTICE_CHANGED')
  assert.equal((await min.get(path)).current.body, '회의는 화요일 오전 10시예요.')
  // The same text changes nothing and leaves no line.
  const seq = (await room(min, group.id)).lastSeq
  assert.deepEqual(await edit(min, copied.id, { body: '회의는 화요일 오전 10시예요.', version: 2 }), edited)
  assert.equal((await room(min, group.id)).lastSeq, seq)
  assert.equal(await edit(min, first.id, { body: '지난 공지', version: 1 }, 409), 'NOTICE_ENDED')
  assert.equal(await edit(min, copied.id, { body: '다'.repeat(1001), version: 2 }, 422), 'INVALID_INPUT')
  assert.equal(await edit(jin, copied.id, { body: '다른 회사', version: 2 }, 404), 'NOT_FOUND')
  assert.equal(await edit(min, randomUUID(), { body: '없는 공지', version: 1 }, 404), 'NOT_FOUND')

  // Taking it down needs no confirmation; it stays as a past notice.
  assert.equal(await jin.request('POST', `${path}/${copied.id}/end`, undefined, 404), 'NOT_FOUND')
  const ended = await yun.post(`${path}/${copied.id}/end`, undefined, 200)
  assert.equal(ended.current, false)
  assert.deepEqual(await min.post(`${path}/${copied.id}/end`, undefined, 200), ended)
  list = await min.get(path)
  assert.equal(list.current, null)
  assert.equal(list.pastCount, 2)
  assert.deepEqual(
    list.items.map((n) => n.id),
    [copied.id, first.id],
  )
  assert.equal((await room(min, group.id)).notice, undefined)
  const lines = (await min.get(`/rooms/${group.id}/messages`)).items.filter(
    (m) => m.system?.kind === 'notice',
  )
  assert.deepEqual(
    lines.map((m) => m.body),
    [
      '김하늘님이 공지를 등록했어요',
      '이윤서님이 공지를 등록했어요',
      '박솔님이 공지를 수정했어요',
      '이윤서님이 공지를 내렸어요',
    ],
  )
  assert.equal((await room(sol, group.id)).unreadCount, 0)

  // Concurrent posts leave exactly one current notice.
  const posts = await Promise.all(
    [min, yun, sol].map((client, n) => client.post(path, { body: `동시 공지 ${n}` })),
  )
  list = await min.get(path)
  assert.ok(posts.some((n) => n.id === list.current.id))
  assert.equal(list.pastCount, 4)
  const current = await fixture(origin, async (db) => {
    const { rows } = await db.query(
      "SELECT count(*)::int AS n FROM room_notices WHERE tenant_id='sand' AND room_id=$1 AND ended_at IS NULL",
      [group.id],
    )
    return rows[0].n
  })
  assert.equal(current, 1)
  // Past notices come in pages, newest first.
  const firstPage = await min.get(`${path}?limit=2`)
  assert.equal(firstPage.items.length, 2)
  assert.ok(firstPage.nextCursor)
  const nextPage = await min.get(`${path}?limit=2&cursor=${encodeURIComponent(firstPage.nextCursor)}`)
  assert.deepEqual(
    [...firstPage.items, ...nextPage.items].map((n) => n.id),
    list.items.map((n) => n.id),
  )

  // A message with attachments posts its text only; the files stay in the conversation.
  const attached = await send(min, group.id, '첨부와 함께 보낸 안내')
  await fixture(origin, (db) =>
    db.query("UPDATE messages SET file_ids=ARRAY['notice-check'] WHERE tenant_id='sand' AND id=$1", [
      attached.id,
    ]),
  )
  const fromAttached = await min.post(path, { messageId: attached.id })
  assert.equal(fromAttached.body, '첨부와 함께 보낸 안내')
  assert.equal((await min.get(path)).current.id, fromAttached.id)
  assert.ok(!JSON.stringify(fromAttached).includes('notice-check'))
}
