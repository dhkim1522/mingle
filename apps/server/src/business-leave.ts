import { isDeepStrictEqual } from 'node:util'
import type { Schema } from '@mingle/contracts'
import {
  addDays,
  debit,
  debitCalculation,
  type Ledger,
  ledger,
  leaveTypeNameSql,
  type Portion,
  periodFor,
  release,
  reserve,
  reverseDebits,
  samePeriod,
} from './business-ledger'
import { scheduleMinutes, workRules } from './business-policy'
import { editable, getApproval } from './business-documents'
import { daysOff } from './holidays'
import { type Access, audit, clean, emit, fail, ok, one, tag } from './core'
import { presenceChanged } from './presence'

type Period = Schema['LeavePeriod']
type Leave = Schema['Leave']
type LeaveRow = { value: Leave & { leaveTypeName: string }; version: number }
type StoredRequest = {
  id: string
  member_id: string
  work_version: number
  leave_version: number
  minutes: number
  portions: Portion[]
  allow_overlap: boolean
  replaces_id: string | null
}

// Read the original working days, never a recalculation under a newer policy.
// Older non-deducting requests have no snapshot and intentionally return no duration.
const durationSql = (request: string) => `(SELECT CASE WHEN count(*)>0 THEN
  jsonb_build_object('days',count(*),'minutes',sum((slot->>'minutes')::int)) END
  FROM jsonb_array_elements(${request}.portions) AS part
  CROSS JOIN LATERAL jsonb_array_elements(part->'days') AS slot)`
export const leaveDurationSql = durationSql('l')

/** The approved leave a change starts from, for whoever may read the change. Its own reason stays out. */
export const replacedLeaveSql = `(SELECT jsonb_build_object('id',o.id,'duration',${durationSql('o')},'minutesToDebit',o.minutes,
  'cancelled',CASE WHEN o.cancelled_at IS NOT NULL THEN true END,
  'period',jsonb_build_object('unit',o.unit,'workMode',o.work_mode,'leaveType',o.leave_type,'startsAt',o.starts_at,'endsAt',o.ends_at))
  FROM leave_requests o WHERE o.tenant_id=l.tenant_id AND o.id=l.replaces_id)`

/** Set on a leave that ended because its new dates were approved, not because someone gave it up. */
export const movedSql = `(SELECT true FROM leave_requests c JOIN approvals ca ON ca.tenant_id=c.tenant_id AND ca.id=c.approval_id
  WHERE c.tenant_id=l.tenant_id AND c.replaces_id=l.id AND ca.state='approved' LIMIT 1)`

export async function leaveRows(ctx: Access, member?: string, id?: string, approval?: string) {
  const { rows } = await ctx.db.query<LeaveRow>(
    `SELECT a.version,jsonb_strip_nulls(jsonb_build_object('id',l.id,'approvalId',l.approval_id,
        'duration',${leaveDurationSql},'memberId',l.member_id,'state',a.state,'reason',l.reason,'minutesToDebit',l.minutes,
        'cancelledAt',l.cancelled_at,'cancelledBy',l.cancelled_by,'leaveTypeName',${leaveTypeNameSql},'replaces',${replacedLeaveSql},'moved',${movedSql},
        'change',(SELECT jsonb_build_object('approvalId',c.approval_id,'state',ca.state)
          FROM leave_requests c JOIN approvals ca ON ca.tenant_id=c.tenant_id AND ca.id=c.approval_id
          WHERE c.tenant_id=l.tenant_id AND c.replaces_id=l.id AND ca.state IN ('pending','approved') LIMIT 1),
        'period',jsonb_build_object('unit',l.unit,'workMode',l.work_mode,'leaveType',l.leave_type,'startsAt',l.starts_at,'endsAt',l.ends_at))) AS value
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND ($2::text IS NULL OR l.member_id=$2)
        AND ($3::text IS NULL OR l.id=$3) AND ($4::text IS NULL OR l.approval_id=$4)
      ORDER BY l.created_at DESC,l.id`,
    [ctx.tenant, member, id, approval],
  )
  return rows.map(({ value, version }) => ({ version, value: { ...value, etag: tag(version) } }))
}

