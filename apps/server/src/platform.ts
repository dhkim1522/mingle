import { staff, staffRows } from './staff'
import { businessRows } from './business'
import { addDefaultForms } from './business-forms'
import { attachmentRows } from './files'
import { noticeRows } from './notices'
import { directory } from './directory'
import { updateTask } from './work-team'
import { updateEvent } from './work-calendar'
import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { logout, verify } from './auth'
import {
  type Access,
  type Reply,
  audit,
  bind,
  check,
  clean,
  emit,
  empty,
  fail,
  ok,
  one,
  page,
  pageFrom,
  tag,
  tenant,
} from './core'
import { editSettings, members, profile, settings, zone } from './directory'
import { teams } from './team-order'
import { invitations } from './invite'
import { issueAccounts, reissue } from './managed'
import { ownerRows } from './work'
import { workModified } from './work-history'

async function closeScope(ctx: Access) {
  const auth = ctx.auth
  if (auth.tenant_id && auth.scope_id) {
    if (ctx.tenant !== auth.tenant_id) await bind(ctx, auth.tenant_id)
    ctx.scope = auth.scope_id
    await audit(ctx, 'accessEnded', 'tenant', ctx.tenant)
  }
  await ctx.db.query(
    `UPDATE sessions SET last_scope=scope_id,last_tenant=tenant_id,
   tenant_id=NULL,scope_id=NULL,scope_end=NULL,scope_reason=NULL WHERE digest=$1`,
    [ctx.sid],
  )
  ctx.scope = undefined
}
type Activity = Schema['OwnerActivity']['action'] | 'viewed'
type Recorded = {
  reason?: string | null
  collection?: string
  tenantId?: string
  result?: 'allowed' | 'denied'
}
// The operator's own history over every company. `viewed` remembers, once per access, which kinds of
// data were opened; it is never listed by itself. Contents and record ids stay in the company's audit.
export async function record(ctx: Access, action: Activity, details: Recorded = {}) {
  await ctx.db.query(
    `INSERT INTO global_activity(owner_id,action,result,tenant_id,reason,scope_id,collection)
     VALUES ($1,$2,$3,(SELECT id FROM tenants WHERE id=$4),$5,$6,$7) ON CONFLICT DO NOTHING`,
    [
      ctx.auth.account_id,
      action,
      details.result ?? 'allowed',
      details.tenantId ?? ctx.tenant,
      details.reason ?? ctx.reason,
      ctx.scope,
      details.collection,
    ],
  )
}
export async function recordDenied(ctx: Access) {
  const { tenantId, reason, state } = ctx.body as Partial<Schema['ScopeInput'] & Schema['TenantState']>
  const action = {
    changeTenant: state === 'active' ? 'tenantResumed' : 'tenantSuspended',
    editTenant: 'tenantEdited',
    recoverTenant: 'tenantRecovered',
  } as const
  // The rolled back request may have left a company or an access on the context.
  ctx.scope = undefined
  await record(ctx, action[ctx.op as keyof typeof action] ?? 'tenantSelectionDenied', {
    result: 'denied',
    tenantId: ctx.params.id ?? tenantId,
    reason: typeof reason === 'string' ? reason.trim().slice(0, 500) || null : null,
  })
}
async function activity(ctx: Access) {
  const { from, to } = ctx.query
  if (from >= to) fail(422, 'INVALID_INPUT')
  const { rows } = await ctx.db.query(
    `SELECT g.id,g.at,g.owner_id AS "ownerId",g.action,g.result,g.tenant_id AS "tenantId",g.reason,
      CASE WHEN g.action='accessStarted' THEN
        (SELECT array_agg(v.collection ORDER BY v.at,v.id) FROM global_activity v
          WHERE v.scope_id=g.scope_id AND v.action='viewed')
        WHEN g.collection IS NOT NULL THEN ARRAY[g.collection] END AS collections
     FROM global_activity g
     WHERE g.owner_id=$1 AND g.action<>'viewed' AND g.at>=($2::date::timestamp AT TIME ZONE 'Asia/Seoul')
      AND g.at<($3::date::timestamp AT TIME ZONE 'Asia/Seoul') ORDER BY g.at DESC,g.id`,
    [ctx.auth.account_id, from, to],
  )
  return ok(
    page(
      ctx,
      rows.map((r) => Object.fromEntries(Object.entries(r).filter(([, value]) => value !== null))),
    ),
  )
}
// Every company action asks for the password again and records why. A screen that was open during a
// deployment sends no password; it still needs the access it already confirmed one with.
async function confirm(ctx: Access, input: { password?: string; reason: string }) {
  const { auth, params } = ctx
  if (input.password !== undefined) await verify(ctx, input.password)
  else if (
    !auth.scope_id ||
    auth.tenant_id !== params.id ||
    ctx.claimed !== auth.scope_id ||
    !auth.scope_end ||
    auth.scope_end.getTime() <= Date.now()
  )
    fail(403, 'SCOPE_EXPIRED')
  ctx.reason = clean(input.reason, 500)
  await bind(ctx, params.id)
}
async function openCompany(ctx: Access) {
  const company = await tenant(ctx)
  return company.state === 'active' ? company : fail(403, 'FORBIDDEN')
}
type Row = { id: string; etag: string; value: unknown }
async function auditRows(ctx: Access, limit: number | null = null, offset = 0): Promise<Row[]> {
  const { rows } = await ctx.db.query(
    `SELECT id,tenant_id AS "tenantId",actor_type AS "actorType",actor_id AS "actorId",scope_id AS "scopeId",
     action,target_type AS "targetType",target_id AS "targetId",reason,result,request_id AS "requestId",at FROM audit
     WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY at DESC,id LIMIT $3 OFFSET $4`,
    [ctx.tenant, ctx.params.id, limit, offset],
  )
  return rows.map((r) => ({
    id: r.id,
    etag: tag(1),
    value: Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)),
  }))
}
async function records(ctx: Access): Promise<Row[]> {
  const { collection, id } = ctx.params
  const org = await openCompany(ctx)
  switch (collection) {
    case 'teams':
      return (await teams(ctx)).map((value) => ({ id: value.id, etag: value.etag, value }))
    case 'profiles':
    case 'members':
      return (await members(ctx, id ?? ctx.query.memberId)).map((m) => ({
        id: m.id,
        etag: m.etag,
        value: collection === 'members' ? m : profile(m),
      }))
    case 'invitations':
      return (await invitations(ctx, id)).map((value) => ({ id: value.id, etag: value.etag, value }))
    case 'settings':
      return [{ id: org.id, etag: org.etag, value: await settings(ctx) }]
    case 'attachments':
      return attachmentRows(ctx, id)
    case 'notifications':
      return noticeRows(ctx, id)
    case 'shifts':
    case 'corrections':
    case 'correctionRequests':
    case 'records':
    case 'history':
    case 'contracts':
      return staffRows(ctx, collection, id)
    case 'approvals':
    case 'delegations':
    case 'leaves':
    case 'leaveEntries':
    case 'workPolicies':
    case 'leavePolicies':
    case 'approvalPolicies':
      return businessRows(ctx, collection, id)
    case 'audit':
      return auditRows(ctx)
    default:
      return ownerRows(ctx, collection, id)
  }
}

