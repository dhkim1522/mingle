import type { Schema } from '@mingle/contracts'
import { absences } from './business'
import type { Access } from './core'
import { audit, type Context, check, emit, fail, tag } from './core'
import { type EditorRow, LastEditor } from './last-editor'
import { workCreated, workModified } from './work-history'
import { listTasks, nonblank, teamAccess } from './work-team'

type EventRow = Omit<
  Schema['Event'],
  'etag' | 'startsAt' | 'endsAt' | 'cancelledBy' | 'cancelledAt' | 'updatedBy' | 'updatedAt'
> & {
  startsAt: Date
  endsAt: Date
  cancelledBy: string | null
  cancelledAt: Date | null
  updatedBy: EditorRow['updatedBy']
  updatedAt: EditorRow['updatedAt']
}

async function eventRows(
  ctx: Context,
  options: {
    teamId?: string
    id?: string
    range?: { from: string; to: string }
    owner?: boolean
    lock?: boolean
  },
) {
  const { teamId, id, range, owner = false, lock = false } = options
  // Each boundary is a local midnight. A daylight-saving change may make these days shorter or longer.
  const { rows } = await ctx.db.query<EventRow>(
    `SELECT e.id,e.team_id AS "teamId",e.created_by AS "createdBy",e.title,e.version,
            e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.time_zone AS "timeZone",a.at AS "cancelledAt",a.actor_id AS "cancelledBy",
            ${LastEditor.projection('e')}
       FROM events e JOIN tenants t ON e.tenant_id=t.id
       LEFT JOIN audit a ON a.tenant_id=e.tenant_id AND a.target_type='event' AND a.target_id=e.id
         AND a.action='cancelEvent' AND a.result='allowed'
      WHERE e.tenant_id=$1 AND ($2::boolean OR EXISTS (SELECT 1 FROM team_members tm
              WHERE tm.tenant_id=e.tenant_id AND tm.team_id=e.team_id AND tm.member_id=$3))
        AND ($4::text IS NULL OR e.team_id=$4) AND ($5::text IS NULL OR e.id=$5)
        AND ($6::date IS NULL OR (e.ends_at > ($6::date::timestamp AT TIME ZONE t.time_zone)
              AND e.starts_at < ($7::date::timestamp AT TIME ZONE t.time_zone)))
        AND ($8::text IS NULL OR e.created_by=$8)
      ORDER BY e.starts_at,e.id ${lock ? 'FOR UPDATE OF e' : ''}`,
    [
      ctx.tenant,
      owner,
      owner ? null : ctx.member,
      teamId,
      id,
      range?.from,
      range?.to,
      owner ? ctx.query.memberId : null,
    ],
  )
  return rows.map(({ cancelledAt, cancelledBy, updatedBy, updatedAt, ...row }): Schema['Event'] => ({
    ...row,
    ...(cancelledAt && cancelledBy ? { cancelledAt: cancelledAt.toISOString(), cancelledBy } : {}),
    ...LastEditor.fields({ updatedBy, updatedAt }),
    etag: tag(row.version),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
  }))
}

export async function calendar(ctx: Context) {
  const { from, to } = ctx.query
  if (from >= to) fail(422, 'INVALID_INPUT')
  const range = { from, to }
  const tasks = await listTasks(ctx, range)
  const events = await eventRows(ctx, { teamId: ctx.params.id, range })
  const items: Schema['CalendarItem'][] = [
    ...tasks.map((task) => ({ type: 'task' as const, task })),
    ...events
      .filter((event) => !event.cancelledAt || ctx.query.includeCancelled === 'true')
      .map((event) => ({ type: 'event' as const, event })),
  ]
  // People may be unavailable even when a project has no matching tasks.
  items.push(...(await absences(ctx as Access, ctx.params.id, from, to)))
  return items
}

export async function getEvent(ctx: Context, id = ctx.params.id) {
  return (await eventRows(ctx, { id, owner: ctx.op === 'modifyTenantData' }))[0] ?? fail(404, 'NOT_FOUND')
}

async function validateEvent(ctx: Context, input: Schema['EventInput']) {
  const start = Date.parse(input.startsAt)
  const end = Date.parse(input.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) fail(422, 'INVALID_INPUT')
  const zone = await ctx.db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [input.timeZone])
  if (!zone.rowCount) fail(422, 'INVALID_INPUT')
  return nonblank(input.title)
}

export async function createEvent(ctx: Context) {
  const teamId = ctx.params.id
  const input = ctx.body as Schema['EventInput']
  await teamAccess(ctx, teamId)
  const title = await validateEvent(ctx, input)
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO events (tenant_id,team_id,created_by,title,starts_at,ends_at,time_zone)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [ctx.tenant, teamId, ctx.member, title, input.startsAt, input.endsAt, input.timeZone],
  )
  const { id } = rows[0]
  await emit(ctx, 'calendar.changed', id, 1, { teamId })
  const event = await getEvent(ctx, id)
  await audit(ctx as Access, 'created', 'event', id, 'allowed', undefined, workCreated('event', event))
  return event
}

export async function updateEvent(ctx: Context) {
  const { id } = ctx.params
  const current =
    (await eventRows(ctx, { id, lock: true, owner: ctx.op === 'modifyTenantData' }))[0] ??
    fail(404, 'NOT_FOUND')
  const { teamId } = current
  if (ctx.op !== 'modifyTenantData') await teamAccess(ctx, teamId)
  if (
    ctx.op !== 'modifyTenantData' &&
    current.createdBy !== ctx.member &&
    !ctx.roles.leadTeamIds.includes(teamId)
  )
    fail(403, 'FORBIDDEN')
  check(ctx, current.version)
  if (current.cancelledAt) fail(409, 'EVENT_CANCELLED')
  if (ctx.op === 'cancelEvent') {
    await ctx.db.query(`UPDATE events SET ${LastEditor.save('$3')} WHERE tenant_id=$1 AND id=$2`, [
      ctx.tenant,
      id,
      LastEditor.id(ctx),
    ])
    await audit(ctx as Access, 'cancelEvent', 'event', id)
    await emit(ctx, 'calendar.changed', id, current.version + 1, { teamId })
    return getEvent(ctx, id)
  }
  const input = ctx.body as Schema['EventPatch']
  const title = await validateEvent(ctx, { ...current, ...input })
  await ctx.db.query(
    `UPDATE events SET title=$3,starts_at=coalesce($4,starts_at),ends_at=coalesce($5,ends_at),
       time_zone=coalesce($6,time_zone),${LastEditor.save('$7')} WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, id, title, input.startsAt, input.endsAt, input.timeZone, LastEditor.id(ctx)],
  )
  await emit(ctx, 'calendar.changed', id, current.version + 1, { teamId })
  const event = await getEvent(ctx, id)
  const detail = workModified('event', current, event)
  // The operator's edit is recorded by the platform route, together with its reason.
  if (detail && ctx.op !== 'modifyTenantData')
    await audit(ctx as Access, 'modified', 'event', id, 'allowed', undefined, detail)
  return event
}

export async function ownerEvents(ctx: Context, id?: string) {
  const events = await eventRows(ctx, { owner: true, teamId: ctx.query.teamId, id })
  return events.map((value) => ({ id: value.id, etag: value.etag, value }))
}
