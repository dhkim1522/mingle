import { recoveryTest, defaultRouteTest } from './recovery.mjs'
import { dayText, loginPage, returnToTab } from './managed-login.mjs'
import {
  chooseFrom,
  chooseOne,
  choosePeople,
  fillWhen,
  leaveForm,
  peopleField,
  expectRoute,
} from './people.mjs'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'

const button = (parent, name) => parent.getByRole('button', { name, exact: typeof name === 'string' })
const doc = (page) => page.getByRole('dialog')
const row = (parent, text) => parent.getByRole('button').filter({ hasText: text })
const localTime = (offset) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(Date.now() + offset * 60_000)
    .replace(' ', 'T')

const scopeField = (page) => page.getByRole('button', { name: /^근무·휴가 적용 대상/ })

async function checkPolicyReview(page) {
  let writes = 0
  const observe = (request) => {
    if (request.url().includes('/v1/admin/policies/') && request.method() !== 'GET') writes++
  }
  page.on('request', observe)
  try {
    await page.goto(new URL('/admin', page.url()).href)
    await button(page, '근태 설정').first().click()
    await expect(button(page, '변경 검토')).toBeDisabled()
    const policyTabs = page.getByRole('group', { name: '근태 설정 메뉴' })
    await page.evaluate(() => document.fonts.ready)
    const start = await policyTabs.boundingBox()
    await page.getByRole('radio', { name: '교대·야간', exact: true }).check()
    // The line between two groups stays above the title. A top border on the fieldset would cross it.
    const line = await page.getByRole('group', { name: '근무 형태' }).evaluate((group) => {
      const before = group.previousElementSibling
      return {
        crossing: getComputedStyle(group).borderTopWidth,
        above: getComputedStyle(before).borderBottomWidth,
        clear:
          group.querySelector('legend').getBoundingClientRect().top >= before.getBoundingClientRect().bottom,
      }
    })
    expect(line).toEqual({ crossing: '0px', above: '1px', clear: true })
    // Hours typed for another work type are still there on the way back.
    await expect(page.getByLabel('근무 시작', { exact: true })).toHaveValue('22:00')
    await page.getByRole('radio', { name: '고정 출퇴근', exact: true }).check()
    await button(page, '휴가').click()
    await page.getByRole('checkbox', { name: '휴가 중복 신청 허용' }).click()
    await expect(scopeField(page)).toHaveText('회사 전체')
    expect(await policyTabs.boundingBox()).toEqual(start)
    await page.getByLabel('적용 시작일').fill(localTime(0).slice(0, 10))
    await page.getByLabel('변경 사유').fill('변경 전후 확인 후 취소')
    await button(page, '변경 검토').click()
    // Only what changed is listed. The rest stays folded, and what was removed is named for screen readers.
    await expect(doc(page).getByText('1개 변경', { exact: true })).toHaveCount(1)
    await expect(doc(page).getByRole('heading', { name: /· 회사 전체$/ })).toHaveText([
      '근무 시간 · 회사 전체',
      '휴가 · 회사 전체',
    ])
    const changed = (name) => doc(page).getByRole('listitem').filter({ hasText: name })
    await expect(changed('교대·야간')).toContainText('없음')
    await expect(changed('휴가 중복 신청')).toContainText('변경 후')
    await expect(doc(page).getByText('근무 요일', { exact: true })).toBeHidden()
    await doc(page)
      .getByText(/^그대로인 항목 \d+개$/)
      .first()
      .click()
    await expect(doc(page).getByText('근무 요일', { exact: true })).toBeVisible()
    await button(doc(page), '이전').click()
    expect(writes).toBe(0)
    await button(page, /내 프로필/).click()
    await button(page, '그룹웨어로 돌아가기').click()
    await button(doc(page), '계속 작성').click()
    await expect(page.getByLabel('변경 사유')).toHaveValue('변경 전후 확인 후 취소')
    await button(page, /내 프로필/).click()
    await button(page, '그룹웨어로 돌아가기').click()
    await button(doc(page), '나가기').click()
    // Approval rules are reviewed on their own, so leaving attendance edits behind asks first.
    await page.goto(new URL('/admin', page.url()).href)
    await button(page, '근태 설정').first().click()
    await page.getByLabel('변경 사유').fill('근태에서 쓰던 내용')
    await button(page, '결재 설정').first().click()
    await button(doc(page), '계속 작성').click()
    await expect(page.getByLabel('변경 사유')).toHaveValue('근태에서 쓰던 내용')
    await button(page, '결재 설정').first().click()
    await button(doc(page), '나가기').click()
    await expect(page.getByRole('group', { name: '결재 설정 메뉴' }).getByRole('button')).toHaveText([
      '결재선',
      '결재 양식',
    ])
    await expect(page.getByLabel('변경 사유')).toHaveValue('')
    await expect(scopeField(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '결재 적용 대상' })).toHaveCount(0)
    await page.getByRole('checkbox', { name: '회사 기본 결재선 지정' }).check()
    await choosePeople(peopleField(page, '결재자').first(), '김하늘')
    await page.getByLabel('적용 시작일').fill(localTime(0).slice(0, 10))
    await page.getByLabel('변경 사유').fill('결재선만 확인')
    await button(page, '변경 검토').click()
    await expect(doc(page).getByText('1개 변경', { exact: true })).toHaveCount(1)
    await expect(changed('휴가 기본 결재선')).toContainText('1. 김하늘')
    await button(doc(page), '이전').click()
    await button(page, '관리 홈').first().click()
    await button(doc(page), '나가기').click()
    // The home shortcuts open the matching tab.
    await button(page, /^휴가 발행됨/).click()
    await expect(button(page, '휴가')).toHaveAttribute('aria-pressed', 'true')
    await button(page, /내 프로필/).click()
    await button(page, '그룹웨어로 돌아가기').click()
    expect(writes).toBe(0)
  } finally {
    page.off('request', observe)
  }
}

