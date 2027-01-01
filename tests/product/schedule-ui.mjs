import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'
import { choosePeople, peopleField } from './people.mjs'

function organizationFixture(name, organizationType, parentId = null) {
  return { id: `preview-${randomUUID()}`, version: 1, name, organizationType, parentId }
}

async function expectSummary(scope, names) {
  const heading = scope.locator('strong')
  const show = scope.getByRole('button', { name: '전체 보기', exact: true })
  if (names.length < 3) {
    await expect(heading).toHaveText(names.join(' · '))
    await expect(show).toHaveCount(0)
    return
  }
  const brief = `${names[0]} 외 ${names.length - 1}개`
  await expect(heading).toHaveText(brief)
  await expect(show).toHaveAttribute('aria-expanded', 'false')
  await show.press('Enter')
  const hide = scope.getByRole('button', { name: '접기', exact: true })
  const list = scope.getByRole('region', { name: '선택한 조직', exact: true })
  await expect(hide).toHaveAttribute('aria-expanded', 'true')
  await expect(heading).toHaveText(`선택한 조직 ${names.length}개`)
  await expect(list).toBeVisible()
  await expect(list).toHaveText(names.join(' · '))
  if (names.length === 500) {
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await list.press('End')
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  }
  await hide.press('Space')
  await expect(list).toBeHidden()
  await expect(heading).toHaveText(brief)
}

