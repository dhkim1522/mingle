import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import { type Access, type Login, bind, clean, empty, fail, ok, one, page, same, seal, tenant } from './core'
import { host, port, origin, pilot } from './config'
import { deliver } from './pilot-mail'
import { matches, hashPassword, secret, weak } from './password'
import { redeem } from './invite'

export const none: Schema['Roles'] = { admin: false, hrAll: false, leadTeamIds: [], hrTeamIds: [] }
const attempts = new Map<string, number[]>()
function rate(key: string, limit: number, quiet = false) {
  const now = Date.now()
  const entries = (attempts.get(key) ?? []).filter((n) => n > now - 900000)
  if (entries.length >= limit) return quiet ? false : fail(429, 'RATE_LIMIT')
  attempts.set(key, [...entries, now])
  return true
}
setInterval(() => {
  for (const [k, list] of attempts) if (list[list.length - 1] < Date.now() - 900000) attempts.delete(k)
}, 900000).unref()

export async function mail(ctx: Access, email: string, route: 'reset' | 'invite', token: string) {
  if (pilot) return deliver(ctx, email, route, token)
  const subject = route === 'invite' ? '밍글 회사 초대' : '밍글 비밀번호 재설정'
  const response = await fetch(`http://${host}:${port + 2}/api/v1/send`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      From: { Email: 'local@mingle.invalid', Name: '밍글' },
      To: [{ Email: email }],
      Subject: subject,
      Text: `${subject}\n\n${origin}/${route}#token=${token}\n\n직접 요청하지 않은 경우 이 메일을 무시해 주세요.`,
    }),
  })
  if (!response.ok) fail(503, 'MAIL_UNAVAILABLE')
}

