import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'

const app = new URL('../../packages/assets/app/', import.meta.url)
const server = 'http://server.test'
// The Windows app adds this policy to the screen. The mobile apps add none.
const { csp } = JSON.parse(
  readFileSync(new URL('../../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
).app.security
const logo = { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }

/** false: the server does not answer. A number: it answers with that error. */
type Answer = boolean | number

/** Opens the screen the Windows and mobile apps bundle, with `answer` standing in for each server check. */
async function open(page: Page, answer: (attempt: number) => Answer | Promise<Answer>, path = '') {
  let attempt = 0
  let asked = 0
  const outside: string[] = []
  // Time stands still from here, so only runFor() reaches the one-second mark.
  await page.clock.install({ time: '2026-12-23T09:00:00' })
  await page.clock.pauseAt('2026-12-23T09:01:00')
  await page.route('**', (route) => {
    outside.push(route.request().url())
    return route.abort()
  })
  await page.route('http://app.test/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    return route.fulfill({
      path: new URL(name, app).pathname,
      headers: { 'Content-Security-Policy': csp },
    })
  })
  await page.route(`${server}/**`, async (route) => {
    if (new URL(route.request().url()).pathname !== '/mingle.svg') return route.fulfill({ body: 'opened' })
    // Each check asks for the picture and, at the same time, whether the server answers at all.
    const now = await answer(route.request().resourceType() === 'image' ? ++attempt : ++asked)
    if (typeof now === 'number')
      return route.fulfill({ status: now, contentType: 'text/html', body: 'error' })
    return now ? route.fulfill(logo) : route.abort()
  })
  await page.goto(`http://app.test/index.html#${server}${path}`)
  return { attempts: () => attempt, asked: () => asked, outside }
}
function held() {
  let release = (_ok: boolean) => {}
  const answer = new Promise<boolean>((resolve) => {
    release = resolve
  })
  return { answer, release }
}
/** The installed fonts that drew any letter of these elements. Only the bundled font may draw them. */
async function strayFonts(page: Page, ...selectors: string[]) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  const stray: string[] = []
  for (const selector of selectors) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
    if (!fonts.length) stray.push(`${selector}: 글자 없음`)
    for (const font of fonts) if (!font.isCustomFont) stray.push(`${selector}: ${font.familyName}`)
  }
  await cdp.detach()
  return stray
}
/** Another round trip lets the page handle the answer before it. */
const handled = (page: Page) => page.evaluate(() => fetch('./index.html').then(() => undefined))
const card = (page: Page) => page.locator('main')
const waiting = (page: Page) => page.getByText('불러오는 중…')
const failed = (page: Page) => page.getByRole('heading', { name: '인터넷에 연결되지 않았어요' })
const trouble = (page: Page) => page.getByRole('heading', { name: '밍글에 연결하지 못했어요' })
const retry = (page: Page) => page.getByRole('button', { name: '다시 시도' })

test('앱 첫 화면 · 1초 안에 열리면 아무것도 보이지 않음', async ({ page }) => {
  const { answer, release } = held()
  await open(page, () => answer)
  await page.clock.runFor(999)
  await expect(card(page)).toBeHidden()
  release(true)
  await expect(page).toHaveURL(`${server}/app`)
})

test('앱 첫 화면 · 1초가 지나면 불러오는 중을 알리고 열리면 넘어감', async ({ page }) => {
  const { answer, release } = held()
  const { outside } = await open(page, () => answer, '/admin?tab=1')
  const status = page.getByRole('status')
  await expect(status).toBeAttached()
  await expect(status).toHaveText('', { useInnerText: true })
  await page.clock.runFor(1000)
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(status).toMatchAriaSnapshot(`
      - status:
        - main:
          - img "Mingle"
          - paragraph: 불러오는 중…
    `)
    await expect(card(page)).toBeInViewport({ ratio: 1 })
  }
  // Every letter must come from the bundled font, and nothing on the card may move.
  await page.evaluate(() => document.fonts.ready)
  expect(await strayFonts(page, 'main > p')).toEqual([])
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  expect(outside).toEqual([])
  release(true)
  await expect(page).toHaveURL(`${server}/admin?tab=1`)
})

test('앱 첫 화면 · 늦게 실패하면 안내로 바뀌고 다시 시도하면 열림', async ({ page }) => {
  const first = held()
  const second = held()
  const { attempts, asked } = await open(page, (attempt) => (attempt === 1 ? first.answer : second.answer))
  await page.clock.runFor(1000)
  await expect(waiting(page)).toBeVisible()
  // Both questions are already out, so a slow connection is waited for only once.
  await expect.poll(() => [attempts(), asked()]).toEqual([1, 1])
  first.release(false)
  await expect(failed(page)).toBeVisible()
  await expect(waiting(page)).toBeHidden()
  await page.evaluate(() => document.fonts.ready)
  expect(await strayFonts(page, 'h1', 'button')).toEqual([])

  // A slow retry keeps the message and only locks the button.
  await retry(page).click()
  await expect(retry(page)).toBeDisabled()
  await page.clock.runFor(1500)
  await expect(failed(page)).toBeVisible()
  await expect(waiting(page)).toBeHidden()
  expect(attempts()).toBe(2)
  second.release(true)
  await expect(page).toHaveURL(`${server}/app`)
})

