import { readFile } from 'node:fs/promises'
import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { coverage } from '../../packages/ui/src/coverage'

const ids = coverage.filter((s) => s.status === 'preview').map((s) => s.id)
const routes = [
  'home',
  'assets',
  'tokens',
  'screens',
  'components',
  'coverage',
  ...ids.map((n) => 'preview/' + n),
]
const names = [...new Set(coverage.flatMap((s) => s.components))]
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function visit(page: Page, url: string) {
  await page.goto('/#' + url)
  await expect(page.locator(url.startsWith('preview/') ? '.preview-zone' : '.ds main')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}
test('themes remain consistent across the kit and the preview', async ({ page }) => {
  await visit(page, 'home')
  const toggle = page.getByRole('switch', { name: '새 메시지' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  for (const [title, key] of [
    ['테라코타', 'terracotta'],
    ['포레스트', 'forest'],
    ['라일락', 'lilac'],
    ['오션', 'ocean'],
  ]) {
    await button(page, title).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', key)
  }
  await button(page, '다크 모드').click()
  await page.getByRole('link', { name: '화면 미리보기', exact: true }).last().click()
  await page.locator('a[href="#preview/1"]').click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean')
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'dark')
})
test('all mapped examples render, and dialog focus is restored', async ({ page }) => {
  await visit(page, 'components')
  await expect(page.locator('.g-layout aside a')).toHaveCount(names.length)
  for (const name of names) {
    await page.locator('aside a[href="#components/' + name + '"]').click()
    await expect(page.locator('.g-top h2 span')).toHaveText(name)
    await expect(page.locator('.g-example>div>*').first()).toBeVisible()
  }
  for (const [name, label] of [
    ['Modal', '대화상자 열기'],
    ['Drawer', '옆 패널 열기'],
  ]) {
    await page.locator('aside a[href="#components/' + name + '"]').click()
    const opener = button(page, label)
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()
  }
})
test('manual and automated design exports', async ({ page, request }) => {
  await visit(page, 'coverage')
  const search = page.getByRole('searchbox')
  await search.fill('환영 키트 시안 정리')
  await expect(page.locator('.ds-map section')).toHaveCount(2)
  await search.fill('114')
  await expect(page.locator('.ds-map section')).toHaveCount(1)
  await expect(page.locator('.ds-map code')).toHaveText('114')
  const [csv] = await Promise.all([page.waitForEvent('download'), button(page, 'CSV 다운로드').click()])
  expect((await readFile(await csv.path(), 'utf8')).split('\r\n')).toHaveLength(115)
  await visit(page, 'tokens')
  const [json] = await Promise.all([page.waitForEvent('download'), button(page, 'JSON 다운로드').click()])
  const data = JSON.parse(await readFile(await json.path(), 'utf8'))
  expect(data.themes.forest.accent).toBe('#067765')
  await visit(page, 'assets')
  await expect(page.locator('.ds-icons button')).toHaveCount(56)
  const [svg] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.ds-icons button').first().click(),
  ])
  expect(await readFile(await svg.path(), 'utf8')).toContain('<svg')
  const zip = await request.get('/mingle-assets.zip')
  expect((await zip.body()).subarray(0, 2).toString()).toBe('PK')
  const original = await request.get('/reference.html')
  expect((await original.text()).match(/class="slide"/g)).toHaveLength(114)
  for (const url of [
    '/.env',
    '/infra/.local/credentials',
    '/docs/design/review.html',
    '/apps/web/src/main.tsx',
  ])
    expect((await request.get(url)).status()).toBe(404)
})
test('Storybook serves all component docs, demos and its actual UI', async ({ page, request }) => {
  const index = await (await request.get('/storybook/index.json')).json()
  const entries = Object.values(index.entries) as { title: string; type: string }[]
  expect(
    entries
      .filter((e) => e.type === 'docs')
      .map((e) => e.title.split(' · ').at(-1))
      .sort(),
  ).toEqual([...names].sort())
  expect(entries.filter((e) => e.type === 'story').length).toBeGreaterThanOrEqual(90)
  await page.goto('/storybook/')
  await expect(page.locator('#storybook-explorer-tree')).toBeVisible({ timeout: 15000 })
  await expect(
    page
      .frameLocator('#storybook-preview-iframe')
      .locator('#storybook-root, #storybook-docs')
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
})
test('Korean message, task handoff and due date are connected in memory', async ({ page }) => {
  await visit(page, 'preview/1')
  const input = page.getByPlaceholder('프로덕트팀에 메시지 보내기')
  await input.fill('한글 입력 확인')
  // Simulate a composing keydown only. A plain browser Enter would also insert
  // a newline because no real OS input method is driving this Playwright session.
  await input.dispatchEvent('compositionstart')
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  await expect(input).toHaveValue('한글 입력 확인')
  await expect(page.locator('.mg-bubble-body').getByText('한글 입력 확인', { exact: true })).toHaveCount(0)
  await input.dispatchEvent('compositionend')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('한글 입력 확인\n')
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await expect(page.getByText('한글 입력 확인', { exact: true })).toBeVisible()
  await button(page, '업무 만들기').first().click()
  await expect(page).toHaveURL(/#preview\/2$/)
  await page.getByPlaceholder('업무 제목을 입력하세요').fill('미리보기 일정 검수')
  await button(page, '팀에 공유하고 만들기').click()
  await expect(page).toHaveURL(/#preview\/3$/)
  await expect(button(page, '미리보기 일정 검수')).toBeVisible()
  await button(page, '캘린더').click()
  await expect(page).toHaveURL(/#preview\/4$/)
  await expect(page.getByText('미리보기 일정 검수', { exact: true })).toHaveCount(1)
})
test('approval and mobile recovery use only local state', async ({ page }) => {
  await visit(page, 'preview/7')
  await button(page, '최종 승인').click()
  await button(page, '승인 확정').click()
  await expect(page.getByText('승인 완료', { exact: true }).first()).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await visit(page, 'preview/91')
  await button(page, '출근 기록하기').click()
  await expect(page).toHaveURL(/#preview\/92$/)
  await button(page, '퇴근 기록하기').click()
  await expect(page).toHaveURL(/#preview\/93$/)
  await visit(page, 'preview/94')
  await button(page, '연결 후 기록 확인').click()
  await expect(page).toHaveURL(/#preview\/92$/)
})
for (const [width, mode] of [
  [1440, 'light'],
  [390, 'dark'],
  [320, 'light'],
] as const) {
  test('responsive geometry and accessibility ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 956 : 844 })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await visit(page, 'home')
    if (mode === 'dark') await button(page, '다크 모드').click()
    for (const route of routes) {
      await visit(page, route)
      if (route.startsWith('preview/'))
        await expect(page.getByLabel('화면 전환')).toHaveValue(route.split('/')[1])
      const overflow = await page.evaluate(() =>
        [document.documentElement, document.querySelector('.preview-zone')]
          .filter(Boolean)
          .some((el) => el!.scrollWidth > el!.clientWidth + 1),
      )
      expect.soft(overflow, route).toBe(false)
      if (width !== 320) {
        const res = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        expect
          .soft(
            res.violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
            route,
          )
          .toEqual([])
      }
    }
    expect(errors).toEqual([])
  })
}
