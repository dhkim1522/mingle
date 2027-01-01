import { passwordLinksEnabled } from './config'
import type { Schema } from '@mingle/contracts'
import { Resolver } from 'node:dns/promises'
import { domainToASCII } from 'node:url'
import { issuedTo, mailReceipt } from './password-links'
import { verify } from './auth'
import { validateMembership } from './business'
import { CompanyCatalog } from './company-catalog'
import {
  type Access,
  audit,
  change,
  checkTag,
  clean,
  emit,
  empty,
  fail,
  ok,
  one,
  prepare,
  tenant,
} from './core'
import { primaryFirst } from './directory'
import { groupsChanged, signsIn } from './groups'
import { LastEditor } from './last-editor'
import { secret, temporaryPasswords } from './password'
import { openRecord } from './staff-records'

type Member = Schema['AdminMember']
type Roles = Schema['Roles']
type Batch = Schema['IssuedBatch']
type Domain = Pick<Schema['AdminOverview'], 'domain' | 'customDomain' | 'txtValue' | 'domainVerified'>

export function privileged(roles: Roles) {
  return roles.admin || roles.hrAll || roles.hrTeamIds.length > 0
}
export async function isOwner(ctx: Access) {
  return (
    (
      await ctx.db.query(
        'SELECT 1 FROM members WHERE tenant_id=$1 AND id=$2 AND is_owner AND account_id=$3',
        [ctx.tenant, ctx.member, ctx.auth.account_id],
      )
    ).rowCount === 1
  )
}
export async function requireOwner(ctx: Access) {
  if (!(await isOwner(ctx))) fail(403, 'OWNER_REQUIRED')
}
export class AccountTeams {
  private constructor(private readonly names: Map<string, string>) {}

  static async load(ctx: Access) {
    const { rows } = await ctx.db.query<{ id: string; name: string }>(
      'SELECT id,name FROM teams WHERE tenant_id=$1',
      [ctx.tenant],
    )
    return new AccountTeams(new Map(rows.map(({ id, name }) => [id, name])))
  }

  name(id: string) {
    return this.names.get(id) ?? fail(422, 'INVALID_TEAM')
  }

  validate(teamIds: string[], roles: Roles) {
    if (
      [...teamIds, ...roles.hrTeamIds].some((id) => !this.names.has(id)) ||
      roles.leadTeamIds.some((id) => !teamIds.includes(id))
    )
      fail(422, 'INVALID_TEAM')
    if ((roles.hrAll || roles.hrTeamIds.length) && roles.hrPermissions?.length === 0)
      fail(422, 'INVALID_INPUT')
  }
}

export async function domainInfo(ctx: Access): Promise<Domain> {
  const row = await one<Domain>(
    ctx.db,
    `SELECT domain,custom_domain AS "customDomain",domain_verified AS "domainVerified",txt_value AS "txtValue"
 FROM tenants WHERE id=$1`,
    [ctx.tenant],
  )
  return { ...row, customDomain: row.customDomain ?? undefined, txtValue: row.txtValue ?? undefined }
}
export async function updateDomain(ctx: Access) {
  await requireOwner(ctx)
  const info = await domainInfo(ctx)
  if (info.domainVerified) fail(409, 'CONFLICT')
  if (ctx.op === 'requestDomain') {
    const raw = (ctx.body as Schema['DomainInput']).domain.trim().toLowerCase()
    const domain = domainToASCII(raw)
    if (
      !/^[\p{L}\p{N}.-]+$/u.test(raw) ||
      domain.length > 190 ||
      !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ||
      /\.(localhost|invalid|test|local|example|internal|arpa|onion)$/.test(domain)
    )
      fail(422, 'INVALID_DOMAIN')
    if (
      (await ctx.db.query('SELECT 1 FROM tenants WHERE custom_domain=$1 AND domain_verified', [domain]))
        .rowCount
    )
      fail(409, 'CONFLICT')
    await ctx.db.query('UPDATE tenants SET custom_domain=$2,txt_value=$3,version=version+1 WHERE id=$1', [
      ctx.tenant,
      domain,
      'mingle-verification=' + secret(),
    ])
  } else {
    const { customDomain, txtValue } = info
    if (!customDomain || !txtValue) fail(409, 'CONFLICT')
    const values = prepare(ctx, `domain ${customDomain}`, async () => {
      const dns = new Resolver({ timeout: 2500, tries: 2 })
      const rows = await dns.resolveTxt('_mingle.' + customDomain + '.').catch(() => [])
      return rows.map((r) => r.join(''))
    })
    if (!values.includes(txtValue)) fail(422, 'DOMAIN_UNVERIFIED')
    await ctx.db.query(
      'UPDATE tenants SET domain_verified=true,txt_value=NULL,version=version+1 WHERE id=$1',
      [ctx.tenant],
    )
  }
  await change(ctx, 'organization', 'updated', (await tenant(ctx)).version, ctx.tenant)
}

