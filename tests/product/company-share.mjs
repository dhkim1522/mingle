import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

const timed = async (work) => {
  const from = performance.now()
  const result = await work()
  return { ms: performance.now() - from, result }
}
// One company is held up completely, by more requests than there are connections. The others notice nothing.
export async function companyShare(origin, keys) {
  const min = api(origin)
  const yun = api(origin)
  const jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  const held = await fixture(origin, async (db) => {
    await db.query("BEGIN; SELECT 1 FROM tenants WHERE id='sand' FOR UPDATE")
    try {
      const stuck = Array.from({ length: 30 }, (_, i) =>
        timed(() => [min, yun][i % 2].get('/rooms', [200, 503])),
      )
      await pause(300)
      for (let i = 0; i < 8; i++) {
        const others = await Promise.all([
          timed(() => jin.get('/rooms')),
          timed(() => jin.get('/notifications')),
          timed(async () => assert.equal((await fetch(origin + '/health/ready')).status, 200)),
        ])
        for (const { ms } of others) assert.ok(ms < 1000, `another company waited ${Math.round(ms)}ms`)
        await pause(200)
      }
      return await Promise.all(stuck)
    } finally {
      await db.query('ROLLBACK')
    }
  })
  // They give up in time and say so, rather than keep a connection until the statement ends.
  for (const { ms, result } of held) {
    assert.equal(result, 'UNAVAILABLE')
    assert.ok(ms < 9500, `gave up after ${Math.round(ms)}ms`)
  }
  await Promise.all([min.get('/rooms'), yun.get('/rooms')])
}
