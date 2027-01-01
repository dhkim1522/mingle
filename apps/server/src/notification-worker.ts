import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { sendNotification } from 'web-push'
import { companyQueue, connectFor } from './connections'
import { test } from './config'
import { reason } from './failure'
import { reachable, vapidKeys } from './notification-options'
import { type PhoneTransport, phoneMessage, sendToPhone } from './phone-push'
import { delivery, pushText } from './push-preview'
import { persistEvents } from './realtime'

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
       CROSS JOIN local_time
       WHERE task.tenant_id=$1 AND m.status='active' AND task.status<>'done'
       AND task.due_on=local_time.at::date+1 AND local_time.at::time>='09:00'
     ON CONFLICT DO NOTHING`,
    [tenant, now],
  )
}

async function transaction<T>(pool: Pool, tenant: string, run: (db: PoolClient) => Promise<T>) {
  const db = await connectFor(pool, tenant)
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
export async function processNotifications(
  pool: Pool,
  tenant: string,
  send: Transport,
  maintain = false,
  sendPhone: PhoneTransport = sendToPhone,
) {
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
  const failures: unknown[] = []
  for (let offset = 0; offset < ids.length; offset += 3) {
    await Promise.all(
      ids.slice(offset, offset + 3).map(async (id) => {
        const ready = await transaction(pool, tenant, async (db) => {
          const entry = await delivery(db, tenant, id)
          if (!entry || !reachable(entry.item.registration)) return
          const { registration, member, expires } = entry.item
          const ttl = Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000))
          // The Windows app gets the identifier over its own connection and asks for the text itself.
          if ('endpoint' in registration || registration.platform === 'windows') {
            if ('platform' in registration) {
              await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR KEY SHARE', [tenant])
              await persistEvents(db, tenant, [
                {
                  tenant,
                  type: 'push.ready',
                  eventId: randomUUID(),
                  resourceId: id,
                  version: 1,
                  audience: { memberId: member },
                },
              ])
            }
            return { registration, member, ttl }
          }
          const text = await pushText(db, tenant, entry)
          const plain = await pushText(db, tenant, entry, 'hidden')
          if (!text || !plain) return
          const sound = entry.item.options.sound
          const secret = { id: entry.note.id, ...text, sound }
          const message = phoneMessage(registration, { id, ttl, sound, plain: plain.body, secret })
          return { message }
        })
        if (!ready) {
          await transaction(pool, tenant, (db) =>
            db.query('DELETE FROM push_deliveries WHERE tenant_id=$1 AND id=$2', [tenant, id]),
          )
          return
        }
        let permanentFailure = false
        let expired = false
        try {
          if (ready.message) await sendPhone(ready.message)
          else if (ready.registration && 'endpoint' in ready.registration) {
            const { endpoint, ...keys } = ready.registration
            await send({ endpoint, keys }, JSON.stringify({ id, membershipId: ready.member }), {
              vapidDetails: vapidKeys() ?? undefined,
              TTL: ready.ttl,
              topic: id.replaceAll('-', ''),
              timeout: 5000,
            })
          }
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode
          // A device that is gone is nothing to look into.
          if (status !== 404 && status !== 410) failures.push(error)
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
  if (failures.length) console.error('Notices not sent', failures.length, reason(failures.at(-1)))
}

/** Returns how to stop it: a notice that went out but is not marked as sent would go out twice. */
export function startNotificationWorker(pool: Pool): () => Promise<void> {
  if (test) return async () => {} // The isolated suite runs the same queue with a local transport.
  const maintained = new Map<string, number>()
  const queue = companyQueue(4, async (id) => {
    const now = Date.now()
    const maintain = now - (maintained.get(id) ?? 0) >= 60000
    try {
      await processNotifications(pool, id, sendNotification, maintain)
      if (maintain) maintained.set(id, now)
    } catch (error) {
      console.error('Notification processing postponed', reason(error))
    }
  })
  let busy = false
  let stopped = false
  const tick = async () => {
    if (busy || stopped) return
    busy = true
    try {
      const { rows } = await pool.query<{ id: string }>("SELECT id FROM tenants WHERE state='active'")
      if (!stopped) queue.add(rows.map(({ id }) => id))
    } catch (error) {
      console.error('Notification queue unavailable', reason(error))
    } finally {
      busy = false
    }
  }
  setInterval(tick, 3000).unref()
  return () => {
    stopped = true
    return queue.stop()
  }
}
