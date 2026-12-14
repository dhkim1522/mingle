import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()

export async function navigation(browser, origin, keys) {
  for (const [screen, who, path, label] of [
    ['admin', 'min', '/admin', '조직·계정'],
    ['platform', 'owner', '/admin', '고객사 등록'],
    ['workspace', 'min', '/login', '새 대화'],
  ]) {
    const context = await browser.newContext()
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      const asset = new RegExp('/' + screen + '-[^/]+[.]js$')
      await page.route(asset, (route) => route.abort('failed'))
      if (screen === 'workspace') {
        await page.route(origin + '/v1/auth/login', async (route) => {
          await page.getByRole('status').filter({ hasText: '로그인 요청을 처리' }).waitFor()
          await route.continue()
        })
      }
      await loginPage(page, origin, keys, who, path)
      await expect(page.getByRole('heading', { name: '화면을 불러오지 못했어요' })).toBeVisible()
      await page.unroute(asset)
      await button(page, '다시 시도').click()
      await expect(button(page, label)).toBeVisible()
      if (screen !== 'workspace') continue

      const current = (name) => expect(button(page, name)).toHaveAttribute('aria-current', 'page')
      await button(page, '업무').click()
      await current('업무')
      await page.goBack()
      await current('대화')
      await page.goForward()
      await current('업무')
      await button(page, '개인 설정').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.goBack()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await current('업무')

      const other = await context.newPage()
      await other.goto(origin + '/admin')
      await button(other, /내 프로필/).click()
      for (const tab of [page, other]) await button(tab, '개인 설정').click()
      await button(page, '다크').click()
      await button(page, '저장').click()
      await expect(other.locator('html')).toHaveAttribute('data-mode', 'dark')
      await other.getByRole('switch', { name: '본문 글자 크게' }).click()
      await button(other, '저장').click()
      for (const tab of [page, other]) {
        await expect(tab.locator('html')).toHaveAttribute('data-text-size', 'large')
        await expect(tab.locator('html')).toHaveAttribute('data-mode', 'dark')
      }
      await other.reload()
      await expect(other.locator('html[data-mode="dark"][data-text-size="large"]')).toHaveCount(1)
      await button(page, /내 프로필/).click()
      await button(page, '로그아웃').click()
      await button(page.getByRole('dialog'), '로그아웃').click()
      await expect(button(page, '로그인')).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL(origin + '/login')
      await expect(button(page, '로그인')).toBeVisible()
    } finally {
      await context.close()
    }
  }
}
