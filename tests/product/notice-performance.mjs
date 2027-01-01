import assert from 'node:assert/strict'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

/**
 * Every query of this server answers 25 ms late, so one query for each notice would take minutes here on any
 * machine. The number on the bell is read on every screen.
 */
export async function noticePerformance(origin, keys) {
  const viewer = api(origin)
  const [{ membershipId }] = await viewer.login('yun', keys.yun, 'sand')
  const read = async () => {
    const start = performance.now()
    const inbox = await viewer.get('/notifications?limit=1')
    return { ms: performance.now() - start, unread: inbox.unreadCount }
  }
  await read()
  const few = await read()
  await fixture(origin, async (db) => {
    await db.query(
      `INSERT INTO notices(tenant_id,member_id,kind,target_id,category,created_at)
       SELECT 'sand',$1,'message',m.id,'group',now()-n*interval '1 minute'
       FROM generate_series(1,10000) n
       JOIN LATERAL (SELECT m.id FROM messages m JOIN room_members r ON r.tenant_id=m.tenant_id
         AND r.room_id=m.room_id AND r.member_id=$1 WHERE m.tenant_id='sand' ORDER BY m.seq,m.id LIMIT 1) m ON true`,
      [membershipId],
    )
    await db.query('ANALYZE notices')
  })
  const many = await read()
  console.log(
    `10,000 more notices · ${Math.ceil(few.ms)}ms → ${Math.ceil(many.ms)}ms · unread ${many.unread}`,
  )
  assert.equal(many.unread - few.unread, 10000)
  assert.ok(many.ms - few.ms < 1000, '알림이 많을수록 알림 수를 읽는 시간이 늘어납니다')
  await viewer.request('DELETE', '/auth/sessions/current', undefined, 204)
}
