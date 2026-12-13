import { validateMembership } from './business'
import type { Schema } from '@mingle/contracts'
import { createAccount, mail } from './auth'
import { origin, pilot } from './config'
import { type Access, ApiFailure, bind, change, check, fail, ok, one, seal, tag, tenant } from './core'
import { secret } from './password'

export async function validateTeams(ctx: Access, teamIds: string[], roles: Schema['Roles']) {
  const teams = (await ctx.db.query('SELECT id FROM teams WHERE tenant_id=$1', [ctx.tenant])).rows.map(
    (row) => row.id,
  )
  if (
    [...teamIds, ...roles.hrTeamIds].some((id) => !teams.includes(id)) ||
    roles.leadTeamIds.some((id) => !teamIds.includes(id))
  )
    fail(422, 'INVALID_TEAM')
}
export async function invitations(ctx: Access, id?: string): Promise<Schema['Invitation'][]> {
  const { rows } = await ctx.db.query(
    `SELECT id,version,email,team_ids AS "teamIds",roles,expires_at AS "expiresAt",
   CASE WHEN status='pending' AND expires_at<=clock_timestamp() THEN 'expired' ELSE status END AS status
   FROM invitations WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY expires_at DESC,id`,
    [ctx.tenant, id],
  )
  return rows.map((row) => ({ ...row, etag: tag(row.version) }))
}

export async function issue(ctx: Access, firstEmail?: string) {
  const { db, params } = ctx
  const first = ctx.surface === 'platform'
  const token = ctx.tenant + '.' + secret()
  const digest = seal('invite', token)
  let id: string
  if (firstEmail || ctx.op === 'inviteMember') {
    const input = (
      firstEmail
        ? {
            email: firstEmail,
            teamIds: [],
            roles: { admin: true, hrAll: false, leadTeamIds: [], hrTeamIds: [] },
          }
        : ctx.body
    ) as Schema['InviteInput']
    const email = input.email.toLowerCase()
    await validateTeams(ctx, input.teamIds, input.roles)
    if (
      (
        await db.query(
          `SELECT 1 FROM members m JOIN accounts a ON a.id=m.account_id WHERE m.tenant_id=$1 AND a.email=$2`,
          [ctx.tenant, email],
        )
      ).rowCount
    )
      fail(409, 'DUPLICATE_INVITE')
    await db.query(
      `UPDATE invitations SET status='expired',version=version+1 WHERE tenant_id=$1 AND email=$2 AND status='pending' AND expires_at<=now()`,
      [ctx.tenant, email],
    )
    const created = await db.query(
      `INSERT INTO invitations(tenant_id,email,team_ids,roles,first_admin,digest,expires_at,issued_by)
     VALUES($1,$2,$3,$4,$5,$6,now()+interval '72 hours',$7) ON CONFLICT DO NOTHING RETURNING id`,
      [ctx.tenant, email, input.teamIds, input.roles, first, digest, first ? null : ctx.member],
    )
    id = created.rows[0]?.id ?? fail(409, 'DUPLICATE_INVITE')
  } else {
    const revoke = ctx.op === 'revokeInvitation'
    if (first) {
      const company = await tenant(ctx)
      check(ctx, company.version)
      if (company.state !== 'provisioning') fail(409, 'CONFLICT')
      id = (
        await one<{ id: string }>(db, 'SELECT id FROM invitations WHERE tenant_id=$1 AND first_admin', [
          ctx.tenant,
        ])
      ).id
      await db.query('UPDATE tenants SET version=version+1 WHERE id=$1', [ctx.tenant])
    } else id = params.id
    const old = (await invitations(ctx, id))[0] ?? fail(404, 'NOT_FOUND')
    if (!first) check(ctx, old.version)
    if (old.status !== 'pending' && (revoke || old.status !== 'expired')) fail(409, 'CONFLICT')
    if (revoke)
      await db.query(
        "UPDATE invitations SET status='revoked',version=version+1 WHERE tenant_id=$1 AND id=$2",
        [ctx.tenant, id],
      )
    else
      await db.query(
        `UPDATE invitations SET digest=$3,status='pending',issued_by=$4,version=version+1,
     expires_at=now()+interval '72 hours' WHERE tenant_id=$1 AND id=$2`,
        [ctx.tenant, id, digest, first ? null : ctx.member],
      )
  }
  const item = (await invitations(ctx, id))[0]
  await change(
    ctx,
    'invitation',
    ctx.op === 'revokeInvitation' ? 'revoked' : item.version === 1 ? 'created' : 'reissued',
    item.version,
    id,
  )
  if (ctx.op === 'revokeInvitation') return item
  if (!pilot || first || (item.email.endsWith('.test') && item.email.length <= 160))
    await mail(ctx, item.email, 'invite', token)
  // Only the issuing organization's admin sees the fresh invitation link.
  // Replays, directory queries and audit rows contain no link.
  if (!first) return { ...item, inviteUrl: origin + '/invite#token=' + token }
  return item
}

