import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { fixture, loginPage } from './managed-login.mjs'
import { delivery } from './password-links.mjs'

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
    await button(admin, '조직 관리').click()
    await button(admin, '계정 발급').click()
    const dialog = admin.getByRole('dialog')
    await field(dialog, 'username').fill(username)
    await field(dialog, 'personalEmail').fill('onboard@example.com')
    await field(dialog, 'displayName').fill('가상 신입')
    await dialog.getByLabel('주 소속 조직', { exact: true }).selectOption({ label: '제품팀' })
    // A concurrent team can be added and removed without touching the main team.
    await button(dialog, '겸직 조직 추가').click()
    await expect(dialog.getByLabel('겸직 조직', { exact: true })).toBeVisible()
    await dialog.getByLabel('겸직 조직', { exact: true }).selectOption({ label: '디자인팀' })
    const role = dialog.getByLabel('제품팀 조직 내 역할', { exact: true })
    const primary = dialog.getByLabel('주 소속 조직', { exact: true })
    await role.selectOption('lead')
    await primary.selectOption({ label: '디자인팀' })
    await expect(dialog.getByLabel('겸직 조직', { exact: true }).locator('option:checked')).toHaveText(
      '제품팀',
    )
    await expect(role).toHaveValue('lead')
    await primary.selectOption({ label: '제품팀' })
    await expect(role).toHaveValue('lead')
    await role.selectOption('member')
    await dialog.getByRole('button', { name: /겸직 해제$/ }).click()
    await expect(dialog.getByLabel('겸직 조직', { exact: true })).toHaveCount(0)
    await button(dialog, '발급 내용 확인').click()
    await admin.keyboard.press('Escape')
    await button(admin, '계속 작성').click()
    await expect(dialog.getByText(new RegExp(username)).first()).toBeVisible()
    await button(dialog, '발급').click()
    await expect(dialog.getByText('on******@example.com')).toBeVisible()
    await expect(field(dialog, 'temporaryPassword')).toHaveCount(0)
    // The next account starts from the same team, with the person's own details left empty.
    await button(dialog, '이어서 발급').click()
    await expect(primary.locator('option:checked')).toHaveText('제품팀')
    await expect(field(dialog, 'username')).toHaveValue('')
    await expect(field(dialog, 'displayName')).toHaveValue('')
    await expect(role).toHaveValue('member')
    await admin.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    const first = await delivery(origin, email)
    await member.goto(first.url)
    await expect(member.getByRole('heading', { name: '최초 비밀번호 설정' })).toBeVisible()
    await expect(member.getByRole('navigation', { name: '주 메뉴' })).toHaveCount(0)
    assert.ok(member.url() === origin + '/login')
    expect(await member.evaluate(() => localStorage.getItem('mingle.login'))).toBeNull()
    const updated = randomUUID()
    await field(member, 'newPassword').fill(updated)
    await field(member, 'confirm').fill(randomUUID())
    await button(member, '설정 완료').click()
    await expect(member.getByText('새 비밀번호가 서로 달라요.')).toBeVisible()
    assert.ok(requests.every((path) => path.startsWith('/v1/auth/')))
    await field(member, 'confirm').fill(updated)
    await button(member, '설정 완료').click()
    await button(member, '로그인').click()
    await login(updated)
    await expect(member).toHaveURL(origin + '/app')
    await expect(button(member, '더보기')).toBeVisible()
    await button(member, '더보기').click()
    await expect(button(member, '관리자 시스템')).toHaveCount(0)
    await member.locator('.msw-mine').click()
    await button(member.getByRole('dialog'), '로그아웃').click()
    // The live connection can report the ended session before the response does.
    let expiredFirst
    await member.route('**/v1/auth/sessions/current', async (route) => {
      const response = await route.fetch()
      await new Promise((done) => setTimeout(done, 1500))
      expiredFirst = await member.getByText('로그인 시간이 지났어요').count()
      await route.fulfill({ response })
    })
    await button(member.getByRole('dialog'), '로그아웃').click()
    await expect(member.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
    expect(expiredFirst).toBe(0)
    await member.unroute('**/v1/auth/sessions/current')
    await expect(field(member, 'email')).toHaveAccessibleDescription('@sand.mingle.test')
    await expect(field(member, 'email')).toHaveValue('')
    await field(member, 'email').fill(username)
    await member.getByRole('checkbox', { name: '아이디 저장' }).check()
    await field(member, 'password').fill(updated)
    await button(member, '로그인').click()
    await expect(member).toHaveURL(origin + '/app')
    await expect(button(member, '더보기')).toBeVisible()
    await button(member, '더보기').click()
    await member.locator('.msw-mine').click()
    await button(member.getByRole('dialog'), '로그아웃').click()
    await button(member.getByRole('dialog', { name: '로그아웃' }), '로그아웃').click()
    await expect(field(member, 'email')).toHaveValue(username)
    const remember = member.getByRole('checkbox', { name: '아이디 저장' })
    await expect(remember).toBeChecked()
    await remember.uncheck()
    await member.reload()
    await expect(field(member, 'email')).toHaveValue('')
    await expect(field(member, 'email')).toHaveAccessibleDescription('@sand.mingle.test')
    await button(member, '비밀번호 찾기').click()
    await expect(field(member, 'email')).toHaveAccessibleDescription('@sand.mingle.test')
    await field(member, 'email').fill(username)
    await button(member, '링크 보내기').click()
    await expect(member.getByRole('heading', { name: '메일을 확인해 주세요' })).toBeVisible()
    await expect(member.getByRole('button', { name: /^다시 보내기/ })).toBeDisabled()
    // The mail follows the reply, and the setup link before it was already spent.
    await expect
      .poll(() =>
        fixture(
          origin,
          async (db) =>
            (await db.query('SELECT link_nonce FROM accounts WHERE email=$1', [email])).rows[0].link_nonce,
        ),
      )
      .toBeTruthy()
    const reset = await delivery(origin, email)
    // A desktop with no access to the requesting phone's storage or cookies
    // must be able to redeem the email. Only the email link crosses devices.
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const replacement = randomUUID()
    try {
      assert.equal((await desktop.context().cookies()).length, 0)
      await desktop.goto(reset.url)
      await field(desktop, 'newPassword').fill(replacement)
      assert.ok(desktop.url() === origin + '/login')
      await field(desktop, 'confirm').fill(replacement)
      await button(desktop, '재설정 완료').click()
      await button(desktop, '로그인').click()
      await expect(button(desktop, '로그인')).toBeVisible()
    } finally {
      await desktop.close()
    }
    await login(replacement)
    await expect(member).toHaveURL(origin + '/app')
    await button(member, '더보기').click()
    await member.locator('.msw-mine').click()
    await button(member.getByRole('dialog'), '로그아웃').click()
    await button(member.getByRole('dialog', { name: '로그아웃' }), '로그아웃').click()
    await expect(button(member, '로그인')).toBeVisible()
    // Reopening a spent link in a new page cannot create a session.
    await member.goto('about:blank')
    const rejected = member.waitForResponse(origin + '/v1/auth/password-links/check')
    await member.goto(reset.url)
    assert.equal((await rejected).status(), 404)
    await expect(member.getByRole('heading', { name: '링크가 만료됐어요' })).toBeVisible()
    await button(member, '새 링크 요청').click()
    await expect(member.getByRole('heading', { name: '비밀번호 찾기' })).toBeVisible()
    await button(member, '로그인으로 돌아가기').click()
    // The return action restores focus on the next animation frame.
    await expect(field(member, 'email')).toBeFocused()
    await field(member, 'email').fill('unknown@moon.mingle.test')
    await expect(field(member, 'email')).toHaveAccessibleDescription('')
    await field(member, 'password').fill(randomUUID())
    await expect(button(member, '로그인')).toBeEnabled()
    const [failed] = await Promise.all([
      member.waitForResponse(origin + '/v1/auth/login'),
      field(member, 'password').press('Enter'),
    ])
    expect(failed.status()).toBe(401)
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
    // A file that cannot be read keeps the list empty and says why above the format help.
    await file.setInputFiles({
      name: 'unknown.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('가,나\r\n1,2'),
    })
    const fileError = dialog.locator('#ma-bulk-file-error')
    await expect(fileError).toBeVisible()
    expect(
      await fileError.evaluate(
        (error) =>
          !!(
            error.compareDocumentPosition(document.getElementById('mx-file-formats')) &
            Node.DOCUMENT_POSITION_FOLLOWING
          ),
      ),
    ).toBe(true)
    await file.setInputFiles('tests/product/managed-members.xlsx')
    await expect(button(dialog, '1명 계정 발급')).toBeEnabled({ timeout: 10000 })
    await expect(dialog.getByText('sheet1@sand.mingle.test', { exact: true })).toBeVisible()
    await file.setInputFiles({
      name: 'duplicates.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서,개인 이메일\r\nfresh,신입,제품팀,one@example.com\r\n\r\nFRESH,중복,제품팀,two@example.com',
      ),
    })
    await expect(dialog.getByText('명단에 중복된 아이디')).toBeVisible()
    await expect(dialog.getByText(/4행\s+중복/)).toBeVisible()
    await button(dialog, '2명 계정 발급').click()
    await expect(dialog.getByText('확인이 필요한 행을 고친 파일을 다시 선택해 주세요.')).toBeVisible()
    await file.setInputFiles({
      name: 'partial.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서,개인 이메일,사용자 유형,직책,사번,직급,입사일\r\npartial,가상 입사자,제품팀,partial@example.com,,,M-1,,\r\n',
      ),
    })
    await expect(dialog.getByText('인사 정보를 등록하려면 직급과 입사일을 모두 입력해 주세요.')).toBeVisible()
    await button(dialog, '1명 계정 발급').click()
    await expect(dialog.getByText('확인이 필요한 행을 고친 파일을 다시 선택해 주세요.')).toBeVisible()
    await file.setInputFiles({
      name: 'invalid-date.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서,개인 이메일,사용자 유형,직책,사번,직급,입사일\r\ninvalid-date,잘못된 일자,제품팀,invalid-date@example.com,,,M-2,사원,2026-02-29',
      ),
    })
    await expect(dialog.getByText(/입사일은 실제 날짜/)).toBeVisible()
    await button(dialog, '1명 계정 발급').click()
    await expect(dialog.getByText('확인이 필요한 행을 고친 파일을 다시 선택해 주세요.')).toBeVisible()
    const prefix = randomUUID().slice(0, 8)
    await file.setInputFiles({
      name: 'members.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        '아이디,이름,부서,개인 이메일\r\n' +
          prefix +
          'one,가상 입사자 일,제품팀,one@example.com\r\n' +
          prefix +
          'two,가상 입사자 이,디자인팀,two@example.com\r\n',
      ),
    })
    const bulk = admin.waitForResponse(origin + '/v1/admin/accounts')
    await button(dialog, '2명 계정 발급').click()
    assert.equal((await bulk).status(), 201)
    await expect(dialog.getByText(/[*]{6}@example.com/)).toHaveCount(2, { timeout: 10000 })
    await button(dialog, '완료').click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(errors, [])
  } finally {
    await member.close()
    await admin.close()
  }
}
