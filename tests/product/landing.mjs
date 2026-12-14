import { expect } from '@playwright/test'

export async function checkLanding(page, width) {
  await page.setViewportSize({ width, height: 844 })
  const header = page.locator('header')
  const links = header.getByRole('navigation').getByRole('link')
  await expect(links).toHaveCount(3)
  await expect(page.locator('a[href="/login"],a[download]')).toHaveCount(0)
  const icons = page.locator('.orbit > span')
  if (await icons.first().isVisible()) {
    const title = page.locator('h1 > span')
    const [left, first, last, right] = await Promise.all(
      [icons.first(), title.first(), title.last(), icons.last()].map((el) => el.boundingBox()),
    )
    expect(left.x + left.width).toBeLessThan(first.x)
    expect(last.x + last.width).toBeLessThan(right.x)
  }
  const hero = page.locator('.hero > a')
  await expect(hero).toHaveAccessibleName('서비스 미리보기')
  await expect(hero).toHaveAttribute('href', '#preview')
  await hero.click()
  await expect(page.locator('#preview')).toBeFocused()

  const menu = [
    ['서비스 미리보기', '#preview'],
    ['자주 묻는 질문', '#faq'],
    ['도입 문의하기', '#inquiry'],
  ]
  for (const [i, [name, target]] of menu.entries()) {
    await expect(links.nth(i)).toHaveAccessibleName(name)
    await expect(links.nth(i)).toHaveAttribute('href', target)
  }
  for (const i of [1, 2, 0]) {
    const section = page.locator(menu[i][1])
    await links.nth(i).click()
    await expect(section).toBeFocused()
    await expect
      .poll(async () => {
        const bar = await header.boundingBox()
        const title = await section.locator('h2').boundingBox()
        return Math.abs(bar.y) < 1 && title.y >= bar.height - 1 && title.y < 360
      })
      .toBe(true)
    if (i === 1) {
      await section.locator('summary').first().click()
      await expect(section.locator('details[open] p')).toBeVisible()
    }
    if (i === 2) {
      await expect(section.getByRole('button', { name: '문의 접수 준비 중' })).toBeDisabled()
      await expect(section.locator('input:enabled,textarea:enabled,select:enabled,form')).toHaveCount(0)
    }
  }

  const choices = page.locator('[data-screen]')
  await expect(choices).toHaveCount(5)
  for (const [i, id] of ['01', '03', '04', '07', '06'].entries()) {
    await choices.nth(i).click()
    await expect(choices.nth(i)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('#demo')).toHaveAttribute('src', `screens/${id}.png`)
    await page.locator('#demo').evaluate((img) => img.decode())
  }
  await page.locator('.stage').click()
  const gallery = page.getByRole('dialog')
  await expect(gallery).toHaveAccessibleName('근태·휴가')
  await gallery.getByRole('button', { name: '다음 화면' }).click()
  await expect(gallery).toHaveAccessibleName('메신저')
  await gallery.getByRole('button', { name: '화면 확대' }).click()
  await expect(gallery.getByRole('button', { name: '한 화면에 맞추기' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.stage')).toBeFocused()
}
