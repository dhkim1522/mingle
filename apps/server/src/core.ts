import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { setTimeout as pause } from 'node:timers/promises'
import type { PoolClient } from 'pg'
import { appSecrets } from './config'
import type { WorkDetail } from './work-history'

export type Notice = {
  tenant: string
  type: Schema['PresenceEvent']['type']
  eventId: string
  resourceId: string
  version: number
  audience:
    | { roomId: string }
    | { teamId: string }
    | { memberId: string; readSeq?: number }
    | { admins: true }
    | { company: true }
    | { everyone: true }
}
export interface Context {
  db: PoolClient
  tenant: string
  member: string
  roles: Schema['Roles']
  op: string
  params: Record<string, string>
  query: Record<string, string>
  body: unknown
  match?: string
  requestId: string
  /** Only looks, at the company as it was at one moment, and holds no lock on it. */
  snapshot?: boolean
}
/** What background work has: a company and its connection, but nobody asking. */
export type Company = Pick<Context, 'db' | 'tenant'>
/** A job that failed is judged like any other refusal: by an attempt, which records it where that is due. */
export type Prepared = { result: unknown } | { error: unknown }
export interface Access extends Context {
  source: string
  sid: string
  auth: Login
  surface: 'app' | 'platform'
  scope?: string
  // The company access an operator's screen says it is in; see confirm() in platform.ts.
  claimed?: string
  // What the operator gave for this request; kept with the company's audit.
  reason?: string
  events: Notice[]
  cookie?: string
  cookieUntil?: Date
  nativeApp?: boolean
  mail?: boolean
  /** A company mail was queued; its delivery starts once it can no longer be taken back. */
  companyMail?: boolean
  /** Mail files were deleted for good; the stored ones are removed after the commit. */
  mailFilesGone?: boolean
  /** Runs in its own transaction once the reply is sent, so its work cannot be timed. */
  after?: (ctx: Access) => Promise<void>
  onRollback?: () => Promise<void>
  /** Counts a file that is about to be held in memory; throws when it has to wait. */
  hold?: (bytes: number) => void
  /** Files were deleted for good. What is stored for them goes once this commits. */
  purged?: boolean
  /** What the jobs given to prepare() found out before this attempt, by the key each was asked for with. */
  prepared?: Map<string, Prepared>
  /** What once() did for this request, whichever attempt it was. */
  done?: Map<string, unknown>
  /** Files stored for this request. They are removed unless an attempt that keeps them commits. */
  stored?: Array<{ tenant: string; id: string }>
  keeps?: boolean
}
/** Looking something up came across a record that is due. See due(). */
export class Due extends Error {}
/**
 * Some records are written down by whoever looks first. That needs the company as it is now, so the request
 * starts again and takes its turn. Only call this when there is something to write.
 */
export function due(ctx: Pick<Context, 'snapshot'>) {
  if (ctx.snapshot) throw new Due('Due')
}
/**
 * Work that waits for something else than the database, and so must not hold up the company. The request is
 * given up here, its transaction and connection end, the job runs, and the request starts again with the
 * result. It is judged anew then.
 */
export class Preparation extends Error {
  constructor(
    readonly key: string,
    readonly job: () => Promise<unknown>,
  ) {
    super('Preparation')
  }
}
/**
 * The result of the job, which runs outside the transaction and once for each key in a request. The key names
 * what the job depends on, so a result is never used once that has changed.
 */
