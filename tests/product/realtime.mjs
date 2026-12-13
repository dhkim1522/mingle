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
  let cookie = ''
  let membershipId
  async function request(method, path, body) {
    const headers = { Origin: origin }
    if (method !== 'GET') {
      const { token } = await request('GET', '/auth/csrf?surface=app')
      headers['X-CSRF-Token'] = token
      headers['Idempotency-Key'] = randomUUID()
    }
    if (cookie) headers.Cookie = cookie
    if (membershipId) headers['X-Membership-Id'] = membershipId
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(`${origin}/v1${path}`, {
      method,
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    })
    assert.ok(response.ok, `${method} ${path} · HTTP ${response.status}`)
    const next = response.headers.getSetCookie().find((value) => value.startsWith('__Host-mingle='))
    if (next) cookie = next.split(';')[0]
    if (response.status !== 204) return response.json()
  }
  await request('POST', '/auth/login', { email: `${alias}@mingle.test`, password })
  const { items } = await request('GET', '/auth/memberships')
  const choice = items.find((row) => row.tenantId === tenantId)
  assert.ok(choice, '테스트 회사 소속 선택')
  await request('POST', '/auth/sessions', { membershipId: choice.membershipId })
  membershipId = choice.membershipId
  return {
    request,
    membershipId,
    cookie,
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
    socket.on('close', (code) => {
      state.closed = code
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
    await team.request('PUT', `${base}/read`, { seq: message.seq })
    await until(() => receiver.frames.length === 2, '읽은 위치 동기화')
    assert.equal(receiver.frames[1].version, frame.version + 1)
    await logout(team)
    await lead.request('DELETE', `${base}/messages/${message.id}`)
    await until(() => receiver.closed === 1008 && sender.frames.length === 2, '로그아웃 후 알림 차단')
    assert.equal(receiver.frames.length, 2)
    assert.equal(sender.frames[1].version, frame.version + 2)
    await until(() => idle.closed === 1006, '첫 프레임 대기 만료', 7000)
    assert.equal(idle.frames.length, 0)
    assert.equal(outsider.frames.length, 0)
    assert.equal(outsider.closed, 0)
  } finally {
    for (const socket of sockets) socket.terminate()
    await Promise.allSettled([...sessions].map(logout))
  }
}
