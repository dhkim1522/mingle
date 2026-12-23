import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true }).first()
const viewport = (page) => page.locator('meta[name="viewport"]').getAttribute('content')
// What the Android shell does for the back button (`apps/mobile/android/.../MainActivity.java`).
const back = (page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('mingle:back', { cancelable: true })))

/** The same screens inside the iPhone and Android shells, with the native side replaced by a recorder. */
export async function phoneApp(browser, origin, keys) {
  for (const platform of ['ios', 'android']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.addInitScript((name) => {
      window.saved = []
      window.Capacitor = {
        getPlatform: () => name,
        nativePromise: async (...call) => void window.saved.push(call),
      }
    }, platform)
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      await loginPage(page, origin, keys, 'min')
      await expect(button(page, '더보기')).toBeVisible()
      assert.equal((await viewport(page)).includes('viewport-fit=cover'), platform === 'ios')

      assert.equal(await back(page), false, 'Without a dialog the shell goes back itself')
      await button(page, '더보기').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      assert.equal(await back(page), true)
      await expect(page.getByRole('dialog')).toHaveCount(0)

      await button(page, '더보기').click()
      await button(page.getByRole('dialog'), '관리자 시스템').click()
      await expect(page).toHaveURL(origin + '/admin')
      await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()
      assert.equal(context.pages().length, 1, 'A new window would open a browser without the login')

      let downloads = 0
      page.on('download', () => downloads++)
      await button(page, '일괄 발급').click()
      await page.getByRole('link', { name: 'CSV 양식 받기' }).click()
      await expect.poll(() => page.evaluate(() => window.saved.length)).toBe(1)
      const [plugin, method, file] = await page.evaluate(() => window.saved[0])
      assert.deepEqual([plugin, method], ['SaveFile', 'save'])
      assert.deepEqual([file.name, file.type], ['밍글-구성원.csv', 'text/csv'])
      assert.match(Buffer.from(file.data, 'base64').toString(), /^\ufeff아이디,이름,부서/)
      assert.equal(downloads, 0)
    } finally {
      await context.close()
    }
  }
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(origin + '/login')
    await expect(button(page, '로그인')).toBeVisible()
    assert.equal((await viewport(page)).includes('viewport-fit'), false, 'Browsers keep their own margins')
  } finally {
    await context.close()
  }
}