export function prepare<T>(ctx: Access, key: string, job: () => Promise<T>) {
  const done = ctx.prepared?.get(key)
  if (!done) throw new Preparation(key, job)
  if ('error' in done) throw done.error
  return done.result as T
}
/** For what must count once although the request may run several times, such as an attempt to sign in. */
export async function once<T>(ctx: Access, key: string, job: () => Promise<T>) {
  if (!ctx.done?.has(key)) {
    const result = await job()
    if (!ctx.done) return result
    ctx.done.set(key, result)
  }
  return ctx.done.get(key) as T
}
export interface Login {
  surface: 'app' | 'platform'
  account_id: string | null
  tenant_id: string | null
  member_id: string | null
  permission_version: number | null
  expires_at: Date
  scope_id: string | null
  scope_end: Date | null
  scope_reason: string | null
  last_scope: string | null
  last_tenant: string | null
}
export type Reply = { status: number; body?: unknown; download?: { bytes: Buffer; name: string } }
export class ApiFailure extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code)
  }
}
export function fail(status: number, code: string): never {
  throw new ApiFailure(status, code)
}
export const ok = (body: unknown, status = 200): Reply => ({ status, body })
export const empty: Reply = { status: 204 }
export const tag = (version: number) => `"v${version}"`
export function check(ctx: Context, version: number) {
  checkTag(ctx, tag(version))
}
export function checkTag(ctx: Context, etag: string) {
  if (!ctx.match) fail(428, 'PRECONDITION_REQUIRED')
  if (ctx.match !== etag) fail(412, 'VERSION_CONFLICT')
}
export function clean(text: string, max = 100) {
  const value = text.trim()
  if (!value || [...value].length > max || value.includes('\0')) fail(422, 'INVALID_INPUT')
  return value
}
let key: string
export function seal(...parts: unknown[]) {
  key ??= appSecrets().signing
  return createHmac('sha256', key).update(JSON.stringify(parts)).digest('base64url')
}
export function same(a: string, b: string) {
  const left = Buffer.from(a),
    right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
function turn(ctx: Context) {
  const { cursor, limit = '30', ...filters } = ctx.query
  const { sid, scope, auth } = ctx as Access
  const sign = (offset: number) =>
    seal(
      'cursor',
      sid,
      scope,
      ctx.tenant,
      ctx.member,
      auth?.permission_version,
      ctx.op,
      ctx.params,
      filters,
      limit,
      offset,
    )
  const start = cursor ? Number(cursor.split('.')[0]) : 0
  if (cursor && (!Number.isSafeInteger(start) || start < 0 || cursor !== `${start}.${sign(start)}`))
    fail(400, 'INVALID_CURSOR')
  const end = start + Number(limit)
  return { start, end, next: `${end}.${sign(end)}` }
}
export function page<T>(ctx: Context, items: T[]) {
  const { start, end, next } = turn(ctx)
  return { items: items.slice(start, end), nextCursor: end < items.length ? next : null }
}
/** For lists that only grow: `read` takes its one page from the database, and one more to know of a next page. */
export async function pageFrom<T>(ctx: Context, read: (limit: number, offset: number) => Promise<T[]>) {
  const { start, end, next } = turn(ctx)
  const items = await read(end - start + 1, start)
  return { items: items.slice(0, end - start), nextCursor: items.length > end - start ? next : null }
}
/** `informed` hears of the same change another way and gets no second notice. */
export async function emit(
  ctx: Context,
  type: Notice['type'],
  resourceId: string,
  version: number,
  audience: Notice['audience'],
  assignedTo?: string | null,
  informed?: string,
) {
  if ((type === 'task.changed' || type === 'calendar.changed') && 'teamId' in audience) {
    const { rows } = await ctx.db.query(
      'SELECT member_id FROM team_members WHERE tenant_id=$1 AND team_id=$2 AND member_id<>ALL($3::text[])',
      [ctx.tenant, audience.teamId, [ctx.member, informed ?? '']],
    )
    await notify(
      ctx as Access,
      type === 'task.changed' ? 'task' : 'calendar',
      resourceId,
      rows.map((r) => r.member_id),
      type === 'task.changed' ? 'team' : 'calendar',
      assignedTo ? [assignedTo] : [],
      'assigned',
    )
  }
  const events = (ctx as Access).events
  events.push({ tenant: ctx.tenant, type, resourceId, version, audience, eventId: randomUUID() })
}
// What a save shares with others of its company is told by the lock on the company's row. FOR UPDATE keeps
// everybody else out, FOR KEY SHARE only those. See companyLock() for which save takes which.
const locks = { share: 'FOR KEY SHARE', read: '' }
/**
 * Saves that share the company never wait for each other, so in a busy company there is always one, and the row
 * alone would never be free. They come in through this gate, and whoever needs the company alone closes it.
 */
export const gate = (tenant: string) => `hashtextextended('gate:'||${tenant},0)`
/** Everybody else's saves wait this long at most, so that they still finish within a second. */
const patience = 800
const attempts = 6
/**
 * Takes the company alone. Saves under way finish within moments, and later ones wait behind the closed gate. If
 * one of them does not finish, the gate opens again and lets those who waited through, so it holds up this save
 * but not everybody. All attempts together take about six seconds.
 */
export async function companyAlone(db: PoolClient, tenant: string) {
  await takeTurns(db, tenant, ['alone'])
  const { rows } = await db.query<{ usual: string }>("SELECT current_setting('lock_timeout') AS usual")
  for (let attempt = 0; ; attempt++) {
    await db.query(`SAVEPOINT alone; SET LOCAL lock_timeout=${patience}`)
    const until = performance.now() + patience
    try {
      await db.query(`SELECT pg_advisory_xact_lock(${gate('$1')})`, [tenant])
      // What the gate took is no longer left for the row.
      const left = Math.max(1, Math.round(until - performance.now()))
      await db.query(`SET LOCAL lock_timeout=${left}`)
      const { rowCount } = await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR UPDATE', [tenant])
      await db.query("SELECT set_config('lock_timeout',$1,true)", [rows[0].usual])
      return !!rowCount
    } catch (error) {
      if ((error as { code?: string }).code !== '55P03' || attempt === attempts - 1) throw error
      await db.query('ROLLBACK TO SAVEPOINT alone')
      // Those who waited go first.
      await pause(200)
    }
  }
}
export async function bind(ctx: Access, tenant: string, use: keyof typeof locks | 'write' = 'write') {
  if (use === 'write' && !(await companyAlone(ctx.db, tenant))) fail(404, 'NOT_FOUND')
  const bound = await ctx.db.query(
    `SELECT set_config('mingle.tenant', id, true) FROM (SELECT id FROM tenants WHERE id=$1 ${use === 'write' ? '' : locks[use]}) locked`,
    [tenant],
  )
  if (!bound.rowCount) fail(404, 'NOT_FOUND')
  ctx.tenant = tenant
}
/**
 * Waits until nobody else is changing what the keys name, and keeps them out until this commits. Everybody asks
 * in the same order, so no two wait for each other. Read what they protect afterwards, not before. With `share`
 * only those who ask without it are kept out.
 */
export async function takeTurns(db: PoolClient, tenant: string, keys: string[], share = false) {
  for (const key of [...new Set(keys)].sort())
    await db.query(`SELECT pg_advisory_xact_lock${share ? '_shared' : ''}(hashtextextended($1,0))`, [
      `${key}:${tenant}`,
    ])
}
export async function one<T>(db: PoolClient, query: string, params: unknown[] = []): Promise<T> {
  return (await db.query(query, params)).rows[0] ?? fail(404, 'NOT_FOUND')
}
export async function tenant(ctx: Access) {
  const row = await one<Omit<Schema['Tenant'], 'etag'>>(
    ctx.db,
    'SELECT id,name,state,theme,domain,time_zone AS "timeZone",version FROM tenants WHERE id=$1',
    [ctx.tenant],
  )
  return { ...row, etag: tag(row.version) }
}
export async function audit(
  ctx: Access,
  action: string,
  target: string,
  id?: string,
  result = 'allowed',
  reason?: string,
  detail?: WorkDetail,
) {
  const owner = ctx.surface === 'platform'
  await ctx.db.query(
    `INSERT INTO audit(tenant_id,actor_type,actor_id,scope_id,action,target_type,target_id,reason,result,request_id,detail)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      ctx.tenant,
      owner ? 'owner' : 'member',
      owner ? ctx.auth.account_id : ctx.member,
      owner ? ctx.scope : null,
      action,
      target,
      id,
      reason ?? ctx.reason ?? (ctx.scope ? ctx.auth.scope_reason : null),
      result,
      ctx.requestId,
      detail,
    ],
  )
}
export async function change(
  ctx: Access,
  category: Schema['ChangeCategory'],
  action: Schema['AdminChange']['action'],
  version: number | null,
  id?: string,
  detail?: Schema['ChangeDetail'],
) {
  const actor =
    ctx.surface === 'platform'
      ? { kind: 'owner', displayName: '플랫폼 운영자' }
      : {
          kind: 'member',
          membershipId: ctx.member,
          displayName: (
            await one<{ display_name: string }>(
              ctx.db,
              'SELECT display_name FROM members WHERE tenant_id=$1 AND id=$2',
              [ctx.tenant, ctx.member],
            )
          ).display_name,
        }
  await ctx.db.query(
    'INSERT INTO changes(tenant_id,category,actor,action,version,detail) VALUES($1,$2,$3,$4,$5,$6)',
    [ctx.tenant, category, actor, action, version, detail],
  )
  await audit(ctx, ctx.op, category, id)
}

// Wake the existing tenant-scoped stream without sharing the affected account.
export function notifyAdmins(ctx: Access) {
  return emit(ctx, 'permissions.changed', ctx.tenant, 1, { admins: true })
}

export async function notify(
  ctx: Access,
  kind: Schema['Notification']['kind'],
  targetId: string,
  members: string[],
  category: Schema['NotificationCategory'] = kind === 'correction' ? 'attendance' : 'policy',
  specialMembers: string[] = [],
  specialCategory: Schema['NotificationCategory'] = category,
  mention = false,
) {
  if (!members.length) return
  const { rows } = await ctx.db.query(
    `INSERT INTO notices(tenant_id,member_id,kind,target_id,category,mention)
    SELECT tenant_id,id,$3,$4,CASE WHEN id=ANY($6::text[]) THEN $7::text ELSE $5::text END,$8 FROM members WHERE tenant_id=$1 AND id=ANY($2::text[]) AND status='active'
    RETURNING id,member_id`,
    [ctx.tenant, members, kind, targetId, category, specialMembers, specialCategory, mention],
  )
  if (['message', 'calendar', 'task'].includes(kind)) return
  for (const row of rows) {
    // A per-user invalidation carries no document or leave identifier.
    await emit(
      ctx,
      kind === 'policy' ? 'settings.changed' : kind === 'approval' ? 'approval.changed' : 'leave.changed',
      row.id,
      1,
      { memberId: row.member_id },
    )
  }
}
