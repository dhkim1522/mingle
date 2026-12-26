import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture, loginPage } from './managed-login.mjs'
import { activateIssuedAccount } from './password-links.mjs'

const url = '/admin/teams/order'
const none = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }

// Two fresh companies keep the chosen order away from the shared fixtures.
export async function teamOrder(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const company = (name) =>
    operator.post('/platform/tenants', {
      slug: 'qa-' + randomUUID().slice(0, 8),
      username: 'leader',
      displayName: '조직 관리자',
      name: name + ' ' + randomUUID().slice(0, 8),
      theme: 'lilac',
      timeZone: 'Asia/Seoul',
      password: keys.owner,
      reason: '조직 순서 확인',
    })
  async function activate(account) {
    const client = api(origin)
    const newPassword = randomUUID()
    await activateIssuedAccount(origin, client, account, newPassword)
    await client.post('/auth/sessions', { membershipId: account.id })
    return { client, newPassword }
  }
  const home = await company('순서 검증')
  const away = await company('순서 격리')
  const [leader] = home.issued.accounts
  const [{ client: admin, newPassword }, { client: outsider }] = await Promise.all([
    activate(leader),
    activate(away.issued.accounts[0]),
  ])

  // Rows from before the order existed have no position and stay in name order.
  await fixture(origin, (db) =>
    db.query(
      `INSERT INTO teams(tenant_id,id,name,parent_id,organization_type)
       SELECT m.tenant_id,t.id,t.name,t.parent,CASE WHEN t.id='hq' THEN 'division' ELSE 'team' END FROM members m,
       (VALUES (1,'plan','제품팀',NULL),(2,'art','디자인팀',NULL),(3,'hq','경영지원본부',NULL),
         (4,'pay','재무팀','hq'),(5,'crew','인사팀','hq')) t(n,id,name,parent)
       WHERE m.id=$1 ORDER BY n`,
      [leader.id],
    ),
  )
  const order = async (client = admin, path = '/teams') =>
    (await client.get(path + '?limit=100')).items.map((team) => team.id)
  const put = (groups, status = 204, client = admin, headers) =>
    client.request('PUT', url, { groups }, status, headers)
  const group = (parentId, previousTeamIds, teamIds) => ({ parentId, previousTeamIds, teamIds })
  const history = async () => (await admin.get('/admin/change-history?category=organization&limit=100')).items
  assert.deepEqual(await order(), ['hq', 'crew', 'pay', 'art', 'plan'])

  // A new organization goes last at its own level, and the rest keep the order people saw.
  const lab = (await admin.post('/admin/teams', { name: '가상 연구소' })).id
  assert.deepEqual(await order(), ['hq', 'crew', 'pay', 'art', 'plan', lab])

  const {
    accounts: [account],
  } = await admin.post('/admin/accounts', {
    accounts: [
      {
        username: 'multi',
        personalEmail: 'multi@example.com',
        displayName: '겸직 구성원',
        teamIds: ['pay', 'art', 'plan', lab],
        roles: none,
      },
    ],
  })
  assert.equal(account.team, '재무팀 · 디자인팀 · 제품팀 · 가상 연구소')
  const { client: member } = await activate(account)
  const teamsOf = async () => (await member.get('/members/' + account.id)).teamIds
  assert.deepEqual(await teamsOf(), ['pay', 'art', 'plan', lab])

  // Both levels change in one request. The branch follows its parent.
  const top = ['hq', 'art', 'plan', lab]
  const next = [lab, 'plan', 'hq', 'art']
  const both = [group(null, top, next), group('hq', ['crew', 'pay'], ['pay', 'crew'])]
  const before = (await history()).length
  const key = { 'Idempotency-Key': randomUUID() }
  await put(both, 204, admin, key)
  await put(both, 204, admin, key)
  const saved = [lab, 'plan', 'hq', 'pay', 'crew', 'art']
  assert.deepEqual(await order(), saved)
  assert.deepEqual(await order(member), saved)
  assert.deepEqual(await order(admin, '/admin/teams'), saved)
  assert.deepEqual(await teamsOf(), ['pay', lab, 'plan', 'art'])
  const log = await history()
  assert.equal(log.length, before + 1)
  assert.deepEqual([log[0].category, log[0].action, log[0].version], ['organization', 'updated', undefined])

  // Every refused request leaves the whole order as it was.
  const kids = ['pay', 'crew']
  for (const [groups, status] of [
    [[group('hq', kids, ['pay'])], 422],
    [[group('hq', kids, ['pay', 'pay'])], 422],
    [[group('hq', kids, ['pay', 'art'])], 422],
    [[group('hq', kids, [...kids, 'art'])], 422],
    [[group('hq', kids, kids)], 422],
    [[], 422],
    [[group('hq', kids, ['crew', 'pay']), group('hq', kids, ['crew', 'pay'])], 422],
    // Organizations of another parent, a stale order and an unknown parent.
    [[group('hq', [...kids, 'art'], ['art', ...kids])], 412],
    [[group(null, top, next)], 412],
    [[group('missing', kids, ['crew', 'pay'])], 412],
    // One outdated level refuses the valid one with it.
    [[group('hq', kids, ['crew', 'pay']), group(null, top, next)], 412],
  ])
    await put(groups, status)
  await put([group('hq', kids, ['crew', 'pay'])], 403, member)
  // Another company cannot reach these organizations, and cannot bring its own into this one.
  await put([group('hq', kids, ['crew', 'pay'])], 412, outsider)
  const foreign = (await outsider.post('/admin/teams', { name: '달빛팀' })).id
  await put([group('hq', kids, ['pay', foreign])], 422)
  await put([group('hq', [...kids, foreign], [foreign, ...kids])], 412)
  assert.deepEqual(await order(), saved)
  assert.deepEqual(await order(outsider), [foreign])
  assert.equal((await history()).length, before + 1)

  // Two admins drop at the same time: one order is saved whole, the other is refused.
  const now = [lab, 'plan', 'hq', 'art']
  const choices = [
    ['art', lab, 'plan', 'hq'],
    ['plan', lab, 'hq', 'art'],
  ]
  const race = await Promise.all(choices.map((ids) => put([group(null, now, ids)], [204, 412])))
  assert.equal(race.filter((result) => result === 'VERSION_CONFLICT').length, 1)
  const winner = choices[race.indexOf(undefined)]
  const roots = async () =>
    (await admin.get('/admin/teams?limit=100')).items.filter((t) => !t.parentId).map((t) => t.id)
  assert.deepEqual(await roots(), winner)

  // An organization added or moved in the meantime refuses the older list.
  const extra = await admin.post('/admin/teams', { name: '가나팀' })
  await put([group(null, winner, now)], 412)
  assert.deepEqual(await roots(), [...winner, extra.id])
  const { etag } = (await admin.get('/admin/teams?limit=100')).items.find((t) => t.id === extra.id)
  const inside = await admin.patch('/admin/teams/' + extra.id, { parentId: 'hq' }, etag)
  await put([group('hq', kids, ['crew', 'pay'])], 412)
  assert.deepEqual(
    (await order()).filter((id) => [...kids, extra.id].includes(id)),
    [...kids, extra.id],
  )
  // Renaming keeps the place.
  await admin.patch('/admin/teams/' + extra.id, { name: '하늘팀' }, inside.etag)
  await put([group('hq', [...kids, extra.id], [extra.id, ...kids])])
  await put([group(null, winner, ['hq', 'art', 'plan', lab])])
  assert.deepEqual(await order(), ['hq', extra.id, 'pay', 'crew', 'art', 'plan', lab])

  const page = await browser.newPage()
  const button = (name) => page.getByRole('button', { name, exact: true })
  const names = page.locator('.ma-order-row > span')
  const grip = (name) => button(name + ' 끌어서 옮기기')
  const list = ['경영지원본부', '하늘팀', '재무팀', '인사팀', '디자인팀', '제품팀', '가상 연구소']
  async function drag(from, to, edge) {
    const start = await grip(from).boundingBox()
    const end = await grip(to).boundingBox()
    await page.mouse.move(start.x + 22, start.y + 22)
    await page.mouse.down()
    await page.mouse.move(end.x + 22, edge === 'above' ? end.y + 2 : end.y + 46, { steps: 8 })
  }
  try {
    await loginPage(page, origin, { [leader.email]: newPassword }, leader.email, '/admin')
    await button('조직 관리').click()
    await expect(button('순서 바꾸기')).toHaveCount(0)
    await button('조직').click()
    await button('순서 바꾸기').click()
    await expect(names).toHaveText(list)

    // The row moves while it is held, stays under its parent, and Escape puts it back.
    await drag('인사팀', '제품팀', 'below')
    await expect(names).toHaveText(list)
    await page.mouse.up()
    await drag('인사팀', '하늘팀', 'above')
    await expect(names).toHaveText(['경영지원본부', '인사팀', '하늘팀', '재무팀', ...list.slice(4)])
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(names).toHaveText(list)

    // A division takes its teams along. Cancel drops the draft without saving.
    // The new place is announced on dropping, and only when it changed.
    await expect(page.getByText(/개 중 \d+번째/)).toHaveCount(0)
    await drag('가상 연구소', '경영지원본부', 'above')
    await expect(page.getByText(/개 중 \d+번째/)).toHaveCount(0)
    await page.mouse.up()
    await expect(page.getByText('가상 연구소, 4개 중 1번째')).toBeAttached()
    await expect(names).toHaveText(['가상 연구소', ...list.slice(0, 6)])
    await button('취소').click()
    assert.deepEqual(await order(), ['hq', extra.id, 'pay', 'crew', 'art', 'plan', lab])

    // Keyboard: focus stays on the moved grip, and the ends do nothing.
    await button('순서 바꾸기').click()
    await grip('경영지원본부').press('ArrowUp')
    await grip('경영지원본부').press('ArrowDown')
    await expect(grip('경영지원본부')).toBeFocused()
    const swapped = ['디자인팀', ...list.slice(0, 4), '제품팀', '가상 연구소']
    await expect(names).toHaveText(swapped)
    await expect(page.getByText('경영지원본부, 4개 중 2번째')).toBeAttached()

    // Leaving with an unsaved order asks first.
    await button('권한').click()
    const dialog = page.getByRole('dialog', { name: '저장하지 않고 나갈까요?' })
    await dialog.getByRole('button', { name: '계속 작성' }).click()
    await expect(names).toHaveText(swapped)

    // Another admin saves first: nothing is overwritten and the latest order is shown.
    await put([group(null, ['hq', 'art', 'plan', lab], ['hq', 'art', lab, 'plan'])])
    await button('완료').click()
    await expect(page.getByText('다른 사람이 먼저 수정했어요. 최신 내용을 확인해 주세요.')).toBeVisible()
    await expect(names).toHaveText([...list.slice(0, 5), '가상 연구소', '제품팀'])
    // The old place is cleared, so making the same move again is announced again.
    await expect(page.getByText('경영지원본부, 4개 중 2번째')).toHaveCount(0)
    await grip('제품팀').press('ArrowUp')
    // A slow refresh after saving must not flash the previous order.
    let answer
    const slow = new Promise((resolve) => (answer = resolve))
    let held = 0
    await page.route(/\/v1\/admin\/teams(\?|$)/, async (route) => {
      held++
      await slow
      await route.continue()
    })
    await button('완료').click()
    await expect(page.getByText('조직 순서를 저장했어요.')).toBeVisible()
    await expect.poll(() => held).toBeGreaterThan(0)
    const tree = page.locator('.ma-tree .mg-org-select > span')
    assert.deepEqual((await tree.allTextContents()).slice(1), list)
    answer()
    await page.unrouteAll({ behavior: 'wait' })
    await expect(page.locator('.ma-tree .mg-org-select > span')).toHaveText([/^순서 검증/, ...list])
    await button('취소').waitFor({ state: 'detached' })
    assert.deepEqual(await roots(), ['hq', 'art', 'plan', lab])
  } finally {
    await page.close()
  }

  // A finger on the grip drags the row instead of scrolling the page.
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  try {
    const page = await phone.newPage()
    await loginPage(page, origin, { [leader.email]: newPassword }, leader.email, '/admin')
    const tap = (name) => page.getByRole('button', { name, exact: true }).click()
    await tap('조직 관리')
    await tap('조직')
    await tap('순서 바꾸기')
    const at = async (name) => {
      const handle = page.getByRole('button', { name: name + ' 끌어서 옮기기' })
      await handle.scrollIntoViewIfNeeded()
      return handle.boundingBox()
    }
    const cdp = await phone.newCDPSession(page)
    const touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    await at('가상 연구소')
    const to = await at('디자인팀')
    const from = await at('가상 연구소')
    const x = from.x + 22
    await touch('touchStart', x, from.y + 22)
    for (let i = 1; i <= 8; i++) await touch('touchMove', x, from.y + 22 + ((to.y + 2 - from.y - 22) * i) / 8)
    await touch('touchEnd')
    const moved = [...list.slice(0, 4), '가상 연구소', '디자인팀', '제품팀']
    await expect(page.locator('.ma-order-row > span')).toHaveText(moved)

    // Downwards as well: the row under the finger is the one that moves in the page.
    const last = await at('제품팀')
    const first = await at('가상 연구소')
    const y = first.y + 22
    await touch('touchStart', x, y)
    for (let i = 1; i <= 8; i++) await touch('touchMove', x, y + ((last.y + 42 - y) * i) / 8)
    await touch('touchEnd')
    await expect(page.locator('.ma-order-row > span')).toHaveText([
      ...list.slice(0, 4),
      '디자인팀',
      '제품팀',
      '가상 연구소',
    ])
    await touch('touchStart', x, last.y + 22)
    for (let i = 1; i <= 8; i++)
      await touch('touchMove', x, last.y + 22 + ((first.y + 2 - last.y - 22) * i) / 8)
    await touch('touchEnd')
    await expect(page.locator('.ma-order-row > span')).toHaveText(moved)

    // On a short screen, holding still at the bottom edge moves nothing.
    await page.setViewportSize({ width: 390, height: 480 })
    const names = page.locator('.ma-order-row > span')
    const handle = page.getByRole('button', { name: '가상 연구소 끌어서 옮기기' })
    const area = await handle.evaluateHandle((node) => {
      let parent = node.parentElement
      while (
        parent &&
        !(parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY))
      )
        parent = parent.parentElement
      return parent ?? document.scrollingElement
    })
    const view = () =>
      area.evaluate((node) => {
        const page = node === document.scrollingElement
        const rect = node.getBoundingClientRect()
        return {
          top: page ? 0 : Math.max(0, rect.top),
          bottom: page ? innerHeight : Math.min(innerHeight, rect.bottom),
          at: node.scrollTop,
          left: node.scrollHeight - node.clientHeight - node.scrollTop,
        }
      })
    const place = (y) => area.evaluate((node, by) => node.scrollBy(0, by), y)
    const middle = async () => {
      const box = await handle.boundingBox()
      return box.y + box.height / 2
    }
    const { bottom } = await view()
    await place((await middle()) - (bottom - 24))
    const still = await view()
    const edge = await middle()
    assert.ok(edge > bottom - 48 && edge < bottom, 'the grip starts inside the bottom edge')
    await touch('touchStart', x, edge)
    await touch('touchMove', x, edge + 4)
    await page.waitForTimeout(400)
    assert.equal((await view()).at, still.at)
    await expect(names).toHaveText(moved)

    // Pulling on towards the edge scrolls to the end of the list and its buttons, and no further.
    await touch('touchMove', x, edge + 14)
    await expect(names).toHaveText([...list.slice(0, 4), '디자인팀', '제품팀', '가상 연구소'])
    const done = page.getByRole('button', { name: '완료', exact: true })
    await expect(done).toBeInViewport({ ratio: 1 })
    await page.waitForTimeout(400)
    const end = await view()
    assert.ok(end.at > still.at && end.left > 50, 'the page could have scrolled past the list')
    await expect(done).toBeInViewport({ ratio: 1 })
    await expect(handle).toBeInViewport({ ratio: 1 })
    await touch('touchEnd')
    await expect(page.getByText('가상 연구소, 4개 중 4번째')).toBeAttached()

    // The same towards the top, where the row stops at the first place of its level.
    const low = await middle()
    await touch('touchStart', x, low)
    for (let i = 1; i <= 8; i++) await touch('touchMove', x, low + ((end.top + 10 - low) * i) / 8)
    await expect(names).toHaveText(['가상 연구소', ...list.slice(0, 6)])
    await page.waitForTimeout(400)
    assert.ok((await view()).at > 50, 'the page could have scrolled past the list')
    await expect(handle).toBeInViewport({ ratio: 1 })
    await touch('touchEnd')
    await handle.press('ArrowDown')
    await expect(names).toHaveText(moved)

    // A team stops at the last place under its own parent. Escape puts it back and announces nothing.
    await area.evaluate((node) => node.scrollTo(0, 0))
    const team = await page.getByRole('button', { name: '하늘팀 끌어서 옮기기' }).boundingBox()
    const top = team.y + 22
    await touch('touchStart', team.x + 22, top)
    for (let i = 1; i <= 8; i++)
      await touch('touchMove', team.x + 22, top + ((end.bottom - 10 - top) * i) / 8)
    await expect(names.nth(3)).toHaveText('하늘팀')
    await page.waitForTimeout(400)
    const branch = await page.locator('.ma-order ul').first().boundingBox()
    assert.ok(Math.abs(branch.y + branch.height - end.bottom) <= 1, 'the page stops at the last team')
    await page.keyboard.press('Escape')
    await touch('touchEnd')
    await expect(names).toHaveText(moved)
    await expect(page.getByText('가상 연구소, 4개 중 2번째')).toBeAttached()
    await tap('완료')
    await expect(page.getByText('조직 순서를 저장했어요.')).toBeVisible()
    assert.deepEqual(await roots(), ['hq', lab, 'art', 'plan'])
  } finally {
    await phone.close()
  }
}
