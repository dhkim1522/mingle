import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const url = '/me/menu-order'
const pcDefault = ['대화', '메일', '업무', '일정', '드라이브', '주소록', '결재', '근태']
const phoneDefault = ['대화', '업무', '결재', '메일', '일정', '드라이브', '주소록', '근태']

const button = (root, name) => root.getByRole('button', { name, exact: true })
const rail = (page) => page.getByRole('navigation', { name: '주 메뉴' })
const names = (page) => page.locator('.ma-order-row > span')
const grip = (page, name) => button(page, name + ' 끌어서 옮기기')
const line = (page) => page.locator('.msw-rail-line')
const dots = (root) => root.locator('.msw-dot:visible')
const counts = (root) => root.locator('.msw-count:visible')
const pcMenus = async (page, list) =>
  expect(rail(page).getByRole('button')).toHaveText(['홈', ...list, '알림', '설정', /.+/])
const phoneBar = async (page, list) =>
  expect(rail(page).getByRole('button')).toHaveText(['홈', ...list, '더보기'])

/** Each member's own menu order: the server keeps it apart by member and company, and the screens follow it. */
export async function menuOrder(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '메뉴')
  const away = await freshCompany(origin, operator, keys.owner, '메뉴 격리')
  const team = await admin.post('/admin/teams', { name: '메뉴팀' })
  const yun = await admin.colleague('yun', '이윤서', [team.id])
  const sol = await admin.colleague('sol', '박솔', [team.id])
  await server(origin, { admin, away, yun })
  await desktop(browser, origin, { admin, yun })
  await handset(browser, origin, { admin, yun, sol })
}

async function server(origin, { admin, away, yun }) {
  const put = (client, body, status = 204, headers) => client.request('PUT', url, body, status, headers)
  const saved = async (client) => (await client.get('/me')).menuOrder
  assert.equal(await saved(yun), undefined)

  // The PC and the phone keep their own order, and a request that names one leaves the other alone.
  const pc = ['approvals', 'chat']
  const phone = ['mail', 'drive', 'tasks']
  await put(yun, { pc })
  assert.deepEqual(await saved(yun), { pc })
  const key = { 'Idempotency-Key': randomUUID() }
  await put(yun, { phone }, 204, key)
  await put(yun, { phone }, 204, key)
  await put(yun, { phone: ['chat'] }, 409, key)
  assert.deepEqual(await saved(yun), { pc, phone })

  // Refused requests change nothing. 홈 has a fixed place, and nobody names another member.
  for (const body of [
    {},
    { pc: [] },
    { pc: ['home'] },
    { pc: ['admin'] },
    { pc: ['chat', 'chat'] },
    { pc: 'chat' },
    { tablet: ['chat'] },
    { pc: ['mail'], memberId: admin.id },
  ])
    await put(yun, body, [400, 422])
  await put(yun, { pc: ['mail'] }, 403, { 'X-CSRF-Token': 'wrong' })
  await put(yun, { pc: ['mail'] }, 409, { 'X-Membership-Id': admin.id })
  await put(api(origin), { pc: ['mail'] }, 401, { 'X-Membership-Id': yun.id })
  assert.deepEqual(await saved(yun), { pc, phone })

  // Neither an administrator, a colleague nor another company gets or changes it.
  await put(admin, { pc: ['drive'] })
  await put(away, { phone: ['directory'] })
  assert.deepEqual(await saved(admin), { pc: ['drive'] })
  assert.deepEqual(await saved(away), { phone: ['directory'] })
  assert.deepEqual(await saved(yun), { pc, phone })
  assert.ok(!JSON.stringify(await admin.get('/members/' + yun.id)).includes('menuOrder'))
  const rows = await fixture(origin, async (db) => {
    const { rows } = await db.query(
      'SELECT tenant_id,member_id,pc,phone FROM member_menus WHERE member_id=ANY($1) ORDER BY pc NULLS LAST',
      [[admin.id, away.id, yun.id]],
    )
    return rows
  })
  assert.deepEqual(rows, [
    { tenant_id: admin.tenantId, member_id: yun.id, pc, phone },
    { tenant_id: admin.tenantId, member_id: admin.id, pc: ['drive'], phone: null },
    { tenant_id: away.tenantId, member_id: away.id, pc: null, phone: ['directory'] },
  ])

  // Both ways of signing in answer with it, so the first screen never shows another order.
  const credentials = { email: yun.email, password: yun.password }
  const direct = await api(origin).post('/auth/login', { ...credentials, startSession: true }, 200)
  assert.deepEqual(direct.menuOrder, { pc, phone })
  const again = api(origin)
  await again.post('/auth/login', credentials, 200)
  const session = await again.post('/auth/sessions', { membershipId: yun.id })
  assert.deepEqual(session.menuOrder, { pc, phone })

  await put(yun, { pc: null })
  assert.deepEqual(await saved(yun), { phone })
  await put(yun, { phone: null })
  await put(admin, { pc: null })
  assert.deepEqual((await saved(yun)) ?? {}, {})
}