export async function ownLeave(ctx: Access, id: string) {
  return (await leaveRows(ctx, ctx.member, id))[0]?.value ?? fail(404, 'NOT_FOUND')
}

async function noOverlap(ctx: Access, member: string, period: Period, approval?: string, replaced?: string) {
  const result = await ctx.db.query(
    `SELECT 1 FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.member_id=$2 AND l.cancelled_at IS NULL AND a.state IN ('approved','pending')
        AND l.starts_at<$4 AND l.ends_at>$3 AND l.approval_id IS DISTINCT FROM $5
        AND l.id IS DISTINCT FROM $6 LIMIT 1`,
    [ctx.tenant, member, period.startsAt, period.endsAt, approval, replaced],
  )
  if (result.rowCount) fail(409, 'LEAVE_OVERLAP')
}

const dayMs = 86400000
// Every day of a leave is counted one by one. Long leave such as parental leave stays well under this.
const maxLeaveDays = 3 * 366
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / dayMs
const overlap = (a: number, b: number, x: number, y: number) => Math.max(0, Math.min(b, y) - Math.max(a, x))

// Convert each instant once to the company's local wall clock. Schedules are wall-clock minutes.
// A day selected with date inputs includes whole shifts starting on those dates, including overnight work.
async function scheduledDays(ctx: Access, period: Period, rules: Schema['WorkRules']) {
  const start = Date.parse(period.startsAt),
    end = Date.parse(period.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || start % 60000 || end % 60000)
    fail(422, 'INVALID_LEAVE_PERIOD')
  const window = await one<{ first: string; last: string; start: number; end: number }>(
    ctx.db,
    `SELECT x::date::text AS first,y::date::text AS last,
          (extract(hour FROM x)*60+extract(minute FROM x))::int AS start,
          (extract(hour FROM y)*60+extract(minute FROM y))::int AS end
       FROM (SELECT $2::timestamptz AT TIME ZONE time_zone AS x,$3::timestamptz AT TIME ZONE time_zone AS y
               FROM tenants WHERE id=$1) times`,
    [ctx.tenant, period.startsAt, period.endsAt],
  )
  const first = dayNumber(window.first)
  const count = dayNumber(window.last) - first
  const full = period.unit === 'day' && window.start === 0 && window.end === 0
  const until = window.end + count * 1440
  if (count < 0 || count > maxLeaveDays || (period.unit !== 'day' && count > 1))
    fail(422, 'INVALID_LEAVE_PERIOD')
  // Existing drafts have no selected mode. Preserve the historical preference
  // for regular hours only for those requests. A 01:00 request can belong to
  // the previous workday's overnight shift.
  const schedules = rules.schedules
    .filter((s) => !period.workMode || s.mode === period.workMode)
    .sort((a, b) => Number(b.mode === 'fixed') - Number(a.mode === 'fixed'))
  const shift = schedules
    .map(scheduleMinutes)
    .find(
      (s) =>
        full ||
        [0, 1440].some(
          (offset) =>
            window.start + offset >= s.start &&
            window.start + offset < s.end &&
            (period.unit === 'day' || until + offset <= s.end),
        ),
    )
  if (!shift) fail(422, 'INVALID_LEAVE_PERIOD')
  if (
    period.workMode &&
    period.unit === 'day' &&
    !full &&
    (window.start !== shift.start || until % 1440 !== shift.end % 1440)
  )
    fail(422, 'INVALID_LEAVE_PERIOD')
  // A night shift belongs to the day it starts on, so only that day decides whether it is worked.
  const off = new Set(
    (await daysOff(ctx, addDays(window.first, -1), window.last)).map((holiday) => holiday.date),
  )
  const days: Portion['days'] = []
  for (let offset = full ? 0 : -1; offset <= (full ? count - 1 : count); offset++) {
    const weekday = new Date((first + offset) * dayMs).getUTCDay() || 7
    if (!rules.workdays.includes(weekday)) continue
    if (off.has(addDays(window.first, offset))) continue
    let minutes = shift.duration
    if (!full) {
      const from = window.start - offset * 1440,
        to = until - offset * 1440
      minutes = overlap(from, to, shift.start, shift.end)
      for (const pause of shift.breaks) minutes -= overlap(from, to, pause.start, pause.end)
      if (!minutes) continue
      if (period.unit === 'day' && minutes !== shift.duration) fail(422, 'INVALID_LEAVE_PERIOD')
      if (period.unit !== 'day' && (from < shift.start || to > shift.end)) fail(422, 'INVALID_LEAVE_PERIOD')
      if (period.unit === 'halfDay' && minutes * 2 !== shift.duration) fail(422, 'INVALID_LEAVE_PERIOD')
      if (period.unit === 'quarterDay' && minutes * 4 !== shift.duration) fail(422, 'INVALID_LEAVE_PERIOD')
      if (period.unit === 'hour' && minutes % 60) fail(422, 'INVALID_LEAVE_PERIOD')
    }
    days.push({ date: addDays(window.first, offset), minutes })
  }
  if (!days.length || (period.unit !== 'day' && days.length !== 1)) fail(422, 'INVALID_LEAVE_PERIOD')
  return days
}

