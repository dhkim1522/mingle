import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, expect, webkit } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

// Runs before the first application script. No text, screenshots, cookies or user
// input are stored. Range measures actual glyphs, not the enclosing flex/grid box.
function observePaint() {
  const trace = { frames: 0, splash: 0, samples: {}, issues: [] }
  window.paintTrace = trace
  const issue = (kind) => {
    if (!trace.issues.includes(kind)) trace.issues.push(kind)
  }
  const bounds = (el) => {
    const r = el?.getBoundingClientRect()
    return r?.height && r.width && getComputedStyle(el).visibility === 'visible' ? r : null
  }
  const sample = (name, el) => {
    if (!bounds(el)) return
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let text = nodes.nextNode()
    while (text && (!text.data.trim() || text.parentElement.closest('svg,[aria-hidden=true]')))
      text = nodes.nextNode()
    if (!text) return
    const range = document.createRange()
    range.selectNodeContents(text)
    const r = range.getBoundingClientRect()
    const values = [r.x, r.y, r.width, r.height]
    trace.samples[name] ??= values
    const first = trace.samples[name]
    if (values.some((n, i) => Math.abs(n - first[i]) > 1)) {
      const key = name + '-shifted'
      trace.samples[key] ??= values
      issue(name + ' text shifted')
    }
  }
  function record() {
    requestAnimationFrame(record)
    if (!document.body || (document.readyState === 'loading' && !document.querySelector('#startup'))) return
    trace.frames++
    const mark = bounds(document.querySelector('#startup svg'))
    if (mark) {
      if (trace.samples.member || trace.samples.management) issue('loader returned after navigation')
      if (
        Math.abs(mark.x + mark.width / 2 - innerWidth / 2) > 1 ||
        Math.abs(mark.y + mark.height / 2 - innerHeight / 2) > 1
      )
        issue('off-center loading')
      trace.splash++
      return
    }
    if (bounds(document.querySelector('#root > [role=status]'))) issue('unframed loading')
    const login = document.querySelector('.mx-card input[name=email]')
    const rail = document.querySelector('.msw-rail')
    const management = document.querySelector('.mg-management')
    // An operator also passes the authenticator step.
    const digits = document.querySelector('.mx-card .mx-digits')
    if (!bounds(login) && !bounds(digits) && !bounds(rail) && !bounds(management)) {
      issue('blank or unexpected intermediate screen')
      return
    }
    if (bounds(login)) {
      sample('login', document.querySelector('.mx-card h1'))
      const submit = document.querySelector('.mx-card button[type=submit]')
      if (!submit?.disabled && submit?.getAttribute('aria-busy') !== 'true') sample('submit', submit)
    }
    sample('admin', document.querySelector(':is(.mg-management-scope, .mg-management-company) > div'))
    const nav = document.querySelector('.mg-navigation')
    if (nav) {
      const key = rail ? 'member' : 'management'
      sample(key, nav.querySelector('button'))
      const active = nav.querySelector('button[aria-current=page]')
      if (active) {
        const index = [...nav.querySelectorAll('button')].indexOf(active)
        sample(key + '-tab-' + index, active)
      }
    }
  }
  requestAnimationFrame(record)
}

const button = (page, name) => page.getByRole('button', { name, exact: true }).first()
const delay = (ms) => async (route) => {
  await wait(ms)
  await route.continue()
}
async function checkFrames(page, id, anchors, requireSplash = true) {
  // The trace already contains all earlier paints. Wait only to include late fonts.
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
  )
  const trace = await page.evaluate(() => window.paintTrace)
  assert.deepEqual(trace.issues, [], id + ' · ' + JSON.stringify(trace))
  if (requireSplash) assert.ok(trace.splash > 0, id + ' · missing startup mark')
  for (const anchor of anchors) assert.ok(trace.samples[anchor], id + ' · missing ' + anchor)
  console.log('PASS', id, trace.frames, 'frames,', trace.splash, 'startup frames')
}

