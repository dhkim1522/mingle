import type { Pool, PoolClient } from 'pg'
import { removeObject } from './objects'

/** A mail stays in the trash this long, like a file in the drive. */
const trashDays = 30
// One company with years of trash must not hold up the others: the rest waits for the next hour.
const batch = 500
const rounds = 20

/** Names whose mailbox the rest of the transaction may open. '*' is for work no member asked for by name. */
export const openMailbox = (db: PoolClient, owner: string) =>
  db.query("SELECT set_config('mingle.mailbox',$1,true)", [owner])

/** Of these stored files, the ones no mail uses any more. A forwarded mail shares the file of the original. */
export async function unused(db: PoolClient, tenant: string, objects: string[]) {
  const { rows } = await db.query<{ id: string }>(
    `SELECT DISTINCT o.id FROM unnest($2::text[]) AS o(id)
     WHERE NOT EXISTS (SELECT 1 FROM mail_files f WHERE f.tenant_id=$1 AND f.object_id=o.id)`,
    [tenant, objects],
  )
  return rows.map((row) => row.id)
}
/** Deletes the mails nobody has any more and returns their stored files, which are removed after the commit.
 * Needs every mailbox open, so call it only once the caller's own entries have decided which mails these are. */
export async function deleteOrphans(db: PoolClient, tenant: string, messages: string[]) {
  const orphans = `m.tenant_id=$1 AND m.id=ANY($2::text[]) AND NOT EXISTS (SELECT 1 FROM mail_entries e
    WHERE e.tenant_id=m.tenant_id AND e.message_id=m.id)`
  const { rows } = await db.query<{ object_id: string }>(
    `SELECT f.object_id FROM mail_files f JOIN mail_messages m ON m.tenant_id=f.tenant_id AND m.id=f.message_id
     WHERE ${orphans} AND f.state='clean'`,
    [tenant, messages],
  )
  await db.query(`DELETE FROM mail_messages m WHERE ${orphans}`, [tenant, messages])
  return unused(
    db,
    tenant,
    rows.map((row) => row.object_id),
  )
}
export async function removeFiles(tenant: string, objects: string[]) {
  for (const id of objects)
    await removeObject(tenant, id).catch(() => console.error('Mail file not removed', id))
}

/** Deletes what has been in the trash too long. Returns the files to remove and whether more is left. */
async function expire(db: PoolClient, tenant: string) {
  await db.query('SELECT 1 FROM tenants WHERE id=$1 FOR UPDATE', [tenant])
  // Nobody can restore from the mailbox of someone suspended or gone, so theirs is kept as it is.
  // A mail still waiting for delivery stays: deleting it would silently cancel the sending.
  const { rows } = await db.query<{ message_id: string }>(
    `DELETE FROM mail_entries WHERE tenant_id=$1 AND id IN (
       SELECT e.id FROM mail_entries e
       JOIN mail_messages m ON m.tenant_id=e.tenant_id AND m.id=e.message_id AND m.state<>'queued'
       JOIN members p ON p.tenant_id=e.tenant_id AND p.id=e.member_id AND p.status='active'
       WHERE e.tenant_id=$1 AND e.trashed_at<now()-make_interval(days=>$2) ORDER BY e.trashed_at LIMIT $3)
     RETURNING message_id`,
    [tenant, trashDays, batch],
  )
  const files = rows.length
    ? await deleteOrphans(
        db,
        tenant,
        rows.map((row) => row.message_id),
      )
    : []
  return { files, more: rows.length === batch }
}
/** Each company has its own transactions, so one failure never stops the others. */
export async function cleanMailTrash(pool: Pool) {
  const db = await pool.connect().catch(() => null)
  if (!db) return
  try {
    for (const { id } of (await db.query<{ id: string }>('SELECT id FROM tenants')).rows)
      try {
        for (let round = 0; round < rounds; round++) {
          await db.query('BEGIN')
          await db.query("SELECT set_config('mingle.tenant',$1,true)", [id])
          await openMailbox(db, '*')
          const { files, more } = await expire(db, id)
          await db.query('COMMIT')
          await removeFiles(id, files)
          if (!more) break
        }
      } catch {
        await db.query('ROLLBACK').catch(() => {})
        console.error('Mail cleanup unavailable')
      }
  } catch {
    console.error('Mail cleanup unavailable')
  } finally {
    db.release()
  }
}
export function startMailCleanup(pool: Pool) {
  setInterval(() => void cleanMailTrash(pool), 3600000).unref()
}
