import type { Pool, PoolClient } from 'pg'
import { connectFor } from './connections'
import { reason } from './failure'
import { removeObject } from './objects'

/** A mail stays in the trash this long, like a file in the drive. */
const trashDays = 30
// One company with years of trash must not hold up the others: the rest waits for the next hour.
const batch = 500
const rounds = 20

/** Names whose mailbox the rest of the transaction may open. '*' is for work no member asked for by name. */
export const openMailbox = (db: PoolClient, owner: string) =>
  db.query("SELECT set_config('mingle.mailbox',$1,true)", [owner])

/**
 * Notes the stored files, out of these, that no mail uses any more: a forwarded mail shares the file of the
 * original. The note commits with the deletion, so a file the storage fails to remove is never forgotten.
 */
export async function discard(db: PoolClient, tenant: string, objects: string[]) {
  const { rowCount } = await db.query(
    `INSERT INTO mail_purges(tenant_id,id) SELECT DISTINCT $1,o.id FROM unnest($2::text[]) AS o(id)
     WHERE NOT EXISTS (SELECT 1 FROM mail_files f WHERE f.tenant_id=$1 AND f.object_id=o.id)
     ON CONFLICT DO NOTHING`,
    [tenant, objects],
  )
  return !!rowCount
}
/**
 * Several mails can name one stored file. Those who delete such mails take turns, or each would see the other's
 * and nobody would remove the file. Needs every mailbox open.
 */
export const lockFiles = (db: PoolClient, tenant: string, objects: string[]) =>
  db.query(
    'SELECT 1 FROM mail_files WHERE tenant_id=$1 AND object_id=ANY($2::text[]) ORDER BY id FOR UPDATE',
    [tenant, objects],
  )
/** Deletes the mails nobody has any more and tells whether that left stored files to remove after the commit.
 * Needs every mailbox open, so call it only once the caller's own entries have decided which mails these are. */
export async function deleteOrphans(db: PoolClient, tenant: string, messages: string[]) {
  const orphans = `m.tenant_id=$1 AND m.id=ANY($2::text[]) AND NOT EXISTS (SELECT 1 FROM mail_entries e
    WHERE e.tenant_id=m.tenant_id AND e.message_id=m.id)`
  // Two who delete their copy of the same mail take turns: the later one sees that nobody has it any more.
  await db.query(
    'SELECT 1 FROM mail_messages WHERE tenant_id=$1 AND id=ANY($2::text[]) ORDER BY id FOR UPDATE',
    [tenant, messages],
  )
  const { rows } = await db.query<{ object_id: string }>(
    `SELECT f.object_id FROM mail_files f JOIN mail_messages m ON m.tenant_id=f.tenant_id AND m.id=f.message_id
     WHERE ${orphans} AND f.state='clean'`,
    [tenant, messages],
  )
  const objects = rows.map((row) => row.object_id)
  await lockFiles(db, tenant, objects)
  await db.query(`DELETE FROM mail_messages m WHERE ${orphans}`, [tenant, messages])
  return discard(db, tenant, objects)
}

async function inCompany<T>(pool: Pool, tenant: string, job: (db: PoolClient) => Promise<T>) {
  const db = await connectFor(pool, tenant)
  try {
    await db.query('BEGIN')
    await db.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
    await openMailbox(db, '*')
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
/**
 * Removes the noted files from the storage. No connection is held while the storage answers.
 * Two runs at once only remove the same file twice.
 */
export async function clearMailFiles(pool: Pool, tenant: string, remove = removeObject) {
  const until = Date.now() + 60000
  try {
    for (;;) {
      const { rows } = await inCompany(pool, tenant, (db) =>
        db.query<{ id: string }>(
          `SELECT id FROM mail_purges p WHERE tenant_id=$1
             AND NOT EXISTS (SELECT 1 FROM mail_files f WHERE f.tenant_id=$1 AND f.object_id=p.id)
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
        await inCompany(pool, tenant, async (db) => {
          await db.query('DELETE FROM mail_purges WHERE tenant_id=$1 AND id=ANY($2::text[])', [tenant, done])
          // Behind the others, so files that keep failing hold up none of them.
          await db.query(
            'UPDATE mail_purges SET created_at=clock_timestamp() WHERE tenant_id=$1 AND id=ANY($2::text[])',
            [tenant, failed],
          )
        })
      if (failed.length) console.error('Mail files not removed', failed.length, reason(cause))
      if (done.length < 100) return
    }
  } catch (error) {
    console.error('Mail cleanup unavailable', reason(error))
  }
}

/** Deletes what has been in the trash too long. Returns whether more is left. */
async function expire(db: PoolClient, tenant: string) {
  await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR KEY SHARE', [tenant])
  // Nobody can restore from the mailbox of someone suspended or gone, so theirs is kept as it is.
  // A mail still waiting for delivery stays: deleting it would silently cancel the sending. One that its owner
  // is just changing is left for the next hour.
  const { rows } = await db.query<{ message_id: string }>(
    `DELETE FROM mail_entries WHERE tenant_id=$1 AND id IN (
       SELECT e.id FROM mail_entries e
       JOIN mail_messages m ON m.tenant_id=e.tenant_id AND m.id=e.message_id AND m.state<>'queued'
       JOIN members p ON p.tenant_id=e.tenant_id AND p.id=e.member_id AND p.status='active'
       WHERE e.tenant_id=$1 AND e.trashed_at<now()-make_interval(days=>$2) ORDER BY e.trashed_at LIMIT $3
       FOR UPDATE OF e SKIP LOCKED)
     RETURNING message_id`,
    [tenant, trashDays, batch],
  )
  if (rows.length)
    await deleteOrphans(
      db,
      tenant,
      rows.map((row) => row.message_id),
    )
  return rows.length === batch
}
let cleaning = false
/** Each company has its own transactions, so one failure never stops the others. */
export async function cleanMailTrash(pool: Pool) {
  if (cleaning) return
  cleaning = true
  try {
    for (const { id } of (await pool.query<{ id: string }>('SELECT id FROM tenants')).rows) {
      try {
        for (let round = 0; round < rounds; round++)
          if (!(await inCompany(pool, id, (db) => expire(db, id)))) break
      } catch (error) {
        console.error('Mail cleanup unavailable', reason(error))
      }
      await clearMailFiles(pool, id)
    }
  } catch (error) {
    console.error('Mail cleanup unavailable', reason(error))
  } finally {
    cleaning = false
  }
}
export function startMailCleanup(pool: Pool) {
  setInterval(() => void cleanMailTrash(pool), 3600000).unref()
}
