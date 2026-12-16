import type { Pool, PoolClient } from 'pg'
import { sendNotification } from 'web-push'
import { test } from './config'
import { validRegistration, vapidKeys } from './notification-options'
import { delivery } from './push-preview'

// Recompute eligibility from the live task. A restart later on the same
// working day is safe, and a new assignee/date has its own unique key.
export async function reminders(db: PoolClient, tenant: string, now = new Date()) {
  await db.query(
    `WITH local_time AS (SELECT $2::timestamptz AT TIME ZONE time_zone AS at FROM tenants
      WHERE id=$1 AND state='active')
     INSERT INTO notices(tenant_id,member_id,kind,target_id,category,reminder_date)
     SELECT task.tenant_id,task.assignee_id,'task',task.id,'due',task.due_on
       FROM tasks task JOIN members m ON m.tenant_id=task.tenant_id AND m.id=task.assignee_id
       JOIN team_members tm ON tm.tenant_id=task.tenant_id AND tm.team_id=task.team_id AND tm.member_id=m.id
       JOIN notification_preferences p ON p.tenant_id=m.tenant_id AND p.member_id=m.id
       CROSS JOIN local_time
       WHERE task.tenant_id=$1 AND m.status='active' AND task.status<>'done'
       AND task.due_on=local_time.at::date+1 AND local_time.at::time>='09:00' AND NOT 'due'=ANY(p.muted)
     ON CONFLICT DO NOTHING`,
    [tenant, now],
  )
}

async function transaction<T>(pool: Pool, tenant: string, run: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
    const result = await run(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    db.release()
  }
}

type Transport = typeof sendNotification
export async function processNotifications(pool: Pool, tenant: string, send: Transport, maintain = false) {
  const ids = await transaction(pool, tenant, async (db) => {
    if (maintain) {
      await db.query('DELETE FROM push_deliveries WHERE tenant_id=$1 AND expires_at<=clock_timestamp()', [
        tenant,
      ])
      await reminders(db, tenant)
    }
    // Lease before external I/O. A crashed worker leaves the next retry time
    // behind, and concurrent workers skip already claimed deliveries.
    const { rows } = await db.query<{ id: string }>(
      `WITH ready AS (
        SELECT id FROM push_deliveries WHERE tenant_id=$1 AND next_at<=clock_timestamp()
        AND expires_at>clock_timestamp() AND attempts<4
        ORDER BY next_at LIMIT 12 FOR UPDATE SKIP LOCKED)
      UPDATE push_deliveries q SET attempts=attempts+1,
        next_at=clock_timestamp()+interval '30 seconds'*(1<<attempts)
      FROM ready WHERE q.tenant_id=$1 AND q.id=ready.id RETURNING q.id`,
      [tenant],
    )
    return rows.map((row) => row.id)
  })
  for (let offset = 0; offset < ids.length; offset += 3) {
    await Promise.all(
      ids.slice(offset, offset + 3).map(async (id) => {
        const entry = await transaction(pool, tenant, (db) => delivery(db, tenant, id))
        const vapidDetails = vapidKeys()
        if (!entry || !validRegistration(entry.item.registration) || !vapidDetails) {
          await transaction(pool, tenant, (db) =>
            db.query('DELETE FROM push_deliveries WHERE tenant_id=$1 AND id=$2', [tenant, id]),
          )
          return
        }
        const {
          registration: { endpoint, ...keys },
          member,
          expires,
        } = entry.item
        let permanentFailure = false
        let expired = false
        try {
          await send({ endpoint, keys }, JSON.stringify({ id, membershipId: member }), {
            vapidDetails,
            TTL: Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000)),
            topic: id.replaceAll('-', ''),
            timeout: 5000,
          })
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode
          if (!status || status >= 500 || status === 429 || status === 408) return
          permanentFailure = true
          expired = status === 404 || status === 410
        }
        await transaction(pool, tenant, (db) =>
          expired
            ? db.query(
                `DELETE FROM push_subscriptions s USING push_deliveries q
          WHERE q.tenant_id=$1 AND q.id=$2 AND s.tenant_id=q.tenant_id
          AND s.device_id=q.device_id AND s.member_id=q.member_id`,
                [tenant, id],
              )
            : permanentFailure
              ? db.query('DELETE FROM push_deliveries WHERE tenant_id=$1 AND id=$2', [tenant, id])
              : db.query(
                  `UPDATE push_deliveries SET next_at=NULL,expires_at=now()+interval '1 day'
                  WHERE tenant_id=$1 AND id=$2`,
                  [tenant, id],
                ),
        )
      }),
    )
  }
}

export function startNotificationWorker(pool: Pool) {
  if (test) return // The isolated suite runs the same queue with a local transport.
  let busy = false
  let lastMaintenance = 0
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      const maintain = Date.now() - lastMaintenance >= 60000
      const { rows } = await pool.query<{ id: string }>("SELECT id FROM tenants WHERE state='active'")
      for (const { id } of rows) {
        try {
          await processNotifications(pool, id, sendNotification, maintain)
        } catch {
          console.error('Notification processing postponed')
        }
      }
      if (maintain) lastMaintenance = Date.now()
    } catch {
      console.error('Notification queue unavailable')
    } finally {
      busy = false
    }
  }
  setInterval(tick, 3000).unref()
}
