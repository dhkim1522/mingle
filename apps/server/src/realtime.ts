import type { IncomingMessage, Server } from 'node:http'
import type { Pool, PoolClient } from 'pg'
import { type RawData, WebSocket, WebSocketServer } from 'ws'
import { origin } from './config'
import { type Notice, seal } from './core'
import { canReceive } from './work'

type Identity = { tenant: string; member: string; version: number; account: string }
type Peer = {
  socket: WebSocket
  digest: string
  identity: Identity
  alive: boolean
  pending: number
  tail: Promise<void>
}

const host = new URL(origin).host
const credential = /^[A-Za-z0-9_-]{1,256}$/

function sessionCookie(req: IncomingMessage) {
  const prefix = '__Host-mingle='
  const values = req.headers.cookie
    ?.split(';')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(prefix))
  if (values?.length !== 1) return
  const raw = values[0].slice(prefix.length)
  if (credential.test(raw)) return raw
}

function firstFrame(data: RawData) {
  if (!Buffer.isBuffer(data)) return
  try {
    const input: unknown = JSON.parse(data.toString('utf8'))
    if (!input || typeof input !== 'object' || Object.keys(input).length !== 2) return
    if (!('type' in input) || input.type !== 'authenticate' || !('ticket' in input)) return
    if (typeof input.ticket === 'string' && credential.test(input.ticket)) return input.ticket
  } catch {
    return
  }
}

// The tenant comes from the cookie-bound session. Heartbeats never renew idle_until.
async function identity(db: PoolClient, digest: string, expected?: Identity) {
  await db.query(
    `SELECT id FROM tenants WHERE id=(SELECT tenant_id FROM sessions WHERE digest=$1) FOR SHARE`,
    [digest],
  )
  const { rows } = await db.query<Identity>(
    `SELECT s.tenant_id AS tenant,s.member_id AS member,s.permission_version AS version,s.account_id AS account
       FROM sessions s JOIN tenants t ON s.tenant_id=t.id
      WHERE s.digest=$1 AND s.surface='app' AND t.state='active' AND s.member_id IS NOT NULL
        AND s.expires_at>clock_timestamp() AND s.idle_until>clock_timestamp() FOR SHARE OF s,t`,
    [digest],
  )
  const current = rows[0]
  if (
    !current ||
    (expected &&
      (current.tenant !== expected.tenant ||
        current.member !== expected.member ||
        current.account !== expected.account ||
        current.version !== expected.version))
  )
    return
  await db.query("SELECT set_config('mingle.tenant',$1,true)", [current.tenant])
  const member = await db.query(
    `SELECT 1 FROM members WHERE tenant_id=$1 AND id=$2 AND account_id=$3
      AND version=$4 AND status='active' FOR SHARE`,
    [current.tenant, current.member, current.account, current.version],
  )
  if (member.rowCount) return current
}

async function targeted(db: PoolClient, who: Identity, notice: Notice) {
  const { tenant, member } = who
  if (notice.tenant !== tenant) return false
  const target = notice.audience
  if ('memberId' in target && target.memberId !== member) return false
  if (notice.type === 'room.changed') {
    if ('teamId' in target || ('roomId' in target && target.roomId !== notice.resourceId)) return false
    return canReceive(db, tenant, member, notice.resourceId)
  }
  if ('memberId' in target) return true
  if (!('teamId' in target)) return false
  const result = await db.query(
    'SELECT 1 FROM team_members WHERE tenant_id=$1 AND team_id=$2 AND member_id=$3 FOR SHARE',
    [tenant, target.teamId, member],
  )
  return result.rowCount === 1
}

async function transaction<T>(pool: Pool, action: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect()
  let discard = false
  try {
    await db.query('BEGIN')
    const value = await action(db)
    await db.query('COMMIT')
    return value
  } catch (error) {
    try {
      await db.query('ROLLBACK')
    } catch {
      discard = true
    }
    throw error
  } finally {
    db.release(discard)
  }
}

