import type { Schema } from '@mingle/contracts'
import { moveLeave } from './business-ledger'
import { today } from './business-policy'
import { CompanyCatalog } from './company-catalog'
import { type Access, audit, check, checkTag, clean, fail, ok, one, page, type Reply, tag } from './core'
import { actor, requireHr, visibleIds } from './staff-scope'

type RecordValue = Schema['HRRecord']
type History = Schema['History']
type Contract = Schema['Contract']
const fields = ['employeeNumber', 'department', 'position', 'joinedOn', 'endedOn'] as const

export async function records(
  ctx: Access,
  memberId?: string,
  id?: string,
  teamId?: string,
  allowed?: string[] | null,
) {
  const { rows } = await ctx.db.query<RecordValue>(
    `SELECT r.id,r.member_id AS "memberId",r.version,
    r.employee_number AS "employeeNumber",r.department,r.position,r.joined_on::text AS "joinedOn",
    r.ended_on::text AS "endedOn",m.display_name AS "displayName"
    FROM hr_records r JOIN members m ON m.tenant_id=r.tenant_id AND m.id=r.member_id WHERE r.tenant_id=$1
    AND ($2::text IS NULL OR r.member_id=$2) AND ($3::text IS NULL OR r.id=$3)
    AND ($4::text IS NULL OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.tenant_id=r.tenant_id
      AND tm.member_id=r.member_id AND tm.team_id=$4))
    AND ($5::text[] IS NULL OR r.member_id=ANY($5)) ORDER BY r.employee_number,r.id`,
    [ctx.tenant, memberId, id, teamId, allowed],
  )
  return rows.map((row) => ({ ...row, etag: tag(row.version) }))
}

async function record(ctx: Access, memberId: string) {
  await requireHr(ctx, memberId)
  return (await records(ctx, memberId))[0] ?? fail(404, 'NOT_FOUND')
}

export async function history(ctx: Access, memberId?: string, id?: string) {
  const { rows } = await ctx.db.query<History>(
    `SELECT h.id,CASE WHEN h.actor_type='owner' AND NOT $4::boolean THEN 'platform' ELSE h.actor_id END AS "actorId",
    h.at,h.reason,h.changes,
    h.effective_from::text AS "effectiveFrom" FROM hr_history h JOIN hr_records r
    ON (r.tenant_id,r.id)=(h.tenant_id,h.record_id) WHERE h.tenant_id=$1
    AND ($2::text IS NULL OR r.member_id=$2) AND ($3::text IS NULL OR h.id=$3)
    ORDER BY h.at DESC,h.version DESC,h.id`,
    [ctx.tenant, memberId, id, ctx.surface === 'platform'],
  )
  return rows
}

// The lowest number from 1001 that neither a record nor this batch uses.
async function nextNumber(ctx: Access, reserved: string[]) {
  const { number } = await one<{ number: string }>(
    ctx.db,
    `SELECT n::text AS number FROM generate_series(1001,
      1001+(SELECT count(*) FROM hr_records WHERE tenant_id=$1)+cardinality($2::text[])) n
    WHERE n::text<>ALL($2::text[])
    AND NOT EXISTS(SELECT 1 FROM hr_records r WHERE r.tenant_id=$1 AND r.employee_number=n::text)
    ORDER BY n LIMIT 1`,
    [ctx.tenant, reserved],
  )
  return number
}

