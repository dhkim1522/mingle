import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { loginPage } from './managed-login.mjs'

const people = (page) => page.locator('.msw-person')
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })

// The green dot in chats: on from clock-in to clock-out, even while busy, and off while away.
// The state name stays in the profile, which opens from the conversation.
async function dutyDots(page, origin, admin, garam, colleague) {
  const dialog = page.getByRole('dialog')
  const dots = (root) => root.locator('.mg-avatar i')
  // The edited contact above ended the session.
  const narae = api(origin)
  await narae.login(colleague.email, colleague.password)
  await narae.post('/auth/sessions', { membershipId: colleague.id })
  const room = await garam.post('/rooms', { kind: 'direct', otherMemberIds: [colleague.id] })
  await narae.post('/rooms/' + room.id + '/messages', {
    clientMessageId: randomUUID(),
    body: '견적서 확인했어요',
  })
  await button(page, /^대화/).click()
  const row = page.locator('.msw-room-list button').filter({ hasText: '나래' })
  await row.click()
  const header = page.locator('.msw-room-heading').getByRole('button', { name: '나래' })
  const message = page.locator('.msw-history .mg-bubble').filter({ hasText: '견적서' })
  await expect(message).toBeVisible()
  // Busy without a clock-in shows nothing, not even the word.
  await expect(dots(page)).toHaveCount(0)

  await publish(admin, 'work', workRules)
  const { work } = await narae.get('/me/policies')
  const clock = { mode: 'fixed', location: 'office', workPolicyVersion: work.version }
  const shift = await narae.post('/me/shifts', clock)
  for (const place of [row, header, message]) await expect(dots(place)).toHaveCount(1)
  await expect(row).toContainText('근무 중')
  await expect(header).toHaveAccessibleDescription('근무 중, 구성원 프로필 열기')
  await expect(page.locator('.msw-presence')).toHaveCount(0)

  // The dot also shows in the list search, on the colleague found by name and beside each message found.
  const search = page.getByRole('searchbox', { name: '구성원·대화방·메시지 검색' })
  const results = page.getByRole('region', { name: '검색 결과', exact: true })
  await search.fill('견적서')
  const hit = results.getByRole('button').filter({ hasText: '견적서' })
  await expect(dots(hit)).toHaveCount(1)
  await expect(hit).toContainText('근무 중')
  await search.fill('나래')
  await expect(results.getByRole('img', { name: '나래 · 근무 중' })).toHaveCount(1)
  await search.fill('')
  const magnifier = button(page, '이 대화에서 검색')
  await magnifier.click()
  const find = page.getByRole('complementary', { name: '이 대화에서 검색' })
  await find.getByRole('searchbox').fill('견적서')
  await expect(find.getByRole('img', { name: '나래 · 근무 중' })).toBeVisible()
  await button(find, '검색 닫기').click()

  // The profile names the state. This conversation is already open, so its button only closes the profile.
  await header.click()
  await expect(dialog).toHaveAccessibleName('구성원 프로필')
  await expect(dialog.locator('.msw-presence')).toHaveText('바쁨 · 견적 검토')
  await expect(dots(dialog)).toHaveCount(0)
  await button(dialog, '1:1 대화').click()
  await expect(dialog).toHaveCount(0)
  await expect(header).toBeFocused()

  // Participants open the same profile.
  const opener = button(page, '참여자 2명')
  await opener.click()
  const person = button(dialog, /^나래/)
  await expect(dots(person)).toHaveCount(1)
  await expect(dialog).not.toContainText('바쁨')
  await person.click()
  await expect(dialog).toHaveAccessibleName('구성원 프로필')
  await expect(button(dialog, '뒤로')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  await opener.click()
  await button(dialog, /^가람/).click()
  // My own line opens my profile, the same window as the menu's.
  await expect(dialog).toHaveAccessibleName('내 프로필')
  await expect(dots(dialog)).toHaveCount(0)
  await button(dialog, /^내 상태 (변경|설정)$/).click()
  await expect(dialog).toHaveAccessibleName('내 상태')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Going away and clocking out both reach the open screen.
  await narae.request('PUT', '/me/presence', { choice: 'away', keep: '1h' })
  for (const place of [row, header, message]) await expect(dots(place)).toHaveCount(0)
  await narae.request('PUT', '/me/presence', { choice: null, message: null, keep: 'manual' })
  await expect(dots(header)).toHaveCount(1)
  await narae.post('/me/shifts/' + shift.id + '/end', undefined, 200, { 'If-Match': shift.etag })
  await expect(dots(header)).toHaveCount(0)
}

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

    // The list shows no state. The profile names it with the message, never its end.
    await button(tree, /^디자인팀/).click()
    await expect(people(page)).toHaveCount(2)
    await expect(people(page).locator('.msw-presence, .mg-avatar i')).toHaveCount(0)
    await button(page, /나래/).click()
    await expect(dialog).toHaveAccessibleName('구성원 프로필')
    await expect(dialog.locator('.msw-presence')).toHaveText('바쁨 · 견적 검토')
    await expect(dialog.locator('.msw-presence')).toHaveAttribute('title', '바쁨 · 견적 검토')
    await button(dialog, '이메일 복사').click()
    await expect(page.locator('.mg-toast')).toHaveText('이메일을 복사했어요.')
    assert.equal(await page.evaluate(() => window.copied), workEmail)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // My status: a shortcut fills the form, applying it shows the end to me, and one press clears it.
    await button(page, /^내 프로필/).click()
    const mine = page.locator('.msw-my-data')
    await expect(dialog).toContainText('가람')
    await button(dialog, '내 상태 설정').click()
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
    await button(dialog, '내 상태 변경').click()
    await button(dialog, '상태 지우기').click()
    await expect(dialog).toHaveCount(0)
    const cleared = await garam.get('/me/presence')
    assert.equal(cleared.choice, null)
    assert.equal(cleared.message, null)

    await dutyDots(page, origin, admin, garam, narae)
    await button(page, '주소록').click()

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
