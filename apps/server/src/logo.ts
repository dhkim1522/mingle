import { createHash } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import sharp from 'sharp'
import { type Access, change, check, fail, one, prepare, tenant } from './core'
import { decoding } from './pictures'
import { safeContent } from './screening'

export type LogoInput = { name: string; mime: string; file: Buffer; digest: string }
type Image = { mediaType: Schema['CompanyLogo']['mediaType']; width: number; height: number }
export const logoLimit = 1048576
const side = (n: number) => n >= 16 && n <= 4096

export async function logoMultipart(req: Request): Promise<LogoInput> {
  if (!Buffer.isBuffer(req.body) || !req.is('multipart/form-data')) fail(415, 'UNSUPPORTED_MEDIA')
  const form = await new Response(new Uint8Array(req.body), {
    headers: { 'content-type': req.get('content-type') ?? '' },
  })
    .formData()
    .catch(() => fail(400, 'BAD_REQUEST'))
  const bin = form.get('file')
  if (
    Array.from(form.keys()).length !== 1 ||
    !bin ||
    typeof bin === 'string' ||
    !bin.name ||
    bin.name.length > 180 ||
    /[\\/\p{Cc}\p{Cf}]/u.test(bin.name) ||
    !bin.size
  )
    fail(422, 'INVALID_INPUT')
  if (bin.size > logoLimit) fail(413, 'LOGO_SIZE')
  const file = Buffer.from(await bin.arrayBuffer())
  return { name: bin.name, mime: bin.type, file, digest: createHash('sha256').update(file).digest('hex') }
}

// Validate the declared type before loading a decoder. Header dimensions alone
// cannot establish that a file has a complete, renderable image.
export class LogoFile {
  constructor(private readonly input: LogoInput) {}

  async inspect(): Promise<Image> {
    const { name, mime, file } = this.input
    const ext = name.split('.').pop()?.toLowerCase()
    const format = ext === 'jpg' ? 'jpeg' : ext
    if (format !== 'png' && format !== 'jpeg' && format !== 'webp') fail(422, 'LOGO_FORMAT')
    const mediaType = `image/${format}` as const
    if (mime && mime !== mediaType && mime !== 'application/octet-stream') fail(422, 'LOGO_FORMAT')
    const signature = format === 'png' ? '89504e470d0a1a0a' : format === 'jpeg' ? 'ffd8ff' : '52494646'
    if (file.toString('hex', 0, signature.length / 2) !== signature) fail(422, 'LOGO_FORMAT')
    if (
      format === 'webp' &&
      (file.length < 20 ||
        file.readUInt32LE(4) + 8 !== file.length ||
        file.toString('ascii', 8, 12) !== 'WEBP')
    )
      fail(422, 'LOGO_FORMAT')
    if (format === 'png' && file.toString('hex', file.length - 8) !== '49454e44ae426082')
      fail(422, 'LOGO_FORMAT')
    if (format === 'jpeg' && file.toString('hex', file.length - 2) !== 'ffd9') fail(422, 'LOGO_FORMAT')
    const decoder = sharp(file, { limitInputPixels: 4096 * 4096, failOn: 'warning' }).timeout({ seconds: 5 })
    const metadata = await decoder.metadata().catch(() => fail(422, 'LOGO_FORMAT'))
    const { width, height } = metadata
    if (metadata.format !== format || (metadata.pages ?? 1) !== 1) fail(422, 'LOGO_FORMAT')
    if (!side(width) || !side(height)) fail(422, 'LOGO_DIMENSIONS')
    await decoder
      .resize(16, 16)
      .raw()
      .toBuffer()
      .catch(() => fail(422, 'LOGO_FORMAT'))
    return { mediaType, width, height }
  }
}

export async function currentLogo(ctx: Access): Promise<Schema['CompanyLogo'] | undefined> {
  const { rows } = await ctx.db.query(
    'SELECT id,media_type AS "mediaType",width,height FROM company_logos WHERE tenant_id=$1',
    [ctx.tenant],
  )
  return rows[0]
}
async function bump(ctx: Access) {
  const { version } = await tenant(ctx)
  check(ctx, version)
  await ctx.db.query('UPDATE tenants SET version=version+1 WHERE id=$1', [ctx.tenant])
  return version + 1
}
export async function uploadLogo(ctx: Access) {
  const input = ctx.body as LogoInput
  const image = prepare(ctx, 'upload', async () => {
    const found = await decoding(() => new LogoFile(input).inspect())
    if (!(await safeContent(input.file))) fail(422, 'LOGO_FORMAT')
    return found ?? fail(503, 'UPLOAD_BUSY')
  })
  const version = await bump(ctx)
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO company_logos(tenant_id,media_type,bytes,width,height,digest,content,uploaded_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)
 ON CONFLICT (tenant_id) DO UPDATE SET id=gen_random_uuid()::text,media_type=EXCLUDED.media_type,
 bytes=EXCLUDED.bytes,width=EXCLUDED.width,height=EXCLUDED.height,digest=EXCLUDED.digest,
 content=EXCLUDED.content,uploaded_by=EXCLUDED.uploaded_by,created_at=clock_timestamp()
 RETURNING id`,
    [
      ctx.tenant,
      image.mediaType,
      input.file.length,
      image.width,
      image.height,
      input.digest,
      input.file,
      ctx.member,
    ],
  )
  await change(ctx, 'logo', 'updated', version, id)
}
export async function removeLogo(ctx: Access) {
  const old = (await currentLogo(ctx)) ?? fail(404, 'NOT_FOUND')
  const version = await bump(ctx)
  await ctx.db.query('DELETE FROM company_logos WHERE tenant_id=$1', [ctx.tenant])
  await change(ctx, 'logo', 'revoked', version, old.id)
}
export async function logoContent(ctx: Access) {
  // The session already fixed the company. The explicit filter keeps the row
  // scoped even if row security were ever relaxed.
  const row = await one<{ media_type: string; content: Buffer; digest: string }>(
    ctx.db,
    'SELECT media_type,content,digest FROM company_logos WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, ctx.params.id],
  )
  if (createHash('sha256').update(row.content).digest('hex') !== row.digest) fail(503, 'CORRUPT_OBJECT')
  return {
    status: 200,
    download: { bytes: row.content, name: 'logo.' + row.media_type.slice(6).replace('jpeg', 'jpg') },
  }
}
