import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import sharp from 'sharp'
import {
  type Access,
  audit,
  check,
  emit,
  empty,
  fail,
  ok,
  one,
  prepare,
  page,
  type Reply,
  tag,
  takeTurns,
} from './core'
import { createShare, listShares, shareFolder, shares, updateShare } from './drive-share'
import { emptyTrash, restore, trash, trashList } from './drive-trash'
import { findProgram, hasMacro } from './executable'
import { isUnsafe, storedFile } from './files'
import { storeObject } from './objects'
import { decoding, pictureFormat } from './pictures'
import { type DriveUpload, validName } from './uploads'

// Every read and write starts from the spaces the caller may open now, so a folder that was
// never theirs answers exactly like one that does not exist.
export type Space = { id: string; edit: boolean; manage: boolean }
export async function spaces(ctx: Access): Promise<Space[]> {
  return [{ id: mine(ctx), edit: true, manage: false }, ...(await shares(ctx))]
}
export const mine = (ctx: Access) => 'my:' + ctx.member
export const isShare = (space: string) => space.startsWith('share:')
/** What stands at the top of a space: nothing in my drive, the shared folder itself in its own. */
export const topOf = (space: string) => (isShare(space) ? space.slice(6) : null)
/** Says neither which folder nor who: every open drive reads again what its person may see now. */
export const shareChanged = (ctx: Access) => emit(ctx, 'drive.changed', 'drive', 1, { everyone: true })
const ownerOf = (space: string) => (isShare(space) ? null : space.slice(3))

type Grant = Schema['DriveGrant']

export type Row = {
  id: string
  space: string
  parent_id: string | null
  parent_name: string | null
  kind: 'folder' | 'file'
  name: string
  bytes: number | null
  digest: string | null
  created_by: string
  updated_at: Date
  version: number
  trash_id: string | null
  trashed_at: Date | null
  preview: boolean
  shared_with: Grant[] | null
}
// Bind $1 to the authenticated tenant. Everyone first, then teams, then people.
const grantsOf = (folder: string) => `(SELECT coalesce(json_agg(json_build_object(
    'kind',CASE WHEN g.team_id IS NOT NULL THEN 'team' WHEN g.member_id IS NOT NULL THEN 'member' ELSE 'everyone' END,
    'id',coalesce(g.team_id,g.member_id),'role',g.role)
    ORDER BY num_nonnulls(g.team_id,g.member_id),g.team_id IS NULL,t.name,m.display_name,g.member_id),'[]')
  FROM drive_shares g LEFT JOIN teams t ON t.tenant_id=g.tenant_id AND t.id=g.team_id
  LEFT JOIN members m ON m.tenant_id=g.tenant_id AND m.id=g.member_id
  WHERE g.tenant_id=$1 AND g.folder_id=${folder} AND m.status IS DISTINCT FROM 'departed')`
export const select = `SELECT i.*,p.name AS parent_name,
  EXISTS (SELECT 1 FROM drive_previews v WHERE v.tenant_id=i.tenant_id AND v.item_id=i.id) AS preview,
  CASE WHEN i.space='share:'||i.id THEN ${grantsOf('i.id')} END AS shared_with
  FROM drive_items i LEFT JOIN drive_items p ON p.tenant_id=i.tenant_id AND p.id=i.parent_id
  WHERE i.tenant_id=$1`
// Folders first, then what changed last.
const order = `ORDER BY i.kind DESC,i.updated_at DESC,i.name,i.id`

