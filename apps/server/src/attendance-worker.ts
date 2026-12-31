import type { Pool } from 'pg'
import { inCompany } from './company-work'
import { type Access, companyAlone, type Notice } from './core'
import { reason } from './failure'
import { grantLeave } from './leave-worker'
import { endAutoShifts, settleDays, settleToday } from './missing-days'
import { presenceChanged } from './presence'
import { persistEvents } from './realtime'

/** Closes the days that are over, a few minutes after midnight in each company's own time zone. */
export async function settleCompanies(pool: Pool) {
  for (const { id } of (await pool.query<{ id: string }>('SELECT id FROM tenants')).rows) {
    await inCompany(pool, id, async (db) => {
      const due = await db.query(
        `SELECT 1 FROM tenants t LEFT JOIN attendance_days d ON d.tenant_id=t.id
        WHERE t.id=$1 AND d.settled_through>=(now() AT TIME ZONE t.time_zone)::date-1`,
        [id],
      )
      if (due.rowCount) return
      await companyAlone(db, id)
      await settleDays({ db, tenant: id })
    }).catch((error) => console.error('Attendance days postponed', reason(error)))
  }
}

/** Ends the shifts whose recorded clock-out has come, and tells colleagues who are looking. */
export async function endCompanies(pool: Pool, notify: (events: Notice[]) => void) {
  for (const { id } of (await pool.query<{ id: string }>('SELECT id FROM tenants')).rows) {
    try {
      const events = await inCompany(pool, id, async (db) => {
        const events: Notice[] = []
        const due = await db.query(
          `SELECT 1 FROM business_policies WHERE tenant_id=$1 AND kind='work'
            AND rules->'schedules' @> '[{"autoClockOut":true}]' LIMIT 1`,
          [id],
        )
        if (!due.rowCount) return events
        await companyAlone(db, id)
        const ctx = { db, tenant: id, events } as unknown as Access
        for (const member of new Set(await endAutoShifts(ctx))) await presenceChanged(ctx, member)
        await settleToday(ctx)
        await persistEvents(db, id, events)
        return events
      })
      if (events.length) notify(events)
    } catch (error) {
      console.error('Recorded clock-outs postponed', reason(error))
    }
  }
}

export function startAttendanceDays(pool: Pool, notify: (events: Notice[]) => void) {
  repeat(() => settleCompanies(pool), 5 * 60_000)
  repeat(() => endCompanies(pool, notify), 60_000)
  repeat(() => grantLeave(pool), 60 * 60_000)
}
function repeat(work: () => Promise<void>, every: number) {
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try {
      await work()
    } catch (error) {
      console.error('Attendance days unavailable', reason(error))
    } finally {
      busy = false
    }
  }
  void run()
  setInterval(run, every).unref()
}
