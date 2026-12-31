import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture, loginPage } from './managed-login.mjs'

// The list arrives 30 at a time. Counts, kinds and '모두 읽음' still cover notices that have not arrived.
export async function inboxPages(browser, origin, keys) {
  const member = api(origin)
  const coworker = api(origin)
  const [{ membershipId }] = await member.login('yun', keys.yun, 'sand')
  await coworker.login('min', keys.min, 'sand')
  const task = await coworker.post('/teams/product/tasks', {
    title: '나눠 받는 알림',
    assigneeId: membershipId,
  })
  const room = await coworker.post('/rooms', { kind: 'direct', otherMemberIds: [membershipId] }, [200, 201])
  const sent = []
  for (let i = 0; i < 3; i++)
    sent.push(
      await coworker.post(`/rooms/${room.id}/messages`, { body: `알림 ${i}`, clientMessageId: randomUUID() }),
    )
  const clear = (db) =>
    db.query("DELETE FROM notices WHERE tenant_id='sand' AND member_id=$1", [membershipId])
  const pageOf = (query) => member.get('/notifications?' + query)
  try {
    // 75 about a task, the oldest five unread. Three messages of one minute straddle the first page.
    await fixture(origin, async (db) => {
      await clear(db)
      await db.query(
        `INSERT INTO notices(tenant_id,id,member_id,kind,target_id,category,created_at,read_at)
          SELECT 'sand','page-' || lpad(i::text,3,'0'),$1,'task',$2,'team',
            date_trunc('minute',now())-i*interval '1 minute',CASE WHEN i<=70 THEN now() END
          FROM generate_series(1,75) i`,
        [membershipId, task.id],
      )
      await db.query(
        `INSERT INTO notices(tenant_id,id,member_id,kind,target_id,category,created_at,read_at)
          SELECT 'sand','page-message-' || i,$1,'message',id,'direct',
            date_trunc('minute',now())-interval '29 minutes'+i*interval '1 second',now()
          FROM unnest($2::text[]) WITH ORDINALITY x(id,i)`,
        [membershipId, sent.map((message) => message.id)],
      )
    })
    const pages = []
    for (let cursor = ''; cursor !== null; ) {
      const page = await pageOf('limit=30' + (cursor && '&cursor=' + encodeURIComponent(cursor)))
      assert.equal(page.unreadCount, 5)
      assert.equal(page.kindUnreadCount, 5)
      pages.push(page.items)
      cursor = page.nextCursor
    }
    assert.deepEqual(
      pages.map((items) => items.length),
      [30, 30, 18],
    )
    assert.equal(new Set(pages.flat().map((item) => item.id)).size, 78)
    // Their numbers do not depend on which page they came with.
    const bursts = pages.map((items) => items.filter((item) => item.burst).map((item) => item.burst))
    assert.deepEqual(
      bursts.flat(),
      [3, 2, 1].map((index) => ({ index, count: 3 })),
    )
    assert.ok(bursts[0].length && bursts[1].length)
    const unread = await pageOf('limit=30&unread=true')
    assert.deepEqual(
      unread.items.map((item) => item.id),
      [71, 72, 73, 74, 75].map((i) => 'page-0' + i),
    )
    const messages = await pageOf('limit=30&kind=message')
    assert.equal(messages.items.length, 3)
    assert.deepEqual([messages.unreadCount, messages.kindUnreadCount], [5, 0])
    await member.get('/notifications?kind=mail', 400)
    // A cursor belongs to the condition it was made for.
    const { nextCursor } = await pageOf('limit=30')
    await member.get('/notifications?limit=30&kind=task&cursor=' + encodeURIComponent(nextCursor), 400)

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(10000)
    try {
      await loginPage(page, origin, keys, 'yun')
      const panel = page.getByRole('region', { name: '알림 목록' })
      const rows = panel.locator('.msw-notice-row')
      const button = (name, root = panel) => root.getByRole('button', { name, exact: true })
      const bottom = () => panel.evaluate((list) => list.scrollTo(0, list.scrollHeight))
      const bell = button('알림', page)
      await expect(bell).toHaveAttribute('aria-description', '안 읽음 5건')
      await bell.click()
      await expect(rows).toHaveCount(30)
      await expect(button('모두 읽음')).toBeEnabled()

      // A page that fails keeps what arrived and waits for the person.
      const later = (url) => url.pathname === '/v1/notifications' && url.searchParams.has('cursor')
      let asked = 0
      const fail = (route) => {
        asked++
        return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
      }
      await page.route(later, fail)
      await bottom()
      await expect(panel.getByRole('alert')).toHaveText('불러오지 못했어요.')
      await expect(rows).toHaveCount(30)
      // A refresh in the background does not try again by itself either.
      const refreshed = page.waitForResponse(origin + '/v1/notifications?limit=30')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await refreshed
      await page.waitForTimeout(300)
      await expect(panel.getByRole('alert')).toHaveText('불러오지 못했어요.')
      assert.equal(asked, 1)
      await page.unroute(later, fail)
      const wait = Promise.withResolvers()
      await page.route(later, async (route) => {
        await wait.promise
        await route.fallback()
      })
      await button('다시 시도').click()
      await expect(panel.getByText('불러오는 중…')).toBeVisible()
      wait.resolve()
      await expect(rows).toHaveCount(60)
      await expect(panel.getByText('알림 30개를 더 불러왔어요.')).toBeAttached()
      await bottom()
      await expect(rows).toHaveCount(78)
      await expect(panel.locator('.msw-list-end')).toHaveCount(0)

      // Closing and opening again reaches the same place.
      const top = await panel.evaluate((list) => list.scrollTop)
      assert.ok(top > 3000)
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await bell.click()
      await expect(rows).toHaveCount(78)
      await expect.poll(() => panel.evaluate((list) => list.scrollTop)).toBe(top)

      // Closed at the top, the next opening asks for the first page only.
      await panel.evaluate((list) => list.scrollTo(0, 0))
      await page.keyboard.press('Escape')
      let more = 0
      const count = (request) => {
        if (later(new URL(request.url()))) more++
      }
      page.on('request', count)
      await bell.click()
      await expect(rows).toHaveCount(30)
      await page.waitForTimeout(300)
      assert.equal(more, 0)
      page.off('request', count)

      // The unread tab has the old ones at once, and reading one there updates every number.
      await button('안 읽음 5').click()
      await expect(rows).toHaveCount(5)
      await panel
        .getByRole('button', { name: /읽음 처리/ })
        .first()
        .click()
      await expect(rows).toHaveCount(4)
      await expect(bell).toHaveAttribute('aria-description', '안 읽음 4건')
      await panel.getByLabel('알림 종류').selectOption('message')
      await expect(panel.getByText('안 읽은 대화 알림이 없어요')).toBeVisible()
      await button('전체').click()
      await expect(rows).toHaveCount(3)
      await expect(button('모두 읽음')).toBeDisabled()

      // Reopened with little loaded, '모두 읽음' still covers the ones further down.
      await page.reload()
      await bell.click()
      await expect(rows).toHaveCount(30)
      await expect(panel.locator('[data-read="false"]')).toHaveCount(0)
      await button('모두 읽음').click()
      await expect(button('모두 읽음')).toBeDisabled()
      await expect(bell).not.toHaveAttribute('aria-description', /.+/)
      assert.equal((await pageOf('limit=1')).unreadCount, 0)
      await page.keyboard.press('Escape')
      await detailCloses(page, origin, bell, panel)
      await kindCleared(page, bell, panel)
    } finally {
      await page.close()
    }
  } finally {
    await fixture(origin, clear)
    for (const client of [member, coworker])
      await client.request('DELETE', '/auth/sessions/current', undefined, 204)
  }
}

