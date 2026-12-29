import type { Pool } from 'pg'
import type { Access, Notice } from './core'
import { endAutoShifts, settleDays, settleToday } from './missing-days'
import { presenceChanged } from './presence'
import { persistEvents } from './realtime'

/** Closes the days that are over, a few minutes after midnight in each company's own time zone. */
export async function settleCompanies(pool: Pool) {
  const db = await pool.connect()
  try {
    for (const { id } of (await db.query<{ id: string }>('SELECT id FROM tenants')).rows) {
      try {
        await db.query('BEGIN')
        await db.query("SELECT set_config('mingle.tenant',$1,true)", [id])
        const due = await db.query(
          `SELECT 1 FROM tenants t LEFT JOIN attendance_days d ON d.tenant_id=t.id
          WHERE t.id=$1 AND d.settled_through>=(now() AT TIME ZONE t.time_zone)::date-1`,
          [id],
        )
        if (!due.rowCount) {
          await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR UPDATE', [id])
          await settleDays({ db, tenant: id })
        }
        await db.query('COMMIT')
      } catch {
        await db.query('ROLLBACK').catch(() => {})
        console.error('Attendance days postponed')
      }
    }
  } finally {
    db.release()
  }
}

/** Ends the shifts whose recorded clock-out has come, and tells colleagues who are looking. */
export async function endCompanies(pool: Pool, notify: (events: Notice[]) => void) {
  const db = await pool.connect()
  try {
    for (const { id } of (await db.query<{ id: string }>('SELECT id FROM tenants')).rows) {
      try {
        await db.query('BEGIN')
        await db.query("SELECT set_config('mingle.tenant',$1,true)", [id])
        const due = await db.query(
          `SELECT 1 FROM business_policies WHERE tenant_id=$1 AND kind='work'
            AND rules->'schedules' @> '[{"autoClockOut":true}]' LIMIT 1`,
          [id],
        )
        const events: Notice[] = []
        if (due.rowCount) {
          await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR UPDATE', [id])
          const ctx = { db, tenant: id, events } as unknown as Access
          for (const member of new Set(await endAutoShifts(ctx))) await presenceChanged(ctx, member)
          await settleToday(ctx)
          await persistEvents(db, id, events)
        }
        await db.query('COMMIT')
        if (events.length) notify(events)
      } catch {
        await db.query('ROLLBACK').catch(() => {})
        console.error('Recorded clock-outs postponed')
      }
    }
  } finally {
    db.release()
  }
}

export function startAttendanceDays(pool: Pool, notify: (events: Notice[]) => void) {
  repeat(() => settleCompanies(pool), 5 * 60_000)
  repeat(() => endCompanies(pool, notify), 60_000)
}
function repeat(work: () => Promise<void>, every: number) {
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try {
      await work()
    } catch {
      console.error('Attendance days unavailable')
    } finally {
      busy = false
    }
  }
  void run()
  setInterval(run, every).unref()
}
