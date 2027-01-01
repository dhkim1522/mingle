import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { dayText, loginPage } from './managed-login.mjs'
import {
  chooseFrom,
  chooseOne,
  choosePeople,
  leaveForm,
  peopleField,
  peopleList,
  expectRoute,
} from './people.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = (page) => page.getByRole('dialog')

async function submitAndWithdraw(page, label) {
  const panel = dialog(page)
  await expectRoute(panel)
  await choosePeople(peopleField(panel, '결재자'), '김하늘')
  await expectRoute(panel, '김하늘')
  await button(panel, '다음').click()
  await button(panel, '결재 요청').click()
  await withdraw(page, label)
}
async function withdraw(page, label) {
  const panel = dialog(page)
  await expect(panel).toHaveCount(0)
  await page.getByRole('button').filter({ hasText: label }).filter({ hasText: '결재 중' }).click()
  await button(panel, '회수').click()
  await button(panel, '회수 확정').click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('button').filter({ hasText: label }).filter({ hasText: '회수' }).first().click()
}
/** What the server answers once the dialog has counted the period that `act` leads to. */
async function counted(page, act) {
  const answer = page.waitForResponse((response) => response.url().endsWith('/me/leave-preview'))
  await act()
  const response = await answer
  return { sent: response.request().postDataJSON(), json: await response.json() }
}

// A replacement must have a new ID, its own attachments and a fresh approval route.
async function rewrite(page) {
  const title = '재기안 확인 ' + randomUUID().slice(0, 8) + '신규프로젝트'.repeat(58)
  const panel = dialog(page)
  await button(page, '결재').click()
  await button(page, '새 기안').click()
  await button(panel, '다음').click()
  await panel.getByLabel('문서 제목').fill(title)
  await panel.getByLabel('본문').fill('수정 전 문서')
  await page.keyboard.press('Escape')
  await button(page, '계속 작성').click()
  await expect(panel.getByLabel('본문')).toHaveValue('수정 전 문서')
  // Focus returns to the field that was being written, which must not catch the amount.
  await expect(panel.getByLabel('본문')).toBeFocused()
  await panel.getByLabel('금액').fill('1500')
  await button(panel, '다음').click()
  await submitAndWithdraw(page, title)
  await button(panel, '재기안').click()
  await expect(panel.getByLabel('문서 제목')).toHaveValue(title)
  await expect(panel.getByLabel('본문')).toHaveValue('수정 전 문서')
  await expect(panel.getByLabel('금액')).toHaveValue('1,500')
  await panel.getByLabel('본문').fill('재기안한 문서')
  await button(panel, '다음').click()
  await expect(panel.getByText(title, { exact: true })).toBeVisible()
  await expectRoute(panel)
  await button(panel, '이전').click()
  await expect(panel.getByLabel('본문')).toHaveValue('재기안한 문서')
  await button(panel, '닫기').click()
  await button(page, '내 기안').click()
  const search = page.getByLabel('제목 검색')
  await search.fill(title)
  await button(page, '내 기안').click()
  await expect(search).toHaveValue(title)
  // The new draft and the withdrawn original share one title and one list.
  const rows = page.locator('.biz-list button').filter({ hasText: title })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('작성 중')
  const row = rows.filter({ hasText: '회수' })
  const screen = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 720 })
  await expect(row).toBeVisible()
  await expect(row.locator('.biz-list-title')).toHaveText(title)
  expect((await row.boundingBox()).height).toBeLessThan(180)
  await row.click()
  await expect(panel.getByText(title, { exact: true })).toBeVisible()
  await page.setViewportSize(screen)
  await expect(panel.getByText('수정 전 문서', { exact: true })).toBeVisible()
  await button(panel, '닫기').click()
}

async function delegationDraft(page) {
  const panel = dialog(page)
  // Nothing is delegated yet, so the form opens at once.
  await button(page, '위임 관리').click()
  await chooseOne(panel, '대결자', '박솔')
  // Every document is covered at the start, so that leave does not wait for someone who is away.
  const scope = panel.getByLabel('위임 범위')
  await expect(scope).toHaveValue('all')
  await expect(scope.locator('option')).toHaveText(['전체 문서', '휴가', '휴가 외 문서'])
  await scope.selectOption('leave')
  await page.keyboard.press('Escape')
  await button(page, '계속 작성').click()
  await expect(panel.getByLabel('위임 범위')).toHaveValue('leave')
  await expect(peopleField(panel, '대결자')).toHaveText('박솔')
  await button(panel, '닫기').click()
  await button(page, '나가기').click()
  await expect(panel).toHaveCount(0)
  await button(page, '위임 관리').click()
  await expect(peopleField(panel, '대결자')).toHaveText('대결자를 선택해 주세요')
  // With no list behind the form, one Escape closes it.
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}

