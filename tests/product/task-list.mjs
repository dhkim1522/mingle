import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { filterField, pickFilter } from './list-filter.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const titles = ({ items }) => items.map(({ title }) => title)

// Only what was finished leaves the board, 14 days after that. The list keeps every task.
export async function taskList(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '업무 목록')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const other = await admin.post('/admin/teams', { name: '다른팀' })
  const lead = await admin.colleague('lead', '이서준', [team.id], { leadTeamIds: [team.id] })
  const member = await admin.colleague('ga', '가람', [team.id])
  const outsider = await admin.colleague('na', '나래', [other.id])
  const path = `/teams/${team.id}/tasks`
  const project = await lead.post(`/teams/${team.id}/projects`, { name: '홈페이지 개편' })
  const add = (title, more = {}) => lead.post(path, { title, ...more })
  const get = (query, client = lead) => client.get(path + '?' + query)
  // As if it had been finished that many days ago.
  const finished = (id, days) =>
    fixture(origin, (db) =>
      db.query("UPDATE tasks SET done_at=now()-$2*interval '1 day' WHERE id=$1", [id, days]),
    )

  assert.deepEqual(await get('view=board'), { items: [], nextCursor: null, total: 0, older: false })
  const late = await add('오래된 할 일', { dueOn: '2026-01-05' })
  const doing = await add('진행 업무', { status: 'doing', dueOn: '2030-01-05', projectId: project.id })
  await add('날짜 없는 일')
  const fresh = await add('어제 끝낸 일', { status: 'done', dueOn: '2020-01-01' })
  const edge = await add('13일 전에 끝낸 일', { status: 'done' })
  const old = await add('한 달 전에 끝낸 일', {
    status: 'done',
    description: '보고서 100% 정리',
    assigneeId: member.id,
  })
  assert.ok(!late.doneAt && !doing.doneAt)
  assert.ok(Math.abs(Date.parse(old.doneAt) - Date.now()) < 60_000)
  await finished(fresh.id, 1)
  await finished(edge.id, 13.9)
  await finished(old.id, 30)

  // A due date long past takes nothing off the board, and neither does the age of an open task.
  const board = await get('view=board')
  assert.deepEqual(titles(board), [
    '오래된 할 일',
    '날짜 없는 일',
    '진행 업무',
    '어제 끝낸 일',
    '13일 전에 끝낸 일',
  ])
  assert.deepEqual([board.total, board.older], [6, true])
  // An app from before this change still reads every task in the order of the board.
  const before = await lead.get(path)
  assert.equal(before.items.length, 6)
  assert.ok(!('older' in before) && !('total' in before))

  const all = [
    '오래된 할 일',
    '진행 업무',
    '날짜 없는 일',
    '어제 끝낸 일',
    '13일 전에 끝낸 일',
    '한 달 전에 끝낸 일',
  ]
  assert.deepEqual(titles(await get('view=list')), all)
  assert.deepEqual(titles(await get('view=list&status=done')), all.slice(3))
  assert.deepEqual(titles(await get('view=list&projectId=' + project.id)), ['진행 업무'])
  assert.deepEqual(titles(await get('view=list&assigneeId=' + member.id)), ['한 달 전에 끝낸 일'])
  for (const words of ['한 달', '보고서 100%', '%EB%B3%B4%EA%B3%A0%EC%84%9C'])
    assert.deepEqual(
      titles(await get('view=list&q=' + (words.startsWith('%') ? words : encodeURIComponent(words)))),
      ['한 달 전에 끝낸 일'],
    )
  // The words are searched as they are, not as a pattern.
  assert.deepEqual(titles(await get('view=list&q=' + encodeURIComponent('보고서%정리'))), [])
  const paged = []
  for (let cursor = ''; cursor !== null; ) {
    const page = await get('view=list&limit=2' + (cursor && '&cursor=' + encodeURIComponent(cursor)))
    paged.push(...titles(page))
    cursor = page.nextCursor
  }
  assert.deepEqual(paged, all)
  await get('view=month', lead).then(
    () => assert.fail('an unknown view was answered'),
    () => undefined,
  )
  await outsider.get(path + '?view=list', 404)
  await outsider.get(path + '?view=board', 404)

  // Back on the board when it is taken up again, and 14 days more when it is finished again.
  let task = await lead.get('/tasks/' + old.id)
  task = await lead.patch('/tasks/' + old.id, { status: 'doing' }, task.etag)
  assert.ok(!task.doneAt)
  assert.ok(titles(await get('view=board')).includes(old.title))
  task = await lead.patch('/tasks/' + old.id, { status: 'done' }, task.etag)
  assert.ok(Date.now() - Date.parse(task.doneAt) < 60_000)
  assert.equal((await get('view=board')).older, false)
  // An edit of a finished task does not count as finishing it again.
  await finished(old.id, 30)
  task = await lead.patch('/tasks/' + old.id, { title: old.title + ' 수정' }, task.etag)
  assert.ok(Date.now() - Date.parse(task.doneAt) > 29 * 86_400_000)
  task = await lead.patch('/tasks/' + old.id, { title: old.title }, task.etag)

  await screens(browser, origin, lead, { path, old, team, operator })
}

