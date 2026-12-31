import { createHash } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import sharp from 'sharp'
import { type Access, audit, change, clean, empty, fail, one, prepare, type Reply } from './core'
import { LogoFile, type LogoInput } from './logo'
import { decoding } from './pictures'
import { presenceChanged } from './presence'
import { safeContent } from './screening'

const photoSide = 320

// The stored image is always the server's own small copy. Re-encoding drops the
// camera and location details that a phone writes into the original.
export async function savePhoto(ctx: Access) {
  const input = ctx.body as LogoInput
  const content = prepare(ctx, 'upload', async () => {
    const copy = await decoding(async () => {
      await new LogoFile(input).inspect()
      return sharp(input.file, { limitInputPixels: 4096 * 4096 })
        .rotate()
        .resize(photoSide, photoSide, { fit: 'cover' })
        .flatten({ background: '#fff' })
        .webp({ quality: 85 })
        .timeout({ seconds: 5 })
        .toBuffer()
        .catch(() => fail(422, 'LOGO_FORMAT'))
    })
    if (!(await safeContent(input.file))) fail(422, 'LOGO_FORMAT')
    return copy ?? fail(503, 'UPLOAD_BUSY')
  })
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO member_photos(tenant_id,member_id,digest,content) VALUES($1,$2,$3,$4)
     ON CONFLICT (tenant_id,member_id) DO UPDATE SET id=gen_random_uuid()::text,digest=EXCLUDED.digest,
       content=EXCLUDED.content,created_at=clock_timestamp() RETURNING id`,
    [ctx.tenant, ctx.member, createHash('sha256').update(content).digest('hex'), content],
  )
  await audit(ctx, ctx.op, 'photo', id)
  await presenceChanged(ctx, ctx.member)
}

export async function deletePhoto(ctx: Access, memberId: string) {
  const { rowCount } = await ctx.db.query('DELETE FROM member_photos WHERE tenant_id=$1 AND member_id=$2', [
    ctx.tenant,
    memberId,
  ])
  if (!rowCount) fail(404, 'NOT_FOUND')
  // Only what an admin did to someone belongs in the company's change history.
  if (ctx.op === 'removeMemberPhoto') await change(ctx, 'photo', 'deleted', null, memberId)
  else await audit(ctx, ctx.op, 'photo', memberId)
  await presenceChanged(ctx, memberId)
}

export async function photoContent(ctx: Access): Promise<Reply> {
  const row = await one<{ content: Buffer; digest: string }>(
    ctx.db,
    `SELECT p.content,p.digest FROM member_photos p JOIN members m ON m.tenant_id=p.tenant_id AND m.id=p.member_id
     WHERE p.tenant_id=$1 AND p.id=$2 AND (m.status='active' OR $3)`,
    [ctx.tenant, ctx.params.id, ctx.roles.admin],
  )
  if (createHash('sha256').update(row.content).digest('hex') !== row.digest) fail(503, 'CORRUPT_OBJECT')
  return { status: 200, download: { bytes: row.content, name: 'photo.webp' } }
}

// Only the member's own row. A side left out of the request keeps what it had, and null is the default order.
export async function saveMenuOrder(ctx: Access) {
  const { pc, phone } = ctx.body as Schema['MenuOrderInput']
  await ctx.db.query(
    `INSERT INTO member_menus AS o(tenant_id,member_id,pc,phone) VALUES($1,$2,$3,$4)
     ON CONFLICT (tenant_id,member_id) DO UPDATE SET
       pc=CASE WHEN $5 THEN excluded.pc ELSE o.pc END,phone=CASE WHEN $6 THEN excluded.phone ELSE o.phone END`,
    [ctx.tenant, ctx.member, pc, phone, pc !== undefined, phone !== undefined],
  )
  return empty
}

// Raising contact_version makes an admin form opened earlier fail instead of putting the old number back.
// The member's own version stays, so no other device signs out or reloads while someone is typing.
export async function savePhone(ctx: Access) {
  const { workPhone } = ctx.body as Schema['PhoneInput']
  await ctx.db.query(
    `UPDATE members SET contact_version=contact_version+1,contact=CASE WHEN $3::text IS NULL THEN contact-'workPhone'
       ELSE jsonb_set(contact,'{workPhone}',to_jsonb($3::text)) END
     WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, ctx.member, workPhone === null ? null : clean(workPhone, 40)],
  )
  await audit(ctx, ctx.op, 'membership', ctx.member)
  await presenceChanged(ctx, ctx.member)
}
