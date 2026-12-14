import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

export async function preferences(browser, origin, keys) {
  const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 800 } })
  const page = await context.newPage()
  const html = page.locator('html')
  const dialog = page.getByRole('dialog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const mode = (value) => expect(html).toHaveAttribute('data-mode', value)
  const toggle = (name) => dialog.getByRole('switch', { name, exact: typeof name === 'string' }).click()
  const settings = async () => {
    if (await page.locator('.mg-management').isVisible()) await button(/내 프로필/).click()
    await button('개인 설정').click()
  }
  const navigation = async () => {
    await page.mouse.move(1000, 1)
    const root = page.locator('.mg-sidebar')
    await expect(page.locator('.mg-navigation > button[aria-current="page"]')).toBeVisible()
    return root.evaluate((node) => {
      const rail = getComputedStyle(node)
      const current = getComputedStyle(node.querySelector('.mg-navigation > button[aria-current="page"]'))
      const other = getComputedStyle(node.querySelector('.mg-navigation > button:not([aria-current])'))
      return [
        rail.backgroundColor,
        rail.color,
        rail.boxShadow,
        current.backgroundColor,
        current.color,
        current.borderRadius,
        current.fontFamily,
        current.fontWeight,
        other.color,
      ]
    })
  }
  page.setDefaultTimeout(10000)
  try {
    await loginPage(page, origin, keys, 'min', '/admin')
    const heading = page.getByRole('heading', { name: '관리 홈' })
    await expect(heading).toBeVisible()
    await mode('light')
    const light = await navigation()
    assert.equal(light[0], 'rgb(255, 255, 255)')
    const start = await heading.boundingBox()
    const done = Promise.withResolvers()
    await page.route(
      origin + '/v1/admin/overview',
      async (route) => {
        await done.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      const request = page.waitForRequest(origin + '/v1/admin/overview')
      await button('새로고침').click()
      await request
      assert.deepEqual(await heading.boundingBox(), start)
    } finally {
      done.resolve()
    }
    await settings()
    await button('다크', dialog).click()
    await mode('dark')
    await page.keyboard.press('Escape')
    await mode('light')
    await settings()
    await button('기기 설정', dialog).click()
    await mode('dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await mode('light')
    await button('오션', dialog).click()
    await toggle('본문 글자 크게')
    await toggle('화면 효과 줄이기')
    await button('대화와 업무', dialog).click()
    await toggle('Ctrl 또는 ⌘ + Enter로 전송')
    await toggle('업무 카드 간격 좁게')
    await dialog.getByLabel('업무를 열 때').selectOption('calendar')
    await button('저장', dialog).click()
    await page.reload()
    await expect(heading).toBeVisible()
    for (const [key, value] of Object.entries({
      theme: 'ocean',
      'text-size': 'large',
      motion: 'reduced',
      cards: 'compact',
    }))
      await expect(html).toHaveAttribute('data-' + key, value)
    await page.emulateMedia({ colorScheme: 'dark' })
    await mode('dark')
    const dark = await navigation()
    assert.notEqual(dark[0], light[0])
    await button(/내 프로필/).click()
    await button('그룹웨어로 돌아가기').click()
    await expect(button('결재')).toBeVisible()
    assert.deepEqual(await navigation(), dark)
    await button('결재').click()
    const box = button('위임 관리')
    await expect(box).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const position = await box.boundingBox()
    await button('처리 내역').hover()
    assert.deepEqual(await box.boundingBox(), position)
    await button('처리 내역').click()
    await page.mouse.move(1, 1)
    assert.deepEqual(await box.boundingBox(), position)
    await button('근태·휴가').click()
    const clock = page.locator('.staff-time')
    await expect(clock).toBeVisible()
    await button('이전 달').click()
    const month = page.locator('.staff-panel .staff-inline b').first()
    const selected = await month.innerText()
    const oldPosition = await clock.boundingBox()
    const target = origin + '/v1/me/shifts/current'
    const gate = Promise.withResolvers()
    await page.route(
      target,
      async (route) => {
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      const request = page.waitForRequest(target)
      await button('근태 새로고침').click()
      await request
      await expect(button('근태 새로고침')).toBeDisabled()
      assert.deepEqual(await clock.boundingBox(), oldPosition)
    } finally {
      gate.resolve()
    }
    await expect(button('근태 새로고침')).toBeEnabled()
    await expect(month).toHaveText(selected)
    await button('업무').click()
    await expect(button('캘린더')).toHaveAttribute('aria-pressed', 'true')
    await settings()
    await button('대화와 업무', dialog).click()
    await dialog.getByLabel('업무를 열 때').selectOption('board')
    await button('저장', dialog).click()
    await button('대화').click()
    await button('업무').click()
    await expect(button('보드')).toHaveAttribute('aria-pressed', 'true')
    await button('대화').click()
    await page
      .getByRole('complementary')
      .getByRole('button', { name: /이윤서/ })
      .first()
      .click()
    const composer = page.getByLabel('메시지 보내기')
    await composer.fill('한 줄')
    await composer.press('Enter')
    await expect(composer).toHaveValue('한 줄\n')
    await composer.fill('')
    await page.setViewportSize({ width: 320, height: 740 })
    await button('대화 목록').click()
    const rail = page.getByRole('navigation', { name: '주 메뉴' })
    assert.ok(
      await rail.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          Array.from(el.querySelectorAll('button'))
            .filter((b) => b.clientWidth > 0)
            .every((b) => parseFloat(getComputedStyle(b).fontSize) >= 12 && b.scrollWidth <= b.clientWidth),
      ),
    )
    await button('더보기').click()
    await settings()
    await expect(dialog.getByRole('heading', { name: '개인 설정' })).toBeVisible()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await button('기본값', dialog).click()
    await mode('light')
    await button('취소', dialog).click()
    await mode('dark')
    await expect(button('더보기')).toBeFocused()
    await page.setViewportSize({ width: 1440, height: 800 })
    await button(/내 프로필/).click()
    await button('로그아웃').click()
    await button('로그아웃', dialog).click()
    await expect(button('로그인')).toBeVisible()
    await mode('light')
    await loginPage(page, origin, keys, 'yun')
    await expect(button('업무')).toBeVisible()
    await mode('light')
    await expect(html).toHaveAttribute('data-theme', 'lilac')
    assert.deepEqual(await navigation(), light)
    await button(/내 프로필/).click()
    await button('로그아웃').click()
    await button('로그아웃', dialog).click()
    await expect(button('로그인')).toBeVisible()
    await loginPage(page, origin, keys, 'owner', '/login')
    await expect(button('고객사 등록')).toHaveCount(1)
    assert.deepEqual(await navigation(), light)
    await settings()
    await button('다크', dialog).click()
    await button('저장', dialog).click()
    await page.reload()
    await expect(button(/내 프로필/)).toBeVisible()
    await mode('dark')
    await settings()
    await button('기본값', dialog).click()
    await button('저장', dialog).click()
    await mode('light')
  } finally {
    await context.close()
  }
}
