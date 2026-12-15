import type { Schema } from '@mingle/contracts'
import type { Access, Context } from './core'
import { change, check, emit, fail, tag } from './core'
import { nonblank } from './work-team'

type CompanyEvent = Schema['CompanyEvent']
type Kind = CompanyEvent['kind']

// Who may do what in the company calendar. Keep every permission decision here
// so that the policy can change in one place.
// - 외근·미팅 (meeting): any active member creates; the author or a company admin edits and cancels.
// - 회사 행사 (company): only company admins create, edit and cancel.
export const companyCalendarRules = {
  create: (kind: Kind, roles: Schema['Roles']) => kind === 'meeting' || roles.admin === true,
  edit: (event: Pick<CompanyEvent, 'kind' | 'createdBy'>, member: string, roles: Schema['Roles']) =>
    roles.admin === true || (event.kind === 'meeting' && event.createdBy === member),
}

type Row = {
  id: string
  kind: Kind
  title: string
  startsAt: Date
  endsAt: Date
  allDay: boolean
  location: string | null
  attendeeIds: string[]
  timeZone: string
  createdBy: string
  version: number
  cancelledAt: Date | null
  cancelledBy: string | null
}

const range = (from: number, to: number) =>
  `($${from}::date IS NULL OR (e.ends_at > ($${from}::date::timestamp AT TIME ZONE t.time_zone)
     AND e.starts_at < ($${to}::date::timestamp AT TIME ZONE t.time_zone)))`

async function companyRows(
  ctx: Context,
  options: { id?: string; from?: string; to?: string; lock?: boolean },
): Promise<CompanyEvent[]> {
  const { rows } = await ctx.db.query<Row>(
    `SELECT e.id,e.kind,e.title,e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.all_day AS "allDay",
            e.location,e.attendee_ids AS "attendeeIds",e.time_zone AS "timeZone",e.created_by AS "createdBy",
            e.version,e.cancelled_at AS "cancelledAt",e.cancelled_by AS "cancelledBy"
       FROM company_events e JOIN tenants t ON t.id=e.tenant_id
      WHERE e.tenant_id=$1 AND ($2::text IS NULL OR e.id=$2) AND ${range(3, 4)}
      ORDER BY e.starts_at,e.id ${options.lock ? 'FOR UPDATE OF e' : ''}`,
    [ctx.tenant, options.id, options.from, options.to],
  )
  return rows.map(({ cancelledAt, cancelledBy, location, startsAt, endsAt, ...row }) => ({
    ...row,
    ...(location ? { location } : {}),
    ...(cancelledAt && cancelledBy ? { cancelledAt: cancelledAt.toISOString(), cancelledBy } : {}),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    etag: tag(row.version),
    editable: !cancelledAt && companyCalendarRules.edit(row, ctx.member, ctx.roles),
  }))
}

// Every active member's approved absence. Only the name and period leave the server:
// never the leave type, reason or request identifiers.
async function companyAbsences(ctx: Context, from: string, to: string) {
  const { rows } = await ctx.db.query<{ memberId: string; name: string; starts: Date; ends: Date }>(
    `SELECT m.id AS "memberId",m.display_name AS name,l.starts_at AS starts,l.ends_at AS ends
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
       JOIN members m ON m.tenant_id=l.tenant_id AND m.id=l.member_id
       JOIN tenants t ON t.id=m.tenant_id
      WHERE l.tenant_id=$1 AND a.state='approved' AND l.cancelled_at IS NULL AND m.status='active'
        AND l.ends_at>($2::date::timestamp AT TIME ZONE t.time_zone)
        AND l.starts_at<($3::date::timestamp AT TIME ZONE t.time_zone)
      ORDER BY l.starts_at,l.id`,
    [ctx.tenant, from, to],
  )
  return rows.map((row): Schema['CompanyCalendarItem'] => ({
    type: 'absence',
    memberId: row.memberId,
    name: row.name,
    startsAt: row.starts.toISOString(),
    endsAt: row.ends.toISOString(),
  }))
}