// What the schedule and the leave name already say is filled in on publish. Nothing is saved here.
async function checkAutomaticRules(page) {
  let sent
  const publish = '**/v1/admin/policies/publish'
  const current = /\/v1\/admin\/policies\/work(\?.*)?$/
  // A company that already follows one work type.
  await page.route(current, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    body.rules.enabledModes = ['fixed']
    body.rules.schedules = body.rules.schedules.filter((schedule) => schedule.mode === 'fixed')
    return route.fulfill({ response, json: body })
  })
  await page.route(publish, (route) => {
    sent = route.request().postDataJSON()
    return route.fulfill({ status: 422, json: { code: 'POLICY_CONFLICT', requestId: randomUUID() } })
  })
  try {
    await page.goto(new URL('/admin', page.url()).href)
    await button(page, '근태 설정').first().click()
    const fixed = page
      .locator('.biz-inset')
      .filter({ has: page.getByRole('heading', { name: '고정 출퇴근', exact: true }) })
    await expect(fixed).toBeVisible()
    await expect(page.getByLabel('하루 기준 근무 시간 (분)')).toHaveCount(0)
    const removals = fixed.getByRole('button', { name: /^휴게 \d+ 삭제$/ })
    while (await removals.count()) await removals.first().click()
    await fixed.getByLabel('근무 시작', { exact: true }).fill('22:00')
    await fixed.getByLabel('근무 종료', { exact: true }).fill('06:00')
    await expect(fixed.getByText('다음 날 06:00에 끝나요.', { exact: true })).toBeVisible()
    await expect(fixed.getByText('하루 8시간', { exact: true })).toBeVisible()
    await button(page, '휴가').click()
    await button(page, '종류 추가').click()
    const added = doc(page)
    await button(added, '적용').click()
    await expect(added.getByText('휴가 이름을 입력해 주세요.')).toBeVisible()
    await added.getByLabel('휴가 이름').fill('자동 설정 확인')
    await added.getByLabel('남은 휴가에서 차감').check()
    await expect(added.getByLabel('시작 월')).toHaveValue('1')
    await added.getByLabel('사용 기간 기준').selectOption('hireDate')
    await expect(added.getByLabel('시작 월')).toHaveCount(0)
    await added.getByLabel('사용 기간 기준').selectOption('fiscalYear')
    await expect(added.getByLabel('시작 일')).toHaveValue('1')
    // A day the new month does not have moves to its last day.
    await added.getByLabel('시작 일').selectOption('31')
    await added.getByLabel('시작 월').selectOption('2')
    await expect(added.getByLabel('시작 일')).toHaveValue('28')
    await added.getByLabel('시작 일').selectOption('1')
    await added.getByLabel('시작 월').selectOption('3')
    // Days and hours are typed, whole minutes are saved.
    await added.getByLabel('부여 방식').selectOption('periodic')
    await added.getByLabel('기간별 부여 일').fill('15')
    await added.getByLabel('기간별 부여 시간').fill('4')
    await expect(added.getByLabel('이월 사용 기한 (일)')).toHaveCount(0)
    await added.getByLabel('이월 상한 일').fill('5일')
    await expect(added.getByText('숫자로 입력해 주세요. 예) 4')).toBeVisible()
    // A right value in one part does not hide the wrong one next to it.
    await added.getByLabel('이월 상한 시간').fill('2')
    await expect(added.getByText('숫자로 입력해 주세요. 예) 4')).toBeVisible()
    await added.getByLabel('이월 상한 시간').fill('')
    await added.getByLabel('이월 상한 일').fill('5')
    await expect(added.getByText('숫자로 입력해 주세요. 예) 4')).toHaveCount(0)
    await added.getByLabel('이월 사용 기한 (일)').fill('90')
    await button(added, '필수').click()
    await button(added, '적용').click()
    await expect(added).toHaveCount(0)
    const listed = page.locator('.biz-list button').filter({ hasText: '자동 설정 확인' })
    await expect(listed).toContainText('무급 · 매년 15일 4시간 · 증빙 파일 필수')
    // Leaving the dialog without applying asks first and changes nothing.
    await listed.click()
    await expect(button(added, '필수')).toHaveAttribute('aria-pressed', 'true')
    await added.getByLabel('휴가 이름').fill('바꾸지 않을 이름')
    await button(added, '취소').click()
    await button(page, '나가기').click()
    await expect(listed).toHaveCount(1)
    await page.getByLabel('적용 시작일').fill(localTime(0).slice(0, 10))
    await page.getByLabel('변경 사유').fill('자동으로 채운 값 확인')
    await button(page, '변경 검토').click()
    await button(doc(page), '정책 발행').click()
    await expect(doc(page)).toHaveCount(0)
    const rules = sent.work.policy.rules
    const night = rules.schedules.find((schedule) => schedule.mode === 'fixed')
    expect(night.window).toEqual({ start: '22:00', end: '06:00', endsNextDay: true })
    expect(rules).toMatchObject({ allowOvernight: true, dailyMinutes: 480 })
    const type = sent.leave.policy.rules.leaveTypes.find((item) => item.name === '자동 설정 확인')
    expect(type.code).toMatch(/^[0-9a-f-]{36}$/)
    expect(type).toMatchObject({
      periodBasis: 'fiscalYear',
      fiscalStartMonth: 3,
      fiscalStartDay: 1,
      periodGrantMinutes: 15 * 480 + 240,
      carryLimitMinutes: 5 * 480,
      carryValidDays: 90,
      evidence: 'required',
    })
    await button(page, '변경 취소').click()
    // Going back to the first work type is no edit, even after the hidden daily time was changed in between.
    await button(page, /^근무 시간/).click()
    await button(page, '변경 취소').click()
    await page.getByRole('radio', { name: '교대·야간', exact: true }).check()
    await page.getByLabel('하루 기준 근무 시간 (분)').fill('123')
    await expect(button(page, '변경 취소')).toBeVisible()
    await page.getByRole('radio', { name: '고정 출퇴근', exact: true }).check()
    await expect(button(page, '변경 취소')).toHaveCount(0)
  } finally {
    await page.unroute(publish)
    await page.unroute(current)
  }
}

