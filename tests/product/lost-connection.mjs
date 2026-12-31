import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// The database can drop a connection at any time: a failover, a restart or a pooler limit.
// Only the request that was using it may fail. The server, colleagues and other companies go on.
export async function lostConnection(origin, keys) {
  const min = api(origin)
  const yun = api(origin)
  const jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  await fixture(origin, async (db) => {
    // Hold the company, so the request is certain to be using its connection.
    await db.query("BEGIN; SELECT 1 FROM tenants WHERE id='sand' FOR UPDATE")
    try {
      // A write, because only those wait for each other.
      const request = min.post('/drive/folders', { name: '끊긴 연결' }, [500, 503])
      let lost = 0
      for (let i = 0; i < 50 && !lost; i++) {
        await pause(50)
        // Inside a transaction the list of connections stays as first read.
        await db.query('SELECT pg_stat_clear_snapshot()')
        const { rowCount } = await db.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
           WHERE usename='mingle_runtime' AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`,
        )
        lost = rowCount
      }
      assert.ok(lost, 'no connection was in use')
      await request
      await jin.get('/rooms')
    } finally {
      await db.query('ROLLBACK')
    }
  })
  assert.equal((await fetch(origin + '/health/ready')).status, 200)
  await min.get('/rooms')
  await yun.get('/rooms')
}
