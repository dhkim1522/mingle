import { reserve } from './throttle'
import { origin } from './config'
import { randomBytes } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import { type Access, type Login, audit, bind, empty, fail, ok, one, page, same, seal, tenant } from './core'
import { matches, hashPassword, secret, weak } from './password'
import { checkCode, enrollmentKey, protect, recover } from './totp'

export const none: Schema['Roles'] = { admin: false, hrAll: false, leadTeamIds: [], hrTeamIds: [] }
// Reauthentication is only for an already authenticated principal. Never use
// this path to start a session or authenticate a caller-supplied account ID.
export async function verify(ctx: Access, password: string) {
  if (!ctx.auth.account_id) fail(401, 'UNAUTHENTICATED')
  const key = seal('reauth', ctx.surface, ctx.auth.account_id)
  await reserve(`login:${ctx.source}`, 300)
  const clear = await reserve(key, 5)
  const {
    rows: [row],
  } = await ctx.db.query(
    `SELECT password_hash FROM accounts WHERE surface=$1 AND id=$2 AND NOT archived AND temporary_until IS NULL FOR SHARE`,
    [ctx.surface, ctx.auth.account_id],
  )
  if (!(await matches(password, row?.password_hash))) fail(401, 'INVALID_CREDENTIALS')
  await clear()
}

type CredentialRow = Schema['Account'] & {
  password_hash: string
  company_id: string | null
  temporary_until: Date | null
  totp_secret: string | null
  totp_last: string | null
}

async function credentials(ctx: Access, input: Schema['Credentials']) {
  const email = input.email.toLowerCase()
  const key = seal('attempt', ctx.surface, email)
  await reserve(`login:${ctx.source}`, 300)
  const clear = await reserve(key, 5)
  // Company membership and credential updates share the same lock order.
  // The first lookup can only select a lock, never establish authorization.
  if (ctx.surface === 'app') {
    const {
      rows: [candidate],
    } = await ctx.db.query(
      "SELECT company_id FROM accounts WHERE email=$1 AND surface='app' AND NOT archived",
      [email],
    )
    if (candidate?.company_id) await bind(ctx, candidate.company_id, false)
  }
  const {
    rows: [row],
  } = await ctx.db.query<CredentialRow>(
    `SELECT id AS "accountId", email,password_hash,company_id,temporary_until,totp_secret,totp_last
     FROM accounts WHERE surface=$1 AND email=$2 AND NOT archived FOR UPDATE`,
    [ctx.surface, email],
  )
  if (!(await matches(input.password, row?.password_hash))) fail(401, 'INVALID_CREDENTIALS')
  await clear()
  let version: number | undefined
  let requiresOtp = ctx.surface === 'platform' || !!row.totp_secret
  if (ctx.surface === 'app') {
    if (!row.company_id || row.company_id !== ctx.tenant) fail(401, 'INVALID_CREDENTIALS')
    const {
      rows: [membership],
    } = await ctx.db.query<{ roles: Schema['Roles']; version: number; owner: boolean }>(
      `SELECT m.version,m.roles,m.is_owner AS owner FROM members m JOIN tenants t ON t.id=m.tenant_id
       WHERE m.tenant_id=$1 AND m.account_id=$2 AND t.state='active' AND m.status='active'`,
      [ctx.tenant, row.accountId],
    )
    if (!membership) fail(401, 'INVALID_CREDENTIALS')
    version = membership.version
    const { admin, hrAll, hrTeamIds } = membership.roles
    requiresOtp ||= membership.owner || admin || hrAll || hrTeamIds.length > 0
  }
  if (row.temporary_until && row.temporary_until.getTime() <= Date.now()) fail(403, 'TEMP_EXPIRED')
  return { row, version, requiresOtp }
}

async function challenge(ctx: Access, body: Schema['LoginStep']) {
  if (ctx.auth.account_id) await rotate(ctx)
  return ok(body, 202)
}