async function openMenus(page) {
  await button(page, '개인 설정').click()
  const dialog = page.getByRole('dialog', { name: '개인 설정' })
  await button(dialog, '메뉴').click()
  return dialog
}

async function desktop(browser, origin, { admin, yun }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await loginPage(page, origin, { [yun.email]: yun.password }, yun.email)
    await pcMenus(page, pcDefault)
    await expect(line(page)).toBeVisible()
    const dialog = await openMenus(page)
    await expect(button(dialog, '메뉴')).toHaveAttribute('aria-pressed', 'true')
    await expect(names(page)).toHaveText(pcDefault)
    await expect(dialog.getByRole('list', { name: '메뉴 순서' }).getByRole('listitem')).toHaveCount(8)
    await expect(dialog.getByRole('heading')).toHaveText(['개인 설정'])

    // The keyboard: focus stays on the same row, its place is announced and nothing passes either end.
    await grip(page, '결재').focus()
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp')
    await expect(grip(page, '결재')).toBeFocused()
    await expect(dialog.getByRole('status')).toHaveText('결재, 8개 중 2번째')
    const byKey = ['대화', '결재', '메일', '업무', '일정', '드라이브', '주소록', '근태']
    await expect(names(page)).toHaveText(byKey)
    await grip(page, '대화').press('ArrowUp')
    await grip(page, '근태').press('ArrowDown')
    await expect(names(page)).toHaveText(byKey)

    // The mouse: Escape puts the row back and leaves the window open.
    const drag = async (name, to) => {
      const from = await grip(page, name).boundingBox()
      const target = await grip(page, to).boundingBox()
      await page.mouse.move(from.x + 22, from.y + 22)
      await page.mouse.down()
      await page.mouse.move(target.x + 22, target.y + 24, { steps: 8 })
    }
    await drag('메일', '일정')
    const dragged = ['대화', '결재', '업무', '일정', '메일', '드라이브', '주소록', '근태']
    await expect(names(page)).toHaveText(dragged)
    await page.keyboard.press('Escape')
    await expect(names(page)).toHaveText(byKey)
    await page.mouse.up()
    await expect(dialog).toBeVisible()
    await drag('메일', '일정')
    await page.mouse.up()
    await expect(names(page)).toHaveText(dragged)
    await expect(dialog.getByRole('status')).toHaveText('메일, 8개 중 5번째')

    // The draft outlives a look at another tab, and 취소 drops it.
    await button(dialog, '화면').click()
    await button(dialog, '메뉴').click()
    await expect(names(page)).toHaveText(dragged)
    await button(dialog, '취소').click()
    await pcMenus(page, pcDefault)
    await openMenus(page)
    await expect(names(page)).toHaveText(pcDefault)
    await grip(page, '메일').press('ArrowUp')

    // A failed save keeps the draft and says so. The next press saves it at once.
    const path = origin + '/v1' + url
    await page.route(path, (route) => route.abort(), { times: 1 })
    await button(dialog, '저장').click()
    await expect(dialog.getByText('저장하지 못했어요. 연결을 확인하고 다시 저장해 주세요.')).toBeVisible()
    await expect(names(page).first()).toHaveText('메일')
    await expect(page.locator('.msw-rail > button').nth(1)).toHaveText('대화')
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    const chosen = ['메일', '대화', '업무', '일정', '드라이브', '주소록', '결재', '근태']
    await pcMenus(page, chosen)
    await expect(line(page)).toHaveCount(0)
    await rail(page).getByRole('button', { name: '메일', exact: true }).click()
    await expect(rail(page).locator('[aria-current=page]:visible')).toHaveText('메일')

    // The first paint after a reload already has the order.
    await page.addInitScript(() => {
      window.orders = []
      new MutationObserver(() => {
        const menus = [...document.querySelectorAll('.msw-rail > button')].map((one) => one.textContent)
        if (menus.length) window.orders.push(menus.slice(0, 3).join())
      }).observe(document, { childList: true, subtree: true })
    })
    await page.reload()
    await pcMenus(page, chosen)
    assert.deepEqual([...new Set(await page.evaluate(() => window.orders))], ['홈,메일,대화'])

    // The phone's order was not touched.
    await page.setViewportSize({ width: 390, height: 844 })
    await phoneBar(page, phoneDefault.slice(0, 3))
    await page.setViewportSize({ width: 1440, height: 900 })

    // Saving another tab's setting sends nothing about the menus.
    let sent = 0
    page.on('request', (request) => {
      if (request.url() === path) sent++
    })
    await button(page, '개인 설정').click()
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    assert.equal(sent, 0)

    // 기본값으로 on this tab only returns the menus, and only after saving.
    await openMenus(page)
    await button(dialog, '기본값으로').click()
    await expect(names(page)).toHaveText(pcDefault)
    await button(dialog, '취소').click()
    await pcMenus(page, chosen)
    await openMenus(page)
    await button(dialog, '화면').click()
    await button(dialog, '기본값으로').click()
    await button(dialog, '메뉴').click()
    await expect(names(page)).toHaveText(chosen)
    await button(dialog, '기본값으로').click()
    await button(dialog, '저장').click()
    await pcMenus(page, pcDefault)
    await expect(line(page)).toBeVisible()
    assert.equal(sent, 1)

    // A name this version does not know is left out, and a menu the order does not have goes last.
    await fixture(origin, (db) =>
      db.query("UPDATE member_menus SET pc='{board,attendance,home,mail}' WHERE member_id=$1", [yun.id]),
    )
    assert.deepEqual((await yun.get('/me')).menuOrder, { pc: ['attendance', 'mail'] })
    await page.reload()
    await pcMenus(page, ['근태', '메일', '대화', '업무', '일정', '드라이브', '주소록', '결재'])
    await expect(line(page)).toHaveCount(0)
    await yun.request('PUT', url, { pc: null }, 204)
  } finally {
    await context.close()
  }

  // The management app and the operator keep fixed menus, so their settings have no such tab.
  const office = await browser.newPage()
  office.setDefaultTimeout(10000)
  try {
    await loginPage(office, origin, { [admin.email]: admin.password }, admin.email, '/admin')
    await office.getByRole('button', { name: /내 프로필/ }).click()
    await button(office, '개인 설정').click()
    const tabs = office.getByRole('group', { name: '개인 설정 항목' }).getByRole('button')
    await expect(tabs).toHaveText(['화면', '대화와 업무', '알림'])
  } finally {
    await office.close()
  }
}

