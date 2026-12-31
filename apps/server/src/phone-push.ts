import { createCipheriv, createPrivateKey, createSign, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Schema } from '@mingle/contracts'
import { local, pilot } from './config'

const answered = (statusCode: number) => Object.assign(Error('Answer'), { statusCode })

type Account = { project_id: string; client_email: string; private_key: string }
let account: Account | null | undefined

/** The Firebase service account that may send to the phone apps. Without one, phones get no notifications. */
export function firebase() {
  if (account !== undefined) return account
  try {
    const data: Account = JSON.parse(
      pilot ? (process.env.MINGLE_FIREBASE ?? '') : readFileSync(resolve(local, 'firebase.json'), 'utf8'),
    )
    if (
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(data.project_id) ||
      !/^\S+@\S+$/.test(data.client_email) ||
      createPrivateKey(data.private_key).asymmetricKeyType !== 'rsa'
    )
      throw Error('Invalid Firebase configuration')
    account = data
  } catch {
    account = null
  }
  return account
}

type Content = {
  id: string
  ttl: number
  sound: boolean
  /** Readable by Google and Apple, so it never holds a name or a message. */
  plain: string
  secret: { id: string; title: string; body: string; sound: boolean }
}

/** iv(12) + ciphertext + tag(16). Only the app that made the key can read it. */
export function sealFor(key: string, value: object) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv)
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64')
}

type Message = { token: string; data?: object; android?: object; apns?: object }
export function phoneMessage(
  { platform, token, key }: Schema['PhonePushRegistration'],
  { id, ttl, sound, plain, secret }: Content,
): Message {
  const box = sealFor(key, secret)
  if (platform === 'android')
    // Data only: the app decrypts it and shows the notification even when it is closed.
    return { token, data: { box, plain }, android: { priority: 'HIGH', ttl: ttl + 's' } }
  return {
    token,
    apns: {
      headers: {
        'apns-priority': '10',
        'apns-push-type': 'alert',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + ttl),
        'apns-collapse-id': id,
      },
      // iPhone shows this text when the app's extension cannot decrypt the box in time.
      payload: {
        aps: {
          alert: { title: '밍글', body: plain },
          'mutable-content': 1,
          ...(sound && { sound: 'default' }),
        },
        box,
      },
    },
  }
}
export type PhoneTransport = (message: Message) => Promise<unknown>

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
let access: { token: string; until: number } | undefined
async function accessToken({ client_email, private_key }: Account) {
  if (access && access.until > Date.now()) return access.token
  const now = Math.floor(Date.now() / 1000)
  const audience = 'https://oauth2.googleapis.com/token'
  const claim = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: audience,
    iat: now,
    exp: now + 3600,
  })}`
  const signature = createSign('RSA-SHA256').update(claim).sign(private_key, 'base64url')
  const response = await fetch(audience, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${claim}.${signature}`,
    }),
  })
  // A wrong or revoked key is our problem, not the phone's: keep its registration and try again.
  // Only named as the cause: a status of its own would tell the queue to give the notice up.
  if (!response.ok) throw Error('Firebase sign-in failed', { cause: answered(response.status) })
  const { access_token, expires_in } = (await response.json()) as { access_token: string; expires_in: number }
  access = { token: access_token, until: Date.now() + (expires_in - 300) * 1000 }
  return access_token
}

/** Fails with the status the queue understands: 410 forgets this phone, 400 drops one message, the rest retry. */
export const sendToPhone: PhoneTransport = async (message) => {
  const account = firebase()
  if (!account) throw Error('Firebase is not configured')
  const token = await accessToken(account)
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  })
  if (response.ok) {
    await response.body?.cancel()
    return
  }
  const text = await response.text()
  if (response.status === 401) access = undefined
  const statusCode = /"UNREGISTERED"/.test(text) ? 410 : response.status === 400 ? 400 : 503
  throw Object.assign(Error('Phone push failed', { cause: answered(response.status) }), { statusCode })
}