/**
 * The approved leave a change starts from. It has to be the member's own and still ahead, and only one
 * change may wait for a decision. Every write holds the company's lock, so two requests cannot both pass.
 */
async function changeable(ctx: Access, member: string, id: string, approval?: string) {
  const { open, waiting, ...original } = await one<
    Approved & { leaveType: string; unit: string; starts: Date; ends: Date; open: boolean; waiting: boolean }
  >(
    ctx.db,
    `SELECT l.id,l.approval_id AS "approvalId",a.version,l.minutes,${leaveTypeNameSql} AS "typeName",
            l.leave_type AS "leaveType",l.unit,l.starts_at AS starts,l.ends_at AS ends,
            (a.state='approved' AND l.cancelled_at IS NULL AND l.starts_at>statement_timestamp()) AS open,
            EXISTS(SELECT 1 FROM leave_requests c JOIN approvals ca ON ca.tenant_id=c.tenant_id AND ca.id=c.approval_id
              WHERE c.tenant_id=l.tenant_id AND c.replaces_id=l.id AND ca.state='pending'
                AND c.approval_id IS DISTINCT FROM $4) AS waiting
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.member_id=$2 AND l.id=$3`,
    [ctx.tenant, member, id, approval],
  )
  if (!open) fail(409, 'LEAVE_NOT_CHANGEABLE')
  if (waiting) fail(409, 'LEAVE_CHANGE_PENDING')
  return original
}

/** The part of a waiting change that its approved leave does not already hold. */
function beyond(portion: Portion, held: Portion[]): Portion {
  let spare = held.find((other) => samePeriod(other, portion))?.minutes ?? 0
  const days = portion.days.flatMap((day) => {
    const kept = Math.min(spare, day.minutes)
    spare -= kept
    return day.minutes > kept ? [{ ...day, minutes: day.minutes - kept }] : []
  })
  return { ...portion, days, minutes: days.reduce((sum, day) => sum + day.minutes, 0) }
}

// Requests are checked against what is left once every request already submitted is approved.
async function reservePending(ctx: Access, state: Ledger) {
  const { rows } = await ctx.db.query<{ portions: Portion[]; held: Portion[] }>(
    `SELECT l.portions,coalesce(o.portions,'[]'::jsonb) AS held
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
       LEFT JOIN leave_requests o ON o.tenant_id=l.tenant_id AND o.id=l.replaces_id
      WHERE l.tenant_id=$1 AND l.member_id=$2 AND l.cancelled_at IS NULL AND a.state='pending' AND l.minutes>0
      ORDER BY a.submitted_at,l.id`,
    [ctx.tenant, state.member],
  )
  for (const { portions, held } of rows) for (const portion of portions) reserve(state, beyond(portion, held))
}

