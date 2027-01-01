import type { Schema } from '@mingle/contracts'
import { type Access, audit, bind, empty, fail, notifyAdmins, ok, same, seal, once } from './core'
import { correct, newHash, passwordProblem } from './password'
import { sortMemberTeams, teamRanks } from './team-order'
import { reserve } from './throttle'
import { deliverySettings, type LinkRow, mask, queueNotice, signature } from './password-mail'

// The screen offers another mail after 60 seconds. The link is written just after the reply that starts
// that wait, so a slightly shorter one here never drops the second request.
// The top administrator can reset a password here, but the first one always comes from the platform operator.
async function queueLink(ctx: Access, account: string, first: boolean) {
  const {
    rows: [row],
  } = await ctx.db.query<{ personal_email: string; link_expires: Date }>(
    `
  UPDATE accounts a SET link_nonce=gen_random_uuid(),link_requested=clock_timestamp(),mail_due=clock_timestamp(),
  link_expires=CASE WHEN $3 THEN temporary_until ELSE clock_timestamp()+interval '30 minutes' END
  FROM members m JOIN tenants t ON t.id=m.tenant_id
  WHERE a.company_id=$1 AND a.id=$2 AND a.surface='app' AND NOT a.archived AND a.personal_email IS NOT NULL
  AND a.company_id=m.tenant_id AND m.account_id=a.id AND t.state='active' AND m.status='active' AND NOT ($3 AND m.is_owner)
  AND (a.temporary_until IS NOT NULL)=$3
  AND ($3 OR link_nonce IS NULL OR link_requested IS NULL OR link_requested<=clock_timestamp()-interval '55 seconds')
  RETURNING personal_email,link_expires`,
    [ctx.tenant, account, first],
  )
  if (!row) return
  // Reject unsupported recipients inside the transaction, before replacing any live link.
  deliverySettings(row.personal_email)
  ctx.mail = true
  return { maskedEmail: mask(row.personal_email), expiresAt: row.link_expires.toISOString() }
}
const unavailable = () => fail(404, 'LINK_INVALID')
// Every address gets the same reply after the same work. Whether an account exists is looked up only
// after the reply is sent, and nothing about the result is returned.
async function request(ctx: Access) {
  const email = (ctx.body as Schema['PasswordLinkRequest']).email.toLowerCase()
  await reserve('password-request:' + ctx.source, 40)
  await reserve(seal('password-request', email), 8)
  deliverySettings()
  ctx.after = (later) => sendReset(later, email)
  return ok({ expiresIn: 1800 } satisfies Schema['PasswordLinkRequested'])
}
async function sendReset(ctx: Access, email: string) {
  const {
    rows: [a],
  } = await ctx.db.query<{ id: string; company_id: string }>(
    `SELECT id,company_id FROM accounts
 WHERE email=$1 AND NOT archived AND surface='app' AND personal_email IS NOT NULL AND temporary_until IS NULL`,
    [email],
  )
  if (!a) return
  await bind(ctx, a.company_id, 'share')
  const {
    rows: [member],
  } = await ctx.db.query(
    `SELECT m.id FROM members m JOIN tenants t ON m.tenant_id=t.id
 JOIN accounts a ON a.id=m.account_id AND a.company_id=t.id WHERE m.tenant_id=$1 AND a.id=$2 AND a.email=$3
 AND m.status='active' AND t.state='active' AND a.temporary_until IS NULL FOR UPDATE OF a`,
    [ctx.tenant, a.id, email],
  )
  if (member) await queueLink(ctx, a.id, false)
}
export async function passwordLink(ctx: Access) {
  if (ctx.op === 'requestPasswordLink') return request(ctx)
  const complete = ctx.op === 'completePasswordLink'
  await once(ctx, 'attempt', () => reserve('link-check:' + ctx.source, 150))
  const { token } = ctx.body as Schema['PasswordLinkCheck']
  const [nonce, mac] = token.split('.')
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(nonce)) return unavailable()
  const {
    rows: [company],
  } = await ctx.db.query('SELECT company_id FROM accounts WHERE link_nonce=$1', [nonce])
  if (!company) return unavailable()
  await bind(ctx, company.company_id, complete ? 'write' : 'share')
  const {
    rows: [row],
  } = await ctx.db.query<LinkRow & { member: string; password_hash: string }>(
    `
 SELECT a.id,a.company_id,a.email,a.personal_email,a.password_hash,a.link_nonce,m.id AS member,
 a.temporary_until IS NOT NULL AS first FROM accounts a
 JOIN members m ON m.account_id=a.id AND m.tenant_id=a.company_id JOIN tenants t ON t.id=a.company_id
 WHERE a.link_nonce=$1 AND a.company_id=$2 AND a.link_expires>clock_timestamp()
 AND NOT a.archived AND a.surface='app' AND m.status='active' AND NOT (m.is_owner AND a.temporary_until IS NOT NULL) AND t.state='active'
 FOR UPDATE OF a`,
    [nonce, ctx.tenant],
  )
  if (!row || !same(mac, signature(row))) return unavailable()
  if (!complete) return ok({ email: row.email, first: row.first })
  const { newPassword } = ctx.body as Schema['PasswordLinkComplete']
  const problem = passwordProblem(newPassword, row.email)
  if (problem) fail(422, problem)
  if (!row.first && correct(ctx, newPassword, row.password_hash)) fail(422, 'PASSWORD_REUSED')
  const result = await ctx.db.query(
    `UPDATE accounts SET password_hash=$3,temporary_until=NULL
 WHERE id=$1 AND company_id=$2 AND link_nonce=$4 AND link_expires>clock_timestamp()`,
    [row.id, ctx.tenant, newHash(ctx, newPassword), nonce],
  )
  if (!result.rowCount) return unavailable()
  await ctx.db.query('DELETE FROM sessions WHERE account_id=$1', [row.id])
  ctx.member = row.member
  await audit(ctx, 'passwordChanged', 'membership', ctx.member)
  if (row.first) await notifyAdmins(ctx)
  else await queueNotice(ctx, row.id, 'passwordChanged', row.personal_email)
  return empty
}

