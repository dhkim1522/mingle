import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'

const people = (page) => page.locator('.msw-person')
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })

// Finding a colleague: a team counts its main members including the teams below it, people who also work
// there are marked apart, and a status shows what matters without telling when it ends.
export async function addressBook(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '주소록')
  const division = await admin.post('/admin/teams', { name: '서비스본부', organizationType: 'division' })
  const design = await admin.post('/admin/teams', { name: '디자인팀', parentId: division.id })
  const sales = await admin.post('/admin/teams', { name: '영업팀' })
  const garam = await admin.colleague('ga', '가람', [sales.id, design.id])
  const narae = await admin.colleague('na', '나래', [design.id])
  await narae.request('PUT', '/me/presence', { choice: 'busy', message: '견적 검토', keep: '1h' })
  const { contact, etag } = await admin.get('/admin/members/' + narae.id)
  const workEmail = 'narae@work.example'
  await admin.patch('/admin/members/' + narae.id, { contact: { ...contact, workEmail } }, etag)

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const dialog = page.getByRole('dialog')
  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copied = text
          },
        },
      })
    })
    await loginPage(page, origin, { [garam.email]: garam.password }, garam.email)
    await button(page, '주소록').click()
    const tree = page.getByRole('list', { name: '조직도' })
    const head = page.locator('.msw-address-head')

    // 가람 works mainly in sales and also in design: listed under both, counted once.
    for (const [team, count, extra] of [
      ['서비스본부', 1, true],
      ['디자인팀', 1, true],
      ['영업팀', 1, false],
    ]) {
      const node = button(tree, new RegExp(`^${team} \\d+명`))
      await expect(node).toContainText(`${count}명`)
      await node.click()
      await expect(head).toContainText(team)
      await expect(head).toContainText(`${count}명`)
      const row = people(page).filter({ hasText: '가람' })
      await expect(row).toHaveCount(1)
      await expect(row.getByText('겸직', { exact: true })).toHaveCount(extra ? 1 : 0)
      await expect(people(page)).toHaveCount(extra ? 2 : 1)
    }

    // A search covers the whole company and clearing it returns to the team.
    const search = page.getByRole('searchbox', { name: '이름, 팀, 이메일 검색' })
    await search.fill('나래')
    await expect(head).toContainText('검색 결과')
    await expect(people(page)).toHaveCount(1)
    await search.fill('')
    await expect(head).toContainText('영업팀')

    // Colleagues see the state, never its end. The message is in the profile.
    await button(tree, /^디자인팀/).click()
    const status = people(page).filter({ hasText: '나래' }).locator('.msw-presence')
    await expect(status).toHaveText('바쁨')
    await button(page, /나래/).click()
    await expect(dialog).toHaveAccessibleName('구성원 프로필')
    await expect(dialog.locator('.msw-presence')).toHaveText('바쁨 · 견적 검토')
    await expect(dialog.locator('.msw-presence')).toHaveAttribute('title', '바쁨 · 견적 검토')
    await button(dialog, '이메일 복사').click()
    await expect(page.locator('.mg-toast')).toHaveText('이메일을 복사했어요')
    assert.equal(await page.evaluate(() => window.copied), workEmail)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // My status: a shortcut fills the form, applying it shows the end to me, and one press clears it.
    await button(page, /^내 프로필/).click()
    const mine = page.locator('.msw-mine')
    await expect(mine).toContainText('가람')
    await mine.click()
    await expect(dialog).toHaveAccessibleName('내 상태')
    await expect(dialog.getByRole('status')).toContainText('표시 안 함')
    await expect(button(dialog, '상태 지우기')).toHaveCount(0)
    await button(dialog, '점심').click()
    await expect(dialog.getByRole('radio', { name: '자리 비움' })).toBeChecked()
    await expect(dialog.getByLabel('상태 메시지')).toHaveValue('점심')
    await expect(dialog.getByLabel('유지 시간')).toHaveValue('1h')
    assert.equal((await garam.get('/me/presence')).choice, null)
    await button(dialog, '적용').click()
    await expect(dialog).toHaveCount(0)
    assert.equal((await garam.get('/me/presence')).message, '점심')
    await button(page, /^내 프로필/).click()
    await expect(mine).toContainText(/자리 비움 · .+까지 · 점심/)
    await mine.click()
    await button(dialog, '상태 지우기').click()
    await expect(dialog).toHaveCount(0)
    const cleared = await garam.get('/me/presence')
    assert.equal(cleared.choice, null)
    assert.equal(cleared.message, null)

    // Narrow screens keep the tree in one line, and choosing a team folds it again.
    await page.setViewportSize({ width: 390, height: 844 })
    const fold = page.locator('.msw-org-fold')
    await expect(fold).toHaveAttribute('aria-expanded', 'false')
    await expect(tree).toBeHidden()
    await fold.click()
    await button(tree, /^영업팀/).click()
    await expect(tree).toBeHidden()
    await expect(fold).toHaveText('영업팀')
    await expect(fold).toBeFocused()
    await expect(people(page)).toHaveCount(1)
  } finally {
    await context.close()
  }
}
