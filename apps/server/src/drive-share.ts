import type { Schema } from '@mingle/contracts'
import { type Access, audit, check, emit, fail, one } from './core'
import {
  cleanName,
  item,
  lockSpaces,
  mine,
  type Row,
  select,
  shown,
  type Space,
  spaces,
  transfer,
  view,
  within,
} from './drive'

/**
 * The shared folders the caller may open now, worked out from their teams at this moment. Leaving a team,
 * or being taken off the folder, therefore counts from the next request on.
 * With `trashed`, those that were deleted whole and would open again when restored.
 * The one who made a folder manages it. When they are no longer here, those who may edit it do.
 */
export async function shares(ctx: Access, trashed = false): Promise<Space[]> {
  const { rows } = await ctx.db.query<Space>(
    `WITH RECURSIVE memberships(id) AS (
       SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=$2
       UNION SELECT t.parent_id FROM teams t JOIN memberships m ON m.id=t.id
         WHERE t.tenant_id=$1 AND t.parent_id IS NOT NULL),
     roles AS (
       SELECT folder_id,bool_or(role='edit') AS edit FROM drive_shares
       WHERE tenant_id=$1 AND (num_nonnulls(member_id,team_id)=0 OR member_id=$2
         OR team_id IN (SELECT id FROM memberships)) GROUP BY folder_id)
     SELECT i.space AS id,(i.created_by=$2 OR coalesce(r.edit,false)) AS edit,
       (i.created_by=$2 OR (c.status<>'active' AND coalesce(r.edit,false))) AS manage
     FROM drive_items i JOIN members c ON c.tenant_id=i.tenant_id AND c.id=i.created_by
     LEFT JOIN roles r ON r.folder_id=i.id
     WHERE i.tenant_id=$1 AND i.owner_id IS NULL AND i.parent_id IS NULL AND (i.trash_id IS NOT NULL)=$3
       AND (i.created_by=$2 OR r.folder_id IS NOT NULL)`,
    [ctx.tenant, ctx.member, trashed],
  )
  return rows
}

export async function listShares(ctx: Access): Promise<Schema['DriveItem'][]> {
  const open = await spaces(ctx)
  const { rows } = await ctx.db.query<Row>(
    `${select} AND i.space=ANY($2::text[]) AND i.owner_id IS NULL AND i.parent_id IS NULL
     ORDER BY lower(i.name),i.id`,
    [ctx.tenant, open.map((space) => space.id)],
  )
  return rows.map((row) => view(row, open))
}

async function save(ctx: Access, folder: string, grants: Schema['DriveGrant'][]) {
  const ids = (kind: Schema['DriveGrant']['kind']) =>
    grants.flatMap((grant) => (grant.kind === kind && grant.id ? [grant.id] : []))
  const members = ids('member')
  const teams = ids('team')
  const everyone = grants.filter((grant) => grant.kind === 'everyone' && !grant.id).length
  if (
    everyone > 1 ||
    everyone + members.length + teams.length !== grants.length ||
    new Set([...members, ...teams]).size !== members.length + teams.length
  )
    fail(422, 'INVALID_INPUT')
  const { known } = await one<{ known: number }>(
    ctx.db,
    `SELECT (SELECT count(*) FROM members WHERE tenant_id=$1 AND id=ANY($2::text[]) AND status<>'departed')::int
       +(SELECT count(*) FROM teams WHERE tenant_id=$1 AND id=ANY($3::text[]))::int AS known`,
    [ctx.tenant, members, teams],
  )
  if (known !== members.length + teams.length) fail(422, 'INVALID_INPUT')
  await ctx.db.query('DELETE FROM drive_shares WHERE tenant_id=$1 AND folder_id=$2', [ctx.tenant, folder])
  await ctx.db.query(
    `INSERT INTO drive_shares(tenant_id,folder_id,space,member_id,team_id,role)
     SELECT $1,$2,'share:'||$2,CASE kind WHEN 'member' THEN id END,CASE kind WHEN 'team' THEN id END,role
     FROM json_to_recordset($3) g(kind text,id text,role text)`,
    [ctx.tenant, folder, JSON.stringify(grants)],
  )
  // Says neither which folder nor who: every open drive reads again what its person may see now.
  await emit(ctx, 'drive.changed', 'drive', 1, { everyone: true })
}
export async function createShare(ctx: Access) {
  const input = ctx.body as Schema['DriveShareInput']
  // Folders of the same name may exist: some of them this person can not even see.
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO drive_items(tenant_id,id,space,kind,name,created_by)
     SELECT $1,id,'share:'||id,'folder',$2,$3 FROM (SELECT gen_random_uuid()::text AS id) made RETURNING id`,
    [ctx.tenant, cleanName(input.name), ctx.member],
  )
  await save(ctx, id, input.sharedWith)
  await audit(ctx, 'created', 'driveShare', id)
  return shown(ctx, id)
}
/** Makes a folder of my drive, with everything in it, a shared folder that I manage. */
export async function shareFolder(ctx: Access) {
  await lockSpaces(ctx, ctx.params.id)
  const row = await item(ctx, ctx.params.id, true, 'folder')
  // Inside a shared folder the people of that folder already see it.
  if (row.space !== mine(ctx)) fail(403, 'FORBIDDEN')
  check(ctx, row.version)
  await transfer(ctx, row, await within(ctx, row.id), {
    space: 'share:' + row.id,
    parent: null,
    name: row.name,
  })
  // A folder brought out of a shared one may have been made by someone else, who must not manage this one.
  await ctx.db.query('UPDATE drive_items SET created_by=$3 WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    row.id,
    ctx.member,
  ])
  await save(ctx, row.id, (ctx.body as Schema['DriveShareUpdate']).sharedWith)
  await audit(ctx, 'created', 'driveShare', row.id)
  return shown(ctx, row.id)
}
export async function updateShare(ctx: Access) {
  await lockSpaces(ctx, ctx.params.id)
  const row = await item(ctx, ctx.params.id)
  const space = (await spaces(ctx)).find((one) => one.id === row.space)
  if (row.space !== 'share:' + row.id) fail(404, 'NOT_FOUND')
  if (!space?.manage) fail(403, 'FORBIDDEN')
  check(ctx, row.version)
  await save(ctx, row.id, (ctx.body as Schema['DriveShareUpdate']).sharedWith)
  // The one looking after it for someone who left stays, or nobody would.
  if (!(await spaces(ctx)).some((one) => one.id === row.space && one.manage)) fail(422, 'DRIVE_SHARE_SELF')
  await ctx.db.query('UPDATE drive_items SET version=version+1 WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    row.id,
  ])
  await audit(ctx, 'updated', 'driveShare', row.id)
  return shown(ctx, row.id)
}