// A company without a work policy starts from the usual office week and can publish it as it stands.
async function checkFirstPolicy(page) {
  let sent
  const read = /\/v1\/admin\/policies\/(work|leave)(\?.*)?$/
  const companyType = {
    code: 'company-annual',
    name: '회사 연차',
    paid: true,
    usesBalance: false,
    grantMode: 'none',
    carryLimitMinutes: 0,
    periodBasis: 'hireDate',
  }
  await page.route(read, async (route) => {
    if (route.request().method() !== 'GET') {
      sent = route.request().postDataJSON()
      return route.fulfill({ status: 422, json: { code: 'POLICY_CONFLICT', requestId: randomUUID() } })
    }
    const response = await route.fetch()
    const body = await response.json()
    const url = route.request().url()
    if (url.includes('/work')) body.rules = null
    // Only the company's own leave policy has this type. A team that adds it by name continues it.
    else if (!url.includes('teamId')) body.rules.leaveTypes = [...body.rules.leaveTypes, companyType]
    return route.fulfill({ response, json: body })
  })
  const publish = async (reason) => {
    if (reason) {
      await page.getByLabel('적용 시작일').fill(localTime(0).slice(0, 10))
      await page.getByLabel('변경 사유').fill(reason)
    }
    await button(page, '변경 검토').click()
    await button(doc(page), '정책 발행').click()
    await expect(doc(page)).toHaveCount(0)
  }
  try {
    await page.goto(new URL('/admin', page.url()).href)
    await button(page, '근태 설정').first().click()
    await expect(page.getByLabel('근무 시작', { exact: true })).toHaveValue('09:00')
    await expect(page.getByText('발행 대상 · 근무 시간', { exact: true })).toBeVisible()
    await expect(button(page, '변경 취소')).toHaveCount(0)
    await button(page, '휴가').click()
    await expect(page.getByText(/^발행 대상/)).toHaveCount(0)
    await button(page, '근무 시간').click()
    // Nothing is replaced yet, so today is filled in and no reason is asked for.
    await expect(page.getByLabel('적용 시작일')).toHaveValue(localTime(0).slice(0, 10))
    await expect(page.getByLabel('변경 사유')).toHaveCount(0)
    await publish()
    await expect(
      page.locator('.ma-scope').getByText(/^겸직 구성원에게 조직 정책이 두 개 이상 적용돼요/),
    ).toBeVisible()
    expect(sent).toMatchObject({ effectiveFrom: localTime(0).slice(0, 10), reason: '첫 발행' })
    expect(sent.rules).toMatchObject({
      workdays: [1, 2, 3, 4, 5],
      enabledModes: ['fixed'],
      enabledLocations: ['office'],
      dailyMinutes: 480,
      schedules: [{ window: { start: '09:00', end: '18:00' }, breaks: [{ start: '12:00', end: '13:00' }] }],
    })
    // Teams are read when the list closes. Unpublished changes are asked about first.
    const day = page.getByRole('checkbox', { name: '토요일', exact: true })
    const team = page.locator('.ma-scope-list input[type=checkbox]').first()
    await day.check()
    await scopeField(page).click()
    await team.check()
    await page.keyboard.press('Escape')
    await expect(doc(page)).toHaveAccessibleName('적용 대상을 변경할까요?')
    await button(doc(page), '계속 작성').click()
    await expect(scopeField(page)).toHaveText('회사 전체')
    await expect(day).toBeChecked()
    await scopeField(page).click()
    await team.check()
    await page.keyboard.press('Escape')
    await button(doc(page), '변경').click()
    await expect(doc(page)).toHaveCount(0)
    await expect(scopeField(page)).not.toHaveText('회사 전체')
    // The whole company applies at once.
    await scopeField(page).click()
    await page.getByRole('radio', { name: '회사 전체', exact: true }).click()
    await expect(page.locator('.ma-scope-list')).toHaveCount(0)
    await expect(scopeField(page)).toHaveText('회사 전체')
    await expect(day).not.toBeChecked()
    await scopeField(page).click()
    await team.check()
    await page.keyboard.press('Escape')
    await expect(scopeField(page)).not.toHaveText('회사 전체')
    await button(page, '휴가').click()
    await button(page, '종류 추가').click()
    await doc(page).getByLabel('휴가 이름').fill('회사 연차')
    await button(doc(page), '적용').click()
    await publish('팀 휴가 추가')
    expect(sent.rules.leaveTypes.at(-1)).toMatchObject({ code: 'company-annual', name: '회사 연차' })
  } finally {
    await page.unroute(read)
  }
}