const listed = (url) => url.pathname === '/v1/notifications'
const sample = (id, kind, extra = {}) => ({
  id,
  kind,
  targetId: id,
  createdAt: new Date().toISOString(),
  read: false,
  ...extra,
})

// Another lead takes over without a notice of its own. The next refresh closes what this person may no longer see.
async function detailCloses(page, origin, bell, panel) {
  let allowed = true
  const item = sample('taken-over', 'correction', { category: 'attendance', person: '이윤서' })
  const request = {
    id: item.id,
    version: 1,
    etag: '"1"',
    memberId: 'someone-else',
    shiftVersion: 1,
    requestedStart: '2026-12-29T00:00:00.000Z',
    requestedEnd: '2026-12-29T09:00:00.000Z',
    originalStart: '2026-12-29T00:10:00.000Z',
    originalEnd: null,
    reason: '정정 사유',
    requestedAt: '2026-12-29T10:00:00.000Z',
    status: 'approved',
  }
  const routes = [
    [
      listed,
      (route) =>
        route.fulfill({
          json: { items: allowed ? [item] : [], nextCursor: null, unreadCount: 0, kindUnreadCount: 0 },
        }),
    ],
    [
      `${origin}/v1/notifications/${item.id}/read`,
      (route) => route.fulfill({ json: { ...item, read: true } }),
    ],
    [
      `${origin}/v1/me/shift-reviews/${item.id}`,
      (route) =>
        allowed
          ? route.fulfill({ json: { request, displayName: '이윤서', managed: true } })
          : route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }),
    ],
  ]
  for (const [url, answer] of routes) await page.route(url, answer)
  await bell.click()
  await panel.locator('.msw-notification').click()
  const dialog = page.getByRole('dialog', { name: '근태 정정 내역' })
  await expect(dialog).toContainText('정정 사유')
  await page.waitForTimeout(300)
  await expect(dialog).toBeVisible()
  allowed = false
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(dialog).toHaveCount(0)
  for (const [url, answer] of routes) await page.unroute(url, answer)
  await page.keyboard.press('Escape')
}

