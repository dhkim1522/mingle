import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import { origin, passwordLinksEnabled } from './config'
import {
  type Access,
  audit,
  bind,
  companyAlone,
  takeTurns,
  empty,
  fail,
  gate,
  type Login,
  notifyAdmins,
  ok,
  once,
  one,
  page,
  same,
  seal,
} from './core'
import { groupsChanged } from './groups'
import { secondStep } from './otp'
import { correct, newHash, passwordProblem, roomToCheck, secret } from './password'
import { mask, queueNotice, recordSignInChange } from './password-mail'
import { loginEmail, reserve, reserveLogin } from './throttle'

export const none: Schema['Roles'] = { admin: false, hrAll: false, leadTeamIds: [], hrTeamIds: [] }
async function countAttempt(ctx: Access, key: string) {
  roomToCheck()
  return reserveLogin(ctx.source, key)
}
// Reauthentication is only for an already authenticated principal. Never use
// this path to start a session or authenticate a caller-supplied account ID.
export async function verify(ctx: Access, password: string) {
  if (!ctx.auth.account_id) fail(401, 'UNAUTHENTICATED')
  const key = seal('reauth', ctx.surface, ctx.auth.account_id)
  const clear = await once(ctx, 'attempt', () => countAttempt(ctx, key))
  const {
    rows: [row],
  } = await ctx.db.query(
    `SELECT password_hash FROM accounts WHERE surface=$1 AND id=$2 AND NOT archived AND temporary_until IS NULL FOR SHARE`,
    [ctx.surface, ctx.auth.account_id],
  )
  if (!correct(ctx, password, row?.password_hash)) fail(401, 'INVALID_CREDENTIALS')
  await clear()
}

type CredentialRow = Schema['Account'] & {
  password_hash: string
  company_id: string | null
  temporary_until: Date | null
  member: string | null
  version: number | null
}

async function credentials(ctx: Access, input: Schema['Credentials']) {
  const email = loginEmail(input.email)
  const key = seal('attempt', email)
  const clear = await once(ctx, 'attempt', () => countAttempt(ctx, key))
  // Only a unique, active identifier may choose a realm. Never try a
  // second password hash or let a client choose a more privileged role.
  // Company membership and credential updates share the same lock order, so the
  // company is locked first. This lookup can only select a lock, never establish authorization.
  const { rows: candidates } = await ctx.db.query<{ surface: Access['surface']; tenant: string | null }>(
    `WITH candidates AS MATERIALIZED (
       SELECT surface,company_id FROM accounts WHERE email=$1 AND NOT archived LIMIT 2
     ), locked AS MATERIALIZED (
       SELECT id FROM tenants WHERE id=(SELECT min(company_id) FROM candidates HAVING count(*)=1) FOR KEY SHARE
     )
     SELECT c.surface,set_config('mingle.tenant',l.id,true) AS tenant
     FROM candidates c LEFT JOIN locked l ON l.id=c.company_id`,
    [email],
  )
  const realm = candidates.length === 1 ? candidates[0].surface : undefined
  if (
    !realm ||
    (ctx.op === 'loginOwner' && realm !== 'platform') ||
    (!input.email.includes('@') && realm !== 'platform')
  ) {
    correct(ctx, input.password)
    fail(401, 'INVALID_CREDENTIALS')
  }
  ctx.surface = realm
  if (realm === 'app') ctx.tenant = candidates[0].tenant ?? ''
  // The company lock keeps the membership unchanged until this request commits.
  const {
    rows: [row],
  } = await ctx.db.query<CredentialRow>(
    `SELECT a.id AS "accountId",a.email,a.password_hash,a.company_id,a.temporary_until,m.id AS member,m.version
     FROM accounts a
     LEFT JOIN tenants t ON t.id=a.company_id AND t.id=$3 AND t.state='active'
     LEFT JOIN members m ON m.tenant_id=t.id AND m.account_id=a.id AND m.status='active'
     WHERE a.surface=$1 AND a.email=$2 AND NOT a.archived FOR UPDATE OF a`,
    [ctx.surface, email, ctx.tenant],
  )
  if (!correct(ctx, input.password, row?.password_hash)) fail(401, 'INVALID_CREDENTIALS')
  await clear()
  let membership: { id: string; version: number } | undefined
  if (ctx.surface === 'app') {
    if (!row.company_id || row.company_id !== ctx.tenant || !row.member || row.version === null)
      fail(401, 'INVALID_CREDENTIALS')
    membership = { id: row.member, version: row.version }
  }
  if (row.temporary_until && row.temporary_until.getTime() <= Date.now()) fail(403, 'TEMP_EXPIRED')
  return { row, membership }
}

