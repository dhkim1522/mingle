import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'
import { peopleList } from './people.mjs'
import { api } from './access.mjs'

const seoulDay = (offset = 0) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(Date.now() + offset * 86_400_000)
const button = (root, name) => root.getByRole('button', { name, exact: true })

async function verifyProjectAndEvent(origin, keys, project, taskId) {
  const [lead, member, other] = [api(origin), api(origin), api(origin)]
  await lead.login('min', keys.min, 'sand')
  await member.login('yun', keys.yun, 'sand')
  await other.login('jin', keys.jin, 'moon')
  const collection = '/teams/product/projects'
  const created = (await lead.get(collection)).items.find((p) => p.name === project)
  assert.ok(created)
  await lead.post(collection, { name: '  ' + project.replace(' ', '  ') + '  ' }, 409)
  const path = '/projects/' + created.id
  await member.patch(path, { archived: true }, created.etag, 403)
  await other.patch(path, { archived: true }, created.etag, 404)
  const renamed = await lead.patch(path, { name: project + ' 개편' }, created.etag)
  assert.equal(renamed.name, project + ' 개편')
  await lead.patch(path, { archived: true }, created.etag, 412)
  const archived = await lead.patch(path, { archived: true }, renamed.etag)
  assert.ok(archived.archived)
  assert.equal((await member.get('/tasks/' + taskId)).projectId, created.id)
  await member.post('/teams/product/tasks', { title: '보관 프로젝트', projectId: created.id }, 422)
  const restored = await lead.patch(path, { archived: false }, archived.etag)
  assert.equal(restored.archived, false)
  const event = await lead.post('/teams/product/events', {
    title: '검토 ' + project,
    startsAt: '2027-03-01T01:00:00.000Z',
    endsAt: '2027-03-01T02:00:00.000Z',
    timeZone: 'Asia/Seoul',
  })
  const cancel = '/events/' + event.id + '/cancel'
  const headers = { 'If-Match': event.etag, 'Idempotency-Key': randomUUID() }
  await member.post(cancel, undefined, 403, headers)
  await other.post(cancel, undefined, 404, headers)
  const cancelled = await lead.post(cancel, undefined, 200, headers)
  assert.ok(cancelled.cancelledAt)
  assert.equal(cancelled.cancelledBy, event.createdBy)
  assert.deepEqual(await lead.post(cancel, undefined, 200, headers), cancelled)
  await lead.patch('/events/' + event.id, { title: '재수정' }, cancelled.etag, 409)
  const range = '/teams/product/calendar?from=2027-03-01&to=2027-03-02'
  const findEvent = (row) => row.event?.id === event.id
  assert.equal((await member.get(range)).items.some(findEvent), false)
  assert.ok((await member.get(range + '&includeCancelled=true')).items.find(findEvent)?.event.cancelledAt)
  const alerts = await member.get('/notifications')
  assert.ok(
    alerts.items.some((item) => item.targetId === event.id && item.subject === '취소됨 · ' + event.title),
  )
  for (const client of [lead, member, other])
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
}

