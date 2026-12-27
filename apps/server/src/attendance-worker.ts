import type { Pool } from 'pg'
import { settleDays } from './missing-days'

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

export function startAttendanceDays(pool: Pool) {
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try {
      await settleCompanies(pool)
    } catch {
      console.error('Attendance days unavailable')
    } finally {
      busy = false
    }
  }
  void run()
  setInterval(run, 5 * 60_000).unref()
}
