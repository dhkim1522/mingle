import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { loginPage } from './managed-login.mjs'
import { lastWeek, longAgo, pastShift, settleFrom } from './missed-shifts.mjs'
import { simulatePush } from './notifications.mjs'

const wrong = '시각을 09:30처럼 입력해 주세요.'
const clock = (at) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }).format(
    new Date(at),
  )

// Every form that asks for a time takes bare digits on a computer and the picker of the device on a phone.
export async function timeInput(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '시각')
  await publish(admin, 'work', workRules)
  const team = await admin.post('/admin/teams', { name: '운영팀' })
  const member = await admin.colleague('timed', '한여름', [team.id])
  await longAgo(origin, admin.tenantId)
  const [first, second] = lastWeek()
  await settleFrom(origin, admin, first)
  await pastShift(origin, member, first, '09:00', '18:00')
  await pastShift(origin, member, second, '09:00', '18:00')

  for (const touch of [false, true]) {
    const scene = { origin, touch, first: touch ? second : first }
    const open = async (person, path) => {
      const context = await browser.newContext({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        hasTouch: touch,
        isMobile: touch,
      })
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      if (person === member) await simulatePush(page)
      await loginPage(page, origin, { [person.email]: person.password }, person.email, path)
      return page
    }
    const page = await open(member)
    const manager = await open(admin, '/admin')
    try {
      await schedule(page, scene)
      await correction(page, scene)
      await quietHours(page, scene)
      if (!touch) for (const slip of policySlips) await slip(manager)
      await policy(manager, scene)
    } finally {
      await page.context().close()
      await manager.context().close()
    }
  }
}

const button = (root, name) => root.getByRole('button', { name, exact: true })
/** Types digits as a person would, or picks the time on a phone. */
async function enter(field, digits, time, touch) {
  if (touch) return field.fill(time)
  await field.click()
  await field.pressSequentially(digits)
  await expect(field).toHaveValue(digits)
}
const kind = (field, touch) => expect(field).toHaveAttribute('type', touch ? 'time' : 'text')
const shot = async (page, name) => {
  const folder = process.env.MINGLE_TIME_SHOTS
  if (folder) await page.screenshot({ path: `${folder}/${name}-${page.viewportSize().width}.png` })
}

async function schedule(page, { touch }) {
  const dialog = page.getByRole('dialog').last()
  if (touch) await button(page, '더보기').click()
  await button(page, '일정').click()
  await button(page, '새 일정').first().click()
  if (touch) {
    await button(dialog, '공개 대상 변경').click()
    await dialog.getByRole('checkbox', { name: '운영팀' }).check()
    await button(dialog, '적용').click()
  } else await dialog.getByRole('checkbox', { name: '운영팀' }).check()
  await dialog.getByLabel('제목').fill('배포 점검')
  const start = dialog.getByLabel('시작 시간')
  const end = dialog.getByLabel('종료 시간')
  await kind(start, touch)
  await start.fill('10:00')
  await end.fill('11:00')
  // The end keeps its distance from the start, also when only digits were typed.
  await enter(start, '930', '09:30', touch)
  await page.keyboard.press('Tab')
  await expect(start).toHaveValue('09:30')
  await expect(end).toHaveValue('10:30')
  let sent = 0
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/v1/company/events')) sent++
  })
  if (!touch) {
    await enter(end, '2570')
    // The list lies over the save button. The first press outside closes it.
    await expect(dialog.getByText(wrong)).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(end).toHaveAttribute('aria-invalid', 'true')
    await expect(end).toHaveValue('2570')
    await expect(dialog.locator('.mg-field-error')).toHaveText(wrong)
    await button(dialog, '등록').click()
    await expect(end).toBeFocused()
    await expect(dialog.locator('.mg-field-error').filter({ hasText: wrong })).toHaveCount(1)
    assert.equal(sent, 0)
    await end.click()
    await expect(page.getByRole('option', { name: '09:00', exact: true })).toBeInViewport({ ratio: 1 })
    await shot(page, 'schedule-list')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  }
  await enter(end, '1145', '11:45', touch)
  await expect(end).not.toHaveAttribute('aria-invalid')
  await shot(page, 'schedule')
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith('/v1/company/events'),
  )
  await press(page, button(dialog, '등록'))
  const response = await saved
  assert.equal(response.status(), 201)
  const body = response.request().postDataJSON()
  assert.deepEqual([clock(body.startsAt), clock(body.endsAt)], ['09:30', '11:45'])
  await expect(dialog).toHaveCount(0)
}