async function submit(page, reference = false) {
  const panel = doc(page)
  await expectRoute(panel)
  await choosePeople(peopleField(panel, '결재자'), '김하늘')
  await expectRoute(panel, '김하늘')
  if (reference) {
    await choosePeople(peopleField(panel, '참조자'), '박솔')
    await expect(peopleField(panel, '참조자')).toHaveText('박솔')
  }
  await button(panel, '다음').click()
  await expect(panel.getByRole('heading', { name: '요청 전 확인' })).toBeVisible()
  await button(panel, '결재 요청').click()
  await expect(panel).toHaveCount(0)
}

async function draft(page, title, edit = false) {
  const panel = doc(page)
  await button(page, '새 기안').click()
  await button(panel, '다음').click()
  await panel.getByLabel('문서 제목').fill(title)
  await panel.getByLabel('본문').fill('공개 전 초안')
  if (edit) {
    await page.route(
      '**/v1/me/policies',
      (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
      { times: 1 },
    )
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(panel.getByText(/최신 정보를 불러오지 못했어요/)).toBeVisible()
    await expect(panel.getByLabel('문서 제목')).toHaveValue(title)
    await button(panel, '다시 시도').click()
    await expect(panel.getByText(/최신 정보를 불러오지 못했어요/)).toHaveCount(0)
    await expect(panel.getByLabel('본문')).toHaveValue('공개 전 초안')
  }
  await button(panel, '다음').click()
  if (edit) {
    await button(panel, '이전').click()
    await panel.getByLabel('본문').fill('기안자가 검토한 내용')
    await button(panel, '다음').click()
    await expect(panel.getByText(title, { exact: true })).toBeVisible()
    // The upload makes a new version, so the review waits until the document is read again.
    const reads = /\/v1\/approvals\/[^/?]+$/
    let release
    const held = new Promise((resolve) => (release = resolve))
    await page.route(reads, async (route) => {
      await held
      await route.continue()
    })
    const uploaded = page.waitForResponse(
      (response) => response.url().endsWith('/v1/attachments') && response.request().method() === 'POST',
    )
    const reread = page.waitForRequest(reads)
    await panel.getByLabel('파일 첨부').setInputFiles({
      name: 'review.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic review fixture'),
    })
    await uploaded
    await reread
    await expect(button(panel, '다음')).toBeDisabled()
    await expect(button(panel, '이전')).toBeDisabled()
    release()
    await expect(panel.getByText('review.txt', { exact: true })).toBeVisible()
    await page.unroute(reads)
  }
  await submit(page, edit)
}

