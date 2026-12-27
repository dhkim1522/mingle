import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { appSecrets } from './config'
import { type Access, fail, ok, type Reply, same, seal } from './core'
import { reserveLogin } from './throttle'

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const period = 30
const recoveryCodes = 8
const ticketMinutes = 10

export function base32(bytes: Uint8Array) {
  let bits = ''
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0')
  return (bits.match(/.{1,5}/g) ?? []).map((part) => alphabet[parseInt(part.padEnd(5, '0'), 2)]).join('')
}
/** RFC 6238 with the settings every authenticator app supports: SHA-1, 6 digits, 30 seconds. */
export function code(secret: Uint8Array, step: number) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', secret).update(counter).digest()
  const start = digest[19] & 15
  return String((digest.readUInt32BE(start) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** The step a code belongs to. Allows one step of clock difference and nothing up to `after`. */
export function stepOf(secret: Uint8Array, value: string, after = 0, now = Date.now()) {
  const current = Math.floor(now / 1000 / period)
  return [current, current - 1, current + 1].find((step) => step > after && same(code(secret, step), value))
}

let cached: Buffer | undefined
function key() {
  cached ??= Buffer.from(hkdfSync('sha256', appSecrets().signing, '', 'operator-otp', 32))
  return cached
}
export function encrypt(account: string, secret: Uint8Array) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(account))
  const body = Buffer.concat([cipher.update(secret), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
}
export function decrypt(account: string, stored: string) {
  const bytes = Buffer.from(stored, 'base64url')
  const cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12))
    .setAAD(Buffer.from(account))
    .setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()])
}

// The browser sends the password again with every step, so a ticket only says which step was passed.
// It names the pending key: starting another registration makes earlier tickets worthless.
type Stage = 'enroll' | 'finish'
const mark = (stage: Stage, account: string, pending: string, until: string) =>
  seal('otp-ticket', stage, account, pending, until)
function ticket(stage: Stage, account: string, pending: string) {
  const until = String(Date.now() + ticketMinutes * 60_000)
  return `${until}.${mark(stage, account, pending, until)}`
}
function passed(stage: Stage, account: string, pending: string | null, value = '') {
  const [until, signature = ''] = value.split('.')
  return !!pending && Number(until) > Date.now() && same(signature, mark(stage, account, pending, until))
}

const plain = (value: string) => value.toUpperCase().replace(/[^A-Z2-9]/g, '')
const digestOf = (account: string, value: string) => seal('otp-recovery', account, plain(value))
function newCodes() {
  // 40 random bits each. Guessing is limited to 5 attempts in 15 minutes.
  return Array.from({ length: recoveryCodes }, () => base32(randomBytes(5)).replace(/^(.{4})/, '$1-'))
}

type Row = {
  secret: string | null
  codes: string[]
  last_step: string
  pending_secret: string | null
}
const activity = (ctx: Access, account: string, action: string) =>
  ctx.db.query("INSERT INTO global_activity(owner_id,action,result) VALUES($1,$2,'allowed')", [
    account,
    action,
  ])

async function enroll(ctx: Access, account: string, email: string) {
  const secret = randomBytes(20)
  const pending = encrypt(account, secret)
  await ctx.db.query('UPDATE operator_otp SET pending_secret=$2,pending_codes=$3 WHERE account_id=$1', [
    account,
    pending,
    [],
  ])
  const text = base32(secret)
  const label = encodeURIComponent('밍글:' + email)
  return ok(
    {
      step: 'enroll',
      ticket: ticket('enroll', account, pending),
      secret: text,
      uri: `otpauth://totp/${label}?secret=${text}&issuer=${encodeURIComponent('밍글')}`,
    } satisfies Schema['LoginStep'],
    202,
  )
}

/**
 * The second step of an operator's sign-in, after the password was accepted.
 * Returns the reply that asks for the next step, or nothing once a session may be issued.
 * The caller holds the account row, so two sign-ins cannot use the same code.
 */
export async function secondStep(
  ctx: Access,
  account: string,
  email: string,
  input: Schema['Credentials'],
): Promise<Reply | undefined> {
  const { db } = ctx
  await db.query('INSERT INTO operator_otp(account_id) VALUES($1) ON CONFLICT DO NOTHING', [account])
  const {
    rows: [row],
  } = await db.query<Row>(
    'SELECT secret,codes,last_step,pending_secret FROM operator_otp WHERE account_id=$1 FOR UPDATE',
    [account],
  )
  const { otp, recoveryCode, ticket: given } = input
  if (given && otp === undefined) {
    // Saving the recovery codes finishes the registration and replaces the previous app and codes.
    if (!passed('finish', account, row.pending_secret, given)) fail(409, 'OTP_EXPIRED')
    await db.query(
      `UPDATE operator_otp SET secret=pending_secret,codes=pending_codes,confirmed_at=clock_timestamp(),
         pending_secret=NULL,pending_codes='{}' WHERE account_id=$1`,
      [account],
    )
    // Whoever still holds a session from the lost device is signed out.
    await db.query('DELETE FROM sessions WHERE account_id=$1', [account])
    await activity(ctx, account, 'otpRegistered')
    return
  }
  if (otp === undefined && recoveryCode === undefined) {
    if (row.secret) return ok({ step: 'otp' } satisfies Schema['LoginStep'], 202)
    return enroll(ctx, account, email)
  }
  const clear = await reserveLogin(ctx.source, seal('otp', account))
  if (recoveryCode !== undefined) {
    const digest = digestOf(account, recoveryCode)
    if (!row.secret || !row.codes.includes(digest)) fail(422, 'INVALID_CODE')
    await db.query('UPDATE operator_otp SET codes=array_remove(codes,$2) WHERE account_id=$1', [
      account,
      digest,
    ])
    await activity(ctx, account, 'recoveryCodeUsed')
    await clear()
    return enroll(ctx, account, email)
  }
  if (given) {
    if (!row.pending_secret || !passed('enroll', account, row.pending_secret, given)) fail(409, 'OTP_EXPIRED')
    // A new key has no used codes yet, but the one entered here must not sign in as well.
    const step = stepOf(decrypt(account, row.pending_secret), otp ?? '')
    if (!step) fail(422, 'INVALID_CODE')
    const codes = newCodes()
    await db.query(
      'UPDATE operator_otp SET pending_codes=$2,last_step=greatest(last_step,$3) WHERE account_id=$1',
      [account, codes.map((value) => digestOf(account, value)), step],
    )
    await clear()
    return ok(
      {
        step: 'codes',
        ticket: ticket('finish', account, row.pending_secret),
        recoveryCodes: codes,
      } satisfies Schema['LoginStep'],
      202,
    )
  }
  const step = row.secret && stepOf(decrypt(account, row.secret), otp ?? '', Number(row.last_step))
  if (!step) fail(422, 'INVALID_CODE')
  await db.query('UPDATE operator_otp SET last_step=$2 WHERE account_id=$1', [account, step])
  await clear()
}
