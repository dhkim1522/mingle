import type { Schema } from '@mingle/contracts'
import { type Access, clean, emit, fail, ok } from './core'
import { eventVisibleTo } from './event-audience'
import { missedShift } from './missed-shift'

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
  // On duty from clock-in to clock-out, whatever the calendar or "busy" says.
  const onDuty = facts.working && !facts.leave && facts.choice !== 'away'
  return {
    ...(state ? { state } : {}),
    ...(onDuty ? { onDuty } : {}),
    ...(facts.message ? { message: facts.message } : {}),
    ...(facts.until && (facts.choice || facts.message) ? { until: facts.until.toISOString() } : {}),
  }
}

// One query for the whole directory, so the member list at sign-in costs a
// single round trip. Row level security and the explicit tenant filter keep
// other companies' shifts, leave, meetings and choices out.
async function facts(ctx: Access, memberIds: string[]) {
  if (!memberIds.length) return new Map<string, PresenceFacts>()
  const { rows } = await ctx.db.query<PresenceFacts & { id: string }>(
    `WITH meeting_members AS MATERIALIZED (
       -- One scan of ongoing meetings for this page. Attendance alone grants
       -- no access: both the reader and the participant must see the event.
       SELECT DISTINCT p.member_id
       FROM company_events e
       CROSS JOIN LATERAL unnest(array_prepend(e.created_by,e.attendee_ids)) AS p(member_id)
       WHERE e.tenant_id=$1 AND e.kind='meeting' AND e.cancelled_at IS NULL
         AND e.starts_at<=now() AND e.ends_at>now() AND ${eventVisibleTo('$3')}
         AND p.member_id=ANY($2::text[]) AND (p.member_id=$3 OR ${eventVisibleTo('p.member_id')})
     )
     SELECT m.id,
       EXISTS(SELECT 1 FROM staff_shifts s WHERE s.tenant_id=m.tenant_id AND s.member_id=m.id
         AND s.effective_end IS NULL AND s.effective_start<=now() AND (s.auto_end IS NULL OR s.auto_end>now()) AND NOT ${missedShift('s')}) AS working,
       EXISTS(SELECT 1 FROM staff_shifts s WHERE s.tenant_id=m.tenant_id AND s.member_id=m.id
         AND coalesce(s.effective_end,s.auto_end)<=now()
         AND coalesce(s.effective_end,s.auto_end)>=(date_trunc('day',now() AT TIME ZONE t.time_zone) AT TIME ZONE t.time_zone)) AS off,
       EXISTS(SELECT 1 FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
         WHERE l.tenant_id=m.tenant_id AND l.member_id=m.id AND a.state='approved' AND l.cancelled_at IS NULL
         AND l.starts_at<=now() AND l.ends_at>now()) AS leave,
       mm.member_id IS NOT NULL AS meeting,
       p.choice,p.message,p.until
     FROM members m JOIN tenants t ON t.id=m.tenant_id
     LEFT JOIN meeting_members mm ON mm.member_id=m.id
     LEFT JOIN member_presence p ON p.tenant_id=m.tenant_id AND p.member_id=m.id
       AND (p.until IS NULL OR p.until>now())
     WHERE m.tenant_id=$1 AND m.id=ANY($2::text[]) AND m.status='active'`,
    [ctx.tenant, memberIds, ctx.member],
  )
  return new Map(rows.map(({ id, ...row }) => [id, row]))
}

export async function presences(ctx: Access, memberIds: string[]) {
  const all = await facts(ctx, memberIds)
  return new Map([...all].map(([id, value]) => [id, resolvePresence(value)]))
}

export async function myPresence(ctx: Access) {
  const mine =
    (await facts(ctx, [ctx.member])).get(ctx.member) ??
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
  else if (input.keep === 'unchanged') {
    // Do not revive an expired choice when the editor was left open.
    const result = await ctx.db.query(
      `UPDATE member_presence SET choice=$3,message=$4,updated_at=clock_timestamp()
        WHERE tenant_id=$1 AND member_id=$2 AND (until IS NULL OR until>clock_timestamp())`,
      [ctx.tenant, ctx.member, choice, message],
    )
    if (!result.rowCount) fail(409, 'PRESENCE_EXPIRED')
  } else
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

// Colleagues in the same company read this member again, or the directory when many changed at once.
// The frame carries only the member ID, never the state or the message.
export function presenceChanged(ctx: Access, memberId: string) {
  return emit(ctx, 'presence.changed', memberId, 1, { everyone: true })
}