async function login(ctx: Access, input: Schema['Credentials']) {
  const { row, membership } = await credentials(ctx, input)
  const { db } = ctx
  const { accountId, email } = row
  const { newPassword } = input
  if (ctx.surface === 'app' && (input.otp ?? input.recoveryCode ?? input.ticket) !== undefined)
    fail(422, 'INVALID_INPUT')
  if (row.temporary_until) {
    if (!newPassword) {
      if (ctx.auth.account_id) await rotate(ctx)
      return ok({ step: 'change' } satisfies Schema['LoginStep'], 202)
    }
    const problem = passwordProblem(newPassword, email)
    if (problem) fail(422, problem)
    if (newPassword === input.password) fail(422, 'PASSWORD_REUSED')
  } else if (newPassword !== undefined) fail(422, 'PASSWORD_REJECTED')

  // A temporary password cannot grant a session until it has been replaced.
  if (row.temporary_until && newPassword) {
    const changed = await db.query(
      'UPDATE accounts SET password_hash=$2,temporary_until=NULL WHERE id=$1 AND temporary_until>clock_timestamp()',
      [accountId, newHash(ctx, newPassword)],
    )
    if (!changed.rowCount) fail(403, 'TEMP_EXPIRED')
    await db.query('DELETE FROM sessions WHERE account_id=$1', [accountId])
    if (ctx.surface === 'app') {
      await notifyAdmins(ctx)
      await groupsChanged(ctx)
    }
  }
  if (ctx.surface === 'platform') {
    const next = await secondStep(ctx, accountId, email, input)
    if (next) {
      if (ctx.auth.account_id) await rotate(ctx)
      return next
    }
  }
  // Only the server-selected, active membership can enter directly. Rotate once,
  // after the password change, and recheck the live permissions before commit.
  const member = input.startSession ? membership?.id : undefined
  await rotate(ctx, accountId, member, membership?.version)
  if (member) {
    const active = await current(ctx, member)
    if (active.version !== ctx.auth.permission_version) fail(409, 'MEMBERSHIP_CHANGED')
    return ok(session(ctx))
  }
  if (ctx.surface === 'app') return ok({ accountId, email })
  await db.query("INSERT INTO global_activity(owner_id,action,result) VALUES($1,'login','allowed')", [
    accountId,
  ])
  return ok({ ownerId: accountId, expiresAt: ctx.auth.expires_at }, 201)
}

