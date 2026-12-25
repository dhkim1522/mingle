// Pilot smoke test for the existing fictitious pilot. Never send credentials to CLI-provided hosts.
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { api } from './access.mjs'
import { openLive } from './capacity.mjs'
import { draft } from './boundaries.mjs'
import { pilotTarget } from './pilot-target.mjs'

if (import.meta.main) await runPilot(process.argv[2], process.argv[3])

export async function runPilot(expected, name, read) {
  const target = pilotTarget(expected, name, read)
  const { origin } = target
  await target.verify()
  const keys = target.keys()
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
    assert.deepEqual(Object.keys(security).sort(), ['email', 'otherSessions'])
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
      '/me/home',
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
    for (const [alias, surface] of [
      ['min', 'app'],
      ['owner', 'platform'],
    ]) {
      const admin = api(origin, surface)
      const consoleSession = surface === 'platform'
      await admin.login(alias, keys[alias])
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
        console.log('PASS · password-only ' + surface + ' administration')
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
}