async function correction(page, { touch, first }) {
  const dialog = page.getByRole('dialog')
  if (touch) await button(page, '더보기').click()
  await button(page, '근태').click()
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
  if (first.slice(0, 7) < today.slice(0, 7)) await button(page, '이전 달').click()
  const day = `${Number(first.slice(5, 7))}월 ${Number(first.slice(8))}일`
  await page.getByRole('button', { name: new RegExp(`${day} .*09:00 ~ 18:00`) }).click()
  const start = dialog.getByLabel('출근 시각')
  const end = dialog.getByLabel('퇴근 시각')
  await kind(end, touch)
  await expect(end).toHaveValue('18:00')
  if (!touch) {
    await end.click()
    await expect(page.getByRole('option', { name: '18:00', exact: true })).toBeInViewport({ ratio: 1 })
    await shot(page, 'correction-list')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await expect(dialog).toBeVisible()
    // An end before the start is still the day after.
    await enter(end, '0200')
    await expect(dialog.getByText('퇴근 시각 · 다음 날')).toBeVisible()
    await page.keyboard.press('Escape')
    // What cannot be read does not fall back to the time before it.
    await enter(end, '2570')
    await page.keyboard.press('Tab')
    await dialog.getByLabel('정정 사유').fill('회의가 길어짐')
    await press(page, button(dialog, '정정 요청'))
    await expect(dialog.locator('.mg-field-error')).toHaveText(wrong)
    await expect(end).toBeFocused()
    await shot(page, 'correction-error')
  } else await shot(page, 'correction')
  await dialog.getByLabel('정정 사유').fill('회의가 길어짐')
  await enter(start, '852', '08:52', touch)
  await page.keyboard.press('Tab')
  await enter(end, '2010', '20:10', touch)
  const saved = page.waitForResponse((response) => response.url().endsWith('/correction-requests'))
  await press(page, button(dialog, '정정 요청'))
  const response = await saved
  assert.equal(response.status(), 201)
  const body = response.request().postDataJSON()
  assert.deepEqual([clock(body.requestedStart), clock(body.requestedEnd)], ['08:52', '20:10'])
  await expect(dialog).toHaveCount(0)
}

async function quietHours(page, { origin, touch }) {
  const dialog = page.getByRole('dialog')
  const save = () => press(page, button(dialog, '저장'))
  await button(page, '알림').click()
  await button(page, '알림 설정').click()
  await dialog.getByRole('switch', { name: '이 기기 푸시 알림' }).click()
  await dialog.getByRole('switch', { name: '방해 금지' }).click()
  const start = dialog.getByLabel('시작 시간')
  const end = dialog.getByLabel('종료 시간')
  await kind(end, touch)
  if (!touch) {
    await enter(end, '730')
    await page.keyboard.press('Escape')
    await expect(dialog.getByText(/다음 날 08:00에/)).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(dialog.getByText(/다음 날 07:30에/)).toBeVisible()
    await enter(start, '99')
    await page.keyboard.press('Escape')
    await save()
    await expect(dialog.locator('.mg-field-error')).toHaveText(wrong)
    await expect(start).toBeFocused()
    // Letters can never be a time, so they are reported while typing.
    await start.fill('밤')
    await expect(start).toHaveAttribute('aria-invalid', 'true')
    // A shorter period takes the ‘다음 날’ line away while the switch below or beside it is pressed.
    await enter(start, '7')
    await press(page, dialog.getByRole('button', { name: '토요일', exact: true }))
    await expect(start).toHaveValue('07:00')
    await dialog.getByRole('button', { name: '토요일', exact: true }).click()
    await enter(start, '2145')
    await expect(start).not.toHaveAttribute('aria-invalid')
  } else {
    await end.fill('07:30')
    await start.fill('21:45')
  }
  await shot(page, 'quiet-hours')
  const saved = page.waitForResponse(
    (response) =>
      response.url().startsWith(origin + '/v1/notifications/devices/') &&
      response.request().method() === 'PUT',
  )
  await save()
  const response = await saved
  assert.equal(response.status(), 200)
  const { options } = response.request().postDataJSON()
  assert.deepEqual([options.start, options.end], ['21:45', '07:30'])
  await expect(dialog).toHaveCount(0)
}