export const cookieName = '__Host-mingle'
async function rotate(ctx: Access, account?: string, member?: string, version?: number) {
  const platform = ctx.surface === 'platform'
  // Installed apps keep one 30-day session with no separate idle limit. The user
  // agent only selects its length. Suspension, password and role changes still end it.
  const lasting = Boolean(ctx.nativeApp && account && !platform)
  const raw = secret()
  const previous = ctx.sid
  ctx.sid = seal('session', raw)
  ctx.auth = await one<Login>(
    ctx.db,
    `WITH expired AS (DELETE FROM sessions WHERE digest=$10)
     INSERT INTO sessions(digest,surface,account_id,tenant_id,member_id,permission_version,expires_at,idle_until,managed)
 VALUES($1,$2,$3,$4,$5,$6,coalesce($7::timestamptz,now()+$8::interval),
   CASE WHEN $11 THEN coalesce($7::timestamptz,now()+$8::interval) ELSE now()+$9::interval END,true) RETURNING *`,
    [
      ctx.sid,
      ctx.surface,
      account,
      account && !platform ? ctx.tenant : null,
      member,
      version,
      ctx.op === 'selectMembership' ? ctx.auth.expires_at : null,
      account ? (platform ? '2 hours' : lasting ? '30 days' : '12 hours') : '30 minutes',
      platform ? '10 minutes' : '30 minutes',
      previous || null,
      lasting,
    ],
  )
  ctx.cookie = raw
  ctx.cookieUntil = lasting ? ctx.auth.expires_at : undefined
}
export function sessionCookie(req: Request) {
  const prefix = `${cookieName}=`
  return req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(prefix))
    ?.slice(prefix.length)
}
// Sent as writes because of their body, but they only look something up.
const lookups = [
  'previewLeave',
  'previewApprovalRoute',
  'searchMessages',
  'searchMessageRooms',
  'searchMail',
  'searchDrive',
]
// These lock what they are about: a room, a task, an event, a place in the drive. They wait for a change of
// roles, policies or working hours, and hold it up until they are done, but no other save.
const besides = [
  'clockIn',
  'clockOut',
  'issueSocketTicket',
  ...lookups,
  'openRoom',
  'renameRoom',
  'leaveRoom',
  'inviteMembers',
  'sendMessage',
  'editMessage',
  'removeMessage',
  'forwardMessage',
  'advanceRead',
  'setRoomPreferences',
  'setRoomHidden',
  'postRoomNotice',
  'editRoomNotice',
  'endRoomNotice',
  'readNotification',
  'readNotifications',
  'createProject',
  'updateProject',
  'createTask',
  'updateTask',
  'createEvent',
  'updateEvent',
  'cancelEvent',
  'createCompanyEvent',
  'updateCompanyEvent',
  'cancelCompanyEvent',
  'createGroup',
  'editGroup',
  'deleteGroup',
  'renameDriveItem',
  'trashDriveItem',
  'moveDriveItem',
  'shareDriveFolder',
  'restoreDriveItem',
  'createDriveShare',
  'updateDriveShare',
  'createDriveFolder',
  'uploadDriveFile',
  'emptyDriveTrash',
]
// These change what belongs to the caller: the profile, the mailbox, the drafts. Each member's take turns, so
// they need no locks among themselves, and nobody else waits. A save that is in neither list waits for everybody.
const own = [
  'setMyPhoto',
  'removeMyPhoto',
  'setMyPhone',
  'setMyMenuOrder',
  'saveNotificationSettings',
  'upload',
  'createMailDraft',
  'saveMailDraft',
  'attachMailFile',
  'detachMailFile',
  'sendMailDraft',
  'cancelMailSend',
  'changeMail',
  'emptyMailTrash',
  'saveDraftRecovery',
  'discardDraftRecovery',
  'createDraft',
  'editDraft',
]
// None of these changes the caller's own session, so telling open windows about news never waits for one.
const keepsSession = [...besides, ...own]
function companyLock(ctx: Access, req: Request) {
  if (ctx.snapshot) return ''
  return req.method === 'GET' || ctx.op === 'selectMembership' || keepsSession.includes(ctx.op)
    ? 'FOR KEY SHARE'
    : 'FOR UPDATE'
}
/**
 * A read takes no company lock. It sees the company as it was at one moment instead, so it neither waits for
 * somebody's write nor holds one up.
 */
