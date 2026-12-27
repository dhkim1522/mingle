import type { Schema } from '@mingle/contracts'
import { verify } from './auth'
import { type Access, audit, empty, fail, ok, same, seal } from './core'
import { deliverySettings, queueNotice, recoveryCode } from './password-mail'
import { reserve } from './throttle'

const minutes = 10

// The company and session rows are already locked by authenticate(), so one account's requests take turns.
async function target(ctx: Access) {
  const {
    rows: [row],
  } = await ctx.db.query<{ id: string; email: string; personal_email: string | null }>(
    `SELECT a.id,a.email,a.personal_email FROM accounts a
     JOIN members m ON m.tenant_id=a.company_id AND m.account_id=a.id
     WHERE a.company_id=$1 AND a.id=$2 AND m.id=$3 AND m.status='active' AND NOT m.is_owner
       AND a.surface='app' AND NOT a.archived AND a.temporary_until IS NULL FOR UPDATE OF a`,
    [ctx.tenant, ctx.auth.account_id, ctx.member],
  )
  // The top administrator recovers through the platform operator, so an address here would do nothing.
  return row ?? fail(403, 'FORBIDDEN')
}
const domain = (address: string) => address.slice(address.lastIndexOf('@') + 1)

async function send(ctx: Access) {
  const { email, password } = ctx.body as Schema['RecoveryEmailInput']
  await verify(ctx, password)
  const account = await target(ctx)
  const address = email.toLowerCase()
  if (!/^[^@\s\p{Cc}]+@[^@\s\p{Cc}]+\.[^@\s\p{Cc}]+$/u.test(email)) fail(422, 'INVALID_INPUT')
  // Company mail cannot be read while signed out.
  if (domain(address) === domain(account.email)) fail(422, 'COMPANY_EMAIL')
  if (address === account.personal_email?.toLowerCase()) fail(409, 'SAME_EMAIL')
  deliverySettings(email)
  const recent = await ctx.db.query(
    `SELECT 1 FROM recovery_requests WHERE account_id=$1 AND lower(personal_email)=$2
     AND requested_at>clock_timestamp()-interval '60 seconds'`,
    [account.id, address],
  )
  if (recent.rowCount) fail(429, 'LINK_WAIT')
  await reserve(seal('recovery-send', account.id), 6, 'MAIL_LIMIT')
  await ctx.db.query("DELETE FROM account_mails WHERE account_id=$1 AND kind='recoveryCode'", [account.id])
  await ctx.db.query(
    `WITH mail AS (
       INSERT INTO account_mails(company_id,account_id,kind,recipient,expires_at)
       VALUES($1,$2,'recoveryCode',$3,clock_timestamp()+$5::interval) RETURNING id,expires_at
     )
     INSERT INTO recovery_requests(company_id,account_id,personal_email,session_digest,mail_id,expires_at)
     SELECT $1,$2,$3,$4,id,expires_at FROM mail
     ON CONFLICT (account_id) DO UPDATE SET personal_email=EXCLUDED.personal_email,mail_id=EXCLUDED.mail_id,
       session_digest=EXCLUDED.session_digest,requested_at=clock_timestamp(),expires_at=EXCLUDED.expires_at`,
    [ctx.tenant, account.id, email, ctx.sid, `${minutes} minutes`],
  )
  ctx.mail = true
  return ok({ expiresIn: minutes * 60 } satisfies Schema['RecoveryEmailSent'])
}

async function confirm(ctx: Access) {
  const { code } = ctx.body as Schema['RecoveryEmailConfirm']
  const account = await target(ctx)
  const {
    rows: [pending],
  } = await ctx.db.query<{ mail_id: string; personal_email: string }>(
    `SELECT mail_id,personal_email FROM recovery_requests
     WHERE company_id=$1 AND account_id=$2 AND session_digest=$3 AND expires_at>clock_timestamp() FOR UPDATE`,
    [ctx.tenant, account.id, ctx.sid],
  )
  if (!pending) fail(409, 'CODE_EXPIRED')
  // Counted on its own connection, so a refused attempt still counts after the rollback.
  await reserve(seal('recovery-code', pending.mail_id), 5, 'CODE_LIMIT')
  if (!same(recoveryCode(pending.mail_id, account.id, pending.personal_email), code))
    fail(422, 'INVALID_CODE')
  // The trigger from 013 also revokes a reset link already sent to the previous address.
  await ctx.db.query('UPDATE accounts SET personal_email=$3 WHERE company_id=$1 AND id=$2', [
    ctx.tenant,
    account.id,
    pending.personal_email,
  ])
  await ctx.db.query('DELETE FROM recovery_requests WHERE account_id=$1', [account.id])
  await ctx.db.query('DELETE FROM account_mails WHERE id=$1', [pending.mail_id])
  await queueNotice(ctx, account.id, 'recoveryChanged', account.personal_email)
  await audit(ctx, 'recoveryEmailChanged', 'membership', ctx.member)
  return empty
}

export function recoveryEmail(ctx: Access) {
  return ctx.op === 'confirmRecoveryEmail' ? confirm(ctx) : send(ctx)
}
