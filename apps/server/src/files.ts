import { createHash, randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import { type Access, audit, emit, fail, ok, one, tag } from './core'
import { approvalFile } from './business'
import { record } from './platform'
import { contractFile } from './staff'
import { safeContent } from './screening'
import { getObject, putObject, removeObject } from './objects'

type Upload = {
  parentType: 'message' | 'approval' | 'contractVersion' | 'messageDraft'
  parentId?: string
  roomId?: string
  clientMessageId?: string
  name: string
  file: Buffer
  digest: string
}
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
/** The same limit is a CHECK on attachments.bytes. */
export const maxFileBytes = 10 * 1024 * 1024
const digest = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')
export async function multipart(req: Request): Promise<Upload> {
  if (!Buffer.isBuffer(req.body) || !req.is('multipart/form-data')) fail(415, 'UNSUPPORTED_MEDIA')
  const form = await new Response(req.body as Uint8Array<ArrayBuffer>, {
    headers: { 'content-type': req.get('content-type') ?? '' },
  })
    .formData()
    .catch(() => fail(400, 'BAD_REQUEST'))
  const target = String(form.get('parentType'))
  const fields = target === 'messageDraft' ? ['roomId', 'clientMessageId'] : ['parentId']
  if (
    !['message', 'approval', 'contractVersion', 'messageDraft'].includes(target) ||
    Array.from(form.keys()).length !== fields.length + 2 ||
    fields.some((k) => typeof form.get(k) !== 'string' || !/^[-\w]{1,128}$/.test(String(form.get(k))))
  )
    fail(422, 'INVALID_INPUT')
  const bin = form.get('file')
  if (
    !bin ||
    typeof bin === 'string' ||
    !bin.name ||
    bin.name.length > 180 ||
    /[\\/\p{Cc}\p{Cf}]/u.test(bin.name) ||
    !bin.size
  )
    fail(422, 'INVALID_INPUT')
  if (bin.size > maxFileBytes) fail(413, 'FILE_SIZE')
  const file = Buffer.from(await bin.arrayBuffer())
  return { ...Object.fromEntries(form), name: bin.name, file, digest: digest(file) } as Upload
}
// Every format is accepted. Recognising malware is left to the scanner in screening.ts.
async function safe(file: Buffer) {
  return !file.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') && (await safeContent(file))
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
  const id = randomUUID()
  const msg = type === 'message' ? await message(ctx, parent, true) : null
  if (type === 'messageDraft') await room(ctx, input.roomId ?? '')
  if (type === 'approval') await approvalFile(ctx, parent)
  if (type === 'contractVersion') await contractFile(ctx, parent)
  const code = (await safe(input.file)) ? undefined : 'unsafe'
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
    await putObject(ctx.tenant, id, input.file)
    ctx.onRollback = () => removeObject(ctx.tenant, id)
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
  const bytes = await getObject(ctx.tenant, id)
  if (bytes.length !== row.bytes || digest(bytes) !== row.digest) fail(503, 'CORRUPT_OBJECT')
  if (!(await safeContent(bytes))) fail(409, 'FILE_BLOCKED')
  await audit(ctx, 'downloaded', 'attachments', id)
  if (ctx.surface === 'platform')
    await record(ctx, 'downloaded', { reason: ctx.auth.scope_reason, collection: 'attachments' })
  return { status: 200, download: { bytes, name: row.filename } }
}
export async function expireDrafts(ctx: Pick<Access, 'db' | 'tenant'>) {
  const { rows } = await ctx.db.query(
    `DELETE FROM attachments WHERE tenant_id=$1 AND draft_key IS NOT NULL AND created_at<now()-interval '1 day' RETURNING id,state`,
    [ctx.tenant],
  )
  for (const row of rows) if (row.state === 'clean') await removeObject(ctx.tenant, row.id)
}