/** The platform issues this one and has not opened the company's material, so its teams stay out. */
const topAdmin = (id: string, email: string, displayName: string) => ({
  id,
  email,
  displayName,
  role: '최고관리자',
})
export async function issueAccounts(
  ctx: Access,
  inputs: Schema['StaffAccount'][],
  bootstrap = false,
): Promise<Batch> {
  const info = await domainInfo(ctx)
  const suffix = info.domainVerified ? info.customDomain : info.domain
  if (!suffix || !inputs.length || inputs.length > 40 || (bootstrap && inputs.length !== 1))
    fail(422, 'INVALID_INPUT')
  const mail = passwordLinksEnabled && !bootstrap
  const batch: Batch = { accounts: [] }
  const teams = await AccountTeams.load(ctx)
  const catalog = new CompanyCatalog(ctx)
  const seen = new Set<string>()
  const employeeNumbers = new Set<string>()
  for (const input of inputs) {
    const { username, roles, teamIds } = input
    if (username.endsWith('.') || username.includes('..')) fail(422, 'INVALID_INPUT')
    const email = username.toLowerCase() + '@' + suffix
    if (seen.has(email)) fail(409, 'ACCOUNT_EXISTS')
    seen.add(email)
    if (
      inputs.length > 1 &&
      (roles.admin || roles.hrAll || roles.hrTeamIds.length || roles.leadTeamIds.length)
    )
      fail(422, 'INVALID_INPUT')
    if (!bootstrap && privileged(roles)) await requireOwner(ctx)
    teams.validate(teamIds, roles)
    await catalog.requireChoice('titles', input.contact?.title)
    await catalog.requireChoice('userTypes', input.userType)
    if (input.record) {
      if (!teamIds.length) fail(422, 'INVALID_INPUT')
      if (
        (!ctx.roles.hrAll && !ctx.roles.hrTeamIds.includes(teamIds[0])) ||
        (ctx.roles.hrPermissions && !ctx.roles.hrPermissions.includes('records'))
      )
        fail(403, 'FORBIDDEN')
      await catalog.requireChoice('ranks', input.record.position)
      if (input.record.employeeNumber !== undefined) {
        const number = clean(input.record.employeeNumber)
        if (employeeNumbers.has(number)) fail(409, 'EMPLOYEE_NUMBER_TAKEN')
        employeeNumbers.add(number)
      }
    }
  }
  if (
    (await ctx.db.query('SELECT 1 FROM accounts WHERE NOT archived AND email=ANY($1::text[])', [[...seen]]))
      .rowCount
  )
    fail(409, 'ACCOUNT_EXISTS')
  const passwords = mail ? [] : temporaryPasswords(ctx, inputs.length)
  for (const [index, input] of inputs.entries()) {
    const { teamIds, roles } = input
    const email = input.username.toLowerCase() + '@' + suffix
    const display = clean(input.displayName)
    const { personalEmail } = input
    // Optional while links are off: kept only for when delivery is enabled later.
    if (mail && !personalEmail) fail(422, 'INVALID_INPUT')
    if (bootstrap && personalEmail !== undefined) fail(422, 'INVALID_INPUT')
    if (
      personalEmail &&
      (personalEmail.toLowerCase() === email || !/^([^@\s]+)@([^@\s]+)\.([^@\s]+)$/.test(personalEmail))
    )
      fail(422, 'INVALID_INPUT')
    const temporary = passwords.at(index)
    const {
      rows: [row],
    } = await ctx.db.query(
      `INSERT INTO accounts(company_id,email,display_name,password_hash,surface,temporary_until${personalEmail ? ',personal_email' : ''})
 VALUES($1,$2,$3,$4,'app',clock_timestamp()+interval '72 hours'${personalEmail ? ',$5' : ''}) ON CONFLICT (surface,email) WHERE NOT archived DO NOTHING RETURNING id,temporary_until`,
      [ctx.tenant, email, display, temporary?.hash ?? '!pending', ...(personalEmail ? [personalEmail] : [])],
    )
    if (!row) fail(409, 'ACCOUNT_EXISTS')
    const { id } = await one<{ id: string }>(
      ctx.db,
      `INSERT INTO members(tenant_id,account_id,display_name,roles,status,is_owner,contact,user_type)
 VALUES($1,$2,$3,$4,'active',$5,$6,$7) RETURNING id`,
      [ctx.tenant, row.id, display, roles, bootstrap, input.contact ?? {}, input.userType?.trim() ?? ''],
    )
    await ctx.db.query(primaryFirst, [ctx.tenant, teamIds, id])
    await validateMembership(ctx, id)
    if (input.record) {
      await openRecord(ctx, id, input.record, teams.name(teamIds[0]), catalog, [...employeeNumbers])
    }
    await change(ctx, 'membership', 'created', 1, id)
    if (mail) {
      batch.accounts.push(await mailReceipt(ctx, row.id, id, email, display, roles))
      continue
    }
    batch.accounts.push({
      ...(bootstrap ? topAdmin(id, email, display) : await issuedTo(ctx, id, email, display, roles)),
      temporaryPassword: temporary?.password,
      expiresAt: row.temporary_until.toISOString(),
    })
  }
  return batch
}