async function reviewWithReference(author, lead, reviewer, suffix) {
  const title = `문서 검토 ${suffix}`
  await draft(author, title, true)
  await button(reviewer, '참조').click()
  await row(reviewer, title).click()
  await expect(doc(reviewer).getByText(/^참조 · /)).toBeVisible()
  await expect(button(doc(reviewer), '승인')).toHaveCount(0)
  await expect(button(doc(reviewer), '회수')).toHaveCount(0)
  await button(doc(reviewer), '닫기').click()
  await returnToTab(lead)
  // The first request adds 결재 대기 to the open page without moving the person there.
  await button(lead, '결재 대기').click()
  await row(lead, title).click()
  await expect(doc(lead).getByText('review.txt', { exact: true })).toBeVisible()
  await expect(doc(lead).getByText('기안자가 검토한 내용')).toBeVisible()
  await button(doc(lead), '승인').click()
  await button(doc(lead), '승인 확정').click()
  await expect(doc(lead)).toHaveCount(0)
  await returnToTab(author)
  await expect(row(author, title)).toContainText('승인 완료')
}

async function reviewWithDelegate(author, lead, delegate, suffix) {
  await button(lead, '위임 관리').click()
  const form = doc(lead)
  await chooseOne(form, '대결자', '박솔')
  await form.getByLabel('위임 범위').selectOption('general')
  await fillWhen(form, '위임 시작', localTime(-3))
  await fillWhen(form, '위임 종료', localTime(30))
  await button(form, '등록').click()
  await expect(button(form, '철회')).toBeVisible()
  // What you read stays beside the name; what you press stays apart at the end of the row.
  await expect(form.getByText('내가 지정한 대결자 · 휴가 외 문서', { exact: true })).toBeVisible()
  const named = form.locator('.biz-named')
  await expect(named).toHaveText('박솔위임 중')
  await expect(named.getByRole('button')).toHaveCount(0)
  await lead.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  try {
    const title = `위임 검토 ${suffix}`
    await draft(author, title)
    await button(delegate, '결재 대기').click()
    await returnToTab(delegate)
    await row(delegate, title).click()
    const panel = doc(delegate)
    await expect(button(panel, '대결 승인')).toBeVisible()
    await button(panel, '반려').click()
    await panel.getByLabel('반려 사유').fill('수정 후 검토')
    await button(panel, '반려 확정').click()
    await expect(panel).toHaveCount(0)
    await returnToTab(author)
    await expect(row(author, title)).toContainText('반려')
    await row(author, title).click()
    await expect(doc(author).getByText('대결자 · 박솔')).toBeVisible()
    await expect(doc(author).getByText('반려 사유 · 수정 후 검토')).toBeVisible()
    await button(doc(author), '닫기').click()
  } finally {
    await button(lead, '위임 관리').click()
    await button(form, '철회').click()
    await button(form, '철회 확정').click()
    await expect(button(form, '위임 등록')).toBeVisible()
    await expect(button(form, '철회')).toHaveCount(0)
    await lead.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
  }
}