// Two people with one name are told apart by their team, and by their email inside one team.
async function sameNames(page) {
  const panel = dialog(page)
  const field = peopleField(panel, '대결자')
  const list = peopleList(panel, '대결자')
  const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/teams')
  await page.reload()
  await button(page, '결재').click()
  const teams = (await (await loaded).json()).items
  const emails = ['one@example.com', 'two@example.com']
  let same = ''
  const members = (url) => url.pathname === '/v1/members'
  const listed = (url) => url.pathname === '/v1/teams'
  await page.route(members, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    const [one, two] = ['김하늘', '박솔'].map((name) => body.items.find((p) => p.displayName === name))
    two.displayName = one.displayName
    one.teamIds = [teams[0].id]
    two.teamIds = [teams[same === 'team' ? 0 : 1].id]
    one.workEmail = emails[0]
    two.workEmail = emails[1]
    await route.fulfill({ response, json: body })
  })
  // Two teams under different parents may share a name.
  await page.route(listed, async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    if (same === 'name') body.items.find((t) => t.id === teams[1].id).name = teams[0].name
    await route.fulfill({ response, json: body })
  })
  for (same of ['', 'name', 'team']) {
    await page.reload()
    await button(page, '결재').click()
    await button(page, '위임 관리').click()
    for (const at of [0, 1]) {
      await field.click()
      await list.getByRole('searchbox').fill('김하늘')
      const more = same ? emails[at] : teams[at].name
      await list.getByRole('listitem').filter({ hasText: more }).getByRole('radio').click()
      await expect(field).toHaveText(`김하늘 (${more})`)
    }
    await page.keyboard.press('Escape')
    await button(page, '나가기').click()
    await expect(panel).toHaveCount(0)
  }
  await page.unroute(members)
  await page.unroute(listed)
  await page.reload()
}