// A change is read while the next page is asked for, in either order, and one of them fails.
async function overlapping(page, lead, old, rows) {
  const lists = /\/tasks\?view=list/
  const isNext = (url) => url.includes('cursor=')
  const rename = async (title) => {
    const { etag } = await lead.get('/tasks/' + old.id)
    await lead.patch('/tasks/' + old.id, { title }, etag)
  }
  const reopen = async () => {
    await button(page, '보드').click()
    await button(page, '목록').click()
    await expect(rows).toHaveCount(100)
  }
  const bottom = () => rows.last().scrollIntoViewIfNeeded()

  // The reading again hangs while the end is reached. The next page waits for it and nothing goes back.
  await reopen()
  let open
  let gate = new Promise((done) => (open = done))
  let held = 0
  await page.route(lists, async (route) => {
    held++
    await gate
    await route.continue()
  })
  await rename('겹친 제목')
  await expect.poll(() => held).toBe(1)
  await bottom()
  await expect(page.getByText('불러오는 중…')).toBeVisible()
  open()
  await expect.poll(() => rows.count()).toBeGreaterThan(100)
  await expect(rows.filter({ hasText: '겹친 제목' })).toHaveCount(1)
  await page.unroute(lists)

  // The next page hangs, and the reading again that overtakes it fails. The end must not wait for ever.
  await reopen()
  gate = new Promise((done) => (open = done))
  let refused = 0
  await page.route(lists, async (route) => {
    if (isNext(route.request().url()) && !refused) {
      await gate
      return route.continue().catch(() => undefined)
    }
    if (!refused++) return route.fulfill({ status: 503, json: { code: 'SERVER_ERROR' } })
    return route.continue()
  })
  await bottom()
  await expect(page.getByText('불러오는 중…')).toBeVisible()
  await rename('뒤에 바뀐 제목')
  await expect.poll(() => refused).toBeGreaterThan(0)
  await expect.poll(() => rows.count()).toBeGreaterThan(100)
  open()
  await page.unroute(lists)
  await button(page, '보드').click()
  await button(page, '목록').click()
  await expect(rows.filter({ hasText: '뒤에 바뀐 제목' })).toHaveCount(1)
}

