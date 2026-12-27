import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { api } from './access.mjs'
import { openLive } from './capacity.mjs'
import { address, fixture } from './managed-login.mjs'
import { activateLink, delivery, links, requestLink } from './password-links.mjs'

const member = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
const make = (username, roles = member) => ({
  username,
  personalEmail: username + '@example.com',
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
  await admin.post(accounts, batch(user, { ...next, personalEmail: undefined }), 422)
  await admin.post(accounts, batch({ ...user, personalEmail: 'bad' }), 422)
  const people = await admin.get('/admin/members')
  assert.ok(!people.items.some((row) => row.displayName === user.displayName))
  const resp = await admin.post(accounts, batch(user, next), 201, key)
  await admin.post(accounts, batch(user, next), 409, key)
  assert.equal(resp.accounts.length, 2)
  const [issued, second] = resp.accounts
  assert.equal(issued.email, user.username + '@sand.mingle.test')
  assert.ok(resp.accounts.every((a) => a.maskedEmail && !a.temporaryPassword && !a.token))
  assert.ok(!JSON.stringify(resp).includes(user.personalEmail))
  assert.ok(Math.abs(Date.parse(issued.expiresAt) - Date.now() - 72 * 3600000) < 60000)
  const initial = await admin.get(path(issued.id))
  assert.ok(initial.firstLogin && !initial.owner && !('mfaEnabled' in initial))
  assert.equal(initial.temporaryPassword, undefined)
  assert.ok((await admin.get('/admin/overview')).pendingAccounts >= 2)
  assert.equal(initial.temporaryExpired, false)
  const newcomer = api(origin)
  const anon = api(origin)
  // No address of its own, another company and an account not set up yet all get the usual reply.
  const accepted = { expiresIn: 1800 }
  for (const who of [address('yun'), user.username + '@moon.mingle.test', issued.email])
    assert.deepEqual(await anon.post(links + 'request', { email: who }, 200), accepted)
  await anon.post(links + 'request', { email: issued.email, personalEmail: next.personalEmail }, 422)
  const { email } = issued
  await newcomer.get('/auth/memberships', 401)
  await newcomer.post('/auth/sessions', { membershipId: issued.id }, 401)
  const newPassword = randomUUID()
  const firstToken = await activateLink(origin, newcomer, issued, newPassword)
  await anon.post(links + 'complete', { token: firstToken, newPassword }, 404)
  await newcomer.post('/auth/sessions', { membershipId: ownerId }, 404)
  for (const route of ['/me', '/rooms', '/members', '/admin/overview', '/hr/records', '/notifications']) {
    await newcomer.get(route, 409, { 'X-Membership-Id': ownerId })
  }
  await newcomer.post('/realtime/tickets', undefined, 409, { 'X-Membership-Id': ownerId })
  const session = await newcomer.post('/auth/sessions', { membershipId: issued.id })
  assert.ok(!session.owner && !session.menus.includes('admin'))
  const { token } = await requestLink(origin, anon, email)
  assert.deepEqual(await anon.post(links + 'request', { email }, 200), accepted)
  await anon.post(links + 'check', { token }, 200)
  await anon.post(links + 'complete', { token, newPassword }, 422)
  await newcomer.get('/me')
  assert.ok(!JSON.stringify(await staff.get('/members')).includes(user.personalEmail))
  // Make the resend window elapse without sleeping in the test.
  await fixture(origin, (db) =>
    db.query("UPDATE accounts SET link_requested=now()-interval '61 seconds' WHERE email=$1", [email]),
  )
  const replacement = await requestLink(origin, anon, email)
  await anon.post(links + 'check', { token }, 404)
  assert.deepEqual(await anon.post(links + 'check', { token: replacement.token }, 200), {
    email,
    first: false,
  })
  const renewed = randomUUID()
  const save = () =>
    api(origin).post(links + 'complete', { token: replacement.token, newPassword: renewed }, [204, 404])
  const results = await Promise.all([save(), save()])
  assert.equal(results.filter((result) => result === 'LINK_INVALID').length, 1)
  await newcomer.get('/me', 401)
  const loggedIn = api(origin)
  await loggedIn.login(email, renewed, 'sand')
  const beforeReissue = await requestLink(origin, anon, email)
  const current = await admin.get(path(issued.id))
  assert.ok(!current.firstLogin)
  const temporary = path(issued.id) + '/temporary-password'
  const reissue = { password: keys.min }
  await admin.post(temporary, reissue, 428)
  await admin.post(temporary, { ...reissue, password: randomUUID() }, 401, match(current))
  const replaced = await admin.post(temporary, reissue, 201, match(current))
  await loggedIn.get('/me', 401)
  await admin.post(temporary, reissue, 412, match(current))
  const changed = replaced.accounts[0]
  assert.ok(changed.maskedEmail && !changed.temporaryPassword)
  await anon.post(links + 'check', { token: beforeReissue.token }, 404)
  await api(origin).post(signIn, { email, password: renewed }, 401)
  const fresh = api(origin)
  const pw = randomUUID()
  await activateLink(origin, fresh, changed, pw)
  await fresh.post('/auth/sessions', { membershipId: issued.id })
  const old = await delivery(origin, second.email)
  await fixture(origin, (db) =>
    db.query("UPDATE accounts SET link_expires=now()-interval '1 hour' WHERE email=$1", [second.email]),
  )
  await anon.post(links + 'complete', { token: old.token, newPassword }, 404)
  assert.ok((await admin.get(path(second.id))).firstLogin)
  const beforeSuspension = await requestLink(origin, anon, email)
  const info = await admin.get(path(issued.id))
  const held = await admin.patch(path(issued.id), { status: 'suspended' }, info.etag)
  assert.ok((await admin.get('/admin/overview')).suspendedMembers >= 1)
  await fresh.get('/me', 401)
  await api(origin).post(signIn, { email: issued.email, password: pw }, 401)
  await admin.patch(path(issued.id), { status: 'active', roles: member, teamIds: ['product'] }, held.etag)
  await fresh.get('/me', 401)
  await anon.post(links + 'check', { token: beforeSuspension.token }, 404)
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
    assert.ok((await admin.get('/admin/overview')).departedMembers >= 1)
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
  const password = randomUUID()
  await account.get('/auth/memberships', 401)
  await activateLink(origin, account, issued, password)
  const session = await account.post('/auth/sessions', { membershipId: issued.id })
  assert.deepEqual(session.hrPermissions, ['attendance'])
  const attempt = { email: issued.email, password }
  const other = api(origin)
  await other.post(signIn, { ...attempt, otp: '000000' }, 422)
  await other.get('/auth/memberships', 401)
  await other.post(signIn, attempt, 200)
  await account.get('/hr/shift-corrections')
  await account.get('/hr/records', 403)
  await account.get('/hr/records/' + ownerId + '/leave-balances', 403)
  const scheduled = '/hr/records/' + ownerId + '/leave-requests'
  await account.get(scheduled, 403)
  await account.post(scheduled + '/' + randomUUID() + '/cancel', { reason: '근태 담당자' }, 403, {
    'If-Match': '"v1"',
  })
  await account.get('/admin/members', 403)
  const view = await admin.get(path(issued.id))
  assert.ok(!('mfaEnabled' in view))
  const reset = path(issued.id) + '/temporary-password'
  await admin.post(reset, { password: keys.min, resetMfa: true }, 422, match(view))
  await admin.post(reset, { password: keys.min }, 201, match(view))
  await account.get('/me', 401)
  await other.get('/auth/memberships', 401)
  assert.ok((await admin.get(path(issued.id))).firstLogin)
}

// A previous release stored opaque values for these accounts. Even an unreadable
// legacy value must not trigger a challenge, change on login or reach the client.
export async function legacyLogin(origin, keys) {
  await fixture(origin, async (db) => {
    const marker = randomUUID()
    const { rowCount } = await db.query(
      "UPDATE accounts SET totp_secret=$1,totp_last=42 WHERE email IN ('owner@mingle.test','min@sand.mingle.test','yun@sand.mingle.test')",
      [marker],
    )
    assert.equal(rowCount, 3)
    for (const alias of ['owner', 'min', 'yun']) {
      const platform = alias === 'owner'
      const session = api(origin, platform ? 'platform' : 'app')
      const action = platform ? '/platform/sessions' : '/auth/login'
      const email = address(alias)
      await session.post(action, { email, password: randomUUID() }, 401)
      await session.post(action, { email, password: keys[alias], otp: '000000' }, 422)
      await session.get(platform ? '/platform/tenants' : '/auth/memberships', 401)
      const auth = platform
        ? await session.login('owner', keys.owner)
        : await session.post(action, { email, password: keys[alias] }, 200)
      assert.deepEqual(Object.keys(auth).sort(), platform ? ['expiresAt', 'ownerId'] : ['accountId', 'email'])
      if (!platform) {
        const {
          items: [membership],
        } = await session.get('/auth/memberships')
        await session.post('/auth/sessions', { membershipId: membership.membershipId })
      }
      const info = await session.get(platform ? '/platform/security' : '/auth/security')
      assert.deepEqual(info, { email, otherSessions: 0, ...(platform ? {} : { recovery: {} }) })
      await session.request(
        'DELETE',
        platform ? '/platform/sessions/current' : '/auth/sessions/current',
        undefined,
        204,
      )
    }
    assert.equal(
      (await db.query('SELECT id FROM accounts WHERE totp_secret=$1 AND totp_last=42', [marker])).rowCount,
      3,
    )
  })
}

async function ownership(origin, keys) {
  const first = api(origin)
  const [{ membershipId }] = await first.login('jin', keys.jin, 'moon')
  const candidate = make('transfer' + randomUUID().slice(0, 8), { ...member, admin: true })
  const [issued] = (await first.post(accounts, batch(candidate))).accounts
  const target = path(issued.id)
  const transfer = target + '/transfer'
  const before = await first.get(target)
  assert.equal(await first.post(transfer, { password: keys.jin }, 409, match(before)), 'SUCCESSOR_NOT_READY')
  const after = api(origin)
  const password = randomUUID()
  await activateLink(origin, after, issued, password)
  assert.ok(!(await after.post('/auth/sessions', { membershipId: issued.id })).owner)
  await after.post(accounts, batch({ ...candidate, username: 'forbidden' }), 403)
  await after.post(accounts, batch(make('blockedhr', { ...member, hrAll: true })), 403)
  await after.patch(target, { roles: { ...member, admin: true, hrAll: true } }, before.etag, 403)
  await after.post('/admin/domain', { domain: 'example.org' }, 403)
  const owner = await after.get(path(membershipId))
  await after.patch(path(membershipId), { status: 'suspended' }, owner.etag, [403, 409])
  await after.post(path(membershipId) + '/temporary-password', { password }, 403, match(owner))
  const eligible = await first.get(target)
  await first.post(transfer, { password: randomUUID() }, 401, match(eligible))
  // An appointed approval form owner who becomes the top administrator keeps the forms by that role.
  const formOwner = '/admin/approval-form-owner'
  await first.request('PUT', formOwner, { membershipId: issued.id })
  await first.post(transfer, { password: keys.jin }, 204, match(eligible))
  await first.get('/me', 401)
  await after.get('/me', 401)
  // Whoever issued the account chose its address, so it must not open the top administrator's account.
  await api(origin).post(links + 'request', { email: issued.email }, 200)
  await delay(300)
  await fixture(origin, async (db) => {
    const { rows } = await db.query('SELECT link_nonce,personal_email FROM accounts WHERE email=$1', [
      issued.email,
    ])
    assert.deepEqual(rows, [{ link_nonce: null, personal_email: null }])
  })
  const successor = api(origin)
  await successor.post(signIn, { email: issued.email, password }, 200)
  assert.ok((await successor.post('/auth/sessions', { membershipId: issued.id })).owner)
  const owners = (await successor.get('/admin/members')).items.filter((m) => m.owner)
  assert.deepEqual(
    owners.map((m) => m.id),
    [issued.id],
  )
  assert.deepEqual((await successor.get('/admin/approval-forms')).owner, {
    membershipId: issued.id,
    displayName: candidate.displayName,
    owner: true,
  })
  const previous = api(origin)
  await previous.login('jin', keys.jin, 'moon')
  assert.equal(await previous.request('PUT', formOwner, { membershipId }, 403), 'OWNER_REQUIRED')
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
    const tokens = new Set()
    for (const row of result.accounts) tokens.add((await delivery(origin, row.email)).token)
    assert.equal(tokens.size, 40)
    console.log('PASS · issued 40 distinct credentials in one atomic batch')
  }
  const who = await admin.get(path(membershipId))
  await admin.patch(path(membershipId), { teamIds: who.teamIds, roles: who.roles }, who.etag)
  await admin.get('/me', 401)
  await ownership(origin, keys)
}