/** Presses a button with a real mouse. Nothing may move between the press and the release. */
async function press(page, target) {
  if (await page.getByRole('listbox').count()) await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await target.scrollIntoViewIfNeeded()
  const before = await target.boundingBox()
  // The upper edge is the first to slip away when a line appears above.
  await page.mouse.move(before.x + before.width / 2, before.y + 5)
  await page.mouse.down()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const during = await target.boundingBox()
  await page.mouse.up()
  assert.deepEqual(during, before, 'the page moved under the pointer')
}
async function openPolicy(page, mode) {
  await page.reload()
  await button(page, '근태 설정').first().click()
  await page.getByRole('radio', { name: mode, exact: true }).check()
  const removals = page.getByRole('button', { name: /^휴게 \d+ 삭제$/ })
  while (await removals.count()) await removals.first().click()
}
const named = (page, name) => page.getByLabel(new RegExp(`^${name}`))
async function onlyWrong(page, name) {
  await expect(named(page, name)).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('[aria-invalid="true"]')).toHaveCount(1)
  await expect(page.locator('.mg-field-error')).toHaveText(wrong)
}

// Mistakes in the work schedule, where several times share one reason. Nothing is saved here.
export const policySlips = [
  async function pressAfterTyping(page) {
    const review = button(page, '변경 검토')
    for (const width of [1440, 900]) {
      await page.setViewportSize({ width, height: 900 })
      await openPolicy(page, '고정 출퇴근')
      await named(page, '근무 시작').fill('22:00')
      await named(page, '근무 종료').fill('23:00')
      await enter(named(page, '근무 종료'), '600')
      await press(page, button(page, '휴게 추가'))
      await expect(named(page, '휴게 1 시작')).toHaveCount(1)
      await expect(page.getByText('다음 날 06:00에 끝나요.', { exact: true })).toBeVisible()
      // The review button stands under the schedule on a narrow window. It sees the time just typed.
      await openPolicy(page, '고정 출퇴근')
      await named(page, '근무 시작').fill('22:00')
      await named(page, '근무 종료').fill('23:00')
      await enter(named(page, '근무 종료'), '600')
      await press(page, review)
      await expect(page.getByText('적용 시작일을 선택해 주세요.')).toBeVisible()
      await expect(named(page, '근무 종료')).toHaveValue('06:00')
    }
    await page.setViewportSize({ width: 1440, height: 900 })
  },
  async function markOnlyTheWrongTime(page) {
    await openPolicy(page, '시차·유연근무')
    await named(page, '근무 시작').fill('09:00')
    await named(page, '근무 종료').fill('18:00')
    for (const name of ['근무 종료', '근무 시작']) {
      await named(page, name).fill('밤')
      await onlyWrong(page, name)
      await page.keyboard.press('Tab')
      await onlyWrong(page, name)
      await named(page, name).fill(name === '근무 시작' ? '09:00' : '18:00')
      await expect(page.locator('.mg-field-error')).toHaveCount(0)
    }
    await named(page, '가장 이른 출근').fill('08:00')
    await named(page, '가장 늦은 출근').fill('오전')
    await onlyWrong(page, '가장 늦은 출근')
    await named(page, '가장 늦은 출근').fill('10:00')
    // An empty neighbour is not blamed for what was typed beside it.
    await button(page, '휴게 추가').click()
    await named(page, '휴게 1 종료').fill('밤')
    await onlyWrong(page, '휴게 1 종료')
    await page.keyboard.press('Tab')
    await onlyWrong(page, '휴게 1 종료')
  },
  async function removeAWrongBreak(page) {
    await openPolicy(page, '고정 출퇴근')
    await button(page, '휴게 추가').click()
    await button(page, '휴게 추가').click()
    await enter(named(page, '휴게 1 시작'), '2570')
    await press(page, button(page, '휴게 1 삭제'))
    await expect(named(page, '휴게 2 시작')).toHaveCount(0)
    await expect(named(page, '휴게 1 시작')).toHaveValue('')
    // Typing goes on in the same field while its row is saved again and again.
    await enter(named(page, '휴게 1 시작'), '12:00')
    await expect(named(page, '휴게 1 시작')).toBeFocused()
  },
]

