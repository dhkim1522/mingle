import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { approvalFile } from './business'
import { type Access, audit, emit, fail, ok, one, prepare, tag } from './core'
import { findProgram } from './executable'
import { getObject, storeObject } from './objects'
import { record } from './platform'
import { safeContent } from './screening'
import { contractFile } from './staff'
import { digest, type Upload } from './uploads'

type Row = {
  id: string
  filename: string
  bytes: number
  digest: string
  state: Schema['Attachment']['state']
  rejection_code?: Schema['Attachment']['rejectionCode']
  uploaded_by: string
  message_id?: string
  room_id?: string
  approval_id?: string
  contract_version?: string
  created_at: Date
}
// Every format but programs is accepted. Recognising malware is left to the scanner in screening.ts.
async function inspect({ name, file }: Upload): Promise<Schema['Attachment']['rejectionCode']> {
  if (await findProgram(name, file.length, (start, end) => file.subarray(start, end))) return 'format'
  if (await isUnsafe(file)) return 'unsafe'
}
export async function isUnsafe(file: Buffer) {
  return file.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') || !(await safeContent(file))
}
function item(row: Row): Schema['Attachment'] {
  return {
    id: row.id,
    name: row.filename,
    state: row.state,
    sizeBytes: row.bytes,
    ...(row.rejection_code ? { rejectionCode: row.rejection_code } : {}),
  }
}
async function room(ctx: Access, roomId: string) {
  const result = await ctx.db.query(
    'SELECT 1 FROM room_members WHERE tenant_id=$1 AND room_id=$2 AND member_id=$3',
    [ctx.tenant, roomId, ctx.member],
  )
  if (!result.rowCount) fail(404, 'NOT_FOUND')
}
async function message(ctx: Access, id: string, write = false) {
  const row = await one<{ sender_id: string; room_id: string }>(
    ctx.db,
    `SELECT m.sender_id,m.room_id FROM messages m
 JOIN room_members rm ON rm.tenant_id=m.tenant_id AND rm.room_id=m.room_id AND m.seq>=rm.first_seq
 WHERE m.tenant_id=$1 AND m.id=$2 AND rm.member_id=$3 AND m.deleted_at IS NULL`,
    [ctx.tenant, id, ctx.member],
  )
  if (write && row.sender_id !== ctx.member) fail(403, 'FORBIDDEN')
  return row
}
async function authorize(ctx: Access, row: Row) {
  if (row.room_id) {
    if (row.uploaded_by !== ctx.member || row.created_at.getTime() + 86400000 <= Date.now())
      fail(404, 'NOT_FOUND')
    await room(ctx, row.room_id)
  } else if (row.message_id) await message(ctx, row.message_id)
  else if (row.approval_id) await approvalFile(ctx, row.approval_id)
  else if (row.contract_version) await contractFile(ctx, row.contract_version)
  else fail(404, 'NOT_FOUND')
}
async function upload(ctx: Access) {
  const input = ctx.body as Upload
  const { parentType: type, parentId: parent = '' } = input
  const msg = type === 'message' ? await message(ctx, parent, true) : null
  if (type === 'messageDraft') await room(ctx, input.roomId ?? '')
  if (type === 'approval') await approvalFile(ctx, parent)
  if (type === 'contractVersion') await contractFile(ctx, parent)
  const { id, code } = prepare(ctx, async () => {
    const id = randomUUID()
    const code = await inspect(input)
    if (!code) await storeObject(ctx, id, input.file)
    return { id, code }
  })
  const row = await one<Row>(
    ctx.db,
    `INSERT INTO attachments
  (tenant_id,id,uploaded_by,filename,bytes,digest,state,rejection_code,room_id,draft_key,message_id,approval_id,contract_version)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [
      ctx.tenant,
      id,
      ctx.member,
      input.name,
      input.file.length,
      input.digest,
      code ? 'rejected' : 'clean',
      code,
      input.roomId,
      input.clientMessageId,
      type === 'message' ? parent : null,
      type === 'approval' ? parent : null,
      type === 'contractVersion' ? parent : null,
    ],
  )
  if (!code) {
    if (msg) {
      const updated = await ctx.db.query(
        'UPDATE messages SET file_ids=array_append(file_ids,$3) WHERE tenant_id=$1 AND id=$2 AND cardinality(file_ids)<5',
        [ctx.tenant, parent, id],
      )
      if (!updated.rowCount) fail(409, 'FILE_LIMIT')
      const r = await one<{ version: number }>(
        ctx.db,
        'UPDATE rooms SET version=version+1 WHERE tenant_id=$1 AND id=$2 RETURNING version',
        [ctx.tenant, msg.room_id],
      )
      await emit(ctx, 'room.changed', msg.room_id, r.version, { roomId: msg.room_id })
    }
    if (type === 'approval') await approvalFile(ctx, parent, id)
    if (type === 'contractVersion') await contractFile(ctx, parent, id)
    ctx.keeps = true
  }
  await audit(ctx, 'uploaded', 'attachments', id, code ? 'denied' : 'allowed')
  return ok(item(row), 201)
}
export async function attachmentRows(ctx: Access, id?: string) {
  const { rows } = await ctx.db.query<Row>(
    `SELECT a.* FROM attachments a WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2)
 AND draft_key IS NULL AND (message_id IS NULL OR EXISTS (SELECT 1 FROM messages m WHERE m.tenant_id=a.tenant_id AND m.id=a.message_id AND m.deleted_at IS NULL))
 ORDER BY created_at DESC,id`,
    [ctx.tenant, id],
  )
  return rows.map((r) => ({ id: r.id, etag: tag(1), value: item(r) }))
}
/** The stored bytes, unchanged since the upload and screened again. The caller has checked who may read them. */
export async function storedFile(ctx: Access, row: Pick<Row, 'id' | 'bytes' | 'digest'>) {
  ctx.hold?.(row.bytes)
  const { tenant } = ctx
  const read = prepare(ctx, async () => {
    const bytes = await getObject(tenant, row.id)
    if (bytes.length !== row.bytes || digest(bytes) !== row.digest) fail(503, 'CORRUPT_OBJECT')
    if (!(await safeContent(bytes))) fail(409, 'FILE_BLOCKED')
    return { tenant, id: row.id, bytes }
  })
  // Who may read it was judged again since. It has to be the same file.
  if (read.tenant !== tenant || read.id !== row.id) fail(503, 'CORRUPT_OBJECT')
  return read.bytes
}
export async function files(ctx: Access) {
  if (ctx.op === 'upload') return upload(ctx)
  const id = ctx.params.id
  if (ctx.surface === 'platform') {
    await one(ctx.db, "SELECT 1 FROM tenants WHERE id=$1 AND state='active'", [ctx.tenant])
    if (!(await attachmentRows(ctx, id)).length) fail(404, 'NOT_FOUND')
  }
  const row = await one<Row>(ctx.db, 'SELECT * FROM attachments WHERE tenant_id=$1 AND id=$2', [
    ctx.tenant,
    id,
  ])
  if (ctx.surface !== 'platform') await authorize(ctx, row)
  if (ctx.op === 'getFileStatus') return ok(item(row))
  if (row.state !== 'clean') fail(409, 'FILE_BLOCKED')
  const bytes = await storedFile(ctx, row)
  await audit(ctx, 'downloaded', 'attachments', id)
  if (ctx.surface === 'platform')
    await record(ctx, 'downloaded', { reason: ctx.auth.scope_reason, collection: 'attachments' })
  return { status: 200, download: { bytes, name: row.filename } }
}
/** Returns the stored files to remove once this commits. */
export async function expireDrafts(ctx: Pick<Access, 'db' | 'tenant'>) {
  const { rows } = await ctx.db.query<{ id: string; state: string }>(
    `DELETE FROM attachments WHERE tenant_id=$1 AND draft_key IS NOT NULL AND created_at<now()-interval '1 day' RETURNING id,state`,
    [ctx.tenant],
  )
  return rows.filter((row) => row.state === 'clean').map((row) => row.id)
}
