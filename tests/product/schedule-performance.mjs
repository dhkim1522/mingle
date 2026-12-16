import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// Exercise the real API after the page timings. Half of the current month
// belongs to a different team, even though the viewer is on the guest list.
export async function schedulePerformance(origin, keys) {
  const viewer = api(origin)
  const [{ membershipId }] = await viewer.login('yun', keys.yun, 'sand')
  const prefix = randomUUID()
  await fixture(origin, async (db) => {
    await db.query(
      `WITH added AS (
         INSERT INTO company_events(tenant_id,id,kind,title,starts_at,ends_at,time_zone,created_by,attendee_ids)
         SELECT 'sand', $1::text || '-' || n, 'meeting', '일정 조회 검사 ' || n,
           d, d + interval '1 hour','Asia/Seoul', m.id, ARRAY[$2::text]
         FROM members m CROSS JOIN generate_series(1,10000) AS numbers(n)
         CROSS JOIN LATERAL (SELECT CASE WHEN n <= 400 THEN timestamptz '2038-04-10 10:00+09'
            ELSE timestamptz '2010-01-01 10:00+09' + n * interval '1 hour' END AS d) AS dates
         WHERE m.tenant_id='sand' AND m.account_id='sol' RETURNING tenant_id,id)
       INSERT INTO company_event_audiences(tenant_id,event_id,team_id)
         SELECT tenant_id,id,CASE WHEN right(id,1)::int%2=0 THEN 'product' ELSE 'design' END FROM added`,
      [prefix, membershipId],
    )
    await db.query('ANALYZE company_events')
    await db.query('ANALYZE company_event_audiences')
  })
  const samples = []
  for (let i = 0; i < 8; i++) {
    const start = performance.now()
    const { items } = await viewer.get('/company/calendar?from=2038-04-01&to=2038-05-01&teamIds=product')
    samples.push(performance.now() - start)
    const records = items.filter((row) => row.type === 'company' && row.event.id.startsWith(prefix))
    assert.equal(records.length, 200)
    assert.ok(records.every((row) => Number(row.event.id.at(-1)) % 2 === 0))
  }
  samples.sort((a, b) => a - b)
  console.log(
    '10,000 meetings · 400 in month · 200 visible · API p75=' +
      Math.ceil(samples[5]) +
      'ms · max=' +
      Math.ceil(samples[7]) +
      'ms',
  )
  await viewer.request('DELETE', '/auth/sessions/current', undefined, 204)
}
