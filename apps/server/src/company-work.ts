import type { Pool, PoolClient } from 'pg'
import { connectFor } from './connections'
import { reason } from './failure'

/** Background work for one company, in a transaction of its own. Loads nothing that needs the settings. */
export async function inCompany<T>(pool: Pool, tenant: string, job: (db: PoolClient) => Promise<T>) {
  const db = await connectFor(pool, tenant)
  try {
    await db.query('BEGIN')
    await db.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
    const result = await job(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    db.release()
  }
}

type Purges = {
  /** What the log calls the files. */
  name: string
  /** Where the files to remove are noted. */
  table: 'drive_purges' | 'mail_purges'
  /** True while the file `p` is still in use. $1 is the company. */
  used: string
  remove: (tenant: string, id: string) => Promise<unknown>
  work: typeof inCompany
}
/**
 * Removes the noted files from the storage. No connection is held while the storage answers.
 * Two runs at once only remove the same file twice.
 */
export async function clearPurges(pool: Pool, tenant: string, { name, table, used, remove, work }: Purges) {
  const until = Date.now() + 60000
  try {
    for (;;) {
      const { rows } = await work(pool, tenant, (db) =>
        db.query<{ id: string }>(
          `SELECT id FROM ${table} p WHERE tenant_id=$1 AND NOT EXISTS (${used})
           ORDER BY created_at,id LIMIT 100`,
          [tenant],
        ),
      )
      const done: string[] = []
      const failed: string[] = []
      let cause: unknown
      for (const { id } of rows) {
        // Storage that does not answer is left alone until the next hour.
        if (failed.length === 3 || Date.now() > until) break
        await remove(tenant, id).then(
          () => done.push(id),
          (error) => {
            failed.push(id)
            cause = error
          },
        )
      }
      if (done.length || failed.length)
        await work(pool, tenant, async (db) => {
          await db.query(`DELETE FROM ${table} WHERE tenant_id=$1 AND id=ANY($2::text[])`, [tenant, done])
          // Behind the others, so files that keep failing hold up none of them.
          await db.query(
            `UPDATE ${table} SET created_at=clock_timestamp() WHERE tenant_id=$1 AND id=ANY($2::text[])`,
            [tenant, failed],
          )
        })
      if (failed.length) console.error(name + ' files not removed', failed.length, reason(cause))
      if (done.length < 100) return
    }
  } catch (error) {
    console.error(name + ' cleanup unavailable', reason(error))
  }
}
