import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true }).first()
const document = (route) => route.request().resourceType() === 'document'

/**
 * A page that came from the version before this server. Its minutes pass in a moment, and it counts as out of
 * sight while the window is named so, also after it has been reloaded.
 */
async function oldPage(browser, origin, user) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  await context.addInitScript(() => {
    Object.defineProperty(Document.prototype, 'hidden', { get: () => window.name === 'away' })
    const every = window.setInterval
    window.setInterval = (run, wait, ...rest) => every(run, wait === 60_000 ? 150 : wait, ...rest)
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const state = { old: true, opened: 0 }
  await page.route(/\/(?:login|app|admin)(?:\?.*)?$/, async (route) => {
    if (!document(route)) return route.continue()
    state.opened++
    if (!state.old) return route.continue()
    const response = await route.fetch()
    const body = (await response.text()).replace('data-release="local"', 'data-release="before"')
    assert.ok(body.includes('data-release="before"'), 'the page names its version')
    return route.fulfill({ response, body })
  })
  await loginPage(page, origin, { [user.email]: user.password }, user.email)
  await expect(button(page, '업무')).toBeVisible()
  state.old = false
  state.opened = 0
  const turn = (name) =>
    page.evaluate((name) => {
      window.name = name
      window.document.dispatchEvent(new Event('visibilitychange'))
    }, name)
  return Object.assign(state, {
    page,
    away: () => turn('away'),
    back: () => turn(''),
    async stays(why) {
      await turn('away')
      await page.waitForTimeout(700)
      assert.equal(state.opened, 0, why)
      await turn('')
    },
    async updates() {
      await turn('away')
      await expect.poll(() => state.opened).toBe(1)
      await expect(page.locator('html')).toHaveAttribute('data-release', 'local')
      await turn('')
    },
  })
}

// A new version replaces the page only out of sight and with nothing under way, once, and at the same menu.
export async function quietUpdate(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '새 버전')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const member = await admin.colleague('ga', '가람', [team.id])
  const friend = await admin.colleague('na', '나래', [team.id])
  const served = await fetch(origin + '/app')
  assert.equal(served.headers.get('x-mingle-release'), 'local')
  assert.match(await served.text(), /<html [^>]*data-release="local"/)

  const open = []
  const start = async (user = member) => {
    const one = await oldPage(browser, origin, user)
    open.push(one.page)
    return one
  }
  try {
    // Made first: the stand-in for the old page gets no live updates.
    const { id: room } = await member.post('/rooms', { kind: 'direct', otherMemberIds: [friend.id] }, 201)
    const sent = { body: '처음 보낸 말', clientMessageId: randomUUID() }
    await member.post(`/rooms/${room}/messages`, sent, 201)
    const tab = await start()
    const { page } = tab
    // In sight, nothing happens.
    await page.waitForTimeout(700)
    assert.equal(tab.opened, 0, 'the person is looking')

    // A conversation being written stays, and so do an open window and a word in a search box.
    await button(page, '주소록').click()
    const search = page.getByRole('searchbox').or(page.getByPlaceholder(/검색/)).first()
    await search.fill('나래')
    await tab.stays('typed words stay')
    await search.fill('')
    await button(page, '업무').click()
    await button(page, '새 업무').click()
    await tab.stays('an open window stays')
    const title = page.getByRole('dialog').getByLabel('업무 제목')
    await title.fill('쓰던 업무')
    await tab.stays('a draft stays')
    await expect(title).toHaveValue('쓰던 업무')
    await page.keyboard.press('Escape')
    await button(page.getByRole('dialog', { name: '저장하지 않고 나갈까요?' }), '나가기').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // So does a request on its way.
    let finish
    const gate = new Promise((done) => {
      finish = done
    })
    await page.route('**/v1/me/shifts*', async (route) => {
      await gate
      await route.continue()
    })
    await button(page, '근태').click()
    await tab.stays('a request on its way stays')
    finish()
    await page.waitForLoadState('networkidle')

    // No newer page can be opened: the connection is gone.
    await page.route('**/app', (route) => (document(route) ? route.fallback() : route.abort()))
    await tab.stays('offline')
    await page.unroute('**/app')

    // A message being changed stays after another menu is opened, when its field is gone.
    await button(page, '대화').click()
    await page.getByRole('button', { name: /나래/ }).first().click()
    const edit = async (text) => {
      const mine = page.getByRole('article', { name: '내 메시지' }).filter({ hasText: sent.body })
      await button(mine, '메시지 메뉴').click()
      await page.getByRole('menuitem', { name: '메시지 수정' }).click()
      await page.getByLabel('수정할 내용').fill(text)
    }
    await edit('고치던 말')
    await button(page, '업무').click()
    await expect(button(page, '새 업무')).toBeVisible()
    await tab.stays('a changed message stays')
    await button(page, '대화').click()
    await edit(sent.body)

    // A file that could not be stored stays for another try.
    await page.route('**/v1/drive/files', (route) => route.abort())
    await button(page, '드라이브').click()
    await page
      .locator('main.drive input[type=file]')
      .setInputFiles({ name: '견적.txt', mimeType: 'text/plain', buffer: Buffer.from('가상 견적') })
    const box = page.getByRole('region', { name: '올리기' })
    await expect(box.getByRole('alert')).toBeVisible()
    await button(page, '업무').click()
    await tab.stays('a file that was not stored stays')
    await button(page, '드라이브').click()
    await button(box, '닫기').click()

    await button(page, '업무').click()
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await tab.updates()
    // Still signed in and at the same menu. An ordinary reload starts at home as before.
    await expect(button(page, '새 업무')).toBeVisible()
    await tab.away()
    await page.waitForTimeout(700)
    assert.equal(tab.opened, 1, 'the new version has nothing to do')
    await tab.back()
    await page.reload()
    await expect(button(page, '홈')).toHaveAttribute('aria-current', 'page')

    // While two versions answer in turn, the page is opened once and not again and again.
    const loop = await start()
    loop.old = true
    await loop.away()
    await expect.poll(() => loop.opened).toBe(1)
    await expect(button(loop.page, '업무')).toBeVisible()
    await loop.page.waitForTimeout(1200)
    assert.equal(loop.opened, 1, 'one try for each version')

    // An old sign-in page asks for a file the new version no longer has.
    const context = await browser.newContext({ locale: 'ko-KR' })
    const late = await context.newPage()
    open.push(late)
    let gone = 0
    await late.route(/\/assets\/workspace-[\w-]+\.js$/, (route) => {
      gone++
      return route.fulfill({ status: 404 })
    })
    let version = 'before'
    let loads = 0
    await late.route(/\/(?:login|app)$/, async (route) => {
      if (!document(route)) return route.continue()
      loads++
      const response = await route.fetch()
      const body = (await response.text()).replace('data-release="local"', `data-release="${version}"`)
      return route.fulfill({ response, body })
    })
    await late.goto(origin + '/login')
    version = 'local'
    await late.locator('input[name=email]').fill(member.email)
    await late.locator('input[name=password]').fill(member.password)
    await button(late, '로그인').click()
    // The file is missing from the new version too, so the person is told instead of a second reload.
    await expect(late.getByText('화면을 불러오지 못했어요')).toBeVisible()
    assert.ok(gone > 0)
    assert.equal(loads, 2, 'one reload')
    await late.unroute(/\/assets\/workspace-[\w-]+\.js$/)
    await button(late, '다시 시도').click()
    await expect(button(late, '업무')).toBeVisible()
  } finally {
    for (const page of open) await page.context().close()
  }
}