// The company's work type is the first one of its policy, and leave follows it.
async function nightShift(page) {
  await page.route('**/v1/me/policies', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    json.work.enabledModes = ['shiftNight', 'fixed', 'flexible']
    await route.fulfill({ response, json })
  })
  await page.reload()
  const day = new Date()
  day.setUTCDate(day.getUTCDate() + 60)
  while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1)
  const date = day.toISOString().slice(0, 10)
  day.setUTCDate(day.getUTCDate() + 1)
  const next = day.toISOString().slice(0, 10)
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, '더보기').click()
  await button(page, '근태').click()
  await button(page, '내 휴가').click()
  const panel = dialog(page)
  // The first tab has the same button. It moves to the leave tab and opens the form once.
  await button(page, '내 근무').click()
  await button(page, '휴가 신청').click()
  await expect(panel).toHaveAccessibleName('휴가 신청')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(button(page, '내 휴가')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '내 근무').click()
  await button(page, '내 휴가').click()
  await expect(page.getByRole('heading', { name: /^신청 내역/ })).toBeVisible()
  await expect(panel).toHaveCount(0)
  await button(page, '휴가 신청').click()
  const form = leaveForm(panel)
  const first = panel.getByLabel('시작일', { exact: true })
  const last = panel.getByLabel('마지막 날')
  const day1 = panel.getByLabel('날짜', { exact: true })
  const at = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
  const covers = ({ sent }, from, to) => expect(sent).toMatchObject({ startsAt: from, endsAt: to })
  await chooseFrom(form.type, '개인 휴가')
  // Leave that takes nothing from a balance has nothing left to show.
  await expect(form.type).toHaveAccessibleName('휴가 종류 개인 휴가')
  const one = await counted(page, () => first.fill(date))
  await expect(last).toHaveValue(date)
  expect(one.json).toMatchObject({ workdays: 1, scheduledMinutes: 420, minutesToDebit: 0 })
  await expect(panel.getByText('차감', { exact: true })).toHaveCount(0)
  await expect(panel.getByText('야간 근무는 출근일을 선택해 주세요.')).toBeVisible()
  day.setUTCDate(day.getUTCDate() + 1)
  const after = day.toISOString().slice(0, 10)
  const three = await counted(page, () => last.fill(after))
  expect(three.json).toMatchObject({ workdays: 3, scheduledMinutes: 1260 })
  await form.unit('반반차').click()
  await day1.fill(date)
  const quarter = '다음 날 04:15 ~ 06:00'
  const half = '다음 날 01:30 ~ 06:00'
  covers(await counted(page, () => form.time(quarter).click()), at(next, '04:15'), at(next, '06:00'))
  await form.unit('하루').click()
  await expect(first).toHaveValue(date)
  await expect(last).toHaveValue(date)
  await form.unit('반반차').click()
  await expect(day1).toHaveValue(date)
  await form.time(quarter).click()
  covers(await counted(page, () => form.unit('반차').click()), at(next, '01:30'), at(next, '06:00'))
  await expect(form.time(half)).toHaveAttribute('aria-pressed', 'true')
  covers(await counted(page, () => day1.fill(next)), at(after, '01:30'), at(after, '06:00'))
  await expect(form.time(half)).toHaveAttribute('aria-pressed', 'true')
  await day1.fill('')
  await day1.fill(date)
  await expect(form.time(half)).toHaveAttribute('aria-pressed', 'true')
  await form.unit('시간').click()
  // One shift has one day. An hour before it starts is that of the next morning.
  await expect(day1).toHaveValue(date)
  const [begins, finishes] = [panel.getByLabel('시작 시간'), panel.getByLabel('종료 시간')]
  await expect(finishes).toHaveValue('')
  await form.request.click()
  await expect(panel.getByText('종료 시간을 입력해 주세요.')).toBeVisible()
  await expect(finishes).toBeFocused()
  // A time on the next morning says so in the name of its field.
  await expect(panel.getByLabel('시작 시간', { exact: true })).toBeVisible()
  await begins.fill('02:00')
  await expect(panel.getByLabel('시작 시간 · 다음 날', { exact: true })).toHaveValue('02:00')
  await finishes.fill('01:00')
  await panel.getByLabel('신청 사유').click()
  await expect(panel.getByText('종료 시간을 시작 시간보다 늦게 입력해 주세요.')).toBeVisible()
  const hours = await counted(page, async () => {
    await finishes.fill('04:00')
    await panel.getByLabel('신청 사유').click()
  })
  await expect(panel.getByLabel('종료 시간 · 다음 날', { exact: true })).toHaveValue('04:00')
  covers(hours, at(next, '02:00'), at(next, '04:00'))
  const across = await counted(page, async () => {
    await begins.fill('23:00')
    await panel.getByLabel('신청 사유').click()
  })
  await expect(panel.getByLabel('시작 시간', { exact: true })).toHaveValue('23:00')
  covers(across, at(date, '23:00'), at(next, '04:00'))
  await form.unit('반반차').click()
  const fourth = await counted(page, () => form.time(quarter).click())
  expect(fourth.json.scheduledMinutes).toBe(105)
  await expectRoute(panel, '김하늘')
  await form.request.click()
  await withdraw(page, dayText(next))
  await button(panel, '휴가 재신청').click()
  await expect(form.unit('반반차')).toHaveAttribute('aria-pressed', 'true')
  await expect(form.time(quarter)).toHaveAttribute('aria-pressed', 'true')
  await expectRoute(panel, '김하늘')
  await button(panel, '취소').click()
  await button(panel, '닫기').click()
  await retiredChoices(page, next)
  await evidence(page, next)
}