async function policy(page, { touch }) {
  const dialog = page.getByRole('dialog')
  const area = button(page, '근태 설정').first()
  await area.waitFor()
  await area.click()
  await page.getByRole('radio', { name: '시차·유연근무', exact: true }).check()
  // An error under a field adds its words to the text of the label.
  const field = (name) => page.getByLabel(new RegExp(`^${name}`))
  await kind(field('근무 시작'), touch)
  await enter(field('근무 시작'), '930', '09:30', touch)
  await page.keyboard.press('Tab')
  await enter(field('근무 종료'), '1830', '18:30', touch)
  await page.keyboard.press('Tab')
  await expect(page.getByText('하루 9시간 · 휴게 제외', { exact: true })).toBeVisible()
  await button(page, '휴게 추가').click()
  await enter(field('휴게 1 시작'), '1215', '12:15', touch)
  await page.keyboard.press('Tab')
  await enter(field('휴게 1 종료'), '13', '13:00', touch)
  await page.keyboard.press('Tab')
  await expect(field('휴게 1 종료')).toHaveValue('13:00')
  await enter(field('가장 이른 출근'), '8', '08:00', touch)
  await page.keyboard.press('Tab')
  await enter(field('가장 늦은 출근'), '1030', '10:30', touch)
  await page.keyboard.press('Tab')
  const daily = page.getByLabel('하루 기준 근무 시간 (분)')
  if (await daily.count()) await daily.fill('495')
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
  await page.getByLabel('적용 시작일').fill(day)
  await page.getByLabel('변경 사유').fill('출근 시각을 넓힘')
  if (!touch)
    for (const [name, typed, right] of [
      ['근무 종료', '2570', '1830'],
      ['휴게 1 시작', '1290', '1215'],
      ['가장 늦은 출근', '1099', '1030'],
    ]) {
      const bad = field(name)
      await enter(bad, typed)
      await page.keyboard.press('Tab')
      // The reason stands by the time that cannot be read, and is still there on saving.
      for (const step of ['left', 'saved']) {
        await expect(page.locator('.mg-field-error'), `${name} ${step}`).toHaveText(wrong)
        await expect(bad).toHaveAttribute('aria-invalid', 'true')
        await expect(page.locator('[aria-invalid="true"]')).toHaveCount(1)
        if (step === 'left') await button(page, '변경 검토').click()
      }
      await expect(dialog).toHaveCount(0)
      if (name === '휴게 1 시작') await shot(page, 'policy-error')
      await enter(bad, right)
      await page.keyboard.press('Tab')
      await expect(page.locator('.mg-field-error')).toHaveCount(0)
    }
  await shot(page, 'policy')
  await button(page, '변경 검토').click()
  const saved = page.waitForResponse(
    (response) => response.url().includes('/v1/admin/policies/') && response.request().method() !== 'GET',
  )
  await button(dialog, '정책 발행').click()
  const response = await saved
  assert.ok(response.ok(), String(response.status()))
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await button(page, '근태 설정').first().click()
  const shown = {
    '근무 시작': '09:30',
    '근무 종료': '18:30',
    '휴게 1 시작': '12:15',
    '휴게 1 종료': '13:00',
    '가장 이른 출근': '08:00',
    '가장 늦은 출근': '10:30',
  }
  for (const [name, time] of Object.entries(shown)) await expect(field(name)).toHaveValue(time)
  if (touch) return
  // The phone starts again from the usual week.
  await page.getByRole('radio', { name: '고정 출퇴근', exact: true }).check()
  await field('근무 시작').fill('09:00')
  await field('근무 종료').fill('18:00')
  await page.getByLabel('적용 시작일').fill(day)
  await page.getByLabel('변경 사유').fill('되돌림')
  await button(page, '변경 검토').click()
  await button(dialog, '정책 발행').click()
  await expect(dialog).toHaveCount(0)
}
