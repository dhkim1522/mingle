import { listed } from './screening'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export function secret(bytes = 32) {
  return randomBytes(bytes).toString('base64url')
}
// Limit simultaneous memory-hard operations. The database pool bounds the waiting queue.
let waiting = Promise.resolve()
function derive(value: string, salt: string) {
  const next = waiting.then(() => scryptOne(value, salt))
  waiting = next.then(
    () => {},
    () => {},
  )
  return next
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
