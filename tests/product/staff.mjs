import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { filterField } from './list-filter.mjs'
import { loginPage } from './managed-login.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const idempotent = () => ({ 'Idempotency-Key': randomUUID() })

async function submitCorrection(user) {
  const { work } = await user.get('/me/policies')
  const clock = { mode: 'fixed', location: 'office', workPolicyVersion: work.version }
  const firstKey = idempotent()
  const now = await user.get('/me/shifts/current')
  if (now.active) await user.post('/me/shifts/' + now.active.id + '/end', undefined, 200, match(now.active))
  await user.post('/me/shifts', { ...clock, workPolicyVersion: work.version + 1 }, 409)
  const [shift, duplicate] = await Promise.all([
    user.post('/me/shifts', clock, 201, firstKey),
    user.post('/me/shifts', clock, 201, firstKey),
  ])
  assert.equal(duplicate.id, shift.id)
  await user.post('/me/shifts', clock, 409)
  const url = '/me/shifts/' + shift.id
  assert.equal((await user.get('/me/shifts/current')).active.id, shift.id)
  const key = { ...match(shift), ...idempotent() }
  const finished = await user.post(url + '/end', undefined, 200, key)
  assert.equal((await user.post(url + '/end', undefined, 200, key)).endedAt, finished.endedAt)
  assert.equal((await user.get('/me/shifts/current')).active, null)
  assert.equal((await user.get('/me/shifts/current')).latestCompleted.id, shift.id)
  const body = {
    requestedStart: new Date(Date.parse(finished.startedAt) + 1).toISOString(),
    requestedEnd: finished.endedAt,
    reason: '단말기 기록 확인',
  }
  const target = url + '/correction-requests'
  await user.post(target, body, 412, match(shift))
  await user.post(target, { ...body, requestedStart: body.requestedEnd }, 422, match(finished))
  const request = await user.post(target, body, 201, match(finished))
  await user.post(target, body, 409, match(finished))
  assert.equal(request.status, 'pending')
  assert.equal((await user.get(url)).startedAt, finished.startedAt)
  return { url, request, finished, decision: '/hr/shift-corrections/' + request.id + '/decisions' }
}

