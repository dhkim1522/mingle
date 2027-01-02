import { api } from './access.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as pause } from 'node:timers/promises'

const { WebSocket } = createRequire(new URL('../../apps/server/package.json', import.meta.url))('ws')

async function until(predicate, label, ms = 4000) {
  const deadline = Date.now() + ms
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`실시간 검증 시간 초과 · ${label}`)
    await pause(20)
  }
}

async function signIn(origin, alias, password, tenantId) {
  const client = api(origin)
  const [{ membershipId }] = await client.login(alias, password, tenantId)
  const request = (method, path, body, headers) =>
    client.request(
      method,
      path,
      body,
      method === 'DELETE' ? 204 : path === '/rooms' ? [200, 201] : method === 'POST' ? 201 : 200,
      headers,
    )
  return {
    request,
    membershipId,
    cookie: client.sessionCookie(),
    ticket: async () => (await request('POST', '/realtime/tickets')).ticket,
  }
}

export async function realtime(origin, keys) {
  const sockets = []
  const sessions = new Set()
  function connect(session, ticket, options = {}) {
    const socket = new WebSocket(`${origin.replace(/^http/, 'ws')}/v1/realtime${options.path ?? ''}`, {
      handshakeTimeout: 3000,
      headers: { Origin: options.origin ?? origin, Cookie: session.cookie },
    })
    sockets.push(socket)
    const state = { frames: [], closed: 0, http: 0 }
    socket.on('unexpected-response', (_, response) => {
      state.http = response.statusCode
      response.resume()
      socket.terminate()
    })
    socket.on('error', () => {
      state.error = true
    })
    socket.on('close', (code, reason) => {
      state.closed = code
      state.reason = String(reason)
    })
    socket.on('message', (data) => state.frames.push(JSON.parse(String(data))))
    socket.on('open', () => {
      if (ticket) socket.send(JSON.stringify({ type: 'authenticate', ticket, ...options.extra }))
    })
    return state
  }
  async function login(alias, company) {
    const session = await signIn(origin, alias, keys[alias], company)
    sessions.add(session)
    return session
  }
  async function logout(session) {
    await session.request('DELETE', '/auth/sessions/current')
    sessions.delete(session)
  }
  try {
    const lead = await login('min', 'sand')
    const team = await login('yun', 'sand')
    const other = await login('jin', 'moon')
    const room = await lead.request('POST', '/rooms', { kind: 'direct', otherMemberIds: [team.membershipId] })
    const idle = connect(lead)
    const badOrigin = connect(lead, null, { origin: 'https://invalid.test' })
    const badPath = connect(lead, null, { path: '?unsupported=1' })
    await until(() => badOrigin.http === 403 && badPath.http === 403, '출처와 경로 제한')

    const ticket = await lead.ticket()
    const wrongSession = connect(team, ticket)
    const badFirstFrame = connect(lead, ticket, { extra: { roomId: room.id } })
    await until(
      () => wrongSession.closed === 1008 && badFirstFrame.closed === 1008,
      '세션 바인딩과 첫 프레임 검사',
    )
    const candidates = [connect(lead, ticket), connect(lead, ticket)]
    await until(() => candidates.every((c) => c.frames.length || c.closed), '동시 한 번 사용')
    assert.equal(candidates.filter((c) => c.closed === 1008).length, 1)
    const sender = candidates.find((c) => c.frames[0]?.type === 'ready')
    assert.ok(sender, '같은 티켓으로 한 연결만 허용')
    const receiver = connect(team, await team.ticket())
    const outsider = connect(other, await other.ticket())
    await until(() => receiver.frames.length && outsider.frames.length, '수신자 준비')
    for (const peer of [sender, receiver, outsider]) assert.deepEqual(peer.frames.shift(), { type: 'ready' })

    await lead.request('POST', '/admin/teams', {
      name: '실시간 조직 ' + randomUUID(),
      organizationType: 'division',
    })
    await until(() => sender.frames.length && receiver.frames.length, '같은 회사의 조직 변경 수신')
    const org = receiver.frames.shift()
    assert.equal(org.type, 'organization.changed')
    assert.equal(org.resourceId, 'directory')
    assert.deepEqual(Object.keys(org).sort(), ['eventId', 'resourceId', 'type', 'version'])
    assert.deepEqual(sender.frames.shift(), org)
    assert.equal(outsider.frames.length, 0)

    // Sharing a folder tells every open drive of the company to read again, and neither which folder nor who.
    await lead.request('POST', '/drive/shares', { name: '비공개 폴더 이름', sharedWith: [] })
    await until(() => sender.frames.length && receiver.frames.length, '공유 폴더 변경 수신')
    const drive = receiver.frames.shift()
    assert.deepEqual([drive.type, drive.resourceId], ['drive.changed', 'drive'])
    assert.deepEqual(Object.keys(drive).sort(), ['eventId', 'resourceId', 'type', 'version'])
    assert.deepEqual(sender.frames.shift(), drive)
    assert.equal(outsider.frames.length, 0)
    const base = `/rooms/${room.id}`
    const payload = { body: '실시간 수신 확인', clientMessageId: randomUUID() }
    const message = await lead.request('POST', `${base}/messages`, payload)
    const retry = await lead.request('POST', `${base}/messages`, payload)
    assert.equal(retry.id, message.id)
    await until(() => sender.frames.length && receiver.frames.length, '방 참여자 수신')
    const frame = receiver.frames[0]
    assert.deepEqual(Object.keys(frame).sort(), ['eventId', 'resourceId', 'type', 'version'])
    assert.equal(frame.type, 'room.changed')
    assert.equal(frame.resourceId, room.id)
    assert.deepEqual(sender.frames[0], frame)
    const note = (await team.request('GET', '/notifications')).items.find(
      (row) => row.targetId === message.id,
    )
    assert.ok(note)
    assert.equal(note.roomId, room.id)
    assert.equal(note.seq, message.seq)
    assert.equal(note.subject, '김하늘')
    assert.ok(!JSON.stringify(note).includes(payload.body))
    assert.equal((await team.request('PUT', `/notifications/${note.id}/read`)).read, true)
    const before = (await team.request('GET', '/rooms')).items.find((row) => row.id === room.id)
    assert.ok(before.readSeq < message.seq)
    assert.equal(before.version, frame.version)
    assert.equal(before.messageVersion, 1)
    assert.ok(
      !(await other.request('GET', '/notifications')).items.some((row) => row.targetId === message.id),
    )
    await team.request('PUT', `${base}/read`, { seq: message.seq })
    await until(() => receiver.frames.length === 2, '읽은 위치 동기화')
    assert.equal(receiver.frames[1].version, frame.version + 1)
    assert.equal(receiver.frames[1].readSeq, message.seq)
    const afterRead = (await team.request('GET', '/rooms')).items.find((row) => row.id === room.id)
    assert.equal(afterRead.messageVersion, before.messageVersion)
    assert.equal(afterRead.unreadCount, 0)
    // An edit reaches every open participant as a room change with a new message version.
    await lead.request('PATCH', `${base}/messages/${message.id}`, { body: payload.body + ' (보완)' })
    await until(() => receiver.frames.length === 3 && sender.frames.length === 2, '메시지 수정 반영')
    assert.equal(receiver.frames[2].version, frame.version + 2)
    assert.equal(receiver.frames[2].readSeq, undefined)
    const afterEdit = (await team.request('GET', '/rooms')).items.find((row) => row.id === room.id)
    assert.equal(afterEdit.messageVersion, before.messageVersion + 1)
    assert.equal(afterEdit.unreadCount, 0)
    await logout(team)
    await lead.request('DELETE', `${base}/messages/${message.id}`)
    await until(() => receiver.closed === 1008 && sender.frames.length === 3, '로그아웃 후 알림 차단')
    assert.equal(receiver.reason, 'session.revoked')
    assert.equal(receiver.frames.length, 3)
    assert.equal(sender.frames[2].version, frame.version + 3)
    assert.equal(sender.frames[2].readSeq, undefined)
    const afterDelete = (await lead.request('GET', '/rooms')).items.find((row) => row.id === room.id)
    assert.equal(afterDelete.messageVersion, before.messageVersion + 2)
    // A change of teams or roles ends the session. Its open screen closes at once, not with the next heartbeat.
    const moved = await login('yun', 'sand')
    const watching = connect(moved, await moved.ticket())
    await until(() => watching.frames.length, '팀 변경 전 수신자 준비')
    const path = '/admin/members/' + moved.membershipId
    const { teamIds, etag } = await lead.request('GET', path)
    await lead.request('PATCH', path, { teamIds }, { 'If-Match': etag })
    sessions.delete(moved)
    await until(() => watching.closed === 1008, '팀 변경 직후 연결 종료', 1500)
    // The screen says who ended it, and not that the time has passed.
    assert.equal(watching.reason, 'member.changed')
    await until(() => idle.closed === 1006, '첫 프레임 대기 만료', 7000)
    assert.equal(idle.frames.length, 0)
    assert.equal(outsider.frames.length, 0)
    assert.equal(outsider.closed, 0)
  } finally {
    for (const socket of sockets) socket.terminate()
    await Promise.allSettled([...sessions].map(logout))
  }
}
