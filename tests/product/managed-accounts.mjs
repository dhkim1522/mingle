import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { openLive } from './capacity.mjs'
import { fixture, otp } from './managed-login.mjs'

const member = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
const make = (username, roles = member) => ({
  username,
  displayName: '검증 ' + username,
  teamIds: ['product'],
  roles,
})
const batch = (...accounts) => ({ accounts })
const path = (id) => '/admin/members/' + id
const match = (row) => ({ 'If-Match': row.etag })
const accounts = '/admin/accounts'
const signIn = '/auth/login'

export async function schema(origin) {
  await fixture(origin, async (db) => {
    // Force deferred constraint checks without committing any deliberately invalid writes.
    async function reject(sql, state) {
      await db.query('BEGIN')
      try {
        await assert.rejects(
          async () => {
            const update = await db.query(sql)
            assert.equal(update.rowCount, 1)
            await db.query('SET CONSTRAINTS ALL IMMEDIATE')
          },
          { code: state },
        )
      } finally {
        await db.query('ROLLBACK')
      }
    }
    await reject("UPDATE members SET is_owner=false WHERE tenant_id='sand' AND is_owner", '23503')
    await reject(
      "UPDATE members SET roles=jsonb_set(roles,'{admin}','true'),is_owner=true WHERE account_id='yun'",
      '23505',
    )
    await reject("UPDATE members SET status='suspended' WHERE tenant_id='sand' AND is_owner", '23514')
    await reject("UPDATE members SET account_id='sol' WHERE account_id='yun'", '23505')
    await reject("UPDATE accounts SET company_id='moon',email='yun@moon.mingle.test' WHERE id='yun'", '23503')
    await reject("UPDATE accounts SET email='yun@moon.mingle.test' WHERE id='yun'", '23514')
    await reject("UPDATE tenants SET domain='sand.mingle.test' WHERE id='moon'", '23505')
    await reject(
      "INSERT INTO accounts(company_id,email,surface,password_hash,display_name) VALUES('sand','nobody@sand.mingle.test','app','!','테스트')",
      '23503',
    )
    const { rows } = await db.query(
      "SELECT tenant_id, count(*)::int AS n FROM members WHERE is_owner AND status='active' GROUP BY tenant_id ORDER BY tenant_id",
    )
    assert.deepEqual(rows, [
      { tenant_id: 'moon', n: 1 },
      { tenant_id: 'sand', n: 1 },
    ])
  })
}

async function revokedEndpoints(origin, admin) {
  const anonymous = api(origin)
  for (const endpoint of [
    '/auth/register',
    '/auth/register-with-invitation',
    '/invitations/preview',
    '/invitations/accept',
    '/auth/password-resets',
    '/auth/password-resets/confirm',
  ]) {
    await anonymous.post(endpoint, {}, 404)
  }
  await admin.post('/admin/invitations', {}, 404)
  await admin.get('/admin/invitations', 404)
  const credentials = { email: 'unmanaged@sand.mingle.test', password: randomUUID() }
  for (let i = 0; i < 5; i++) await anonymous.post(signIn, credentials, 401)
  await anonymous.post(signIn, credentials, 429)
}