export const reads = (req: Request, op: string) => req.method === 'GET' || lookups.includes(op)
export async function authenticate(ctx: Access, req: Request, access: string) {
  const raw = sessionCookie(req)
  if (raw) {
    ctx.sid = seal('session', raw)
    // Lock the company before the session. Suspending a member uses the same order.
    // This lookup only chooses a company. The locked session and membership decide access below.
    if (access === 'member' || access === 'admin' || access === 'hr' || ctx.op === 'selectMembership') {
      // Clocking in relies on the policies that apply. current() locks just the
      // caller's own membership, so colleagues can clock in concurrently.
      const lock = companyLock(ctx, req)
      const company = "SELECT tenant_id AS id FROM sessions WHERE digest=$1 AND surface='app'"
      if (lock === 'FOR UPDATE' || own.includes(ctx.op)) {
        const { rows } = await ctx.db.query<{ id: string | null; member: string | null }>(
          company.replace('AS id', 'AS id,member_id AS member'),
          [ctx.sid],
        )
        const { id, member } = rows[0] ?? {}
        if (id && lock === 'FOR UPDATE') await companyAlone(ctx.db, id)
        // They line up here and not inside the gate, where whoever needs the company alone would wait for all.
        else if (id && member) await takeTurns(ctx.db, id, [`own:${member}`])
      }
      const locked = await ctx.db.query<{ tenant: string }>(
        `SELECT set_config('mingle.tenant',id,true) AS tenant FROM (${
          lock && lock !== 'FOR UPDATE'
            ? `WITH turn AS MATERIALIZED (
                 SELECT id,pg_advisory_xact_lock_shared(${gate('id')}) FROM (${company}) mine)
               SELECT t.id FROM tenants t JOIN turn ON turn.id=t.id ${lock} OF t`
            : `SELECT id FROM tenants WHERE id=(${company})`
        }) locked`,
        [ctx.sid],
      )
      ctx.tenant = locked.rows[0]?.tenant ?? ''
    }
    // Any subsequent denial rolls back the renewal. Probes, automatic directory
    // refreshes and socket traffic must never extend an idle session.
    const crossRealm = [
      'getCsrf',
      'getIdentity',
      'login',
      'checkPasswordLink',
      'requestPasswordLink',
      'completePasswordLink',
    ].includes(ctx.op)
    const renew =
      !crossRealm &&
      ![
        'getMe',
        'issueSocketTicket',
        'selectMembership',
        'getPushPreview',
        'listNotifications',
        'getNotificationSettings',
        'listMembers',
        'listInactiveMembers',
        'listGroups',
        'getMyPresence',
      ].includes(ctx.op)
    const valid = `digest=$1 AND (surface=$2 OR $3::boolean) AND managed
      AND expires_at>clock_timestamp() AND idle_until>clock_timestamp()`
    const idle = `CASE WHEN surface='platform' THEN interval '10 minutes' ELSE interval '30 minutes' END`
    // Only state transitions (rotation, logout, password, scope and membership
    // changes) lock the session exclusively, and so does every write that is not known to keep it.
    // Other requests take FOR KEY SHARE: they still wait for a transition in
    // progress and delay it until they commit, but never wait for each other.
    const transition = req.method !== 'GET' && !keepsSession.includes(ctx.op)
    const { rows } = await ctx.db.query<Login & { stale: boolean }>(
      `SELECT *,idle_until<now()+${idle}-interval '1 minute' AS stale FROM sessions WHERE ${valid}
       FOR ${transition ? 'UPDATE' : 'KEY SHARE'}`,
      [ctx.sid, ctx.surface, crossRealm],
    )
    const { stale, ...auth } = rows[0] ?? {}
    ctx.auth = (rows.length ? auth : undefined) as Login
    // Record use at most once a minute, and skip it while another request holds
    // the renewal. Only a row that is still valid is extended.
    if (renew && stale)
      await ctx.db.query(
        `UPDATE sessions SET idle_until=greatest(idle_until,now()+${idle}) WHERE digest=(
           SELECT digest FROM sessions WHERE ${valid} FOR NO KEY UPDATE SKIP LOCKED)`,
        [ctx.sid, ctx.surface, crossRealm],
      )
  }
  if (ctx.op === 'getCsrf') {
    if (!ctx.auth) {
      await reserve(`csrf:${ctx.source}`, 500)
      await rotate(ctx)
    }
    return ok({ token: seal('csrf', ctx.surface, ctx.cookie ?? raw) })
  }
  if (ctx.op === 'getIdentity' && !ctx.auth?.account_id) return empty
  if (!ctx.auth) fail(401, 'UNAUTHENTICATED')
  if (
    req.method !== 'GET' &&
    (req.headers.origin !== origin || !same(req.get('X-CSRF-Token') ?? '', seal('csrf', ctx.surface, raw)))
  )
    fail(403, 'CSRF')
  if (access !== 'public' && !ctx.auth.account_id) fail(401, 'UNAUTHENTICATED')
  if (ctx.op === 'getIdentity') {
    return ok({
      surface: ctx.auth.surface,
      membershipId: ctx.auth.member_id ?? undefined,
      expiresAt: ctx.auth.expires_at.toISOString(),
    } satisfies Schema['Identity'])
  }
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
    await bind(ctx, auth.tenant_id, ctx.snapshot ? 'read' : req.method === 'GET' ? 'share' : 'write')
  } else if (!['public', 'owner', 'account'].includes(access)) fail(403, 'FORBIDDEN')
  else ctx.claimed = req.get('X-Tenant-Session')
}

