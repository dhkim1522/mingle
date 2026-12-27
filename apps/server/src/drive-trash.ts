import type { Pool, PoolClient } from 'pg'
import type { Schema } from '@mingle/contracts'
import { type Access, audit, check, fail, one } from './core'
import { freeName, item, type Place, type Row, select, shown, spaces, topOf, tree, view } from './drive'
import { removeObject } from './objects'

export const trashDays = 30

/** The caller finds and restores what they deleted themselves, where they may still change things. */
async function trashed(ctx: Access, id?: string) {
  const open = (await spaces(ctx)).filter((space) => space.edit).map((space) => space.id)
  const { rows } = await ctx.db.query<Row>(
    `${select} AND i.trash_id=i.id AND i.trashed_by=$2
       AND (i.space=ANY($3::text[]) OR i.space='share:'||i.id)
       AND ($4::text IS NULL OR i.id=$4) ORDER BY i.trashed_at DESC,i.id`,
    [ctx.tenant, ctx.member, open, id],
  )
  return rows
}
export async function trashList(ctx: Access): Promise<Schema['DriveItem'][]> {
  const open = await spaces(ctx)
  return (await trashed(ctx)).map((row) => view(row, open))
}

export async function trash(ctx: Access) {
  const row = await item(ctx, ctx.params.id, true)
  check(ctx, row.version)
  // Something deleted earlier from inside keeps its own place in the trash.
  await ctx.db.query(
    `${tree} UPDATE drive_items SET trash_id=$2,trashed_at=clock_timestamp(),trashed_by=$3,version=version+1
     WHERE tenant_id=$1 AND id IN (SELECT id FROM tree)`,
    [ctx.tenant, row.id, ctx.member],
  )
  await audit(ctx, 'trashed', 'drive', row.id)
}

/** The folder it came from, or the top when that folder is gone or deleted. */
async function origin(ctx: Access, row: Row): Promise<Place> {
  const { rowCount } = await ctx.db.query(
    'SELECT 1 FROM drive_items WHERE tenant_id=$1 AND id=$2 AND trash_id IS NULL',
    [ctx.tenant, row.parent_id],
  )
  const top = topOf(row.space)
  return { space: row.space, parent: rowCount ? row.parent_id : top === row.id ? null : top }
}
export async function restore(ctx: Access) {
  const [row] = await trashed(ctx, ctx.params.id)
  if (!row) fail(404, 'NOT_FOUND')
  const at = await origin(ctx, row)
  const name = await freeName(ctx, at, row.name, row.kind === 'file')
  await ctx.db.query(
    `UPDATE drive_items SET trash_id=NULL,trashed_at=NULL,trashed_by=NULL,version=version+1,
       parent_id=CASE WHEN id=$2 THEN $3 ELSE parent_id END,name=CASE WHEN id=$2 THEN $4 ELSE name END
     WHERE tenant_id=$1 AND trash_id=$2`,
    [ctx.tenant, row.id, at.parent, name],
  )
  await audit(ctx, 'restored', 'drive', row.id)
  return shown(ctx, row.id)
}

/** Deletes for good. The files themselves are removed after this commits. */
async function purge(db: PoolClient, tenant: string, ids: string[]) {
  if (!ids.length) return
  // What someone deleted separately from inside is still theirs to restore, so it moves to the top.
  // A shared folder takes everything inside with it: without the folder there is no place to restore to.
  const spaces = ids.map((id) => 'share:' + id)
  await db.query(
    `UPDATE drive_items SET parent_id=CASE WHEN owner_id IS NULL THEN substr(space,7) END
     WHERE tenant_id=$1 AND trash_id=id AND id<>ALL($2::text[]) AND space<>ALL($3::text[])
       AND parent_id IN (SELECT id FROM drive_items WHERE tenant_id=$1 AND trash_id=ANY($2::text[]))`,
    [tenant, ids, spaces],
  )
  await db.query(
    `WITH gone AS (DELETE FROM drive_items WHERE tenant_id=$1
       AND (trash_id=ANY($2::text[]) OR space=ANY($3::text[])) RETURNING id,kind)
     INSERT INTO drive_purges(tenant_id,id) SELECT $1,id FROM gone WHERE kind='file'`,
    [tenant, ids, spaces],
  )
}
export async function emptyTrash(ctx: Access) {
  const rows = await trashed(ctx)
  const { tenant } = ctx
  await purge(
    ctx.db,
    tenant,
    rows.map((row) => row.id),
  )
  await audit(ctx, 'emptied', 'drive')
  ctx.after = async ({ db }) => {
    await db.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
    await removeStored(db, tenant)
  }
}

/** Only objects whose row a committed deletion removed are listed, so a file in use is never one of them. */
async function removeStored(db: PoolClient, tenant: string) {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM drive_purges p WHERE tenant_id=$1
       AND NOT EXISTS (SELECT 1 FROM drive_items i WHERE i.tenant_id=$1 AND i.id=p.id)
     ORDER BY created_at,id LIMIT 100 FOR UPDATE SKIP LOCKED`,
    [tenant],
  )
  const done: string[] = []
  for (const { id } of rows) {
    // One file that can not be removed now is tried again later and holds up no other.
    const removed = await removeObject(tenant, id).then(
      () => true,
      () => false,
    )
    if (removed) done.push(id)
  }
  await db.query('DELETE FROM drive_purges WHERE tenant_id=$1 AND id=ANY($2::text[])', [tenant, done])
  return done.length === 100
}

async function expire(db: PoolClient, tenant: string) {
  await one(db, 'SELECT id FROM tenants WHERE id=$1 FOR UPDATE', [tenant])
  // Nobody can restore from the drive of someone suspended or gone, so theirs is kept as it is.
  const { rows } = await db.query<{ id: string }>(
    `SELECT i.id FROM drive_items i LEFT JOIN members m ON m.tenant_id=i.tenant_id AND m.id=i.owner_id
     WHERE i.tenant_id=$1 AND i.trash_id=i.id AND i.trashed_at<now()-make_interval(days=>$2)
       AND (i.owner_id IS NULL OR m.status='active') LIMIT 500`,
    [tenant, trashDays],
  )
  await purge(
    db,
    tenant,
    rows.map((row) => row.id),
  )
}
/** Each company has its own transactions, so one failure never stops the others. */
export async function cleanDrives(pool: Pool) {
  const db = await pool.connect().catch(() => null)
  if (!db) return
  async function inCompany<T>(tenant: string, job: () => Promise<T>) {
    await db?.query('BEGIN')
    await db?.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
    const result = await job()
    await db?.query('COMMIT')
    return result
  }
  try {
    for (const { id } of (await db.query<{ id: string }>('SELECT id FROM tenants')).rows) {
      try {
        await inCompany(id, () => expire(db, id))
        while (await inCompany(id, () => removeStored(db, id)));
      } catch {
        await db.query('ROLLBACK').catch(() => {})
        console.error('Drive cleanup unavailable')
      }
    }
  } catch {
    console.error('Drive cleanup unavailable')
  } finally {
    db.release()
  }
}
export function startDriveCleanup(pool: Pool) {
  setInterval(() => void cleanDrives(pool), 3600000).unref()
}