/** The top of a shared folder is changed only by those who manage it; what is inside by everyone who may edit. */
function access(row: Row, space?: Space): Schema['DriveItem']['access'] {
  // In the trash: whoever sees it may restore it, but only the one who manages the folder deletes it for good.
  if (row.trash_id) return space?.manage ? 'manage' : 'edit'
  if (row.space === 'share:' + row.id) return space?.manage ? 'manage' : 'view'
  return space?.edit ? 'edit' : 'view'
}
export function view(row: Row, open: Space[]): Schema['DriveItem'] {
  return {
    id: row.id,
    etag: tag(row.version),
    kind: row.kind,
    name: row.name,
    sizeBytes: row.bytes,
    parentId: row.parent_id,
    parentName: row.parent_name,
    createdById: row.created_by,
    updatedAt: row.updated_at.toISOString(),
    hasPreview: row.preview,
    shared: isShare(row.space),
    access: access(
      row,
      open.find((space) => space.id === row.space),
    ),
    ...(row.shared_with ? { sharedWith: row.shared_with } : {}),
    ...(row.trashed_at ? { trashedAt: row.trashed_at.toISOString() } : {}),
  }
}

/** The item as the caller sees it now. */
export async function shown(ctx: Access, id: string) {
  return view(await item(ctx, id), await spaces(ctx))
}
/** An item that is not in the trash, in a space the caller may open, or change when `edit` is set. */
export async function item(ctx: Access, id: string, edit = false, kind?: Row['kind']) {
  const row = await one<Row>(ctx.db, `${select} AND i.id=$2 AND i.trash_id IS NULL`, [ctx.tenant, id])
  const space = (await spaces(ctx)).find((one) => one.id === row.space)
  if (!space || (kind && row.kind !== kind)) fail(404, 'NOT_FOUND')
  if (edit && !space.edit) fail(403, 'FORBIDDEN')
  // Only opening the folder and adding to it, never the folder itself, is up to those who may edit.
  if (edit && kind !== 'folder' && row.space === 'share:' + row.id && !space.manage) fail(403, 'FORBIDDEN')
  return row
}
export const spaceKey = (space: string) => 'drive:' + space
/**
 * Everything a save relies on, such as names, folders and who may edit, lies within the spaces it touches: my
 * drive, or one shared folder. So only those who change the same space take turns. Call this before looking.
 * Without a folder it is my drive.
 */
export async function lockSpaces(ctx: Access, ...ids: Array<string | null | undefined>) {
  const find = async () => {
    const { rows } = await ctx.db.query<{ space: string }>(
      'SELECT DISTINCT space FROM drive_items WHERE tenant_id=$1 AND id=ANY($2::text[])',
      [ctx.tenant, ids.filter(Boolean)],
    )
    return [...rows.map((row) => row.space), ...(ids.every(Boolean) ? [] : [mine(ctx)])]
  }
  const locked = await find()
  await takeTurns(ctx.db, ctx.tenant, locked.map(spaceKey))
  // Moved to another space while this waited. The request starts again, as after a conflict of the database.
  if ((await find()).some((space) => !locked.includes(space)))
    throw Object.assign(Error('Moved meanwhile'), { code: '40001' })
}
/** Where something new goes: a folder, or the top of my drive. */
export async function place(ctx: Access, folderId?: string | null) {
  if (!folderId) return { space: mine(ctx), parent: null }
  const folder = await item(ctx, folderId, true, 'folder')
  return { space: folder.space, parent: folder.id }
}
export type Place = Awaited<ReturnType<typeof place>>

// The item and everything below it that is not in the trash.
export const tree = `WITH RECURSIVE tree(id) AS (
    SELECT id FROM drive_items WHERE tenant_id=$1 AND id=$2
    UNION SELECT c.id FROM drive_items c JOIN tree ON c.parent_id=tree.id
      WHERE c.tenant_id=$1 AND c.trash_id IS NULL)`