// While at work only the clock-in is asked for, and the clock-out recorded meanwhile is kept.
async function startOnly(origin, keys, browser, employee, hr, names) {
  const { work } = await employee.get('/me/policies')
  const clock = { mode: 'fixed', location: 'office', workPolicyVersion: work.version }
  const latest = async () => (await employee.get('/me/shifts/current')).latestCompleted
  const until = async () => {
    const last = await latest()
    return last.effectiveEndedAt ?? last.endedAt
  }
  const decide = (id) => '/hr/shift-corrections/' + id + '/decisions'
  const alerts = async (client, id) =>
    (await client.get('/notifications')).items
      .filter((item) => item.targetId === id)
      .map(({ category, person, result }) => ({ category, person, result }))
  const asked = { category: 'attendance', person: names.employee, result: undefined }

  const closed = await latest()
  const from = await until()
  await delay(20)
  const shift = await employee.post('/me/shifts', clock)
  const ask = (id) => '/me/shifts/' + id + '/correction-requests'
  // A recorded clock-out cannot be left out, and nobody starts in the future.
  await employee.post(ask(closed.id), { requestedStart: from, reason: '퇴근 생략' }, 422, match(closed))
  const ahead = new Date(Date.now() + 60_000).toISOString()
  await employee.post(ask(shift.id), { requestedStart: ahead, reason: '앞선 시각' }, 422, match(shift))
  assert.equal(
    await employee.post(
      ask(shift.id),
      { requestedStart: shift.startedAt, reason: '그대로' },
      422,
      match(shift),
    ),
    'NO_CHANGES',
  )
  const first = await employee.post(
    ask(shift.id),
    { requestedStart: from, reason: '출근을 늦게 눌렀어요' },
    201,
    match(shift),
  )
  assert.equal(first.requestedEnd, null)
  assert.deepEqual(await alerts(hr, first.id), [asked])
  await employee.post('/me/shift-corrections/' + first.id + '/end', undefined, 409, match(first))
  await hr.post(decide(first.id), { decision: 'approve' }, 200, match(first))
  assert.deepEqual(await alerts(employee, first.id), [
    { category: 'attendance', person: names.hr, result: 'approved' },
  ])
  // HR still reads its own notice as the request it was.
  assert.deepEqual(await alerts(hr, first.id), [asked])
  const { active } = await employee.get('/me/shifts/current')
  assert.equal(active.id, shift.id)
  assert.equal(active.effectiveStartedAt, from)
  assert.equal(active.startedAt, shift.startedAt)
  assert.equal(active.effectiveEndedAt ?? active.endedAt, null)
  const ended = await employee.post('/me/shifts/' + shift.id + '/end', undefined, 200, match(active))
  assert.equal(ended.effectiveStartedAt, from)
  assert.equal(ended.effectiveEndedAt, ended.endedAt)

  await delay(20)
  const next = await employee.post('/me/shifts', clock)
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  let second
  try {
    page.setDefaultTimeout(8000)
    await loginPage(page, origin, keys, 'yun')
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('더보기').click()
    await button('근태').click()
    await page
      .locator('.staff-list')
      .getByRole('button', { name: /근무 중/ })
      .click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('출근 시각')).toBeVisible()
    await expect(dialog.getByLabel('퇴근 시각')).toHaveCount(0)
    await dialog.getByLabel('정정 사유').fill('출근만 정정')
    // The screen edits minutes, so the exact time comes from the request it sends.
    await page.route('**/correction-requests', (route) => {
      const body = route.request().postDataJSON()
      assert.ok(!('requestedEnd' in body))
      return route.continue({ postData: { ...body, requestedStart: ended.endedAt } })
    })
    await dialog.getByRole('button', { name: '정정 요청' }).click()
    await expect(dialog).toHaveCount(0)
    const card = page.locator('.staff-request').filter({ hasText: '출근만 정정' })
    await expect(card.locator('.staff-summary').first()).toContainText(/\d\d:\d\d 출근$/)
    await expect(card.locator('.staff-proposed')).toContainText(/\d\d:\d\d 출근$/)
    second = (await employee.get('/me/shift-corrections')).items.find((item) => item.reason === '출근만 정정')
    const left = await employee.post('/me/shifts/' + next.id + '/end', undefined, 200, match(next))
    await delay(20)
    // The waiting request stands for a finished shift, so it does not hold back the next clock-in.
    const third = await employee.post('/me/shifts', clock)
    await hr.post(decide(second.id), { decision: 'approve' }, 200, match(second))
    const kept = await employee.get('/me/shifts/' + next.id)
    assert.equal(kept.effectiveStartedAt, ended.endedAt)
    assert.equal(kept.effectiveEndedAt, left.endedAt)
    const refused = await employee.post(
      ask(third.id),
      { requestedStart: left.endedAt, reason: '반려할 정정' },
      201,
      match(third),
    )
    await hr.post(decide(refused.id), { decision: 'reject', reason: '기록 확인' }, 200, match(refused))
    assert.deepEqual(await alerts(employee, refused.id), [
      { category: 'attendance', person: names.hr, result: 'rejected' },
    ])
    await employee.post('/me/shifts/' + third.id + '/end', undefined, 200, match(third))
    await button('홈').click()
    await page.getByRole('button', { name: /^알림/ }).first().click()
    const panel = page.getByRole('region', { name: '알림 목록' })
    const row = (title) => panel.locator('.msw-notification').filter({ hasText: title }).first()
    await expect(row('근태 정정 반려')).toContainText(new RegExp(names.hr + ' · \\d\\d:\\d\\d'))
    await expect(row('근태 정정 승인')).toContainText(names.hr)
  } finally {
    await page.close()
  }
}

