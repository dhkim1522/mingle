import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

async function open(page: Page, request: APIRequestContext) {
  const index = await (await request.get('/storybook/index.json')).json()
  const story = Object.values(index.entries as Record<string, { id: string; name: string }>).find(
    (item) => item.name === '시각 입력',
  )
  expect(story).toBeTruthy()
  await page.goto(
    new URL(`/storybook/iframe.html?viewMode=story&id=${story?.id}`, test.info().project.use.baseURL).href,
  )
  await expect(field(page, '시작')).toBeVisible()
}
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const list = (page: Page) => page.getByRole('listbox', { name: '시각' })
const row = (page: Page, time: string) => list(page).getByRole('option', { name: time, exact: true })

test('시각 칸 · 숫자만 쳐도 되고 칸을 나갈 때 정리함', async ({ page, request }) => {
  await open(page, request)
  const start = field(page, '시작')
  await start.click()
  await page.keyboard.type('930')
  await expect(start).toHaveValue('930')
  await field(page, '종료').focus()
  await expect(start).toHaveValue('09:30')
  // Also when the keyboard had already selected the text.
  await page.keyboard.press('Shift+Tab')
  await start.click()
  await page.keyboard.type('945')
  await expect(start).toHaveValue('945')
  // Pressing save straight away takes what was typed, in a form that reads the field and in one that holds it.
  await start.press('ControlOrMeta+a')
  await page.keyboard.type('9')
  await page.keyboard.press('Tab')
  await page.keyboard.type('815')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.locator('output')).toHaveText('09:00/08:15')
  // What cannot be read stays in the field, and the earlier time is not kept behind it.
  await field(page, '종료').click()
  await page.keyboard.type('2570')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(field(page, '종료')).toHaveValue('2570')
  await expect(page.locator('output')).toHaveText('09:00/')
  // A time set by the form replaces it.
  await page.getByRole('button', { name: '종료 채우기' }).click()
  await expect(field(page, '종료')).toHaveValue('21:00')
  // Enter in a closed field puts it in order and submits.
  await start.press('ControlOrMeta+a')
  await page.keyboard.type('1105')
  await page.keyboard.press('Enter')
  await expect(page.locator('output')).toHaveText('11:05/21:00')
})

test('시각 칸 · 목록을 마우스와 키보드로 고름', async ({ page, request }) => {
  await open(page, request)
  const end = field(page, '종료')
  await end.click()
  await expect(end).toHaveAttribute('aria-expanded', 'true')
  await expect(list(page).getByRole('option')).toHaveCount(48)
  await expect(row(page, '20:00')).toBeInViewport({ ratio: 1 })
  await expect(row(page, '20:00')).toHaveAttribute('data-near', 'true')
  await expect(end).not.toHaveAttribute('aria-activedescendant')
  // The list is as wide as its field.
  const [box, menu] = [await end.boundingBox(), await list(page).boundingBox()]
  expect(menu?.width).toBeCloseTo(box?.width ?? 0, 0)
  await row(page, '21:30').click()
  await expect(end).toHaveValue('21:30')
  await expect(end).toBeFocused()
  await expect(list(page)).toHaveCount(0)
  await end.press('ArrowDown')
  await expect(row(page, '21:30')).toHaveAttribute('aria-selected', 'true')
  await end.press('ArrowDown')
  await expect(end).toHaveAttribute(
    'aria-activedescendant',
    (await row(page, '22:00').getAttribute('id')) ?? '',
  )
  // Choosing with Enter does not submit the form.
  await end.press('Enter')
  await expect(end).toHaveValue('22:00')
  await expect(page.locator('output')).toHaveText('')
  // From a time between two rows the arrows go to the rows around it. Typed digits win over a close row.
  await end.click()
  await page.keyboard.type('2010')
  await expect(row(page, '20:00')).toHaveAttribute('data-near', 'true')
  await end.press('Enter')
  await expect(end).toHaveValue('20:10')
  await end.press('ArrowDown')
  await end.press('ArrowDown')
  await end.press('Enter')
  await expect(end).toHaveValue('20:30')
  // An empty field opens at the start of the working day without suggesting it as chosen.
  await field(page, '빈 칸').click()
  await expect(row(page, '09:00')).toBeInViewport({ ratio: 1 })
  await expect(list(page).locator('[data-near]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await field(page, '읽기 전용').click()
  await expect(list(page)).toHaveCount(0)
  await expect(field(page, '입력 잠금')).toBeDisabled()
  await expect(page.getByLabel(/^오류/)).toHaveAccessibleDescription('시각을 09:30처럼 입력해 주세요.')
})

test('시각 칸 · 창 안에서 Esc는 목록만 닫고 목록이 화면 안에 있음', async ({ page, request }) => {
  await page.setViewportSize({ width: 800, height: 420 })
  await open(page, request)
  await page.getByRole('button', { name: '창에서 열기' }).click()
  const inside = field(page, '창 안의 시각')
  await inside.click()
  await expect(inside).toHaveValue('09:30')
  await expect(row(page, '09:30')).toBeInViewport({ ratio: 1 })
  const menu = await list(page).boundingBox()
  expect(menu?.y).toBeGreaterThanOrEqual(0)
  expect((menu?.y ?? 0) + (menu?.height ?? 0)).toBeLessThanOrEqual(420)
  // The list scrolls even though the dialog holds the page still.
  await row(page, '09:30').hover()
  await page.mouse.wheel(0, 400)
  await expect(row(page, '09:30')).not.toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(list(page)).toHaveCount(0)
  await expect(page.getByRole('dialog')).toBeVisible()
  // The first press outside closes only the list too.
  await inside.click()
  await expect(row(page, '09:30')).toBeInViewport({ ratio: 1 })
  await page.mouse.click(5, 5)
  await expect(list(page)).toHaveCount(0)
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('시각 칸 · 손가락으로 쓰는 기기는 기본 시각 선택기를 씀', async ({ browser, request }) => {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  })
  const page = await context.newPage()
  await open(page, request)
  const end = field(page, '종료')
  await expect(end).toHaveAttribute('type', 'time')
  await end.tap()
  await expect(list(page)).toHaveCount(0)
  await end.fill('19:45')
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await expect(page.locator('output')).toHaveText('18:00/19:45')
  await context.close()
})
