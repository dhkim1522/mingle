import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { availableParallelism, totalmem } from 'node:os'
import { pilot } from './config'
import { type Access, fail, prepare } from './core'
import { measure } from './login-timing'
import { listed } from './screening'

export function secret(bytes = 32) {
  return randomBytes(bytes).toString('base64url')
}
// Each scrypt-v1 derivation uses ~128 MiB. Reserve 320 MiB for application memory,
// budget the full 192 MiB ceiling per hash, and leave a libuv worker for other I/O.
export function hashSlots(memoryMiB: number, cpus: number, workers = 4) {
  const usable = Number.isSafeInteger(workers) && workers > 0 ? workers - 1 : 3
  return Math.max(1, Math.min(6, usable, cpus, Math.floor((memoryMiB - 320) / 192)))
}
const limit = process.constrainedMemory()
const memory = limit ? Math.min(limit, totalmem()) : pilot ? 512 * 1024 * 1024 : totalmem()
export const hashConcurrency = hashSlots(
  memory / 1024 / 1024,
  availableParallelism(),
  Number(process.env.UV_THREADPOOL_SIZE ?? 4),
)
let available = hashConcurrency
const waiting: Array<() => void> = []
/**
 * Turns somebody away while too many wait. Signing in asks before it counts the attempt: being turned away is
 * no wrong password. The queue itself takes a few more, for those who were let through at the same moment.
 */
export function roomToCheck() {
  if (waiting.length >= 128) fail(503, 'LOGIN_BUSY')
}
async function derive(value: string, salt: string) {
  // Checks wait here without a database connection, so a whole company signing in stops nobody's work.
  if (available > 0) available--
  else if (waiting.length >= 160) fail(503, 'LOGIN_BUSY')
  else await measure('hashWaitMs', () => new Promise<void>((resolve) => waiting.push(resolve)))
  try {
    return await measure('hashMs', () => scryptOne(value, salt))
  } finally {
    const next = waiting.shift()
    if (next) next()
    else available++
  }
}
function scryptOne(value: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(value, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, buf) =>
      err ? reject(err) : resolve(buf),
    ),
  )
}
export async function hashPassword(value: string) {
  const salt = secret(16)
  return `scrypt-v1.${salt}.${(await derive(value, salt)).toString('base64url')}`
}
export async function matches(value: string, hash?: string) {
  const [, salt, digest] = hash?.split('.') ?? []
  const actual = await derive(value, salt ?? secret(16))
  return !!digest && timingSafeEqual(Buffer.from(digest, 'base64url'), actual)
}
// Deriving a key takes long on purpose. In a request it runs outside the transaction, so nobody else waits.
/** Whether this is the password. A hash that changes meanwhile is checked anew. */
export function correct(ctx: Access, value: string, hash?: string) {
  return prepare(ctx, `check ${hash}`, () => matches(value, hash))
}
/** The hash to store for the password this request sets. */
export function newHash(ctx: Access, value: string) {
  return prepare(ctx, 'new password', () => hashPassword(value))
}
/** One after the other, so somebody signing in waits for one of them at most. */
export function temporaryPasswords(ctx: Access, count: number) {
  return prepare(ctx, `temporary passwords ${count}`, async () => {
    const issued: Array<{ password: string; hash: string }> = []
    while (issued.length < count) {
      const password = secret(18)
      issued.push({ password, hash: await hashPassword(password) })
    }
    return issued
  })
}
// Length first so the user sees the one reason that applies; the API never echoes the value.
export function passwordProblem(pw: string, email: string) {
  const length = [...pw].length
  if (length < 8) return 'PASSWORD_TOO_SHORT'
  if (length > 128) return 'PASSWORD_REJECTED'
  if (weak(pw, email)) return 'PASSWORD_COMMON'
}
export function weak(pw: string, email: string) {
  const normalized = pw.normalize('NFKC').trim().toLowerCase()
  const [name] = email.split('@')
  return (
    listed(pw) ||
    listed(normalized) ||
    new Set(normalized).size < 4 ||
    normalized === email ||
    normalized === name ||
    /^(?:password|qwerty|letmein|123456|iloveyou|mingle|administrator)[\d!@#$%_-]*$/i.test(normalized)
  )
}
