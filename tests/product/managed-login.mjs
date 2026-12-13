import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const testSite = 'http://127.0.0.1:49850'
const factors = new Map()

export function address(alias) {
  if (alias.includes('@')) return alias
  if (alias === 'owner') return 'owner@mingle.test'
  return alias + (alias === 'jin' ? '@moon.mingle.test' : '@sand.mingle.test')
}

// Only connects to the temporary local integration DB. The pilot path cannot
// create a factor or read, write or reset authentication state directly.
export async function fixture(origin, run) {
  assert.equal(origin, testSite)
  const db = new (server('pg').Client)({
    host: '127.0.0.1',
    database: 'mingle',
    port: 49851,
    user: 'postgres',
    password: JSON.parse(readFileSync('apps/server/.local/test/admin.json')),
  })
  await db.connect()
  try {
    return await run(db)
  } finally {
    await db.end()
  }
}

// Independent authenticator implementation. Distinct logins in this suite
// can occur within the same 30-second step. Clear only the step marker for
// subsequent local fixture logins. The replay test uses the API without this.
export function otp(secret, time = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  assert.ok(/^[A-Z2-7]+$/.test(secret))
  const bits = Array.from(secret, (ch) => alphabet.indexOf(ch).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map((str) => Number.parseInt(str, 2)))
  const tick = Buffer.alloc(8)
  tick.writeBigUInt64BE(BigInt(Math.floor(time / 30000)))
  const digest = createHmac('sha1', key).update(tick).digest()
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}

async function code(origin, email, body) {
  assert.equal(origin, testSite)
  if (body.step === 'enroll') {
    assert.ok(body.secret)
    factors.set(email, body.secret)
  } else {
    assert.equal(body.step, 'verify')
    assert.ok(!body.secret)
    assert.ok(factors.has(email))
    await fixture(origin, (db) => db.query('UPDATE accounts SET totp_last = NULL WHERE email=$1', [email]))
  }
  return otp(factors.get(email))
}

export async function authenticate(origin, post, path, credentials, success) {
  const response = await post(path, credentials, origin === testSite ? [success, 202] : success)
  if (!response.step) return response
  const value = await code(origin, credentials.email, response)
  return post(path, { ...credentials, otp: value }, success)
}

export async function loginPage(page, origin, keys, alias, path = '/login') {
  assert.equal(origin, testSite)
  const email = address(alias)
  await page.goto(origin + path)
  await page.locator('input[name=email]').fill(email)
  await page.locator('input[name=password]').fill(keys[alias])
  const response = page.waitForResponse(
    origin + (path === '/platform' ? '/v1/platform/sessions' : '/v1/auth/login'),
  )
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  const step = await response
  if (step.status() === 202) {
    const body = await step.json()
    const value = await code(origin, email, body)
    if (body.step === 'enroll') {
      const secret = await page.locator('input[name=secret]').inputValue()
      assert.ok(secret.replaceAll(' ', '') === body.secret)
    }
    await page.locator('input[name=otp]').fill(value)
    await page.getByRole('button', { name: '인증하기', exact: true }).click()
  } else {
    assert.equal(step.status(), path === '/platform' ? 201 : 200)
  }
}