async function login(ctx: Access, input: Schema['Credentials']) {
  const { row, version, requiresOtp } = await credentials(ctx, input)
  const { db } = ctx
  const { accountId, email } = row
  const { newPassword, otp } = input
  if (row.temporary_until) {
    if (!newPassword) return challenge(ctx, { step: 'change' })
    if (
      [...newPassword].length < 15 ||
      [...newPassword].length > 128 ||
      newPassword === input.password ||
      weak(newPassword, email)
    )
      fail(422, 'PASSWORD_REJECTED')
  } else if (newPassword !== undefined) fail(422, 'PASSWORD_REJECTED')

  if (requiresOtp) {
    const otpKey = seal('otp-attempt', ctx.surface, accountId)
    const finalBinding = seal('account-factor', ctx.surface, accountId)
    if (ctx.auth.account_id) await rotate(ctx)
    // A password reset, account change, role change or browser change invalidates the enrollment.
    const enrollment = seal('pending-factor', ctx.sid, ctx.surface, accountId, row.password_hash, version)
    if (!otp) {
      if (row.totp_secret) return challenge(ctx, { step: 'verify' })
      const key = randomBytes(20)
      await db.query('UPDATE sessions SET totp_pending=$2,totp_for=$3 WHERE digest=$1', [
        ctx.sid,
        protect(key, enrollment),
        enrollment,
      ])
      return challenge(ctx, { step: 'enroll', secret: enrollmentKey(key) })
    }
    const clearOtp = await reserve(otpKey, 5)
    const session = ctx.auth as Login & { totp_pending: string | null; totp_for: string | null }
    const key = row.totp_secret
      ? recover(row.totp_secret, finalBinding)
      : session.totp_pending && session.totp_for === enrollment
        ? recover(session.totp_pending, enrollment)
        : fail(401, 'INVALID_OTP')
    const accepted = checkCode(key, otp, Number(row.totp_last ?? -1))
    if (accepted === undefined) fail(401, 'INVALID_OTP')
    await db.query('UPDATE accounts SET totp_last=$2,totp_secret=coalesce(totp_secret,$3) WHERE id=$1', [
      accountId,
      accepted,
      row.totp_secret ?? protect(key, finalBinding),
    ])
    await clearOtp()
  }

  // No password or enrollment change is committed until every required factor
  // succeeds. Neither challenge tokens nor the temporary password grant a session.
  if (row.temporary_until && newPassword) {
    const changed = await db.query(
      'UPDATE accounts SET password_hash=$2,temporary_until=NULL WHERE id=$1 AND temporary_until>clock_timestamp()',
      [accountId, await hashPassword(newPassword)],
    )
    if (!changed.rowCount) fail(403, 'TEMP_EXPIRED')
    await db.query('DELETE FROM sessions WHERE account_id=$1', [accountId])
  }
  await rotate(ctx, accountId, undefined, version)
  if (ctx.surface === 'app') return ok({ accountId, email })
  await db.query("INSERT INTO global_activity(owner_id,action,result) VALUES($1,'login','allowed')", [
    accountId,
  ])
  return ok({ ownerId: accountId, expiresAt: ctx.auth.expires_at }, 201)
}