// Every id a record points to, by its field name: teamId, memberIds, createdBy, steps[].approverId.
// Answers of an approval form are keyed by the form's own item ids, so any text there may be one.
function references(value: unknown, found: Set<string>, field = '', answers = false) {
  if (typeof value === 'string') {
    if (answers || /(Id|Ids|By)$/.test(field)) found.add(value)
  } else if (Array.isArray(value)) for (const item of value) references(item, found, field, answers)
  else if (value && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) references(item, found, key, answers || key === 'values')
}
// Resolve only identifiers already visible on this page, in the selected
// company. Do not fetch other personnel fields or attach authors to tombstones.
async function labelRecords(ctx: Access, rows: Schema['OwnerRecord'][]) {
  const named = rows
    .filter((row) => row.collection !== 'messages' || !row.value.deleted)
    .map((row) => {
      const ids = new Set<string>()
      references(row.value, ids)
      return { row, ids }
    })
  const all = [...new Set(named.flatMap(({ ids }) => [...ids]))]
  if (!all.length) return
  const { rows: found } = await ctx.db.query<{ id: string; name: string }>(
    `SELECT id,display_name AS name FROM members WHERE tenant_id=$1 AND id=ANY($2::text[])
     UNION ALL SELECT id,name FROM teams WHERE tenant_id=$1 AND id=ANY($2::text[])
     UNION ALL SELECT id,name FROM projects WHERE tenant_id=$1 AND id=ANY($2::text[])`,
    [ctx.tenant, all],
  )
  const names = new Map(found.map((item) => [item.id, item.name]))
  for (const { row, ids } of named) {
    const own = [...ids].flatMap((id) => (names.has(id) ? [[id, names.get(id) as string]] : []))
    if (own.length) row.names = Object.fromEntries(own)
  }
}

