import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const timeZone = 'Asia/Seoul'

// Each case opens an editor, lets a colleague save first and then presses save.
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
  // Errors and the other person's value sit inside the label, so match only how it begins.
  const field = (label) => dialog.getByLabel(new RegExp('^\\s*' + RegExp.escape(label)))
  const notice = dialog.locator('.edit-notice')
  const notes = dialog.locator('.edit-saved').filter({ visible: true })
  const toast = (text) => expect(page.locator('.mg-toast').filter({ hasText: text })).toBeVisible()
  const change = async (path, body, client = other) => client.patch(path, body, (await client.get(path)).etag)
  const year = new Date().getFullYear()
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date())
  const at = (time) => new Date(`${today}T${time}:00+09:00`).toISOString()
  async function stopped(text, ...values) {
    await expect(notice).toHaveText(text)
    await expect(notes).toHaveText(values)
    await expect(dialog.locator('[data-conflict]').filter({ visible: true })).toHaveCount(values.length)
    // Every dialog shows the other value in the notice's colour, whatever its own small-text rule says.
    const color = await notice.locator('span').evaluate((node) => getComputedStyle(node).color)
    for (const note of await notes.all()) await expect(note).toHaveCSS('color', color)
    await expect(button('다시 저장', dialog)).toBeEnabled()
  }
  async function saved(name = '저장') {
    await button(name, dialog).click()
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
      const { description } = await me.get(taskPath)
      await expect(async () => {
        if (await dialog.count()) await button('취소', dialog).click()
        await button(title).click()
        await expect(field('설명 (선택)')).toHaveValue(description, { timeout: 500 })
      }).toPass({ timeout: 10_000 })
    }

    // Different fields: one press saves both edits and says whose change came along.
    await open()
    await change(taskPath, { status: 'doing', description: '상대 설명' })
    await field('마감일').fill(`${year}-12-15`)
    await saved()
    await toast('이윤서님이 바꾼 내용과 합쳐 저장했어요.')
    let row = await me.get(taskPath)
    assert.deepEqual([row.status, row.description, row.dueOn], ['doing', '상대 설명', `${year}-12-15`])
    assert.deepEqual(row.updatedBy, me.actor)

    // The same field: nothing is saved until I press again, and then only my own edit is sent.
    await open()
    row = await change(taskPath, { dueOn: `${year}-12-18`, title: '견적 정리 2차' })
    await field('마감일').fill(`${year}-12-20`)
    await button('저장', dialog).click()
    await stopped('이윤서님이 먼저 수정했어요. 마감일을 확인해 주세요.', '이윤서님이 저장한 값 · 12월 18일')
    await expect(field('마감일')).toHaveValue(`${year}-12-20`)
    await expect(field('마감일')).toHaveAccessibleDescription('이윤서님이 저장한 값 · 12월 18일')
    await expect(field('업무 제목')).toHaveValue('견적 정리 2차')
    assert.deepEqual(await me.get(taskPath), row)
    await saved('다시 저장')
    row = await me.get(taskPath)
    assert.deepEqual([row.title, row.dueOn], ['견적 정리 2차', `${year}-12-20`])

    // Several saves came first: one name would credit the wrong person. After a stop only newer saves count.
    await open('견적 정리 2차')
    await change(taskPath, { dueOn: `${year}-12-22` }, rival)
    await change(taskPath, { description: '이어서 저장' })
    await field('마감일').fill(`${year}-12-25`)
    await button('저장', dialog).click()
    await stopped('다른 사람이 먼저 수정했어요. 마감일을 확인해 주세요.', '먼저 저장된 값 · 12월 22일')
    await change(taskPath, { dueOn: `${year}-12-23` }, rival)
    await button('다시 저장', dialog).click()
    await stopped('한결님이 먼저 수정했어요. 마감일을 확인해 주세요.', '한결님이 저장한 값 · 12월 23일')
    await saved('다시 저장')
    // The second save comes while mine is being merged.
    await open('견적 정리 2차')
    await change(taskPath, { status: 'todo' })
    await field('마감일').fill(`${year}-12-26`)
    let watch = await intercept(taskPath, 'PATCH', 2, async (route, nth) => {
      if (nth === 2) await change(taskPath, { description: '합치는 사이 저장' }, rival)
      await route.continue()
    })
    await saved()
    await watch.stop()
    assert.equal(watch.sent.length, 3)
    await toast('다른 사람이 바꾼 내용과 합쳐 저장했어요.')
    row = await me.get(taskPath)
    assert.deepEqual([row.status, row.description, row.dueOn], ['todo', '합치는 사이 저장', `${year}-12-26`])

    // Two or more fields. A field no one else touched still merges, and leaving asks first.
    await open('견적 정리 2차')
    await change(taskPath, { title: '상대 제목', status: 'done' })
    await field('업무 제목').fill('내 제목')
    await field('상태').selectOption('doing')
    await field('설명 (선택)').fill('내 설명')
    await button('저장', dialog).click()
    await stopped(
      '이윤서님이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
      '이윤서님이 저장한 값 · 상대 제목',
      '이윤서님이 저장한 값 · 완료',
    )
    await button('취소', dialog).click()
    await button('계속 작성').click()
    await expect(field('업무 제목')).toHaveValue('내 제목')
    // Someone saves again while I am looking: the comparison starts over from what I saw.
    await change(taskPath, { title: '상대 제목 2' })
    await button('다시 저장', dialog).click()
    await stopped(
      '이윤서님이 먼저 수정했어요. 업무 제목을 확인해 주세요.',
      '이윤서님이 저장한 값 · 상대 제목 2',
    )
    await saved('다시 저장')
    row = await me.get(taskPath)
    assert.deepEqual([row.title, row.status, row.description], ['내 제목', 'doing', '내 설명'])

    // A server of the previous version leaves no name. Another field alone still merges.
    const unnamed = (title) =>
      fixture(origin, (db) =>
        db.query('UPDATE tasks SET title=$3,version=version+1 WHERE tenant_id=$1 AND id=$2', [
          admin.tenantId,
          task.id,
          title,
        ]),
      )
    await open('내 제목')
    await unnamed('이름 없는 수정')
    await field('업무 제목').fill('최종 제목')
    await button('저장', dialog).click()
    await stopped(
      '다른 사람이 먼저 수정했어요. 업무 제목을 확인해 주세요.',
      '먼저 저장된 값 · 이름 없는 수정',
    )
    await saved('다시 저장')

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
    await button('저장', dialog).click()
    await stopped('이윤서님이 먼저 수정했어요. 마감일을 확인해 주세요.', '이윤서님이 저장한 값 · 12월 27일')
    const assignee = field('담당자').locator('option:checked')
    await expect(assignee).toHaveText('이전 구성원')
    for (const [shown, team] of [
      [newcomer, '새 팀 1'],
      ['이전 구성원', '새 팀 2'],
    ]) {
      listed = shown === newcomer
      await admin.post('/admin/teams', { name: team })
      await expect(assignee).toHaveText(shown)
      await expect(field('담당자')).toHaveValue(late.id)
    }
    await saved('다시 저장')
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
    await expect(notice).toHaveCount(0)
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
    await toast('한결님이 바꾼 내용과 합쳐 저장했어요.')

    // Team schedule: start and end move together, and cancelling a changed event asks again.
    const event = await me.post(`/teams/${product.id}/events`, {
      title: '주간 회의',
      startsAt: at('10:00'),
      endsAt: at('11:00'),
      timeZone,
    })
    const eventPath = '/events/' + event.id
    const openEvent = async (title) => {
      await page.getByRole('button', { name: new RegExp('일정 · .*' + title) }).click()
      await button('일정 수정', dialog).click()
    }
    await button('캘린더').click()
    await openEvent('주간 회의')
    await change(eventPath, { startsAt: at('09:30'), timeZone: 'Asia/Tokyo' })
    await field('종료').fill(`${today}T11:30`)
    await button('저장', dialog).click()
    const short = `${Number(today.slice(5, 7))}월 ${Number(today.slice(8))}일`
    await stopped(
      '이윤서님이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
      `이윤서님이 저장한 값 · ${short} 09:30`,
      `이윤서님이 저장한 값 · ${short} 11:00`,
    )
    await saved('다시 저장')
    row = await me.get(eventPath)
    assert.deepEqual([row.startsAt, row.endsAt, row.timeZone], [at('10:00'), at('11:30'), 'Asia/Tokyo'])
    await openEvent('주간 회의')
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
    await change(meetingPath, { location: '2층', startsAt: at('13:00') })
    await field('제목').fill('현장 점검')
    watch = await intercept(meetingPath, 'PATCH', 0)
    await saved()
    await watch.stop()
    await toast('이윤서님이 바꾼 내용과 합쳐 저장했어요.')
    assert.deepEqual(
      watch.sent.map(({ body }) => body),
      [{ title: '현장 점검' }, { title: '현장 점검' }],
    )
    row = await me.get(meetingPath)
    assert.deepEqual([row.title, row.location, row.startsAt], ['현장 점검', '2층', at('13:00')])

    // A wider audience never receives my edit before I have seen it.
    await openMeeting('현장 점검')
    row = await change(meetingPath, { audienceTeamIds: [product.id, design.id] })
    await field('장소').fill('3층')
    await button('저장', dialog).click()
    await stopped('이윤서님이 공개 대상을 수정했어요. 확인한 뒤 다시 저장해 주세요.', '바꾸기 전 값 · 제품팀')
    assert.deepEqual(await me.get(meetingPath), row)
    await expect(dialog.getByRole('checkbox', { name: '디자인팀' })).toBeChecked()
    watch = await intercept(meetingPath, 'PATCH', 0)
    await saved('다시 저장')
    await watch.stop()
    assert.deepEqual(watch.sent[0].body, { location: '3층' })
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

    // The company moves to another time zone. A schedule keeps its moment until someone edits the time.
    const newYork = 'America/New_York'
    const moveCompany = async (next, label) => {
      const { etag } = await admin.get('/admin/settings')
      await admin.patch('/admin/settings', { timeZone: next }, etag)
      // The open page notices at its next session check, with the editor still open.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await expect(page.getByText(label).first()).toBeAttached()
    }
    const wall = (iso, zone) =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).format(
        new Date(iso),
      )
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
    await moveCompany(newYork, '미 동부 시간')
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
    await moveCompany(timeZone, '서울 시간')
    await field('종료 시간').fill('06:00')
    await saved()
    row = await me.get(callPath)
    assert.deepEqual([row.startsAt, row.timeZone], [call.startsAt, timeZone])
    assert.equal(wall(row.endsAt, newYork), `${today} 06:00`)

    // HR records never merge by themselves: whatever the other person changed is marked first.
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
        await button('정보 변경').click()
        await expect(field('부서')).toHaveValue(department, { timeout: 500 })
      }).toPass({ timeout: 10_000 })
      await field('발령 적용일').fill(today)
      await field('변경 사유').fill('내 정정')
    }
    // The department is chosen from the company's teams.
    for (const name of ['제품', '경영']) await admin.post('/admin/teams', { name })
    await page.reload()
    await button('인사 관리').click()
    await page.getByRole('button').filter({ hasText: record.employeeNumber }).click()
    const kept = async (position, department) => {
      const { items } = await me.get(recordPath + '/history')
      row = await me.get(recordPath)
      assert.deepEqual([row.position, row.department], [position, department])
      return items[0]
    }

    // Different fields: my own value stays, theirs is filled in and nothing is saved until I press again.
    await openRecord()
    row = await amend({ department: '영업' })
    await field('직급').selectOption('대리')
    await button('저장', dialog).click()
    await stopped('한결님이 부서를 수정했어요. 확인한 뒤 다시 저장해 주세요.', '바꾸기 전 값 · 제품')
    await expect(field('부서')).toHaveValue('영업')
    await expect(field('부서')).toHaveAccessibleDescription('바꾸기 전 값 · 제품')
    await expect(field('직급')).toHaveValue('대리')
    await expect(field('발령 적용일')).toHaveValue(today)
    await expect(field('변경 사유')).toHaveValue('내 정정')
    await expect(button('최신 정보 보기', dialog)).toHaveCount(0)
    assert.equal((await me.get(recordPath)).version, row.version)
    await saved('다시 저장')
    // The history credits me with my own change only.
    const entry = await kept('대리', '영업')
    assert.equal(entry.actorId, me.id)
    assert.deepEqual(entry.changes, [{ field: 'position', before: '사원', after: '대리' }])

    // The same field and another one, then a newer change while I look at them.
    await openRecord()
    await amend({ position: '사원', department: '기획' })
    await field('직급').selectOption('과장')
    await button('저장', dialog).click()
    await stopped(
      '한결님이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
      '바꾸기 전 값 · 영업',
      '한결님이 저장한 값 · 사원',
    )
    await amend({ department: '운영' })
    await button('다시 저장', dialog).click()
    await stopped('한결님이 부서를 수정했어요. 확인한 뒤 다시 저장해 주세요.', '바꾸기 전 값 · 기획')
    await expect(field('직급')).toHaveValue('과장')
    await saved('다시 저장')
    await kept('과장', '운영')

    // Saved twice: nobody is named.
    await openRecord()
    await amend({ position: '사원' })
    await amend({ department: '제품' }, me)
    await field('직급').selectOption('대리')
    await button('저장', dialog).click()
    await stopped(
      '다른 사람이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
      '바꾸기 전 값 · 운영',
      '먼저 저장된 값 · 사원',
    )
    await saved('다시 저장')
    await kept('대리', '제품')

    // Saved again while the editor reads the latest: still two saves, so still nobody is named.
    await openRecord()
    await amend({ position: '사원' })
    await page.route(
      '**' + recordPath + '/history*',
      async (route) => {
        await amend({ department: '운영' }, me)
        await route.continue()
      },
      { times: 1 },
    )
    await field('직급').selectOption('과장')
    await button('저장', dialog).click()
    await stopped(
      '다른 사람이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
      '바꾸기 전 값 · 제품',
      '먼저 저장된 값 · 사원',
    )
    await field('부서').selectOption('제품')
    await field('직급').selectOption('대리')
    await saved('다시 저장')
    await kept('대리', '제품')

    // The same value is shown as theirs too, and leaves nothing of mine to save.
    await openRecord()
    await amend({ position: '과장' })
    await field('직급').selectOption('과장')
    await button('저장', dialog).click()
    await stopped('한결님이 직급을 수정했어요. 확인한 뒤 다시 저장해 주세요.', '바꾸기 전 값 · 대리')
    await button('다시 저장', dialog).click()
    await expect(dialog.getByRole('alert')).toHaveText('변경된 내용이 없어요. 수정할 항목을 확인해 주세요.')
    await button('취소', dialog).click()
    await button('나가기').click()
    await expect(dialog).toHaveCount(0)

    // Changed and put back: there is nothing to look at, so my edit goes through.
    await openRecord()
    await amend({ department: '영업' })
    await amend({ department: '제품' })
    await field('직급').selectOption('사원')
    await saved()
    await kept('사원', '제품')

    // Losing every try says so once. The next press continues from the newest version.
    await openRecord()
    await field('직급').selectOption('대리')
    const lost = await intercept(recordPath, 'PATCH', 3, conflict)
    await button('저장', dialog).click()
    await expect(button('최신 정보 보기', dialog)).toBeVisible()
    await expect(notice).toHaveCount(0)
    assert.equal(lost.sent.length, 3)
    await expect(field('직급')).toHaveValue('대리')
    await saved()
    await lost.stop()
    await kept('대리', '제품')

    // A rank only they changed is filled in, never the first of the list, even when the list opened without it.
    const { etag } = await admin.get('/catalog')
    await openRecord()
    await expect(field('직급')).toBeEnabled()
    await expect(field('직급')).toHaveValue('대리')
    await admin.patch('/admin/catalog', { ranks: ['사원', '대리', '과장', '이사'] }, etag)
    await amend({ position: '과장' })
    await field('부서').selectOption('경영')
    await button('저장', dialog).click()
    await stopped('한결님이 직급을 수정했어요. 확인한 뒤 다시 저장해 주세요.', '바꾸기 전 값 · 대리')
    await expect(field('직급')).toHaveValue('과장')
    await amend({ position: '이사' })
    await button('다시 저장', dialog).click()
    await stopped('한결님이 직급을 수정했어요. 확인한 뒤 다시 저장해 주세요.', '바꾸기 전 값 · 과장')
    await expect(field('직급')).toHaveValue('이사')
    await saved('다시 저장')
    await kept('이사', '경영')
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}
