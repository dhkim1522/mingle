import { chromium, expect } from '@playwright/test'

/** How long a screen may take. Only GitHub's Macs, which are slow, ask for more. */
export const wait = Number(process.env.MINGLE_DEVICE_WAIT ?? 15) * 1000

/**
 * What a scenario can do on a device. Every device offers the same names. A target is
 * `{ role, name, has, within }`: the role and name a screen reader gives, a text inside, and the target around it.
 * `press` replaces the click of a mouse where the device is touched.
 */
export function pageDevice(page, press = (found) => found.click({ timeout: wait })) {
  const find = (scope, { role, name, has, within }) => {
    let found = (within ? find(scope, within) : scope).getByRole(role, {
      ...(name === undefined ? {} : { name }),
      exact: typeof name === 'string',
    })
    if (has) found = found.filter({ hasText: has })
    return found.filter({ visible: true })
  }
  const one = (target) => find(page(), target).first()
  const field = (label, within) =>
    (within ? find(page(), within).first() : page())
      .getByLabel(label, { exact: typeof label === 'string' })
      .filter({ visible: true })
      .first()
  return {
    tap: (target) => press(one(target)),
    see: (target, ms = wait) => expect(one(target)).toBeVisible({ timeout: ms }),
    gone: (target, ms = wait) => expect(find(page(), target)).toHaveCount(0, { timeout: ms }),
    visible: (target) => one(target).isVisible(),
    texts: (target) => find(page(), target).allInnerTexts(),
    describe: (target) => one(target).getAttribute('aria-description', { timeout: wait }),
    fill: (label, value, within) => field(label, within).fill(value, { timeout: wait }),
    value: (label, within) => field(label, within).inputValue({ timeout: wait }),
    choose: (label, option, within) =>
      field(label, within).selectOption({ label: option }, { timeout: wait }),
    attach: (label, file) => page().getByLabel(label, { exact: true }).setInputFiles(file, { timeout: wait }),
    run: (code, arg) => page().evaluate(code, arg),
    async open(url) {
      // The page may be on its way elsewhere by itself, such as to the login screen.
      await page()
        .goto(url)
        .catch((error) => {
          if (!/interrupted by another navigation|ERR_ABORTED/.test(error.message)) throw error
          return page().goto(url)
        })
    },
    shot: (path) => page().screenshot({ path }),
  }
}

/** A browser on this Mac. `app` makes the server treat it as the phone app. */
export async function browserDevice({ origin, line, title, viewport, app, show }) {
  const { host } = new URL(origin)
  // The page keeps the server's own address, while its traffic goes through this device's line.
  const browser = await chromium.launch({
    headless: !show,
    // Playwright would end the process as soon as the browser closes, before the test database is removed.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args: [`--host-resolver-rules=MAP ${host} 127.0.0.1:${line.port}`],
  })
  const plain = await browser.newContext()
  const agent = await (await plain.newPage()).evaluate(() => navigator.userAgent)
  await plain.close()
  const context = await browser.newContext({
    viewport,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    ...(app ? { userAgent: `${agent} MingleApp/0.0.0 (${app})`, hasTouch: true } : {}),
  })
  let page = await context.newPage()
  return {
    ...pageDevice(() => page),
    title,
    origin,
    kind: '브라우저',
    offline: (value) => line.offline(value),
    async restart() {
      await page.close()
      page = await context.newPage()
      await page.goto(origin + '/app')
    },
    async close() {
      await browser.close()
    },
  }
}
