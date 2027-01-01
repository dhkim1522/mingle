import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish } from './home.mjs'
import { loginPage } from './managed-login.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seoulDay = (days = 0) => new Date(Date.now() + 9 * 3600000 + days * 86400000).toISOString().slice(0, 10)
const week = {
  workdays: [1, 2, 3, 4, 5],
  enabledModes: ['fixed'],
  enabledLocations: ['office'],
  dailyMinutes: 480,
  allowOvernight: false,
  schedules: [
    {
      mode: 'fixed',
      window: { start: '09:00', end: '18:00', endsNextDay: false },
      breaks: [{ start: '12:00', end: '13:00', endsNextDay: false }],
    },
  ],
  targetTeamIds: [],
}

/** Each refusal has its own code, so the screen can point at the field to correct. Nothing is saved. */
async function refusals(admin) {
  const team = (name, parentId) => admin.post('/admin/teams', { name, ...(parentId && { parentId }) })
  const product = await team('제품팀')
  const design = await team('디자인팀')
  assert.equal(await admin.post('/admin/teams', { name: '제품팀' }, 409), 'TEAM_EXISTS')
  const renamed = admin.patch('/admin/teams/' + design.id, { name: '제품팀' }, design.etag, 409)
  assert.equal(await renamed, 'TEAM_EXISTS')
  // The same name is fine under another team.
  await team('제품팀', design.id)
  const sales = await team('영업팀')

  const path = '/admin/policies/work'
  const body = { rules: week, reason: '첫 발행' }
  const past = { ...body, effectiveFrom: seoulDay(-1) }
  assert.equal(await admin.request('PUT', path, past, 409, { 'If-Match': '"v0"' }), 'POLICY_DATE_PAST')
  assert.equal((await admin.get(path)).rules, null)

  const both = await admin.colleague('both', '민하늘', [product.id, design.id])
  const own = async (id, status = 200) => {
    const now = await admin.get(path + '?teamId=' + id)
    const policy = { ...body, effectiveFrom: seoulDay(), rules: { ...week, targetTeamIds: [id] } }
    return admin.request('PUT', path, policy, status, match(now))
  }
  await own(product.id)
  assert.equal(await own(design.id, 409), 'POLICY_CONFLICT')
  await own(sales.id)
  // An account can not hold two teams that each have a policy of their own, issued or moved.
  const teamIds = [product.id, sales.id]
  const roles = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
  const person = {
    username: 'clash',
    displayName: '한가람',
    personalEmail: 'clash@example.com',
    teamIds,
    roles,
  }
  assert.equal(await admin.post('/admin/accounts', { accounts: [person] }, 409), 'POLICY_CONFLICT')
  const member = '/admin/members/' + both.id
  const held = await admin.get(member)
  assert.equal(await admin.patch(member, { teamIds, roles }, held.etag, 409), 'POLICY_CONFLICT')
  assert.deepEqual((await admin.get(member)).teamIds, held.teamIds)
}

/** Leave and approval start from the usual choices, and publishing them asks for nothing more. */
async function defaults(browser, origin, admin) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const today = seoulDay()
  const release = async () => {
    await expect(page.getByLabel('적용 시작일')).toHaveValue(today)
    await expect(page.getByLabel('변경 사유')).toHaveCount(0)
    await button('변경 검토').click()
    await expect(dialog.getByText('첫 발행', { exact: true })).toBeVisible()
    await expect(dialog.getByText('변경 사유', { exact: true })).toHaveCount(0)
    await button('정책 발행', dialog).click()
  }
  try {
    await loginPage(page, origin, { [admin.email]: admin.password }, admin.email, '/admin')
    await button('근태 설정').first().click()
    await button('휴가').click()
    await expect(page.getByText('정책을 발행해야 구성원이 휴가를 신청할 수 있어요.')).toBeVisible()
    await release()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByLabel('변경 사유')).toBeVisible()
    const leave = await admin.get('/admin/policies/leave')
    assert.equal(leave.effectiveFrom, today)
    assert.deepEqual(leave.rules.enabledUnits, ['day'])
    const [annual, ...rest] = leave.rules.leaveTypes
    assert.equal(rest.length, 0)
    // The company decides how many days there are, so none are filled in.
    assert.deepEqual(
      [annual.name, annual.grantMode, annual.paid, annual.usesBalance, annual.periodGrantMinutes],
      ['연차', 'manual', true, true, undefined],
    )

    await button('결재 설정').first().click()
    await expect(page.getByText('정책을 발행해야 구성원이 결재를 요청할 수 있어요.')).toBeVisible()
    // Someone else publishes first: this is a change now, so the reason is asked for after all.
    await publish(admin, 'approval', {
      enabledModes: ['sequential', 'reference'],
      parallelRule: 'all',
      amountRoutes: [],
    })
    await release()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('변경 사유를 입력해 주세요.')).toBeVisible()
    await expect(page.getByLabel('적용 시작일')).toHaveValue(today)
    await page.getByLabel('변경 사유').fill('순차 결재만 사용')
    await button('변경 검토').click()
    await expect(dialog.getByText(/^다른 관리자가 먼저 정책을 변경했어요/)).toBeVisible()
    await button('재발행', dialog).click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual((await admin.get('/admin/policies/approval')).rules.enabledModes, ['sequential'])
  } finally {
    await page.close()
  }
}

export async function firstPolicies(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '첫 정책')
  await refusals(admin)
  await defaults(browser, origin, admin)
}