type Company = Pick<Schema['Tenant'], 'name' | 'theme' | 'timeZone'> & {
  logo: Schema['CompanyLogo'] | null
  menuOrder: Schema['MenuOrder'] | null
}
type MemberContext = Access & { isOwner?: boolean; company?: Company }
async function current(ctx: MemberContext, id: string) {
  const { roles, version, owner, ...company } = await one<
    Company & { roles: Schema['Roles']; version: number; owner: boolean }
  >(
    ctx.db,
    `SELECT m.roles,m.version,m.is_owner AS owner,t.name,t.theme,t.time_zone AS "timeZone",
 (SELECT jsonb_build_object('id',l.id,'mediaType',l.media_type,'width',l.width,'height',l.height)
  FROM company_logos l WHERE l.tenant_id=t.id) AS logo,
 (SELECT jsonb_strip_nulls(jsonb_build_object('pc',o.pc,'phone',o.phone))
  FROM member_menus o WHERE o.tenant_id=m.tenant_id AND o.member_id=m.id) AS "menuOrder" FROM members m JOIN tenants t ON t.id=m.tenant_id
 JOIN accounts a ON a.id=m.account_id AND a.company_id=m.tenant_id AND a.surface='app' AND NOT a.archived
 WHERE m.tenant_id=$1 AND m.id=$2 AND m.account_id=$3 AND m.status='active' AND t.state='active'
 AND a.temporary_until IS NULL ${['clockIn', 'clockOut'].includes(ctx.op) ? 'FOR NO KEY UPDATE OF m' : ''}`,
    [ctx.tenant, id, ctx.auth.account_id],
  )
  ctx.member = id
  ctx.roles = roles
  ctx.isOwner = owner
  ctx.company = company
  return { roles, version }
}
const workMenus: Schema['MenuList'] = [
  'chat',
  'mail',
  'tasks',
  'calendar',
  'drive',
  'directory',
  'approvals',
  'attendance',
]
// A name from another version, before a rollback or after a menu is removed, must not break the sign-in.
function knownMenus(order: Schema['MenuOrder']): Schema['MenuOrder'] {
  const known = (list?: Schema['MenuList']) => list?.filter((id) => workMenus.includes(id))
  const [pc, phone] = [known(order.pc), known(order.phone)]
  return { ...(pc?.length ? { pc } : {}), ...(phone?.length ? { phone } : {}) }
}
// current() read the company with the live permissions.
function session(ctx: MemberContext): Schema['Session'] {
  const { logo, menuOrder, ...company } = ctx.company ?? fail(401, 'UNAUTHENTICATED')
  return {
    ...(logo ? { logo } : {}),
    ...(menuOrder ? { menuOrder: knownMenus(menuOrder) } : {}),
    owner: ctx.isOwner === true,
    hrPermissions:
      ctx.roles.hrAll || ctx.roles.hrTeamIds.length
        ? (ctx.roles.hrPermissions ?? ['records', 'attendance', 'leave'])
        : [],
    membership: { membershipId: ctx.member, tenantId: ctx.tenant, tenantName: company.name },
    expiresAt: ctx.auth.expires_at.toISOString(),
    permissionVersion: ctx.auth.permission_version ?? 1,
    timeZone: company.timeZone,
    theme: company.theme,
    leadTeamIds: ctx.roles.leadTeamIds,
    hrAll: ctx.roles.hrAll,
    hrTeamIds: ctx.roles.hrTeamIds,
    menus: [
      'home',
      ...workMenus,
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
export async function security(ctx: MemberContext) {
  const { db, sid, surface, auth } = ctx
  if (!auth.account_id) fail(401, 'UNAUTHENTICATED')
  const recoverable = passwordLinksEnabled && surface === 'app'
  const { personalEmail, ...info } = await one<Schema['AccountSecurity'] & { personalEmail: string | null }>(
    db,
    `SELECT email,${passwordLinksEnabled ? 'personal_email' : 'NULL'} AS "personalEmail",
      (SELECT count(*)::int FROM sessions WHERE account_id=$1 AND surface=$2 AND digest<>$3
       AND managed AND expires_at>clock_timestamp() AND idle_until>clock_timestamp()) AS "otherSessions"
      FROM accounts WHERE id=$1 AND surface=$2 AND NOT archived AND temporary_until IS NULL`,
    [auth.account_id, surface, sid],
  )
  if (ctx.op.startsWith('get'))
    return ok({
      ...info,
      ...(recoverable ? { recovery: personalEmail ? { maskedEmail: mask(personalEmail) } : {} } : {}),
    } satisfies Schema['AccountSecurity'])
  const input = ctx.body as Schema['SecurityAction']
  await verify(ctx, input.password)
  const changing = input.action === 'password'
  if (changing) {
    if (!input.newPassword) fail(422, 'PASSWORD_REJECTED')
    const problem = passwordProblem(input.newPassword, info.email)
    if (problem) fail(422, problem)
    if (input.newPassword === input.password) fail(422, 'PASSWORD_REUSED')
    await db.query('UPDATE accounts SET password_hash=$2 WHERE id=$1', [
      auth.account_id,
      newHash(ctx, input.newPassword),
    ])
  }
  await db.query('DELETE FROM sessions WHERE account_id=$1 AND surface=$2 AND ($3 OR digest<>$4)', [
    auth.account_id,
    surface,
    changing,
    sid,
  ])
  const action = changing ? 'passwordChanged' : 'otherSessionsEnded'
  if (surface === 'platform' && changing) await recordSignInChange(ctx, auth.account_id, 'passwordChanged')
  else if (surface === 'platform')
    await db.query("INSERT INTO global_activity(owner_id,action,result) VALUES($1,$2,'allowed')", [
      auth.account_id,
      action,
    ])
  else {
    await audit(ctx, action, 'membership', ctx.member)
    if (changing) await queueNotice(ctx, auth.account_id, 'passwordChanged', personalEmail)
  }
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
      return ok(session(ctx), 201)
    }
    case 'logout':
      return logout(ctx)
    case 'getMe':
      return ok(session(ctx))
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
