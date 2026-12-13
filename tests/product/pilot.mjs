// Operator-only smoke test for the existing fictitious pilot. Never send credentials to CLI-provided hosts.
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
  member = api(origin),
  operator = api(origin, 'platform')
let live
try {
  for (const path of ['/', '/login', '/signup', '/admin', '/app', '/platform']) {
    const r = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type') ?? '', /^text\/html/)
  }
  console.log('PASS · pilot HTTPS and deployed revision')
  const choices = await user.login('min', keys.min, 'sand')
  assert.ok(choices.some((m) => m.tenantId === 'moon'))
  const me = await user.get('/me')
  assert.ok(me.menus.includes('admin') && me.menus.includes('hr'))
  const tasks = await user.get('/teams/product/tasks')
  assert.ok(tasks.items.length)
  for (const path of [
    '/admin/overview',
    '/teams',
    '/members',
    '/rooms',
    '/rooms/launch/messages',
    '/me/policies',
    '/hr/records',
    '/me/shifts/current',
    '/approvals?box=inbox',
    '/notifications',
  ])
    await user.get(path)
  console.log('PASS · sign-in, directory, chat, tasks, policy, HR, shifts and approvals')
  live = await openLive(origin, user)
  console.log('PASS · authenticated WSS')
  await member.login('yun', keys.yun, 'sand')
  await member.get('/admin/overview', 403)
  await member.get('/hr/records', 403)
  await operator.login('owner', keys.owner)
  const tenants = await operator.get('/platform/tenants')
  assert.ok(tenants.items.length >= 2)
  await operator.get('/platform/data/messages', 403)
  console.log('PASS · manager, member and operator boundaries')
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
    operator.request('DELETE', '/platform/sessions/current', undefined, 204),
  ])
}