export const cookieName = (surface: string) => (surface === 'app' ? '__Host-mingle' : '__Host-mingle-owner')
async function rotate(ctx: Access, account?: string, member?: string, version?: number) {
  const platform = ctx.surface === 'platform'
  const raw = secret()
  if (ctx.sid) await ctx.db.query('DELETE FROM sessions WHERE digest=$1', [ctx.sid])
  ctx.sid = seal('session', raw)
  ctx.auth = await one<Login>(
    ctx.db,
    `INSERT INTO sessions(digest,surface,account_id,tenant_id,member_id,permission_version,expires_at,idle_until,managed)
 VALUES($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,now()+$8::interval),now()+$9::interval,true) RETURNING *`,
    [
      ctx.sid,
      ctx.surface,
      account,
      account && !platform ? ctx.tenant : null,
      member,
      version,
      member ? ctx.auth.expires_at : null,
      account ? (platform ? '2 hours' : '12 hours') : '30 minutes',
      platform ? '10 minutes' : '30 minutes',
    ],
  )
  ctx.cookie = raw
}
export async function authenticate(ctx: Access, req: Request, access: string) {
  const prefix = `${cookieName(ctx.surface)}=`
  const raw = req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(prefix))
    ?.slice(prefix.length)
  if (raw) {
    ctx.sid = seal('session', raw)
    // Lock the company before the session. Suspending a member uses the same order.
    // This lookup only chooses a lock. The locked session and membership decide access below.
    if (access === 'member' || access === 'admin' || access === 'hr' || ctx.op === 'selectMembership') {
      const candidate = await ctx.db.query(
        "SELECT tenant_id FROM sessions WHERE digest=$1 AND surface='app'",
        [ctx.sid],
      )
      // Attendance writers share the company policy snapshot. current() locks
      // just their own membership, so colleagues can clock in concurrently.
      const exclusive =
        req.method !== 'GET' &&
        !['clockIn', 'clockOut', 'issueSocketTicket', 'selectMembership'].includes(ctx.op)
      if (candidate.rows[0]?.tenant_id) await bind(ctx, candidate.rows[0].tenant_id, exclusive)
    }
    ctx.auth = (
      await ctx.db.query(
        `SELECT * FROM sessions WHERE digest=$1 AND surface=$2 AND managed
   AND expires_at>clock_timestamp() AND idle_until>clock_timestamp() FOR UPDATE`,
        [ctx.sid, ctx.surface],
      )
    ).rows[0]
  }
  if (ctx.op === 'getCsrf') {
    if (!ctx.auth) {
      await reserve(`csrf:${ctx.source}`, 500)
      await rotate(ctx)
    }
    return ok({ token: seal('csrf', ctx.surface, ctx.cookie ?? raw) })
  }
  if (!ctx.auth) fail(401, 'UNAUTHENTICATED')
  if (
    req.method !== 'GET' &&
    (req.headers.origin !== origin || !same(req.get('X-CSRF-Token') ?? '', seal('csrf', ctx.surface, raw)))
  )
    fail(403, 'CSRF')
  if (access !== 'public' && !ctx.auth.account_id) fail(401, 'UNAUTHENTICATED')
  if (access === 'member' || access === 'admin' || access === 'hr') {
    const { tenant_id, member_id } = ctx.auth
    if (!tenant_id || !member_id || req.get('X-Membership-Id') !== member_id) fail(409, 'MEMBERSHIP_CHANGED')
    if (ctx.tenant !== tenant_id) fail(409, 'MEMBERSHIP_CHANGED')
    const member = await current(ctx, member_id)
    if (member.version !== ctx.auth.permission_version) fail(409, 'MEMBERSHIP_CHANGED')
    if (access === 'admin' && !member.roles.admin) fail(403, 'FORBIDDEN')
    if (access === 'hr' && !member.roles.hrAll && !member.roles.hrTeamIds.length) fail(403, 'FORBIDDEN')
  } else if (access === 'tenantOwner') {
    const auth = ctx.auth
    if (
      !auth.scope_id ||
      !auth.tenant_id ||
      auth.scope_id !== req.get('X-Tenant-Session') ||
      !auth.scope_end ||
      auth.scope_end.getTime() <= Date.now()
    )
      fail(403, 'SCOPE_EXPIRED')
    ctx.scope = auth.scope_id
    await bind(ctx, auth.tenant_id, req.method !== 'GET')
    if (ctx.params.id && ['changeTenant', 'recoverTenant'].includes(ctx.op) && ctx.params.id !== ctx.tenant)
      fail(404, 'NOT_FOUND')
  } else if (!['public', 'owner', 'account'].includes(access)) fail(403, 'FORBIDDEN')
  if (ctx.op !== 'issueSocketTicket' && ctx.op !== 'getMe') {
    await ctx.db.query('UPDATE sessions SET idle_until=now()+$2::interval WHERE digest=$1', [
      ctx.sid,
      ctx.surface === 'platform' ? '10 minutes' : '30 minutes',
    ])
  }
}

