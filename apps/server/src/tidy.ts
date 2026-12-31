import type { Pool } from 'pg'
import { inCompany } from './company-work'
import { reason } from './failure'
import { removeObject } from './objects'

/** What one company no longer needs. A failure is left for the next hour and holds up no other company. */
export async function tidy(pool: Pool, tenant: string, remove = removeObject) {
  try {
    await inCompany(pool, tenant, async (db) => {
      await db.query("DELETE FROM realtime_events WHERE tenant_id=$1 AND created_at<now()-interval '1 day'", [
        tenant,
      ])
      await db.query(
        "DELETE FROM approval_recoveries WHERE tenant_id=$1 AND updated_at<=now()-interval '24 hours'",
        [tenant],
      )
      // Read or not. What a notice was about stays where it is.
      await db.query("DELETE FROM notices WHERE tenant_id=$1 AND created_at<now()-interval '30 days'", [
        tenant,
      ])
    })
    await clearDrafts(pool, tenant, remove)
  } catch (error) {
    console.error('Draft cleanup unavailable', reason(error))
  }
}
/**
 * Files of messages that were never sent. A message takes none older than a day; an hour more leaves out
 * the ones being sent just then. The row goes after its file, so a file that stays is found again.
 */
async function clearDrafts(pool: Pool, tenant: string, remove: typeof removeObject) {
  const until = Date.now() + 60000
  for (;;) {
    const { rows } = await inCompany(pool, tenant, (db) =>
      // In no order, so files that keep failing hold up none of the others.
      db.query<{ id: string; state: string }>(
        `SELECT id,state FROM attachments WHERE tenant_id=$1 AND draft_key IS NOT NULL
           AND created_at<now()-interval '25 hours' ORDER BY random() LIMIT 100`,
        [tenant],
      ),
    )
    const done: string[] = []
    let failed = 0
    let cause: unknown
    for (const { id, state } of rows) {
      // Storage that does not answer is left alone until the next hour.
      if (failed === 3 || Date.now() > until) break
      // A refused file was never stored.
      if (state !== 'clean') done.push(id)
      else
        await remove(tenant, id).then(
          () => done.push(id),
          (error) => {
            failed++
            cause = error
          },
        )
    }
    if (done.length)
      await inCompany(pool, tenant, (db) =>
        db.query(
          'DELETE FROM attachments WHERE tenant_id=$1 AND draft_key IS NOT NULL AND id=ANY($2::text[])',
          [tenant, done],
        ),
      )
    if (failed) console.error('Draft files not removed', failed, reason(cause))
    if (done.length < 100) return
  }
}
