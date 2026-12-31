import type { Pool, PoolClient } from 'pg'
import type { Schema } from '@mingle/contracts'
import { inCompany } from './company-work'
import { type Access, audit, check, fail, one, takeTurns } from './core'
import {
  fits,
  freeName,
  isShare,
  item,
  lockSpaces,
  type Place,
  type Row,
  select,
  shown,
  type Space,
  spaceKey,
  spaces,
  topOf,
  tree,
  view,
} from './drive'
import { shares } from './drive-share'
import { reason } from './failure'
import { removeObject } from './objects'

export const trashDays = 30

/**
 * The caller finds and restores what they deleted themselves, where they may still change things, and
 * everything deleted from the shared folders they manage, whoever did it.
 */
async function trashed(ctx: Access, id?: string) {
  const gone = await shares(ctx, true)
  const open = [...(await spaces(ctx)), ...gone].filter((space) => space.edit)
  const ids = (list: Space[]) => list.map((space) => space.id)
  const { rows } = await ctx.db.query<Row>(
    `${select} AND i.trash_id=i.id AND i.space=ANY($3::text[])
       AND (i.trashed_by=$2 OR i.space=ANY($4::text[])) AND (i.space<>ALL($5::text[]) OR i.space='share:'||i.id)
       AND ($6::text IS NULL OR i.id=$6) ORDER BY i.trashed_at DESC,i.id`,
    [ctx.tenant, ctx.member, ids(open), ids(open.filter((space) => space.manage)), ids(gone), id],
  )
  return { rows, open }
}
export async function trashList(ctx: Access): Promise<Schema['DriveItem'][]> {
  const { rows, open } = await trashed(ctx)
  return rows.map((row) => view(row, open))
}