// Far more than anyone needs, and few enough that every path and list of folders stays small.
const maxDepth = 100
/** Whether a new folder, or `row` with all the folders in it, still fits under `parent`. */
export async function fits(ctx: Access, parent: string | null, row?: Row) {
  const { levels } = await one<{ levels: number }>(
    ctx.db,
    `WITH RECURSIVE up(id,n) AS (SELECT $2::text,1 WHERE $2::text IS NOT NULL
       UNION ALL SELECT p.parent_id,up.n+1 FROM drive_items p JOIN up ON p.id=up.id
         WHERE p.tenant_id=$1 AND p.parent_id IS NOT NULL),
     down(id,n) AS (SELECT $3::text,1
       UNION ALL SELECT c.id,down.n+1 FROM drive_items c JOIN down ON c.parent_id=down.id
         WHERE c.tenant_id=$1 AND c.kind='folder' AND c.trash_id IS NOT DISTINCT FROM $4)
     SELECT (SELECT coalesce(max(n),0) FROM up)+(SELECT max(n) FROM down) AS levels`,
    [ctx.tenant, parent, row?.id, row?.trash_id],
  )
  return row?.kind === 'file' || levels <= maxDepth
}

function numbered(name: string, file: boolean, n: number) {
  if (!n) return name
  const dot = file ? name.lastIndexOf('.') : -1
  const end = dot > 0 && name.length - dot <= 20 ? name.slice(dot) : ''
  const mark = ` (${n})${end}`
  let stem = end ? name.slice(0, dot) : name
  while (stem.length + mark.length > 180) stem = Array.from(stem).slice(0, -1).join('')
  return stem + mark
}
/** The name itself, or with (1), (2)… when the folder has it. The lock on the space keeps the answer true until commit. */
export async function freeName(ctx: Access, at: Place, name: string, file: boolean, except?: string) {
  for (let from = 0; ; from += 100) {
    const names = Array.from({ length: 100 }, (_, n) => numbered(name, file, from + n))
    const { rows } = await ctx.db.query<{ name: string }>(
      `SELECT u.name FROM unnest($4::text[]) WITH ORDINALITY u(name,n) WHERE NOT EXISTS (
         SELECT 1 FROM drive_items i WHERE i.tenant_id=$1 AND i.space=$2 AND i.parent_id IS NOT DISTINCT FROM $3
           AND i.trash_id IS NULL AND i.id IS DISTINCT FROM $5 AND lower(i.name)=lower(u.name))
       ORDER BY u.n LIMIT 1`,
      [ctx.tenant, at.space, at.parent, names, except],
    )
    if (rows.length) return rows[0].name
  }
}
export function cleanName(text: string) {
  const name = text.normalize('NFC').trim()
  if (!validName(name)) fail(422, 'INVALID_INPUT')
  return name
}
async function unusedName(ctx: Access, at: Place, text: string, except?: string) {
  const name = cleanName(text)
  if ((await freeName(ctx, at, name, false, except)) !== name) fail(409, 'DRIVE_NAME')
  return name
}
async function refuse(name: string, file: Buffer = Buffer.alloc(0)) {
  const read = (start: number, end: number) => file.subarray(start, end)
  const found = await findProgram(name, file.length, read)
  if (found) fail(422, found === 'zip' ? 'PROGRAM_IN_ZIP' : 'PROGRAM_FILE')
  if (await hasMacro(name, file.length, read)) fail(422, 'MACRO_FILE')
}

