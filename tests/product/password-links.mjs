import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fixture, localDirectory } from './managed-login.mjs'

export const links = '/auth/password-links/'
export async function delivery(origin, email) {
  const {
    rows: [account],
  } = await fixture(origin, (db) =>
    db.query('SELECT id,link_nonce FROM accounts WHERE email=$1 AND NOT archived', [email]),
  )
  assert.ok(account?.link_nonce)
  for (let attempt = 0; attempt < 340; attempt++) {
    const mail = await readFile(localDirectory('test') + '/mail/' + account.id + '.html', 'utf8').catch(
      () => '',
    )
    const href = mail.match(/href="([^"]+)"/)?.[1]
    if (href) {
      const url = new URL(href)
      const token = url.hash.split('=')[1]
      if (token?.startsWith(account.link_nonce + '.')) {
        assert.ok(url.origin === origin && url.pathname === '/login' && !url.search && mail.includes(email))
        return { url: href, token }
      }
    }
    await delay(50)
  }
  assert.fail('메일 수신 대기 시간 초과')
}
/** Asks for a reset link and returns the new one. The reply comes before the server looks for the account. */
export async function requestLink(origin, client, email) {
  const nonce = () =>
    fixture(
      origin,
      async (db) =>
        (await db.query('SELECT link_nonce FROM accounts WHERE email=$1', [email])).rows[0].link_nonce,
    )
  const before = await nonce()
  await client.post(links + 'request', { email }, 200)
  for (let attempt = 0; attempt < 100; attempt++) {
    const now = await nonce()
    if (now && now !== before) return delivery(origin, email)
    await delay(50)
  }
  assert.fail('재설정 링크 발급 대기 시간 초과')
}
export async function activateLink(origin, client, { email }, newPassword) {
  const { token } = await delivery(origin, email)
  assert.deepEqual(await client.post(links + 'check', { token }, 200), { email, first: true })
  await client.post(links + 'complete', { token, newPassword }, 204)
  await client.post('/auth/login', { email, password: newPassword }, 200)
  return token
}

export async function activateIssuedAccount(origin, client, account, newPassword) {
  if (!account.temporaryPassword) {
    await activateLink(origin, client, account, newPassword)
    return
  }
  await client.post(
    '/auth/login',
    { email: account.email, password: account.temporaryPassword, newPassword },
    200,
  )
}
