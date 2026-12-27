import {
  type APIRequestContext,
  type Browser,
  chromium,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test'

async function open(page: Page, request: APIRequestContext) {
  const index = await (await request.get('/storybook/index.json')).json()
  const story = Object.values(index.entries as Record<string, { id: string; name: string }>).find(
    (item) => item.name === '빈 날짜 칸',
  )
  expect(story).toBeTruthy()
  await page.goto(
    new URL(`/storybook/iframe.html?viewMode=story&id=${story?.id}`, test.info().project.use.baseURL).href,
  )
  await expect(field(page, '시작일')).toBeVisible()
}
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
/** What is actually drawn: editable parts cover the hint while a field is being edited. */
const hint = (input: Locator, parts = true) =>
  input.evaluate((el, parts) => {
    const { content } = getComputedStyle(el, '::before')
    const covered = parts && el.matches(':focus-within')
    return content === 'none' || covered ? '' : content.split('"')[1]
  }, parts)
const shows = (input: Locator, text: string) => expect.poll(() => hint(input)).toBe(text)
const dropHint = (page: Page) => page.addStyleTag({ content: 'input::before { content: none !important }' })
/** While a part of the date is being edited, nothing of the hint may show through. */
async function expectSameWithoutHint(page: Page, input: Locator) {
  const before = await input.screenshot({ caret: 'hide' })
  const style = await dropHint(page)
  expect(before.equals(await input.screenshot({ caret: 'hide' }))).toBe(true)
  await style.evaluate((el) => (el as Element).remove())
}
/** Without the hint, an empty date field must look like an empty text field where the date goes. */
async function expectNothingBehind(page: Page, input: Locator) {
  const box = await input.boundingBox()
  if (!box) throw new Error('날짜 칸이 보이지 않아요.')
  const clip = { x: box.x + 4, y: box.y + 4, width: box.width - 44, height: box.height - 8 }
  await dropHint(page)
  const date = await page.screenshot({ clip })
  await input.evaluate((el: HTMLInputElement) => {
    el.type = 'text'
  })
  expect(date.equals(await page.screenshot({ clip }))).toBe(true)
}

test('빈 날짜 칸 · 안내 문구는 비어 있을 때만 보이고 값으로 읽히지 않음', async ({ page, request }) => {
  await open(page, request)
  for (const name of ['시작일', '마감일', '읽기 전용', '입력 잠금', '오류'])
    await shows(field(page, name), '날짜 선택')
  await shows(field(page, '위임 시작'), '날짜·시간 선택')
  await shows(field(page, '입사일'), '')
  await shows(field(page, '근무 시작'), '')
  // The label stays the whole name and the field stays empty for screen readers.
  const tree = await page.locator('form').ariaSnapshot()
  expect(tree).toContain('- textbox "시작일"\n')
  expect(tree).not.toContain('선택')
  // The hint changes neither the size nor the colour rule of the field.
  const size = (name: string) =>
    field(page, name).evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight])
  expect(await size('시작일')).toEqual(await size('입사일'))
  expect(
    await field(page, '시작일').evaluate((el) => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.color = 'var(--placeholder)'
      return getComputedStyle(el, '::before').color === getComputedStyle(probe).color
    }),
  ).toBe(true)
  await expectNothingBehind(page, field(page, '시작일'))
})

test('빈 날짜 칸 · 누르면 바로 입력하고 일부만 입력한 내용은 가리지 않음', async ({ page, request }) => {
  await open(page, request)
  const start = field(page, '시작일')
  // Pressing the hint lands on the part of the date under it.
  await start.click({ position: { x: 24, y: 20 } })
  await expect(start).toBeFocused()
  await shows(start, '')
  await expectSameWithoutHint(page, start)
  await page.keyboard.type('12')
  await field(page, '마감일').focus()
  expect(await start.evaluate((el: HTMLInputElement) => [el.value, el.validity.badInput])).toEqual(['', true])
  await shows(start, '')
  await shows(field(page, '마감일'), '')
  // The calendar button is part of the field, so the native format stays while it has focus.
  await field(page, '위임 시작').focus()
  for (let part = 0; part < 6; part++) await page.keyboard.press('Tab')
  await expect(field(page, '위임 시작')).toBeFocused()
  await shows(field(page, '위임 시작'), '')
  await shows(field(page, '마감일'), '날짜 선택')
})

test('빈 날짜 칸 · 화면이 넣은 값, 저장, 초기화와 ref를 그대로 따름', async ({ page, request }) => {
  await open(page, request)
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await press('시작일로 이동')
  await expect(field(page, '시작일')).toBeFocused()
  await field(page, '시작일').fill('2026-12-21')
  await field(page, '위임 시작').fill('2026-12-21T09:00')
  await press('저장')
  await expect(page.locator('output')).toHaveText('2026-12-21//2026-12-21T09:00')
  await press('마감일 채우기')
  for (const name of ['시작일', '마감일', '위임 시작']) await shows(field(page, name), '')
  await press('마감일 비우기')
  await shows(field(page, '마감일'), '날짜 선택')
  await field(page, '입사일').fill('')
  await field(page, '입사일').blur()
  await shows(field(page, '입사일'), '날짜 선택')
  await press('초기화')
  await shows(field(page, '시작일'), '날짜 선택')
  await shows(field(page, '위임 시작'), '날짜·시간 선택')
  await shows(field(page, '입사일'), '')
  await expect(field(page, '입사일')).toHaveValue('2026-12-14')
})

test('빈 날짜 칸 · 화면이 값을 관리하는 칸도 키보드로 입력한 날짜를 지우지 않음', async ({
  page,
  request,
}) => {
  await open(page, request)
  const due = field(page, '마감일')
  await due.focus()
  await page.keyboard.type('12212026')
  await expect(due).toHaveValue('2026-12-21')
  await shows(due, '')
  // Years stop at four digits, so a fifth starts the year again instead of making the year 20261.
  await page.keyboard.type('2027')
  await expect(due).toHaveValue('2027-12-21')
})

test('빈 날짜 칸 · 좁은 칸에서 아이콘을 덮지 않고 고대비에서도 겹치지 않음', async ({ page, request }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await open(page, request)
  const at = field(page, '위임 시작')
  await at.evaluate((el) => {
    el.style.width = '110px'
  })
  const box = await at.boundingBox()
  if (!box) throw new Error('날짜 칸이 보이지 않아요.')
  const icon = { x: box.x + box.width - 34, y: box.y, width: 34, height: box.height }
  const before = await page.screenshot({ clip: icon })
  await dropHint(page)
  expect(before.equals(await page.screenshot({ clip: icon }))).toBe(true)
  await expectNothingBehind(page, field(page, '시작일'))
})

// Android draws a single value instead of editable parts; this switch gives desktop Chromium the same field.
test('빈 날짜 칸 · Android 방식의 칸에서도 한 번만 보임', async ({ request }) => {
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ args: ['--disable-blink-features=InputMultipleFieldsUI'] })
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await open(page, request)
    await shows(field(page, '시작일'), '날짜 선택')
    await shows(field(page, '입사일'), '')
    // Focus stays after the calendar is closed without a choice, and nothing can be typed there.
    await field(page, '시작일').focus()
    await expect.poll(() => hint(field(page, '시작일'), false)).toBe('날짜 선택')
    await field(page, '시작일').blur()
    await expectNothingBehind(page, field(page, '시작일'))
  } finally {
    await browser?.close()
  }
})
