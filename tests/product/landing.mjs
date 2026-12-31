import { expect } from '@playwright/test'

export async function checkLanding(page, width) {
  await page.setViewportSize({ width: 320, height: 700 })
  const lines = await page.locator('#headline em').evaluate(async (phrase) => {
    await document.fonts.ready
    const range = document.createRange()
    range.selectNodeContents(phrase)
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
  })
  expect(lines, '서비스 소개 제목의 강조 문구가 한 줄에 있어야 합니다.').toBe(1)
  await page.setViewportSize({ width, height: 844 })
  const header = page.locator('header')
  const links = header.getByRole('navigation').getByRole('link')
  await expect(links).toHaveCount(4)
  await expect(page.locator('a[href="/login"],a[download]')).toHaveCount(0)
  const kit = page.locator('.hero .kit')
  await kit.evaluate((image) => image.decode())
  const title = page.getByRole('heading', { level: 1 })
  const [art, text] = await Promise.all([kit.boundingBox(), title.boundingBox()])
  expect(art.y + art.height).toBeLessThan(text.y)
  expect(Math.abs(art.x + art.width / 2 - width / 2)).toBeLessThan(2)
  await expect(page.locator('.hero-art .approved')).toBeVisible()
  if (width <= 700) await expect(page.locator('.hero-art .message')).toBeHidden()
  else await expect(page.locator('.hero-art .message')).toBeVisible()
  const hero = page.locator('.hero > a')
  await expect(hero).toHaveAccessibleName('서비스 미리보기')
  await expect(hero).toHaveAttribute('href', '#preview')
  await hero.click()
  await expect(page.locator('#preview')).toBeFocused()

  const menu = [
    ['서비스 미리보기', '#preview'],
    ['요금 안내', '#pricing'],
    ['자주 묻는 질문', '#faq'],
    // The short menu hides the ending. Its name must stay the visible text.
    [width <= 540 ? '도입 문의' : '도입 문의하기', '#inquiry'],
  ]
  for (const [i, [name, target]] of menu.entries()) {
    await expect(links.nth(i)).toHaveAccessibleName(name)
    await expect(links.nth(i)).toHaveAttribute('href', target)
  }
  for (const i of [1, 2, 3, 0]) {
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
      const people = section.getByRole('spinbutton', { name: '사용 인원' })
      const slide = section.getByRole('slider', { name: '사용 인원 조절' })
      for (const [count, name, fee] of [
        ['16', '월 최소 요금', '79,000원'],
        ['17', '예상 월 요금', '83,300원'],
        ['300', '예상 월 요금', '1,470,000원'],
      ]) {
        await people.fill(count)
        await expect(section.locator('.sum')).toHaveText(name + fee)
        await expect(slide).toHaveValue(count)
      }
      await people.fill('301')
      await expect(section.getByRole('alert')).toBeVisible()
      await expect(section.locator('#fee')).toHaveText('-')
      await people.fill('')
      await expect(section.getByRole('alert')).toBeHidden()
      await expect(section.locator('#fee')).toHaveText('-')
      await slide.fill('40')
      await expect(people).toHaveValue('40')
      await expect(section.locator('.sum')).toHaveText('예상 월 요금196,000원')
      await expect(section.getByRole('alert')).toBeHidden()
    }
    if (i === 2) {
      await section.locator('summary').first().click()
      await expect(section.locator('details[open] p')).toBeVisible()
    }
    if (i === 3) {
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