async function saveRecord(
  ctx: Access,
  value: Schema['InitialHR'] | Schema['HRPatch'],
  existing?: RecordValue,
  catalog = new CompanyCatalog(ctx),
  reserved: string[] = [],
) {
  const who = actor(ctx)
  const memberId = 'memberId' in value ? value.memberId : (existing?.memberId ?? fail(422, 'INVALID_INPUT'))
  await requireHr(ctx, memberId)
  if (existing) check(ctx, existing.version)
  const reason = clean(value.reason, 1000)
  const joinedOn = value.joinedOn ?? existing?.joinedOn ?? fail(422, 'INVALID_INPUT')
  const endedOn = value.endedOn === undefined ? (existing?.endedOn ?? null) : value.endedOn
  if (endedOn && endedOn < joinedOn) fail(422, 'INVALID_DATES')
  const effectiveFrom = 'effectiveFrom' in value ? value.effectiveFrom : joinedOn
  // A change takes effect as soon as it is saved. Only someone who joins later has a later date: the joining day.
  if (existing) {
    const now = await today(ctx)
    const joining = joinedOn > now && effectiveFrom === joinedOn
    if (effectiveFrom > now && !joining) fail(422, 'FUTURE_EFFECTIVE_DATE')
  }
  if (effectiveFrom < joinedOn || (endedOn && effectiveFrom > endedOn)) fail(422, 'INVALID_EFFECTIVE_DATE')
  // Two registrations at once would otherwise be given the same number.
  if (!existing || value.employeeNumber)
    await ctx.db.query(`SELECT pg_advisory_xact_lock(hashtextextended('hr_numbers:'||$1,0))`, [ctx.tenant])
  const next = {
    employeeNumber: clean(
      value.employeeNumber ?? existing?.employeeNumber ?? (await nextNumber(ctx, reserved)),
    ),
    department: clean(value.department ?? existing?.department ?? ''),
    position: clean(value.position ?? existing?.position ?? ''),
    joinedOn,
    endedOn,
  }
  await catalog.requireChoice('ranks', next.position, existing?.position)
  const changes = fields
    .filter((key) => next[key] !== (existing?.[key] ?? null))
    .map((field) => ({
      field,
      before: existing?.[field] ?? null,
      after: next[field],
    }))
  if (!changes.length) fail(422, 'NO_CHANGES')
  const params = [
    ctx.tenant,
    memberId,
    next.employeeNumber,
    next.department,
    next.position,
    joinedOn,
    endedOn,
  ]
  const { id, version } = await one<{ id: string; version: number }>(
    ctx.db,
    existing
      ? `UPDATE hr_records SET employee_number=$3,department=$4,position=$5,joined_on=$6,ended_on=$7,
     version=version+1 WHERE tenant_id=$1 AND member_id=$2 RETURNING id,version`
      : `INSERT INTO hr_records(tenant_id,member_id,employee_number,department,position,joined_on,ended_on)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,version`,
    params,
  ).catch((error: unknown) => {
    // PostgreSQL resolves conflicts atomically, including two simultaneous registrations.
    const failure = error as { code?: string; constraint?: string }
    if (failure.code === '23505' && failure.constraint === 'hr_records_tenant_id_employee_number_key')
      fail(409, 'EMPLOYEE_NUMBER_TAKEN')
    throw error
  })
  await ctx.db.query(
    `INSERT INTO hr_history(tenant_id,record_id,version,actor_type,actor_id,effective_from,reason,changes)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [ctx.tenant, id, version, who.type, who.id, effectiveFrom, reason, JSON.stringify(changes)],
  )
  if (existing && existing.joinedOn !== joinedOn)
    await moveLeave(ctx, memberId, existing.joinedOn, ctx.surface === 'platform' ? 'platform' : who.id)
  if (ctx.surface === 'app') await audit(ctx, ctx.op, 'records', id)
  return (await records(ctx, memberId, id))[0]
}

// Account issuing can open the first record in the same transaction. The usual HR
// scope check still applies, so an admin without HR scope cannot create one.
export async function openRecord(
  ctx: Access,
  memberId: string,
  input: NonNullable<Schema['StaffAccount']['record']>,
  department: string,
  catalog: CompanyCatalog,
  reserved: string[],
) {
  if (ctx.roles.hrPermissions && !ctx.roles.hrPermissions.includes('records')) fail(403, 'FORBIDDEN')
  await saveRecord(
    ctx,
    { memberId, ...input, department, endedOn: null, reason: '계정 발급' },
    undefined,
    catalog,
    reserved,
  )
}

// Document version numbers advance on a new file candidate. ETags also change
// when a candidate becomes active, expires, or is superseded by a replacement,
// and when its details are corrected before the file arrives.
function revision(contract: Pick<Contract, 'version' | 'status'>, edits: number) {
  const step =
    contract.version * 5 +
    { pendingFile: 0, active: 1, ended: 2, superseded: 3, scheduled: 4 }[contract.status]
  return edits ? `"v${step}.${edits}"` : tag(step)
}

export async function versions(ctx: Access, memberId?: string, id?: string, versionId?: string) {
  const { rows } = await ctx.db.query<Omit<Contract, 'createdAt'> & { createdAt: Date; edits: number }>(
    `SELECT c.id,c.version_id AS "versionId",c.member_id AS "memberId",
    c.title,c.valid_from::text AS "validFrom",c.valid_to::text AS "validTo",c.reason,c.version,c.edits,
    c.attachment_id AS "attachmentId", c.created_at AS "createdAt",
    CASE WHEN c.actor_type='owner' AND NOT $5::boolean THEN 'platform' ELSE c.actor_id END AS "actorId",
    -- The stored status controls version publication. Applicability follows the tenant's local date.
    CASE WHEN c.status='pendingFile' THEN 'pendingFile'
      WHEN c.valid_to < calendar.today THEN 'ended'
      WHEN EXISTS (
        SELECT 1 FROM hr_contract_versions newer
        WHERE newer.tenant_id=c.tenant_id AND newer.id=c.id AND newer.version>c.version
          AND newer.status<>'pendingFile' AND newer.valid_from<=greatest(calendar.today,c.valid_from)
      ) THEN 'superseded'
      WHEN c.valid_from > calendar.today THEN 'scheduled'
      ELSE 'active' END AS status
    FROM hr_contract_versions c JOIN tenants t ON t.id=c.tenant_id
    CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE t.time_zone)::date AS today) calendar
    WHERE c.tenant_id=$1
    AND ($2::text IS NULL OR c.member_id=$2) AND ($3::text IS NULL OR c.id=$3)
    AND ($4::text IS NULL OR c.version_id=$4) ORDER BY c.created_at DESC,c.version DESC,c.version_id`,
    [ctx.tenant, memberId, id, versionId, ctx.surface === 'platform'],
  )
  return rows.map(({ edits, ...row }) => ({
    ...row,
    attachmentId: row.attachmentId ?? undefined,
    createdAt: row.createdAt.toISOString(),
    etag: revision(row, edits),
  }))
}

async function existingVersions(ctx: Access, id: string) {
  const rows = await versions(ctx, undefined, id)
  if (!rows.length) fail(404, 'NOT_FOUND')
  await requireHr(ctx, rows[0].memberId)
  return rows
}

async function createContract(
  ctx: Access,
  input: Schema['ContractInput'],
  memberId: string,
  previous?: Contract,
) {
  const who = actor(ctx)
  if (previous) {
    checkTag(ctx, previous.etag)
    if (previous.status === 'pendingFile') fail(409, 'CONTRACT_PENDING')
  }
  if (input.validTo && input.validFrom > input.validTo) fail(422, 'INVALID_DATES')
  const { version_id } = await one<{ version_id: string }>(
    ctx.db,
    `INSERT INTO hr_contract_versions(tenant_id,id,member_id,version,title,valid_from,valid_to,reason,actor_type,actor_id)
    VALUES($1,coalesce($2,gen_random_uuid()::text),$3,$4,$5,$6,$7,$8,$9,$10) RETURNING version_id`,
    [
      ctx.tenant,
      previous?.id,
      memberId,
      (previous?.version ?? 0) + 1,
      clean(input.title, 200),
      input.validFrom,
      input.validTo,
      clean(input.reason, 1000),
      who.type,
      who.id,
    ],
  )
  if (ctx.surface === 'app') await audit(ctx, ctx.op, 'contracts', version_id)
  return (await versions(ctx, memberId, undefined, version_id))[0]
}

// Only a version without its file may change in place. Later ones are evidence and get a new version.
async function editContract(ctx: Access, id: string, input: Schema['ContractInput']) {
  // An upload or another edit of this contract finishes first, and the check below sees its result.
  await ctx.db.query('SELECT 1 FROM hr_contract_versions WHERE tenant_id=$1 AND id=$2 FOR UPDATE', [
    ctx.tenant,
    id,
  ])
  const [latest] = await existingVersions(ctx, id)
  if (latest.status !== 'pendingFile') fail(409, 'CONTRACT_CLOSED')
  checkTag(ctx, latest.etag)
  if (input.validTo && input.validFrom > input.validTo) fail(422, 'INVALID_DATES')
  const title = clean(input.title, 200)
  const reason = clean(input.reason, 1000)
  if (
    title === latest.title &&
    reason === latest.reason &&
    input.validFrom === latest.validFrom &&
    input.validTo === latest.validTo
  )
    fail(422, 'NO_CHANGES')
  await ctx.db.query(
    `UPDATE hr_contract_versions SET title=$3,valid_from=$4,valid_to=$5,reason=$6,edits=edits+1
    WHERE tenant_id=$1 AND version_id=$2 AND status='pendingFile'`,
    [ctx.tenant, latest.versionId, title, input.validFrom, input.validTo, reason],
  )
  await audit(ctx, ctx.op, 'contracts', latest.versionId)
  return (await versions(ctx, latest.memberId, undefined, latest.versionId))[0]
}

export async function contractFile(ctx: Access, versionId: string, attachId?: string): Promise<void> {
  if (ctx.surface === 'app' && ctx.roles.hrPermissions && !ctx.roles.hrPermissions.includes('records'))
    fail(403, 'FORBIDDEN')
  const version = (await versions(ctx, undefined, undefined, versionId))[0] ?? fail(404, 'NOT_FOUND')
  await requireHr(ctx, version.memberId)
  if (!attachId) return
  if (version.status !== 'pendingFile') fail(409, 'CONTRACT_CLOSED')
  // File validation has passed in the attachment handler. Both writes share
  // its transaction, so a failed replacement never discards the valid copy.
  await ctx.db.query(
    `UPDATE hr_contract_versions SET status='superseded'
    WHERE tenant_id=$1 AND id=$2 AND status='active'`,
    [ctx.tenant, version.id],
  )
  const updated = await ctx.db.query(
    `UPDATE hr_contract_versions SET status='active',attachment_id=$3
    WHERE tenant_id=$1 AND version_id=$2 AND status='pendingFile'`,
    [ctx.tenant, versionId, attachId],
  )
  if (updated.rowCount !== 1) fail(409, 'CONTRACT_CLOSED')
  await audit(ctx, 'activated', 'contracts', versionId)
}

export async function personnel(ctx: Access): Promise<Reply> {
  const { memberId, id } = ctx.params
  switch (ctx.op) {
    case 'listRecords': {
      const list = await records(ctx, undefined, undefined, ctx.query.teamId, await visibleIds(ctx))
      await audit(ctx, ctx.op, 'records')
      return ok(page(ctx, list))
    }
    case 'createHRRecord':
      return ok(await saveRecord(ctx, ctx.body as Schema['InitialHR']), 201)
    case 'getRecord': {
      const data = await record(ctx, memberId)
      await audit(ctx, ctx.op, 'records', data.id)
      return ok(data)
    }
    case 'editRecord':
      return ok(await saveRecord(ctx, ctx.body as Schema['HRPatch'], await record(ctx, memberId)))
    case 'getHistory': {
      const data = await record(ctx, memberId)
      await audit(ctx, ctx.op, 'history', data.id)
      return ok(page(ctx, await history(ctx, memberId)))
    }
    case 'listContracts': {
      const data = await record(ctx, memberId)
      const list = await versions(ctx, memberId)
      const seen = new Set<string>()
      const latest = list.filter((row) => {
        if (seen.has(row.id)) return false
        seen.add(row.id)
        return true
      })
      await audit(ctx, ctx.op, 'contracts', data.id)
      return ok(page(ctx, latest))
    }
    case 'addContract': {
      await record(ctx, memberId)
      return ok(await createContract(ctx, ctx.body as Schema['ContractInput'], memberId), 201)
    }
    case 'editContract':
      return ok(await editContract(ctx, id, ctx.body as Schema['ContractInput']))
    case 'listContractVersions': {
      const list = await existingVersions(ctx, id)
      await audit(ctx, ctx.op, 'contracts', id)
      return ok(page(ctx, list))
    }
    case 'versionContract': {
      const [latest] = await existingVersions(ctx, id)
      return ok(await createContract(ctx, ctx.body as Schema['ContractInput'], latest.memberId, latest), 201)
    }
    case 'modifyTenantData': {
      if (ctx.surface !== 'platform' || !ctx.scope) fail(403, 'FORBIDDEN')
      const input = ctx.body as Schema['OwnerChange']
      if (input.collection !== ctx.params.collection) fail(422, 'INVALID_INPUT')
      if (input.collection === 'records') {
        const old = (await records(ctx, undefined, id))[0] ?? fail(404, 'NOT_FOUND')
        const value = await saveRecord(ctx, input.changes, old)
        return ok({ id, collection: 'records', etag: value.etag, value })
      }
      if (input.collection === 'contracts') {
        const [latest] = await existingVersions(ctx, id)
        const value = await createContract(ctx, input.changes, latest.memberId, latest)
        return ok({ id, collection: 'contracts', etag: value.etag, value })
      }
      return fail(422, 'INVALID_INPUT')
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function replayPersonnel(ctx: Access, id: string) {
  if (ctx.op === 'createHRRecord' || ctx.op === 'editRecord') {
    const value = (await records(ctx, undefined, id))[0] ?? fail(404, 'NOT_FOUND')
    await requireHr(ctx, value.memberId)
    await audit(ctx, 'replayed', 'records', id)
    return ok(value, ctx.op === 'createHRRecord' ? 201 : 200)
  }
  if (['addContract', 'versionContract', 'editContract'].includes(ctx.op)) {
    const value = (await versions(ctx, undefined, undefined, id))[0] ?? fail(404, 'NOT_FOUND')
    await requireHr(ctx, value.memberId)
    await audit(ctx, 'replayed', 'contracts', id)
    return ok(value, ctx.op === 'editContract' ? 200 : 201)
  }
  return fail(404, 'NOT_FOUND')
}
