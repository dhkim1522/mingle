import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'
import { fillWhen, peopleField } from './people.mjs'

const timeZone = 'Asia/Seoul'

// Each case opens an editor, lets a colleague save first and then presses save once.
// Nobody is asked about it: only my own edits go on top of what is saved.
export async function editConflicts(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '동시 수정')
  const product = await admin.post('/admin/teams', { name: '제품팀' })
  const design = await admin.post('/admin/teams', { name: '디자인팀' })
  const roles = { admin: true, hrAll: true, hrPermissions: ['records'], leadTeamIds: [product.id] }
  const me = await admin.colleague('na', '나래', [product.id], roles)
  const other = await admin.colleague('yun', '이윤서', [product.id, design.id], roles)
  const rival = await admin.colleague('hr', '한결', [product.id], roles)
  const catalog = await admin.get('/catalog')
  await admin.patch('/admin/catalog', { ranks: ['사원', '대리', '과장'] }, catalog.etag)

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ko-KR',
    timezoneId: timeZone,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const dialog = page.getByRole('dialog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  // Errors sit inside the label, so match only how it begins.
  const field = (label) => dialog.getByLabel(new RegExp('^\\s*' + RegExp.escape(label)))
  const toast = (text) => expect(page.locator('.mg-toast').filter({ hasText: text })).toBeVisible()
  const change = async (path, body, client = other) => client.patch(path, body, (await client.get(path)).etag)
  const year = new Date().getFullYear()
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date())
  const at = (time) => new Date(`${today}T${time}:00+09:00`).toISOString()
  // The last lines of a detail: who updated it last, when, and who created it.
  const updateInfo = (creator, by, options) =>
    expect(dialog.locator('.mg-update-info p')).toHaveText(
      [
        ...(by
          ? [new RegExp(`^최근 업데이트: ${by} \\(\\d{4}\\. \\d+\\. \\d+\\. 오[전후] \\d+:\\d{2}\\)$`)]
          : []),
        `생성자: ${creator}`,
      ],
      options,
    )
  async function saved() {
    await button('저장', dialog).click()
    await expect(dialog).toHaveCount(0)
  }
  // Runs `job` for the next `times` saves of this path instead of sending them straight to the server.
  async function intercept(path, method, times, job) {
    let left = times
    const sent = []
    const url = origin + '/v1' + path
    await page.route(url, async (route) => {
      const request = route.request()
      if (request.method() !== method) return route.fallback()
      const { 'idempotency-key': key, 'if-match': etag } = request.headers()
      sent.push({ key, etag, body: request.postDataJSON() })
      if (left <= 0) return route.fallback()
      left--
      await job(route, sent.length)
    })
    return { sent, stop: () => page.unroute(url) }
  }
  const conflict = (route) =>
    route.fulfill({ status: 412, json: { code: 'VERSION_CONFLICT', requestId: randomUUID() } })

  try {
    await loginPage(page, origin, { [me.email]: me.password }, me.email)

    // Tasks
    const task = await me.post(`/teams/${product.id}/tasks`, {
      title: '견적 정리',
      description: '초안',
      startOn: `${year}-12-01`,
      dueOn: `${year}-12-10`,
    })
    const taskPath = '/tasks/' + task.id
    await button('업무').click()
    // The board reloads after each save. Reopen until the editor starts from the newest version.
    const open = async (title = '견적 정리') => {
      const { description, updatedBy } = await me.get(taskPath)
      await expect(async () => {
        if (await dialog.count()) await button('취소', dialog).click()
        await button(title).click()
        await expect(field('설명 (선택)')).toHaveValue(description, { timeout: 500 })
        await updateInfo('나래', updatedBy?.displayName, { timeout: 500 })
      }).toPass({ timeout: 10_000 })
    }

    // Different fields: one press saves both edits, with the usual message.
    await open()
    await change(taskPath, { status: 'doing', description: '상대 설명' })
    await field('마감일').fill(`${year}-12-15`)
    await saved()
    await toast('업무를 저장했어요.')
    let row = await me.get(taskPath)
    assert.deepEqual([row.status, row.description, row.dueOn], ['doing', '상대 설명', `${year}-12-15`])
    assert.deepEqual(row.updatedBy, me.actor)

    // The same field: the last save stays, and what they changed elsewhere is kept.
    await open()
    await change(taskPath, { dueOn: `${year}-12-18`, title: '견적 정리 2차' })
    await field('마감일').fill(`${year}-12-20`)
    let watch = await intercept(taskPath, 'PATCH', 0)
    await saved()
    await watch.stop()
    await toast('업무를 저장했어요.')
    const dates = { startOn: `${year}-12-01`, dueOn: `${year}-12-20` }
    assert.deepEqual(
      watch.sent.map(({ body }) => body),
      [dates, dates],
    )
    row = await me.get(taskPath)
    assert.deepEqual([row.title, row.dueOn], ['견적 정리 2차', `${year}-12-20`])

    // Another save comes while mine is being merged.
    await open('견적 정리 2차')
    await change(taskPath, { status: 'todo' })
    await field('마감일').fill(`${year}-12-26`)
    watch = await intercept(taskPath, 'PATCH', 2, async (route, nth) => {
      if (nth === 2) await change(taskPath, { description: '합치는 사이 저장', title: '상대 제목' }, rival)
      await route.continue()
    })
    await saved()
    await watch.stop()
    assert.equal(watch.sent.length, 3)
    row = await me.get(taskPath)
    assert.deepEqual(
      [row.title, row.status, row.description, row.dueOn],
      ['상대 제목', 'todo', '합치는 사이 저장', `${year}-12-26`],
    )

    // Several fields at once.
    await open('상대 제목')
    await change(taskPath, { title: '상대 제목 2', status: 'done' })
    await field('업무 제목').fill('최종 제목')
    await field('상태').selectOption('doing')
    await field('설명 (선택)').fill('내 설명')
    await saved()
    row = await me.get(taskPath)
    assert.deepEqual([row.title, row.status, row.description], ['최종 제목', 'doing', '내 설명'])

    // The member list can change while the editor is open: the assignee stays instead of becoming nobody.
    await open('최종 제목')
    const newcomer = '다온'
    let listed = false
    const people = (url) => url.pathname === '/v1/members'
    await page.route(people, async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      const items = body.items.filter((person) => listed || person.displayName !== newcomer)
      await route.fulfill({ response, json: { ...body, items } })
    })
    const late = await admin.colleague('daon', newcomer, [product.id])
    await change(taskPath, { assigneeId: late.id, dueOn: `${year}-12-27` })
    await field('마감일').fill(`${year}-12-28`)
    // Losing every try keeps the editor open on the newest version.
    watch = await intercept(taskPath, 'PATCH', 3, conflict)
    await button('저장', dialog).click()
    await expect(dialog.getByRole('alert')).toContainText('다른 사람이 먼저 수정했어요.')
    await watch.stop()
    const assignee = peopleField(dialog, '담당자')
    await expect(assignee).toHaveText('이전 구성원')
    for (const [shown, team] of [
      [newcomer, '새 팀 1'],
      ['이전 구성원', '새 팀 2'],
    ]) {
      listed = shown === newcomer
      await admin.post('/admin/teams', { name: team })
      await expect(assignee).toHaveText(shown)
    }
    // Leaving in the meantime takes the person off the list but keeps the name on the task.
    const former = (url) => url.pathname === '/v1/inactive-members'
    await page.route(former, (route) =>
      route.fulfill({ json: { items: [{ id: late.id, displayName: newcomer }], nextCursor: null } }),
    )
    await admin.post('/admin/teams', { name: '새 팀 3' })
    await expect(assignee).toHaveText(newcomer)
    await saved()
    await page.unroute(former)
    await page.unroute(people)
    row = await me.get(taskPath)
    assert.deepEqual([row.assigneeId, row.dueOn], [late.id, `${year}-12-28`])

    // The merged save loses the race as well: it stops after three tries, then the next press works.
    await open('최종 제목')
    await field('설명 (선택)').fill('세 번째 설명')
    watch = await intercept(taskPath, 'PATCH', 3, conflict)
    await button('저장', dialog).click()
    await expect(dialog.getByRole('alert')).toContainText('다른 사람이 먼저 수정했어요.')
    assert.equal(watch.sent.length, 3)
    await expect(field('설명 (선택)')).toHaveValue('세 번째 설명')
    await saved()
    await watch.stop()

    // The merged save reaches the server but its answer is lost: pressing again repeats that command.
    await open('최종 제목')
    await change(taskPath, { status: 'done' }, rival)
    await field('설명 (선택)').fill('응답 유실')
    const before = (await me.get(taskPath)).version
    watch = await intercept(taskPath, 'PATCH', 2, async (route, nth) => {
      if (nth === 1) return route.continue()
      await route.fetch()
      await route.abort('connectionreset')
    })
    await button('저장', dialog).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(field('설명 (선택)')).toHaveValue('응답 유실')
    await saved()
    await watch.stop()
    const [first, merged, repeated] = watch.sent
    assert.equal(watch.sent.length, 3)
    assert.notEqual(first.key, merged.key)
    assert.deepEqual(repeated, merged)
    row = await me.get(taskPath)
    assert.deepEqual([row.version, row.status, row.description], [before + 1, 'done', '응답 유실'])

    // Team schedule: start and end move together.
    const event = await me.post(`/teams/${product.id}/events`, {
      title: '주간 회의',
      startsAt: at('10:00'),
      endsAt: at('11:00'),
      timeZone,
    })
    const eventPath = '/events/' + event.id
    const openEvent = async (title, by) => {
      await expect(async () => {
        if (await dialog.count()) await button('일정 상세 닫기', dialog).click()
        await page.getByRole('button', { name: new RegExp('일정 · .*' + title) }).click()
        await updateInfo('나래', by, { timeout: 500 })
      }).toPass({ timeout: 10_000 })
      await button('일정 수정', dialog).click()
    }
    await button('캘린더').click()
    await openEvent('주간 회의')
    await change(eventPath, { startsAt: at('09:30'), timeZone: 'Asia/Tokyo' })
    await fillWhen(dialog, '종료', `${today}T11:30`)
    await saved()
    await toast('일정을 저장했어요.')
    row = await me.get(eventPath)
    assert.deepEqual([row.startsAt, row.endsAt, row.timeZone], [at('10:00'), at('11:30'), 'Asia/Tokyo'])
    // Cancelling a changed event is never repeated by itself.
    await openEvent('주간 회의', '나래')
    await change(eventPath, { title: '월간 회의' })
    await button('일정 취소', dialog).click()
    await button('취소 확정').click()
    await expect(dialog.getByRole('alert')).toContainText('다른 사람이 먼저 수정했어요.')
    assert.ok(!(await me.get(eventPath)).cancelledAt)
    await button('일정 취소', dialog).click()
    await expect(dialog.getByText('월간 회의', { exact: true }).last()).toBeVisible()
    await button('취소 확정').click()
    await expect(dialog).toHaveCount(0)
    assert.ok((await me.get(eventPath)).cancelledAt)

    // Someone cancelled it first: only who and when, over what is really saved. Nothing of mine is left to lose.
    const cancelledFirst = async (path, title, edit, creator) => {
      await edit()
      await other.post(path + '/cancel', undefined, 200, { 'if-match': (await other.get(path)).etag })
      await button('저장', dialog).click()
      await expect(dialog.getByText(/^취소된 일정 · 이윤서 · /)).toBeVisible()
      await expect(dialog.getByRole('alert')).toHaveCount(0)
      await expect(dialog.getByText(/먼저 수정했어요/)).toHaveCount(0)
      await expect(title).toBeDisabled()
      await expect(button('저장', dialog)).toHaveCount(0)
      if (creator) await updateInfo(creator)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
    const planned = await me.post(`/teams/${product.id}/events`, {
      title: '분기 회의',
      startsAt: at('10:00'),
      endsAt: at('11:00'),
      timeZone,
    })
    await openEvent('분기 회의')
    await cancelledFirst('/events/' + planned.id, field('일정 제목'), async () => {
      await field('일정 제목').fill('내 회의')
    })
    assert.equal((await me.get('/events/' + planned.id)).title, '분기 회의')

    // Company schedule
    const meeting = await other.post('/company/events', {
      kind: 'meeting',
      title: '현장 방문',
      location: '1층',
      audienceTeamIds: [product.id],
      attendeeIds: [],
      startsAt: at('14:00'),
      endsAt: at('15:00'),
      timeZone,
    })
    const meetingPath = '/company/events/' + meeting.id
    const openMeeting = async (title) => {
      await page.locator('.msw-grid .mg-schedule-item').filter({ hasText: title }).first().click()
      await expect(field('제목')).toHaveValue(title)
    }
    await button('일정').click()
    await openMeeting('현장 방문')
    await updateInfo('이윤서')
    await change(meetingPath, { location: '2층', startsAt: at('13:00') })
    await field('제목').fill('현장 점검')
    watch = await intercept(meetingPath, 'PATCH', 0)
    await saved()
    await watch.stop()
    await toast('일정을 저장했어요.')
    assert.deepEqual(
      watch.sent.map(({ body }) => body),
      [{ title: '현장 점검' }, { title: '현장 점검' }],
    )
    row = await me.get(meetingPath)
    assert.deepEqual([row.title, row.location, row.startsAt], ['현장 점검', '2층', at('13:00')])

    // They changed the audience: mine is saved without it, so their choice stays.
    await openMeeting('현장 점검')
    await updateInfo('이윤서', '나래')
    await change(meetingPath, { audienceTeamIds: [product.id, design.id] })
    await field('장소').fill('3층')
    watch = await intercept(meetingPath, 'PATCH', 0)
    await saved()
    await watch.stop()
    assert.deepEqual(
      watch.sent.map(({ body }) => body),
      [{ location: '3층' }, { location: '3층' }],
    )
    row = await me.get(meetingPath)
    assert.deepEqual([row.location, row.audienceTeamIds.length], ['3층', 2])

    // Access disappears while saving: nothing is written and the editor closes.
    await openMeeting('현장 점검')
    await field('장소').fill('4층')
    watch = await intercept(meetingPath, 'PATCH', 1, async (route) => {
      await change(meetingPath, { audienceTeamIds: [design.id] })
      await route.continue()
    })
    await button('저장', dialog).click()
    await expect(dialog).toHaveCount(0)
    await watch.stop()
    await expect(page.locator('.msw-grid .mg-schedule-item').filter({ hasText: '현장 점검' })).toHaveCount(0)
    await me.get(meetingPath, 404)
    assert.equal((await other.get(meetingPath)).location, '3층')

    const outing = await other.post('/company/events', {
      kind: 'meeting',
      title: '견학',
      location: '5층',
      audienceTeamIds: [product.id],
      attendeeIds: [],
      startsAt: at('14:00'),
      endsAt: at('15:00'),
      timeZone,
    })
    await openMeeting('견학')
    // The month list closes the editor once it hears about it, so let the save get there first.
    const month = (url) => url.pathname === '/v1/company/calendar'
    const held = Promise.withResolvers()
    await page.route(month, async (route) => {
      await held.promise
      // The page may have asked again meanwhile and dropped this request.
      await route.continue().catch(() => {})
    })
    await cancelledFirst(
      '/company/events/' + outing.id,
      field('제목'),
      async () => {
        await field('장소').fill('6층')
      },
      '이윤서',
    )
    held.resolve()
    await page.unroute(month)
    assert.equal((await me.get('/company/events/' + outing.id)).location, '5층')

    // The company moves to another time zone. A schedule keeps its moment until someone edits the time.
    const newYork = 'America/New_York'
    const wall = (iso, zone) =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format(
        new Date(iso),
      )
    const moveCompany = async (next) => {
      const { etag } = await admin.get('/admin/settings')
      await admin.patch('/admin/settings', { timeZone: next }, etag)
      // The open page notices at its next session check, with the editor still open.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      // Its list then shows the meeting at the new local time.
      await expect(
        page.locator('.msw-agenda-line').filter({ hasText: '시차 회의' }).locator('small'),
      ).toContainText(wall(call.startsAt, next).slice(11) + ' ~')
    }
    const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10)
    const plan = (title, times) =>
      me.post('/company/events', {
        kind: 'meeting',
        title,
        audienceTeamIds: [product.id],
        attendeeIds: [],
        timeZone,
        ...times,
      })
    const call = await plan('시차 회의', { startsAt: at('16:00'), endsAt: at('17:00') })
    const nextDay = new Date(Date.parse(at('00:00')) + 864e5).toISOString()
    const trip = await plan('출장', { startsAt: at('00:00'), endsAt: nextDay, allDay: true })
    const [callPath, tripPath] = [call, trip].map(({ id }) => '/company/events/' + id)
    const times = ({ startsAt, endsAt, timeZone }) => ({ startsAt, endsAt, timeZone })
    // Untouched times are never sent, even when the zone changes under the open editor.
    await openMeeting('시차 회의')
    await moveCompany(newYork)
    await field('장소').fill('별관')
    watch = await intercept(callPath, 'PATCH', 0)
    await saved()
    await watch.stop()
    assert.deepEqual(
      watch.sent.map(({ body }) => body),
      [{ location: '별관' }],
    )
    assert.deepEqual(times(await me.get(callPath)), times(call))
    await openMeeting('출장')
    await change(tripPath, { location: '공항' })
    await field('제목').fill('해외 출장')
    watch = await intercept(tripPath, 'PATCH', 0)
    await saved()
    await watch.stop()
    assert.deepEqual(
      watch.sent.map(({ body }) => body),
      [{ title: '해외 출장' }, { title: '해외 출장' }],
    )
    row = await me.get(tripPath)
    assert.deepEqual([row.title, row.location, times(row)], ['해외 출장', '공항', times(trip)])
    // Edited times move to the company's zone, and all-day ones to its midnights.
    await openMeeting('시차 회의')
    await field('종료 시간').fill('05:00')
    await saved()
    row = await me.get(callPath)
    assert.deepEqual([row.startsAt, row.timeZone], [call.startsAt, newYork])
    assert.equal(wall(row.endsAt, newYork), `${today} 05:00`)
    await openMeeting('해외 출장')
    await field('시작 날짜').fill(today)
    await field('끝 날짜').fill(today)
    await saved()
    row = await me.get(tripPath)
    assert.equal(row.timeZone, newYork)
    assert.deepEqual(
      [row.startsAt, row.endsAt].map((iso) => wall(iso, newYork)),
      [`${today} 00:00`, `${tomorrow} 00:00`],
    )
    // A time typed before the page noticed the change means the zone the editor still shows.
    await openMeeting('시차 회의')
    await moveCompany(timeZone)
    await field('종료 시간').fill('06:00')
    await saved()
    row = await me.get(callPath)
    assert.deepEqual([row.startsAt, row.timeZone], [call.startsAt, timeZone])
    assert.equal(wall(row.endsAt, newYork), `${today} 06:00`)

    // HR records: the history keeps both people's changes.
    const record = await me.post('/hr/records', {
      memberId: other.id,
      employeeNumber: 'QA-' + randomUUID().slice(0, 6),
      position: '사원',
      joinedOn: '2025-01-02',
      endedOn: null,
      department: '제품',
      reason: '등록',
    })
    const recordPath = '/hr/records/' + other.id
    const amend = (body, client = rival) =>
      change(recordPath, { ...body, effectiveFrom: record.joinedOn, reason: '상대 정정' }, client)
    const openRecord = async () => {
      const { department } = await me.get(recordPath)
      await expect(async () => {
        if (await dialog.count()) await button('취소', dialog).click()
        await button('재직 정보 변경').click()
        await expect(field('부서')).toHaveValue(department, { timeout: 500 })
      }).toPass({ timeout: 10_000 })
      await field('발령 적용일').fill(today)
      await field('변경 사유').fill('내 정정')
    }
    // The department is chosen from the company's teams.
    for (const name of ['제품', '경영']) await admin.post('/admin/teams', { name })
    await page.goto(origin + '/admin')
    await button('인사 관리').click()
    await page.getByRole('button').filter({ hasText: record.employeeNumber }).click()
    const history = async () => (await me.get(recordPath + '/history')).items
    const kept = async (position, department) => {
      row = await me.get(recordPath)
      assert.deepEqual([row.position, row.department], [position, department])
      return history()
    }
    const moved = (field, before, after) => ({ field, before, after })

    // Different fields: one press, and the page behind shows both the new values and the new history.
    await openRecord()
    await amend({ department: '영업' })
    await field('직급').selectOption('대리')
    await saved()
    let [mine, theirs] = await kept('대리', '영업')
    // Each is credited with their own change only.
    assert.deepEqual([mine.actorId, mine.changes], [me.id, [moved('position', '사원', '대리')]])
    assert.deepEqual([theirs.actorId, theirs.changes], [rival.id, [moved('department', '제품', '영업')]])
    const profile = page.locator('.staff-profile')
    await expect(profile.getByText('대리', { exact: true })).toBeVisible()
    await expect(profile.getByText('영업', { exact: true })).toBeVisible()
    await expect(profile.getByText('사원 → 대리', { exact: true })).toBeVisible()
    await expect(profile.getByText('제품 → 영업', { exact: true })).toBeVisible()
    // The details refresh in place, so the keyboard is still on the button that opened the dialog.
    await expect(button('재직 정보 변경')).toBeFocused()

    // The same field after two saves: the last save stays and nothing before it is lost from the history.
    await openRecord()
    await amend({ position: '사원', department: '기획' })
    await amend({ department: '운영' }, other)
    await field('직급').selectOption('과장')
    await saved()
    ;[mine, , theirs] = await kept('과장', '운영')
    assert.deepEqual([mine.actorId, mine.changes], [me.id, [moved('position', '사원', '과장')]])
    assert.equal(theirs.actorId, rival.id)
    assert.equal(theirs.changes.length, 2)

    // Nothing changed, or they saved the same value first: there is nothing of mine to save.
    const unchanged = '변경된 내용이 없어요. 수정할 항목을 확인해 주세요.'
    await openRecord()
    await button('저장', dialog).click()
    await expect(dialog.getByRole('alert')).toHaveText(unchanged)
    await amend({ position: '대리' })
    await field('직급').selectOption('대리')
    const entries = (await history()).length
    await button('저장', dialog).click()
    await expect(dialog.getByRole('alert')).toHaveText(unchanged)
    assert.equal((await history()).length, entries)
    await button('취소', dialog).click()
    await button('나가기').click()
    await expect(dialog).toHaveCount(0)

    // Losing every try says so once. A rank they changed meanwhile is filled in, never the first of the list,
    // even when the list opened without it, and the next press continues from there.
    const { etag } = await admin.get('/catalog')
    await openRecord()
    await expect(field('직급')).toBeEnabled()
    await admin.patch('/admin/catalog', { ranks: ['사원', '대리', '과장', '이사'] }, etag)
    await amend({ position: '이사' })
    await field('부서').selectOption('경영')
    const lost = await intercept(recordPath, 'PATCH', 3, conflict)
    await button('저장', dialog).click()
    await expect(button('최신 정보 보기', dialog)).toBeVisible()
    assert.equal(lost.sent.length, 3)
    await expect(field('직급')).toHaveValue('이사')
    await expect(field('부서')).toHaveValue('경영')
    await expect(field('발령 적용일')).toHaveValue(today)
    await expect(field('변경 사유')).toHaveValue('내 정정')
    await saved()
    await lost.stop()
    ;[mine] = await kept('이사', '경영')
    assert.deepEqual(mine.changes, [moved('department', '운영', '경영')])

    // A change takes effect at once, so its date is never after today where the company is. These two zones
    // are never on the same day, and at least one differs from the browser's.
    const day = (zone, offset) =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(new Date(Date.now() + offset * 864e5))
    for (const [index, zone] of ['Pacific/Kiritimati', 'Pacific/Pago_Pago'].entries()) {
      const settings = await admin.get('/admin/settings')
      await admin.patch('/admin/settings', { timeZone: zone }, settings.etag)
      await page.goto(origin + '/admin')
      await button('인사 관리').click()
      await page.getByRole('button').filter({ hasText: record.employeeNumber }).click()
      const position = ['사원', '대리'][index]
      const { etag } = await me.get(recordPath)
      const early = { position, effectiveFrom: day(zone, 1), reason: '이른 발령' }
      assert.equal(await me.patch(recordPath, early, etag, 422), 'FUTURE_EFFECTIVE_DATE')
      assert.equal((await me.get(recordPath)).etag, etag)
      await openRecord()
      await field('직급').selectOption(position)
      await field('발령 적용일').fill(day(zone, 1))
      await button('저장', dialog).click()
      await expect(field('발령 적용일')).toBeFocused()
      await expect(dialog.getByText('오늘까지의 날짜를 선택해 주세요.')).toBeVisible()
      await field('발령 적용일').fill(day(zone, 0))
      await expect(dialog.getByText('오늘까지의 날짜를 선택해 주세요.')).toHaveCount(0)
      await saved()
      ;[mine] = await history()
      assert.equal(mine.effectiveFrom, day(zone, 0))
    }
    // Putting off the joining day takes the effective date along.
    const later = day('Pacific/Pago_Pago', 9)
    await openRecord()
    await field('발령 적용일').fill('')
    await expect(field('발령 적용일')).toHaveAttribute('data-placeholder', '날짜 선택')
    await field('입사일').fill(later)
    await expect(field('발령 적용일')).toHaveValue(later)
    await expect(field('발령 적용일')).not.toHaveAttribute('data-placeholder')
    await saved()
    ;[mine] = await history()
    assert.equal(mine.effectiveFrom, later)
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}