// A file is asked for by the type of leave. A failure on the way keeps the input and one document.
async function evidence(page, date) {
  const panel = dialog(page)
  const form = leaveForm(panel)
  const reason = '증빙 확인 ' + randomUUID().slice(0, 8)
  let single = true
  const policies = async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (single) json.leave.leaveTypes = json.leave.leaveTypes.filter((type) => type.usesBalance).slice(0, 1)
    for (const type of json.leave.leaveTypes)
      type.evidence = type.code === 'personal' ? 'required' : type.usesBalance ? 'none' : 'optional'
    await route.fulfill({ response, json })
  }
  await page.route('**/v1/me/policies', policies)
  await page.reload()
  await button(page, '근태').click()
  await button(page, '내 휴가').click()
  await button(page, '휴가 신청').first().click()
  // The only type there is reads as text, apart from what is left of it.
  const known = panel.locator('dl').first().locator('div')
  await expect(form.type).toHaveCount(0)
  await expect(known.nth(0)).toContainText('휴가 종류')
  await expect(known.nth(1)).toHaveText(/^남은 .*\d+(일|시간|분)/)
  single = false
  await page.reload()
  await button(page, '근태').click()
  await button(page, '내 휴가').click()
  await button(page, '휴가 신청').first().click()
  const files = panel.locator('input[type=file]')
  // The balance is a badge beside the name of the field. The list itself holds names only.
  await expect(form.type).toHaveAccessibleName(/^휴가 종류 .*(일|시간|분) 남음/)
  await expect(files).toHaveCount(0)
  await form.type.click()
  await expect(page.locator('.mg-pick-box')).not.toContainText(/남음|\d+일/)
  // Arrow keys only look around. Enter chooses, and the list opens on the choice again.
  const kinds = page.locator('.mg-pick-box').getByRole('radio')
  const chosen = kinds.and(page.locator(':checked'))
  const before = await chosen.count()
  await kinds.first().focus()
  await page.keyboard.press('ArrowDown')
  await expect(kinds.nth(1)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(kinds.last()).toBeFocused()
  await expect(chosen).toHaveCount(before)
  const personal = kinds.and(page.getByRole('radio', { name: '개인 휴가', exact: true }))
  await personal.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.mg-pick-box')).toHaveCount(0)
  await expect(files).toHaveCount(1)
  await form.type.click()
  await expect(personal).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.mg-pick-box')).toHaveCount(0)
  await panel.getByLabel('시작일', { exact: true }).fill(date)
  await panel.getByLabel('신청 사유').fill(reason)
  const made = []
  const watch = (request) =>
    request.method() === 'POST' && request.url().endsWith('/me/leaves') && made.push(request.postDataJSON())
  page.on('request', watch)
  await form.request.click()
  await expect(panel.getByText('증빙 파일을 첨부해 주세요.', { exact: true })).toBeVisible()
  expect(made).toEqual([])
  await files.setInputFiles([
    { name: '진료확인서.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') },
    { name: '영수증.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic 2') },
  ])
  await expect(panel.getByText('증빙 파일을 첨부해 주세요.', { exact: true })).toHaveCount(0)

  // The second file fails, then sending does. Each try goes on with the same document.
  let uploads = 0
  const upload = (route) => (++uploads === 2 ? route.abort() : route.fallback())
  await page.route('**/v1/attachments', upload)
  await form.request.click()
  await expect(panel.getByText(/첨부하지 못한 파일이 있어요 · 영수증\.txt/)).toBeVisible()
  await expect(panel.getByLabel('신청 사유')).toHaveValue(reason)
  const sending = /\/v1\/approvals\/[^/]+\/submit$/
  await page.route(sending, (route) => route.abort(), { times: 1 })
  await form.request.click()
  await expect(panel.locator('.mg-notice[data-tone=danger]')).toBeVisible()
  await expect(panel.getByLabel('시작일', { exact: true })).toHaveValue(date)
  for (const name of ['진료확인서.txt', '영수증.txt']) await expect(panel.getByText(name)).toBeVisible()
  const done = page.waitForResponse((response) => sending.test(new URL(response.url()).pathname))
  await form.request.click()
  const document = await (await done).json()
  await expect(panel).toHaveCount(0)
  expect(document.attachmentIds).toHaveLength(2)
  expect(made).toHaveLength(3)
  expect(made[0].draft).toBeUndefined()
  for (const body of made.slice(1)) expect(body.draft.approvalId).toBe(document.id)
  page.off('request', watch)
  await page.unrouteAll({ behavior: 'wait' })
  await withdraw(page, dayText(date))
  await button(panel, '닫기').click()
}