async function createFolder(ctx: Access) {
  const input = ctx.body as Schema['DriveFolderInput']
  await lockSpaces(ctx, input.folderId)
  const at = await place(ctx, input.folderId)
  if (!(await fits(ctx, at.parent))) fail(422, 'DRIVE_DEPTH')
  const name = await unusedName(ctx, at, input.name)
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO drive_items(tenant_id,space,owner_id,parent_id,kind,name,created_by)
     VALUES($1,$2,$3,$4,'folder',$5,$6) RETURNING id`,
    [ctx.tenant, at.space, ownerOf(at.space), at.parent, name, ctx.member],
  )
  await audit(ctx, 'created', 'drive', id)
  return ok(await shown(ctx, id), 201)
}

async function usage(ctx: Access): Promise<Schema['DriveUsage']> {
  return one(
    ctx.db,
    `SELECT (SELECT coalesce(sum(bytes),0) FROM drive_items WHERE tenant_id=$1)::float8 AS "usedBytes",
       drive_limit::float8 AS "limitBytes" FROM tenants WHERE id=$1`,
    [ctx.tenant],
  )
}
const pictures = /\.(?:png|jpe?g|webp|gif)$/i
/** A small copy for the card view. A picture that can not be read shows its icon instead. */
async function thumbnail({ name, file }: DriveUpload) {
  const format = pictures.test(name) && pictureFormat(file)
  if (!format) return
  return decoding(async () => {
    const image = sharp(file, { limitInputPixels: 50_000_000 })
    const head = await image.metadata()
    if (head.format !== format) return
    // A plain JPEG is made small while it is read. A progressive one and the others are held whole first.
    if ((format !== 'jpeg' || head.isProgressive) && head.width * head.height > 24_000_000) return
    const small = await image
      .rotate()
      .resize(480, 360, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 })
      .timeout({ seconds: 5 })
      .toBuffer()
    return small.length <= 262144 ? small : undefined
  }).catch(() => undefined)
}
// More than all connections together can be adding at one moment.
const nearlyFull = 1024 ** 3
/** Uploads take turns only when the drive is nearly full, so two of them can not both take the last space. */
async function checkRoom(ctx: Access, bytes: number) {
  const left = async () => {
    const { usedBytes, limitBytes } = await usage(ctx)
    return limitBytes - usedBytes - bytes
  }
  // Those who found plenty of room hold this until they are done, and the others wait for it.
  if ((await left()) > nearlyFull) {
    await takeTurns(ctx.db, ctx.tenant, ['drive-room'], true)
    if ((await left()) > nearlyFull) return
    // Taking it alone now would be waiting for others who do the same.
    throw Object.assign(Error('Nearly full meanwhile'), { code: '40001' })
  }
  await takeTurns(ctx.db, ctx.tenant, ['drive-room'])
  if ((await left()) < 0) fail(409, 'DRIVE_FULL')
}
async function upload(ctx: Access) {
  const input = ctx.body as DriveUpload
  await lockSpaces(ctx, input.folderId)
  const at = await place(ctx, input.folderId)
  await checkRoom(ctx, input.file.length)
  const { id, preview } = prepare(ctx, 'upload', async () => {
    await refuse(input.name, input.file)
    if (await isUnsafe(input.file)) fail(422, 'UNSAFE_FILE')
    const preview = await thumbnail(input)
    return { id: await storeObject(ctx, randomUUID(), input.file), preview }
  })
  const name = await freeName(ctx, at, input.name, true)
  await ctx.db.query(
    `INSERT INTO drive_items(tenant_id,id,space,owner_id,parent_id,kind,name,bytes,digest,created_by)
     VALUES($1,$2,$3,$4,$5,'file',$6,$7,$8,$9)`,
    [
      ctx.tenant,
      id,
      at.space,
      ownerOf(at.space),
      at.parent,
      name,
      input.file.length,
      input.digest,
      ctx.member,
    ],
  )
  if (preview)
    await ctx.db.query('INSERT INTO drive_previews(tenant_id,item_id,content) VALUES($1,$2,$3)', [
      ctx.tenant,
      id,
      preview,
    ])
  ctx.keeps = true
  await audit(ctx, 'uploaded', 'drive', id)
  return ok(await shown(ctx, id), 201)
}
async function download(ctx: Access): Promise<Reply> {
  const row = await item(ctx, ctx.params.id, false, 'file')
  const bytes = await storedFile(ctx, { id: row.id, bytes: row.bytes ?? 0, digest: row.digest ?? '' })
  await audit(ctx, 'downloaded', 'drive', row.id)
  return { status: 200, download: { bytes, name: row.name } }
}
async function preview(ctx: Access): Promise<Reply> {
  const row = await item(ctx, ctx.params.id, false, 'file')
  const { content } = await one<{ content: Buffer }>(
    ctx.db,
    'SELECT content FROM drive_previews WHERE tenant_id=$1 AND item_id=$2',
    [ctx.tenant, row.id],
  )
  return { status: 200, download: { bytes: content, name: 'preview.webp' } }
}

async function rename(ctx: Access) {
  await lockSpaces(ctx, ctx.params.id)
  const row = await item(ctx, ctx.params.id, true)
  check(ctx, row.version)
  const text = (ctx.body as Schema['DriveNameInput']).name
  const name = await unusedName(ctx, { space: row.space, parent: row.parent_id }, text, row.id)
  if (row.kind === 'file') await refuse(name)
  await ctx.db.query(
    `UPDATE drive_items SET name=$3,version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, row.id, name],
  )
  await audit(ctx, 'renamed', 'drive', row.id)
  return ok(await shown(ctx, row.id))
}
/** Moves the item with everything in it. `ids` are all of them. */
export async function transfer(
  ctx: Access,
  row: Row,
  ids: string[],
  to: { space: string; parent: string | null; name: string },
) {
  // What was deleted from inside stays where it was deleted, out of sight of the new place.
  if (to.space !== row.space)
    await ctx.db.query(
      `UPDATE drive_items SET parent_id=$3
       WHERE tenant_id=$1 AND trash_id=id AND parent_id=ANY($2::text[])`,
      [ctx.tenant, ids, topOf(row.space)],
    )
  // One statement for the whole folder: no part of it can stay behind in the old space.
  await ctx.db.query(
    `UPDATE drive_items SET space=$3,owner_id=$4,version=version+1,
       parent_id=CASE WHEN id=$5 THEN $6 ELSE parent_id END,name=CASE WHEN id=$5 THEN $7 ELSE name END
     WHERE tenant_id=$1 AND id=ANY($2::text[])`,
    [ctx.tenant, ids, to.space, ownerOf(to.space), row.id, to.parent, to.name],
  )
}
/** The item and everything below it that is not in the trash. */
export async function within(ctx: Access, id: string) {
  const { rows } = await ctx.db.query<{ id: string }>(`${tree} SELECT id FROM tree`, [ctx.tenant, id])
  return rows.map((one) => one.id)
}
async function move(ctx: Access) {
  const input = ctx.body as Schema['DriveMoveInput']
  await lockSpaces(ctx, ctx.params.id, input.folderId)
  const row = await item(ctx, ctx.params.id, true)
  check(ctx, row.version)
  // A shared folder is a place of its own, not something that can be put inside another.
  if (row.space === 'share:' + row.id) fail(403, 'FORBIDDEN')
  const at = await place(ctx, input.folderId)
  // The person was told who will see it. When that has changed since, they decide again.
  const top = topOf(at.space)
  if (top && at.space !== row.space && input.shareEtag !== tag((await item(ctx, top)).version))
    fail(409, 'DRIVE_SHARE_CHANGED')
  if (at.space === row.space && at.parent === row.parent_id) return ok(await shown(ctx, row.id))
  const ids = await within(ctx, row.id)
  if (at.parent && ids.includes(at.parent)) fail(422, 'DRIVE_LOOP')
  if (!(await fits(ctx, at.parent, row))) fail(422, 'DRIVE_DEPTH')
  const name = await freeName(ctx, at, row.name, row.kind === 'file')
  await transfer(ctx, row, ids, { ...at, name })
  // The people it was shared with may have it open.
  if (isShare(row.space) && at.space !== row.space) await shareChanged(ctx)
  await audit(ctx, 'moved', 'drive', row.id)
  return ok(await shown(ctx, row.id))
}