// Teams the member belongs to and every parent organization above them (본부).
export async function calendarTeams(ctx: Context) {
  const { rows } = await ctx.db.query<{ id: string }>(
    `WITH RECURSIVE up AS (
       SELECT t.id,t.parent_id FROM teams t JOIN team_members tm ON tm.tenant_id=t.tenant_id AND tm.team_id=t.id
        WHERE t.tenant_id=$1 AND tm.member_id=$2
       UNION
       SELECT p.id,p.parent_id FROM teams p JOIN up ON p.id=up.parent_id WHERE p.tenant_id=$1)
     SELECT id FROM up`,
    [ctx.tenant, ctx.member],
  )
  return new Set(rows.map((row) => row.id))
}

async function teamEvents(ctx: Context, teamIds: string[], from: string, to: string) {
  if (!teamIds.length) return []
  const allowed = await calendarTeams(ctx)
  // Reject the whole request: other teams' events must never be mixed into the answer.
  if (teamIds.some((id) => !allowed.has(id))) fail(403, 'FORBIDDEN')
  const { rows } = await ctx.db.query<
    Omit<Schema['Event'], 'etag' | 'startsAt' | 'endsAt'> & { startsAt: Date; endsAt: Date }
  >(
    `SELECT e.id,e.team_id AS "teamId",e.created_by AS "createdBy",e.title,e.version,
            e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.time_zone AS "timeZone"
       FROM events e JOIN tenants t ON t.id=e.tenant_id
      WHERE e.tenant_id=$1 AND e.team_id=ANY($2::text[]) AND ${range(3, 4)}
        AND NOT EXISTS (SELECT 1 FROM audit a WHERE a.tenant_id=e.tenant_id AND a.target_type='event'
              AND a.target_id=e.id AND a.action='cancelEvent' AND a.result='allowed')
      ORDER BY e.starts_at,e.id`,
    [ctx.tenant, teamIds, from, to],
  )
  return rows.map((row): Schema['CompanyCalendarItem'] => ({
    type: 'team',
    event: {
      ...row,
      etag: tag(row.version),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
    },
  }))
}

export async function companyCalendar(ctx: Context): Promise<Schema['CompanyCalendar']> {
  const { from, to, teamIds, includeCancelled } = ctx.query
  if (from >= to) fail(422, 'INVALID_INPUT')
  const teams = [...new Set(teamIds ? teamIds.split(',') : [])]
  const events = await companyRows(ctx, { from, to })
  return {
    items: [
      ...events
        .filter((event) => !event.cancelledAt || includeCancelled === 'true')
        .map((event) => ({ type: 'company' as const, event })),
      ...(await teamEvents(ctx, teams, from, to)),
      ...(await companyAbsences(ctx, from, to)),
    ],
  }
}

export async function getCompanyEvent(ctx: Context, id = ctx.params.id) {
  return (await companyRows(ctx, { id }))[0] ?? fail(404, 'NOT_FOUND')
}

type Input = Omit<Schema['CompanyEventInput'], 'kind'>
async function validate(ctx: Context, input: Input) {
  const start = Date.parse(input.startsAt)
  const end = Date.parse(input.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) fail(422, 'INVALID_INPUT')
  const zone = await ctx.db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [input.timeZone])
  if (!zone.rowCount) fail(422, 'INVALID_INPUT')
  const attendees = [...new Set(input.attendeeIds ?? [])]
  if (attendees.length) {
    const found = await ctx.db.query(
      "SELECT 1 FROM members WHERE tenant_id=$1 AND id=ANY($2::text[]) AND status='active'",
      [ctx.tenant, attendees],
    )
    if (found.rowCount !== attendees.length) fail(422, 'INVALID_INPUT')
  }
  return {
    title: nonblank(input.title),
    location: input.location?.trim() || null,
    attendees,
  }
}