// Everything that arrived is read, but others wait further down: loading, never "nothing left".
async function kindCleared(page, bell, panel) {
  const first = Array.from({ length: 30 }, (_, i) => sample('kind-' + i, 'task', { subject: '업무 ' + i }))
  const rest = [sample('kind-rest', 'policy')]
  let done = false
  const hold = Promise.withResolvers()
  const list = async (route) => {
    const query = new URL(route.request().url()).searchParams
    const kind = query.get('kind')
    if (done && !kind) await hold.promise
    const items = [...(done ? [] : first), ...rest].filter((item) => !kind || item.kind === kind)
    const answer = { items: items.slice(0, 30), nextCursor: items.length > 30 ? 'next' : null }
    await route.fulfill({ json: { ...answer, unreadCount: items.length, kindUnreadCount: items.length } })
  }
  const read = (route) => {
    done = true
    return route.fulfill({ json: { count: 30 } })
  }
  await page.route(listed, list)
  await page.route('**/v1/notifications/read', read)
  await bell.click()
  const arrived = page.waitForResponse((response) => response.url().endsWith('?limit=30&unread=true'))
  await panel.getByRole('button', { name: /^안 읽음/ }).click()
  await arrived
  await page.waitForTimeout(100)
  await expect(panel.locator('.msw-notice-row')).toHaveCount(30)
  await panel.getByLabel('알림 종류').selectOption('task')
  await expect(panel.locator('.msw-notice-row')).toHaveCount(30)
  await panel.getByRole('button', { name: '모두 읽음', exact: true }).click()
  await expect(panel.getByText('안 읽은 업무 알림이 없어요')).toBeVisible()
  await panel.getByLabel('알림 종류').selectOption('')
  await expect(panel.getByText('불러오는 중…')).toBeVisible()
  await expect(panel.getByText('안 읽은 알림이 없어요')).toHaveCount(0)
  hold.resolve()
  await expect(panel.locator('.msw-notice-row')).toHaveCount(1)
}
