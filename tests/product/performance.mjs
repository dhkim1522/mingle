import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { address, loginPage, testSite } from './managed-login.mjs'

// Fixed lab profile. The landing page and sign-in form have separate LCP
// samples. Time to useful content excludes neither authorization nor rendering.
const budgets = {
  landingTTFB: 800,
  landingLCP: 2500,
  loginTTFB: 800,
  loginLCP: 2500,
  formReady: 1500,
  feedback: 200,
  signIn: 2000,
  restore: 1500,
  board: 1000,
  room: 1000,
  save: 1000,
  peer: 1000,
  inbox: 1000,
  directory: 1000,
  approvals: 1000,
  calendar: 1000,
  attendance: 1000,
  hr: 1000,
}
// Menu, its heading, and whether a phone keeps it under '더보기'.
const menus = {
  inbox: ['알림', '알림'],
  directory: ['주소록', '주소록', true],
  approvals: ['결재', '결재'],
  calendar: ['일정', '일정', true],
  attendance: ['근태', '근태', true],
}
const runs = 4
const roomTitle = '신규 서비스 출시 준비'

export function observe() {
  new PerformanceObserver((list) => {
    window.lastLcp = list.getEntries().at(-1).startTime
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  document.addEventListener(
    'click',
    (event) => {
      window.clickTime = event.timeStamp
    },
    true,
  )
}

// Wait for a real frame containing the requested data. Playwright's locator
// polling backoff must not become part of the browser's elapsed time.
export async function painted(page, selector, text = '', navigation = false) {
  await page.waitForFunction(
    ({ selector, text }) =>
      [...document.querySelectorAll(selector)].some(
        (el) => el.checkVisibility({ visibilityProperty: true }) && el.textContent.includes(text),
      ),
    { selector, text },
  )
  return page.evaluate(
    (navigation) =>
      new Promise((resolve) =>
        requestAnimationFrame(() => resolve(performance.now() - (navigation ? 0 : window.clickTime))),
      ),
    navigation,
  )
}

// A menu is ready once its heading shows and nothing on it is still loading.
// A second request can start right after the first, so the state must hold.
// A failed request or one that never ends is not a time, so it fails here.
async function settled(page, heading) {
  return page.evaluate(
    (heading) =>
      new Promise((resolve, reject) => {
        const limit = performance.now() + 8000
        const visible = (selector, text) =>
          [...document.querySelectorAll(selector)].some(
            (el) => el.checkVisibility({ visibilityProperty: true }) && el.textContent.includes(text),
          )
        let since
        const frame = () => {
          const now = performance.now()
          if (!visible('h1', heading) || visible('[role=status]', '불러오는 중')) since = undefined
          else since ??= now
          if (visible('[role=alert]', '불러오지 못했어요')) reject(new Error(`${heading}: 불러오지 못했어요`))
          else if (now > limit) reject(new Error(`${heading}: 8초 안에 열리지 않았어요`))
          else if (since && now - since > 300) resolve(since - window.clickTime)
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    heading,
  )
}

export async function vitals(page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.images]
        .filter((img) => img.getAttribute('src') && img.loading !== 'lazy')
        .map((img) => img.decode()),
    )
  })
  await page.waitForFunction(() => window.lastLcp > 0)
  // Allow the browser to deliver the last buffered paint after fonts and images.
  return page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve([performance.getEntriesByType('navigation')[0].responseStart, window.lastLcp]),
          ),
        ),
      ),
  )
}

async function open(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
  page.setDefaultTimeout(8000)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 80,
    downloadThroughput: 1250000,
    uploadThroughput: 625000,
  })
  await page.addInitScript(observe)
  return page
}

// The colleague who has the same conversation open while messages arrive.
async function colleague(browser, origin, keys, width) {
  const page = await open(browser, width)
  await loginPage(page, origin, keys, 'yun')
  await page.getByRole('button', { name: '대화', exact: true }).first().click()
  await page.getByTitle(roomTitle, { exact: true }).first().click()
  await painted(page, '.msw-history [data-seq]', '다음 주부터')
  return page
}