export async function trash(ctx: Access) {
  await lockSpaces(ctx, ctx.params.id)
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

/** The folder it came from, or the top when that folder is gone, deleted or now too deep. */
async function origin(ctx: Access, row: Row): Promise<Place> {
  const { rowCount } = await ctx.db.query(
    'SELECT 1 FROM drive_items WHERE tenant_id=$1 AND id=$2 AND trash_id IS NULL',
    [ctx.tenant, row.parent_id],
  )
  const top = topOf(row.space)
  const back = rowCount && (await fits(ctx, row.parent_id, row))
  return { space: row.space, parent: back ? row.parent_id : top === row.id ? null : top }
}
export async function restore(ctx: Access) {
  await lockSpaces(ctx, ctx.params.id)
  const [row] = (await trashed(ctx, ctx.params.id)).rows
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
/** Empties my drive's trash and that of the shared folders I manage. The rest of the list is not mine to delete. */
export async function emptyTrash(ctx: Access) {
  const deletable = async () => {
    const { rows, open } = await trashed(ctx)
    const managed = new Set(open.filter((space) => space.manage).map((space) => space.id))
    return rows.filter((row) => !isShare(row.space) || managed.has(row.space))
  }
  const spaces = new Set((await deletable()).map((row) => row.space))
  await takeTurns(ctx.db, ctx.tenant, [...spaces].map(spaceKey))
  // What was deleted since is in a space nobody locked, and stays.
  const rows = (await deletable()).filter((row) => spaces.has(row.space))
  await purge(
    ctx.db,
    ctx.tenant,
    rows.map((row) => row.id),
  )
  await audit(ctx, 'emptied', 'drive')
  ctx.purged = true
}

/**
 * Removes the stored files of rows a committed deletion took away, so a file in use is never one of them.
 * No connection is held while the storage answers. Two runs at once only remove the same file twice.
 */
export async function clearStored(pool: Pool, tenant: string, remove = removeObject) {
  const until = Date.now() + 60000
  try {
    for (;;) {
      const { rows } = await inCompany(pool, tenant, (db) =>
        db.query<{ id: string }>(
          `SELECT id FROM drive_purges p WHERE tenant_id=$1
             AND NOT EXISTS (SELECT 1 FROM drive_items i WHERE i.tenant_id=$1 AND i.id=p.id)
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
          await db.query('DELETE FROM drive_purges WHERE tenant_id=$1 AND id=ANY($2::text[])', [tenant, done])
          // Behind the others, so files that keep failing hold up none of them.
          await db.query(
            'UPDATE drive_purges SET created_at=clock_timestamp() WHERE tenant_id=$1 AND id=ANY($2::text[])',
            [tenant, failed],
          )
        })
      if (failed.length) console.error('Drive files not removed', failed.length, reason(cause))
      if (done.length < 100) return
    }
  } catch (error) {
    console.error('Drive cleanup unavailable', reason(error))
  }
}

/** The spaces with something in the trash for too long. */
async function overdue(db: PoolClient, tenant: string) {
  const { rows } = await db.query<{ space: string }>(
    `SELECT DISTINCT space FROM drive_items
     WHERE tenant_id=$1 AND trash_id=id AND trashed_at<now()-make_interval(days=>$2)`,
    [tenant, trashDays],
  )
  return rows.map((row) => row.space)
}
async function expire(db: PoolClient, tenant: string, space: string) {
  await one(db, 'SELECT id FROM tenants WHERE id=$1 FOR KEY SHARE', [tenant])
  await takeTurns(db, tenant, [spaceKey(space)])
  // What nobody could restore now is kept: the drive of someone suspended or gone, and a shared folder
  // whose maker is not here and that no active member may edit.
  const { rows } = await db.query<{ id: string }>(
    `SELECT i.id FROM drive_items i LEFT JOIN members m ON m.tenant_id=i.tenant_id AND m.id=i.owner_id
     WHERE i.tenant_id=$1 AND i.space=$3 AND i.trash_id=i.id AND i.trashed_at<now()-make_interval(days=>$2)
       AND (m.status='active' OR EXISTS (
         SELECT 1 FROM drive_items top JOIN members c ON c.tenant_id=top.tenant_id AND c.id=top.created_by
         WHERE top.tenant_id=$1 AND i.owner_id IS NULL AND top.id=substr(i.space,7)
           AND (c.status='active' OR EXISTS (
             SELECT 1 FROM drive_shares g JOIN members e ON e.tenant_id=g.tenant_id AND e.status='active'
             WHERE g.tenant_id=$1 AND g.folder_id=top.id AND g.role='edit'
               AND (num_nonnulls(g.member_id,g.team_id)=0 OR g.member_id=e.id OR EXISTS (
                 WITH RECURSIVE below(id) AS (SELECT g.team_id
                   UNION SELECT t.id FROM teams t JOIN below ON t.parent_id=below.id WHERE t.tenant_id=$1)
                 SELECT 1 FROM team_members b JOIN below ON below.id=b.team_id
                 WHERE b.tenant_id=$1 AND b.member_id=e.id)))))) LIMIT 500`,
    [tenant, trashDays, space],
  )
  await purge(
    db,
    tenant,
    rows.map((row) => row.id),
  )
}
let cleaning = false
/** Each company has its own transactions, so one failure never stops the others. */
export async function cleanDrives(pool: Pool) {
  if (cleaning) return
  cleaning = true
  try {
    for (const { id } of (await pool.query<{ id: string }>('SELECT id FROM tenants')).rows) {
      const late = (error: unknown) => console.error('Drive cleanup unavailable', reason(error))
      // One at a time, so waiting for one space holds up none of the others.
      for (const space of (await inCompany(pool, id, (db) => overdue(db, id)).catch(late)) ?? [])
        await inCompany(pool, id, (db) => expire(db, id, space)).catch(late)
      await clearStored(pool, id)
    }
  } catch (error) {
    console.error('Drive cleanup unavailable', reason(error))
  } finally {
    cleaning = false
  }
}
export function startDriveCleanup(pool: Pool) {
  setInterval(() => void cleanDrives(pool), 3600000).unref()
}