async function checkLeave(author, lead, suffix) {
  const day = new Date(`${localTime(0).slice(0, 10)}T00:00:00Z`)
  await author.setViewportSize({ width: 390, height: 844 })
  await button(author, '더보기').click()
  await button(author, '근태').click()
  await button(author, '내 휴가').click()
  await author.getByRole('heading', { name: '신청 내역' }).waitFor()
  const previous = await author.getByRole('button').allTextContents()
  day.setUTCDate(day.getUTCDate() + 30)
  while (
    [0, 6].includes(day.getUTCDay()) ||
    previous.some((label) => label.includes(dayText(day.toISOString().slice(0, 10))))
  )
    day.setUTCDate(day.getUTCDate() + 1)
  const date = day.toISOString().slice(0, 10)
  const listed = dayText(date)
  // An empty list repeats the action in its empty state. Use the header button.
  await button(author, '휴가 신청').first().click()
  const panel = doc(author)
  const form = leaveForm(panel)
  await chooseFrom(form.type, '개인 휴가')
  await form.unit('반차').click()
  // Typing the year over passes through 0002, which is no date yet and must not break the form.
  const typedDate = panel.locator('#biz-leave-date')
  await typedDate.fill(date)
  await typedDate.focus()
  await author.keyboard.press('Tab')
  await author.keyboard.press('Tab')
  await author.keyboard.type('2')
  await expect(typedDate).toHaveValue(/^0002-/)
  await form.request.click()
  await expect(panel.getByText('날짜를 선택해 주세요.')).toBeVisible()
  await typedDate.fill(date)
  await expect(form.time('오전 09:00 ~ 14:00')).toHaveAttribute('aria-pressed', 'true')
  await panel.getByLabel('신청 사유').fill(`반차 검토 ${suffix}`)
  await expectRoute(panel, '김하늘')
  // The order of checking is the order of approval, and the lines on top change it.
  await choosePeople(peopleField(panel, '결재자'), '박솔')
  await expectRoute(panel, '김하늘', '박솔')
  await button(panel, '박솔 앞으로').click()
  await expectRoute(panel, '박솔', '김하늘')
  await button(panel, '김하늘 빼기').click()
  await expectRoute(panel, '박솔')
  await button(panel, '추천 결재선 복원').click()
  await expectRoute(panel, '김하늘')
  await form.request.click()
  await expect(panel).toHaveCount(0)
  await button(lead, '결재 대기').click()
  // The list leaves out the days of the leave. The newest request is on top.
  await row(lead, '개인 휴가 신청').first().click()
  await expect(doc(lead).getByText(`반차 검토 ${suffix}`, { exact: true })).toBeVisible()
  await button(doc(lead), '승인').click()
  await button(doc(lead), '승인 확정').click()
  await expect(doc(lead)).toHaveCount(0)
  await returnToTab(author)
  await expect(row(author, listed).first()).toContainText('승인 완료')
  const filter = author.getByRole('group', { name: '휴가 신청 분류' })
  await expect(filter.getByRole('button')).toHaveText(['전체', '진행 중', '완료'])
  await button(filter, '진행 중').click()
  await expect(row(author, listed)).toHaveCount(0)
  await button(filter, '완료').click()
  await expect(row(author, listed).first()).toContainText('승인 완료')
  await button(filter, '전체').click()
  // The list has only the name, the days and how it stands. What can be done with a leave is behind the line.
  await expect(row(author, listed).first()).toHaveText(`개인 휴가${listed} 09:00 ~ 14:00승인 완료`)
  await expect(button(author, '날짜 변경')).toHaveCount(0)
  await row(author, listed).first().click()
  await expect(panel.getByText('사용', { exact: true })).toBeVisible()
  await button(panel, '날짜 변경').click()
  await expect(panel).toHaveAccessibleName('휴가 날짜 변경')
  await expect(panel.locator('dl').first()).toContainText(`${listed} 09:00 ~ 14:00 · 개인 휴가 반차`)
  await expect(form.type).toHaveCount(0)
  await expect(form.unit('반차')).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByLabel('날짜', { exact: true })).toHaveValue(date)
  await expect(panel.getByLabel('변경 사유')).toHaveValue('')
  await panel.getByLabel('변경 사유').fill('회의 일정 변경')
  await author.keyboard.press('Escape')
  await button(author, '계속 작성').click()
  await button(panel, '변경 요청').click()
  await expect(panel.getByText('기존 휴가와 다른 날짜나 시간을 선택해 주세요.')).toBeVisible()
  await form.time('오후 14:00 ~ 18:00').click()
  await panel.getByLabel('변경 사유').fill('')
  await button(panel, '변경 요청').click()
  await expect(panel.getByText('변경 사유를 입력해 주세요.')).toBeVisible()
  await panel.getByLabel('변경 사유').fill('회의 일정 변경')
  await button(panel, '변경 요청').click()
  await expect(panel).toHaveCount(0)
  const booked = author.locator('.biz-list > div').filter({ hasText: '변경 요청 중' })
  await expect(booked).toContainText(listed)
  await row(author, '변경 요청 중').first().click()
  await expect(button(panel, '휴가 취소')).toBeVisible()
  await expect(button(panel, '날짜 변경')).toHaveCount(0)
  await author.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await row(lead, '개인 휴가 변경 신청').first().click()
  await expect(doc(lead).locator('dl div').filter({ hasText: '기존 휴가' })).toContainText(
    `${listed} 09:00 ~ 14:00`,
  )
  await button(doc(lead), '승인').click()
  await button(doc(lead), '승인 확정').click()
  await expect(doc(lead)).toHaveCount(0)
  await returnToTab(author)
  await expect(row(author, `${listed} 14:00 ~ 18:00`).first()).toContainText('승인 완료')
  // Both are over: the leave that was moved and the one that took its place.
  await button(filter, '진행 중').click()
  await expect(row(author, listed)).toHaveCount(0)
  await button(filter, '완료').click()
  await expect(row(author, `${listed} 14:00 ~ 18:00`).first()).toContainText('승인 완료')
  const moved = row(author, `${listed} 09:00 ~ 14:00`).first()
  await expect(moved).toContainText('날짜 변경')
  await moved.click()
  // The moved leave shows when it ended, and only the new one can be asked for again.
  await expect(panel.getByText('취소 시각', { exact: true })).toBeVisible()
  await expect(panel.getByText('취소한 사람', { exact: true })).toHaveCount(0)
  await expect(button(panel, '재신청')).toHaveCount(0)
  await author.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}

export async function operations(browser, origin, keys) {
  const contexts = await Promise.all(['yun', 'min', 'sol'].map(() => browser.newContext()))
  const errors = []
  async function signIn(context, alias) {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => errors.push(error.name))
    await loginPage(page, origin, keys, alias)
    await button(page, '결재').waitFor()
    return page
  }
  try {
    const [author, lead, reviewer] = await Promise.all(
      contexts.map((context, i) => signIn(context, ['yun', 'min', 'sol'][i])),
    )
    const suffix = randomUUID().slice(0, 8)
    await checkAutomaticRules(lead)
    await checkFirstPolicy(lead)
    await checkPolicyReview(lead)
    for (const page of [author, lead, reviewer]) await button(page, '결재').click()
    await recoveryTest(origin, keys, author, reviewer)
    await reviewWithReference(author, lead, reviewer, suffix)
    await reviewWithDelegate(author, lead, reviewer, suffix)
    await checkLeave(author, lead, suffix)
    expect(errors).toEqual([])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
  await defaultRouteTest(origin, keys)
}
