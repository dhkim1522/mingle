import { createHash } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import type { Request } from 'express'
import { type Access, change, check, fail, one, tenant } from './core'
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

function png(file: Buffer): Image | undefined {
  if (
    file.length < 57 ||
    file.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    file.readUInt32BE(8) !== 13 ||
    file.toString('ascii', 12, 16) !== 'IHDR' ||
    !file.includes('IDAT') ||
    file.subarray(-8).toString('hex') !== '49454e44ae426082'
  )
    return
  return { mediaType: 'image/png', width: file.readUInt32BE(16), height: file.readUInt32BE(20) }
}
// Walk the marker segments up to the frame header. Anything malformed is not a logo.
function jpeg(file: Buffer): Image | undefined {
  if (file.length < 100 || file.subarray(0, 3).toString('hex') !== 'ffd8ff') return
  if (file.subarray(-2).toString('hex') !== 'ffd9') return
  let i = 2
  while (i + 9 < file.length) {
    if (file[i] !== 0xff) return
    const marker = file[i + 1]
    if (marker === 0xff) {
      i++
      continue
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    if (marker === 0xda || marker === 0xd9) return
    const length = file.readUInt16BE(i + 2)
    if (length < 2) return
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { mediaType: 'image/jpeg', height: file.readUInt16BE(i + 5), width: file.readUInt16BE(i + 7) }
    i += 2 + length
  }
}
// Still images only: animated WebP is refused like any other unsupported format.
function webp(file: Buffer): Image | undefined {
  if (
    file.length < 30 ||
    file.toString('ascii', 0, 4) !== 'RIFF' ||
    file.toString('ascii', 8, 12) !== 'WEBP' ||
    file.readUInt32LE(4) + 8 !== file.length
  )
    return
  const chunk = file.toString('ascii', 12, 16)
  if (chunk === 'VP8 ' && file.subarray(23, 26).toString('hex') === '9d012a')
    return {
      mediaType: 'image/webp',
      width: file.readUInt16LE(26) & 0x3fff,
      height: file.readUInt16LE(28) & 0x3fff,
    }
  if (chunk === 'VP8L' && file[20] === 0x2f) {
    const bits = file.readUInt32LE(21)
    return { mediaType: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X' && !(file[20] & 0x02))
    return { mediaType: 'image/webp', width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 }
}
export function logoImage({ name, mime, file }: LogoInput): Image {
  const ext = name.split('.').pop()?.toLowerCase()
  const declared = (type: string) => !mime || mime === type || mime === 'application/octet-stream'
  const image =
    ext === 'png' && declared('image/png')
      ? png(file)
      : (ext === 'jpg' || ext === 'jpeg') && declared('image/jpeg')
        ? jpeg(file)
        : ext === 'webp' && declared('image/webp')
          ? webp(file)
          : undefined
  if (!image) fail(422, 'LOGO_FORMAT')
  if (!side(image.width) || !side(image.height)) fail(422, 'LOGO_DIMENSIONS')
  return image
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
  const image = logoImage(input)
  if (!(await safeContent(input.file))) fail(422, 'LOGO_FORMAT')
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
