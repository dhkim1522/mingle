import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { resetOperator } from '../../infra/operator-otp.mjs'
import { api } from './access.mjs'
import { accountMail } from './account-recovery.mjs'
import { address, appCode, fixture, forgetCode, forgetOperator, localDirectory } from './managed-login.mjs'

const path = '/platform/sessions'

async function server(origin, keys) {
  const credentials = { email: address('owner'), password: keys.owner }
  const row = () =>
    fixture(
      origin,
      async (db) => (await db.query("SELECT * FROM operator_otp WHERE account_id='owner'")).rows[0],
    )
  const freeAttempts = () => fixture(origin, (db) => db.query('DELETE FROM login_attempts'))
  await forgetOperator(origin)
  // Earlier checks already registered this operator.
  await fixture(origin, (db) =>
    db.query("DELETE FROM global_activity WHERE action IN ('otpRegistered','recoveryCodeUsed')"),
  )
  await rm(localDirectory('test') + '/mail/operator-otpRegistered.html', { force: true })
  // Mailed after the change is kept, and never with a key or a code in it.
  const mailed = async (action, subject, secrets) => {
    const mail = await accountMail('operator', action)
    for (const text of [subject, credentials.email, '서버 관리자에게 바로 알려 주세요.'])
      assert.ok(mail.includes(text), text)
    for (const value of secrets) assert.ok(!mail.includes(value), 'secret mailed')
  }
  const first = api(origin, 'platform')
  const send = (body, status, client = first) => client.post(path, { ...credentials, ...body }, status)

  // The password alone opens nothing, before or after the app is registered.
  const start = await send({}, 202)
  assert.deepEqual(Object.keys(start).sort(), ['secret', 'step', 'ticket', 'uri'])
  assert.equal(start.step, 'enroll')
  assert.equal(new URL(start.uri).searchParams.get('secret'), start.secret)
  await first.get('/platform/tenants', 401)
  assert.equal(await send({ otp: appCode(start.secret) }, 422), 'INVALID_CODE')
  assert.equal(await send({ otp: '000000', ticket: start.ticket + 'x' }, 409), 'OTP_EXPIRED')
  assert.equal(await send({ ticket: start.ticket }, 409), 'OTP_EXPIRED')
  await freeAttempts()

  // An unfinished registration can start over, and what came before stops working.
  const unsaved = await send({ otp: appCode(start.secret), ticket: start.ticket }, 202)
  assert.equal(unsaved.step, 'codes')
  await first.get('/platform/tenants', 401)
  const again = await send({}, 202)
  assert.notEqual(again.secret, start.secret)
  assert.equal(await send({ ticket: unsaved.ticket }, 409), 'OTP_EXPIRED')
  // Kept, because a code made half a minute later is a new one that may sign in.
  const registered = appCode(again.secret)
  const { recoveryCodes, ticket } = await send({ otp: registered, ticket: again.ticket }, 202)
  assert.equal(new Set(recoveryCodes).size, 8)
  await send({ ticket }, 201)
  await mailed('otpRegistered', '인증 앱이 등록됐어요.', [again.secret, ...recoveryCodes])
  await first.get('/platform/tenants')
  assert.equal(await send({ otp: registered }, 422, api(origin, 'platform')), 'INVALID_CODE')
  assert.equal(await send({ ticket }, 409, api(origin, 'platform')), 'OTP_EXPIRED')
  const stored = JSON.stringify(await row())
  for (const value of [again.secret, ...recoveryCodes]) assert.ok(!stored.includes(value), 'stored in plain')

  // A code works once, even when two sign-ins send it together.
  const second = api(origin, 'platform')
  assert.equal((await send({}, 202, second)).step, 'otp')
  await second.get('/platform/tenants', 401)
  await forgetCode(origin)
  const otp = appCode(again.secret)
  const pair = [second, api(origin, 'platform')]
  const results = await Promise.all(pair.map((client) => send({ otp }, [201, 422], client)))
  assert.equal(results.filter((result) => result.ownerId).length, 1)
  assert.equal(results.filter((result) => result === 'INVALID_CODE').length, 1)

  // A recovery code works once and keeps the old app until the new one is saved.
  await freeAttempts()
  const lost = api(origin, 'platform')
  assert.equal(await send({ recoveryCode: 'AAAA-AAAA' }, 422, lost), 'INVALID_CODE')
  const used = recoveryCodes[0].toLowerCase().replace('-', ' ')
  const renewed = await send({ recoveryCode: used }, 202, lost)
  assert.equal(renewed.step, 'enroll')
  await mailed('recoveryCodeUsed', '복구 코드를 사용했어요.', [recoveryCodes[0], renewed.secret])
  await lost.get('/platform/tenants', 401)
  assert.equal(await send({ recoveryCode: used }, 422, lost), 'INVALID_CODE')
  await first.get('/platform/tenants')
  const fresh = await send({ otp: appCode(renewed.secret), ticket: renewed.ticket }, 202, lost)
  await send({ ticket: fresh.ticket }, 201, lost)
  await first.get('/platform/tenants', 401)
  await lost.get('/platform/tenants')
  assert.equal(await send({ recoveryCode: recoveryCodes[1] }, 422, second), 'INVALID_CODE')
  await forgetCode(origin)
  if (appCode(again.secret) !== appCode(renewed.secret))
    assert.equal(await send({ otp: appCode(again.secret) }, 422, second), 'INVALID_CODE')
  const date = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const actions = (await lost.get(`/platform/audit?from=${date(-1)}&to=${date(2)}&limit=100`)).items.map(
    (item) => item.action,
  )
  assert.equal(actions.filter((action) => action === 'otpRegistered').length, 2)
  assert.equal(actions.filter((action) => action === 'recoveryCodeUsed').length, 1)

  // Guessing stops after five tries, also for the right code. Knowing the password does not reset it.
  await freeAttempts()
  for (let i = 0; i < 5; i++) await send({ recoveryCode: 'AAAA-AAA' + 'BCDEF'[i] }, 422, second)
  assert.equal((await send({}, 202, second)).step, 'otp')
  assert.equal(await send({ otp: appCode(renewed.secret) }, 429, second), 'RATE_LIMIT')
  await freeAttempts()

  // Both lost: someone with server access removes the app, and the next sign-in registers a new one.
  await fixture(origin, async (db) => {
    await db.query('SET ROLE mingle_runtime')
    await assert.rejects(resetOperator(db, address('yun')), /Unknown operator/)
    await resetOperator(db, address('owner'))
    const { rows } = await db.query("SELECT action FROM global_activity WHERE action='otpReset'")
    assert.equal(rows.length, 1)
  })
  await lost.get('/platform/tenants', 401)
  assert.equal(await send({ recoveryCode: fresh.recoveryCodes[0] }, 422, second), 'INVALID_CODE')
  await freeAttempts()
  const last = await send({}, 202, second)
  assert.equal(last.step, 'enroll')
  const saved = await send({ otp: appCode(last.secret), ticket: last.ticket }, 202, second)
  await send({ ticket: saved.ticket }, 201, second)

  const { rows: old } = await fixture(origin, (db) =>
    db.query("SELECT password_hash FROM accounts WHERE id='owner'"),
  )
  try {
    const newPassword = 'operator-' + randomUUID()
    const change = { action: 'password', password: keys.owner, newPassword }
    await second.post('/platform/security', { ...change, password: 'wrong' }, 401)
    await second.post('/platform/security', change, 204)
    await second.get('/platform/tenants', 401)
    await mailed('passwordChanged', '비밀번호가 변경됐어요.', [newPassword])
  } finally {
    await fixture(origin, (db) =>
      db.query("UPDATE accounts SET password_hash=$1 WHERE id='owner'", [old[0].password_hash]),
    )
  }
  // Sending is over, and the refused change left nothing to send.
  await fixture(origin, (db) =>
    expect
      .poll(
        async () =>
          (
            await db.query(
              "SELECT count(*)::int AS changes,count(mail_due)::int AS due FROM global_activity WHERE action='passwordChanged'",
            )
          ).rows,
      )
      .toEqual([{ changes: 1, due: 0 }]),
  )

  const member = { email: address('yun'), password: keys.yun }
  await api(origin).post('/auth/login', { ...member, otp: '123456' }, 422)
}

