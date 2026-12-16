import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import { address } from './managed-login.mjs'
import { observe, painted, vitals } from './performance.mjs'
import { pilotTarget } from './pilot-target.mjs'

const warm = { landingLCP: 500, loginApi: 700, signIn: 1500, board: 300, room: 300 }
const idle = { idleLCP: 2000 }

export function evaluateBudget(times, limit) {
  assert.equal(times.length, 4, 'Four samples required')
  assert(
    times.every((value) => Number.isFinite(value) && value > 0),
    'Missing measurement',
  )
  const [, , p75, max] = times.toSorted((a, b) => a - b)
  return { p75, max, pass: p75 <= limit && max <= limit * 1.5 }
}

async function logout(page) {
  const status = await page.evaluate(async () => {
    const options = { mode: 'same-origin', redirect: 'error', referrerPolicy: 'strict-origin' }
    const csrf = await fetch('/v1/auth/csrf?surface=app', options)
    const response = await fetch('/v1/auth/sessions/current', {
      ...options,
      method: 'DELETE',
      headers: { 'X-CSRF-Token': (await csrf.json()).token, 'Idempotency-Key': crypto.randomUUID() },
    })
    return response.status
  })
  assert.equal(status, 204, 'Session cleanup failed')
}

async function sample(browser, target, width, cold) {
  const { origin } = target
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  page.setDefaultTimeout(30000)
  let signedIn = false
  try {
    await page.addInitScript(observe)
    await page.goto(origin + '/', { waitUntil: 'commit', timeout: 120000 })
    assert.equal(page.url(), origin + '/')
    await page.locator('#headline').waitFor()
    const [, landingLCP] = await vitals(page)
    if (cold) return { idleLCP: landingLCP }
    await page.goto(origin + '/login')
    await page.locator('#mx-email:enabled').waitFor()
    assert.equal(page.url(), origin + '/login')
    await page.locator('#mx-email').fill(address('min'))
    await page
      .locator('#mx-password')
      .fill(target.keys().min)
      .catch(() => {
        throw Error('Cannot fill pilot login')
      })
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === origin + '/v1/auth/login' && r.request().method() === 'POST'),
      button('로그인').click(),
    ])
    assert.equal(response.status(), 200, 'Pilot login failed')
    signedIn = true
    const roomTitle = '신규 서비스 출시 준비'
    const signIn = await painted(page, '.msw-room-copy', roomTitle)
    const loginApi = await page.evaluate(() => {
      const entry = performance.getEntriesByName(location.origin + '/v1/auth/login').at(-1)
      return entry && entry.responseEnd - entry.requestStart
    })
    const requestId = await response.headerValue('x-request-id')
    assert.ok(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(requestId), 'Login request ID missing')
    assert.match(response.headers()['cache-control'] ?? '', /no-store/)
    await button('업무').click()
    const board = await painted(page, '[data-card=subject]', '확인 메일 제목 수정')
    await button('대화').click()
    await page.getByTitle(roomTitle, { exact: true }).first().click()
    const room = await painted(page, '.msw-history [data-seq]', '다음 주부터')
    return { landingLCP, loginApi, signIn, board, room, requestId }
  } finally {
    try {
      if (signedIn) await logout(page)
    } finally {
      await page.close()
    }
  }
}

export async function measurePilot(browser, target, mode) {
  assert(['warm', 'idle'].includes(mode))
  const cold = mode === 'idle'
  const failures = []
  for (const width of [1440, 390]) {
    const samples = []
    for (let i = 0; i < 4; i++) {
      // Never warm up an idle trial with a health check, even on the first sample.
      if (cold) await wait(16 * 60_000)
      else await target.verify()
      const row = await sample(browser, target, width, cold)
      await target.verify()
      samples.push(row)
      console.log(width + 'px ' + mode + ' #' + (i + 1), JSON.stringify(row))
    }
    for (const [name, limit] of Object.entries(cold ? idle : warm)) {
      const { p75, max, pass } = evaluateBudget(
        samples.map((s) => s[name]),
        limit,
      )
      const label = width + 'px ' + name
      console.log(label + ' p75=' + Math.ceil(p75) + 'ms / ' + limit + 'ms · max=' + Math.ceil(max) + 'ms')
      if (!pass) failures.push(label)
    }
  }
  assert.equal(failures.length, 0, 'Pilot comparison over budget: ' + failures.join(', '))
}

if (import.meta.main) {
  const [expected, name, mode = 'warm'] = process.argv.slice(2)
  const target = pilotTarget(expected, name)
  console.log(name ?? 'render', expected, mode)
  const browser = await chromium.launch()
  try {
    await measurePilot(browser, target, mode)
  } finally {
    await browser.close()
  }
}
