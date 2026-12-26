import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { dayText, loginPage } from './managed-login.mjs'
import { chooseOne, choosePeople, peopleField, peopleList, routeSteps } from './people.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = (page) => page.getByRole('dialog')

async function submitAndWithdraw(page, label) {
  const panel = dialog(page)
  if (!(await routeSteps(panel).count())) await choosePeople(peopleField(panel, '결재자'), '김하늘')
  await expect(routeSteps(panel)).toHaveText([/김하늘/])
  await button(panel, '결재선 검토').click()
  await button(panel, '상신').click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('button').filter({ hasText: label }).filter({ hasText: '결재 중' }).click()
  await button(panel, '회수').click()
  await button(panel, '회수 확정').click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('button').filter({ hasText: label }).filter({ hasText: '회수' }).click()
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
  await button(panel, '결재선 확인').click()
  await submitAndWithdraw(page, title)
  await button(panel, '다시 기안').click()
  await expect(panel.getByLabel('문서 제목')).toHaveValue(title)
  await expect(panel.getByLabel('본문')).toHaveValue('수정 전 문서')
  await expect(panel.getByLabel('금액')).toHaveValue('1,500')
  await panel.getByLabel('본문').fill('재기안한 문서')
  await button(panel, '결재선 확인').click()
  await expect(panel.getByText('재기안한 문서', { exact: true })).toBeVisible()
  await expect(peopleField(panel, '결재자')).toBeVisible()
  await expect(routeSteps(panel)).toHaveCount(0)
  await button(panel, '닫기').click()
  await button(page, '내 기안').click()
  const search = page.getByLabel('제목 또는 기안자 검색')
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
  await button(page, '위임 관리').click()
  await button(page, '위임 등록').click()
  await chooseOne(panel, '대결자', '박솔')
  await panel.getByLabel('위임 범위').selectOption('leave')
  await page.keyboard.press('Escape')
  await button(page, '계속 작성').click()
  await expect(panel.getByLabel('위임 범위')).toHaveValue('leave')
  await expect(peopleField(panel, '대결자')).toHaveText('박솔')
  await button(panel, '닫기').click()
  await button(page, '나가기').click()
  await button(panel, '위임 등록').click()
  await expect(peopleField(panel, '대결자')).toHaveText('대결자를 선택해 주세요')
  // The first Escape returns to the list and the second closes it.
  await page.keyboard.press('Escape')
  await expect(button(panel, '위임 등록')).toBeVisible()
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
    await button(page, '위임 등록').click()
    for (const at of [0, 1]) {
      await field.click()
      await list.getByRole('searchbox').fill('김하늘')
      const more = same ? emails[at] : teams[at].name
      await list.getByRole('listitem').filter({ hasText: more }).getByRole('radio').click()
      await expect(field).toHaveText(`김하늘 (${more})`)
    }
    await page.keyboard.press('Escape')
    await button(page, '나가기').click()
    await expect(button(panel, '위임 등록')).toBeVisible()
    await page.keyboard.press('Escape')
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
  await button(page, '휴가 신청').click()
  const panel = dialog(page)
  await panel.getByLabel('휴가 종류').selectOption('personal')
  await panel.getByLabel('시작일', { exact: true }).fill(date)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(date)
  await button(panel, '예상 시간 확인').click()
  await expect(panel.getByText('휴게 제외 신청 시간 · 7시간', { exact: true })).toBeVisible()
  await expect(panel.getByText('예상 차감 시간 · 0분', { exact: true })).toBeVisible()
  await button(panel, '입력 수정').click()
  day.setUTCDate(day.getUTCDate() + 1)
  const after = day.toISOString().slice(0, 10)
  await panel.getByLabel('마지막 날').fill(after)
  await button(panel, '예상 시간 확인').click()
  await expect(panel.getByText('신청 일수 · 3근무일')).toBeVisible()
  await expect(panel.getByText('휴게 제외 신청 시간 · 21시간')).toBeVisible()
  await button(panel, '입력 수정').click()
  await panel.getByLabel('신청 단위').selectOption('quarterDay')
  await panel.getByLabel('근무 시작일').fill(date)
  await panel.getByRole('button', { name: /4구간/ }).click()
  await expect(panel.getByLabel('시작 시간')).toHaveValue(next + 'T04:15')
  await expect(panel.getByLabel('종료 시간')).toHaveValue(next + 'T06:00')
  const unit = panel.getByLabel('신청 단위')
  await unit.selectOption('day')
  await expect(panel.getByLabel('시작일', { exact: true })).toHaveValue(date)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(date)
  await unit.selectOption('quarterDay')
  await expect(panel.getByLabel('근무 시작일')).toHaveValue(date)
  await panel.getByRole('button', { name: /4구간/ }).click()
  await unit.selectOption('halfDay')
  await expect(panel.getByRole('button', { name: /2구간/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByLabel('시작 시간')).toHaveValue(next + 'T01:30')
  await expect(panel.getByLabel('종료 시간')).toHaveValue(next + 'T06:00')
  const second = panel.getByRole('button', { name: /2구간/ })
  await panel.getByLabel('근무 시작일').fill(next)
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByLabel('시작 시간')).toHaveValue(after + 'T01:30')
  await expect(panel.getByLabel('종료 시간')).toHaveValue(after + 'T06:00')
  await expect(button(panel, '예상 시간 확인')).toBeEnabled()
  await panel.getByLabel('근무 시작일').fill('')
  await panel.getByLabel('근무 시작일').fill(date)
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await unit.selectOption('hour')
  await expect(panel.getByLabel('종료 시간')).toHaveValue('')
  await unit.selectOption('quarterDay')
  await panel.getByRole('button', { name: /4구간/ }).click()
  await expect(panel.getByLabel('시작 시간')).toHaveValue(next + 'T04:15')
  await button(panel, '예상 시간 확인').click()
  await expect(panel.getByText('휴게 제외 신청 시간 · 1시간 45분')).toBeVisible()
  await button(panel, '초안 만들기').click()
  await submitAndWithdraw(page, dayText(next))
  await button(panel, '휴가 다시 신청').click()
  await expect(panel.getByLabel('신청 단위')).toHaveValue('quarterDay')
  await expect(panel.getByLabel('시작 시간')).toHaveValue(next + 'T04:15')
  await button(panel, '예상 시간 확인').click()
  await button(panel, '초안 만들기').click()
  await expect(routeSteps(panel)).toHaveText([/김하늘/])
  await button(panel, '닫기').click()
  await retiredChoices(page, next)
}

// A choice the policy no longer offers stays empty. It must not turn into the first one of the list.
async function retiredChoices(page, label) {
  const panel = dialog(page)
  const type = panel.getByLabel('휴가 종류')
  const unit = panel.getByLabel('신청 단위')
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
      .filter({ hasText: dayText(label) })
      .filter({ hasText: '회수' })
      .first()
      .click()
    await button(panel, '휴가 다시 신청').click()
  }
  const estimate = async (expected) => {
    await button(panel, '예상 시간 확인').click()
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
  for (const field of [type, unit]) await expect(field).toHaveValue('')
  await expect(panel.getByText(/항목은 이제 쓸 수 없어요/)).toBeVisible()
  await button(panel, '예상 시간 확인').click()
  for (const text of ['휴가 종류를 선택해 주세요.', '신청 단위를 선택해 주세요.'])
    await expect(panel.getByText(text, { exact: true })).toBeVisible()
  expect(sent).toEqual([])
  await type.selectOption({ index: 1 })
  await unit.selectOption('day')
  await panel.getByLabel('시작일', { exact: true }).fill(label)
  await panel.getByLabel('마지막 날').fill(label)
  await estimate({ leaveType: await type.inputValue(), unit: 'day', workMode: 'fixed' })

  // A slot of a retired unit or another work type has to be picked again, even when the unit itself remains.
  const slots = [
    [{ unit: 'halfDay', workMode: 'shiftNight' }, next, '02:00', '06:00'],
    [{ unit: 'quarterDay', workMode: 'fixed' }, label, '16:00', '18:00'],
  ]
  offer = only('day', 'halfDay')
  for (const [old, date, start, end] of slots) {
    period = { ...old, startsAt: seoul(date, start), endsAt: seoul(date, end) }
    await reopen()
    if (old.unit !== 'halfDay') await unit.selectOption('halfDay')
    await button(panel, '예상 시간 확인').click()
    await expect(panel.getByText('휴가 구간을 다시 선택해 주세요.')).toBeVisible()
    expect(sent).toEqual([])
    await panel.getByRole('button', { name: /2구간/ }).click()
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
  await expect(panel.locator('.biz-facts dt').getByText('신청 단위').locator('+ dd')).toHaveText('하루')
  await expect(unit).toHaveCount(0)
  await expect(panel.getByLabel('시작일', { exact: true })).toHaveValue(label)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(label)
  await estimate({ unit: 'day', startsAt: seoul(label, '09:00'), endsAt: seoul(label, '18:00') })

  // The policy can also change while the form is open.
  period = undefined
  offer = (all) => all
  await reopen()
  await expect(type).toHaveValue('personal')
  offer = (all) => {
    all.leave.leaveTypes = all.leave.leaveTypes.filter((item) => item.code !== 'personal')
    return only('day', 'halfDay')(all)
  }
  await page.evaluate(() => window.dispatchEvent(new Event('mingle:business')))
  for (const field of [type, unit]) await expect(field).toHaveValue('')
  await button(panel, '예상 시간 확인').click()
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
