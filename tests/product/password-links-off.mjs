import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture, loginPage } from './managed-login.mjs'

// Several accounts are one line each. A password is copied for one person at a time, and its line shows it.
async function handOver(page, dialog, button, width) {
  const lines = ['아이디,이름,부서', `bulka${width},가상 하나,제품팀`, `bulkb${width},가상 둘,제품팀`]
  await button('일괄 발급').click()
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'two.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\r\n')) })
  await button('2명 계정 발급').click()
  await expect(dialog).toHaveAccessibleName('계정 발급 완료')
  const people = dialog.locator('.ma-issued-list > li')
  await expect(people).toContainText(['가상 하나 · 제품팀', '가상 둘 · 제품팀'])
  await expect(page.locator('.mg-toast')).toHaveCount(0)
  await expect(button('전체 복사')).toHaveCount(0)
  const copy = button('가상 하나 비밀번호 복사')
  await copy.click()
  await expect(copy.locator('.lucide-check')).toBeVisible()
  await expect(button('가상 둘 비밀번호 복사').locator('.lucide-copy')).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  await expect(dialog.getByText(copied, { exact: true })).toHaveCount(0)
  await button('가상 하나 비밀번호 표시').click()
  await expect(dialog.getByText(copied, { exact: true })).toBeVisible()
  // A browser that refuses to copy shows the password to be selected instead.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(Error('denied'))
  })
  await button('가상 둘 비밀번호 복사').click()
  await expect(people.nth(1).locator('code')).toBeVisible()
  await button('완료').click()
  await expect(dialog).toHaveCount(0)
}

export async function passwordLinksOff(browser, origin, keys) {
  assert.equal((await fetch(origin + '/health/ready')).status, 200)
  const anonymous = api(origin)
  const token = randomUUID() + '.' + 'x'.repeat(43)
  const email = 'offtest@sand.mingle.test'
  for (const [name, body] of Object.entries({
    request: { email },
    check: { token },
    complete: { token, newPassword: randomUUID() },
  }))
    await anonymous.post('/auth/password-links/' + name, body, 404)
  const admin = api(origin)
  await admin.login('min', keys.min, 'sand')
  await admin.post('/auth/recovery-email', { email: 'min@example.com', password: keys.min }, 404)
  await admin.post('/auth/recovery-email/confirm', { code: '123456' }, 404)
  const staff = api(origin)
  await staff.login('yun', keys.yun, 'sand')
  assert.deepEqual(Object.keys(await staff.get('/auth/security')).sort(), ['email', 'otherSessions'])
  const account = {
    username: 'offtest',
    displayName: '가상 직원',
    teamIds: ['product'],
    roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
  }
  await admin.post('/admin/accounts', { accounts: [{ ...account, personalEmail: 'bad' }] }, 422)
  // Collected while links are off, but never used for delivery until they are enabled.
  const {
    accounts: [kept],
  } = await admin.post('/admin/accounts', {
    accounts: [{ ...account, username: 'offkept', personalEmail: 'offkept@example.com' }],
  })
  assert.ok(kept.temporaryPassword && !kept.maskedEmail)
  assert.ok(!(await admin.get('/admin/members/' + kept.id)).emailDelivery)
  await fixture(origin, async (db) => {
    const { rowCount } = await db.query(
      'SELECT 1 FROM accounts WHERE email=$1 AND personal_email=$2 AND link_nonce IS NULL AND mail_due IS NULL',
      ['offkept@sand.mingle.test', 'offkept@example.com'],
    )
    assert.equal(rowCount, 1)
  })
  const {
    accounts: [issued],
  } = await admin.post('/admin/accounts', { accounts: [account] })
  assert.ok(issued.temporaryPassword && !issued.maskedEmail)
  assert.deepEqual([issued.displayName, issued.team, issued.role], [account.displayName, '제품팀', '구성원'])
  const path = '/admin/members/' + issued.id
  const member = await admin.get(path)
  assert.ok(!member.emailDelivery)
  const {
    accounts: [replacement],
  } = await admin.post(path + '/temporary-password', { password: keys.min }, 201, { 'If-Match': member.etag })
  assert.ok(replacement.temporaryPassword && !replacement.maskedEmail)
  await anonymous.post('/auth/login', { email, password: issued.temporaryPassword }, 401)
  const login = { email, password: replacement.temporaryPassword }
  assert.equal((await anonymous.post('/auth/login', login, 202)).step, 'change')
  await anonymous.post('/auth/login', { ...login, newPassword: randomUUID() }, 200)
  await fixture(origin, async (db) => {
    const { rowCount } = await db.query(
      'SELECT 1 FROM accounts WHERE email=$1 AND personal_email IS NULL AND link_nonce IS NULL AND mail_due IS NULL',
      [email],
    )
    assert.equal(rowCount, 1)
  })
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    try {
      await page.goto(origin + '/login#reset=unused')
      await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
      await expect(page).toHaveURL(origin + '/login')
      await expect(page.getByRole('button', { name: '비밀번호 찾기' })).toHaveCount(0)
      await loginPage(page, origin, keys, 'min', '/admin')
      const button = (name) => page.getByRole('button', { name, exact: true })
      await button('조직 관리').click()
      await button('계정 발급').click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.locator('[name=username]')).toBeVisible()
      await expect(dialog.locator('[name=personalEmail]')).toBeVisible()
      await expect(dialog.locator('[name=personalEmail]')).not.toHaveAttribute('required', '')
      await expect(dialog.getByText('주소록에 공개할 업무 연락처')).toHaveCount(0)
      await dialog.locator('[name=username]').fill('legacy' + width)
      await dialog.locator('[name=displayName]').fill('가상 신입')
      await dialog.getByLabel('주 소속 조직', { exact: true }).selectOption({ label: '제품팀' })
      await button('다음').click()
      await expect(dialog.getByText(/임시 비밀번호는 발급 직후/)).toBeVisible()
      await dialog.getByRole('button', { name: '발급', exact: true }).click()
      await expect(dialog.locator('[name=temporaryPassword]')).toBeVisible()
      await expect(dialog.getByText('가상 신입 · 제품팀', { exact: true })).toBeVisible()
      // Nothing may cover the warning that the password is shown once.
      await expect(page.locator('.mg-toast')).toHaveCount(0)
      await button('완료').click()
      await expect(dialog).toHaveCount(0)
      await handOver(page, dialog, button, width)
      await button('일괄 발급').click()
      const template = dialog.getByRole('link', { name: 'CSV 양식 받기' })
      await expect(template).toBeVisible()
      const csv = decodeURIComponent((await template.getAttribute('href')).split(',').slice(1).join(','))
      assert.equal(csv.trim(), '아이디,이름,부서,사용자 유형,직책,사번,직급,입사일')
    } finally {
      await page.close()
    }
  }
}
