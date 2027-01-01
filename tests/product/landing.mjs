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
  // Messengers show this image with a shared link. They need a full address.
  const share = await page.locator('meta[property="og:image"]').getAttribute('content')
  const picture = await page.request.get(new URL(new URL(share).pathname, page.url()).href)
  expect(picture.headers()['content-type']).toBe('image/png')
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
      const send = section.getByRole('button', { name: '문의 보내기' })
      const steps = section.getByRole('listitem')
      if (width <= 760) await expect(steps.first()).toBeHidden()
      else await expect(steps).toHaveText(['문의 보내기', '메일이나 전화로 상담', '회사 계정을 받고 시작'])
      const sent = []
      let status = 503
      await page.route('**/inquiries', (route) => {
        sent.push(route.request().postDataJSON())
        return route.fulfill({ status })
      })
      // The browser points at the field to correct, and nothing is sent.
      await send.click()
      await expect(section.getByLabel('회사명')).toBeFocused()
      await section.getByLabel('회사명').fill(' ')
      await send.click()
      await expect(section.getByLabel('회사명')).toBeFocused()
      await section.getByLabel('회사명').fill('푸른물류')
      await section.getByLabel('담당자 이름').fill('한도윤')
      await section.getByLabel('예상 사용 인원').selectOption('21~50명')
      await section.getByLabel('업무 이메일').fill('doyun@pureun')
      await send.click()
      await expect(section.getByLabel('업무 이메일')).toBeFocused()
      expect(sent).toHaveLength(0)
      await section.getByLabel('업무 이메일').fill('doyun@pureun.example')
      // Not delivered: the form stays as it was and can be sent again.
      const failed = page.waitForResponse('**/inquiries')
      await send.click()
      await failed
      await expect(send).toBeEnabled()
      await expect(section.getByLabel('회사명')).toHaveValue('푸른물류')
      await expect(section.getByRole('alert')).toHaveText('보내지 못했어요. 잠시 후 다시 시도해 주세요.')
      status = 204
      await send.click()
      await expect(section.getByRole('status')).toBeFocused()
      await expect(section.getByRole('heading', { name: '문의를 보냈어요' })).toBeVisible()
      await expect(send).toBeHidden()
      expect(sent).toHaveLength(2)
      expect(sent[1]).toEqual({
        company: '푸른물류',
        name: '한도윤',
        email: 'doyun@pureun.example',
        phone: '',
        people: '21~50명',
        body: '',
      })
      await page.unroute('**/inquiries')
      const privacy = page.getByRole('button', { name: '개인정보처리방침' })
      await privacy.click()
      await expect(page.getByRole('dialog', { name: '개인정보처리방침' })).toContainText(
        '상담이 끝난 뒤 3개월까지',
      )
      await page.keyboard.press('Escape')
      await expect(privacy).toBeFocused()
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