async function issueAndRevoke(origin, admin, keys, ownerId) {
  const staff = api(origin)
  await staff.login('yun', keys.yun, 'sand')
  const suffix = randomUUID().slice(0, 8)
  const user = make('managed' + suffix)
  const next = make('second' + suffix)
  const key = { 'Idempotency-Key': randomUUID() }
  await staff.post(accounts, batch(user), 403)
  await admin.post(accounts, batch({ ...user, tenantId: 'moon' }), 422)
  await admin.post(accounts, batch({ ...user, owner: true }), 422)
  await admin.post(accounts, batch({ ...user, roles: { ...member, owner: true } }), 422)
  await admin.post(accounts, batch({ ...user, username: 'invalid..id' }), 422)
  await admin.post(accounts, batch({ ...user, teamIds: ['unknown'] }), 422)
  await admin.post(accounts, batch(user, make('MiN')), 409)
  const people = await admin.get('/admin/members')
  assert.ok(!people.items.some((row) => row.displayName === user.displayName))
  const resp = await admin.post(accounts, batch(user, next), 201, key)
  await admin.post(accounts, batch(user, next), 409, key)
  assert.equal(resp.accounts.length, 2)
  const [issued, second] = resp.accounts
  assert.equal(issued.email, user.username + '@sand.mingle.test')
  assert.ok(issued.temporaryPassword !== second.temporaryPassword)
  assert.ok(Math.abs(Date.parse(issued.expiresAt) - Date.now() - 72 * 3600000) < 60000)
  const initial = await admin.get(path(issued.id))
  assert.ok(initial.firstLogin && !initial.owner && !initial.mfaEnabled)
  assert.equal(initial.temporaryPassword, undefined)
  assert.ok((await admin.get('/admin/overview')).pendingAccounts >= 2)
  const newcomer = api(origin)
  const auth = { email: issued.email, password: issued.temporaryPassword }
  assert.equal((await newcomer.post(signIn, auth, 202)).step, 'change')
  await newcomer.get('/auth/memberships', 401)
  await newcomer.post('/auth/sessions', { membershipId: issued.id }, 401)
  await newcomer.post(signIn, { ...auth, newPassword: auth.password }, 422)
  const newPassword = randomUUID()
  await newcomer.post(signIn, { ...auth, newPassword }, 200)
  await newcomer.post('/auth/sessions', { membershipId: ownerId }, 404)
  for (const route of ['/me', '/rooms', '/members', '/admin/overview', '/hr/records', '/notifications']) {
    await newcomer.get(route, 409, { 'X-Membership-Id': ownerId })
  }
  await newcomer.post('/realtime/tickets', undefined, 409, { 'X-Membership-Id': ownerId })
  const session = await newcomer.post('/auth/sessions', { membershipId: issued.id })
  assert.ok(!session.owner && !session.menus.includes('admin'))
  await api(origin).post(signIn, auth, 401)
  const current = await admin.get(path(issued.id))
  assert.ok(!current.firstLogin)
  const temporary = path(issued.id) + '/temporary-password'
  const reissue = { resetMfa: false, password: keys.min }
  await admin.post(temporary, reissue, 428)
  await admin.post(temporary, { ...reissue, password: randomUUID() }, 401, match(current))
  const replaced = await admin.post(temporary, reissue, 201, match(current))
  await newcomer.get('/me', 401)
  await admin.post(temporary, reissue, 412, match(current))
  const changed = replaced.accounts[0]
  assert.ok(changed.temporaryPassword !== auth.password)
  await api(origin).post(signIn, { email: issued.email, password: newPassword }, 401)
  const fresh = api(origin)
  const pw = randomUUID()
  await fresh.post(signIn, { email: issued.email, password: changed.temporaryPassword, newPassword: pw }, 200)
  await fresh.post('/auth/sessions', { membershipId: issued.id })
  await fixture(origin, (db) =>
    db.query("UPDATE accounts SET temporary_until=now()-interval '1 hour' WHERE email=$1", [second.email]),
  )
  const expired = await api(origin).post(
    signIn,
    { email: second.email, password: second.temporaryPassword },
    403,
  )
  assert.equal(expired, 'TEMP_EXPIRED')
  const info = await admin.get(path(issued.id))
  const held = await admin.patch(path(issued.id), { status: 'suspended' }, info.etag)
  await fresh.get('/me', 401)
  await api(origin).post(signIn, { email: issued.email, password: pw }, 401)
  await admin.patch(path(issued.id), { status: 'active', roles: member, teamIds: ['product'] }, held.etag)
  await fresh.get('/me', 401)
  const returning = api(origin)
  await returning.login(issued.email, pw, 'sand')
  const task = await returning.post('/teams/product/tasks', {
    title: '미완료 인계 업무',
    assigneeId: issued.id,
  })
  const active = await admin.get(path(issued.id))
  const live = await openLive(origin, returning)
  try {
    let code = 0
    live.on('close', (value) => {
      code = value
    })
    await admin.patch(path(issued.id), { status: 'departed' }, active.etag, [409, 422])
    await admin.patch(path(issued.id), { status: 'departed', handoverId: issued.id }, active.etag, [409, 422])
    const departed = await admin.patch(
      path(issued.id),
      { status: 'departed', handoverId: ownerId },
      active.etag,
    )
    assert.equal(departed.status, 'departed')
    await returning.get('/me', 401)
    await api(origin).post(signIn, { email: issued.email, password: pw }, 401)
    await admin.patch(
      path(issued.id),
      { status: 'active', roles: member, teamIds: ['product'] },
      departed.etag,
      409,
    )
    await admin.post(accounts, batch(user), 409)
    const remaining = await admin.get('/tasks/' + task.id)
    assert.equal(remaining.assigneeId, ownerId)
    assert.equal(remaining.createdBy, issued.id)
    // A team event revalidates the socket even before the regular heartbeat.
    await admin.post('/teams/product/tasks', { title: '퇴사 후 업무 알림' })
    if (!code)
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Account deactivation did not close the socket')), 12000)
        live.once('close', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    assert.equal(code, 1008)
  } finally {
    live.terminate()
  }
}

async function delegatedAccess(origin, admin, keys, ownerId) {
  const grant = make('review' + randomUUID().slice(0, 8), {
    ...member,
    hrAll: true,
    hrPermissions: ['attendance'],
  })
  const [issued] = (await admin.post(accounts, batch(grant))).accounts
  const account = api(origin)
  const credentials = { email: issued.email, password: issued.temporaryPassword, newPassword: randomUUID() }
  const setup = await account.post(signIn, credentials, 202)
  assert.equal(setup.step, 'enroll')
  await account.get('/auth/memberships', 401)
  const value = otp(setup.secret)
  const other = api(origin)
  await other.post(signIn, { ...credentials, otp: value }, 401)
  const invalid = String((Number(value) + 1) % 1000000).padStart(6, '0')
  assert.equal(await account.post(signIn, { ...credentials, otp: invalid }, 401), 'INVALID_OTP')
  await account.post(signIn, { ...credentials, otp: value }, 200)
  const session = await account.post('/auth/sessions', { membershipId: issued.id })
  assert.deepEqual(session.hrPermissions, ['attendance'])
  const attempt = { email: issued.email, password: credentials.newPassword }
  const challenge = await other.post(signIn, attempt, 202)
  assert.equal(challenge.step, 'verify')
  assert.ok(!challenge.secret)
  await other.post(signIn, { ...attempt, otp: value }, 401)
  await other.get('/auth/memberships', 401)
  await account.get('/hr/shift-corrections')
  await account.get('/hr/records', 403)
  await account.get('/hr/records/' + ownerId + '/leave-balances', 403)
  await account.get('/admin/members', 403)
  const view = await admin.get(path(issued.id))
  assert.ok(view.mfaEnabled)
  const {
    rows: [stored],
  } = await fixture(origin, (db) =>
    db.query('SELECT totp_secret FROM accounts WHERE email=$1', [issued.email]),
  )
  assert.ok(stored.totp_secret && stored.totp_secret !== setup.secret)
  await admin.post(
    path(issued.id) + '/temporary-password',
    { password: keys.min, resetMfa: true },
    201,
    match(view),
  )
  await account.get('/me', 401)
  const revoked = await admin.get(path(issued.id))
  assert.ok(!revoked.mfaEnabled && revoked.firstLogin)
}

async function ownership(origin, keys) {
  const first = api(origin)
  const [{ membershipId }] = await first.login('jin', keys.jin, 'moon')
  const candidate = make('transfer' + randomUUID().slice(0, 8), { ...member, admin: true })
  const [issued] = (await first.post(accounts, batch(candidate))).accounts
  const target = path(issued.id)
  const transfer = target + '/transfer'
  const before = await first.get(target)
  await first.post(transfer, { password: keys.jin }, [409, 422], match(before))
  const after = api(origin)
  const password = randomUUID()
  const challenge = await after.post(
    signIn,
    { email: issued.email, password: issued.temporaryPassword, newPassword: password },
    202,
  )
  assert.equal(challenge.step, 'enroll')
  await after.post(
    signIn,
    {
      email: issued.email,
      password: issued.temporaryPassword,
      newPassword: password,
      otp: otp(challenge.secret),
    },
    200,
  )
  assert.ok(!(await after.post('/auth/sessions', { membershipId: issued.id })).owner)
  await after.post(accounts, batch({ ...candidate, username: 'forbidden' }), 403)
  await after.post(accounts, batch(make('blockedhr', { ...member, hrAll: true })), 403)
  await after.patch(target, { roles: { ...member, admin: true, hrAll: true } }, before.etag, 403)
  await after.post('/admin/domain', { domain: 'example.org' }, 403)
  const owner = await after.get(path(membershipId))
  await after.patch(path(membershipId), { status: 'suspended' }, owner.etag, [403, 409])
  await after.post(
    path(membershipId) + '/temporary-password',
    { password, resetMfa: true },
    403,
    match(owner),
  )
  const eligible = await first.get(target)
  await first.post(transfer, { password: keys.jin }, 204, match(eligible))
  await first.get('/me', 401)
  await after.get('/me', 401)
  const successor = api(origin)
  const verify = await successor.post(signIn, { email: issued.email, password }, 202)
  assert.equal(verify.step, 'verify')
  await fixture(origin, (db) => db.query('UPDATE accounts SET totp_last=NULL WHERE email=$1', [issued.email]))
  await successor.post(signIn, { email: issued.email, password, otp: otp(challenge.secret) }, 200)
  assert.ok((await successor.post('/auth/sessions', { membershipId: issued.id })).owner)
  const owners = (await successor.get('/admin/members')).items.filter((m) => m.owner)
  assert.deepEqual(
    owners.map((m) => m.id),
    [issued.id],
  )
  const pending = await successor.post('/admin/domain', { domain: 'example.org' }, 200)
  assert.ok(!pending.domainVerified && pending.txtValue)
  assert.equal(pending.domain, 'moon.mingle.test')
  const issuedLater = (await successor.post(accounts, batch(make('after' + randomUUID().slice(0, 8)))))
    .accounts[0]
  assert.ok(issuedLater.email.endsWith('@moon.mingle.test'))
}

export async function managedAccounts(origin, keys) {
  const admin = api(origin)
  const [{ membershipId }] = await admin.login('min', keys.min, 'sand')
  await revokedEndpoints(origin, admin)
  await issueAndRevoke(origin, admin, keys, membershipId)
  await delegatedAccess(origin, admin, keys, membershipId)
  if (process.env.MINGLE_CAPACITY === '1') {
    const group = Array.from({ length: 40 }, (_, i) => make('roster' + i))
    await admin.post(accounts, batch(...group, make('pastlimit')), 422)
    const result = await admin.post(accounts, batch(...group))
    assert.equal(result.accounts.length, 40)
    assert.equal(new Set(result.accounts.map((row) => row.temporaryPassword)).size, 40)
    console.log('PASS · issued 40 distinct credentials in one atomic batch')
  }
  const who = await admin.get(path(membershipId))
  await admin.patch(path(membershipId), { teamIds: who.teamIds, roles: who.roles }, who.etag)
  await admin.get('/me', 401)
  await ownership(origin, keys)
}