async function upload(hr, version) {
  const form = new FormData()
  form.set('parentType', 'contractVersion')
  form.set('parentId', version.versionId)
  form.set('file', new Blob(['가상 계약 문서 ' + version.version], { type: 'text/plain' }), 'example.txt')
  let attachment = await hr.post('/attachments', form)
  for (let i = 0; attachment.state === 'quarantined' && i < 20; i++) {
    await delay(100)
    attachment = await hr.get('/attachments/' + attachment.id)
  }
  assert.equal(attachment.state, 'clean')
  return attachment.id
}

// The company starts without ranks. Only the answer is changed, so the company's own list stays.
const noRanks = (route) =>
  route.fulfill({ json: { titles: [], ranks: [], userTypes: [], version: 1, etag: '"v1"' } })

async function checkStaffForms(page, employeeNumber, title, fresh, attach) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const panel = page.getByRole('dialog')
  await page.goto(new URL('/admin', page.url()).href)
  await button('인사 관리').click()
  await page.getByRole('button').filter({ hasText: employeeNumber }).click()
  await button('계약 문서').click()
  await expect(
    page
      .locator('.staff-contract')
      .filter({ hasText: '적용 예정' })
      .getByText(title, { exact: true })
      .first(),
  ).toBeVisible()
  await expect(page.getByText('적용 예정', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('현재 적용', { exact: true }).first()).toBeVisible()
  await expect(button('이전 계약 닫기')).toBeVisible()
  await expect(page.getByText(/버전|(^|\s)v\d/)).toHaveCount(0)
  // Only the contract without a file has the pencil, and it opens with what was entered.
  await expect(button('계약 수정')).toHaveCount(1)
  await button('계약 수정').click()
  await expect(panel.getByLabel('계약 제목')).toHaveValue(fresh.title)
  await expect(panel.getByLabel('시작일')).toHaveValue(fresh.validFrom)
  await expect(panel.getByLabel('종료일 (선택)')).toHaveValue('')
  await expect(panel.getByLabel('등록 사유')).toHaveValue(fresh.reason)
  await panel.getByLabel('계약 제목').fill('')
  await button('저장').click()
  await expect(panel.getByText('계약 제목을 입력해 주세요.')).toBeVisible()
  await panel.getByLabel('계약 제목').fill('바로잡은 계약')
  await panel.getByLabel('종료일 (선택)').fill('2099-12-31')
  await button('저장').click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByText('바로잡은 계약', { exact: true })).toBeVisible()
  // A file that arrives while the form is open wins, and the form says so.
  await button('계약 수정').click()
  await panel.getByLabel('계약 제목').fill('늦은 수정')
  await attach()
  await button('저장').click()
  await expect(panel.getByText('이미 파일을 등록한 계약이에요. 최신 계약을 확인해 주세요.')).toBeVisible()
  await page.keyboard.press('Escape')
  await button('나가기').click()
  await expect(button('계약 수정')).toHaveCount(0)
  await expect(page.getByText('바로잡은 계약', { exact: true })).toBeVisible()
  await button('인사 정보').click()
  await button('재직 정보 변경').click()
  // The saved rank is second in the list and must stay selected once the list arrives.
  await expect(panel.getByRole('combobox', { name: '직급' })).toBeEnabled()
  await expect(panel.getByRole('combobox', { name: '직급' })).toHaveValue(/^검토 /)
  await panel.getByRole('combobox', { name: '직급' }).selectOption('신규 담당자')
  // Never prefilled: an unnoticed default would be recorded as the appointment date.
  await expect(panel.getByLabel('발령 적용일')).toHaveValue('')
  await expect(panel.getByLabel('퇴사일 (선택)')).toHaveValue('')
  await panel.getByLabel('발령 적용일').fill('2000-01-01')
  await panel.getByLabel('변경 사유').fill('발령일 검증')
  await button('저장').click()
  await expect(panel.getByLabel('발령 적용일')).toBeFocused()
  await expect(panel.getByLabel('발령 적용일')).toHaveAttribute('aria-invalid', 'true')
  await expect(panel.getByText('발령 적용일은 입사일부터 퇴사일 사이로 선택해 주세요.')).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await expect(panel.getByLabel('직급')).toHaveValue('신규 담당자')
  await page.keyboard.press('Escape')
  await button('나가기').click()
  await page.getByRole('button').filter({ hasText: '박솔' }).click()
  await page.route('**/v1/catalog', (route) => route.abort(), { times: 1 })
  await button('정보 등록').click()
  await expect(panel.getByText('직급 목록을 불러오지 못했어요.')).toBeVisible()
  await expect(panel.getByRole('combobox', { name: '직급' })).toBeDisabled()
  await expect(panel.getByRole('button', { name: '등록', exact: true })).toBeDisabled()
  // The number is given by the company, so nobody is asked for it.
  await expect(panel.getByLabel('사번')).toHaveCount(0)
  await expect(panel.getByLabel('입사일')).not.toHaveValue('')
  await panel.getByLabel('입사일').fill('2025-05-08')
  await panel.getByRole('button', { name: '다시 시도' }).click()
  await expect(panel.getByRole('combobox', { name: '직급' })).toBeEnabled()
  await expect(panel.getByLabel('입사일')).toHaveValue('2025-05-08')
  // Empty fields are all marked at once on save, without the browser's own validation bubble.
  await panel.getByRole('button', { name: '등록', exact: true }).click()
  await expect(panel.getByRole('combobox', { name: '직급' })).toHaveAttribute('aria-invalid', 'true')
  await expect(panel.getByText('직급을 선택해 주세요.')).toBeVisible()
  await expect(panel.getByLabel('등록 사유')).toHaveCount(0)
  await expect(panel.getByLabel('입사일')).not.toHaveAttribute('aria-invalid', 'true')
  await panel.getByLabel('부서').selectOption('디자인팀')
  await panel.getByRole('combobox', { name: '직급' }).selectOption('디자이너')
  await expect(panel.getByText('직급을 선택해 주세요.')).toHaveCount(0)
  await panel.getByLabel('입사일').fill('')
  await panel.getByRole('button', { name: '등록', exact: true }).click()
  await expect(panel.getByText('입사일을 선택해 주세요.')).toBeVisible()
  await expect(panel.getByLabel('입사일')).toBeFocused()
  await expect(panel.getByLabel('직급')).toHaveValue('디자이너')
  await page.keyboard.press('Escape')
  await button('나가기').click()
  // An administrator goes straight to the rank list. What was entered is not dropped without asking.
  await page.route('**/v1/catalog', noRanks)
  await button('정보 등록').click()
  await expect(panel.getByText('회사에 등록된 직급이 없어요.', { exact: true })).toBeVisible()
  await panel.getByLabel('입사일').fill('2025-05-08')
  await button('직급 등록').click()
  await button('계속 작성').click()
  await expect(panel.getByLabel('입사일')).toHaveValue('2025-05-08')
  await button('직급 등록').click()
  await button('나가기').click()
  await expect(page.getByRole('heading', { name: '직책·직급·유형' })).toBeVisible()
  await expect(button('직급')).toHaveAttribute('aria-pressed', 'true')
}