export async function createCompanyEvent(ctx: Context) {
  const input = ctx.body as Schema['CompanyEventInput']
  if (!companyCalendarRules.create(input.kind, ctx.roles)) fail(403, 'FORBIDDEN')
  const { title, location, attendees } = await validate(ctx, input)
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO company_events (tenant_id,kind,title,starts_at,ends_at,all_day,location,attendee_ids,time_zone,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [
      ctx.tenant,
      input.kind,
      title,
      input.startsAt,
      input.endsAt,
      input.allDay ?? false,
      location,
      attendees,
      input.timeZone,
      ctx.member,
    ],
  )
  const { id } = rows[0]
  if (input.kind === 'company') await change(ctx as Access, 'calendar', 'created', 1, id)
  await emit(ctx, 'calendar.changed', id, 1, { company: true })
  return getCompanyEvent(ctx, id)
}

export async function updateCompanyEvent(ctx: Context) {
  const { id } = ctx.params
  const current = (await companyRows(ctx, { id, lock: true }))[0] ?? fail(404, 'NOT_FOUND')
  if (!companyCalendarRules.edit(current, ctx.member, ctx.roles)) fail(403, 'FORBIDDEN')
  check(ctx, current.version)
  if (current.cancelledAt) fail(409, 'EVENT_CANCELLED')
  const version = current.version + 1
  if (ctx.op === 'cancelCompanyEvent') {
    await ctx.db.query(
      `UPDATE company_events SET cancelled_at=clock_timestamp(),cancelled_by=$3,version=version+1
        WHERE tenant_id=$1 AND id=$2`,
      [ctx.tenant, id, ctx.member],
    )
    if (current.kind === 'company') await change(ctx as Access, 'calendar', 'revoked', version, id)
  } else {
    const patch = ctx.body as Schema['CompanyEventPatch']
    const next = await validate(ctx, { ...current, ...patch })
    await ctx.db.query(
      `UPDATE company_events SET title=$3,starts_at=coalesce($4,starts_at),ends_at=coalesce($5,ends_at),
         all_day=coalesce($6,all_day),location=$7,attendee_ids=$8,time_zone=coalesce($9,time_zone),version=version+1
        WHERE tenant_id=$1 AND id=$2`,
      [
        ctx.tenant,
        id,
        next.title,
        patch.startsAt,
        patch.endsAt,
        patch.allDay,
        next.location,
        next.attendees,
        patch.timeZone,
      ],
    )
    if (current.kind === 'company') await change(ctx as Access, 'calendar', 'updated', version, id)
  }
  await emit(ctx, 'calendar.changed', id, version, { company: true })
  return getCompanyEvent(ctx, id)
}

// For member status integration: the 외근·미팅 a member is in right now, as author or attendee.
export async function currentMeeting(ctx: Context, memberId: string) {
  const { rows } = await ctx.db.query<{ id: string; title: string; endsAt: Date }>(
    `SELECT id,title,ends_at AS "endsAt" FROM company_events
      WHERE tenant_id=$1 AND kind='meeting' AND cancelled_at IS NULL
        AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp()
        AND (created_by=$2 OR $2=ANY(attendee_ids))
      ORDER BY starts_at DESC,id LIMIT 1`,
    [ctx.tenant, memberId],
  )
  const row = rows[0]
  return row ? { id: row.id, title: row.title, endsAt: row.endsAt.toISOString() } : undefined
}

// Member status: everyone in `memberIds` who is in an ongoing 외근·미팅 right now,
// as author or attendee. Company events (회사 행사) do not change anyone's status.
export async function meetingMembers(ctx: Access, memberIds: string[]) {
  if (!memberIds.length) return new Set<string>()
  const { rows } = await ctx.db.query<{ id: string }>(
    `SELECT DISTINCT m.id FROM unnest($2::text[]) AS m(id)
      WHERE EXISTS (SELECT 1 FROM company_events e
        WHERE e.tenant_id=$1 AND e.kind='meeting' AND e.cancelled_at IS NULL
          AND e.starts_at<=clock_timestamp() AND e.ends_at>clock_timestamp()
          AND (e.created_by=m.id OR m.id=ANY(e.attendee_ids)))`,
    [ctx.tenant, memberIds],
  )
  return new Set(rows.map((r) => r.id))
}