async function screens(browser, origin, lead, { old }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  try {
    await loginPage(page, origin, { [lead.email]: lead.password }, lead.email)
    await button(page, '업무').first().click()
    const done = page.locator('[data-column="done"]')
    const rows = page.getByRole('list', { name: '업무 목록' }).getByRole('listitem')
    await expect(done.locator('[data-card]')).toHaveCount(2)
    await expect(page.getByRole('complementary').getByRole('button', { name: /제품팀/ })).toContainText('6')
    // Without a project nothing is left empty above the title.
    const first = (title) =>
      page
        .locator('.mg-task-card')
        .filter({ hasText: title })
        .evaluate((card) => {
          const [title, menu] = ['.mg-task-title', '.mg-task-status'].map((name) =>
            card.querySelector(name).getBoundingClientRect(),
          )
          const middle = (box) => box.top + box.height / 2
          return [title.top - card.getBoundingClientRect().top, Math.abs(middle(title) - middle(menu))]
        })
    for (const title of ['진행 업무', '날짜 없는 일']) {
      const [above, apart] = await first(title)
      assert.ok(above < 24, `${title}: ${above}px above the title`)
      assert.ok(apart < 2, `${title}: the menu is ${apart}px off the title`)
    }

    // Dates always name their year. On a narrow card the label goes below the date, which stays whole.
    const named = /^\d{4}년 \d{1,2}월\s\d{1,2}일$/
    const late = page.locator('.mg-task-card').filter({ hasText: '오래된 할 일' })
    for (const width of [1440, 1280, 760]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(late.getByText(/일 지남$/)).toBeVisible()
      await expect(late.locator('time')).toHaveText(named)
      const { height } = await late.locator('time').boundingBox()
      assert.ok(height < 30, `${width}: the date is ${height}px high`)
    }
    await page.setViewportSize({ width: 1440, height: 900 })

    await button(done, '완료 업무 모두 보기').click()
    await expect(button(page, '목록')).toHaveAttribute('aria-pressed', 'true')
    await expect(rows.first()).toBeVisible()
    for (const date of await rows.locator('time').allInnerTexts()) assert.match(date, named)
    await expect(button(page, '새 업무')).toBeVisible()
    await expect(filterField(page, '상태 필터')).toHaveText('완료')
    await expect(rows).toHaveCount(3)
    await expect(rows.last()).toContainText('한 달 전에 끝낸 일')
    await pickFilter(page, '상태 필터', '모든 상태')
    await expect(rows).toHaveCount(6)
    await page.getByLabel('업무 제목 또는 설명 검색').fill('보고서')
    await expect(rows).toHaveCount(1)
    await page.getByLabel('업무 제목 또는 설명 검색').fill('없는 말')
    await expect(page.getByText('검색 결과가 없어요')).toBeVisible()
    await button(page, '모든 업무 보기').click()
    await expect(rows).toHaveCount(6)

    // A task opens from its row, and one taken up again is back on the board.
    await button(rows, '한 달 전에 끝낸 일').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const { etag } = await lead.get('/tasks/' + old.id)
    await lead.patch('/tasks/' + old.id, { status: 'doing' }, etag)
    await expect(rows.filter({ hasText: old.title })).toContainText('진행 중')
    await button(page, '보드').click()
    await expect(page.locator('[data-column="doing"] [data-card]')).toHaveCount(2)
    await expect(button(done, '완료 업무 모두 보기')).toHaveCount(0)

    // The list goes on below, and a change elsewhere keeps the place in it.
    await fixture(origin, (db) =>
      db.query(
        `INSERT INTO tasks(tenant_id,team_id,created_by,title,status,rank,done_at)
         SELECT tenant_id,team_id,created_by,'쌓인 업무 '||n,'done',1000+n,now()-n*interval '1 day'
         FROM tasks,generate_series(1,250) n WHERE id=$1`,
        [old.id],
      ),
    )
    await button(page, '목록').click()
    await expect(rows).toHaveCount(100)
    await rows.last().scrollIntoViewIfNeeded()
    await expect.poll(() => rows.count()).toBeGreaterThan(100)
    const seen = await rows.count()
    const changed = await lead.get('/tasks/' + old.id)
    await lead.patch('/tasks/' + old.id, { title: '바뀐 제목' }, changed.etag)
    await expect(rows.filter({ hasText: '바뀐 제목' })).toHaveCount(1)
    assert.ok((await rows.count()) >= seen, 'the list went back to its first page')

    await overlapping(page, lead, old, rows)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(rows.first()).toBeVisible()
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(over <= 0, `the list is ${over}px wider than the phone`)

    // On a phone both conditions are in one window, which changes the list behind it at once.
    const icon = button(page, '필터')
    await icon.click()
    const dialog = page.getByRole('dialog', { name: '필터', exact: true })
    await button(dialog, '진행 중').click()
    await expect(button(dialog, '진행 중')).toHaveAttribute('aria-pressed', 'true')
    await dialog.getByRole('button', { name: '담당자 필터, 모든 담당자' }).click()
    await page.getByRole('radio').nth(1).click()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    const back = page.getByRole('button', { name: /필터 해제$/ })
    await expect(back).toHaveCount(2)
    await button(page, '진행 중 필터 해제').click()
    await back.click()
    await expect(back).toHaveCount(0)
    await expect(rows).toHaveCount(100)
    // The board's columns are the statuses, so only the person is left to choose there.
    await button(page, '보드').click()
    await icon.click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('radio').first()).toBeVisible()
    await page.keyboard.press('Escape')
  } finally {
    await context.close()
  }
}