type MemberContext = Access & { isOwner?: boolean }
async function current(ctx: MemberContext, id: string) {
  const row = await one<{ roles: Schema['Roles']; version: number; owner: boolean }>(
    ctx.db,
    `SELECT m.roles,m.version,m.is_owner AS owner FROM members m JOIN tenants t ON t.id=m.tenant_id
 JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id AND a.surface='app' AND NOT a.archived
 WHERE m.tenant_id=$1 AND m.id=$2 AND m.account_id=$3 AND m.status='active' AND t.state='active'
 AND a.temporary_until IS NULL ${['clockIn', 'clockOut'].includes(ctx.op) ? 'FOR UPDATE OF m' : ''}`,
    [ctx.tenant, id, ctx.auth.account_id],
  )
  ctx.member = id
  ctx.roles = row.roles
  ctx.isOwner = row.owner
  return row
}
async function session(ctx: MemberContext): Promise<Schema['Session']> {
  const company = await tenant(ctx)
  return {
    owner: ctx.isOwner === true,
    hrPermissions:
      ctx.roles.hrAll || ctx.roles.hrTeamIds.length
        ? (ctx.roles.hrPermissions ?? ['records', 'attendance', 'leave'])
        : [],
    membership: { membershipId: ctx.member, tenantId: company.id, tenantName: company.name },
    expiresAt: ctx.auth.expires_at.toISOString(),
    permissionVersion: ctx.auth.permission_version ?? 1,
    timeZone: company.timeZone,
    theme: company.theme,
    leadTeamIds: ctx.roles.leadTeamIds,
    hrAll: ctx.roles.hrAll,
    hrTeamIds: ctx.roles.hrTeamIds,
    menus: [
      'chat',
      'tasks',
      'directory',
      'approvals',
      'attendance',
      ...(ctx.roles.admin ? ['admin' as const] : []),
      ...(ctx.roles.hrAll || ctx.roles.hrTeamIds.length ? ['hr' as const] : []),
    ],
  }
}
export async function logout(ctx: Access) {
  await ctx.db.query('DELETE FROM sessions WHERE digest=$1', [ctx.sid])
  ctx.cookie = ''
  return empty
}
export async function security(ctx: Access) {
  const { db, sid, surface, auth } = ctx
  if (!auth.account_id) fail(401, 'UNAUTHENTICATED')
  const info = await one<Schema['AccountSecurity']>(
    db,
    `SELECT email, totp_secret IS NOT NULL AS "mfaEnabled",
      (SELECT count(*)::int FROM sessions WHERE account_id=$1 AND surface=$2 AND digest<>$3
       AND managed AND expires_at>clock_timestamp() AND idle_until>clock_timestamp()) AS "otherSessions"
      FROM accounts WHERE id=$1 AND surface=$2 AND NOT archived AND temporary_until IS NULL`,
    [auth.account_id, surface, sid],
  )
  if (ctx.op.startsWith('get')) return ok(info)
  const input = ctx.body as Schema['SecurityAction']
  await verify(ctx, input.password)
  const changing = input.action === 'password'
  if (changing) {
    if (!input.newPassword || input.newPassword === input.password || weak(input.newPassword, info.email))
      fail(422, 'PASSWORD_REJECTED')
    await db.query('UPDATE accounts SET password_hash=$2 WHERE id=$1', [
      auth.account_id,
      await hashPassword(input.newPassword),
    ])
  }
  await db.query('DELETE FROM sessions WHERE account_id=$1 AND surface=$2 AND ($3 OR digest<>$4)', [
    auth.account_id,
    surface,
    changing,
    sid,
  ])
  const action = changing ? 'passwordChanged' : 'otherSessionsEnded'
  if (surface === 'platform')
    await db.query("INSERT INTO global_activity(owner_id,action,result) VALUES($1,$2,'allowed')", [
      auth.account_id,
      action,
    ])
  else await audit(ctx, action, 'membership', ctx.member)
  if (changing) ctx.cookie = ''
  return empty
}

export async function identity(ctx: Access) {
  const { db, body } = ctx
  switch (ctx.op) {
    case 'login':
    case 'loginOwner':
      return login(ctx, body as Schema['Credentials'])
    case 'getAccount':
      return ok(
        await one(
          ctx.db,
          `SELECT id AS "accountId",email FROM accounts WHERE id=$1 AND surface='app' AND NOT archived`,
          [ctx.auth.account_id],
        ),
      )
    case 'listMemberships':
      return ok(page(ctx, (await db.query('SELECT * FROM login_routes($1)', [ctx.sid])).rows))
    case 'selectMembership': {
      const { membershipId } = body as Schema['Select']
      const row = await one<Schema['Membership']>(
        db,
        'SELECT * FROM login_routes($1) WHERE "membershipId"=$2',
        [ctx.sid, membershipId],
      )
      if (ctx.tenant !== row.tenantId || ctx.auth.tenant_id !== row.tenantId) fail(409, 'MEMBERSHIP_CHANGED')
      const member = await current(ctx, membershipId)
      if (ctx.auth.permission_version !== member.version) fail(409, 'MEMBERSHIP_CHANGED')
      await rotate(ctx, ctx.auth.account_id ?? undefined, membershipId, member.version)
      return ok(await session(ctx), 201)
    }
    case 'logout':
      return logout(ctx)
    case 'getMe':
      return ok(await session(ctx))
    case 'issueSocketTicket': {
      const ticket = secret()
      const row = await one<{ expiresAt: Date }>(
        db,
        `INSERT INTO tickets(digest,session_digest,expires_at)
       VALUES ($1,$2,now()+interval '60 seconds') RETURNING expires_at AS "expiresAt"`,
        [seal('ticket', ticket), ctx.sid],
      )
      return ok({ ticket, ...row }, 201)
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}
