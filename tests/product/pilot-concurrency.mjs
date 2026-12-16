import assert from 'node:assert/strict'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'
import { pilotTarget } from './pilot-target.mjs'

// Only the disposable integration database may create synthetic members.
export async function localParticipants(origin, keys) {
  return fixture(origin, async (db) => {
    const { rows } = await db.query(`
      WITH added AS (
        INSERT INTO accounts (id,email,display_name,password_hash,surface,company_id)
        SELECT 'parallel-'||i,'parallel-'||i||'@'||company_id||'.mingle.test',
          '시범 계정 '||i,password_hash,'app',company_id
        FROM accounts,generate_series(1,10) i
        WHERE id=CASE WHEN i%2=0 THEN 'yun' ELSE 'jin' END
        RETURNING id,company_id,display_name,email
      ), enrolled AS (
        INSERT INTO members(tenant_id,account_id,display_name,roles,status)
        SELECT company_id,id,display_name,'{"admin":false,"hrAll":false,"leadTeamIds":[],"hrTeamIds":[]}','active'
        FROM added RETURNING account_id
      )
      SELECT company_id AS "tenantId",email FROM added JOIN enrolled ON account_id=id`)
    return rows.map((row) => ({ ...row, password: row.tenantId === 'sand' ? keys.yun : keys.jin }))
  })
}

export async function parallelLogin(origin, participants) {
  assert.ok(Array.isArray(participants) && participants.length === 10, 'Need ten test accounts')
  assert.ok(
    participants.every(
      (p) =>
        ['sand', 'moon'].includes(p.tenantId) &&
        typeof p.email === 'string' &&
        p.email.endsWith('@' + p.tenantId + '.mingle.test') &&
        typeof p.password === 'string' &&
        p.password.length,
    ),
  )
  assert.equal(new Set(participants.map((p) => p.email.toLowerCase())).size, 10)
  assert.equal(new Set(participants.map((p) => p.tenantId)).size, 2)
  const clients = participants.map(() => api(origin))
  await Promise.all(clients.map((client) => client.get('/auth/csrf?surface=app')))
  const results = await Promise.allSettled(
    clients.map(async (client, i) => {
      const { email, password, tenantId } = participants[i]
      const start = performance.now()
      const session = await client.post('/auth/login', { email, password, startSession: true }, 200)
      try {
        const elapsed = performance.now() - start
        assert.ok(session.membership.tenantId === tenantId)
        const { items } = await client.get('/auth/memberships')
        assert.ok(items.length === 1 && items[0].tenantId === tenantId)
        const scoped = { 'X-Membership-Id': session.membership.membershipId }
        const me = await client.get('/me', 200, scoped)
        assert.ok(
          me.membership.tenantId === tenantId &&
            me.membership.membershipId === session.membership.membershipId,
        )
        return Math.ceil(elapsed)
      } finally {
        await client.request('DELETE', '/auth/sessions/current', undefined, 204)
      }
    }),
  )
  const times = results
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value)
    .sort((a, b) => a - b)
  console.log('Parallel login and company checks ' + times.length + '/10 · ms [' + times.join(', ') + ']')
  assert.equal(times.length, 10, 'Concurrent login, isolation or cleanup failed')
}

if (import.meta.main) {
  const target = pilotTarget(process.argv[2], 'candidate')
  await target.verify()
  await parallelLogin(target.origin, target.keys().concurrent)
  await target.verify()
}