async function list(ctx: Access) {
  const { folderId } = ctx.query
  const folder = folderId ? await item(ctx, folderId, false, 'folder') : undefined
  const { rows } = await ctx.db.query<Row>(
    `${select} AND i.space=$2 AND i.parent_id IS NOT DISTINCT FROM $3 AND i.trash_id IS NULL ${order}`,
    [ctx.tenant, folder?.space ?? mine(ctx), folder?.id ?? null],
  )
  const open = await spaces(ctx)
  return ok(
    page(
      ctx,
      rows.map((row) => view(row, open)),
    ),
  )
}
async function search(ctx: Access) {
  const { query } = ctx.body as Schema['DriveSearch']
  const term = query.normalize('NFC').trim()
  if (!term) fail(422, 'INVALID_INPUT')
  const open = await spaces(ctx)
  const { rows } = await ctx.db.query<Row>(
    `${select} AND i.space=ANY($2::text[]) AND i.trash_id IS NULL AND strpos(lower(i.name),lower($3))>0 ${order}`,
    [ctx.tenant, open.map((space) => space.id), term],
  )
  const items = rows.slice(0, 200).map((row) => view(row, open))
  return ok({ items, total: rows.length } satisfies Schema['DriveResults'])
}
async function folder(ctx: Access): Promise<Schema['DriveFolder']> {
  const row = await item(ctx, ctx.params.id, false, 'folder')
  const { rows: path } = await ctx.db.query<{ id: string; name: string }>(
    `WITH RECURSIVE path(id,name,parent_id,depth) AS (
       SELECT id,name,parent_id,0 FROM drive_items WHERE tenant_id=$1 AND id=$2
       UNION ALL SELECT p.id,p.name,p.parent_id,path.depth+1 FROM drive_items p JOIN path ON p.id=path.parent_id
         WHERE p.tenant_id=$1)
     SELECT id,name FROM path ORDER BY depth DESC`,
    [ctx.tenant, row.id],
  )
  const top = topOf(row.space)
  const canEdit = !!(await spaces(ctx)).find((space) => space.id === row.space)?.edit
  return { id: row.id, path, canEdit, ...(top ? { share: await shown(ctx, top) } : {}) }
}
/** Folders something can be moved to. */
async function targets(ctx: Access): Promise<Schema['DriveTarget'][]> {
  const { rows } = await ctx.db.query<Row>(
    `${select} AND i.space=ANY($2::text[]) AND i.kind='folder' AND i.trash_id IS NULL ORDER BY lower(i.name),i.id`,
    [ctx.tenant, (await spaces(ctx)).filter((space) => space.edit).map((space) => space.id)],
  )
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    ...(row.shared_with
      ? { share: { etag: tag(row.version), createdById: row.created_by, sharedWith: row.shared_with } }
      : {}),
  }))
}