async function authenticate(pool: Pool, digest: string, ticket: string) {
  return transaction(pool, async (db) => {
    const who = await identity(db, digest)
    if (!who) return
    const used = await db.query(
      'DELETE FROM tickets WHERE digest=$1 AND session_digest=$2 AND expires_at>clock_timestamp()',
      [seal('ticket', ticket), digest],
    )
    if (used.rowCount === 1) return who
  })
}

async function verify(pool: Pool, peer: Peer, event?: Notice) {
  if (peer.socket.readyState !== WebSocket.OPEN) return
  await transaction(pool, async (db) => {
    const who = await identity(db, peer.digest, peer.identity)
    if (!who) return peer.socket.close(1008)
    if (!event || !(await targeted(db, who, event))) return
    // Queue the frame while the authorization rows remain locked. Only public notice fields leave here.
    const { type, eventId, resourceId, version } = event
    if (peer.socket.readyState === WebSocket.OPEN)
      peer.socket.send(JSON.stringify({ type, eventId, resourceId, version }))
  })
}

export function connectSockets(server: Server, pool: Pool): (events: Notice[]) => void {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const peers = new Set<Peer>()
  function enqueue(peer: Peer, notice?: Notice) {
    if (peer.socket.readyState !== WebSocket.OPEN) return
    if (peer.pending >= 64 || peer.socket.bufferedAmount > 65536) {
      peer.socket.close(1013)
      return
    }
    peer.pending++
    peer.tail = peer.tail
      .then(() => verify(pool, peer, notice))
      .catch(() => peer.socket.close(1011))
      .finally(() => {
        peer.pending--
      })
  }
  function connect(socket: WebSocket, digest: string) {
    const deadline = setTimeout(() => socket.terminate(), 5000)
    deadline.unref()
    let attempted = false
    let peer: Peer | undefined
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clearTimeout(deadline)
      if (peer) peers.delete(peer)
    })
    socket.on('pong', () => {
      if (peer) peer.alive = true
    })
    socket.on('message', (data, binary) => {
      if (attempted || binary) return socket.close(1008)
      attempted = true
      const ticket = firstFrame(data)
      if (!ticket) return socket.close(1008)
      void authenticate(pool, digest, ticket)
        .then((who) => {
          if (socket.readyState !== WebSocket.OPEN) return
          if (!who) return socket.close(1008)
          clearTimeout(deadline)
          peer = { socket, digest, identity: who, alive: true, pending: 0, tail: Promise.resolve() }
          peers.add(peer)
          socket.send(JSON.stringify({ type: 'ready' }))
        })
        .catch(() => socket.close(1011))
    })
  }
  server.on('upgrade', (req, socket, head) => {
    const raw = sessionCookie(req)
    if (
      !raw ||
      req.url !== '/v1/realtime' ||
      req.method !== 'GET' ||
      req.headers.origin !== origin ||
      req.headers.host !== host ||
      req.headers['sec-websocket-protocol']
    ) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return
    }
    const digest = seal('session', raw)
    ws.handleUpgrade(req, socket, head, (client) => connect(client, digest))
  })
  const heartbeat = setInterval(() => {
    for (const peer of peers) {
      if (!peer.alive) {
        peer.socket.terminate()
        continue
      }
      peer.alive = false
      peer.socket.ping()
      enqueue(peer)
    }
  }, 10000)
  heartbeat.unref()
  server.once('close', () => {
    clearInterval(heartbeat)
    for (const client of ws.clients) client.terminate()
    ws.close()
  })
  return (events) => {
    for (const event of events) {
      for (const peer of peers) {
        if (peer.identity.tenant !== event.tenant) continue
        if ('memberId' in event.audience && peer.identity.member !== event.audience.memberId) continue
        enqueue(peer, event)
      }
    }
  }
}
