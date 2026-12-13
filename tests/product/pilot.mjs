// Pilot smoke test for the existing fictitious pilot. Never send credentials to CLI-provided hosts.
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { api } from './access.mjs'
import { openLive } from './capacity.mjs'
import { draft } from './boundaries.mjs'
const origin = 'https://mingle-staging-probe.onrender.com'
const expected = process.argv[2]
assert.match(expected ?? '', /^[0-9a-f]{40}$/)
const ready = await fetch(origin + '/health/ready', {
  redirect: 'error',
  signal: AbortSignal.timeout(120000),
})
const info = await ready.json()
assert.equal(info.ready, true)
assert.equal(info.release, expected.slice(0, 12))
const keys = JSON.parse(readFileSync('apps/server/.local/pilot/accounts.json'))
const user = api(origin),
  member = api(origin)
let live
try {
  for (const path of ['/', '/login', '/admin', '/app', '/platform']) {
    const r = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type') ?? '', /^text\/html/)
  }
  for (const path of ['/signup', '/invite', '/reset']) {
    const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
    assert.ok([301, 302, 303, 307, 308].includes(response.status))
    assert.equal(new URL(response.headers.get('location'), origin).href, origin + '/login')
  }
  console.log('PASS · pilot HTTPS and deployed revision')
  const choices = await user.login('yun', keys.yun, 'sand')
  assert.deepEqual(
    choices.map((m) => m.tenantId),
    ['sand'],
  )
  const me = await user.get('/me')
  const security = await user.get('/auth/security')
  assert.equal(security.email, 'yun@sand.mingle.test')
  assert.ok(Number.isSafeInteger(security.otherSessions))
  assert.equal(typeof security.mfaEnabled, 'boolean')
  await user.get('/platform/security', 401)
  console.log('PASS · account details and separate platform authentication')
  assert.ok(!me.owner && !me.menus.includes('admin') && !me.menus.includes('hr'))
  const tasks = await user.get('/teams/product/tasks')
  assert.ok(tasks.items.length)
  for (const path of [
    '/teams',
    '/members',
    '/rooms',
    '/rooms/launch/messages',
    '/me/policies',
    '/me/shifts/current',
    '/approvals?box=inbox',
    '/notifications',
  ])
    await user.get(path)
  console.log('PASS · sign-in, directory, chat, tasks, policy, shifts and approvals')
  live = await openLive(origin, user)
  console.log('PASS · authenticated WSS')
  await member.login('sol', keys.sol, 'sand')
  await member.get('/admin/overview', 403)
  await member.get('/hr/records', 403)
  await member.get('/platform/tenants', 401)
  await member.get('/teams/product/tasks', 404)
  console.log('PASS · member, team and administrator boundaries')
  // Optional, already enrolled fixtures. Never enroll the user's device for them.
  for (const [alias, surface, otp] of [
    ['min', 'app', process.env.MINGLE_PILOT_ADMIN_OTP],
    ['owner', 'platform', process.env.MINGLE_PILOT_OWNER_OTP],
  ]) {
    if (!otp) continue
    const admin = api(origin, surface)
    const consoleSession = surface === 'platform'
    const path = consoleSession ? '/platform/sessions' : '/auth/login'
    const credentials = {
      email: consoleSession ? 'owner@mingle.test' : 'min@sand.mingle.test',
      password: keys[alias],
    }
    const challenge = await admin.post(path, credentials, 202)
    assert.equal(challenge.step, 'verify')
    await admin.post(path, { ...credentials, otp }, consoleSession ? 201 : 200)
    try {
      if (consoleSession) {
        const tenants = await admin.get('/platform/tenants')
        assert.ok(tenants.items.length >= 2)
        await admin.get('/platform/data/messages', 403)
      } else {
        const { items } = await admin.get('/auth/memberships')
        assert.deepEqual(
          items.map((m) => m.tenantId),
          ['sand'],
        )
        const session = await admin.post('/auth/sessions', { membershipId: items[0].membershipId })
        assert.ok(session.owner && session.menus.includes('admin') && session.menus.includes('hr'))
        await admin.get('/admin/overview')
        await admin.get('/hr/records')
      }
      console.log('PASS · two-factor ' + surface + ' administration')
    } finally {
      await admin.request(
        'DELETE',
        consoleSession ? '/platform/sessions/current' : '/auth/sessions/current',
        undefined,
        204,
      )
    }
  }
  const bytes = randomUUID()
  const file = await user.post('/attachments', draft('launch', randomUUID(), bytes))
  assert.equal(file.state, 'clean')
  const path = '/attachments/' + file.id + '/content'
  assert.equal((await user.get(path)).toString(), bytes)
  await member.get(path, 404)
  console.log('PASS · private file round trip and draft access. Draft expires after one day.')
} finally {
  live?.terminate()
  await Promise.allSettled([
    user.request('DELETE', '/auth/sessions/current', undefined, 204),
    member.request('DELETE', '/auth/sessions/current', undefined, 204),
  ])
}
