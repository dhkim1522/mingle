import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

test('v1 component states work offline at desktop and mobile widths', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const url = pathToFileURL(resolve('docs/design/mingle-v1/index.html')).href + '#guide/components'
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready)
  const guide = page.locator('mingle-controls')
  await expect(guide.locator('[data-kind]')).toHaveCount(14)
  await expect(guide.locator('[data-pose="mixed"]')).toHaveJSProperty('indeterminate', true)
  for (const width of [1440, 1024, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(guide.locator('.example-ui')).toBeVisible()
    const cropped = await guide
      .locator('.example, .samples, .line, .tools, .checklist-sample')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className),
      )
    expect(cropped, String(width)).toEqual([])
  }
  await guide.getByRole('button', { name: '다크', exact: true }).click()
  await guide.locator('[data-filter="choices"]').click()
  await expect(guide.locator('[data-kind="primary"]')).toBeHidden()
  const check = guide.locator('[data-kind="checkbox"]')
  await check.locator('.try').click()
  const field = check.locator('.live input')
  await field.focus()
  await page.keyboard.press('Space')
  await expect(field).toBeChecked()
  await expect(field).toHaveCSS('border-radius', '5px')
  await check.locator('.reset').click()
  await expect(field).not.toBeChecked()
  const toggle = guide.locator('[data-kind="switch"]')
  await toggle.locator('.try').click()
  const control = toggle.locator('.live button')
  await expect(control).toHaveCSS('background-color', 'rgb(176, 179, 205)')
  await control.click()
  await expect(control).toBeChecked()
  await guide.locator('[data-filter="fields"]').click()
  const upload = guide.locator('[data-kind="file"]')
  await upload.locator('.try').click()
  await upload.locator('.live input').setInputFiles({
    name: '영수증.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('가상 영수증'),
  })
  await expect(upload.locator('output')).toHaveText('영수증.txt')
  await upload.locator('.reset').click()
  await expect(upload.locator('output')).toHaveText('초기화했어요.')
  const dropdown = guide.locator('[data-kind="select"]')
  await dropdown.locator('.try').click()
  await dropdown.locator('.live select').selectOption({ label: '제품팀' })
  await expect(dropdown.locator('output')).toHaveText('제품팀')
  const input = guide.locator('[data-kind="input"]')
  await input.locator('.try').click()
  await input.locator('.live input').fill('박')
  // No error while typing; it appears once the value is committed.
  await expect(input.locator('.live input')).toHaveAttribute('aria-invalid', 'false')
  await input.locator('.live input').press('Enter')
  await expect(input.locator('.live input')).toHaveAttribute('aria-invalid', 'true')
  await expect(input.locator('output')).toHaveText('두 글자 이상 입력해 주세요.')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('/')
  await expect(page).toHaveURL(url)
  await expect(input.locator('.live input')).toBeFocused()
  expect(errors).toEqual([])
})
