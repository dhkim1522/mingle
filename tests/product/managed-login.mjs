import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import { api } from './access.mjs'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
export const { localDirectory, docker, testPort } = server('./dist/config.js')
export const testSite = 'http://127.0.0.1:' + testPort

export function address(alias) {
  if (alias.includes('@')) return alias
  if (alias === 'owner') return 'owner@mingle.test'
  return alias + (alias === 'jin' ? '@moon.mingle.test' : '@sand.mingle.test')
}

// Only connects to the temporary local integration DB. The pilot path cannot
// read, write or reset authentication state directly.
export async function fixture(origin, run) {
  assert.equal(origin, testSite)
  const db = new (server('pg').Client)({
    host: '127.0.0.1',
    database: 'mingle',
    port: testPort + 1,
    user: 'postgres',
    password: JSON.parse(readFileSync(localDirectory('test') + '/admin.json')),
  })
  await db.connect()
  try {
    return await run(db)
  } finally {
    await db.end()
  }
}

// Lists refresh when the person returns to the tab; there is no refresh button.
// A list reads '2026-12-14' as "12월 14일" and adds the year when it is not this year.
export function dayText(date) {
  const [year, month, day] = date.split('-').map(Number)
  return `${year === new Date().getFullYear() ? '' : `${year}년 `}${month}월 ${day}일`
}

export async function returnToTab(page) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

const base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
/** What an authenticator app shows for a setup key. Written apart from the server's own code. */
export function appCode(secret, at = Date.now()) {
  const bits = [...secret].map((c) => base32.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeUInt32BE(Math.floor(at / 30000), 4)
  const hash = createHmac('sha1', key).update(counter).digest()
  const value = hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff
  return String(value % 1e6).padStart(6, '0')
}

// The operator's app is registered once for each test server. A code works only once, so tests that
// sign in again within 30 seconds forget the last one first. One sign-in at a time.
let operatorKey
let turn = Promise.resolve()
function alone(job) {
  const result = turn.then(job)
  turn = result.catch(() => {})
  return result
}
export const forgetCode = (origin) =>
  fixture(origin, (db) => db.query("UPDATE operator_otp SET last_step=0 WHERE account_id='owner'"))
/** Takes the operator's app away, as before the first sign-in. */
export const forgetOperator = (origin) => {
  operatorKey = undefined
  return fixture(origin, (db) => db.query("DELETE FROM operator_otp WHERE account_id='owner'"))
}
/** `send` posts the sign-in and returns the reply. Ends with the operator's session. */
export const operatorLogin = (origin, credentials, send) =>
  alone(async () => {
    const step = await send(credentials, 202)
    if (step.step === 'enroll') {
      operatorKey = step.secret
      const codes = await send({ ...credentials, otp: appCode(operatorKey), ticket: step.ticket }, 202)
      return send({ ...credentials, ticket: codes.ticket }, 201)
    }
    await forgetCode(origin)
    return send({ ...credentials, otp: appCode(operatorKey) }, 201)
  })

export async function loginPage(page, origin, keys, alias, path = '/login') {
  assert.equal(origin, testSite)
  const email = address(alias)
  // Registering has its own test; everywhere else the operator already has an app.
  if (alias === 'owner' && !operatorKey) await api(origin, 'platform').login('owner', keys.owner)
  await page.goto(origin + path)
  await page.locator('input[name=email]').fill(email)
  await page.locator('input[name=password]').fill(keys[alias])
  const response = page.waitForResponse(origin + '/v1/auth/login')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  assert.equal((await response).status(), alias === 'owner' ? 202 : 200)
  if (alias === 'owner')
    await alone(async () => {
      await page.getByRole('heading', { name: '인증 번호 입력' }).waitFor()
      await forgetCode(origin)
      await page.getByLabel('인증 앱의 6자리 숫자').fill(appCode(operatorKey))
      const confirmed = page.waitForResponse(origin + '/v1/auth/login')
      await page.getByRole('button', { name: '확인', exact: true }).click()
      assert.equal((await confirmed).status(), 201)
    })
}
