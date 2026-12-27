import { createHash, randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import busboy from 'busboy'
import type { NextFunction, Request, Response } from 'express'
import { approvalFile } from './business'
import { type Access, audit, emit, fail, ok, one, tag } from './core'
import { findProgram } from './executable'
import { getObject, putObject, removeObject } from './objects'
import { record } from './platform'
import { safeContent } from './screening'
import { contractFile } from './staff'
import { releaseAfter, TransferBudget } from './transfers'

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
export const maxFileBytes = 20 * 1024 * 1024
const digest = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')
// The multipart envelope adds a little to the file itself.
const maxUploadBytes = maxFileBytes + 184320
const megabytes = (n: number) => n * 1024 * 1024
// At most three uploads at once, and never two of the largest files together.
const uploads = new TransferBudget(megabytes(30))
const slotBytes = megabytes(10)

type Received = { fields: [string, string][]; name: string; file: Buffer; tooLarge: boolean }
class Form {
  constructor(readonly received: Received | undefined) {}
}
/** Copies the file straight into one buffer. Joining and parsing the whole body would hold it several times. */
function read(req: Request, size: number) {
  return new Promise<Received | undefined>((resolve) => {
    const received: Received = { fields: [], name: '', file: Buffer.alloc(0), tooLarge: false }
    let parser: busboy.Busboy
    try {
      parser = busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        preservePath: true,
        limits: { fileSize: maxFileBytes, files: 1, fields: 4, fieldSize: 1024 },
      })
    } catch {
      return resolve(undefined)
    }
    const invalid = () => {
      req.unpipe(parser)
      req.resume()
      resolve(undefined)
    }
    parser.on('field', (name, value) => received.fields.push([name, value]))
    parser.on('file', (field, stream, info) => {
      if (field !== 'file') return invalid()
      // Browsers escape these three characters in the file name.
      received.name = (info.filename ?? '').replace(/%0A/gi, '\n').replace(/%0D/gi, '\r').replace(/%22/g, '"')
      const bytes = Buffer.allocUnsafeSlow(Math.min(size, maxFileBytes))
      let end = 0
      stream.on('data', (chunk: Buffer) => {
        end += chunk.copy(bytes, end)
      })
      stream.on('limit', () => {
        received.tooLarge = true
      })
      // A request cut off inside the file fails here as well as on the parser.
      stream.on('error', invalid)
      stream.on('end', () => {
        received.file = bytes.subarray(0, end)
      })
    })
    for (const limit of ['filesLimit', 'fieldsLimit', 'partsLimit'] as const) parser.on(limit, invalid)
    parser.on('error', invalid)
    parser.on('close', () => resolve(received))
    req.pipe(parser)
  })
}
/** Reads an upload before a database connection is taken. What was read is judged after signing in. */
export async function receiveUpload(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.is('multipart/form-data') || req.headers['content-encoding']) fail(415, 'UNSUPPORTED_MEDIA')
    const size = Number(req.headers['content-length'] ?? maxUploadBytes)
    if (!(size <= maxUploadBytes)) fail(413, 'FILE_SIZE')
    const release = await uploads.take(Math.max(slotBytes, Math.min(size, maxFileBytes)), 30000)
    if (!release) fail(503, 'UPLOAD_BUSY')
    releaseAfter(res, release)
    if (res.closed || res.destroyed) return
    req.body = new Form(await read(req, size))
    next()
  } catch (error) {
    next(error)
  }
}
export async function multipart(req: Request): Promise<Upload> {
  if (!(req.body instanceof Form)) fail(415, 'UNSUPPORTED_MEDIA')
  const { received } = req.body
  if (!received) fail(400, 'BAD_REQUEST')
  const { fields: sent, name, file } = received
  const form = new Map(sent)
  const target = String(form.get('parentType'))
  const fields = target === 'messageDraft' ? ['roomId', 'clientMessageId'] : ['parentId']
  if (
    !['message', 'approval', 'contractVersion', 'messageDraft'].includes(target) ||
    sent.length !== fields.length + 1 ||
    fields.some((k) => !/^[-\w]{1,128}$/.test(form.get(k) ?? ''))
  )
    fail(422, 'INVALID_INPUT')
  if (!name || name.length > 180 || /[\\/\p{Cc}\p{Cf}]/u.test(name) || !file.length)
    fail(422, 'INVALID_INPUT')
  if (received.tooLarge) fail(413, 'FILE_SIZE')
  return { ...Object.fromEntries(form), name, file, digest: digest(file) } as Upload
}
// Every format but programs is accepted. Recognising malware is left to the scanner in screening.ts.
async function inspect({ name, file }: Upload): Promise<Schema['Attachment']['rejectionCode']> {
  if (await findProgram(name, file.length, (start, end) => file.subarray(start, end))) return 'format'
  if (file.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') || !(await safeContent(file))) return 'unsafe'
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
  const code = await inspect(input)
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
  ctx.hold?.(row.bytes)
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