// A choice the policy no longer offers stays empty. It must not turn into the first one of the list.
async function retiredChoices(page, label) {
  const panel = dialog(page)
  const form = leaveForm(panel)
  const empty = async () => {
    await expect(form.type).toHaveAccessibleName('휴가 종류 휴가 종류 선택')
    await expect(form.units.locator('[aria-pressed=true]')).toHaveCount(0)
  }
  const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
  const next = new Date(Date.parse(label + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)
  const sent = []
  let offer = (policies) => policies
  let period
  const policies = async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: offer(await response.json()) })
  }
  const documents = async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.leave && period) json.leave.period = { ...json.leave.period, ...period }
    await route.fulfill({ response, json })
  }
  const watch = (request) => request.url().endsWith('/me/leave-preview') && sent.push(request.postDataJSON())
  const only =
    (...units) =>
    (all) => {
      all.work.enabledModes = ['fixed']
      all.work.schedules = all.work.schedules.filter((s) => s.mode === 'fixed')
      all.leave.enabledUnits = units
      return all
    }
  const reopen = async () => {
    sent.length = 0
    await page.reload()
    await button(page, '결재').click()
    await button(page, '내 기안').click()
    await page
      .locator('.biz-list button')
      .filter({ hasText: '개인 휴가 신청' })
      .filter({ hasText: '회수' })
      .first()
      .click()
    await button(panel, '휴가 재신청').click()
  }
  const estimate = async (expected) => {
    await expect.poll(() => sent.length).toBe(1)
    expect(sent[0]).toMatchObject(expected)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/v1/me/policies', policies)
  await page.route(/\/v1\/approvals\/[0-9a-f-]{36}$/, documents)
  page.on('request', watch)

  offer = (all) => {
    only('day', 'halfDay')(all)
    all.leave.leaveTypes = all.leave.leaveTypes.filter((item) => item.code !== 'personal')
    return all
  }
  await reopen()
  await empty()
  await expect(panel.getByText(/항목은 이제 쓸 수 없어요/)).toBeVisible()
  await form.request.click()
  for (const text of ['휴가 종류를 선택해 주세요.', '신청 단위를 선택해 주세요.'])
    await expect(panel.getByText(text, { exact: true })).toBeVisible()
  expect(sent).toEqual([])
  await form.type.click()
  await page.locator('.mg-pick-box').getByRole('radio').first().click()
  await form.unit('하루').click()
  await expect(panel.getByLabel('시작일', { exact: true })).toHaveValue(label)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(label)
  await estimate({ unit: 'day', workMode: 'fixed' })
  expect(sent[0].leaveType).not.toBe('personal')

  // A slot of a retired unit or another work type has to be picked again, even when the unit itself remains.
  const slots = [
    [{ unit: 'halfDay', workMode: 'shiftNight' }, next, '02:00', '06:00'],
    [{ unit: 'quarterDay', workMode: 'fixed' }, label, '16:00', '18:00'],
  ]
  offer = only('day', 'halfDay')
  for (const [old, date, start, end] of slots) {
    period = { ...old, startsAt: seoul(date, start), endsAt: seoul(date, end) }
    await reopen()
    if (old.unit !== 'halfDay') await form.unit('반차').click()
    await form.request.click()
    await expect(panel.getByText('휴가 시간을 다시 선택해 주세요.')).toBeVisible()
    expect(sent).toEqual([])
    await form.time('오후 14:00 ~ 18:00').click()
    await estimate({ unit: 'halfDay', startsAt: seoul(date, '14:00'), endsAt: seoul(date, '18:00') })
  }

  // One night shift off is one day, also under the day schedule that replaces it.
  period = {
    unit: 'day',
    workMode: 'shiftNight',
    startsAt: seoul(label, '22:00'),
    endsAt: seoul(next, '06:00'),
  }
  offer = only('day', 'halfDay')
  await reopen()
  await expect(panel.getByText(/항목은 이제 쓸 수 없어요/)).toBeVisible()
  await expect(panel.getByLabel('시작일', { exact: true })).toHaveValue(label)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(label)
  await estimate({ workMode: 'fixed', startsAt: seoul(label, '09:00'), endsAt: seoul(label, '18:00') })

  // Half of that shift runs past midnight. It is still one day when only whole days are left.
  period = {
    unit: 'halfDay',
    workMode: 'shiftNight',
    startsAt: seoul(label, '22:00'),
    endsAt: seoul(next, '02:00'),
  }
  offer = only('day')
  await reopen()
  await expect(panel.locator('dl dt').getByText('신청 단위').locator('+ dd')).toHaveText('하루')
  await expect(form.units).toHaveCount(0)
  await expect(panel.getByLabel('시작일', { exact: true })).toHaveValue(label)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(label)
  await estimate({ unit: 'day', startsAt: seoul(label, '09:00'), endsAt: seoul(label, '18:00') })

  // The policy can also change while the form is open.
  period = undefined
  offer = (all) => all
  await reopen()
  await expect(form.type).toHaveAccessibleName('휴가 종류 개인 휴가')
  sent.length = 0
  offer = (all) => {
    all.leave.leaveTypes = all.leave.leaveTypes.filter((item) => item.code !== 'personal')
    return only('day', 'halfDay')(all)
  }
  await page.evaluate(() => window.dispatchEvent(new Event('mingle:business')))
  await empty()
  await form.request.click()
  await expect(panel.getByText('휴가 종류를 선택해 주세요.', { exact: true })).toBeVisible()
  expect(sent).toEqual([])
  page.off('request', watch)
  await page.unrouteAll({ behavior: 'wait' })
}
export async function office(browser, origin, keys) {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await loginPage(page, origin, keys, 'yun')
    await rewrite(page)
    await delegationDraft(page)
    await sameNames(page)
    await nightShift(page)
  } finally {
    await context.close()
  }
}
