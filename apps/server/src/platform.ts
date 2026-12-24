import { staff, staffRows } from './staff'
import { business, businessRows } from './business'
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
  tag,
  tenant,
} from './core'
import { members, profile, settings, zone } from './directory'
import { teams } from './team-order'
import { invitations } from './invite'
import { issueAccounts, reissue } from './managed'
import { ownerRows } from './work'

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
async function activity(ctx: Access) {
  const { from, to, scopeId } = ctx.query
  const { account_id: owner, last_tenant, last_scope } = ctx.auth
  if (from >= to) fail(422, 'INVALID_INPUT')
  if (!scopeId) {
    const { rows } = await ctx.db.query(
      `SELECT id,at,owner_id AS "ownerId",action,result,tenant_id AS "tenantId" FROM global_activity
   WHERE owner_id=$1 AND at>=($2::date::timestamp AT TIME ZONE 'UTC')
    AND at<($3::date::timestamp AT TIME ZONE 'UTC') ORDER BY at DESC,id`,
      [owner, from, to],
    )
    return ok(
      page(
        ctx,
        rows.map((r) => (r.tenantId ? r : { ...r, tenantId: undefined })),
      ),
    )
  }
  if (!last_tenant || scopeId !== last_scope || ctx.auth.scope_id) fail(403, 'FORBIDDEN')
  await bind(ctx, last_tenant, false)
  const { rows } = await ctx.db.query(
    `SELECT id,at,actor_id AS "ownerId",scope_id AS "scopeId",tenant_id AS "tenantId",result,
   CASE WHEN action IN ('accessStarted','accessEnded','listed','viewed','downloaded','tenantSuspended','tenantResumed')
        THEN action ELSE 'modified' END AS action,
   CASE WHEN action IN ('listed','viewed') THEN target_type END AS collection
   FROM audit WHERE tenant_id=$1 AND actor_type='owner' AND actor_id=$2 AND scope_id=$3
    AND at>=($4::date::timestamp AT TIME ZONE 'UTC') AND at<($5::date::timestamp AT TIME ZONE 'UTC')
   ORDER BY at DESC,id`,
    [last_tenant, owner, scopeId, from, to],
  )
  return ok(
    page(
      ctx,
      rows.map((r) => ({ ...r, collection: r.collection ?? undefined })),
    ),
  )
}
async function records(ctx: Access): Promise<Array<{ id: string; etag: string; value: unknown }>> {
  const { collection, id } = ctx.params
  const org = await tenant(ctx)
  if (org.state !== 'active') fail(403, 'FORBIDDEN')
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
    case 'audit': {
      const { rows } = await ctx.db.query(
        `SELECT id,tenant_id AS "tenantId",actor_type AS "actorType",actor_id AS "actorId",scope_id AS "scopeId",
     action,target_type AS "targetType",target_id AS "targetId",reason,result,request_id AS "requestId",at FROM audit
     WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY at DESC,id`,
        [ctx.tenant, id],
      )
      return rows.map((r) => ({
        id: r.id,
        etag: tag(1),
        value: Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)),
      }))
    }
    default:
      return ownerRows(ctx, collection, id)
  }
}

// Resolve only identifiers already visible on this page, in the selected
// company. Do not fetch other personnel fields or attach authors to tombstones.
async function labelRecords(ctx: Access, rows: Schema['OwnerRecord'][]) {
  const people = new Set<string>()
  const teamIds = new Set<string>()
  for (const row of rows) {
    if (row.collection === 'messages' && !row.value.deleted) people.add(row.value.senderId)
    if (row.collection === 'shifts') people.add(row.value.memberId)
    if (row.collection === 'teams' && row.value.parentId) teamIds.add(row.value.parentId)
    if (row.collection === 'projects') teamIds.add(row.value.teamId)
    if (row.collection === 'members' && row.value.status === 'suspended')
      for (const id of row.value.teamIds) teamIds.add(id)
  }
  if (people.size) {
    const result = await ctx.db.query<{ id: string; name: string }>(
      'SELECT id,display_name AS name FROM members WHERE tenant_id=$1 AND id=ANY($2::text[])',
      [ctx.tenant, [...people]],
    )
    const names = new Map(result.rows.map((item) => [item.id, item.name]))
    for (const row of rows) {
      if (row.collection === 'messages' && !row.value.deleted) row.senderName = names.get(row.value.senderId)
      if (row.collection === 'shifts') row.memberName = names.get(row.value.memberId)
    }
  }
  if (teamIds.size) {
    const result = await ctx.db.query<{ id: string; name: string }>(
      'SELECT id,name FROM teams WHERE tenant_id=$1 AND id=ANY($2::text[])',
      [ctx.tenant, [...teamIds]],
    )
    const names = new Map(result.rows.map((item) => [item.id, item.name]))
    for (const row of rows) {
      if (row.collection === 'teams' && row.value.parentId) row.parentName = names.get(row.value.parentId)
      if (row.collection === 'projects') row.teamName = names.get(row.value.teamId)
      if (row.collection === 'members' && row.value.status === 'suspended')
        row.previousTeams =
          row.value.teamIds
            .map((id) => names.get(id))
            .filter(Boolean)
            .join(' · ') || undefined
    }
  }
}

