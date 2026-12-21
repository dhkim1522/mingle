import { expect, test } from '@playwright/test'

// Timing, pausing and the limit live only in the shared region, so one story covers every screen.
test('토스트 · 표시 시간, 멈춤, 반복과 최대 개수', async ({ page, request }) => {
  const index = await (await request.get('/storybook/index.json')).json()
  const story = Object.values(index.entries as Record<string, { id: string; name: string }>).find(
    (item) => item.name === '화면에 띄우기',
  )
  expect(story).toBeTruthy()
  await page.clock.install()
  await page.goto(`/storybook/iframe.html?viewMode=story&id=${story?.id}`)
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
})