async function calculate(
  ctx: Access,
  period: Period,
  expected?: { workPolicyVersion: number; leavePolicyVersion: number },
  replaces?: string | null,
) {
  const original = replaces ? await changeable(ctx, ctx.member, replaces) : undefined
  const state = await ledger(ctx, ctx.member, false)
  const work = await workRules(ctx, ctx.member, state.date)
  const leave = state.policy
  if (!work || !leave) fail(409, 'POLICY_REQUIRED')
  if (
    expected &&
    (expected.workPolicyVersion !== work.version || expected.leavePolicyVersion !== leave.version)
  )
    fail(409, 'POLICY_CHANGED')
  const type = leave.rules.leaveTypes.find((t) => t.code === period.leaveType)
  if (!type || !leave.rules.enabledUnits.includes(period.unit)) fail(422, 'INVALID_LEAVE_PERIOD')
  // A change moves the same leave to another time.
  if (
    original &&
    (original.leaveType !== period.leaveType ||
      (original.unit === period.unit &&
        +original.starts === Date.parse(period.startsAt) &&
        +original.ends === Date.parse(period.endsAt)))
  )
    fail(422, 'INVALID_LEAVE_PERIOD')
  const days = await scheduledDays(ctx, period, work.rules)
  if (!leave.rules.allowOverlap) await noOverlap(ctx, ctx.member, period, undefined, original?.id)
  const grouped = new Map<string, Portion>()
  if (type.usesBalance) {
    if (original) await release(ctx, state, original.id)
    await reservePending(ctx, state)
    for (const day of days) {
      if (type.periodBasis === 'hireDate' && state.joined && day.date < state.joined)
        fail(422, 'INVALID_LEAVE_PERIOD')
      const range = periodFor(type, day.date, state.joined)
      const section = grouped.get(range.fromDate) ?? { ...range, minutes: 0, days: [] }
      section.minutes += day.minutes
      section.days.push(day)
      grouped.set(range.fromDate, section)
    }
  }
  const portions = Array.from(grouped.values())
  const balances = portions.map((p) => ({
    fromDate: p.fromDate,
    untilDate: p.untilDate,
    minutesToDebit: p.minutes,
    remainingAfter: debitCalculation(state, p).remaining,
  }))
  const preview: Schema['Preview'] = {
    workdays: days.length,
    balances,
    scheduledMinutes: days.reduce((sum, d) => sum + d.minutes, 0),
    minutesToDebit: portions.reduce((sum, p) => sum + p.minutes, 0),
    remainingAfter: type.usesBalance ? balances.reduce((sum, p) => sum + p.remainingAfter, 0) : null,
    workPolicyVersion: work.version,
    leavePolicyVersion: leave.version,
  }
  // Keep the schedule for non-deducting leave too. Zero-debit snapshots never enter the ledger.
  if (!type.usesBalance)
    portions.push({
      leaveType: type.code,
      fromDate: days[0].date,
      untilDate: addDays(days[days.length - 1].date, 1),
      minutes: 0,
      days,
    })
  return {
    preview,
    portions,
    name: type.name,
    allowOverlap: leave.rules.allowOverlap,
    // Policies published before this setting existed ask for nothing.
    evidence: type.evidence ?? 'none',
  }
}

export async function previewLeave(ctx: Access) {
  const { replacesId, ...period } = ctx.body as Schema['LeaveEstimate']
  return ok((await calculate(ctx, period, undefined, replacesId)).preview)
}

