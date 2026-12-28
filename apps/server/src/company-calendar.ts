import type { Schema } from '@mingle/contracts'
import type { Access, Context } from './core'
import { audit, change, check, clean, emit, fail, tag } from './core'
import { EventAudience, eventVisibleTo } from './event-audience'
import { dayAfter, daysOff } from './holidays'
import { type EditorRow, LastEditor } from './last-editor'
import { workCreated, workModified } from './work-history'

type CompanyEvent = Schema['CompanyEvent']
type Kind = CompanyEvent['kind']

// Editing is checked only after resolving visibility. Admin role alone never grants access.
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
  audienceTeamIds: string[]
  timeZone: string
  createdBy: string
  version: number
  cancelledAt: Date | null
  cancelledBy: string | null
  updatedBy: EditorRow['updatedBy']
  updatedAt: EditorRow['updatedAt']
}

const range = (from: number, to: number) =>
  `($${from}::date IS NULL OR (e.ends_at > ($${from}::date::timestamp AT TIME ZONE t.time_zone)
     AND e.starts_at < ($${to}::date::timestamp AT TIME ZONE t.time_zone)))`

async function companyRows(
  ctx: Context,
  options: { id?: string; from?: string; to?: string; lock?: boolean; activeOnly?: boolean },
): Promise<CompanyEvent[]> {
  const { rows } = await ctx.db.query<Row>(
    `SELECT e.id,e.kind,e.title,e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.all_day AS "allDay",
            e.location,e.attendee_ids AS "attendeeIds",e.time_zone AS "timeZone",e.created_by AS "createdBy",
            e.version,e.cancelled_at AS "cancelledAt",e.cancelled_by AS "cancelledBy",
            ${LastEditor.projection('e')},
            ${EventAudience.projection}
       FROM company_events e JOIN tenants t ON t.id=e.tenant_id
      WHERE e.tenant_id=$1 AND ($2::text IS NULL OR e.id=$2) AND ${range(3, 4)}
        AND ${eventVisibleTo('$5')}
        ${options.activeOnly ? 'AND e.cancelled_at IS NULL' : ''}
      ORDER BY e.starts_at,e.id ${options.lock ? 'FOR UPDATE OF e' : ''}`,
    [ctx.tenant, options.id, options.from, options.to, ctx.member],
  )
  return rows.map(
    ({ cancelledAt, cancelledBy, updatedBy, updatedAt, location, startsAt, endsAt, ...row }) => ({
      ...row,
      ...(location ? { location } : {}),
      ...(cancelledAt && cancelledBy ? { cancelledAt: cancelledAt.toISOString(), cancelledBy } : {}),
      ...LastEditor.fields({ updatedBy, updatedAt }),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      etag: tag(row.version),
      editable: !cancelledAt && companyCalendarRules.edit(row, ctx.member, ctx.roles),
    }),
  )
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

// Team calendars retain the same direct-membership rule as the team workspace.
async function teamEvents(ctx: Context, teamIds: string[], from: string, to: string) {
  if (!teamIds.length) return []
  const allowed = await ctx.db.query(
    'SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=$2 AND team_id=ANY($3::text[])',
    [ctx.tenant, ctx.member, teamIds],
  )
  if (allowed.rowCount !== teamIds.length) fail(403, 'FORBIDDEN')
  const { rows } = await ctx.db.query<
    Omit<Schema['Event'], 'etag' | 'startsAt' | 'endsAt' | 'updatedBy' | 'updatedAt'> & {
      startsAt: Date
      endsAt: Date
      updatedBy: EditorRow['updatedBy']
      updatedAt: EditorRow['updatedAt']
    }
  >(
    `SELECT e.id,e.team_id AS "teamId",e.created_by AS "createdBy",e.title,e.version,
            e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.time_zone AS "timeZone",
            ${LastEditor.projection('e')}
       FROM events e JOIN tenants t ON t.id=e.tenant_id
      WHERE e.tenant_id=$1 AND e.team_id=ANY($2::text[]) AND ${range(3, 4)}
        AND NOT EXISTS (SELECT 1 FROM audit a WHERE a.tenant_id=e.tenant_id AND a.target_type='event'
              AND a.target_id=e.id AND a.action='cancelEvent' AND a.result='allowed')
      ORDER BY e.starts_at,e.id`,
    [ctx.tenant, teamIds, from, to],
  )
  return rows.map(({ updatedBy, updatedAt, ...row }) => ({
    type: 'team' as const,
    event: {
      ...row,
      ...LastEditor.fields({ updatedBy, updatedAt }),
      etag: tag(row.version),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
    },
  }))
}

export async function companyCalendar(ctx: Context): Promise<Schema['CompanyCalendar']> {
  const { from, to, teamIds, includeCancelled } = ctx.query
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000
  if (!Number.isFinite(span) || span <= 0 || span > 366 || from.startsWith('0000-'))
    fail(422, 'INVALID_INPUT')
  const teams = [...new Set(teamIds ? teamIds.split(',') : [])]
  const teamItems = await teamEvents(ctx, teams, from, to)
  const events = await companyRows(ctx, { from, to, activeOnly: includeCancelled !== 'true' })
  return {
    items: [
      ...events.map((event) => ({ type: 'company' as const, event })),
      ...teamItems,
      ...(await companyAbsences(ctx, from, to)),
    ],
    holidays: await daysOff(ctx, from, dayAfter(to, -1)),
  }
}

// One day for one person: company-wide events, the meetings they made or attend, and their teams' events.
export async function dayEvents(ctx: Context, from: string, to: string): Promise<Schema['HomeEvent'][]> {
  const { rows: teams } = await ctx.db.query<{ id: string; name: string }>(
    `SELECT t.id,t.name FROM teams t JOIN team_members m ON m.tenant_id=t.tenant_id AND m.team_id=t.id
      WHERE t.tenant_id=$1 AND m.member_id=$2`,
    [ctx.tenant, ctx.member],
  )
  const names = new Map(teams.map((team) => [team.id, team.name]))
  const own = await companyRows(ctx, { from, to, activeOnly: true })
  const shared = await teamEvents(ctx, [...names.keys()], from, to)
  const events: Schema['HomeEvent'][] = own
    .filter(
      (event) =>
        event.kind === 'company' || event.createdBy === ctx.member || event.attendeeIds.includes(ctx.member),
    )
    .map(({ id, title, startsAt, endsAt, allDay, location }) => ({
      id,
      type: 'company',
      title,
      startsAt,
      endsAt,
      allDay,
      ...(location ? { place: location } : {}),
    }))
  for (const { event } of shared) {
    const { id, teamId, title, startsAt, endsAt } = event
    events.push({
      id,
      type: 'team',
      teamId,
      title,
      startsAt,
      endsAt,
      allDay: false,
      place: names.get(teamId),
    })
  }
  return events.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
}

export async function getCompanyEvent(ctx: Context, id = ctx.params.id) {
  return (await companyRows(ctx, { id }))[0] ?? fail(404, 'NOT_FOUND')
}

type Input = Omit<Schema['CompanyEventInput'], 'kind'>
const timeFields = ['startsAt', 'endsAt', 'allDay', 'timeZone'] as const

async function validate(ctx: Context, input: Input, edited: Partial<Input> = input, invited: string[] = []) {
  const startsAt = new Date(input.startsAt)
  const endsAt = new Date(input.endsAt)
  if (!(startsAt < endsAt) || startsAt.getUTCFullYear() < 1 || endsAt.getUTCFullYear() > 9999)
    fail(422, 'INVALID_INPUT')
  if (input.timeZone.includes('\0')) fail(422, 'INVALID_INPUT')
  // Saved times stay valid after the company moves to another zone. Only new ones have to match it.
  if (timeFields.some((key) => edited[key] !== undefined)) {
    // Test both local midnights instead of assuming every day lasts 24 hours.
    const zone = await ctx.db.query(
      `SELECT 1 FROM tenants WHERE id=$1 AND time_zone=$2
         AND (NOT $3::boolean OR (
           ($4::timestamptz AT TIME ZONE time_zone)::time = TIME '00:00'
           AND ($5::timestamptz AT TIME ZONE time_zone)::time = TIME '00:00'))`,
      [ctx.tenant, input.timeZone, input.allDay ?? false, startsAt, endsAt],
    )
    if (!zone.rowCount) fail(422, 'INVALID_INPUT')
  }
  const attendees = [...new Set(input.attendeeIds ?? [])]
  if (attendees.length) {
    // Someone suspended after the invitation stays on the event. Only new attendees have to be active.
    const found = await ctx.db.query(
      "SELECT 1 FROM members WHERE tenant_id=$1 AND id=ANY($2::text[]) AND (status='active' OR id=ANY($3::text[]))",
      [ctx.tenant, attendees, invited],
    )
    if (found.rowCount !== attendees.length) fail(422, 'INVALID_INPUT')
  }
  return {
    startsAt,
    endsAt,
    title: clean(input.title),
    location: input.location?.trim() ? clean(input.location) : null,
    attendees,
  }
}

export async function createCompanyEvent(ctx: Context) {
  const input = ctx.body as Schema['CompanyEventInput']
  if (!companyCalendarRules.create(input.kind, ctx.roles)) fail(403, 'FORBIDDEN')
  const audience = await EventAudience.select(ctx, input.audienceTeamIds)
  const event = await validate(ctx, input)
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO company_events (tenant_id,kind,title,starts_at,ends_at,all_day,location,attendee_ids,time_zone,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [
      ctx.tenant,
      input.kind,
      event.title,
      event.startsAt,
      event.endsAt,
      input.allDay ?? false,
      event.location,
      event.attendees,
      input.timeZone,
      ctx.member,
    ],
  )
  const { id } = rows[0]
  await audience.save(ctx, id)
  await emit(ctx, 'calendar.changed', 'schedule', Date.now(), { company: true })
  const saved = await getCompanyEvent(ctx, id)
  if (input.kind === 'company') await change(ctx as Access, 'calendar', 'created', 1, id)
  else
    await audit(ctx as Access, 'created', 'calendar', id, 'allowed', undefined, workCreated('meeting', saved))
  return saved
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
      `UPDATE company_events SET cancelled_at=clock_timestamp(),cancelled_by=$3,${LastEditor.save('$4')}
        WHERE tenant_id=$1 AND id=$2`,
      [ctx.tenant, id, ctx.member, LastEditor.id(ctx)],
    )
    if (current.kind === 'company') await change(ctx as Access, 'calendar', 'revoked', version, id)
    else await audit(ctx as Access, 'cancelled', 'calendar', id)
  } else {
    const patch = ctx.body as Schema['CompanyEventPatch']
    const next = await validate(ctx, { ...current, ...patch }, patch, current.attendeeIds)
    if (patch.audienceTeamIds) {
      const audience = await EventAudience.select(ctx, patch.audienceTeamIds)
      await audience.save(ctx, id)
    }
    await ctx.db.query(
      `UPDATE company_events SET title=$3,starts_at=coalesce($4,starts_at),ends_at=coalesce($5,ends_at),
         all_day=coalesce($6,all_day),location=$7,attendee_ids=$8,time_zone=coalesce($9,time_zone),
         ${LastEditor.save('$10')}
        WHERE tenant_id=$1 AND id=$2`,
      [
        ctx.tenant,
        id,
        next.title,
        patch.startsAt ? next.startsAt : undefined,
        patch.endsAt ? next.endsAt : undefined,
        patch.allDay,
        next.location,
        next.attendees,
        patch.timeZone,
        LastEditor.id(ctx),
      ],
    )
    if (current.kind === 'company') await change(ctx as Access, 'calendar', 'updated', version, id)
    else {
      // Built from the saved values: a new audience may already hide the row from its editor.
      const detail = workModified('meeting', current, {
        ...current,
        ...patch,
        title: next.title,
        location: next.location,
        startsAt: next.startsAt.toISOString(),
        endsAt: next.endsAt.toISOString(),
        attendeeIds: next.attendees,
      })
      if (detail) await audit(ctx as Access, 'modified', 'calendar', id, 'allowed', undefined, detail)
    }
  }
  await emit(ctx, 'calendar.changed', 'schedule', Date.now(), { company: true })
  // The locked row was visible before the edit. A new audience can legitimately
  // exclude the editor. Commit the change without returning restricted details.
  return (await companyRows(ctx, { id }))[0]
}
