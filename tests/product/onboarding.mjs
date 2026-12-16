import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

export async function onboarding(browser, origin, keys) {
  const admin = await browser.newPage()
  const member = await browser.newPage({ viewport: { width: 360, height: 740 } })
  const errors = []
  const requests = []
  for (const page of [admin, member]) {
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => errors.push(error.name))
  }
  member.on('request', (req) => {
    const { pathname } = new URL(req.url())
    if (pathname.startsWith('/v1/')) requests.push(pathname)
  })
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const field = (page, key) => page.locator('input[name=' + key + ']')
  const username = 'onboard' + randomUUID().slice(0, 8)
  const email = username + '@sand.mingle.test'
  const login = async (password) => {
    await member.goto(origin + '/login')
    await field(member, 'email').fill(email)
    await field(member, 'password').fill(password)
    await button(member, '로그인').click()
  }
  try {
    for (const route of ['/signup', '/invite', '/reset']) {
      await member.goto(origin + route + '#token=obsolete')
      await expect(member).toHaveURL(origin + '/login')
      await expect(member.getByRole('link', { name: '회원가입' })).toHaveCount(0)
      await expect(member.getByRole('heading', { name: '로그인' })).toBeVisible()
    }
    await loginPage(admin, origin, keys, 'min', '/admin')
    await button(admin, '조직·계정').click()
    await button(admin, '계정 발급').click()
    const dialog = admin.getByRole('dialog')
    await field(dialog, 'username').fill(username)
    await field(dialog, 'displayName').fill('가상 신입')
    await dialog.getByLabel('주 소속 팀', { exact: true }).selectOption({ label: '제품팀' })
    // A concurrent team can be added and removed without touching the main team.
    await button(dialog, '겸직 팀 추가').click()
    await expect(dialog.getByLabel('겸직 팀', { exact: true })).toBeVisible()
    await dialog.getByLabel('겸직 팀', { exact: true }).selectOption({ label: '디자인팀' })
    const role = dialog.getByLabel('제품팀 팀 내 역할', { exact: true })
    const primary = dialog.getByLabel('주 소속 팀', { exact: true })
    await role.selectOption('lead')
    await primary.selectOption({ label: '디자인팀' })
    await expect(dialog.getByLabel('겸직 팀', { exact: true }).locator('option:checked')).toHaveText('제품팀')
    await expect(role).toHaveValue('lead')
    await primary.selectOption({ label: '제품팀' })
    await expect(role).toHaveValue('lead')
    await role.selectOption('member')
    await dialog.getByRole('button', { name: /겸직 해제$/ }).click()
    await expect(dialog.getByLabel('겸직 팀', { exact: true })).toHaveCount(0)
    await button(dialog, '발급 내용 확인').click()
    await admin.keyboard.press('Escape')
    await button(admin, '계속 작성').click()
    await expect(dialog.getByText(new RegExp(username))).toBeVisible()
    await button(dialog, '계정 발급').click()
    const temporary = await field(dialog, 'temporaryPassword').inputValue()
    assert.ok(temporary.length >= 15)
    await admin.keyboard.press('Escape')
    await button(admin, '돌아가기').click()
    await expect(button(dialog, '완료')).toBeVisible()
    assert.ok(temporary === (await field(dialog, 'temporaryPassword').inputValue()))
    await button(dialog, '완료').click()
    await expect(dialog).toHaveCount(0)
    assert.ok(!(await admin.locator('body').innerText()).includes(temporary))

    await login(temporary)
    await expect(member.getByRole('heading', { name: '최초 비밀번호 설정' })).toBeVisible()
    await expect(member.getByRole('navigation', { name: '주 메뉴' })).toHaveCount(0)
    expect(await member.evaluate(() => localStorage.getItem('mingle.login'))).toBeNull()
    const updated = randomUUID()
    await field(member, 'newPassword').fill(updated)
    await field(member, 'confirm').fill(randomUUID())
    await button(member, '설정하고 시작하기').click()
    await expect(member.getByText(/일치하지 않아요/)).toBeVisible()
    assert.ok(requests.every((path) => path.startsWith('/v1/auth/')))
    await field(member, 'confirm').fill(updated)
    await button(member, '설정하고 시작하기').click()
    await expect(member).toHaveURL(origin + '/app')
    await expect(button(member, '더보기')).toBeVisible()
    await button(member, '더보기').click()
    await expect(button(member, '관리자 시스템')).toHaveCount(0)
    await button(member.getByRole('dialog'), '로그아웃').click()
    await button(member.getByRole('dialog'), '로그아웃').click()
    await expect(member.getByRole('heading', { name: '로그인' })).toBeVisible()
    await expect(field(member, 'email')).toHaveAccessibleDescription('@sand.mingle.test')
    await expect(field(member, 'email')).toHaveValue('')
    await field(member, 'email').fill(username)
    await member.getByRole('checkbox', { name: '아이디 기억하기' }).check()
    await field(member, 'password').fill(updated)
    await button(member, '로그인').click()
    await expect(member).toHaveURL(origin + '/app')
    await expect(button(member, '더보기')).toBeVisible()
    await button(member, '더보기').click()
    await button(member.getByRole('dialog'), '로그아웃').click()
    await button(member.getByRole('dialog'), '로그아웃').click()
    await expect(field(member, 'email')).toHaveValue(username)
    const remember = member.getByRole('checkbox', { name: '아이디 기억하기' })
    await expect(remember).toBeChecked()
    await remember.uncheck()
    await member.reload()
    await expect(field(member, 'email')).toHaveValue('')
    await expect(field(member, 'email')).toHaveAccessibleDescription('@sand.mingle.test')
    await field(member, 'email').fill('unknown@moon.mingle.test')
    await expect(field(member, 'email')).toHaveAccessibleDescription('')
    await field(member, 'password').fill(randomUUID())
    const failed = member.waitForResponse(origin + '/v1/auth/login')
    await button(member, '로그인').click()
    expect((await failed).status()).toBe(401)
    await button(member, '다른 계정으로 로그인').press('Enter')
    await expect(field(member, 'email')).toBeFocused()
    await expect(field(member, 'email')).toHaveValue('')
    await expect(field(member, 'password')).toHaveValue('')
    await expect(remember).not.toBeChecked()
    await member.reload()
    await expect(field(member, 'email')).toHaveAccessibleDescription('@sand.mingle.test')
    await loginPage(member, origin, keys, 'jin')
    await expect(button(member, '더보기')).toBeVisible()
    expect(await member.evaluate(() => localStorage.getItem('mingle.login'))).toBe('@moon.mingle.test')

    await button(admin, '일괄 발급').click()
    const file = dialog.locator('input[type=file]')
    await file.setInputFiles('tests/product/managed-members.xlsx')
    await expect(button(dialog, '1명 계정 발급')).toBeEnabled({ timeout: 10000 })
    await expect(dialog.getByText('sheet1@sand.mingle.test', { exact: true })).toBeVisible()
    await file.setInputFiles({
      name: 'duplicates.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('아이디,이름,부서\r\nfresh,신입,제품팀\r\n\r\nFRESH,중복,제품팀'),
    })
    await expect(dialog.getByText('명단에 중복된 아이디')).toBeVisible()
    await expect(dialog.getByText(/4행\s+중복/)).toBeVisible()
    await expect(button(dialog, '2명 계정 발급')).toBeDisabled()
    await file.setInputFiles({
      name: 'partial.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서,사용자 유형,직책,사번,직급,입사일\r\npartial,가상 입사자,제품팀,,,M-1,,\r\n',
      ),
    })
    await expect(dialog.getByText('사번, 직급, 입사일을 모두 입력하거나 모두 비워 두세요.')).toBeVisible()
    await expect(button(dialog, '1명 계정 발급')).toBeDisabled()
    await file.setInputFiles({
      name: 'invalid-date.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서,사용자 유형,직책,사번,직급,입사일\r\ninvalid-date,잘못된 일자,제품팀,,,M-2,사원,2026-02-29',
      ),
    })
    await expect(dialog.getByText(/입사일은 실제 날짜/)).toBeVisible()
    await expect(button(dialog, '1명 계정 발급')).toBeDisabled()
    const prefix = randomUUID().slice(0, 8)
    await file.setInputFiles({
      name: 'members.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서\r\n' +
          prefix +
          'one,가상 입사자 일,제품팀\r\n' +
          prefix +
          'two,가상 입사자 이,디자인팀\r\n',
      ),
    })
    await button(dialog, '2명 계정 발급').click()
    await expect(field(dialog, 'temporaryPassword')).toHaveCount(2, { timeout: 10000 })
    await button(dialog, '완료').click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(errors, [])
  } finally {
    await member.close()
    await admin.close()
  }
}