/** Whose account it is, so the result names the person and not only the ID. */
export async function issuedTo(
  ctx: Access,
  id: string,
  email: string,
  displayName: string,
  roles: Schema['Roles'],
): Promise<Omit<Schema['IssuedAccount'], 'expiresAt'>> {
  const { rows } = await ctx.db.query<{ id: string; name: string }>(
    `SELECT t.id,t.name FROM teams t JOIN team_members tm ON t.tenant_id=tm.tenant_id AND t.id=tm.team_id
  WHERE t.tenant_id=$1 AND tm.member_id=$2 ORDER BY tm.is_primary DESC,t.id`,
    [ctx.tenant, id],
  )
  const names = new Map(rows.map((row) => [row.id, row.name]))
  const ids = sortMemberTeams([...names.keys()], rows.length > 2 ? await teamRanks(ctx) : new Map())
  const team = ids.map((key) => names.get(key)).join(' · ') || '소속 조직 없음'
  const role = roles.admin
    ? '관리자'
    : roles.hrAll || roles.hrTeamIds.length
      ? '인사 담당자'
      : roles.leadTeamIds.length
        ? '조직장'
        : '구성원'
  return { id, email, displayName, team, role }
}
export async function mailReceipt(
  ctx: Access,
  account: string,
  id: string,
  email: string,
  displayName: string,
  roles: Schema['Roles'],
): Promise<Schema['IssuedAccount']> {
  const delivery = (await queueLink(ctx, account, true)) ?? fail(429, 'LINK_WAIT')
  return { ...(await issuedTo(ctx, id, email, displayName, roles)), ...delivery }
}