export async function redeem(ctx: Access) {
  const { db } = ctx
  const input = ctx.body as Schema['Register']
  const [company, signature] = input.token.split('.')
  if (!/^[\w-]{1,128}$/.test(company) || !signature) fail(422, 'INVALID_TOKEN')
  try {
    await bind(ctx, company)
  } catch (error) {
    if (error instanceof ApiFailure && error.status === 404) fail(422, 'INVALID_TOKEN')
    throw error
  }
  const {
    rows: [invite],
  } = await db.query(
    `SELECT i.*,t.name FROM invitations i JOIN tenants t ON t.id=i.tenant_id
   WHERE i.tenant_id=$1 AND i.digest=$2 AND i.status='pending' AND i.expires_at>clock_timestamp()
   AND ((i.first_admin AND t.state='provisioning') OR (NOT i.first_admin AND t.state='active' AND EXISTS (
     SELECT 1 FROM members m WHERE m.tenant_id=t.id AND m.id=i.issued_by AND m.status='active' AND m.roles->>'admin'='true')))
    FOR UPDATE OF i`,
    [ctx.tenant, seal('invite', input.token)],
  )
  if (!invite) fail(422, 'INVALID_TOKEN')
  if (ctx.op === 'registerInvited') {
    if (input.email.toLowerCase() !== invite.email) fail(422, 'INVALID_TOKEN')
    return ok(await createAccount(ctx, input), 201)
  }
  const {
    rows: [user],
  } = await db.query("SELECT id,display_name FROM accounts WHERE id=$1 AND email=$2 AND surface='app'", [
    ctx.auth.account_id,
    invite.email,
  ])
  if (!user) fail(422, 'INVALID_TOKEN')
  const { roles, team_ids: teams, name } = invite
  if (ctx.op === 'previewInvitation')
    return ok({ tenantName: name, roles, teamIds: teams, expiresAt: invite.expires_at })
  await validateTeams(ctx, teams, roles)
  const {
    rows: [member],
  } = await db.query(
    `INSERT INTO members(tenant_id,account_id,display_name,status,roles) VALUES($1,$2,$3,'active',$4)
 ON CONFLICT DO NOTHING RETURNING id`,
    [ctx.tenant, user.id, user.display_name, roles],
  )
  if (!member) fail(409, 'CONFLICT')
  ctx.member = member.id
  await db.query('INSERT INTO team_members SELECT $1,unnest($2::text[]),$3', [ctx.tenant, teams, ctx.member])
  await db.query("UPDATE invitations SET status='accepted',version=version+1 WHERE tenant_id=$1 AND id=$2", [
    ctx.tenant,
    invite.id,
  ])
  if (invite.first_admin)
    await db.query("UPDATE tenants SET state='active',version=version+1 WHERE id=$1", [ctx.tenant])
  await validateMembership(ctx, ctx.member)
  await change(ctx, 'membership', 'created', 1, ctx.member)
  return ok({ tenantName: name, tenantId: ctx.tenant, membershipId: ctx.member }, 201)
}