export async function staffTest(origin, keys, browser) {
  const hr = api(origin),
    employee = api(origin)
  await hr.login('min', keys.min, 'sand')
  await employee.login('yun', keys.yun, 'sand')
  const people = (await hr.get('/admin/members')).items
  const sol = people.find((m) => m.email === 'sol@sand.mingle.test')
  const yun = people.find((m) => m.email === 'yun@sand.mingle.test')
  const setRole = '/admin/members/' + sol.id
  const initial = await hr.patch(
    setRole,
    { roles: { ...sol.roles, hrAll: false, hrTeamIds: ['design'] } },
    sol.etag,
  )
  try {
    const restricted = api(origin)
    await restricted.login('sol', keys.sol, 'sand')
    await restricted.get('/admin/overview', 403)
    const hrPage = await browser.newPage()
    try {
      await loginPage(hrPage, origin, keys, 'sol')
      const button = (name) => hrPage.getByRole('button', { name, exact: true })
      await expect(button('인사 관리')).toHaveCount(0)
      await button('개인 설정').click()
      const opened = hrPage.context().waitForEvent('page')
      await button('관리자 시스템').click()
      const people = await opened
      // The right to people records opens that one menu and nothing about the company.
      await expect(people.getByRole('heading', { name: '담당 조직 인사' })).toBeVisible()
      await expect(people).toHaveURL(origin + '/admin')
      await expect(people.getByRole('button', { name: '인사 관리', exact: true })).toBeVisible()
      for (const name of ['관리 홈', '회사 설정', '조직 관리', '근태 설정', '결재 설정', '보안'])
        await expect(people.getByRole('button', { name, exact: true })).toHaveCount(0)
      // Nor can this person fill an empty rank list, so the form only says whom to ask.
      await people.route('**/v1/catalog', noRanks)
      await people.locator('.staff-person-list button').filter({ hasText: '박솔' }).click()
      await people.getByRole('button', { name: '정보 등록', exact: true }).click()
      await expect(
        people.getByText('회사에 등록된 직급이 없어요. 관리자에게 직급 등록을 요청해 주세요.'),
      ).toBeVisible()
      await expect(people.getByRole('button', { name: '직급 등록', exact: true })).toHaveCount(0)
      await people.close()
      // An administrator without that right sees no people menu, even through a correction link.
      const settingsOnly = await browser.newPage()
      try {
        await settingsOnly.route('**/v1/me', async (route) => {
          const response = await route.fetch()
          const json = await response.json()
          if (json.menus) json.menus = json.menus.filter((menu) => menu !== 'hr')
          await route.fulfill({ response, json })
        })
        await loginPage(settingsOnly, origin, keys, 'min')
        await settingsOnly.goto(origin + '/admin#correction=linked-request')
        const menu = (name) => settingsOnly.getByRole('button', { name, exact: true })
        await expect(settingsOnly.getByRole('heading', { name: '관리 홈' })).toBeVisible()
        await expect(menu('조직 관리')).toBeVisible()
        await expect(menu('인사 관리')).toHaveCount(0)
      } finally {
        await settingsOnly.close()
      }
    } finally {
      await hrPage.close()
    }
    const { url, request, finished, decision } = await submitCorrection(employee)
    await hr.get(url, 404)
    await employee.get('/hr/shift-corrections', 403)
    assert.ok(!(await restricted.get('/hr/shift-corrections')).items.some((item) => item.id === request.id))
    await restricted.post(decision, { decision: 'approve' }, 403, match(request))
    const context = await browser.newContext()
    let page = await context.newPage()
    try {
      page.setDefaultTimeout(8000)
      await loginPage(page, origin, keys, 'min')
      const btn = (name) => page.getByRole('button', { name, exact: true })
      await btn('알림').click()
      const panel = page.getByRole('region', { name: '알림 목록' })
      await panel.getByLabel('알림 종류').selectOption('correction')
      await panel
        .getByRole('button', { name: /알림만 읽음 처리/ })
        .first()
        .click()
      await expect(panel.locator('.msw-notice-row').first()).toHaveAttribute('data-read', 'true')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await panel.locator('.msw-notification').first().click()
      const opened = page.context().waitForEvent('page')
      await btn('인사 관리 보기').click()
      const app = page
      page = await opened
      page.setDefaultTimeout(8000)
      await expect(app).toHaveURL(origin + '/app')
      await expect(page).toHaveURL(origin + '/admin')
      await expect(filterField(page, '근태 정정 처리 상태')).toHaveText('알림에서 연 요청')
      await expect(page.locator('.staff-request')).toHaveCount(1)
      await expect(page.locator('.staff-request')).toContainText('단말기 기록 확인')
      const person = page.getByRole('searchbox', { name: '구성원 검색' })
      await person.fill('없는 이름')
      await expect(page.getByText('검색 결과가 없어요')).toBeVisible()
      await person.fill('')
      await expect(page.locator('.staff-request')).toHaveCount(1)
      await btn('반려').click()
      await page.getByRole('dialog').locator('textarea, input[name=reason]').first().fill('재확인')
      await page.keyboard.press('Escape')
      await btn('계속 작성').click()
      await expect(page.getByRole('dialog').locator('textarea, input[name=reason]').first()).toHaveValue(
        '재확인',
      )
    } finally {
      await context.close()
    }
    const phone = await browser.newPage({ viewport: { width: 390, height: 680 } })
    try {
      phone.setDefaultTimeout(8000)
      await loginPage(phone, origin, keys, 'yun')
      const button = (name) => phone.getByRole('button', { name, exact: true })
      await button('더보기').click()
      await button('근태').click()
      const card = phone.locator('.staff-request').filter({ hasText: '단말기 기록 확인' }).first()
      await expect(card).toContainText('검토 대기')
      // Approval by HR should update both the request and the original shift without a reload.
      const result = await hr.post(decision, { decision: 'approve' }, 200, match(request))
      assert.equal(result.status, 'approved')
      await expect(card).toContainText('승인', { timeout: 10000 })
      await expect(phone.getByText(/^원본 ·/).first()).toBeVisible()
      await button('내 휴가').click()
      const refreshed = phone.waitForResponse((r) => r.url().includes('/me/shift-corrections') && r.ok())
      await button('내 근무').click()
      await refreshed
      await button('추가 근무 기록').click()
      // Reproduce a time-window rejection at any hour without actually recording another shift.
      await phone.route('**/v1/me/shifts', (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({ status: 422, json: { code: 'FLEX_WINDOW', requestId: randomUUID() } })
          : route.continue(),
      )
      await button('출근하기').click()
      const warning = phone.getByText(/근무 기록을 저장하지 못했어요.*유연근무/)
      await expect(warning).toBeInViewport({ ratio: 1 })
      await expect(phone.locator(':focus')).toContainText('근무 기록을 저장하지 못했어요.')
      // After a lost response, dropping the unsaved record is named apart from sending it again.
      await phone.unroute('**/v1/me/shifts')
      await phone.route('**/v1/me/shifts', (route) =>
        route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue(),
      )
      await button('출근하기').click()
      await button('다시 확인').click()
      await expect(button('다시 기록')).toBeVisible()
      await button('최신 정보 보기').click()
      await expect(button('다시 기록')).toHaveCount(0)
      await expect(button('출근하기')).toBeVisible()
    } finally {
      await phone.close()
    }
    await hr.post(decision, { decision: 'approve' }, 412, match(request))
    const updated = await employee.get(url)
    assert.equal(updated.startedAt, finished.startedAt)
    assert.equal(updated.endedAt, finished.endedAt)
    assert.equal(updated.effectiveStartedAt, request.requestedStart)
    assert.equal(updated.version, finished.version + 1)
    assert.ok(
      (await employee.get('/me/shift-corrections')).items.some(
        (item) => item.id === request.id && item.status === 'approved',
      ),
    )
    const work = (await employee.get('/me/policies')).work
    const open = await employee.post('/me/shifts', {
      mode: 'fixed',
      location: 'office',
      workPolicyVersion: work.version,
    })
    const current = await employee.get('/me/shifts/current')
    const pathOpen = '/me/shifts/' + open.id
    const stale = await employee.post(
      pathOpen + '/correction-requests',
      {
        requestedStart: open.startedAt,
        requestedEnd: current.serverTime,
        reason: '퇴근 입력 누락',
      },
      201,
      match(open),
    )
    const ended = await employee.post(pathOpen + '/end', undefined, 200, match(open))
    const stalePath = '/hr/shift-corrections/' + stale.id + '/decisions'
    await hr.post(stalePath, { decision: 'approve' }, 409, match(stale))
    await hr.post(stalePath, { decision: 'reject', reason: '신청 이후 퇴근 기록 확인' }, 200, match(stale))
    assert.equal((await employee.get(pathOpen)).endedAt, ended.endedAt)
    await employee.post(
      pathOpen + '/correction-requests',
      {
        requestedStart: finished.startedAt,
        requestedEnd: ended.endedAt,
        reason: '다른 근무와 겹치는 요청',
      },
      409,
      match(ended),
    )
    const my = await submitCorrection(hr)
    await hr.post(my.decision, { decision: 'approve' }, 403, match(my.request))
    const rejected = await restricted.post(
      my.decision,
      { decision: 'reject', reason: '원본 일치' },
      200,
      match(my.request),
    )
    assert.equal(rejected.status, 'rejected')
    assert.equal((await hr.get(my.url)).version, my.finished.version)
    await startOnly(origin, keys, browser, employee, hr, {
      employee: yun.displayName,
      hr: people.find((m) => m.email === 'min@sand.mingle.test').displayName,
    })

    const records = '/hr/records'
    const suffix = randomUUID().slice(0, 8)
    const choices = await hr.get('/catalog')
    await hr.patch(
      '/admin/catalog',
      { ranks: ['담당', '검토 ' + suffix, '신규 담당자', '디자이너'] },
      choices.etag,
    )
    const member = records + '/' + yun.id
    const body = {
      memberId: yun.id,
      employeeNumber: 'T-' + suffix,
      department: '제품',
      position: '담당',
      joinedOn: '2023-03-06',
      endedOn: null,
      reason: '신규 인사 등록',
    }
    await employee.get(records, 403)
    assert.equal(await hr.post(records, { ...body, position: '미등록 직급' }, 422), 'INVALID_RANK')
    const created =
      (await hr.get(records)).items.find((item) => item.memberId === yun.id) ?? (await hr.post(records, body))
    await hr.post(records, body, 409)
    assert.equal(
      await hr.post(records, { ...body, memberId: sol.id, employeeNumber: created.employeeNumber }, 409),
      'EMPLOYEE_NUMBER_TAKEN',
    )
    await restricted.get(member, 403)
    await restricted.get(member + '/leave-requests', 403)
    await restricted.post(
      member + '/leave-requests/' + randomUUID() + '/cancel',
      { reason: '담당 범위 밖' },
      403,
      { 'If-Match': '"v1"' },
    )
    assert.ok(!(await restricted.get(records)).items.some((item) => item.memberId === yun.id))
    const edit = { position: '검토 ' + suffix, effectiveFrom: '2024-01-01', reason: '업무 변경' }
    assert.equal(
      await hr.patch(member, { ...edit, effectiveFrom: '2000-01-01' }, created.etag, 422),
      'INVALID_EFFECTIVE_DATE',
    )
    assert.equal(
      await hr.patch(member, { ...edit, endedOn: '2023-12-31' }, created.etag, 422),
      'INVALID_EFFECTIVE_DATE',
    )
    assert.equal(
      await hr.patch(member, { ...edit, effectiveFrom: '2099-01-01' }, created.etag, 422),
      'FUTURE_EFFECTIVE_DATE',
    )
    assert.equal((await hr.get(member)).etag, created.etag)
    const changed = await hr.patch(member, edit, created.etag)
    assert.equal(changed.position, edit.position)
    await hr.patch(member, edit, created.etag, 412)
    const log = (await hr.get(member + '/history')).items[0]
    assert.equal(log.changes.find((c) => c.field === 'position').before, created.position)
    assert.equal(log.effectiveFrom, edit.effectiveFrom)
    const input = { title: '계약 ' + suffix, validFrom: '2023-03-06', validTo: null, reason: '계약 등록' }
    const key = idempotent()
    const pending = await hr.post(member + '/contracts', input, 201, key)
    const path = '/hr/contracts/' + pending.id + '/versions'
    assert.equal(pending.status, 'pendingFile')
    assert.equal(pending.actorId, people.find((person) => person.email === 'min@sand.mingle.test').id)
    assert.ok(Number.isFinite(Date.parse(pending.createdAt)))
    await hr.post(path, input, 409, match(pending))
    await restricted.get(path, 403)
    const contract = '/hr/contracts/' + pending.id
    const fixed = { ...input, title: '고친 계약 ' + suffix, validTo: '2099-12-31' }
    await restricted.patch(contract, fixed, pending.etag, 403)
    await employee.patch(contract, fixed, pending.etag, 403)
    const outsider = api(origin)
    await outsider.login('jin', keys.jin, 'moon')
    await outsider.patch(contract, fixed, pending.etag, 403)
    await hr.patch('/hr/contracts/' + randomUUID(), fixed, pending.etag, 404)
    assert.equal(
      await hr.patch(contract, { ...fixed, validTo: '2023-03-05' }, pending.etag, 422),
      'INVALID_DATES',
    )
    assert.equal(await hr.patch(contract, input, pending.etag, 422), 'NO_CHANGES')
    assert.deepEqual((await hr.get(path)).items, [pending])
    const corrected = await hr.patch(contract, fixed, pending.etag)
    assert.deepEqual(corrected, { ...pending, ...fixed, etag: corrected.etag })
    // Someone who opened the form earlier does not overwrite this, nor do two people saving at once.
    await hr.patch(contract, input, pending.etag, 412)
    const both = await Promise.allSettled(
      ['가', '나'].map((name) => hr.patch(contract, { ...input, title: name }, corrected.etag)),
    )
    assert.deepEqual(both.map((result) => result.status).sort(), ['fulfilled', 'rejected'])
    const kept = (await hr.get(path)).items[0]
    const restored = await hr.patch(contract, input, kept.etag)
    const file = await upload(hr, restored)
    assert.equal(await hr.patch(contract, fixed, restored.etag, 409), 'CONTRACT_CLOSED')
    const active = (await hr.get(path)).items[0]
    assert.equal(active.status, 'active')
    assert.equal(active.attachmentId, file)
    assert.notEqual(active.etag, pending.etag)
    await hr.post(path, input, 412, match(pending))
    const next = await hr.post(path, { ...input, reason: '개정 문서 등록' }, 201, match(active))
    assert.equal(next.version, 2)
    assert.equal(next.status, 'pendingFile')
    assert.equal((await hr.get(path)).items[1].status, 'active')
    await restricted.get('/attachments/' + file, 403)
    const invalid = new FormData()
    invalid.set('parentType', 'contractVersion')
    invalid.set('parentId', next.versionId)
    invalid.set(
      'file',
      new Blob(['EICAR-STANDARD-ANTIVIRUS-TEST-FILE'], { type: 'text/plain' }),
      'invalid.csv',
    )
    const blocked = await hr.post('/attachments', invalid)
    assert.equal(blocked.state, 'rejected')
    await hr.get('/attachments/' + blocked.id + '/content', 409)
    assert.deepEqual(
      (await hr.get(path)).items.map((item) => item.status),
      ['pendingFile', 'active'],
    )
    const second = await upload(hr, next)
    const history = (await hr.get(path)).items
    assert.equal(history[0].attachmentId, second)
    assert.equal(history[1].attachmentId, file)
    assert.equal(history[1].actorId, pending.actorId)
    assert.equal(history[1].createdAt, pending.createdAt)
    assert.equal((await hr.get('/attachments/' + file + '/content')).toString(), '가상 계약 문서 1')
    assert.equal(history[1].status, 'superseded')
    const future = await hr.post(path, { ...input, validFrom: '2099-01-01' }, 201, match(history[0]))
    await upload(hr, future)
    const scheduled = (await hr.get(path)).items
    assert.deepEqual(
      scheduled.map((row) => row.status),
      ['scheduled', 'active', 'superseded'],
    )
    assert.equal(scheduled[1].attachmentId, second)
    assert.equal(scheduled[1].etag, history[0].etag)
    assert.equal(await hr.patch(contract, fixed, scheduled[0].etag, 409), 'CONTRACT_CLOSED')
    assert.deepEqual((await hr.get(path)).items, scheduled)
    const fresh = await hr.post(member + '/contracts', { ...input, title: '파일 없는 계약' }, 201)
    const forms = await browser.newPage()
    try {
      forms.setDefaultTimeout(8000)
      await loginPage(forms, origin, keys, 'min')
      await checkStaffForms(forms, created.employeeNumber, input.title, fresh, () => upload(hr, fresh))
    } finally {
      await forms.close()
    }
    assert.equal((await hr.post(member + '/contracts', input, 201, key)).versionId, pending.versionId)
  } finally {
    await hr.patch(setRole, { roles: sol.roles }, initial.etag)
  }
}
