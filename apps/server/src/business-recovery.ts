import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { type Access, empty, fail, ok, seal, tag } from './core'

type Input = Schema['DraftRecoveryInput']
type Row = { revision: string; payload: Buffer; updated_at: Date }
const etag = (row?: Row) => '"' + (row?.revision ?? 'empty') + '"'
const owner = (ctx: Access, slot: string) => [ctx.tenant, ctx.member, slot]

// Each write gets a new authenticated encryption key scoped to the author and revision.
function recoveryKey(ctx: Access, slot: string, revision: string) {
  return Buffer.from(seal('approval-recovery-v1', ...owner(ctx, slot), revision), 'base64url')
}
function encrypt(ctx: Access, slot: string, revision: string, draft: Input) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', recoveryKey(ctx, slot, revision), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(draft), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data])
}
function decrypt(ctx: Access, slot: string, { revision, payload }: Row): Input {
  const decipher = createDecipheriv('aes-256-gcm', recoveryKey(ctx, slot, revision), payload.subarray(0, 12))
  decipher.setAuthTag(payload.subarray(12, 28))
  return JSON.parse(Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8'))
}

async function current(ctx: Access, slot: string) {
  const { rows } = await ctx.db.query<Row>(
    `SELECT revision, payload, updated_at FROM approval_recoveries
       WHERE tenant_id=$1 AND member_id=$2 AND slot=$3
         AND updated_at>clock_timestamp()-interval '24 hours'`,
    owner(ctx, slot),
  )
  return rows[0] as Row | undefined
}

async function validateSlot(ctx: Access, slot: string) {
  if (slot === 'new') return undefined
  const { rows } = await ctx.db.query<{ version: number }>(
    `SELECT version FROM approvals WHERE tenant_id=$1 AND author_id=$2 AND id=$3
       AND kind='general' AND state='draft'`,
    owner(ctx, slot),
  )
  if (!rows.length) fail(404, 'NOT_FOUND')
  return tag(rows[0].version)
}

export async function recovery(ctx: Access, replay?: string) {
  const slot = ctx.params.id
  const base = await validateSlot(ctx, slot)
  const row = await current(ctx, slot)
  if (ctx.op === 'getDraftRecovery' || replay) {
    const data: Schema['DraftRecovery'] = row
      ? { etag: etag(row), updatedAt: row.updated_at.toISOString(), draft: decrypt(ctx, slot, row) }
      : { etag: etag() }
    if (replay && replay !== data.etag) fail(409, 'DRAFT_RECOVERY_CHANGED')
    return ok(data)
  }
  if (ctx.match !== etag(row)) fail(412, 'VERSION_CONFLICT')
  if (ctx.op === 'discardDraftRecovery') {
    await clearRecovery(ctx, slot)
    return empty
  }
  const input = ctx.body as Input
  if (base !== input.baseEtag) fail(409, 'DRAFT_RECOVERY_CHANGED')
  const revision = randomUUID()
  const result = await ctx.db.query<Row>(
    `INSERT INTO approval_recoveries(tenant_id,member_id,slot,revision,payload) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id,member_id,slot) DO UPDATE SET revision=excluded.revision,
         payload=excluded.payload,updated_at=excluded.updated_at RETURNING revision,updated_at`,
    [...owner(ctx, slot), revision, encrypt(ctx, slot, revision, input)],
  )
  return ok({ etag: etag(result.rows[0]), updatedAt: result.rows[0].updated_at.toISOString() })
}

export async function clearRecovery(ctx: Access, slot: string, expected?: string) {
  // A member's own saves take turns, and submitting needs the company alone, so checking and consuming the slot are atomic.
  if (expected && expected !== etag(await current(ctx, slot))) fail(409, 'DRAFT_RECOVERY_CHANGED')
  await ctx.db.query(
    'DELETE FROM approval_recoveries WHERE tenant_id=$1 AND member_id=$2 AND slot=$3',
    owner(ctx, slot),
  )
}

export async function requireNoRecovery(ctx: Access, slot: string) {
  if (await current(ctx, slot)) fail(409, 'DRAFT_RECOVERY_PENDING')
  // Nothing is left but an expired one, which a preview need not remove.
  if (!ctx.snapshot) await clearRecovery(ctx, slot)
}