export async function platform(ctx: Access) {
  const { db, auth, params } = ctx
  switch (ctx.op) {
    case 'logoutOwner':
      await closeScope(ctx)
      await db.query("INSERT INTO global_activity(owner_id,action,result) VALUES ($1,'logout','allowed')", [
        auth.account_id,
      ])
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
      await db.query(
        "INSERT INTO global_activity(owner_id,action,result,tenant_id) VALUES ($1,'tenantCreated','allowed',$2)",
        [auth.account_id, id],
      )
      await audit(ctx, 'tenantCreated', 'tenant', id, 'allowed', reason)
      return ok({ ...(await tenant(ctx)), issued }, 201)
    }
    case 'selectTenant': {
      const { password, reason, tenantId } = ctx.body as Schema['ScopeInput']
      await verify(ctx, password)
      if (auth.scope_id) await closeScope(ctx)
      await bind(ctx, tenantId)
      ctx.scope = randomUUID()
      const row = await one(
        db,
        `UPDATE sessions SET scope_id=$2,tenant_id=$3,scope_reason=$4,scope_end=now()+interval '10 minutes',
    last_tenant=NULL,last_scope=NULL WHERE digest=$1
    RETURNING scope_id AS "scopeId",tenant_id AS "tenantId",account_id AS "ownerId",scope_end AS "expiresAt"`,
        [ctx.sid, ctx.scope, tenantId, clean(reason, 500)],
      )
      await audit(ctx, 'accessStarted', 'tenant', ctx.tenant, 'allowed', clean(reason, 500))
      return ok(row, 201)
    }
    case 'closeTenant':
      await closeScope(ctx)
      return empty
    case 'platformAudit':
      return activity(ctx)
    case 'changeTenant': {
      const { state, reason } = ctx.body as Schema['TenantState']
      const old = await tenant(ctx)
      check(ctx, old.version)
      if (old.state === 'provisioning' || state === old.state) fail(409, 'CONFLICT')
      await db.query('UPDATE tenants SET state=$1,version=version+1 WHERE id=$2', [state, ctx.tenant])
      await db.query("DELETE FROM sessions WHERE tenant_id=$1 AND surface='app'", [ctx.tenant])
      // Persist a wake-up in the same transaction as revocation. The socket layer
      // checks all sessions before sending anything, including on other workers.
      if (state === 'suspended')
        await emit(ctx, 'session.revoked', ctx.tenant, old.version + 1, { admins: true })
      await audit(
        ctx,
        state === 'suspended' ? 'tenantSuspended' : 'tenantResumed',
        'tenant',
        ctx.tenant,
        'allowed',
        clean(reason, 500),
      )
      return ok(await tenant(ctx))
    }
    case 'recoverTenant': {
      const reason = clean((ctx.body as Schema['Reason']).reason, 500)
      const company = await tenant(ctx)
      check(ctx, company.version)
      if (company.state !== 'active') fail(409, 'CONFLICT')
      const owner = (await members(ctx)).find((m) => m.owner) ?? fail(409, 'OWNER_REQUIRED')
      const issued = await reissue(ctx, owner)
      await db.query('UPDATE tenants SET version=version+1 WHERE id=$1', [ctx.tenant])
      await audit(ctx, 'recoverTenant', 'membership', owner.id, 'allowed', reason)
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
        case 'workPolicies':
        case 'leavePolicies':
        case 'approvalPolicies':
          result = await business(ctx)
          break
        case 'tasks':
          await updateTask(patch)
          break
        case 'events':
          await updateEvent(patch)
          break
        case 'teams':
        case 'members':
        case 'settings':
          await directory({
            ...patch,
            op:
              edit.collection === 'teams'
                ? 'editTeam'
                : edit.collection === 'members'
                  ? 'updateAdminMember'
                  : 'applySettings',
          })
          break
        default:
          fail(422, 'INVALID_INPUT')
      }
      const changed = (await records(ctx)).find((r) => r.id === params.id)
      await audit(ctx, 'modified', params.collection, params.id, 'allowed', reason)
      return result ?? ok({ ...changed, collection: params.collection })
    }
    case 'getTenantData':
    case 'listTenantData': {
      const { id, collection } = params
      const rows = (await records(ctx)).map((r) => ({ ...r, collection }) as Schema['OwnerRecord'])
      const data = id ? (rows.find((r) => r.id === id) ?? fail(404, 'NOT_FOUND')) : page(ctx, rows)
      await labelRecords(ctx, 'items' in data ? data.items : [data])
      await audit(ctx, id ? 'viewed' : 'listed', collection, id)
      return ok(data)
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}