test('앱 첫 화면 · 바로 실패하면 안내만 보이고 연결이 돌아오면 저절로 열림', async ({ page }) => {
  await open(page, (attempt) => attempt > 2)
  await expect(failed(page)).toBeVisible()
  await page.clock.runFor(1500)
  await expect(waiting(page)).toBeHidden()
  await retry(page).click()
  await expect(retry(page)).toBeEnabled()
  await expect(failed(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page).toHaveURL(`${server}/app`)
})

test('앱 첫 화면 · 새로 확인하는 동안 먼저 보낸 확인이 실패해도 화면이 그대로임', async ({ page }) => {
  const first = held()
  const second = held()
  const { attempts } = await open(page, (attempt) => (attempt === 1 ? first.answer : second.answer))
  await page.clock.runFor(1000)
  await expect(waiting(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(attempts).toBe(2)
  const lost = Promise.all(
    ['image', 'fetch'].map((type) =>
      page.waitForEvent('requestfailed', (request) => request.resourceType() === type),
    ),
  )
  first.release(false)
  await lost
  await handled(page)
  await expect(waiting(page)).toBeVisible()
  await expect(failed(page)).toBeHidden()
  second.release(false)
  await expect(failed(page)).toBeVisible()
  await expect(retry(page)).toBeEnabled()
})

test('앱 첫 화면 · 서버 오류(5xx)가 풀리면 저절로 보던 화면을 엶', async ({ page }) => {
  let status: Answer = 503
  const { attempts } = await open(page, () => status, '/admin?tab=1')
  await expect(trouble(page)).toBeVisible()
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByRole('status')).toMatchAriaSnapshot(`
      - status:
        - main:
          - img "Mingle"
          - heading "밍글에 연결하지 못했어요" [level=1]
          - paragraph: 잠시 후 다시 시도해 주세요.
          - button "다시 시도"
    `)
    await expect(card(page)).toBeInViewport({ ratio: 1 })
  }
  await page.evaluate(() => document.fonts.ready)
  expect(await strayFonts(page, 'section > div:nth-child(2) > h1', 'section p')).toEqual([])
  await expect(retry(page)).toBeEnabled()
  await page.clock.runFor(5000)
  await expect.poll(attempts).toBe(2)
  await handled(page)
  // Checking in the background leaves the screen as it is.
  await expect(trouble(page)).toBeVisible()
  await expect(retry(page)).toBeEnabled()
  status = true
  await page.clock.runFor(5000)
  await expect(page).toHaveURL(`${server}/admin?tab=1`)
})

test('앱 첫 화면 · 인터넷 끊김과 서버 오류가 서로 바뀌면 안내도 바뀜', async ({ page }) => {
  let status: Answer = false
  await open(page, () => status)
  await expect(failed(page)).toBeVisible()
  await expect(trouble(page)).toBeHidden()
  for (const [next, shown, hidden] of [
    [502, trouble, failed],
    [false, failed, trouble],
  ] as const) {
    status = next
    await page.clock.runFor(5000)
    await expect(shown(page)).toBeVisible()
    await expect(hidden(page)).toBeHidden()
    await expect(retry(page)).toBeEnabled()
  }
})

test('앱 첫 화면 · 방금 연 화면이 다시 실패하면 저절로 되풀이하지 않음', async ({ page }) => {
  let status: Answer = true
  const { attempts } = await open(page, () => status)
  await expect(page).toHaveURL(`${server}/app`)
  await page.goto(`http://app.test/index.html#${server}/app`)
  await expect(trouble(page)).toBeVisible()
  await expect(retry(page)).toBeEnabled()
  // The server is fine, so only that page fails. Opening it again would never end.
  for (let checks = 2; checks < 6; checks++) {
    await expect.poll(attempts).toBe(checks)
    await handled(page)
    await page.clock.runFor(5000)
  }
  await expect(trouble(page)).toBeVisible()
  // It opens again only after the server itself was down.
  status = 503
  await page.clock.runFor(5000)
  await expect.poll(attempts).toBe(7)
  await handled(page)
  status = true
  await page.clock.runFor(5000)
  await expect(page).toHaveURL(`${server}/app`)
})

test('앱 첫 화면 · 방금 연 화면이 연결이 끊겨 실패했으면 돌아왔을 때 저절로 열림', async ({ page }) => {
  const down = held()
  let status: Answer | Promise<Answer> = true
  let requests = 0
  await open(page, () => {
    requests++
    return status
  })
  await expect(page).toHaveURL(`${server}/app`)
  requests = 0
  status = down.answer
  await page.goto(`http://app.test/index.html#${server}/app`)
  await expect.poll(() => requests).toBe(2)
  // The connection is back before the next check, so only this check saw it down.
  status = true
  down.release(false)
  await expect(failed(page)).toBeVisible()
  await page.clock.runFor(5000)
  await expect(page).toHaveURL(`${server}/app`)
})