async function publicEntry(browser, origin, width, profile) {
  const slow = profile !== 'cold'
  const engine = browser.browserType().name()
  const context = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ko-KR' })
  try {
    const page = await context.newPage()
    const errors = []
    const assets = new Map()
    page.on('pageerror', (e) => errors.push(e.name))
    page.on('response', (r) => {
      const path = new URL(r.url()).pathname
      if (path.startsWith('/assets/') || path === '/v1/auth/session')
        assets.set(path, r.headers()['cache-control'])
    })
    await page.addInitScript(observePaint)
    if (slow) {
      await page.route('**/v1/auth/session', delay(350))
      await page.route('**/*.css', delay(220))
      // One outage window for the whole origin. Delaying every request separately
      // multiplies the delay by the number of per-browser connection batches.
      let resume
      await page.route('**/*.woff2', async (route) => {
        resume ??= wait(profile === 'timeout' ? 2800 : 770)
        await resume
        await route.continue()
      })
    }
    const path = profile === 'timeout' ? '/admin' : profile === 'slow' ? '/app' : '/login'
    const res = await page.goto(origin + path, { waitUntil: 'commit' })
    assert.equal(res.headers()['cache-control'], 'no-store')
    if (slow) await expect(page.locator('#startup svg')).toBeVisible()
    await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
    await expect(page).toHaveTitle('로그인')
    const id = engine + ' ' + width + ' ' + path
    const html = page.locator('html')
    if (profile === 'timeout') {
      await expect(html).toHaveAttribute('data-font', 'system')
      await expect
        .poll(() =>
          page.evaluate(() =>
            performance.getEntriesByType('resource').some((r) => r.name.endsWith('.woff2')),
          ),
        )
        .toBe(true)
    } else {
      await expect(html).not.toHaveAttribute('data-font', 'system')
      assert.ok(await page.evaluate(() => document.fonts.check('700 24px "Noto Sans KR Variable"', '로그인')))
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              Array.from(document.fonts).filter(
                (f) => f.family.includes('Noto Sans KR') && f.status === 'loaded',
              ).length,
          ),
        )
        .toBeGreaterThan(1)
    }
    await page
      .locator('.mx-brand img')
      .evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
    await checkFrames(page, id, ['login', 'submit'], slow)
    assert.equal(assets.get('/v1/auth/session'), 'no-store')
    for (const ext of ['css', 'js', 'woff2']) {
      const files = [...assets].filter(([path]) => path.endsWith('.' + ext))
      assert.ok(files.length, id + ' · missing ' + ext)
      for (const [, cache] of files) assert.equal(cache, 'public, max-age=31536000, immutable')
    }
    if (!slow && engine === 'chromium') {
      await page.reload()
      await expect(button(page, '로그인')).toBeVisible()
      await checkFrames(page, id + ' warm', ['login', 'submit'], false)
      const sizes = await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter((r) => r.name.endsWith('.woff2'))
          .map((r) => r.transferSize),
      )
      assert.ok(
        sizes.length > 0 && sizes.every((n) => n === 0),
        'Warm font transfer sizes ' + JSON.stringify(sizes),
      )
    }
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}

async function retryEntry(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  try {
    const main = '**/assets/main-*.js'
    await page.route(main, (route) => route.abort('failed'))
    await page.goto(origin + '/login')
    const retry = page.getByRole('link', { name: '다시 시도' })
    await expect(retry).toBeVisible()
    await expect(page.getByRole('status', { name: '화면 준비 중' })).toBeVisible()
    await expect(page.locator('#startup .progress')).toBeHidden()
    await page.unroute(main)
    await retry.click()
    await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
    await expect(page.locator('#startup')).toBeHidden()
    console.log('PASS', browser.browserType().name(), 'module failure and retry')
  } finally {
    await page.close()
  }
}

// A loaded optional face can still be missing from the first layout in Chromium.
// Inspect painted glyphs before any resize can hide the mixed-font regression.
async function checkMetricFont(page) {
  const selector = '.mx-metrics strong'
  await expect(page.locator(selector).first()).toHaveText(/^\d+곳$/)
  const client = await page.context().newCDPSession(page)
  try {
    await client.send('DOM.enable')
    await client.send('CSS.enable')
    const { root } = await client.send('DOM.getDocument')
    const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
    assert.ok(fonts.length && fonts.every((font) => font.isCustomFont), JSON.stringify(fonts))
  } finally {
    await client.detach()
  }
}

async function roleEntry(browser, origin, keys, alias, path, screen, tab) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    await page.addInitScript(observePaint)
    await page.route('**/v1/auth/session', delay(180))
    await page.route(/\/(workspace|admin|platform)-[^/]+\.js$/, delay(300))
    await page.route('**/v1/me', delay(140))
    const anchors = alias === 'yun' ? ['member'] : ['admin', 'management']
    await loginPage(page, origin, keys, alias, path)
    await expect(button(page, screen)).toBeVisible()
    if (alias !== 'yun')
      await expect(page.locator('.mg-management-scope, .mg-management-company')).toContainText(
        alias === 'owner' ? '플랫폼 운영' : '모래상자',
      )
    await checkFrames(page, alias + ' sign-in', ['login', ...anchors])
    if (alias === 'owner') await checkMetricFont(page)
    await page.reload({ waitUntil: 'commit' })
    await expect(button(page, screen)).toBeVisible()
    await checkFrames(page, alias + ' refresh', anchors)
    if (alias === 'owner') await checkMetricFont(page)
    const startupFrames = await page.evaluate(() => window.paintTrace.splash)
    const nav = page.locator('.mg-navigation')
    const first = nav.getByRole('button').first()
    const second = button(nav, tab)
    await second.click()
    await expect(second).toHaveAttribute('aria-current', 'page')
    await checkFrames(page, alias + ' switch', anchors)
    await first.click()
    await expect(first).toHaveAttribute('aria-current', 'page')
    await checkFrames(page, alias + ' back', anchors)
    assert.equal(await page.evaluate(() => window.paintTrace.splash), startupFrames)
  } finally {
    await context.close()
  }
}

export async function rendering(origin, keys) {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch()
    try {
      await publicEntry(browser, origin, 1440, 'cold')
      await publicEntry(browser, origin, 320, 'slow')
      await publicEntry(browser, origin, 390, 'timeout')
      await retryEntry(browser, origin)
      // WebKit requires HTTPS for Secure cookies. Keep the local test server loopback-only.
      if (engine === chromium) {
        await roleEntry(browser, origin, keys, 'yun', '/login', '오늘 일정 전체 보기', '업무')
        await roleEntry(browser, origin, keys, 'min', '/admin', '계정 발급', '조직 관리')
        await roleEntry(browser, origin, keys, 'owner', '/admin', '고객사 등록', '운영 기록')
      }
    } finally {
      await browser.close()
    }
  }
}
