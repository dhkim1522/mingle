// Reads the body of an upload. It needs no database, so it loads without a connection.
import { createHash } from 'node:crypto'
import busboy from 'busboy'
import type { NextFunction, Request, Response } from 'express'
import { fail } from './core'
import { releaseAfter, TransferBudget } from './transfers'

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