async function screens(browser, origin, keys) {
  await forgetOperator(origin)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const heading = (name) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    const button = (name) => page.getByRole('button', { name, exact: true })
    const digits = page.getByLabel('인증 앱의 6자리 숫자')
    const signIn = async () => {
      await page.goto(origin + '/admin')
      await page.locator('input[name=email]').fill(address('owner'))
      await page.locator('input[name=password]').fill(keys.owner)
      await button('로그인').click()
    }
    const register = async () => {
      await heading('인증 앱 등록')
      await expect(page.getByRole('img', { name: '인증 앱 등록 QR 코드' })).toBeVisible()
      await button('설정 키 직접 입력').click()
      const secret = (await page.locator('.mx-setup-key code').innerText()).replace(/\s/g, '')
      await digits.fill(appCode(secret))
      await button('등록').click()
      await heading('복구 코드 저장')
      const codes = await page.locator('.mx-codes li').allInnerTexts()
      const download = page.waitForEvent('download')
      await button('내려받기').click()
      assert.equal((await download).suggestedFilename(), '밍글 복구 코드.txt')
      await button('저장했어요').click()
      await expect(button('고객사 등록')).toBeVisible()
      return { secret, codes }
    }
    await signIn()
    await heading('인증 앱 등록')
    await button('로그인으로 돌아가기').click()
    await heading('로그인')
    await signIn()
    await heading('인증 앱 등록')
    await button('등록').click()
    await expect(page.getByText('6자리 숫자를 모두 입력해 주세요.')).toBeVisible()
    await expect(digits).toBeFocused()
    const { secret, codes } = await register()

    await context.clearCookies()
    await signIn()
    await heading('인증 번호 입력')
    await button('로그인으로 돌아가기').click()
    await heading('로그인')
    await signIn()
    await digits.fill('12ab3')
    await expect(digits).toHaveValue('123')
    const wrong = appCode(secret) === '111111' ? '222222' : '111111'
    await digits.fill(wrong)
    await button('확인').click()
    await expect(page.getByText(/^숫자가 맞지 않아요/)).toBeVisible()
    await expect(digits).toHaveValue('')
    await button('기기 분실').click()
    await heading('복구 코드 입력')
    const recovery = page.getByLabel('복구 코드')
    await recovery.fill('AAAA-AAAA')
    await button('확인하고 재등록').click()
    await expect(page.getByText(/^복구 코드가 맞지 않아요/)).toBeVisible()
    await recovery.fill(codes[0])
    await button('확인하고 재등록').click()
    await register()
  } finally {
    await context.close()
    await forgetOperator(origin)
    await fixture(origin, (db) => db.query('DELETE FROM login_attempts'))
  }
}

export async function operatorOtp(browser, origin, keys) {
  await server(origin, keys)
  await screens(browser, origin, keys)
}
