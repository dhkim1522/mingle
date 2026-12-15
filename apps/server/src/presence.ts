import type { Schema } from '@mingle/contracts'
import { type Access, clean, emit, ok } from './core'

type State = Schema['PresenceState']
type Choice = 'busy' | 'away'

// Everything that decides one member's status at the time of the request.
// Leave types, reasons and periods never enter this structure.
export type PresenceFacts = {
  working: boolean
  off: boolean
  leave: boolean
  meeting: boolean
  choice: Choice | null
  message: string | null
  until: Date | null
}

// Returns the members (of `memberIds`) who are in an ongoing out-of-office
// event or meeting on the company calendar right now. The company calendar
// supplies its own source through `presences(ctx, ids, { meetings })`; until
// then nobody is in a meeting.
export type MeetingSource = (ctx: Access, memberIds: string[]) => Promise<Set<string>>
export const noMeetings: MeetingSource = async () => new Set()

// Approved leave always wins so that a forgotten "busy" does not hide it.
// A member's own choice comes next, then the calendar and attendance.
export function automatic(facts: PresenceFacts): State | undefined {
  if (facts.leave) return 'leave'
  if (facts.meeting) return 'meeting'
  if (facts.working) return 'working'
  // No clock-in yet today: show nothing rather than imply the member left.
  if (facts.off) return 'off'
}
export function resolvePresence(facts: PresenceFacts): Schema['Presence'] {
  const state = facts.leave ? 'leave' : (facts.choice ?? automatic(facts))
  return {
    ...(state ? { state } : {}),
    ...(facts.message ? { message: facts.message } : {}),
    ...(facts.until && (facts.choice || facts.message) ? { until: facts.until.toISOString() } : {}),
  }
}

// One query for the whole directory. Row level security and the explicit
// tenant filter keep other companies' shifts, leave and choices out.
async function facts(ctx: Access, memberIds: string[], meetings: MeetingSource) {
  if (!memberIds.length) return new Map<string, PresenceFacts>()
  const { rows } = await ctx.db.query<Omit<PresenceFacts, 'meeting'> & { id: string }>(
    `SELECT m.id,
       EXISTS(SELECT 1 FROM staff_shifts s WHERE s.tenant_id=m.tenant_id AND s.member_id=m.id
         AND s.effective_end IS NULL AND s.effective_start<=now()) AS working,
       EXISTS(SELECT 1 FROM staff_shifts s WHERE s.tenant_id=m.tenant_id AND s.member_id=m.id
         AND s.effective_end<=now()
         AND s.effective_end>=(date_trunc('day',now() AT TIME ZONE t.time_zone) AT TIME ZONE t.time_zone)) AS off,
       EXISTS(SELECT 1 FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
         WHERE l.tenant_id=m.tenant_id AND l.member_id=m.id AND a.state='approved' AND l.cancelled_at IS NULL
         AND l.starts_at<=now() AND l.ends_at>now()) AS leave,
       p.choice,p.message,p.until
     FROM members m JOIN tenants t ON t.id=m.tenant_id
     LEFT JOIN member_presence p ON p.tenant_id=m.tenant_id AND p.member_id=m.id
       AND (p.until IS NULL OR p.until>now())
     WHERE m.tenant_id=$1 AND m.id=ANY($2::text[]) AND m.status='active'`,
    [ctx.tenant, memberIds],
  )
  const busy = await meetings(ctx, memberIds)
  return new Map(rows.map(({ id, ...row }) => [id, { ...row, meeting: busy.has(id) }]))
}

export async function presences(
  ctx: Access,
  memberIds: string[],
  { meetings = noMeetings }: { meetings?: MeetingSource } = {},
) {
  const all = await facts(ctx, memberIds, meetings)
  return new Map([...all].map(([id, value]) => [id, resolvePresence(value)]))
}

export async function myPresence(ctx: Access, options?: { meetings?: MeetingSource }) {
  const mine =
    (await facts(ctx, [ctx.member], options?.meetings ?? noMeetings)).get(ctx.member) ??
    ({
      working: false,
      off: false,
      leave: false,
      meeting: false,
      choice: null,
      message: null,
      until: null,
    } as const)
  const auto = automatic(mine)
  const result: Schema['MyPresence'] = {
    presence: resolvePresence(mine),
    ...(auto ? { auto } : {}),
    choice: mine.choice,
    message: mine.message,
    until: mine.until && (mine.choice || mine.message) ? mine.until.toISOString() : null,
  }
  return result
}

export async function setPresence(ctx: Access) {
  const input = ctx.body as Schema['PresenceInput']
  const message = input.message?.trim() ? clean(input.message, 60) : null
  const choice = input.choice ?? null
  if (!choice && !message)
    await ctx.db.query('DELETE FROM member_presence WHERE tenant_id=$1 AND member_id=$2', [
      ctx.tenant,
      ctx.member,
    ])
  else
    await ctx.db.query(
      `INSERT INTO member_presence(tenant_id,member_id,choice,message,until,updated_at)
       SELECT t.id,$2,$3,$4,CASE $5::text
         WHEN '30m' THEN now()+interval '30 minutes'
         WHEN '1h' THEN now()+interval '1 hour'
         WHEN 'today' THEN (date_trunc('day',now() AT TIME ZONE t.time_zone)+interval '1 day') AT TIME ZONE t.time_zone
         END,clock_timestamp()
       FROM tenants t WHERE t.id=$1
       ON CONFLICT (tenant_id,member_id) DO UPDATE SET choice=excluded.choice,message=excluded.message,
         until=excluded.until,updated_at=excluded.updated_at`,
      [ctx.tenant, ctx.member, choice, message, input.keep],
    )
  await presenceChanged(ctx, ctx.member)
  return ok(await myPresence(ctx))
}

// Colleagues in the same company refetch the directory. The frame carries
// only the member ID, never the state or the message.
export function presenceChanged(ctx: Access, memberId: string) {
  return emit(ctx, 'presence.changed', memberId, 1, { everyone: true })
}