export async function drive(ctx: Access): Promise<Reply> {
  switch (ctx.op) {
    case 'listDriveItems':
      return list(ctx)
    case 'searchDrive':
      return search(ctx)
    case 'getDriveFolder':
      return ok(await folder(ctx))
    case 'listDriveFolders':
      return ok(page(ctx, await targets(ctx)))
    case 'getDriveUsage':
      return ok(await usage(ctx))
    case 'createDriveFolder':
      return createFolder(ctx)
    case 'uploadDriveFile':
      return upload(ctx)
    case 'downloadDriveFile':
      return download(ctx)
    case 'getDrivePreview':
      return preview(ctx)
    case 'renameDriveItem':
      return rename(ctx)
    case 'moveDriveItem':
      return move(ctx)
    case 'shareDriveFolder':
      return ok(await shareFolder(ctx))
    case 'trashDriveItem':
      await trash(ctx)
      return empty
    case 'listDriveTrash':
      return ok(page(ctx, await trashList(ctx)))
    case 'restoreDriveItem':
      return ok(await restore(ctx))
    case 'emptyDriveTrash':
      await emptyTrash(ctx)
      return empty
    case 'listDriveShares':
      return ok(page(ctx, await listShares(ctx)))
    case 'createDriveShare':
      return ok(await createShare(ctx), 201)
    case 'updateDriveShare':
      return ok(await updateShare(ctx))
    default:
      return fail(404, 'NOT_FOUND')
  }
}
/** The same command again answers with the item as it is now, if the caller may still open it. */
export async function replayDrive(ctx: Access, id: string, status: number) {
  return ok(await shown(ctx, id), status)
}