export async function requestLeave(ctx: Access) {
  const input = ctx.body as Schema['LeaveInput']
  const { period, replacesId } = input
  const reason = replacesId ? clean(input.reason ?? '', 500) : input.reason?.trim() || null
  const { preview, portions, name, allowOverlap } = await calculate(ctx, period, input, replacesId)
  const title = replacesId ? `${name} 변경 신청` : `${name} 신청`
  const approval = input.draft
    ? await rewriteDraft(ctx, title, input.draft)
    : (
        await one<{ id: string }>(
          ctx.db,
          "INSERT INTO approvals (tenant_id,author_id,kind,title) VALUES ($1,$2,'leave',$3) RETURNING id",
          [ctx.tenant, ctx.member, title],
        )
      ).id
  // A draft holds one request, so asking again after a failure replaces its content.
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO leave_requests (tenant_id,member_id,approval_id,leave_type,unit,starts_at,ends_at,reason,
          minutes,work_version,leave_version,portions,allow_overlap,work_mode,replaces_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (tenant_id,approval_id) DO UPDATE SET leave_type=excluded.leave_type,unit=excluded.unit,
       starts_at=excluded.starts_at,ends_at=excluded.ends_at,reason=excluded.reason,minutes=excluded.minutes,
       work_version=excluded.work_version,leave_version=excluded.leave_version,portions=excluded.portions,
       allow_overlap=excluded.allow_overlap,work_mode=excluded.work_mode,
       replaces_id=excluded.replaces_id
     RETURNING id`,
    [
      ctx.tenant,
      ctx.member,
      approval,
      period.leaveType,
      period.unit,
      period.startsAt,
      period.endsAt,
      reason,
      preview.minutesToDebit,
      preview.workPolicyVersion,
      preview.leavePolicyVersion,
      JSON.stringify(portions),
      allowOverlap,
      period.workMode,
      replacesId,
    ],
  )
  await audit(ctx, 'requested', 'leaves', id)
  return ok(await ownLeave(ctx, id), 201)
}

/** Keeps the document of a request that was never submitted, with only the files still wanted. */
async function rewriteDraft(ctx: Access, title: string, draft: NonNullable<Schema['LeaveInput']['draft']>) {
  const doc = await getApproval(ctx, draft.approvalId)
  editable(ctx, doc)
  if (doc.kind !== 'leave') fail(409, 'CONFLICT')
  const result = await ctx.db.query(
    `UPDATE approvals SET title=$3,version=version+1,updated_at=clock_timestamp(),
       attachment_ids=ARRAY(SELECT f FROM unnest(attachment_ids) WITH ORDINALITY AS kept(f,n)
         WHERE f=ANY($4::text[]) ORDER BY n)
      WHERE tenant_id=$1 AND id=$2 AND state='draft'`,
    [ctx.tenant, doc.id, title, draft.attachmentIds],
  )
  if (!result.rowCount) fail(409, 'NOT_DRAFT')
  return doc.id
}

async function stored(ctx: Access, approval: string) {
  return one<StoredRequest>(
    ctx.db,
    `SELECT id,member_id,minutes,work_version,leave_version,portions,allow_overlap,replaces_id
       FROM leave_requests WHERE tenant_id=$1 AND approval_id=$2`,
    [ctx.tenant, approval],
  )
}

export async function reviewLeave(ctx: Access, leave: Leave, files: number) {
  const snapshot = await stored(ctx, leave.approvalId)
  const versions = { workPolicyVersion: snapshot.work_version, leavePolicyVersion: snapshot.leave_version }
  const next = await calculate(ctx, leave.period, versions, snapshot.replaces_id)
  if (
    snapshot.minutes !== next.preview.minutesToDebit ||
    // Non-deducting drafts created before duration tracking stored an empty array.
    ((snapshot.minutes > 0 || snapshot.portions.length > 0) &&
      !isDeepStrictEqual(snapshot.portions, next.portions))
  )
    fail(409, 'POLICY_CHANGED')
  if (next.evidence === 'required' && !files) fail(422, 'REQUIRED_MISSING')
}

type Approved = { id: string; approvalId: string; version: number; minutes: number; typeName: string }
/** Ends an approved leave that has not started and returns what it took, in the caller's transaction. */
export async function endLeave(
  ctx: Access,
  member: string,
  leave: Approved,
  { by, code, reason, entry }: { by: string; code: string; reason: string; entry: string },
) {
  // The original decision remains approved. Change the document version so another
  // browser cannot apply an operation against the pre-cancellation view.
  const changed = await ctx.db.query(
    `UPDATE leave_requests SET cancelled_at=statement_timestamp(),cancelled_by=$4
      WHERE tenant_id=$1 AND member_id=$2 AND id=$3
        AND cancelled_at IS NULL AND starts_at>statement_timestamp()`,
    [ctx.tenant, member, leave.id, by],
  )
  if (!changed.rowCount) fail(409, code)
  await reverseDebits(ctx, member, leave.id, leave.minutes, leave.typeName, entry)
  await ctx.db.query(
    'UPDATE approvals SET version=version+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, leave.approvalId],
  )
  await audit(ctx, 'cancelled', 'leaves', leave.id, 'allowed', reason)
  await emit(ctx, 'leave.changed', leave.id, leave.version + 1, { memberId: member })
}

// Called in the final decision's own transaction. Never recompute minutes from a later policy.
export async function finalizeLeave(ctx: Access, leave: Leave) {
  const snapshot = await stored(ctx, leave.approvalId)
  const member = snapshot.member_id
  // The approved leave makes room first. If the new dates then fail, the whole decision is undone.
  const original =
    snapshot.replaces_id && (await changeable(ctx, member, snapshot.replaces_id, leave.approvalId))
  if (original)
    await endLeave(ctx, member, original, {
      by: member,
      code: 'LEAVE_NOT_CHANGEABLE',
      reason: '날짜 변경 승인',
      entry: '휴가 변경',
    })
  if (!snapshot.allow_overlap) await noOverlap(ctx, member, leave.period, leave.approvalId)
  if (snapshot.minutes)
    await debit(ctx, member, snapshot.id, snapshot.portions, leave.leaveTypeName ?? '기존 휴가')
  await refreshAbsences(ctx, member)
  return original ? original.approvalId : undefined
}

export async function refreshAbsences(ctx: Access, member: string) {
  const { rows } = await ctx.db.query<{ team_id: string }>(
    'SELECT team_id FROM team_members WHERE tenant_id=$1 AND member_id=$2',
    [ctx.tenant, member],
  )
  for (const row of rows)
    await emit(ctx, 'calendar.changed', row.team_id, Date.now(), { teamId: row.team_id })
  // Colleagues in other teams see the absence, but no leave or approval identifier.
  await emit(ctx, 'calendar.changed', 'schedule', Date.now(), { company: true })
  await presenceChanged(ctx, member)
}

export async function absences(
  ctx: Access,
  teamId: string,
  from: string,
  to: string,
): Promise<Schema['CalendarItem'][]> {
  const { rows } = await ctx.db.query<{ name: string; starts: Date; ends: Date }>(
    `SELECT m.display_name AS name,l.starts_at AS starts,l.ends_at AS ends
       FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
       JOIN members m ON m.tenant_id=l.tenant_id AND m.id=l.member_id
       JOIN team_members tm ON tm.tenant_id=m.tenant_id AND tm.member_id=m.id
       JOIN tenants t ON t.id=m.tenant_id
      WHERE l.tenant_id=$1 AND a.state='approved' AND l.cancelled_at IS NULL AND tm.team_id=$2 AND m.status='active'
        AND l.ends_at>($3::date::timestamp AT TIME ZONE t.time_zone)
        AND l.starts_at<($4::date::timestamp AT TIME ZONE t.time_zone)
        AND EXISTS(SELECT 1 FROM team_members me WHERE me.tenant_id=l.tenant_id AND me.member_id=$5 AND me.team_id=$2)
      ORDER BY l.starts_at,l.id`,
    [ctx.tenant, teamId, from, to, ctx.member],
  )
  return rows.map((row) => ({
    type: 'absence',
    name: row.name,
    startsAt: row.starts.toISOString(),
    endsAt: row.ends.toISOString(),
  }))
}