export async function board(browser, origin, keys) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const project = '보드 ' + randomUUID().slice(0, 8)
  const [a, b, c] = ['접수', '검토', '발행'].map((text) => project + ' ' + text)
  const dialog = page.getByRole('dialog')
  const side = page.getByRole('complementary')
  const column = (status) => page.locator(`[data-column="${status}"]`)
  const card = (title) => page.locator('[data-card]').filter({ has: button(page, title) })
  const order = (status, titles) => expect(column(status).locator('.mg-task-title')).toHaveText(titles)
  const saved = () => expect(card(a)).not.toHaveAttribute('aria-busy', 'true')
  const open = async () => {
    await button(page, '업무').click()
    await side.getByRole('button', { name: /제품팀/ }).click()
  }
  async function drag(fraction) {
    const from = await button(page, a).boundingBox()
    const to = await card(b).boundingBox()
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height * fraction, { steps: 8 })
    await page.mouse.up()
    await expect(dialog).toHaveCount(0)
  }
  const peer = api(origin)
  try {
    await loginPage(page, origin, keys, 'min')
    await open()
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light')
    await expect(page.getByLabel('프로젝트 필터')).toBeHidden()
    // Each column has one way to add a task, and the calendar's heading adds events only.
    await expect(page.getByRole('button', { name: '업무 추가' })).toHaveCount(3)
    await button(page, '캘린더').click()
    await expect(button(page, '새 일정')).toBeVisible()
    await expect(button(page, '새 업무')).toHaveCount(0)
    await button(page, '다음 달').click()
    const month = page.locator('.msw-month h2')
    const selected = await month.innerText()
    const otherTeam = side.getByRole('button', { name: /디자인팀/ })
    await expect(otherTeam).toHaveAttribute('aria-pressed', 'false')
    await otherTeam.click()
    await expect(otherTeam).toHaveAttribute('aria-pressed', 'true')
    await expect(month).toHaveText(selected)
    await side.getByRole('button', { name: /제품팀/ }).click()
    await expect(month).toHaveText(selected)
    // Another month opens on its first day; coming back to this one selects today, not the first.
    const picked = page.locator('.msw-pick-day[aria-pressed=true]')
    await expect(picked.locator('.msw-date')).toHaveText('1')
    await button(page, '이전 달').click()
    await expect(picked).toHaveAttribute('aria-current', 'date')
    await button(page, '다음 달').click()
    await expect(month).toHaveText(selected)
    await button(page, '보드').click()
    await button(side, '새 프로젝트').click()
    await dialog.getByLabel('프로젝트 이름').fill(project)
    await button(dialog, '만들기').click()
    await expect(button(side, project)).toHaveAttribute('aria-pressed', 'true')
    await button(page, '캘린더').click()
    const term = page.getByLabel('업무 제목 또는 설명 검색')
    const assignee = button(page, /^담당자 필터, /)
    await term.fill(project)
    await assignee.click()
    const offered = peopleList(page, '담당자 필터')
    // I come first, and nobody carries the team everyone here is in.
    await expect(offered.getByRole('listitem').nth(0)).toHaveText('모든 담당자')
    await expect(offered.getByRole('listitem').nth(1)).toHaveText(/ \(나\)$/)
    await offered.getByRole('radio').nth(1).click()
    await expect(offered).toHaveCount(0)
    await expect(assignee).not.toHaveText('모든 담당자')
    const chosen = await assignee.textContent()
    await button(page, '대화').click()
    await button(page, '업무').click()
    await expect(month).toHaveText(selected)
    await expect(term).toHaveValue(project)
    await expect(assignee).toHaveText(chosen)
    await expect(button(side, project)).toHaveAttribute('aria-pressed', 'true')
    await side.getByRole('button', { name: /디자인팀/ }).click()
    await expect(term).toHaveValue('')
    await expect(assignee).toHaveText('모든 담당자')
    await side.getByRole('button', { name: /제품팀/ }).click()
    await expect(term).toHaveValue(project)
    await expect(assignee).toHaveText(chosen)
    await button(page, '필터 초기화').click()
    await button(page, '보드').click()
    // A plain new task starts folded, a column other than 할 일 fills in a value and shows it.
    await button(page, '새 업무').click()
    await expect(dialog.locator('#msw-task-more')).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await button(column('doing'), '진행 중에 업무 추가').click()
    await expect(dialog.locator('select[name=status]')).toBeVisible()
    await expect(dialog.locator('select[name=status]')).toHaveValue('doing')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // A project list that fails to load is told inside the fold, so the fold opens by itself.
    await page.route('**/v1/teams/*/projects*', (route) => route.abort())
    await button(page, '새 업무').click()
    await expect(button(dialog, '다시 시도')).toBeVisible()
    await page.unroute('**/v1/teams/*/projects*')
    await button(dialog, '다시 시도').click()
    await expect(dialog.locator('select[name=project]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await button(side, project).click()
    for (const [name, status, title] of [
      ['할 일', 'todo', a],
      ['진행 중', 'doing', b],
      ['완료', 'done', c],
    ]) {
      await button(column(status), name + '에 업무 추가').click()
      await expect(dialog.locator('select[name=status]')).toHaveValue(status)
      await expect(dialog.locator('select[name=project] option:checked')).toHaveText(project)
      await expect(dialog.locator('select[name=project]')).toBeVisible()
      await dialog.getByLabel('업무 제목').fill(title)
      if (title === a) {
        await peer.login('min', keys.min, 'sand')
        const second = await peer.post('/teams/product/projects', { name: project + ' 임시' })
        const choice = dialog.locator('select[name=project]')
        await choice.selectOption(second.id)
        await peer.patch('/projects/' + second.id, { archived: true }, second.etag)
        await expect(choice.locator('option:checked')).toHaveText(/^보관 · /)
        await expect(choice).toHaveValue(second.id)
        await button(dialog, '상세 설정').click()
        await expect(choice).toBeHidden()
        await button(dialog, '만들기').click()
        await expect(dialog.locator('.mg-field-error')).toHaveText(
          '선택한 프로젝트가 보관됐어요. 프로젝트를 다시 선택해 주세요.',
        )
        await expect(choice).toHaveAttribute('aria-invalid', 'true')
        await expect(choice).toBeFocused()
        await choice.selectOption({ label: project })
        await expect(choice).not.toHaveAttribute('aria-invalid')
      }
      await button(dialog, '만들기').click()
      await order(status, [title])
    }
    await drag(0.25)
    await order('doing', [a, b])
    await saved()
    // The line shows where the card lands, also below the last one.
    {
      const from = await button(page, a).boundingBox()
      const to = await card(b).boundingBox()
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(to.x + to.width / 2, to.y + to.height * 0.75, { steps: 8 })
      const line = column('doing').locator('[data-before]')
      await expect(line).toHaveCount(1)
      const drawn = await line.evaluate((el) => {
        const { height, content } = getComputedStyle(el, '::before')
        return { height, content, top: el.getBoundingClientRect().top }
      })
      assert.deepEqual([drawn.height, drawn.content], ['3px', '""'])
      assert.ok(drawn.top >= to.y + to.height, 'the line is below the last card')
      await page.keyboard.press('Escape')
      await page.mouse.up()
    }
    await drag(0.75)
    await order('doing', [b, a])
    await saved()
    await page.reload()
    await open()
    await button(side, project).click()
    await order('doing', [b, a])

    const id = await card(a).getAttribute('data-card')
    await page.getByLabel(a + ' 상태 변경').selectOption('done')
    await order('done', [c, a])
    await saved()
    // Hold the first save until a second gesture has updated the same card.
    const gate = Promise.withResolvers()
    await page.route(
      origin + '/v1/tasks/' + id,
      async (route) => {
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await button(page, a).press('Alt+ArrowLeft')
      await order('doing', [b, a])
      await button(page, a).press('Alt+ArrowLeft')
      await order('todo', [a])
      await expect(card(a)).toHaveAttribute('aria-busy', 'true')
      await button(page, a).click()
      await expect(dialog).toHaveCount(0)
    } finally {
      gate.resolve()
    }
    await expect(dialog.locator('select[name=status]')).toHaveValue('todo')
    await dialog.getByLabel('설명').fill('이동 직후 저장')
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    await saved()
    await expect(page.locator('.msw-move-error')).toHaveCount(0)
    const member = api(origin)
    await member.login('yun', keys.yun, 'sand')
    const path = '/tasks/' + id
    const task = await member.get(path)
    assert.equal(task.status, 'todo')
    assert.equal(task.description, '이동 직후 저장')
    assert.equal(task.version, 7)
    await member.patch(path, { status: 'done' }, task.etag, 403)
    await member.request('DELETE', '/auth/sessions/current', undefined, 204)

    // Someone saves while I move a card: both changes stay, and nobody is asked to move it again.
    const problem = page.locator('.msw-move-error')
    const choice = page.getByLabel(a + ' 상태 변경')
    async function intercept(job) {
      const sent = []
      const url = origin + '/v1' + path
      await page.route(url, async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback()
        sent.push(route.request().postDataJSON())
        await job(route, sent.length)
      })
      return { sent, stop: () => page.unroute(url) }
    }
    const change = async (id, body) => peer.patch('/tasks/' + id, body, (await peer.get('/tasks/' + id)).etag)
    const moving = Promise.withResolvers()
    let watch = await intercept(async (route, nth) => {
      if (nth === 1) {
        await moving.promise
        await change(id, { description: '동료가 고친 설명' })
      }
      await route.continue()
    })
    // The second move waits behind the first one, which has to be sent again.
    await button(page, a).press('Alt+ArrowRight')
    await order('doing', [b, a])
    await button(page, a).press('Alt+ArrowRight')
    await order('done', [c, a])
    moving.resolve()
    await saved()
    await expect(problem).toHaveCount(0)
    await watch.stop()
    assert.deepEqual(
      watch.sent.map(({ status }) => status),
      ['doing', 'doing', 'done'],
    )
    const kept = await peer.get(path)
    assert.deepEqual([kept.status, kept.description], ['done', '동료가 고친 설명'])
    await order('done', [c, a])

    // The card I dropped it above leaves the column first: mine goes to the bottom of that column.
    const d = project + ' 배포'
    await peer.post('/teams/product/tasks', { title: d, projectId: kept.projectId, status: 'doing' })
    await order('doing', [b, d])
    const anchor = await card(b).getAttribute('data-card')
    watch = await intercept(async (route, nth) => {
      if (nth === 1) await change(anchor, { status: 'todo' })
      await route.continue()
    })
    await drag(0.25)
    await order('todo', [b])
    await order('doing', [d, a])
    await saved()
    await expect(problem).toHaveCount(0)
    await watch.stop()
    assert.deepEqual(watch.sent, [
      { status: 'doing', beforeTaskId: anchor },
      { status: 'doing', beforeTaskId: null },
    ])

    // Refusals that another try cannot settle are still reported, after a limited number of tries.
    for (const [status, tries, message] of [
      [412, 3, '다른 사람이 이 업무를 수정했어요.'],
      [422, 1, '이동 결과를 확인할 수 없어요.'],
      [403, 1, '업무를 옮길 권한이 없어요.'],
      [0, 1, '이동 결과를 확인할 수 없어요.'],
    ]) {
      watch = await intercept((route) =>
        status
          ? route.fulfill({ status, json: { code: 'REFUSED', requestId: randomUUID() } })
          : route.abort('connectionreset'),
      )
      await choice.selectOption('done')
      await expect(problem).toContainText(message)
      await order('doing', [d, a])
      await watch.stop()
      assert.equal(watch.sent.length, tries)
    }

    // An unfinished task past its date says for how long, like home. A finished one does not.
    const late = card(a).getByText(/일 지남$/)
    await expect(late).toHaveCount(0)
    await change(id, { dueOn: seoulDay(-3) })
    await expect(late).toHaveText('3일 지남')
    // The column colours its own badges, never this one.
    const ink = (badge) => badge.evaluate((el) => getComputedStyle(el).color)
    const count = column('doing').locator('h2 .mg-badge')
    assert.notEqual(await ink(late), await ink(count))
    await choice.selectOption('done')
    await saved()
    await expect(late).toHaveCount(0)
    await choice.selectOption('doing')
    await saved()
    await expect(late).toHaveText('3일 지남')
    await change(id, { dueOn: seoulDay() })
    await expect(late).toHaveCount(0)
    // Saving keeps the filters, even when the task no longer fits them.
    const term2 = page.getByLabel('업무 제목 또는 설명 검색')
    await term2.fill(a)
    await button(page, a).click()
    await dialog.locator('select[name=project]').selectOption('')
    await dialog.getByLabel('업무 제목').fill(a.replace('접수', '등록'))
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    await expect(term2).toHaveValue(a)
    await expect(button(side, project)).toHaveAttribute('aria-pressed', 'true')
    await expect(card(a.replace('접수', '등록'))).toHaveCount(0)
    await change(id, { title: a, projectId: kept.projectId })
    await order('doing', [a])
    // The calendar stays on its date when a task moves to another month or loses its date.
    await button(page, '캘린더').click()
    await button(page, '오늘').click()
    const shownDay = page.locator('.msw-pick-day[aria-pressed=true]')
    for (const due of [seoulDay(70), '']) {
      await page
        .getByRole('button', { name: `업무 · ${a}` })
        .first()
        .click()
      await dialog.getByLabel('마감일').fill(due)
      await button(dialog, '저장').click()
      await expect(dialog).toHaveCount(0)
      await expect(shownDay).toHaveAttribute('aria-current', 'date')
      await expect(button(page, '캘린더')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('button', { name: `업무 · ${a}` })).toHaveCount(0)
      await change(id, { dueOn: seoulDay() })
    }
    await button(page, '보드').click()

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.msw-board')).toBeVisible()
    if (!(await page.getByLabel('프로젝트 필터').isVisible())) await button(page, '팀·프로젝트').click()
    await expect(page.getByLabel('프로젝트 필터')).toBeVisible()
    assert.ok(
      await page.locator('.msw-board').evaluate((el) => {
        const lanes = [...el.querySelectorAll('[data-column]')].map((lane) => lane.getBoundingClientRect())
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          el.scrollWidth <= el.clientWidth &&
          lanes.length === 3 &&
          lanes.every((r, i) => !i || r.top >= lanes[i - 1].bottom)
        )
      }),
    )
    await button(page, '캘린더').click()
    const today = page.locator('.msw-pick-day[aria-current=date]')
    if (!(await today.count())) await button(page, '오늘').click()
    const other = page
      .locator('.msw-grid section[data-faded=false] .msw-pick-day:not([aria-current])')
      .first()
    await other.click()
    await expect(other).toHaveAttribute('aria-pressed', 'true')
    const fill = (el) => getComputedStyle(el).backgroundColor
    assert.notEqual(await today.evaluate(fill), await other.evaluate(fill))
    await verifyProjectAndEvent(origin, keys, project, id)

    // iPhone takes a focused list for an open one, and the next touch would only close it.
    const tablet = await browser.newContext({
      storageState: await context.storageState(),
      viewport: { width: 1440, height: 900 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    try {
      const touch = await tablet.newPage()
      await touch.goto(origin + '/app')
      await button(touch, '업무').click()
      await touch
        .getByRole('complementary')
        .getByRole('button', { name: /제품팀/ })
        .click()
      const status = touch.getByLabel(a + ' 상태 변경')
      const next = (await status.inputValue()) === 'todo' ? 'doing' : 'todo'
      await status.selectOption(next)
      await expect(status).toHaveValue(next)
      await expect(status).not.toBeFocused()

      // A touched button keeps :hover, but not the look of a mouse over it. When a tap sets it varies, so
      // the pointer is placed there.
      await touch.setViewportSize({ width: 390, height: 844 })
      const teams = button(touch, '팀·프로젝트')
      const plain = await teams.evaluate(fill)
      await teams.hover()
      await expect.poll(() => teams.evaluate((el) => el.matches(':hover'))).toBe(true)
      assert.equal(await teams.evaluate(fill), plain)
    } finally {
      await tablet.close()
    }
  } finally {
    await context.close()
  }
}