async function sample(browser, origin, keys, width, index, peer) {
  const page = await open(browser, width)
  const values = {}
  try {
    const button = (name) => page.getByRole('button', { name, exact: true }).first()
    await page.goto(origin + '/', { waitUntil: 'commit' })
    await page.locator('#headline').waitFor()
    ;[values.landingTTFB, values.landingLCP] = await vitals(page)
    await page.goto(origin + '/login', { waitUntil: 'commit' })
    values.formReady = await painted(page, '#mx-email:enabled', '', true)
    ;[values.loginTTFB, values.loginLCP] = await vitals(page)
    await page.locator('#mx-email').fill(address('min'))
    await page.locator('#mx-password').fill(keys.min)
    const loginResponse = page.waitForResponse(origin + '/v1/auth/login')
    await button('로그인').click()
    values.feedback = await painted(page, 'button[type=submit][aria-busy=true]')
    // Home is the first screen. Its schedule card appears once today's work and the shift are loaded.
    const first = '.home-columns'
    values.signIn = await painted(page, first, '오늘 일정')
    // Reported only when the budget fails. Same-session API calls can queue on
    // the server, so the order of these requests explains a slow sample.
    values.signInRequests = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((entry) => entry.initiatorType === 'fetch' && entry.startTime >= window.clickTime)
        .map((entry) => {
          const end = entry.responseEnd ? Math.round(entry.responseEnd - window.clickTime) : '…'
          return `${Math.round(entry.startTime - window.clickTime)}-${end} ${new URL(entry.name).pathname}`
        })
        .join(', '),
    )
    const login = await loginResponse
    assert.match((await login.headerValue('x-request-id')) ?? '', /^[a-f0-9-]{36}$/)
    assert.equal(await login.headerValue('server-timing'), null)
    await page.reload({ waitUntil: 'commit' })
    values.restore = await painted(page, first, '오늘 일정', true)
    await button('업무').click()
    values.board = await painted(page, '[data-card=subject]', '확인 메일 제목 수정')
    for (const [name, [menu, heading, more]] of Object.entries(menus)) {
      if (more && width === 390) await button('더보기').click()
      await page.getByRole('button', { name: menu, exact: true }).filter({ visible: true }).last().click()
      values[name] = await settled(page, heading)
    }
    await button('대화').click()
    await page.getByTitle(roomTitle, { exact: true }).first().click()
    values.room = await painted(page, '.msw-history [data-seq]', '다음 주부터')
    const message = `저장 시간 확인 ${width} ${index}`
    await page.getByLabel('메시지 보내기').fill(message)
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url() === origin + '/v1/rooms/launch/messages',
    )
    // Both pages run on this computer, so their wall clocks are the same.
    const arrived = painted(peer, '.msw-history [data-seq]', message).then(() =>
      peer.evaluate(() => performance.timeOrigin + performance.now()),
    )
    await button('메시지 전송').click()
    const response = await saved
    assert.equal(response.status(), 201)
    assert.equal((await response.json()).body, message)
    values.save = await page.evaluate(() => performance.now() - window.clickTime)
    await painted(page, '.msw-history [data-seq]', message)
    values.peer = (await arrived) - (await page.evaluate(() => performance.timeOrigin + window.clickTime))
    // People records are in the management app.
    await page.goto(origin + '/admin')
    await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()
    if (width === 390) await button('메뉴 열기').click()
    await button('인사 관리').click()
    values.hr = await settled(page, '인사 관리')
    return values
  } finally {
    await page.close()
  }
}

export async function measurePerformance(browser, origin, startup, keys) {
  assert.equal(origin, testSite)
  console.log(`Server startup to first HTML ${Math.ceil(startup)}ms / 2500ms`)
  assert.ok(startup > 0 && startup <= 2500, 'First HTML after server start exceeded 2500ms')
  const failures = []
  for (const width of [1440, 390]) {
    const samples = []
    const peer = await colleague(browser, origin, keys, width)
    for (let i = 0; i < runs; i++) samples.push(await sample(browser, origin, keys, width, i, peer))
    await peer.close()
    for (const [name, budget] of Object.entries(budgets)) {
      const results = samples.map((s) => s[name]).sort((a, b) => a - b)
      assert.ok(
        results.every((ms) => Number.isFinite(ms) && ms > 0),
        name + ' missing timing',
      )
      const p75 = results[Math.ceil(runs * 0.75) - 1]
      const line = `${width}px ${name} p75=${Math.ceil(p75)}ms / ${budget}ms · [${results.map(Math.ceil)}]`
      console.log(line)
      if (p75 > budget || results.at(-1) > 1.5 * budget) {
        const slowest = samples.reduce((a, b) => (b[name] > a[name] ? b : a))
        failures.push(
          name === 'signIn' ? `${line}\n  slowest sample requests: ${slowest.signInRequests}` : line,
        )
      }
    }
  }
  assert.equal(
    failures.length,
    0,
    'Performance budget exceeded (p75 or 1.5× maximum)\n' + failures.join('\n'),
  )
}
