import { publicEncrypt } from 'node:crypto'
import type { Access } from './core'
import { fail } from './core'
import { appSecrets, origin } from './config'

export async function deliver(ctx: Access, email: string, route: 'reset' | 'invite', token: string) {
  if (!email.endsWith('.test') || email.length > 160) fail(422, 'PILOT_ADDRESS')
  const key = appSecrets().mailKey ?? fail(503, 'MAIL_UNAVAILABLE')
  const url = `${origin}/${route}#token=${token}`
  const envelope = publicEncrypt(
    { key, oaepHash: 'sha256' },
    Buffer.from(JSON.stringify({ email, route, url })),
  )
  await ctx.db.query('INSERT INTO pilot_mail(envelope,expires_at) VALUES($1,now()+$2::interval)', [
    envelope.toString('base64'),
    route === 'reset' ? '30 minutes' : '72 hours',
  ])
}