export async function newPassword(pw: string, email: string) {
  if (weak(pw, email)) fail(422, 'PASSWORD_REJECTED')
  return hashPassword(pw)
}
export async function createAccount(ctx: Access, input: Schema['Signup']) {
  const email = input.email.toLowerCase()
  const displayName = clean(input.displayName)
  if (email.length > 254) fail(422, 'INVALID_INPUT')
  const hash = await newPassword(input.password, email)
  const {
    rows: [user],
  } = await ctx.db.query<Schema['Account']>(
    `INSERT INTO accounts(email,password_hash,display_name,surface)
     VALUES($1,$2,$3,'app') ON CONFLICT DO NOTHING RETURNING id AS "accountId",email`,
    [email, hash, displayName],
  )
  if (!user) fail(409, 'ACCOUNT_EXISTS')
  return user
}
export async function verify(ctx: Access, password: string, email?: string) {
  const key = seal('attempt', ctx.surface, email ?? ctx.auth.account_id)
  rate('login:' + ctx.source, 300)
  rate(key, 5)
  const {
    rows: [row],
  } = await ctx.db.query(
    `SELECT id AS "accountId", email,password_hash FROM accounts WHERE surface=$1 AND
      (($2::text IS NOT NULL AND email=$2) OR ($2 IS NULL AND id=$3)) FOR SHARE`,
    [ctx.surface, email, ctx.auth.account_id],
  )
  if (!(await matches(password, row?.password_hash))) fail(401, 'INVALID_CREDENTIALS')
  attempts.delete(key)
  return { accountId: row.accountId, email: row.email } as Schema['Account']
}
export const cookieName = (surface: string) => (surface === 'app' ? '__Host-mingle' : '__Host-mingle-owner')
async function rotate(ctx: Access, account?: string, member?: string, version?: number) {
  const platform = ctx.surface === 'platform'
  const raw = secret()
  if (ctx.sid) await ctx.db.query('DELETE FROM sessions WHERE digest=$1', [ctx.sid])
  ctx.sid = seal('session', raw)
  ctx.auth = await one<Login>(
    ctx.db,
    `INSERT INTO sessions(digest,surface,account_id,tenant_id,member_id,permission_version,expires_at,idle_until)
 VALUES($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,now()+$8::interval),now()+$9::interval) RETURNING *`,
    [
      ctx.sid,
      ctx.surface,
      account,
      member ? ctx.tenant : null,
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
  const prefix = cookieName(ctx.surface) + '='
  const raw = req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(prefix))
    ?.slice(prefix.length)
  if (raw) {
    ctx.sid = seal('session', raw)
    // Lock the company before the session. Suspending a member uses the same order.
    // This lookup only chooses a lock. The locked session and membership decide access below.
    if (access === 'member' || access === 'admin' || access === 'hr') {
      const candidate = await ctx.db.query(
        "SELECT tenant_id FROM sessions WHERE digest=$1 AND surface='app'",
        [ctx.sid],
      )
      if (candidate.rows[0]?.tenant_id) await bind(ctx, candidate.rows[0].tenant_id, req.method !== 'GET')
    }
    ctx.auth = (
      await ctx.db.query(
        `SELECT * FROM sessions WHERE digest=$1 AND surface=$2
   AND expires_at>clock_timestamp() AND idle_until>clock_timestamp() FOR UPDATE`,
        [ctx.sid, ctx.surface],
      )
    ).rows[0]
  }
  if (ctx.op === 'getCsrf') {
    if (!ctx.auth) {
      rate('csrf:' + ctx.source, 500)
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
    if (
      ctx.params.id &&
      ['changeTenant', 'reissueBootstrap'].includes(ctx.op) &&
      ctx.params.id !== ctx.tenant
    )
      fail(404, 'NOT_FOUND')
  } else if (!['public', 'owner', 'account'].includes(access)) fail(403, 'FORBIDDEN')
  if (ctx.op !== 'issueSocketTicket' && ctx.op !== 'getMe') {
    await ctx.db.query('UPDATE sessions SET idle_until=now()+$2::interval WHERE digest=$1', [
      ctx.sid,
      ctx.surface === 'platform' ? '10 minutes' : '30 minutes',
    ])
  }
}

async function current(ctx: Access, id: string) {
  const row = await one<{ roles: Schema['Roles']; version: number }>(
    ctx.db,
    `SELECT m.roles,m.version FROM members m JOIN tenants t ON t.id=m.tenant_id
 WHERE m.tenant_id=$1 AND m.id=$2 AND m.account_id=$3 AND m.status='active' AND t.state='active'`,
    [ctx.tenant, id, ctx.auth.account_id],
  )
  ctx.member = id
  ctx.roles = row.roles
  return row
}
async function session(ctx: Access): Promise<Schema['Session']> {
  const company = await tenant(ctx)
  return {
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
export async function identity(ctx: Access) {
  const { db, body } = ctx
  switch (ctx.op) {
    case 'login':
    case 'loginOwner': {
      const input = body as Schema['Credentials']
      const user = await verify(ctx, input.password, input.email.toLowerCase())
      await rotate(ctx, user.accountId)
      if (ctx.surface === 'app') return ok(user)
      await db.query("INSERT INTO global_activity(owner_id,action,result) VALUES($1,'login','allowed')", [
        user.accountId,
      ])
      return ok({ ownerId: user.accountId, expiresAt: ctx.auth.expires_at }, 201)
    }
    case 'getAccount':
      return ok(
        await one(ctx.db, `SELECT id AS "accountId",email FROM accounts WHERE id=$1 AND surface='app'`, [
          ctx.auth.account_id,
        ]),
      )
    case 'registerAccount':
    case 'registerInvited': {
      rate('register:' + ctx.source, 30)
      rate('register', 180)
      const user =
        ctx.op === 'registerAccount'
          ? await createAccount(ctx, ctx.body as Schema['Signup'])
          : ((await redeem(ctx)).body as Schema['Account'])
      await rotate(ctx, user.accountId)
      return ok(user, 201)
    }
    case 'previewInvitation':
    case 'acceptInvitation':
      return redeem(ctx)
    case 'listMemberships':
      return ok(page(ctx, (await db.query('SELECT * FROM login_routes($1)', [ctx.sid])).rows))
    case 'selectMembership': {
      const { membershipId } = body as Schema['Select']
      const row = await one<Schema['Membership']>(
        db,
        'SELECT * FROM login_routes($1) WHERE "membershipId"=$2',
        [ctx.sid, membershipId],
      )
      await bind(ctx, row.tenantId)
      const member = await current(ctx, membershipId)
      await rotate(ctx, ctx.auth.account_id ?? undefined, membershipId, member.version)
      return ok(await session(ctx), 201)
    }
    case 'logout':
      return logout(ctx)
    case 'getMe':
      return ok(await session(ctx))
    case 'requestReset': {
      const email = (body as Schema['Email']).email.toLowerCase()
      rate('resets:' + ctx.source, 40)
      if (pilot && (!email.endsWith('.test') || email.length > 160)) fail(422, 'PILOT_RESET')
      if (!rate(seal('reset-count', email), 3, true)) return empty
      const token = secret()
      const result = await db.query(
        `INSERT INTO resets(digest,account_id,expires_at)
       SELECT $2,id,now()+interval '30 minutes' FROM accounts WHERE email=$1 AND surface='app'
       ON CONFLICT(account_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`,
        [email, seal('reset', token)],
      )
      if (result.rowCount) await mail(ctx, email, 'reset', token)
      return empty
    }
    case 'confirmReset': {
      const input = body as Schema['Reset']
      const {
        rows: [account],
      } = await db.query(
        `DELETE FROM resets r USING accounts a WHERE r.digest=$1 AND r.expires_at>clock_timestamp()
     AND a.id=r.account_id AND a.surface='app' RETURNING a.id,a.email`,
        [seal('reset', input.token)],
      )
      if (!account) fail(422, 'INVALID_TOKEN')
      const hash = await newPassword(input.newPassword, account.email)
      await db.query('UPDATE accounts SET password_hash=$1 WHERE id=$2', [hash, account.id])
      await db.query('DELETE FROM sessions WHERE account_id=$1', [account.id])
      if (account.id === ctx.auth.account_id) ctx.cookie = ''
      return empty
    }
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