export async function scheduleUI(browser, origin, keys) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const check = (name, root = page) => root.getByRole('checkbox', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const title = `공유 일정 ${randomUUID().slice(0, 8)}`
  const event = page.locator('.msw-grid .mg-schedule-item').filter({ hasText: title }).first()
  // Only the directory response changes. Saved commands must use the original team IDs.
  const teamsRoute = '**/v1/teams?*'
  const parent = organizationFixture('공용본부', 'division')
  // These types deliberately contradict the name suffix and the presence of children.
  const division = organizationFixture('연구소', 'division')
  const team = organizationFixture('운영본부', 'team')
  let children = [organizationFixture('운영지원팀', 'team', team.id)]
  const addParent = async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    data.items = [
      parent,
      division,
      team,
      ...children,
      // Other tests can add descendants to the two real teams. Keep the
      // preview tree deterministic and the actual memberships intact.
      ...data.items
        .filter(({ id }) => id === 'design' || id === 'product')
        .map((item) => ({ ...item, parentId: parent.id })),
    ]
    await route.fulfill({ response, json: data })
  }
  const queries = []
  const recordTeams = (request) => {
    const url = new URL(request.url())
    if (url.pathname !== '/v1/company/calendar' || request.method() !== 'GET') return
    const ids = url.searchParams.getAll('teamIds').flatMap((ids) => ids.split(','))
    queries.push(ids.sort())
  }
  const expectTeams = async (...ids) => {
    await expect.poll(() => queries.at(-1)).toEqual(ids.sort())
    await expect(page.locator('.msw-grid')).toBeVisible()
  }
  const organization = (scope) => {
    const group = scope.getByRole('group', { name: '조직 캘린더', exact: true })
    return {
      group,
      parent: check('공용본부', group),
      expand: button('공용본부 하위 조직', group),
      product: check('제품팀', group),
      design: check('디자인팀', group),
    }
  }
  page.on('request', recordTeams)
  await page.route(teamsRoute, addParent)
  try {
    await loginPage(page, origin, keys, 'min')
    await button('일정').click()
    // The parent groups two authorized calendars. It is not itself a membership.
    const desktop = organization(page)
    await expectTeams('product', 'design')
    await expect(desktop.parent).toBeChecked()
    await expect(desktop.parent).toHaveAccessibleDescription('본부')
    await expect(desktop.product).toHaveAccessibleDescription('팀')
    await expect(desktop.expand).toHaveAttribute('aria-expanded', 'true')
    await desktop.group.getByText('디자인팀', { exact: true }).click()
    await expectTeams('product')
    await expect(desktop.parent).toHaveJSProperty('indeterminate', true)
    await desktop.expand.press('Enter')
    await expect(desktop.expand).toHaveAttribute('aria-expanded', 'false')
    await expect(desktop.product).toBeHidden()
    await expect(desktop.parent).toHaveJSProperty('indeterminate', true)
    await desktop.expand.press('Space')
    await expect(desktop.product).toBeChecked()
    await expect(desktop.design).not.toBeChecked()
    await desktop.expand.click()
    await desktop.parent.press('Space')
    await expectTeams('product', 'design')
    await expect(desktop.parent).toBeChecked()
    await expect(desktop.product).toBeHidden()
    await desktop.group.getByText('공용본부', { exact: true }).click()
    await expectTeams()
    await expect(desktop.parent).not.toBeChecked()
    await expect(desktop.parent).toHaveJSProperty('indeterminate', false)
    await expect(desktop.expand).toHaveAttribute('aria-expanded', 'false')
    await desktop.expand.click()
    await expect(desktop.product).not.toBeChecked()
    await expect(desktop.design).not.toBeChecked()
    await desktop.parent.check()
    await expectTeams('product', 'design')
    await expect(desktop.product).toBeChecked()
    await expect(desktop.design).toBeChecked()

    // A lost connection explains itself in Korean, in place, with a retry.
    await page.route('**/v1/company/calendar?*', (route) => route.abort('internetdisconnected'), { times: 1 })
    await desktop.design.uncheck()
    const failed = page.getByRole('alert').filter({ hasText: '불러오지 못했어요' })
    await expect(failed).toContainText('연결 상태')
    await expect(failed).not.toContainText(/fetch/i)
    await button('다시 시도', failed).click()
    await expectTeams('product')
    await expect(failed).toHaveCount(0)
    await desktop.design.check()
    await expectTeams('product', 'design')

    await button('새 일정').click()
    const shown = (text) => dialog.getByText(text, { exact: true }).filter({ visible: true })
    await expect(shown('공개할 조직을 선택해 주세요.')).toHaveCount(1)
    // No audience yet: saving explains the missing choice instead of a disabled button.
    await button('등록', dialog).click()
    await expect(dialog.locator('#msw-company-audience-list-error')).toHaveText('공개 대상을 선택해 주세요.')
    // The reason is said once, in place of the empty-selection prompt.
    await expect(shown('공개 대상을 선택해 주세요.')).toHaveCount(1)
    await expect(shown('공개할 조직을 선택해 주세요.')).toHaveCount(0)
    const firstTeam = dialog.locator('.msw-audience-card input[type=checkbox]').first()
    await expect(firstTeam).toBeFocused()
    // Focus lands on a box, so a screen reader hears the reason there.
    await expect(firstTeam).toHaveAccessibleDescription('공개 대상을 선택해 주세요.')
    await expect(firstTeam).toHaveAttribute('aria-invalid', 'true')
    const root = check('공용본부', dialog)
    // My own team takes one press. Nothing is chosen before that, because it decides who can see the event.
    await button('내 팀 · 제품팀', dialog).click()
    await expect(check('제품팀', dialog)).toBeChecked()
    await expect(check('디자인팀', dialog)).not.toBeChecked()
    await root.check()
    await expect(dialog.locator('#msw-company-audience-list-error')).toHaveCount(0)
    await expect(dialog.locator('.msw-audience-card [aria-invalid]')).toHaveCount(0)
    await expect(check('제품팀', dialog)).toBeChecked()
    await expect(check('디자인팀', dialog)).toBeChecked()
    const note = dialog.locator('.msw-audience-note')
    const summary = dialog.locator('.msw-public-summary')
    // On a wide screen the list beside the form is the only summary; the box under the form is for phones.
    await expect(summary).toBeHidden()
    const listSummary = (...names) => expectSummary(note, names)
    await listSummary('공용본부 전체')
    const research = check(division.name, dialog)
    const operations = check(team.name, dialog)
    await expect(research).toHaveAccessibleDescription('본부')
    await expect(operations).toHaveAccessibleDescription('팀')
    const row = (name) => dialog.locator('label').filter({ has: check(name) })
    await expect(row(division.name).locator('svg.lucide-building-2')).toBeVisible()
    await expect(row(team.name).locator('svg.lucide-users-round')).toBeVisible()
    await expect(button(`${division.name} 하위 조직`, dialog)).toHaveCount(0)
    await expect(button(`${team.name} 하위 조직`, dialog)).toHaveAttribute('aria-expanded', 'true')
    // The summary follows the tree, even when branches are selected out of order.
    await operations.check()
    await listSummary('공용본부 전체', '운영본부 전체')
    await research.check()
    await listSummary('공용본부 전체', '연구소', '운영본부 전체')
    await expect(check('운영지원팀', dialog)).toBeChecked()
    await operations.uncheck()
    await listSummary('공용본부 전체', '연구소')
    await research.uncheck()
    await check('디자인팀', dialog).uncheck()
    await expect(root).toHaveJSProperty('indeterminate', true)
    const expand = button('공용본부 하위 조직', dialog)
    await expand.click()
    await expect(check('제품팀', dialog)).toBeHidden()
    await expect(root).toHaveJSProperty('indeterminate', true)
    await expand.press('Enter')
    await expect(check('제품팀', dialog)).toBeChecked()
    await expect(check('디자인팀', dialog)).not.toBeChecked()
    await listSummary('제품팀')
    await check('디자인팀', dialog).check()
    // Checking the two children separately must not grant the parent.
    await listSummary('디자인팀', '제품팀')
    await check('디자인팀', dialog).uncheck()
    await dialog.locator('[name=title]').fill(title)
    // Someone outside the audience can be invited, and I am told they will not see the event.
    const staff = api(origin)
    await staff.login('min', keys.min, 'sand')
    const { items: members } = await staff.get('/members')
    await staff.request('DELETE', '/auth/sessions/current', undefined, 204)
    const only = (id, not) =>
      members.find((m) => m.id !== 'min' && m.teamIds.includes(id) && !m.teamIds.includes(not))
    const [inside, outside] = [only('product', 'design'), only('design', 'product')]
    const unseen = dialog.locator('.msw-unseen')
    await choosePeople(peopleField(dialog, '참석자'), inside.displayName)
    await expect(unseen).toHaveText('')
    await choosePeople(peopleField(dialog, '참석자'), outside.displayName)
    await expect(unseen).toHaveText(`${outside.displayName}님은 공개 대상이 아니어서 이 일정을 볼 수 없어요.`)
    // Sharing with the division above reaches both teams; sharing with nobody yet says nothing.
    await root.check()
    await expect(unseen).toHaveText('')
    await root.uncheck()
    await expect(unseen).toHaveText('')
    await check('연구소', dialog).check()
    await expect(unseen).toHaveText(
      `${inside.displayName}님, ${outside.displayName}님은 공개 대상이 아니어서 이 일정을 볼 수 없어요.`,
    )
    await check('연구소', dialog).uncheck()
    await check('제품팀', dialog).check()
    await expect(unseen).toContainText(outside.displayName)
    const creating = page.waitForRequest(
      (req) => req.method() === 'POST' && req.url() === `${origin}/v1/company/events`,
    )
    await button('등록', dialog).click()
    expect((await creating).postDataJSON().audienceTeamIds).toEqual(['product'])
    await expect(event).toBeVisible()
    // The audience used last comes back as one press, unless it is my own team again.
    await button('새 일정').click()
    await expect(button('내 팀 · 제품팀', dialog)).toBeVisible()
    await expect(button(/^최근 · /, dialog)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('mingle.companyCalendar.audience.'))
      localStorage.setItem(key, JSON.stringify(['design', 'product']))
    })
    await button('새 일정').click()
    await button(/^최근 · .+ 외 1$/, dialog).click()
    await expect(check('제품팀', dialog)).toBeChecked()
    await expect(check('디자인팀', dialog)).toBeChecked()
    await page.keyboard.press('Escape')
    await button('나가기').click()
    await expect(dialog).toHaveCount(0)
    await check('내 일정만').check()
    await expect(event).toBeVisible()
    await check('외근·미팅').uncheck()
    await expect(event).toBeHidden()
    await check('외근·미팅').check()
    await event.click()
    await expect(check('제품팀', dialog)).toBeChecked()
    await check('디자인팀', dialog).check()
    await check('제품팀', dialog).uncheck()
    const updating = page.waitForRequest(
      (req) => req.method() === 'PATCH' && req.url().startsWith(`${origin}/v1/company/events/`),
    )
    await button('저장', dialog).click()
    expect((await updating).postDataJSON().audienceTeamIds).toEqual(['design'])
    await expect(dialog).toHaveCount(0)
    await event.click()
    await expect(check('디자인팀', dialog)).toBeChecked()
    await expect(check('제품팀', dialog)).not.toBeChecked()
    await button('일정 취소', dialog).click()
    await button('취소 확정').click()
    await expect(event).toBeHidden()
    await expect(dialog).toHaveCount(0)

    await page.setViewportSize({ width: 390, height: 844 })
    await button('새 일정').click()
    const chooser = page.getByRole('dialog', { name: '일정 공개 대상' })
    // The form comes first. Without an audience nothing is saved, and the reason is said once.
    await expect(dialog.getByLabel('제목', { exact: true })).toBeVisible()
    await expect(chooser).toHaveCount(0)
    await expect(summary).toContainText('공개할 조직을 선택해 주세요.')
    await dialog.locator('[name=title]').fill('공개 대상 없는 일정')
    const refused = []
    const posted = (req) =>
      req.method() === 'POST' && req.url().endsWith('/company/events') && refused.push(1)
    page.on('request', posted)
    await button('등록', dialog).click()
    await expect(summary).toContainText('공개 대상을 선택해 주세요.')
    await expect(shown('공개할 조직을 선택해 주세요.')).toHaveCount(0)
    await expect(button('공개 대상 변경', dialog)).toBeFocused()
    page.off('request', posted)
    expect(refused).toEqual([])
    await button('공개 대상 변경', dialog).click()
    await expect(button('적용', chooser)).toBeDisabled()
    await check('제품팀', chooser).check()
    await button('적용', chooser).click()
    await expect(dialog.locator('.msw-public-summary')).toContainText('제품팀')
    await button('공개 대상 변경', dialog).click()
    await button('초기화', chooser).click()
    await expect(button('적용', chooser)).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog.locator('.msw-public-summary')).toContainText('제품팀')
    await button('취소', dialog).click()
    await button('나가기').click()
    await expect(dialog).toHaveCount(0)
    // Mobile stages the overlay separately. Closing the sheet discards edits,
    // and applying while collapsed keeps the selected child rather than its parent.
    const pick = page.getByRole('button', { name: /^캘린더 선택/ })
    const mobile = organization(dialog)
    await pick.click()
    await expect(mobile.parent).toBeChecked()
    await mobile.design.press('Space')
    await expect(mobile.parent).toHaveJSProperty('indeterminate', true)
    await mobile.expand.click()
    await expect(mobile.product).toBeHidden()
    await expect(mobile.parent).toHaveJSProperty('indeterminate', true)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expectTeams('product', 'design')
    await pick.click()
    await expect(mobile.design).toBeChecked()
    await expect(mobile.product).toBeChecked()
    await mobile.group.getByText('제품팀', { exact: true }).click()
    await mobile.expand.press('Enter')
    await expect(mobile.expand).toHaveAttribute('aria-expanded', 'false')
    await button('적용', dialog).click()
    await expectTeams('design')
    await pick.click()
    await expect(mobile.parent).toHaveJSProperty('indeterminate', true)
    await expect(mobile.design).toBeChecked()
    await expect(mobile.product).not.toBeChecked()
    await mobile.parent.press('Space')
    await expect(mobile.design).toBeChecked()
    await expect(mobile.product).toBeChecked()
    await button('적용', dialog).click()
    await expectTeams('product', 'design')
    await pick.click()
    await button('모두 해제', dialog).click()
    await button('적용', dialog).click()
    await expect(button('캘린더 선택 · 0')).toBeVisible()
    await expectTeams()
    // A single parent can cover 502 children. Excluding one then two children
    // changes the explicit selection to 501 then 500 without hundreds of clicks.
    children = Array.from({ length: 502 }, (_, i) =>
      organizationFixture(`운영${String(i + 1).padStart(3, '0')}팀`, 'team', team.id),
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload()
    await button('일정').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await button('새 일정').click()
    await button('공개 대상 변경', dialog).click()
    const apply = button('적용', chooser)
    const warning = chooser.getByText('조직은 500개까지 선택할 수 있어요.', { exact: true })
    const pending = chooser.locator('.msw-audience-note')
    await check(team.name, chooser).check()
    await expectSummary(pending, ['운영본부 전체'])
    await expect(apply).toBeEnabled()
    await check(children[0].name, chooser).uncheck()
    await expect(pending.locator('strong')).toHaveText('운영002팀 외 500개')
    await expect(warning).toBeVisible()
    await expect(apply).toBeDisabled()
    await check(children[1].name, chooser).uncheck()
    await expect(warning).toBeHidden()
    const selected = children.slice(2).map((child) => child.name)
    await expectSummary(pending, selected)
    await expect(apply).toBeEnabled()
    await apply.click()
    await expectSummary(summary, selected)
    await button('공개 대상 변경', dialog).click()
    await expect(check(children[0].name, chooser)).not.toBeChecked()
    await expect(check(children[1].name, chooser)).not.toBeChecked()
    await expect(check(children.at(-1).name, chooser)).toBeChecked()
    await page.keyboard.press('Escape')
    await button('취소', dialog).click()
    await button('나가기').click()
    await expect(dialog).toHaveCount(0)
    // Catch even an aborted intermediate request with the synthetic parent ID.
    expect(queries.flat()).not.toContain(parent.id)
  } finally {
    page.off('request', recordTeams)
    await page.unroute(teamsRoute, addParent)
    await context.close()
  }
  await liveOrganization(browser, origin, keys)
}

