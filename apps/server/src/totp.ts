import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { same, seal } from './core'

// RFC 4648, unpadded for a 160-bit authenticator key.
export function enrollmentKey(key: Buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let word = 0
  let code = ''
  for (const byte of key) {
    word = (word << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      code += alphabet[(word >>> bits) & 31]
    }
  }
  return bits ? code + alphabet[(word << (5 - bits)) & 31] : code
}

// Keep the pending browser-bound key and the final account-bound key cryptographically distinct.
// Never store a plaintext shared secret in the database.
function encryptionKey(binding: string) {
  return Buffer.from(seal('totp-encryption-v1', binding), 'base64url')
}
export function protect(key: Buffer, binding: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(binding), iv)
  const encrypted = Buffer.concat([cipher.update(key), cipher.final()])
  return Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString('base64url')
}
export function recover(ciphertext: string, binding: string) {
  const data = Buffer.from(ciphertext, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(binding), data.subarray(0, 12))
  decipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()])
}

// RFC 6238, SHA-1, six digits, 30 seconds. Caller holds the account row lock
// from reading the last accepted counter until the new value has been stored.
function code(key: Buffer, counter: number) {
  const value = Buffer.alloc(8)
  value.writeBigUInt64BE(BigInt(counter))
  const bytes = createHmac('sha1', key).update(value).digest()
  const binary = bytes.readUInt32BE(bytes[bytes.length - 1] & 0x0f) & 0x7fffffff
  return (binary % 1_000_000).toString().padStart(6, '0')
}
export function checkCode(key: Buffer, otp: string, previous: number, now = Date.now()) {
  const current = Math.floor(now / 30_000)
  let accepted: number | undefined
  for (const step of [current - 1, current, current + 1]) {
    if (step >= 0 && same(code(key, step), otp) && step > previous) accepted = step
  }
  return accepted
}