async function handset(browser, origin, { admin, yun, sol }) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const more = page.getByRole('dialog', { name: '더보기' })
  const moreItems = more.locator('.msw-form > button:not(.msw-mine)')
  try {
    await loginPage(page, origin, { [yun.email]: yun.password }, yun.email)
    await phoneBar(page, phoneDefault.slice(0, 3))
    await button(page, '더보기').click()
    await expect(moreItems).toHaveText([...phoneDefault.slice(3), '개인 설정'])
    const dialog = await openMenus(page)
    await expect(names(page)).toHaveText(phoneDefault)
    const parts = () =>
      dialog.locator('.ma-order > li').evaluateAll((all) => all.map((one) => one.textContent).join())
    assert.equal(await parts(), '하단 메뉴,대화,업무,결재,더보기,메일,일정,드라이브,주소록,근태')

    // One finger takes a row across the heading in either direction.
    const cdp = await context.newCDPSession(page)
    const touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    const swipe = async (name, to, past) => {
      const from = await grip(page, name).boundingBox()
      const target = await grip(page, to).boundingBox()
      const x = from.x + 22
      const y = from.y + 22
      await touch('touchStart', x, y)
      for (let i = 1; i <= 8; i++) await touch('touchMove', x, y + ((target.y + 22 + past - y) * i) / 8)
      await touch('touchEnd')
    }
    await swipe('일정', '업무', -2)
    assert.equal(await parts(), '하단 메뉴,대화,일정,업무,더보기,결재,메일,드라이브,주소록,근태')
    await expect(dialog.getByRole('status')).toHaveText('일정, 하단 메뉴 3개 중 2번째')
    await swipe('대화', '메일', 2)
    assert.equal(await parts(), '하단 메뉴,일정,업무,결재,더보기,메일,대화,드라이브,주소록,근태')
    await expect(dialog.getByRole('status')).toHaveText('대화, 더보기 5개 중 2번째')
    // The keyboard crosses it as well.
    await grip(page, '대화').press('ArrowUp')
    await expect(dialog.getByRole('status')).toHaveText('대화, 더보기 5개 중 1번째')
    await grip(page, '대화').press('ArrowUp')
    await expect(dialog.getByRole('status')).toHaveText('대화, 하단 메뉴 3개 중 3번째')
    await expect(grip(page, '대화')).toBeFocused()
    await grip(page, '대화').press('ArrowDown')
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    const bar = ['일정', '업무', '결재']
    await phoneBar(page, bar)
    await expect(button(page, '더보기')).toHaveJSProperty('ariaDescription', null)
    await expect(dots(page)).toHaveCount(0)

    // An unread message shows on 더보기, is read out on 대화 inside it, and goes away once it is read.
    const room = await admin.post('/rooms', { kind: 'direct', otherMemberIds: [yun.id] })
    await admin.post(`/rooms/${room.id}/messages`, { clientMessageId: randomUUID(), body: '안녕하세요' })
    await expect(dots(rail(page))).toHaveCount(1)
    await expect(dots(button(page, '더보기'))).toBeVisible()
    await expect(button(page, '더보기')).toHaveAccessibleDescription('안 읽음 1건')
    await button(page, '더보기').click()
    await expect(moreItems).toHaveText(['대화', '메일', '드라이브', '주소록', '근태', '개인 설정'])
    await expect(dots(more)).toHaveCount(0)
    await expect(button(more, '대화')).toHaveAccessibleDescription('안 읽음 1건')
    await expect(counts(button(more, '대화'))).toHaveAttribute('data-count', '1')
    await button(more, '대화').click()
    await expect(button(page, '더보기')).toHaveAttribute('aria-current', 'page')
    await page.getByRole('button', { name: /안녕하세요/ }).click()
    await expect(page.getByLabel('메시지 보내기')).toBeVisible()

    // From inside a conversation the same entry leads back to the list.
    await button(page, '더보기').click()
    await button(more, '대화').click()
    await expect(page.getByLabel('메시지 보내기')).toHaveCount(0)
    await expect(dots(rail(page))).toHaveCount(0)
    await expect(button(page, '더보기')).not.toHaveAccessibleDescription(/안 읽음/)

    // A conversation that is not to notify keeps its number in the list, away from the menu and the tab.
    const say = (to, body) => admin.post(`/rooms/${to.id}/messages`, { clientMessageId: randomUUID(), body })
    const otherMemberIds = [yun.id, sol.id]
    const quiet = await admin.post('/rooms', { kind: 'group', name: '조용한 방', otherMemberIds })
    const silence = { pinned: false, alerts: 'off' }
    await yun.request('PUT', `/rooms/${quiet.id}/preferences`, silence, 200)
    await say(quiet, '천천히 보세요')
    const row = page.locator('.msw-room-list').getByTitle('조용한 방')
    await expect(row).toHaveAccessibleDescription('안 읽음 1건')
    await expect(row).toHaveAttribute('data-unread', 'false')
    await expect(row.locator('.msw-count')).toHaveAttribute('data-quiet', 'true')
    const tab = page.getByRole('group', { name: '대화 읽음 상태' }).getByRole('button').nth(1)
    await expect(tab).toHaveText('안 읽음')
    await expect(dots(rail(page))).toHaveCount(0)
    // Others count, and so does a quiet one that calls this person.
    await say(room, '하나 더')
    await expect(tab).toHaveText('안 읽음 1')
    await expect(dots(rail(page))).toHaveCount(1)
    await say(quiet, '@이윤서 확인해 주세요')
    await expect(tab).toHaveText('안 읽음 3')
    await expect(row).toHaveAttribute('data-unread', 'true')
    await expect(row.locator('.msw-count')).toHaveAttribute('data-quiet', 'false')

    // Every menu still opens from where it now is, and a new sign-in keeps the order.
    for (const name of bar) {
      await rail(page).getByRole('button', { name, exact: true }).click()
      await expect(rail(page).locator('[aria-current=page]:visible')).toHaveText(name)
    }
    for (const name of ['메일', '드라이브', '주소록', '근태']) {
      await button(page, '더보기').click()
      await button(more, name).click()
      await expect(rail(page).locator('[aria-current=page]:visible')).toHaveText('더보기')
    }
    await context.clearCookies()
    await loginPage(page, origin, { [yun.email]: yun.password }, yun.email)
    await phoneBar(page, bar)

    // The PC keeps its own order and its line.
    await page.setViewportSize({ width: 1440, height: 900 })
    await pcMenus(page, pcDefault)
    await expect(line(page)).toBeVisible()
  } finally {
    await context.close()
  }
}