// A separate member session must lose an open detail when its team leaves the audience.
async function liveOrganization(browser, origin, keys) {
  const admin = api(origin)
  await admin.login('min', keys.min, 'sand')
  const tag = randomUUID().slice(0, 8)
  const product = (await admin.get('/admin/teams?limit=100')).items.find((t) => t.id === 'product')
  const parent = await admin.post('/admin/teams', { name: '운영실 ' + tag, organizationType: 'team' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10_000)
  const restore = (team) => admin.patch('/admin/teams/product', { parentId: product.parentId }, team.etag)
  let moved, meeting
  try {
    moved = await admin.patch('/admin/teams/product', { parentId: parent.id }, product.etag)
    const now = Date.now()
    meeting = await admin.post('/company/events', {
      kind: 'meeting',
      title: '조직 이동 ' + tag,
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 30 * 60_000).toISOString(),
      timeZone: 'Asia/Seoul',
      audienceTeamIds: [parent.id],
    })
    await loginPage(page, origin, keys, 'yun')
    await page.getByRole('button', { name: '일정', exact: true }).click()
    const group = page.getByRole('group', { name: '조직 캘린더', exact: true })
    const box = group.getByRole('checkbox', { name: parent.name, exact: true })
    await expect(box).toHaveAccessibleDescription('팀')
    await admin.patch('/admin/teams/' + parent.id, { organizationType: 'division' }, parent.etag)
    await expect(box).toHaveAccessibleDescription('본부')
    const event = page.locator('.msw-grid .mg-schedule-item').filter({ hasText: meeting.title }).first()
    await event.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await restore(moved)
    moved = undefined
    await expect(dialog).toHaveCount(0)
    await expect(event).toHaveCount(0)
    await expect(box).toHaveCount(0)
    await openDetails(page, admin, origin, keys)
  } finally {
    await page.close()
    if (moved) await restore(moved)
    if (meeting)
      await admin.post('/company/events/' + meeting.id + '/cancel', undefined, 200, {
        'If-Match': meeting.etag,
      })
  }
}

