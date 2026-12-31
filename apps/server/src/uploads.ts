// Reads the body of an upload. It needs no database, so it loads without a connection.
import { createHash } from 'node:crypto'
import busboy from 'busboy'
import type { NextFunction, Request, Response } from 'express'
import { fail } from './core'
import { type Owner, releaseAfter, TransferBudget, transferTime } from './transfers'

export type Upload = {
  parentType: 'message' | 'approval' | 'contractVersion' | 'messageDraft'
  parentId?: string
  roomId?: string
  clientMessageId?: string
  name: string
  file: Buffer
  digest: string
}
/** The same limit is a CHECK on attachments.bytes. */
export const maxFileBytes = 20 * 1024 * 1024
export const digest = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')
// The multipart envelope adds a little to the file itself.
const maxUploadBytes = maxFileBytes + 184320
const megabytes = (n: number) => n * 1024 * 1024
// One upload of a person at a time. Beside the largest file there is room for a colleague's, and beside those
// of one company for another's.
const uploads = new TransferBudget(megabytes(40), { company: megabytes(30), person: megabytes(10) })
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
        // The parser reports a file as cut off when it reaches the limit, not when it passes it.
        limits: { fileSize: maxFileBytes + 1, files: 1, fields: 4, fieldSize: 1024 },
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
    const owner: Owner | undefined = res.locals?.uploader
    const release = await uploads.take(Math.max(slotBytes, Math.min(size, maxFileBytes)), 30000, owner)
    if (!release) fail(503, 'UPLOAD_BUSY')
    releaseAfter(res, release)
    if (res.closed || res.destroyed) return
    let late: NodeJS.Timeout | undefined
    const over = new Promise<'slow' | 'gone'>((resolve) => {
      late = setTimeout(() => resolve('slow'), transferTime(size))
      // Nothing may keep what was read of a file whose sender left: its place is already free.
      res.once('close', () => resolve('gone'))
    })
    const received = await Promise.race([read(req, size), over])
    clearTimeout(late)
    if (received === 'gone') return
    if (received === 'slow') {
      // Sent too slowly to keep the place from others. The rest of it is not read any more.
      res.setHeader('Connection', 'close')
      res.once('finish', () => req.destroy())
      fail(503, 'UPLOAD_BUSY')
    }
    req.body = new Form(received)
    next()
  } catch (error) {
    next(error)
  }
}
function form(req: Request) {
  if (!(req.body instanceof Form)) fail(415, 'UNSUPPORTED_MEDIA')
  return req.body.received ?? fail(400, 'BAD_REQUEST')
}
export const validName = (name: string) =>
  !!name.trim() && name.length <= 180 && !/[\\/\p{Cc}\p{Cf}]/u.test(name)
export type FileUpload = { name: string; file: Buffer; digest: string }
/** A file whose place is in the path: the form holds nothing but the file. */
export function fileUpload(req: Request): FileUpload {
  const { fields, name: sent, file, tooLarge } = form(req)
  // macOS sends Korean names split into letters, which would not match the same name typed elsewhere.
  const name = sent.normalize('NFC').trim()
  if (fields.length || !validName(name) || !file.length) fail(422, 'INVALID_INPUT')
  if (tooLarge) fail(413, 'FILE_SIZE')
  return { name, file, digest: digest(file) }
}
export type DriveUpload = { folderId?: string; name: string; file: Buffer; digest: string }
/** A file for the drive: the file itself and the folder it goes to, or no folder for the top. */
export function driveUpload(req: Request): DriveUpload {
  const { fields, name: sent, file, tooLarge } = form(req)
  const [folder] = fields
  if (fields.length > 1 || (folder && (folder[0] !== 'folderId' || !/^[-\w]{1,128}$/.test(folder[1]))))
    fail(422, 'INVALID_INPUT')
  // macOS sends Korean names split into letters, which would not match the same name typed elsewhere.
  const name = sent.normalize('NFC').trim()
  if (!validName(name) || !file.length) fail(422, 'INVALID_INPUT')
  if (tooLarge) fail(413, 'FILE_SIZE')
  return { folderId: folder?.[1], name, file, digest: digest(file) }
}
export async function multipart(req: Request): Promise<Upload> {
  const received = form(req)
  const { fields: sent, file } = received
  const name = received.name.normalize('NFC')
  const values = new Map(sent)
  const target = String(values.get('parentType'))
  const fields = target === 'messageDraft' ? ['roomId', 'clientMessageId'] : ['parentId']
  if (
    !['message', 'approval', 'contractVersion', 'messageDraft'].includes(target) ||
    sent.length !== fields.length + 1 ||
    fields.some((k) => !/^[-\w]{1,128}$/.test(values.get(k) ?? ''))
  )
    fail(422, 'INVALID_INPUT')
  if (!validName(name) || !file.length) fail(422, 'INVALID_INPUT')
  if (received.tooLarge) fail(413, 'FILE_SIZE')
  return { ...Object.fromEntries(values), name, file, digest: digest(file) } as Upload
}