/** A chosen order with the longest name in the bottom bar and unread 대화 under 더보기. Nothing is saved. */
export async function menuOrderLayout({ page, origin, inspect }) {
  const order = {
    pc: ['approvals', 'attendance', 'drive', 'chat'],
    phone: ['drive', 'directory', 'approvals', 'chat'],
  }
  const json = async (route, change) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: change(await response.json()) })
  }
  await page.route(origin + '/v1/me', (route) => json(route, (me) => ({ ...me, menuOrder: order })))
  await page.route(/\/v1\/rooms(\?|$)/, (route) =>
    json(route, (list) => ({ ...list, items: list.items.map((room) => ({ ...room, unreadCount: 120 })) })),
  )
  await page.reload()
  await pcMenus(page, ['결재', '근태', '드라이브', '대화', '메일', '업무', '일정', '주소록'])
  await expect(counts(button(page, '대화'))).toHaveAttribute('data-count', '99+')
  await inspect('menu-order')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await phoneBar(page, ['드라이브', '주소록', '결재'])
    await expect(dots(button(page, '더보기'))).toBeVisible()
    const fits = await rail(page)
      .getByRole('button')
      .evaluateAll((all) => all.every((one) => one.scrollWidth <= one.clientWidth))
    assert.ok(fits, '하단 메뉴 글자가 칸을 넘칩니다 ' + width)
  }
  await button(page, '더보기').click()
  await expect(page.getByRole('dialog', { name: '더보기' })).toBeVisible()
  await inspect('menu-order-more')
  await page.setViewportSize({ width: 390, height: 844 })
  await openMenus(page)
  await inspect('menu-order-edit')

  // On a short screen the last row and the buttons can still be reached with the keyboard.
  await page.setViewportSize({ width: 320, height: 480 })
  const last = page.locator('.ma-order-grip').last()
  // Focus scrolls once, so one that came before the new size was laid out has to be given again.
  await expect(async () => {
    await last.blur()
    await last.focus()
    await expect(last).toBeInViewport({ ratio: 0.99, timeout: 500 })
  }).toPass({ timeout: 5000 })
  await button(page.getByRole('dialog'), '저장').focus()
  await expect(button(page.getByRole('dialog'), '저장')).toBeInViewport({ ratio: 0.99 })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.unrouteAll({ behavior: 'wait' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.reload()
  await pcMenus(page, pcDefault)
}