// An open detail follows what others save, and never costs what I am typing.
async function openDetails(page, admin, origin, keys) {
  const mine = api(origin)
  await mine.login('yun', keys.yun, 'sand')
  const tag = randomUUID().slice(0, 8)
  const timeZone = 'Asia/Seoul'
  const now = Date.now()
  const at = (days, minutes = 0) => new Date(now + days * 864e5 + minutes * 60_000).toISOString()
  const today = { startsAt: at(0), endsAt: at(0, 30), timeZone }
  // Far enough to be outside every month grid that shows today.
  const later = { startsAt: at(45), endsAt: at(45, 30), timeZone }
  const dialog = page.getByRole('dialog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const entry = (title) => page.locator('.msw-grid .mg-schedule-item').filter({ hasText: title }).first()
  const toast = page.locator('.mg-toast').filter({ hasText: '일정이 변경되었거나 더 이상 볼 수 없어요.' })
  const picked = page.locator('.msw-pick-day[aria-pressed=true]')
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const meeting = (client, title) =>
    client.post('/company/events', { kind: 'meeting', title, audienceTeamIds: ['product'], ...today })
  const change = async (path, body) => admin.patch(path, body, (await admin.get(path)).etag)
  const cancel = async (path) =>
    admin.post(path + '/cancel', undefined, 200, { 'If-Match': (await admin.get(path)).etag })

  // Another month opens on its first day; coming back to this one selects today, not the first.
  await button('다음 달').click()
  await expect(picked.locator('.msw-date')).toHaveText('1')
  await button('이전 달').click()
  await expect(picked).toHaveAttribute('aria-current', 'date')

  // Coming back while the server or the connection fails for a moment keeps the form.
  const visit = await meeting(mine, '거래처 방문 ' + tag)
  const visitPath = '/company/events/' + visit.id
  const place = dialog.locator('[name=location]')
  await entry(visit.title).click()
  await place.fill('작성 중인 장소')
  const month = (url) => url.pathname === '/v1/company/calendar'
  const detail = origin + '/v1' + visitPath
  for (const status of [503, 429, 0]) {
    let asked = 0
    const fail = (route) =>
      status
        ? route.fulfill({ status, json: { code: 'UNAVAILABLE', requestId: randomUUID() } })
        : route.abort('internetdisconnected')
    await page.route(month, fail)
    await page.route(detail, (route) => {
      asked++
      return fail(route)
    })
    await comeBack()
    await expect(page.locator('.msw-calendar button').filter({ hasText: '다시 시도' })).toHaveCount(1)
    await expect(place).toHaveValue('작성 중인 장소')
    await expect.poll(() => asked).toBeGreaterThan(0)
    await page.unroute(month)
    await page.unroute(detail)
    await comeBack()
    await expect(entry(visit.title)).toHaveCount(1)
    await expect(place).toHaveValue('작성 중인 장소')
  }
  // Moved to a month that is not on screen: the form stays and saves on top of the new time.
  await change(visitPath, later)
  await expect(entry(visit.title)).toHaveCount(0)
  await expect(place).toHaveValue('작성 중인 장소')
  await button('저장', dialog).click()
  await expect(dialog).toHaveCount(0)
  const moved = await mine.get(visitPath)
  assert.deepEqual([moved.location, moved.startsAt], ['작성 중인 장소', later.startsAt])
  await button('오늘').click()
  await expect(toast).toHaveCount(0)

  // An event past midnight ends at an earlier time of day than it starts. Everything else about it can change,
  // also its date, on either width.
  const night = (day) => new Date(Date.parse(day + 'T23:50:00+09:00'))
  const seoul = (time) => new Date(time + 9 * 36e5).toISOString().slice(0, 10)
  const tonight = night(seoul(now))
  const past = await mine.post('/company/events', {
    kind: 'meeting',
    title: '심야 배포 ' + tag,
    audienceTeamIds: ['product'],
    startsAt: tonight.toISOString(),
    endsAt: new Date(+tonight + 30 * 60_000).toISOString(),
    timeZone,
  })
  const pastPath = '/company/events/' + past.id
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const item = page.locator('.msw-calendar button:visible').filter({ hasText: past.title }).first()
    await item.click()
    await place.fill('기계실 ' + width)
    await button('저장', dialog).click()
    await expect(dialog).toHaveCount(0)
    const { location, startsAt, endsAt } = await mine.get(pastPath)
    assert.deepEqual([location, startsAt, endsAt], ['기계실 ' + width, past.startsAt, past.endsAt])
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await entry(past.title).click()
  const next = seoul(+tonight + 864e5)
  await dialog.locator('[name=date]').fill(next)
  await button('저장', dialog).click()
  await expect(dialog).toHaveCount(0)
  const put = await mine.get(pastPath)
  assert.deepEqual(
    [put.startsAt, put.endsAt].map((time) => Date.parse(time)),
    [+night(next), +night(next) + 30 * 60_000],
  )
  await mine.post(pastPath + '/cancel', undefined, 200, { 'If-Match': put.etag })

  // Somebody else's event is read only, and shows the newest version wherever it moved.
  const notice = await meeting(admin, '사내 점검 ' + tag)
  const noticePath = '/company/events/' + notice.id
  await entry(notice.title).click()
  const title = dialog.locator('[name=title]')
  await expect(title).toBeDisabled()
  await change(noticePath, { title: '점검 변경 ' + tag })
  await expect(title).toHaveValue('점검 변경 ' + tag)
  await change(noticePath, { title: '점검 연기 ' + tag, ...later })
  await expect(title).toHaveValue('점검 연기 ' + tag)
  await expect(title).toBeDisabled()
  await expect(entry('점검')).toHaveCount(0)
  // Cancelled: the detail closes, as it does when I may no longer see it.
  await cancel(noticePath)
  await expect(dialog).toHaveCount(0)
  await expect(toast).toBeVisible()
  await cancel(visitPath)

  // A team event, in the company calendar and in the team's own.
  for (const own of [false, true]) {
    if (own) {
      await button('업무').click()
      await page
        .getByRole('complementary')
        .getByRole('button', { name: /제품팀/ })
        .click()
      await button('캘린더').click()
    }
    const event = await mine.post('/teams/product/events', { title: '팀 회의 ' + tag + own, ...today })
    const path = '/events/' + event.id
    const heading = dialog.getByLabel('일정 제목', { exact: true })
    await entry(event.title).click()
    await expect(heading).toHaveValue(event.title)
    await change(path, { title: '바뀐 회의 ' + tag })
    await expect(heading).toHaveValue('바뀐 회의 ' + tag)
    // Editing starts from what is shown. From then on my input stays until I save it.
    await button('일정 수정', dialog).click()
    await expect(heading).toHaveValue('바뀐 회의 ' + tag)
    await heading.fill('내가 고친 회의 ' + tag)
    await change(path, { title: '또 바뀐 회의 ' + tag, ...later })
    await expect(entry('회의 ' + tag)).toHaveCount(0)
    await expect(heading).toHaveValue('내가 고친 회의 ' + tag)
    await button('저장', dialog).click()
    await expect(dialog).toHaveCount(0)
    const saved = await mine.get(path)
    assert.deepEqual([saved.title, saved.startsAt], ['내가 고친 회의 ' + tag, later.startsAt])
    await button('오늘').click()
    await change(path, today)
    await entry(saved.title).click()
    await expect(button('일정 수정', dialog)).toBeVisible()
    await cancel(path)
    await expect(dialog.getByText(/^취소된 일정 · /)).toBeVisible()
    await expect(button('일정 수정', dialog)).toHaveCount(0)
    await button('일정 상세 닫기', dialog).click()
    await expect(dialog).toHaveCount(0)
  }
  await mine.request('DELETE', '/auth/sessions/current', undefined, 204)
}
