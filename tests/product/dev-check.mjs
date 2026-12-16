// Runs against the local development server, never a remote instance.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { address, localDirectory } from './managed-login.mjs'

import { developmentPort, workspace } from '../../scripts/local-runtime.mjs'
const origin = 'http://127.0.0.1:' + developmentPort()
for (let i = 0; i < 90; i++) {
  const ready = await fetch(origin + '/health/ready', { signal: AbortSignal.timeout(2000) }).catch(() => null)
  if (ready?.ok) {
    assert.equal(ready.headers.get('x-mingle-workspace'), workspace, '다른 작업 폴더의 앱입니다.')
    break
  }
  if (i === 89) throw Error('Local development server did not start')
  await wait(1000)
}
for (const asset of [
  '/font.css',
  '/wordmark.svg',
  '/mingle-kit.svg',
  '/files/noto-sans-kr-119-wght-normal.woff2',
]) {
  const response = await fetch(origin + asset)
  assert.equal(response.status, 200, asset)
  await response.body.cancel()
}
for (const route of ['/signup', '/invite', '/reset']) {
  const redirect = await fetch(origin + route, { redirect: 'manual' })
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.get('location'), '/login')
}
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const keys = JSON.parse(readFileSync(localDirectory('dev') + '/accounts.json', 'utf8'))
  let connected = false
  page.on('websocket', (socket) => {
    if (socket.url() === origin.replace('http:', 'ws:') + '/v1/realtime') {
      socket.on('framereceived', () => {
        connected = true
      })
    }
  })
  const response = await page.goto(origin + '/login')
  const html = await response.text()
  assert.match(html, /\/src\/product\/entry\.ts/)
  assert.match(html, /id="startup"/)
  await page.locator('input[name=email]').fill(address('yun'))
  await page.locator('input[name=password]').fill(keys.yun)
  const result = page.waitForResponse(origin + '/v1/auth/login')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  assert.equal((await result).status(), 200)
  for (let i = 0; i < 60 && !connected; i++) await wait(250)
  assert.ok(connected, 'No realtime frame via development proxy')
  console.log('PASS development app, redirects, login and realtime')
} finally {
  await browser.close()
}
