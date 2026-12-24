import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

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

export async function loginPage(page, origin, keys, alias, path = '/login') {
  assert.equal(origin, testSite)
  const email = address(alias)
  await page.goto(origin + path)
  await page.locator('input[name=email]').fill(email)
  await page.locator('input[name=password]').fill(keys[alias])
  const response = page.waitForResponse(origin + '/v1/auth/login')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  assert.equal((await response).status(), alias === 'owner' ? 201 : 200)
  assert.equal(await page.locator('input[name=otp], input[name=secret]').count(), 0)
}
