import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

export async function scheduleUI(browser, origin, keys) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const check = (name, root = page) => root.getByRole('checkbox', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const title = '공유 일정 ' + randomUUID().slice(0, 8)
  const event = page.locator('.msw-grid .mg-schedule-item').filter({ hasText: title }).first()
  // Only the directory response gets this synthetic root. No fixture rows
  // change and actual calendar commands must use the original team IDs.
  const teamsRoute = '**/v1/teams'
  const parent = { id: 'preview-' + randomUUID(), version: 1, name: '공용본부', parentId: null }
  const addParent = async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    data.items = [
      parent,
      ...data.items.map((team) =>
        ['product', 'design'].includes(team.id) ? { ...team, parentId: parent.id } : team,
      ),
    ]
    await route.fulfill({ response, json: data })
  }
  await page.route(teamsRoute, addParent)
  try {
    await loginPage(page, origin, keys, 'min')
    await button('일정').click()
    await expect(page.locator('.msw-grid')).toBeVisible()
    await button('일정 등록').click()
    await expect(button('등록', dialog)).toBeDisabled()
    const root = check('공용본부', dialog)
    await root.check()
    await expect(check('제품팀', dialog)).toBeChecked()
    await expect(check('디자인팀', dialog)).toBeChecked()
    await expect(dialog.locator('.msw-public-summary')).toContainText('공용본부 전체')
    await check('디자인팀', dialog).uncheck()
    await expect(root).toHaveJSProperty('indeterminate', true)
    const expand = button('공용본부 하위 조직', dialog)
    await expand.click()
    await expect(check('제품팀', dialog)).toBeHidden()
    await expect(root).toHaveJSProperty('indeterminate', true)
    await expand.press('Enter')
    await expect(check('제품팀', dialog)).toBeChecked()
    await expect(check('디자인팀', dialog)).not.toBeChecked()
    await expect(dialog.locator('.msw-public-summary strong')).toHaveText('제품팀')
    await dialog.locator('[name=title]').fill(title)
    const creating = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url() === origin + '/v1/company/events',
    )
    await button('등록', dialog).click()
    expect((await creating).postDataJSON().audienceTeamIds).toEqual(['product'])
    await expect(event).toBeVisible()
    await check('내 일정만').check()
    await expect(event).toBeVisible()
    await check('외근·미팅').uncheck()
    await expect(event).toBeHidden()
    await check('외근·미팅').check()
    await event.click()
    await expect(check('제품팀', dialog)).toBeChecked()
    await check('디자인팀', dialog).check()
    await check('제품팀', dialog).uncheck()
    const updating = page.waitForRequest(
      (req) => req.method() === 'PATCH' && req.url().startsWith(origin + '/v1/company/events/'),
    )
    await button('변경 저장', dialog).click()
    expect((await updating).postDataJSON().audienceTeamIds).toEqual(['design'])
    await expect(dialog).toHaveCount(0)
    await event.click()
    await expect(check('디자인팀', dialog)).toBeChecked()
    await expect(check('제품팀', dialog)).not.toBeChecked()
    await button('일정 취소', dialog).click()
    await button('취소 확정').click()
    await expect(event).toBeHidden()
    await expect(dialog).toHaveCount(0)

    await page.setViewportSize({ width: 390, height: 844 })
    await button('일정 등록').click()
    const chooser = page.getByRole('dialog', { name: '일정 공개 대상' })
    await expect(button('선택 적용', chooser)).toBeDisabled()
    await check('제품팀', chooser).check()
    await button('선택 적용', chooser).click()
    await expect(dialog.locator('.msw-public-summary')).toContainText('제품팀')
    await button('변경', dialog).click()
    await button('초기화', chooser).click()
    await expect(button('선택 적용', chooser)).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog.locator('.msw-public-summary')).toContainText('제품팀')
    await button('취소', dialog).click()
    await button('변경 사항 버리기').click()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: /^캘린더 선택/ }).click()
    await button('모두 해제', dialog).click()
    await button('적용', dialog).click()
    await expect(button('캘린더 선택 · 0')).toBeVisible()
  } finally {
    await page.unroute(teamsRoute, addParent)
    await context.close()
  }
}
