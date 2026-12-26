import { type APIRequestContext, expect, test } from '@playwright/test'

async function storyUrl(request: APIRequestContext, name: string) {
  const index = await (await request.get('/storybook/index.json')).json()
  const story = Object.values(index.entries as Record<string, { id: string; name: string }>).find(
    (item) => item.name === name,
  )
  expect(story).toBeTruthy()
  return `/storybook/iframe.html?viewMode=story&id=${story?.id}`
}

// Timing, pausing and the limit live only in the shared region, so one story covers every screen.
test('토스트 · 표시 시간, 멈춤, 반복과 최대 개수', async ({ page, request }) => {
  await page.clock.install()
  await page.goto(await storyUrl(request, '화면에 띄우기'))
  const show = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const item = (text: string) => page.locator('.mg-toast', { hasText: text })
  const done = item('저장했어요')
  await show('완료')
  await expect(done).toBeVisible()
  await page.clock.runFor(2500)
  await expect(done).toBeVisible()
  await page.clock.runFor(700)
  await expect(done).toHaveCount(0)

  // Focus keeps it on screen even after the pointer passes over it or the result repeats.
  await show('완료')
  const close = done.getByRole('button', { name: '알림 닫기' })
  await close.focus()
  await done.hover()
  await page.mouse.move(1, 1)
  await page.clock.runFor(4000)
  await expect(done).toBeVisible()
  await page.getByRole('button', { name: '완료', exact: true }).evaluate((el: HTMLElement) => el.click())
  await expect(done).toHaveCount(1)
  await expect(close).toBeFocused()
  await page.clock.runFor(4000)
  await expect(done).toBeVisible()
  await close.click()
  await expect(done).toHaveCount(0)

  // Failures stay until closed. The newest result is still shown when three of them remain.
  for (const name of ['실패 1', '실패 2', '실패 3']) await show(name)
  await page.clock.runFor(20000)
  await expect(page.getByRole('alert')).toHaveCount(3)
  await show('경고')
  await expect(item('일부를 저장하지 못했어요')).toBeVisible()
  await expect(page.locator('.mg-toast')).toHaveCount(3)
  await expect(item('첫 번째 실패')).toHaveCount(0)

  // A notice that waits for a decision also stays until its button or close is pressed.
  await show('새 버전')
  const update = item('새 버전이 있어요')
  await page.clock.runFor(20000)
  await expect(update).toBeVisible()
  await update.getByRole('button', { name: '업데이트' }).click()
  await expect(update).toHaveCount(0)
})

// Chromium has no iOS keyboard, so these two replay what iPhone Safari was measured to do.
test('iPhone · 키보드가 열려도 토스트가 작성창을 가리지 않음', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 714 })
  await page.goto(await storyUrl(request, '작성창 위에 띄우기'))
  const composer = page.locator('footer')
  await expect(composer).toBeVisible()
  // The page is pushed up by 330px: rects follow the visible part, fixed offsets do not.
  await page.evaluate(() => {
    const pushed = 330
    const measure = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      const { x, y, width, height } = measure.call(this)
      return new DOMRect(x, y - pushed, width, height)
    }
    Object.defineProperties(window.visualViewport, {
      offsetTop: { value: pushed },
      height: { value: innerHeight - pushed },
    })
  })
  await page.getByRole('button', { name: '실패', exact: true }).click()
  const box = (selector: string) =>
    page.locator(selector).evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect()
      return { top, bottom }
    })
  await expect(page.locator('.mg-toast')).toBeVisible()
  await expect
    .poll(async () => Math.abs((await box('footer')).top - (await box('.mg-toaster')).bottom - 10))
    .toBeLessThanOrEqual(1)
})

test('iPhone · 입력칸을 눌러도 확대되지 않는 글자 크기와 날짜 칸 모양', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 714 })
  let opened = 0
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/@supports\s*\(-webkit-touch-callout:\s*none\)/g, () => {
      opened++
      return '@supports (display: block)'
    })
    await route.fulfill({ response, body })
  })
  await page.goto(await storyUrl(request, '작성창 위에 띄우기'))
  for (const field of [page.getByRole('searchbox'), page.getByRole('textbox', { name: '메시지 보내기' })]) {
    await expect(field).toBeVisible()
    await expect(field).toHaveCSS('font-size', '16px')
  }
  // 날짜·시간 칸은 iOS에서만 기본 모양을 빼야 여백과 테두리만큼 넘치지 않는다.
  const looks = await page.getByRole('searchbox').evaluate((field: HTMLInputElement) =>
    ['date', 'time', 'datetime-local', 'text'].map((type) => {
      field.type = type
      return getComputedStyle(field).appearance
    }),
  )
  expect(looks).toEqual(['none', 'none', 'none', 'auto'])
  expect(opened).toBeGreaterThan(0)
})
