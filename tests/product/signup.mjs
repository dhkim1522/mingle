import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const fill = (parent, name, v) => parent.locator('input[name=' + name + ']').fill(v)
const noRoles = { admin: false, hrAll: false, leadTeamIds: [], hrTeamIds: [] }
const waiting = (page) => page.getByRole('heading', { name: '조직 초대가 필요해요' })

export async function signup(browser, origin, keys) {
  const member = api(origin),
    admin = api(origin)
  const email = randomUUID() + '@example.org'
  const account = { email, password: randomUUID(), displayName: '초대 전' }
  await member.post('/auth/register', { ...account, roles: { ...noRoles, admin: true } }, 422)
  await member.post('/auth/register', { ...account, tenantId: 'sand', teamIds: ['product'] }, 422)
  await member.post('/auth/register', { ...account, displayName: '  ' }, 422)
  await member.post('/auth/register', { ...account, email: email.toUpperCase() })
  assert.equal((await member.get('/auth/account')).email, email)
  assert.equal((await member.get('/auth/memberships')).items.length, 0)
  await api(origin).post('/auth/register', { ...account, password: randomUUID() }, 409)
  await api(origin).login(email, account.password)
  const list = await admin.login('min', keys.min, 'sand')
  const membershipId = list.find((m) => m.tenantId === 'sand').membershipId
  const forged = { 'X-Membership-Id': membershipId }
  await member.post('/auth/sessions', { membershipId }, 404)
  for (const route of ['/me', '/rooms', '/members', '/admin/overview', '/hr/records', '/notifications']) {
    await member.get(route, 409, forged)
  }
  await member.post('/realtime/tickets', undefined, 409, forged)
  const path = '/admin/invitations'
  const grant = { email, roles: noRoles, teamIds: ['product'] }
  const key = { 'Idempotency-Key': randomUUID() }
  const invitation = await admin.post(path, grant, 201, key)
  assert.ok(invitation.inviteUrl?.startsWith(origin + '/invite#token='))
  assert.ok(!(await admin.post(path, grant, 201, key)).inviteUrl)
  assert.ok((await admin.get(path)).items.every((i) => !i.inviteUrl))
  assert.equal((await member.get('/auth/memberships')).items.length, 0)
  const token = invitation.inviteUrl.split('#token=')[1]
  await admin.post('/invitations/preview', { token }, 422)
  await member.post('/invitations/preview', { token }, 200)
  await admin.post(path + '/' + invitation.id + '/revoke', undefined, 200, { 'If-Match': invitation.etag })
  await member.post('/invitations/accept', { token }, 422)
  assert.equal((await member.get('/auth/memberships')).items.length, 0)
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } })
  const manager = await browser.newPage()
  const registered = randomUUID() + '@example.org',
    password = randomUUID()
  const requests = [],
    issues = []
  page.on('request', (req) => {
    const { pathname } = new URL(req.url())
    if (pathname.startsWith('/v1/')) requests.push(pathname)
  })
  page.on('pageerror', (e) => issues.push(e.name))
  page.setDefaultTimeout(7500)
  manager.setDefaultTimeout(7500)
  try {
    await page.goto(origin + '/login')
    await page.getByRole('link', { name: '회원가입' }).click()
    await expect(page).toHaveURL(origin + '/signup')
    await fill(page, 'displayName', '가입 확인')
    await fill(page, 'email', registered)
    await fill(page, 'password', password)
    await fill(page, 'confirm', password)
    await button(page, '계정 만들기').click()
    await expect(waiting(page)).toBeVisible()
    await expect(page.getByText(registered)).toBeVisible()
    await expect(page.getByRole('navigation', { name: '업무 공간' })).toHaveCount(0)
    assert.ok(
      await page
        .locator('.mw-back')
        .evaluate((el) => el.inert && getComputedStyle(el).filter.includes('blur(')),
    )
    await page.reload()
    await expect(waiting(page)).toBeVisible()
    await button(page, '로그아웃').click()
    await fill(page, 'email', registered)
    await fill(page, 'password', password)
    await button(page, '로그인').click()
    await expect(waiting(page)).toBeVisible()
    await page.goto(origin + '/admin')
    await expect(waiting(page)).toBeVisible()
    await fill(page, 'link', 'https://example.org/invite#token=other')
    await button(page, '초대 확인').click()
    await expect(page.getByText(/링크 전체를 붙여/)).toBeVisible()
    assert.ok(requests.every((url) => url.startsWith('/v1/auth/')))
    await manager.goto(origin + '/admin')
    await fill(manager, 'email', 'min@mingle.test')
    await fill(manager, 'password', keys.min)
    await button(manager, '로그인').click()
    await button(manager, '모래상자').click()
    await button(manager, '초대 관리').click()
    await button(manager, '구성원 초대').click()
    const modal = manager.getByRole('dialog')
    await fill(modal, 'email', registered)
    await modal
      .locator('fieldset')
      .filter({ hasText: '소속 팀' })
      .getByRole('checkbox', { name: '제품팀', exact: true })
      .click()
    await button(modal, '초대 내용 확인').click()
    await button(modal, '초대 링크 만들기').click()
    await expect(button(modal, '초대 링크 복사')).toBeVisible()
    const link = await modal.getByLabel('초대 링크', { exact: true }).inputValue()
    assert.ok(link.startsWith(origin + '/invite#token='))
    await button(modal, '완료').click()
    await button(page, '소속 새로고침').click()
    await expect(waiting(page)).toBeVisible()
    await fill(page, 'link', link)
    await button(page, '초대 확인').click()
    await expect(page.getByText('모래상자', { exact: true })).toBeVisible()
    await button(page, '초대 수락').click()
    await expect(page.getByRole('navigation', { name: '업무 공간' })).toBeVisible()
    await expect(waiting(page)).toHaveCount(0)
    await expect(button(page, '고객사 관리')).toHaveCount(0)
    assert.deepEqual(issues, [])
  } finally {
    await page.close()
    await manager.close()
  }
}
