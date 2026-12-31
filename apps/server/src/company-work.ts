import type { Pool, PoolClient } from 'pg'
import { connectFor } from './connections'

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
