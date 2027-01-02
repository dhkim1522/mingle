import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'

/** What 대화 shows before a conversation is chosen. */
export async function chatStart(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '대화 시작')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const me = await admin.colleague('ga', '가람', [team.id])
  const friends = [
    await admin.colleague('na', '나래', [team.id]),
    await admin.colleague('ra', '라온', [team.id]),
  ]
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  try {
    let page = await context.newPage()
    page.setDefaultTimeout(10000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const title = (name) => page.getByRole('heading', { name, exact: true })
    // A new browser window forgets the open conversation, not the one that was open last.
    const reopen = async () => {
      const size = page.viewportSize()
      await page.close()
      page = await context.newPage()
      page.setDefaultTimeout(10000)
      await page.setViewportSize(size)
      await page.goto(origin + '/app')
      await button('대화').click()
    }
    await loginPage(page, origin, { [me.email]: me.password }, me.email)
    await button('대화').click()

    // Nobody has talked yet: one large button, also in place of the list on a phone.
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(title('대화를 시작해 볼까요?').filter({ visible: true })).toHaveCount(1)
      const start = page.getByRole('button', { name: '새 대화', exact: true }).filter({ hasText: '새 대화' })
      await start.filter({ visible: true }).click()
      await expect(page.getByRole('dialog', { name: '새 대화' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }

    // An open chat would show a room the moment it is made, and read the message that follows.
    await page.goto('about:blank')
    const rooms = []
    for (const friend of friends) {
      const room = await friend.post('/rooms', { kind: 'direct', otherMemberIds: [me.id] })
      await friend.post(`/rooms/${room.id}/messages`, {
        clientMessageId: randomUUID(),
        body: '안녕하세요',
        attachmentIds: [],
      })
      rooms.push(room)
    }
    // Something is unread: it opens from the middle, and nothing opens by itself.
    await reopen()
    await expect(title('안 읽은 대화가 있어요')).toBeVisible()
    await button('새 메시지 읽기').click()
    await expect(title('라온')).toBeVisible()
    // Holding a button on a phone must not select its name. What people wrote can still be copied, and a mouse
    // copies as before.
    const selects = (target) => target.evaluate((one) => getComputedStyle(one).userSelect)
    assert.notEqual(await selects(button('대화')), 'none')
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      locale: 'ko-KR',
      storageState: await context.storageState(),
    })
    try {
      const touched = await phone.newPage()
      touched.setDefaultTimeout(10000)
      await touched.goto(origin + '/app')
      const menu = touched.getByRole('button', { name: '더보기', exact: true })
      await menu.waitFor()
      assert.equal(await selects(menu), 'none')
      await touched.getByRole('button', { name: '대화', exact: true }).click()
      await touched.getByRole('button', { name: /라온/ }).first().click()
      const words = touched.getByRole('article').getByText('안녕하세요').first()
      await words.waitFor()
      assert.notEqual(await selects(words), 'none')
    } finally {
      await phone.close()
    }
    const row = (name) => page.getByRole('complementary').getByRole('button', { name: new RegExp(name) })
    await expect.poll(async () => (await me.get('/rooms')).items.map((r) => r.unreadCount)).toEqual([0, 1])
    await row('나래').click()
    await expect(title('나래')).toBeVisible()
    await expect.poll(async () => (await me.get('/rooms')).items.map((r) => r.unreadCount)).toEqual([0, 0])

    // All read: the conversation opened last, although another one is more recent.
    assert.equal((await me.get('/rooms')).items[0].id, rooms[1].id)
    await reopen()
    await expect(title('나래')).toBeVisible()
    // A hidden conversation that is opened from the profile of the person is back in the list.
    // So is one that is hidden and opened once more.
    for (let time = 0; time < 2; time++) {
      await me.request('PUT', `/rooms/${rooms[0].id}/hidden`, { hidden: true }, 204)
      await expect(row('나래')).toHaveCount(0)
      await button('주소록').click()
      await page.getByRole('main').getByRole('button', { name: /나래/ }).click()
      await page.getByRole('dialog').getByRole('button', { name: '1:1 대화', exact: true }).click()
      await expect(title('나래')).toBeVisible()
      await expect(row('나래')).toBeVisible()
    }
    // It is hidden: the most recent one instead.
    await me.request('PUT', `/rooms/${rooms[0].id}/hidden`, { hidden: true }, 204)
    await reopen()
    await expect(title('라온')).toBeVisible()
    // Leaving the open conversation: the most recent one takes its place right away.
    const { id } = await me.post('/rooms', {
      kind: 'group',
      name: '점심 모임',
      otherMemberIds: friends.map((friend) => friend.id),
    })
    await row('점심 모임').click()
    await expect(title('점심 모임')).toBeVisible()
    await row('점심 모임').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '대화방 나가기' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '나가기', exact: true }).click()
    await expect(title('라온')).toBeVisible()
    await expect(page.getByLabel('메시지 보내기')).toBeVisible()
    assert.ok(!(await me.get('/rooms')).items.some((room) => room.id === id))
    // A phone starts from the list.
    await page.setViewportSize({ width: 390, height: 844 })
    await reopen()
    await expect(row('라온')).toBeVisible()
    await expect(page.getByLabel('메시지 보내기')).toHaveCount(0)
    // Widening the window does not cover a search with a conversation.
    const search = page.getByLabel('구성원·대화방·메시지 검색')
    await search.fill('라온')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByRole('region', { name: '검색 결과', exact: true })).toBeVisible()
    await expect(page.getByLabel('메시지 보내기')).toHaveCount(0)
    await search.fill('')
    await expect(title('라온')).toBeVisible()
  } finally {
    await context.close()
  }
}
