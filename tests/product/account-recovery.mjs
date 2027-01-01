import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { address, fixture, localDirectory, loginPage } from './managed-login.mjs'
import { activateLink, delivery, links, requestLink } from './password-links.mjs'

const path = '/auth/recovery-email'
const roles = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
const mailFile = (account, kind) => `${localDirectory('test')}/mail/${account}-${kind}.html`

export async function accountMail(account, kind) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const mail = await readFile(mailFile(account, kind), 'utf8').catch(() => '')
    if (mail) {
      await rm(mailFile(account, kind))
      return mail
    }
    await delay(50)
  }
  assert.fail('메일 수신 대기 시간 초과 · ' + kind)
}
export const mailedCode = async (account) =>
  (await accountMail(account, 'recoveryCode')).match(/letter-spacing:6px">(\d{6})</)[1]
const wrongFor = (code) => (code === '111111' ? '222222' : '111111')

export async function issue(origin, manager, label) {
  const username = label + randomUUID().slice(0, 8)
  const personalEmail = username + '@example.com'
  const {
    accounts: [{ id, email }],
  } = await manager.post('/admin/accounts', {
    accounts: [{ username, personalEmail, displayName: '복구 시험', teamIds: ['product'], roles }],
  })
  const password = randomUUID()
  await activateLink(origin, api(origin), { email }, password)
  const row = () =>
    fixture(origin, async (db) => (await db.query('SELECT * FROM accounts WHERE email=$1', [email])).rows[0])
  return { id, email, personalEmail, password, row, account: (await row()).id }
}

async function server(origin, keys) {
  const sql = (text, values) => fixture(origin, (db) => db.query(text, values))
  const freeAttempts = () => sql('DELETE FROM login_attempts')
  const manager = api(origin)
  await manager.login('min', keys.min, 'sand')
  const user = await issue(origin, manager, 'recover')
  const { email, password, account } = user
  const client = api(origin)
  await client.login(email, password, 'sand')

  // Every address gets one reply, and the reply never waits for the account.
  const anonymous = api(origin)
  const request = (who) => anonymous.post(links + 'request', { email: who }, 200)
  const replies = []
  await fixture(origin, async (db) => {
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE', [account])
    for (const who of [email, 'nobody@sand.mingle.test', address('min'), address('yun'), address('owner')])
      replies.push(await request(who))
    await db.query('COMMIT')
  })
  for (const reply of replies) assert.deepEqual(reply, { expiresIn: 1800 })
  const stale = await delivery(origin, email)
  // Asking again too soon looks the same and keeps the link that was already sent.
  assert.deepEqual(await request(email), replies[0])
  await delay(400)
  await anonymous.post(links + 'check', { token: stale.token }, 200)
  const linked = await sql('SELECT 1 FROM accounts WHERE email=ANY($1) AND link_nonce IS NOT NULL', [
    [address('min'), address('yun'), address('owner')],
  ])
  assert.equal(linked.rowCount, 0)

  // Only a person who can use the address sees it, and never in full.
  const masked = (value) => value.slice(0, 2) + '******@example.com'
  const security = (who = client) => who.get('/auth/security')
  assert.deepEqual((await security()).recovery, { maskedEmail: masked(user.personalEmail) })
  assert.deepEqual((await security(manager)).recovery, {})

  const next = 'next-' + user.personalEmail
  const send = (address, status = 200, who = client) => who.post(path, { email: address, password }, status)
  const confirm = (code, status = 204, who = client) => who.post(path + '/confirm', { code }, status)
  assert.equal(await client.post(path, { email: next, password: 'wrong' }, 401), 'INVALID_CREDENTIALS')
  await client.post(path, { email: next }, 422)
  await client.post(path, { email: next, password, accountId: 'yun' }, 422)
  assert.equal(await send('me@sand.mingle.test', 422), 'COMPANY_EMAIL')
  assert.equal(await send(user.personalEmail.toUpperCase(), 409), 'SAME_EMAIL')
  assert.equal(await confirm('123456', 409), 'CODE_EXPIRED')
  await anonymous.post(path, { email: next, password }, 401, { 'X-Membership-Id': user.id })
  await client.post(path, { email: next, password }, 409, { 'X-Membership-Id': 'min' })

  // A mistyped address can be corrected at once; its digits stop working.
  const mistyped = 'typo-' + user.personalEmail
  assert.deepEqual(await send(mistyped), { expiresIn: 600 })
  const abandoned = await mailedCode(account)
  assert.equal(await send(mistyped, 429), 'LINK_WAIT')
  await send(next)
  const mail = await accountMail(account, 'recoveryCode')
  const code = mail.match(/letter-spacing:6px">(\d{6})</)[1]
  // The address may belong to a stranger, so the mail names neither the person nor the company.
  for (const text of [email, '복구 시험', '모래상자', next]) assert.ok(!mail.includes(text))
  const { rows: stored } = await sql(
    `SELECT to_jsonb(r)::text AS text FROM recovery_requests r WHERE account_id=$1
     UNION ALL SELECT to_jsonb(m)::text FROM account_mails m WHERE account_id=$1`,
    [account],
  )
  assert.ok(stored.length && stored.every(({ text }) => !text.includes(code)), 'digits stored')
  if (abandoned !== code) assert.equal(await confirm(abandoned, 422), 'INVALID_CODE')
  assert.equal((await user.row()).personal_email, user.personalEmail)

  // Digits belong to one sign-in of one account.
  const elsewhere = api(origin)
  await elsewhere.login(email, password, 'sand')
  const colleague = api(origin)
  await colleague.login('yun', keys.yun, 'sand')
  const outsider = await issue(origin, manager, 'other')
  const other = api(origin)
  await other.login(outsider.email, outsider.password, 'sand')
  for (const who of [elsewhere, colleague, other]) assert.equal(await confirm(code, 409, who), 'CODE_EXPIRED')
  const moon = api(origin)
  await moon.login('jin', keys.jin, 'moon')
  assert.equal(await confirm(code, 409, moon), 'CODE_EXPIRED')
  assert.equal((await outsider.row()).personal_email, outsider.personalEmail)

  // Five attempts for one mail, also when the last one is right.
  const wrong = wrongFor(code)
  for (let i = abandoned === code ? 0 : 1; i < 5; i++) assert.equal(await confirm(wrong, 422), 'INVALID_CODE')
  assert.equal(await confirm(code, 429), 'CODE_LIMIT')
  const later = () =>
    sql("UPDATE recovery_requests SET requested_at=now()-interval '61 seconds' WHERE account_id=$1", [
      account,
    ])
  await later()
  await send(next)
  const expired = await mailedCode(account)
  await sql("UPDATE recovery_requests SET expires_at=now()-interval '1 second' WHERE account_id=$1", [
    account,
  ])
  assert.equal(await confirm(expired, 409), 'CODE_EXPIRED')

  // The right digits work once, even when sent twice together.
  await later()
  await send(next)
  const right = await mailedCode(account)
  const results = await Promise.all([confirm(right, [204, 409]), confirm(right, [204, 409])])
  assert.deepEqual(
    results.map((result) => result ?? 'done').sort((a, b) => (a < b ? -1 : 1)),
    ['CODE_EXPIRED', 'done'],
  )
  assert.equal(await confirm(right, 409), 'CODE_EXPIRED')
  assert.equal((await user.row()).personal_email, next)
  assert.deepEqual((await security()).recovery, { maskedEmail: masked(next) })
  const notice = await accountMail(account, 'recoveryChanged')
  assert.ok(notice.includes('복구 이메일이 변경됐어요.') && !notice.includes(next))
  // A reset link already sent to the previous address is worthless.
  await anonymous.post(links + 'check', { token: stale.token }, 404)
  const { rows: audits } = await sql(
    "SELECT action,actor_id,to_jsonb(a)::text AS text FROM audit a WHERE tenant_id='sand' AND actor_id=$1",
    [user.id],
  )
  assert.equal(audits.filter(({ action }) => action === 'recoveryEmailChanged').length, 1)
  for (const { text } of audits) assert.ok(!/@example\.com/.test(text), 'address in the audit')

  // Changing the password tells the registered address, from the account screen and from a reset link.
  await freeAttempts()
  const changed = randomUUID()
  await client.post('/auth/security', { action: 'password', password, newPassword: changed }, 204)
  assert.ok((await accountMail(account, 'passwordChanged')).includes(email))
  const { token } = await requestLink(origin, anonymous, email)
  await anonymous.post(links + 'complete', { token, newPassword: randomUUID() }, 204)
  assert.ok((await accountMail(account, 'passwordChanged')).includes('비밀번호가 변경됐어요.'))
  await api(origin).post('/auth/login', { email, password: changed }, 401)

  // An administrator's new password never goes to an address the member registered, and removes it.
  const issued = '/admin/members/' + user.id
  const own = await manager.get(issued)
  assert.equal(own.emailDelivery, false)
  const {
    accounts: [fresh],
  } = await manager.post(issued + '/temporary-password', { password: keys.min }, 201, {
    'If-Match': own.etag,
  })
  assert.ok(fresh.temporaryPassword && !fresh.maskedEmail)
  const cleared = await user.row()
  assert.deepEqual([cleared.personal_email, cleared.personal_email_self], [null, false])
  const replaced = randomUUID()
  await api(origin).post(
    '/auth/login',
    { email, password: fresh.temporaryPassword, newPassword: replaced },
    200,
  )
  await request(email)
  await delay(300)
  assert.equal((await user.row()).link_nonce, null)

  // One account cannot be used to flood addresses, and leaving removes what was waiting.
  for (let i = 0; i < 6; i++)
    await other.post(path, { email: `flood${i}@example.com`, password: outsider.password }, 200)
  assert.equal(
    await other.post(path, { email: 'flood6@example.com', password: outsider.password }, 429),
    'MAIL_LIMIT',
  )
  const { etag } = await manager.get('/admin/members/' + outsider.id)
  await manager.patch('/admin/members/' + outsider.id, { status: 'departed' }, etag)
  const { rows: remains } = await sql(
    `SELECT (SELECT count(*)::int FROM recovery_requests WHERE account_id=$1) AS requests,
       (SELECT count(*)::int FROM account_mails WHERE account_id=$1) AS mails`,
    [outsider.account],
  )
  assert.deepEqual(remains, [{ requests: 0, mails: 0 }])
  await freeAttempts()
}

// The top administrator registers an address and resets a password alone. No other administrator can put
// an address on that account, and one that came with an issued account does not survive a transfer.
async function topAdministrator(origin, keys) {
  const anonymous = api(origin)
  const nonce = (email) =>
    fixture(
      origin,
      async (db) => (await db.query('SELECT link_nonce FROM accounts WHERE email=$1', [email])).rows[0],
    )
  const unanswered = async (email) => {
    await anonymous.post(links + 'request', { email }, 200)
    await delay(300)
    assert.equal((await nonce(email)).link_nonce, null)
  }
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const company = await operator.post('/platform/tenants', {
    slug: 'qa-' + randomUUID().slice(0, 8),
    username: 'top',
    displayName: '가상 대표',
    name: '복구 검증 ' + randomUUID().slice(0, 8),
    theme: 'forest',
    timeZone: 'Asia/Seoul',
    password: keys.owner,
    reason: '최고관리자 복구 확인',
  })
  const [{ id, email, temporaryPassword }] = company.issued.accounts
  const password = randomUUID()
  const top = api(origin)
  await top.post('/auth/login', { email, password: temporaryPassword, newPassword: password }, 200)
  await top.post('/auth/sessions', { membershipId: id })
  assert.deepEqual((await top.get('/auth/security')).recovery, {})
  await unanswered(email)

  const own = 'top-' + randomUUID().slice(0, 8) + '@example.com'
  await top.post(path, { email: own, password }, 200)
  const { rows } = await fixture(origin, (db) => db.query('SELECT id FROM accounts WHERE email=$1', [email]))
  const account = rows[0].id
  await top.post(path + '/confirm', { code: await mailedCode(account) }, 204)

  // Another administrator, whose address was typed by whoever issued the account.
  const team = await top.post('/admin/teams', { name: '운영실' })
  const username = 'second' + randomUUID().slice(0, 8)
  const {
    accounts: [second],
  } = await top.post('/admin/accounts', {
    accounts: [
      {
        username,
        personalEmail: username + '@example.com',
        displayName: '가상 관리자',
        teamIds: [team.id],
        roles: { ...roles, admin: true },
      },
    ],
  })
  const admin = api(origin)
  const adminPassword = randomUUID()
  await activateLink(origin, admin, second, adminPassword)
  await admin.post('/auth/sessions', { membershipId: second.id })
  const target = '/admin/members/' + id
  const { etag } = await admin.get(target)
  await admin.patch(target, { personalEmail: 'taken@example.com' }, etag, 422)
  await admin.patch(target, { displayName: '바꾼 이름' }, etag, 403)
  await admin.post(target + '/temporary-password', { password: adminPassword }, 403, { 'If-Match': etag })
  await admin.post(path, { email: 'taken@example.com', password: adminPassword, accountId: account }, 422)
  await admin.post(path, { email: 'taken@example.com', password: adminPassword }, 409, {
    'X-Membership-Id': id,
  })
  const owned = await fixture(origin, (db) =>
    db.query('SELECT personal_email FROM accounts WHERE id=$1', [account]),
  )
  assert.equal(owned.rows[0].personal_email, own)

  const { token } = await requestLink(origin, anonymous, email)
  const changed = randomUUID()
  await anonymous.post(links + 'complete', { token, newPassword: changed }, 204)
  await accountMail(account, 'passwordChanged')
  await top.get('/me', 401)
  await api(origin).post('/auth/login', { email, password: changed }, 200)

  // A temporary password from the platform operator closes the reset link until it is replaced.
  const waiting = await requestLink(origin, anonymous, email)
  const current = (await operator.get('/platform/tenants')).items.find((item) => item.id === company.id)
  const recovered = await operator.post(
    `/platform/tenants/${company.id}/recover`,
    { password: keys.owner, reason: '최고관리자 복구 확인' },
    201,
    { 'If-Match': current.etag },
  )
  await anonymous.post(links + 'check', { token: waiting.token }, 404)
  await unanswered(email)
  const latest = randomUUID()
  const [{ temporaryPassword: replaced, ...person }] = recovered.accounts
  // The platform has not opened the company's material, so the administrator's teams stay out of the answer.
  assert.deepEqual(Object.keys(person).sort(), ['displayName', 'email', 'expiresAt', 'id', 'role'])
  assert.equal(person.role, '최고관리자')
  const back = api(origin)
  await back.post('/auth/login', { email, password: replaced, newPassword: latest }, 200)
  await back.post('/auth/sessions', { membershipId: id })
  // Whoever put an address on the account before the recovery gets no link after it either.
  assert.deepEqual((await back.get('/auth/security')).recovery, {})
  await unanswered(email)

  const successor = '/admin/members/' + second.id
  const before = await back.get(successor)
  await back.post(successor + '/transfer', { password: latest }, 204, { 'If-Match': before.etag })
  await unanswered(second.email)
  const promoted = api(origin)
  await promoted.post('/auth/login', { email: second.email, password: adminPassword }, 200)
  await promoted.post('/auth/sessions', { membershipId: second.id })
  assert.deepEqual((await promoted.get('/auth/security')).recovery, {})
}

// Administrator and HR rights drop the address typed by whoever issued the account, with a link already sent to it.
async function newRights(origin, keys) {
  const manager = api(origin)
  await manager.login('min', keys.min, 'sand')
  const anonymous = api(origin)
  const give = async (user, rights) => {
    const target = '/admin/members/' + user.id
    await manager.patch(target, { roles: { ...roles, ...rights } }, (await manager.get(target)).etag)
  }
  for (const rights of [{ hrTeamIds: ['product'] }, { hrAll: true }, { admin: true }]) {
    const user = await issue(origin, manager, 'rights')
    await give(user, { leadTeamIds: ['product'] })
    assert.equal((await user.row()).personal_email, user.personalEmail)
    const { token } = await requestLink(origin, anonymous, user.email)
    await give(user, rights)
    await anonymous.post(links + 'check', { token }, 404)
    const { personal_email, link_nonce } = await user.row()
    assert.deepEqual([personal_email, link_nonce], [null, null])
    await anonymous.post(links + 'request', { email: user.email }, 200)
    await delay(300)
    assert.equal((await user.row()).link_nonce, null)
    // Later checks count the HR staff of this company.
    await give(user, {})
  }
  // An address the member registered stays.
  const user = await issue(origin, manager, 'rights')
  const client = api(origin)
  await client.login(user.email, user.password, 'sand')
  const own = 'own-' + user.personalEmail
  await client.post(path, { email: own, password: user.password }, 200)
  await client.post(path + '/confirm', { code: await mailedCode(user.account) }, 204)
  await accountMail(user.account, 'recoveryChanged')
  await give(user, { hrAll: true })
  assert.equal((await user.row()).personal_email, own)
  await give(user, {})
  await fixture(origin, (db) => db.query('DELETE FROM login_attempts'))
}

async function screens(browser, origin, keys) {
  const manager = api(origin)
  await manager.login('min', keys.min, 'sand')
  const user = await issue(origin, manager, 'screen')
  await fixture(origin, (db) =>
    db.query('UPDATE accounts SET personal_email=NULL WHERE id=$1', [user.account]),
  )
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const dialog = page.getByRole('dialog')
    const button = (name) => page.getByRole('button', { name, exact: true })
    const row = dialog.getByRole('button', { name: /^복구 이메일/ })
    const field = (name) => dialog.locator(`input[name=${name}]`)
    const reads = (text) => expect(dialog.getByText(text)).toBeVisible()

    // The same words for an account and for nobody.
    await page.goto(origin + '/login')
    for (const who of [user.email, 'nobody@sand.mingle.test']) {
      await button('비밀번호 찾기').click()
      await page.locator('input[name=email]').fill(who)
      await button('링크 보내기').click()
      await expect(page.getByRole('heading', { name: '메일을 확인해 주세요' })).toBeVisible()
      await expect(
        page.getByText('등록된 개인 이메일이 있으면 재설정 링크가 도착해요. 30분 안에 열어 주세요.'),
      ).toBeVisible()
      await expect(page.getByText(/\*{3}/)).toHaveCount(0)
      await expect(page.getByRole('button', { name: /^다시 보내기 \(\d+초\)$/ })).toBeDisabled()
      await button('로그인으로 돌아가기').click()
    }

    await loginPage(page, origin, { [user.email]: user.password }, user.email)
    await button('더보기').click()
    await page.locator('.msw-mine').click()
    await button('계정 보안').click()
    await expect(row).toHaveText('복구 이메일등록 필요')
    await row.click()
    await expect(dialog).toHaveAccessibleName('복구 이메일')
    await button('확인 메일 전송').click()
    await reads('개인 이메일을 입력해 주세요.')
    await reads('현재 비밀번호를 입력해 주세요.')
    await expect(field('recoveryEmail')).toBeFocused()
    await field('recoveryEmail').fill('me@sand.mingle.test')
    await field('current').fill('wrong')
    await button('확인 메일 전송').click()
    await reads('현재 비밀번호가 맞지 않아요. 다시 입력해 주세요.')
    await field('current').fill(user.password)
    await button('확인 메일 전송').click()
    await reads(/^회사 이메일은 로그인해야 볼 수 있어요/)
    await field('recoveryEmail').fill('screen@example.com')
    await button('확인 메일 전송').click()
    await reads('screen@example.com')
    await reads(/^(10분 0초|9분 \d+초) 남음$/)
    const code = field('code')
    await expect(code).toBeFocused()
    const digits = await mailedCode(user.account)
    await button('등록').click()
    await reads('6자리 숫자를 모두 입력해 주세요.')
    await code.pressSequentially(wrongFor(digits))
    await expect(code).toHaveValue(/^\d{3} \d{3}$/)
    await button('등록').click()
    await reads('숫자가 맞지 않아요. 다시 확인해 주세요.')
    await button('재전송').click()
    await reads('이메일은 60초 후에 다시 보낼 수 있어요.')
    await fixture(origin, (db) =>
      db.query("UPDATE recovery_requests SET requested_at=now()-interval '61 seconds' WHERE account_id=$1", [
        user.account,
      ]),
    )
    await button('재전송').click()
    await expect(code).toHaveValue('')
    await expect(page.locator('.mg-toast')).toContainText('확인 메일을 다시 보냈어요.')
    // Pasted as the mail shows it, or with a space.
    const again = await mailedCode(user.account)
    await code.fill(again.slice(0, 3) + ' ' + again.slice(3))
    await button('등록').click()
    await expect(row).toHaveText('복구 이메일sc******@example.com')

    // Correcting starts from the same window, and cancelling changes nothing.
    await row.click()
    await field('recoveryEmail').fill('SCREEN@example.com')
    await field('current').fill(user.password)
    await button('확인 메일 전송').click()
    await reads('이미 등록된 이메일이에요.')
    await field('recoveryEmail').fill('changed@example.com')
    await button('확인 메일 전송').click()
    await reads('changed@example.com')
    await button('취소').click()
    await expect(row).toHaveText('복구 이메일sc******@example.com')

    // An administrator's window opened before the member registered an address still says what was issued.
    const late = await issue(origin, manager, 'late')
    const admin = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    try {
      await loginPage(admin, origin, keys, 'min', '/admin')
      await admin.getByRole('button', { name: '조직 관리', exact: true }).click()
      await admin.locator('.ma-members').getByRole('button').filter({ hasText: late.email }).click()
      const manage = admin.getByRole('dialog')
      await manage.getByRole('button', { name: /^비밀번호 설정 링크 재발송/ }).click()
      await fixture(origin, (db) =>
        db.query('UPDATE accounts SET personal_email_self=true WHERE id=$1', [late.account]),
      )
      await manage.locator('input[name=password]').fill(keys.min)
      await manage.getByRole('button', { name: '비밀번호 설정 링크 재발송', exact: true }).click()
      await expect(manage).toHaveAccessibleName('비밀번호 재발급 완료')
      await expect(manage.locator('[name=temporaryPassword]')).toBeVisible()
    } finally {
      await admin.close()
    }
  } finally {
    await context.close()
  }
}

export async function accountRecovery(browser, origin, keys) {
  await server(origin, keys)
  await topAdministrator(origin, keys)
  await newRights(origin, keys)
  await screens(browser, origin, keys)
}
