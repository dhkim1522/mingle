import type { IncomingMessage, Server } from 'node:http'
import type { Pool, PoolClient } from 'pg'
import { type RawData, WebSocket, WebSocketServer } from 'ws'
import { origin } from './config'
import { connectFor } from './connections'
import { type Notice, seal } from './core'
import { reason } from './failure'

type Identity = { tenant: string; member: string; version: number; account: string }
type Peer = {
  socket: WebSocket
  digest: string
  identity: Identity
  alive: boolean
  cursor: bigint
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
    `SELECT id FROM tenants WHERE id=(SELECT tenant_id FROM sessions WHERE digest=$1) FOR KEY SHARE`,
    [digest],
  )
  const { rows } = await db.query<Identity>(
    `SELECT s.tenant_id AS tenant,s.member_id AS member,s.permission_version AS version,s.account_id AS account
       FROM sessions s JOIN tenants t ON s.tenant_id=t.id
      WHERE s.digest=$1 AND s.surface='app' AND t.state='active' AND s.member_id IS NOT NULL
        AND s.expires_at>clock_timestamp() AND s.idle_until>clock_timestamp() FOR KEY SHARE OF s`,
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
      AND version=$4 AND status='active' FOR KEY SHARE`,
    [current.tenant, current.member, current.account, current.version],
  )
  if (member.rowCount) return current
}

async function transaction<T>(pool: Pool, tenant: string, action: (db: PoolClient) => Promise<T>) {
  const db = await connectFor(pool, tenant)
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

async function authenticate(pool: Pool, company: string, digest: string, ticket: string) {
  return transaction(pool, company, async (db) => {
    const who = await identity(db, digest)
    if (!who) return
    const used = await db.query(
      'DELETE FROM tickets WHERE digest=$1 AND session_digest=$2 AND expires_at>clock_timestamp()',
      [seal('ticket', ticket), digest],
    )
    if (used.rowCount !== 1) return
    const result = await db.query(
      'SELECT coalesce(max(position),0) AS pos FROM realtime_events WHERE tenant_id=$1',
      [who.tenant],
    )
    return { who, cursor: BigInt(result.rows[0].pos) }
  })
}

// A write and all its change notices are atomic. Never put the message body,
// document title or login details into the outbox or a socket frame.
// Sockets go by position and never look back, so whoever takes a position keeps the next one waiting until it is
// committed. Do this last: nothing but the commit may follow. The caller has the company locked by then, if only
// FOR KEY SHARE: the events refer to it, and waiting for it here would be the wrong way round.
export async function persistEvents(db: PoolClient, tenant: string, events: Notice[]) {
  if (!events.length) return
  if (events.some((e) => e.tenant !== tenant)) throw Error('Unexpected event scope')
  await db.query(
    `WITH turn AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended('events:' || $1::text,0)))
    INSERT INTO realtime_events(tenant_id,event_id,topic,resource_id,revision,audience)
    SELECT $1,e."eventId",e.type,e."resourceId",e.version,e.audience
    FROM turn CROSS JOIN jsonb_to_recordset($2::jsonb) AS e("eventId" uuid,type text,"resourceId" text,version bigint,audience jsonb)`,
    [tenant, JSON.stringify(events)],
  )
}

type Scope = Identity & { digest: string; rooms: string[]; teams: string[]; admin: boolean }
function allowed(who: Scope, event: Notice) {
  const target = event.audience
  if ('admins' in target) return event.type === 'permissions.changed' && who.admin
  // Company calendar invalidation never contains an event ID or event details.
  if ('company' in target) return event.type === 'calendar.changed' && event.resourceId === 'schedule'
  if ('everyone' in target)
    return (
      event.type === 'presence.changed' ||
      event.type === 'groups.changed' ||
      (event.type === 'drive.changed' && event.resourceId === 'drive') ||
      (event.type === 'organization.changed' && event.resourceId === 'directory')
    )
  if ('memberId' in target && target.memberId !== who.member) return false
  if (event.type === 'room.changed')
    return (
      !('teamId' in target) &&
      (!('roomId' in target) || target.roomId === event.resourceId) &&
      who.rooms.includes(event.resourceId)
    )
  return 'memberId' in target || ('teamId' in target && who.teams.includes(target.teamId))
}

// Refresh authorization in one batch while nobody can change it. The company itself is locked FOR KEY SHARE and
// no more: saves hold it while they wait for a session, which this holds. Different workers have independent cursors, never a destructive pop.
async function deliver(db: PoolClient, tenant: string, peers: Peer[], heartbeat: boolean) {
  await db.query(
    `SELECT set_config('mingle.tenant',id,true) FROM (SELECT id FROM tenants WHERE id=$1 FOR KEY SHARE) locked`,
    [tenant],
  )
  const after = peers.reduce((n, p) => (p.cursor < n ? p.cursor : n), peers[0].cursor)
  const events = await db.query<Notice & { position: string }>(
    `SELECT position, event_id AS "eventId",topic AS type,
    resource_id AS "resourceId",revision::float8 AS version,audience FROM realtime_events
    WHERE tenant_id=$1 AND position>$2 ORDER BY position LIMIT 128`,
    [tenant, after.toString()],
  )
  if (!events.rowCount && !heartbeat) return false
  const result = await db.query<Scope>(
    `SELECT s.digest,s.tenant_id AS tenant,s.member_id AS member,
    s.permission_version AS version,s.account_id AS account, m.roles->>'admin'='true' AS admin,
    ARRAY(SELECT room_id FROM room_members WHERE tenant_id=$1 AND member_id=m.id) AS rooms,
    ARRAY(SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=m.id) AS teams
    FROM sessions s JOIN tenants t ON t.id=s.tenant_id
    JOIN members m ON m.tenant_id=t.id AND m.id=s.member_id AND m.account_id=s.account_id
    WHERE s.digest=ANY($2::text[]) AND s.tenant_id=$1 AND s.managed AND s.surface='app' AND t.state='active'
      AND s.expires_at>clock_timestamp() AND s.idle_until>clock_timestamp()
      AND m.version=s.permission_version AND m.status='active'
    ORDER BY s.digest FOR KEY SHARE OF s`,
    [tenant, peers.map((p) => p.digest)],
  )
  const scopes = new Map(result.rows.map((r) => [r.digest, r]))
  // A session without a scope has ended. Only a change of its member by the company raises the version as well.
  const ended = peers.filter((p) => !scopes.has(p.digest))
  const versions = new Map<string, number>()
  if (ended.length) {
    const { rows } = await db.query<{ id: string; version: number }>(
      `SELECT id,version FROM members WHERE tenant_id=$1 AND id=ANY($2) AND status='active'`,
      [tenant, ended.map((p) => p.identity.member)],
    )
    for (const { id, version } of rows) versions.set(id, version)
  }
  for (const peer of peers) {
    const who = scopes.get(peer.digest)
    const { socket, identity } = peer
    if (
      !who ||
      who.account !== identity.account ||
      who.member !== identity.member ||
      who.version !== identity.version
    ) {
      // A session with a new permission version may reconnect. A revoked one must clear its UI.
      const changed = versions.has(identity.member) && versions.get(identity.member) !== identity.version
      socket.close(1008, who ? '' : changed ? 'member.changed' : 'session.revoked')
      continue
    }
    for (const event of events.rows) {
      const pos = BigInt(event.position)
      if (pos <= peer.cursor) continue
      peer.cursor = pos
      if (socket.readyState !== WebSocket.OPEN) break
      if (!allowed(who, event)) continue
      if (socket.bufferedAmount > 65536) {
        socket.close(1013)
        break
      }
      const { type, eventId, resourceId, version, audience } = event
      const readSeq = type === 'room.changed' && 'memberId' in audience ? audience.readSeq : undefined
      socket.send(JSON.stringify({ type, eventId, resourceId, version, readSeq }))
    }
  }
  return events.rowCount === 128
}

// companyOf is handed in: loading it opens its own connections, and other modules load this one for less.
export function connectSockets(
  server: Server,
  pool: Pool,
  companyOf: (session: string) => Promise<string>,
): { notify: (events: Notice[]) => void; close: () => void } {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const peers = new Set<Peer>()
  const running = new Set<string>()
  const pending = new Set<string>()
  const recheck = new Set<string>()
  function wake(tenant: string, heartbeat = false) {
    if (heartbeat) recheck.add(tenant)
    if (running.has(tenant)) {
      pending.add(tenant)
      return
    }
    const group = Array.from(peers).filter(
      (p) => p.identity.tenant === tenant && p.socket.readyState === WebSocket.OPEN,
    )
    const verifyNow = recheck.delete(tenant)
    if (!group.length) return
    running.add(tenant)
    void transaction(pool, tenant, (db) => deliver(db, tenant, group, verifyNow))
      .then((more) => {
        if (more) pending.add(tenant)
      })
      .catch((error: { code?: string }) => {
        // Somebody's work holds the company up. Nothing was sent, and the next round starts where this one did.
        if (['55P03', 'UNAVAILABLE'].includes(error.code ?? '')) recheck.add(tenant)
        else {
          console.error('Realtime delivery failed', reason(error))
          for (const peer of group) peer.socket.close(1011)
        }
      })
      .finally(() => {
        running.delete(tenant)
        if (pending.delete(tenant)) wake(tenant)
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
      void companyOf(digest)
        .then((company) => authenticate(pool, company, digest, ticket))
        .then((authenticated) => {
          if (socket.readyState !== WebSocket.OPEN) return
          if (!authenticated) return socket.close(1008)
          const { who, cursor } = authenticated
          clearTimeout(deadline)
          peer = { socket, digest, identity: who, alive: true, cursor }
          peers.add(peer)
          socket.send(JSON.stringify({ type: 'ready' }))
        })
        .catch((error) => {
          console.error('Realtime connection failed', reason(error))
          socket.close(1011)
        })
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
  // Local commits wake immediately. Remote commits and missed wakeups are
  // recovered by polling only companies with active sockets.
  let tick = 0
  const heartbeat = setInterval(() => {
    const verifyNow = ++tick % 5 === 0
    const tenants = new Set<string>()
    for (const peer of peers) {
      if (verifyNow) {
        if (!peer.alive) {
          peer.socket.terminate()
          continue
        }
        peer.alive = false
        if (peer.socket.readyState === WebSocket.OPEN) peer.socket.ping()
      }
      tenants.add(peer.identity.tenant)
    }
    for (const tenant of tenants) wake(tenant, verifyNow)
  }, 2000)
  heartbeat.unref()
  return {
    notify(events: Notice[]) {
      for (const tenant of new Set(events.map((e) => e.tenant))) wake(tenant)
    },
    /** The server is going away. Apps connect again by themselves, and read what they missed when they do. */
    close() {
      clearInterval(heartbeat)
      ws.close()
      for (const client of ws.clients) {
        client.close(1001)
        setTimeout(() => client.terminate(), 2000).unref()
      }
    },
  }
}