export async function invalidate(ctx: Access, id: string, keepCaller = false) {
  await ctx.db.query(
    `DELETE FROM sessions WHERE account_id=(SELECT account_id FROM members WHERE tenant_id=$1 AND id=$2)
   AND (NOT $3 OR digest<>$4)`,
    [ctx.tenant, id, keepCaller, ctx.sid],
  )
  // Wakes the stream, which then closes the screens that are still open with an ended session.
  await emit(ctx, 'permissions.changed', ctx.tenant, 1, { memberId: id })
}
export async function reissue(ctx: Access, member: Member): Promise<Batch> {
  if (member.status !== 'active') fail(409, 'CONFLICT')
  if (ctx.surface === 'app') {
    if (member.id === ctx.member || member.owner) fail(403, 'FORBIDDEN')
    if (privileged(member.roles)) await requireOwner(ctx)
    await verify(ctx, (ctx.body as Schema['ReissueInput']).password)
  } else if (ctx.op !== 'recoverTenant' || !member.owner) fail(403, 'FORBIDDEN')
  // An address the member registered may be the reason for this request, so the new password never goes there.
  const mail = passwordLinksEnabled && ctx.surface === 'app' && member.emailDelivery
  const [temporary] = mail ? [] : temporaryPasswords(ctx, 1)
  const row = await one<{ id: string; temporary_until: Date }>(
    ctx.db,
    `UPDATE accounts a SET password_hash=$3,temporary_until=clock_timestamp()+interval '72 hours',
   personal_email=CASE WHEN a.personal_email_self OR m.is_owner THEN NULL ELSE a.personal_email END,personal_email_self=false
 FROM members m WHERE m.tenant_id=$1 AND m.id=$2 AND a.id=m.account_id AND a.company_id=$1 RETURNING a.id,a.temporary_until`,
    [ctx.tenant, member.id, temporary?.hash ?? '!pending'],
  )
  await invalidate(ctx, member.id)
  await ctx.db.query('UPDATE members SET version=version+1 WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    member.id,
  ])
  await change(ctx, 'membership', 'updated', member.version + 1, member.id)
  if (!member.firstLogin) await groupsChanged(ctx)
  if (mail)
    return {
      accounts: [await mailReceipt(ctx, row.id, member.id, member.email, member.displayName, member.roles)],
    }
  return {
    accounts: [
      {
        ...(member.owner
          ? topAdmin(member.id, member.email, member.displayName)
          : await issuedTo(ctx, member.id, member.email, member.displayName, member.roles)),
        temporaryPassword: temporary?.password,
        expiresAt: row.temporary_until.toISOString(),
      },
    ],
  }
}
export async function manageCredentials(ctx: Access, member: Member) {
  checkTag(ctx, member.etag)
  if (ctx.op === 'resetManagedPassword') return ok(await reissue(ctx, member), 201)
  await requireOwner(ctx)
  if (member.id === ctx.member || member.status !== 'active' || !member.roles.admin || member.firstLogin)
    fail(409, 'SUCCESSOR_NOT_READY')
  await verify(ctx, (ctx.body as Schema['TransferInput']).password)
  for (const id of [ctx.member, member.id]) {
    const updated = await one<{ version: number }>(
      ctx.db,
      'UPDATE members SET is_owner=$3,version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING version',
      [ctx.tenant, id, id === member.id],
    )
    await invalidate(ctx, id)
    await change(ctx, 'role', 'updated', updated.version, id)
  }
  // The administrator who issued the account chose this address. It must not receive the top administrator's
  // reset links, so the new one registers an address again after signing in.
  await ctx.db.query(
    `UPDATE accounts a SET personal_email=NULL,personal_email_self=false FROM members m
     WHERE m.tenant_id=$1 AND m.id=$2 AND a.company_id=$1 AND a.id=m.account_id`,
    [ctx.tenant, member.id],
  )
  await ctx.db.query('UPDATE tenants SET version=version+1 WHERE id=$1', [ctx.tenant])
  ctx.cookie = ''
  return empty
}
export async function handover(ctx: Access, old: string, next?: string) {
  const open = await ctx.db.query<{ id: string; team_id: string }>(
    `SELECT id,team_id FROM tasks WHERE tenant_id=$1 AND status<>'done' AND assignee_id=$2 FOR UPDATE`,
    [ctx.tenant, old],
  )
  if (!next && open.rows.length === 0) return
  if (!next || next === old) fail(409, 'HANDOVER_REQUIRED')
  const valid = await ctx.db.query(
    `SELECT 1 FROM members m JOIN accounts a ON a.id=m.account_id WHERE tenant_id=$1 AND m.id=$2 AND ${signsIn}
 AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) AS needed(id) WHERE NOT EXISTS(
 SELECT FROM team_members tm WHERE tm.tenant_id=$1 AND tm.member_id=m.id AND tm.team_id=needed.id))`,
    [ctx.tenant, next, open.rows.map((t) => t.team_id)],
  )
  if (!valid.rowCount) fail(409, 'INVALID_HANDOVER')
  const { rows } = await ctx.db.query(
    `UPDATE tasks SET assignee_id=$3,${LastEditor.save('$4')} WHERE tenant_id=$1 AND status<>'done' AND assignee_id=$2 RETURNING team_id,id,version`,
    [ctx.tenant, old, next, LastEditor.id(ctx)],
  )
  const detail = { before: { assigneeId: old }, after: { assigneeId: next } }
  for (const task of rows) {
    await emit(ctx, 'task.changed', task.id, task.version, { teamId: task.team_id })
    await audit(ctx, 'modified', 'tasks', task.id, 'allowed', undefined, detail)
  }
  await audit(ctx, 'workTransferred', 'membership', old, 'allowed', next)
}