export async function platform(ctx: Access) {
  const { db, auth, params } = ctx
  switch (ctx.op) {
    case 'logoutOwner':
      await closeScope(ctx)
      await record(ctx, 'logout')
      return logout(ctx)
    case 'listTenants': {
      const { rows } = await db.query(
        'SELECT id,name,theme,domain,time_zone AS "timeZone",state,version FROM tenants ORDER BY name,id',
      )
      return ok(
        page(
          ctx,
          rows.map((r) => ({ ...r, etag: tag(r.version) })),
        ),
      )
    }
    case 'bootstrapTenant': {
      const input = ctx.body as Schema['Bootstrap']
      if (['app', 'admin', 'auth', 'api', 'www', 'help'].includes(input.slug)) fail(422, 'RESERVED_SLUG')
      await verify(ctx, input.password)
      const reason = clean(input.reason, 500)
      if (!(await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [zone(input.timeZone)])).rowCount)
        fail(422, 'INVALID_TIME_ZONE')
      const { id } = await one<{ id: string }>(
        db,
        `INSERT INTO tenants(name,theme,time_zone,state,domain) VALUES($1,$2,$3,'active',$4) RETURNING id`,
        [clean(input.name), input.theme, input.timeZone, input.slug + '.mingle.test'],
      )
      await bind(ctx, id)
      const issued = await issueAccounts(
        ctx,
        [
          {
            username: input.username,
            displayName: input.displayName,
            teamIds: [],
            roles: { admin: true, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
          },
        ],
        true,
      )
      await addDefaultForms(ctx, issued.accounts[0].id)
      await record(ctx, 'tenantCreated', { reason })
      await audit(ctx, 'tenantCreated', 'tenant', id, 'allowed', reason)
      return ok({ ...(await tenant(ctx)), issued }, 201)
    }
    case 'selectTenant': {
      const { password, reason: given, tenantId } = ctx.body as Schema['ScopeInput']
      await verify(ctx, password)
      const reason = clean(given, 500)
      if (auth.scope_id) await closeScope(ctx)
      await bind(ctx, tenantId)
      ctx.scope = randomUUID()
      const row = await one(
        db,
        `UPDATE sessions SET scope_id=$2,tenant_id=$3,scope_reason=$4,scope_end=now()+interval '10 minutes',
    last_tenant=NULL,last_scope=NULL WHERE digest=$1
    RETURNING scope_id AS "scopeId",tenant_id AS "tenantId",account_id AS "ownerId",scope_end AS "expiresAt"`,
        [ctx.sid, ctx.scope, tenantId, reason],
      )
      await audit(ctx, 'accessStarted', 'tenant', ctx.tenant, 'allowed', reason)
      await record(ctx, 'accessStarted', { reason })
      return ok(row, 201)
    }
    case 'closeTenant':
      await closeScope(ctx)
      return empty
    case 'platformAudit':
      return activity(ctx)
    case 'changeTenant': {
      const input = ctx.body as Schema['TenantState']
      await confirm(ctx, input)
      const { state } = input
      const old = await tenant(ctx)
      check(ctx, old.version)
      if (old.state === 'provisioning' || state === old.state) fail(409, 'CONFLICT')
      await db.query('UPDATE tenants SET state=$1,version=version+1 WHERE id=$2', [state, ctx.tenant])
      await db.query("DELETE FROM sessions WHERE tenant_id=$1 AND surface='app'", [ctx.tenant])
      // Persist a wake-up in the same transaction as revocation. The socket layer
      // checks all sessions before sending anything, including on other workers.
      if (state === 'suspended')
        await emit(ctx, 'session.revoked', ctx.tenant, old.version + 1, { admins: true })
      const action = state === 'suspended' ? 'tenantSuspended' : 'tenantResumed'
      await audit(ctx, action, 'tenant', ctx.tenant)
      await record(ctx, action)
      return ok(await tenant(ctx))
    }
    case 'editTenant': {
      await confirm(ctx, ctx.body as Schema['TenantEdit'])
      const company = await tenant(ctx)
      check(ctx, company.version)
      if (company.state !== 'active') fail(409, 'CONFLICT')
      await editSettings(ctx)
      await record(ctx, 'tenantEdited')
      return ok(await tenant(ctx))
    }
    case 'recoverTenant': {
      await confirm(ctx, ctx.body as Schema['OwnerConfirm'])
      const company = await tenant(ctx)
      check(ctx, company.version)
      if (company.state !== 'active') fail(409, 'CONFLICT')
      const owner = (await members(ctx)).find((m) => m.owner) ?? fail(409, 'OWNER_REQUIRED')
      const issued = await reissue(ctx, owner)
      await db.query('UPDATE tenants SET version=version+1 WHERE id=$1', [ctx.tenant])
      await record(ctx, 'tenantRecovered')
      return ok(issued, 201)
    }
    case 'modifyTenantData': {
      const edit = ctx.body as Schema['OwnerChange']
      if (edit.collection !== params.collection || !ctx.scope) fail(422, 'INVALID_INPUT')
      const reason = clean(edit.reason, 500)
      const old = (await records(ctx)).find((r) => r.id === params.id) ?? fail(404, 'NOT_FOUND')
      if (old.etag !== ctx.match) fail(412, 'VERSION_CONFLICT')
      const patch = { ...ctx, body: edit.changes }
      let result: Reply | undefined
      switch (edit.collection) {
        case 'records':
        case 'contracts':
          result = await staff(ctx)
          break
        case 'tasks':
          await updateTask(patch)
          break
        case 'events':
          await updateEvent(patch)
          break
        case 'teams':
        case 'members':
          await directory({ ...patch, op: edit.collection === 'teams' ? 'editTeam' : 'updateAdminMember' })
          break
        default:
          fail(422, 'INVALID_INPUT')
      }
      const changed = (await records(ctx)).find((r) => r.id === params.id)
      // Tasks and events keep what changed, the same as when a member saves them.
      const kind = edit.collection === 'tasks' ? 'task' : edit.collection === 'events' ? 'event' : undefined
      const detail = kind && workModified(kind, old.value as object, changed?.value as object)
      await audit(ctx, 'modified', params.collection, params.id, 'allowed', reason, detail)
      await record(ctx, 'modified', { reason, collection: params.collection })
      return result ?? ok({ ...changed, collection: params.collection })
    }
    case 'getTenantData':
    case 'listTenantData': {
      const { id, collection } = params
      const named = (rows: Row[]) => rows.map((r) => ({ ...r, collection }) as Schema['OwnerRecord'])
      if (collection === 'audit') await openCompany(ctx)
      const data = id
        ? (named(await records(ctx)).find((r) => r.id === id) ?? fail(404, 'NOT_FOUND'))
        : collection === 'audit'
          ? await pageFrom(ctx, async (limit, offset) => named(await auditRows(ctx, limit, offset)))
          : page(ctx, named(await records(ctx)))
      await labelRecords(ctx, 'items' in data ? data.items : [data])
      await audit(ctx, id ? 'viewed' : 'listed', collection, id)
      await record(ctx, 'viewed', { collection })
      return ok(data)
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}
