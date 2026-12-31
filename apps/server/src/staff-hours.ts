import type { Schema } from '@mingle/contracts'
import { outsideOffice } from './attendance-network'
import { workRules } from './business'
import {
  type Access,
  audit,
  bind,
  check,
  clean,
  due,
  fail,
  notify,
  ok,
  one,
  page,
  type Reply,
  tag,
  tenant,
} from './core'
import { dayAfter } from './holidays'
import { missedRequest, missedShift } from './missed-shift'
import {
  asMissingDay,
  autoShiftDue,
  endAutoShifts,
  missingDays,
  myMissingDays,
  scheduledEnd,
  scheduledStart,
  settleToday,
} from './missing-days'
import { activeHours, isWorkday, mayArriveLate, plannedDay, withMarks } from './overtime'
import { presenceChanged } from './presence'
import {
  asLine,
  inCharge,
  includes,
  type LineRow,
  lineSql,
  loadLine,
  mayReview,
  type ReviewLine,
  reviewers,
  teamName,
} from './review-line'
import { visibleIds } from './staff-scope'

type Shift = Schema['Shift']
type CorrectionRequest = Schema['CorrectionRequest']
type ShiftRow = Omit<
  Shift,
  | 'etag'
  | 'startedAt'
  | 'endedAt'
  | 'autoEndsAt'
  | 'effectiveStartedAt'
  | 'effectiveEndedAt'
  | 'plannedStart'
  | 'plannedEnd'
> & {
  plannedStart: Date | null
  plannedEnd: Date | null
  startedAt: Date
  endedAt: Date | null
  effectiveStartedAt: Date
  effectiveEndedAt: Date | null
  autoEndsAt: Date | null
  missed: boolean
}

// The hours planned for the record's own work day, from the policy it was made with.
const planned = (at: typeof scheduledStart) =>
  `(SELECT ${at('plan', 'work_date', 'time_zone')} FROM jsonb_array_elements(policy#>'{rules,schedules}') plan
    WHERE plan->>'mode'=staff_shifts.mode LIMIT 1)`
const shiftColumns = `id, member_id AS "memberId", version, mode, location,
  work_policy_version AS "workPolicyVersion", started_at AS "startedAt", ended_at AS "endedAt",
  effective_start AS "effectiveStartedAt", effective_end AS "effectiveEndedAt", correction_id AS "correctionId",
  auto_end AS "autoEndsAt",${planned(scheduledStart)} AS "plannedStart",${planned(scheduledEnd)} AS "plannedEnd",
  ${missedShift()} AS missed`

function asShift(row: ShiftRow): Shift {
  return {
    id: row.id,
    memberId: row.memberId,
    version: row.version,
    etag: tag(row.version),
    mode: row.mode,
    location: row.location,
    workPolicyVersion: row.workPolicyVersion,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    ...(row.plannedStart && row.plannedEnd
      ? { plannedStart: row.plannedStart.toISOString(), plannedEnd: row.plannedEnd.toISOString() }
      : {}),
    ...(row.missed ? { missed: true } : {}),
    ...(row.autoEndsAt ? { autoEndsAt: row.autoEndsAt.toISOString() } : {}),
    ...(row.correctionId || (row.autoEndsAt && row.effectiveEndedAt)
      ? {
          ...(row.correctionId ? { correctionId: row.correctionId } : {}),
          effectiveStartedAt: row.effectiveStartedAt.toISOString(),
          effectiveEndedAt: row.effectiveEndedAt?.toISOString(),
        }
      : {}),
  }
}

export async function shiftList(
  ctx: Access,
  memberId?: string,
  id?: string,
  range?: { from: string; to: string },
) {
  const { rows } = await ctx.db.query<ShiftRow>(
    `SELECT ${shiftColumns} FROM staff_shifts
    WHERE tenant_id=$1 AND ($2::text IS NULL OR member_id=$2) AND ($3::text IS NULL OR id=$3)
      AND ($4::date IS NULL OR ((effective_start AT TIME ZONE time_zone)::date >= $4
        AND (effective_start AT TIME ZONE time_zone)::date < $5))
    ORDER BY effective_start DESC,id`,
    [ctx.tenant, memberId, id, range?.from, range?.to],
  )
  return rows.map(asShift)
}

type Block = {
  blockedAt: Date
  mode: Shift['mode']
  workPolicyVersion: number
  policy: unknown
  timeZone: string
  workDate: string
}
// Today's blocked clock-in that no shift or pending request has answered yet.
const blockSql = `SELECT blocked_at AS "blockedAt",mode,work_policy_version AS "workPolicyVersion",policy,
      time_zone AS "timeZone",(blocked_at AT TIME ZONE time_zone)::date::text AS "workDate"
    FROM staff_blocks b WHERE tenant_id=$1 AND member_id=$2
      AND (blocked_at AT TIME ZONE time_zone)::date=(now() AT TIME ZONE time_zone)::date
      AND NOT EXISTS (SELECT 1 FROM staff_requests r WHERE r.tenant_id=b.tenant_id
        AND r.member_id=b.member_id AND r.blocked_at=b.blocked_at AND r.status='pending')`
async function openBlock(ctx: Access) {
  const { rows } = await ctx.db.query<Block>(blockSql, [ctx.tenant, ctx.member])
  return rows[0]
}

// The rejection rolls its transaction back, so the time is kept in a separate one.
// The first block of the day stays unless a request has already used it.
async function recordBlock(ctx: Access, block: Omit<Block, 'workDate'>) {
  try {
    await ctx.db.query('BEGIN')
    await bind(ctx, ctx.tenant, 'share')
    await ctx.db.query(
      `INSERT INTO staff_blocks AS b
      (tenant_id,member_id,blocked_at,mode,work_policy_version,policy,time_zone) VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (tenant_id,member_id) DO UPDATE SET blocked_at=excluded.blocked_at,mode=excluded.mode,
        work_policy_version=excluded.work_policy_version,policy=excluded.policy,time_zone=excluded.time_zone
      WHERE (b.blocked_at AT TIME ZONE b.time_zone)::date<(excluded.blocked_at AT TIME ZONE excluded.time_zone)::date
        OR EXISTS (SELECT 1 FROM staff_requests r WHERE r.tenant_id=b.tenant_id AND r.member_id=b.member_id
          AND r.blocked_at=b.blocked_at AND r.status='pending')`,
      [
        ctx.tenant,
        ctx.member,
        block.blockedAt,
        block.mode,
        block.workPolicyVersion,
        block.policy,
        block.timeZone,
      ],
    )
    await ctx.db.query('COMMIT')
  } catch (error) {
    await ctx.db.query('ROLLBACK')
    throw error
  }
}
// Clocking in ends the block. That shift is corrected like any other from then on.
const clearBlock = (ctx: Access) =>
  ctx.db.query('DELETE FROM staff_blocks WHERE tenant_id=$1 AND member_id=$2', [ctx.tenant, ctx.member])

type Local = { date: string; time: string; timeZone: string; now: Date }
async function localNow(ctx: Access): Promise<Local> {
  return localAt((await tenant(ctx)).timeZone, new Date())
}
function localAt(timeZone: string, now: Date): Local {
  const [date, time] = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .split(' ')
  return { date, time, timeZone, now }
}

/** How long before hours that begin at midnight, or soon after it, a clock-in already belongs to them. */
const eveMinutes = 120
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/**
 * The work day a clock-in at this moment begins, with that day's policy. It is the date itself, except shortly
 * before midnight when the hours of the next work day are about to begin.
 */
async function clockDay(
  ctx: Access,
  { date, time }: Pick<Local, 'date' | 'time'>,
  choose: (rules: Schema['WorkRules']) => Schema['Schedule'] | undefined,
) {
  const left = 1440 - minutesOf(time)
  if (left < eveMinutes) {
    const next = dayAfter(date)
    const policy = await workRules(ctx, ctx.member, next)
    const schedule = policy && choose(policy.rules)
    if (
      schedule &&
      schedule.mode !== 'flexible' &&
      left + minutesOf(schedule.window.start) <= eveMinutes &&
      (await isWorkday(ctx, policy.rules, next))
    )
      return { date: next, policy }
  }
  return { date, policy: await workRules(ctx, ctx.member, date) }
}

const autoSchedule = (rules: Schema['WorkRules']) =>
  rules.schedules.find((s) => s.mode === rules.enabledModes[0] && s.autoClockOut)
/**
 * What the company's recorded clock-out means at this moment. Days off keep both buttons, because they have no
 * planned end to record. On a work day nobody can clock in once the planned hours, or the leave, leave none.
 */
async function autoToday(ctx: Access, local: Local): Promise<Schema['CurrentShift']['auto']> {
  const { timeZone, now } = local
  const { date, policy } = await clockDay(ctx, local, autoSchedule)
  const schedule = policy && autoSchedule(policy.rules)
  if (!schedule) return undefined
  const day = await plannedDay(ctx, policy.rules, schedule, date, timeZone, now)
  if (!day.working) return {}
  if (day.off) return { closed: 'leave' }
  const endsAt = new Date(day.endsAt).toISOString()
  if (day.endsAt > +now) return { endsAt }
  const find = () => missingDays(ctx, { memberId: ctx.member, from: date, to: dayAfter(date) })
  let [missing] = await find()
  if (!missing) {
    await settleToday(ctx, ctx.member)
    ;[missing] = await find()
  }
  return { endsAt, closed: 'ended', ...(missing ? { missing: asMissingDay(missing) } : {}) }
}

async function current(ctx: Access): Promise<Schema['CurrentShift']> {
  const auto = await autoToday(ctx, await localNow(ctx))
  const { rows } = await ctx.db.query<ShiftRow & { requested: boolean }>(
    `SELECT ${shiftColumns}, EXISTS(SELECT 1 FROM staff_requests r WHERE r.tenant_id=staff_shifts.tenant_id
      AND r.shift_id=staff_shifts.id AND r.status='pending') AS requested
    FROM staff_shifts WHERE tenant_id=$1 AND member_id=$2 AND (effective_end IS NULL OR id=(
      SELECT id FROM staff_shifts WHERE tenant_id=$1 AND member_id=$2 AND effective_end IS NOT NULL
      ORDER BY effective_start DESC,id LIMIT 1))
    ORDER BY effective_start,id`,
    [ctx.tenant, ctx.member],
  )
  // Every start of the app waits for this answer, so the block and the reviewer share one round trip.
  const { blockedAt, ...line } = await one<LineRow & { blockedAt: Date | null }>(
    ctx.db,
    `SELECT line.people,line.teams,block."blockedAt" FROM (${lineSql('ARRAY[$2::text]')}) line
    LEFT JOIN (${blockSql}) block ON true`,
    [ctx.tenant, ctx.member],
  )
  const active = rows.find((row) => !row.effectiveEndedAt && !row.missed)
  const latest = rows.find((row) => row.effectiveEndedAt)
  const { role, people } = reviewers(asLine(line), ctx.member)
  const hours = active && (await activeHours(ctx, active.id))
  const [completed = null] = latest ? await withMarks(ctx, [asShift(latest)]) : []
  return {
    active: active ? asShift(active) : null,
    ...(hours ? { activeHours: hours } : {}),
    latestCompleted: completed,
    missed: rows.filter((row) => row.missed && !row.requested).map(asShift),
    ...(auto ? { auto } : {}),
    ...(blockedAt ? { blockedAt: blockedAt.toISOString() } : {}),
    reviewer: { role, ...(people.length === 1 ? { name: people[0].name } : {}) },
    serverTime: new Date().toISOString(),
  }
}

export async function byId(ctx: Access, id: string, member = ctx.member) {
  return (await shiftList(ctx, member, id))[0] ?? fail(404, 'NOT_FOUND')
}

// No shift lasts longer, whoever fills in its times.
export const longestShift = 86_400_000

// Caller holds the member row or tenant write lock. Intervals are [start, end).
// Nobody knows when a missed shift ended, so only its start is taken.
export async function checkInterval(
  ctx: Access,
  memberId: string,
  start: string,
  end: string | null,
  except?: string,
  missed = false,
) {
  if (end !== null && (Date.parse(start) >= Date.parse(end) || Date.parse(end) > Date.now()))
    fail(422, 'INVALID_SHIFT')
  const result = await ctx.db.query(
    `SELECT 1 FROM staff_shifts
    WHERE tenant_id=$1 AND member_id=$2 AND id IS DISTINCT FROM $3::text
      AND CASE WHEN ${missedShift()} THEN tstzrange(effective_start,effective_start,'[]')
        ELSE tstzrange(effective_start,effective_end,'[)') END
        && CASE WHEN $6 THEN tstzrange($4::timestamptz,$4::timestamptz,'[]')
        ELSE tstzrange($4::timestamptz,$5::timestamptz,'[)') END
    LIMIT 1`,
    [ctx.tenant, memberId, except, start, end, missed],
  )
  if (result.rowCount) fail(409, 'SHIFT_OVERLAP')
}

async function clockIn(ctx: Access) {
  const { mode, location, workPolicyVersion } = ctx.body as Schema['ClockIn']
  const local = await localNow(ctx)
  const { time, timeZone, now } = local
  const { date, policy } = await clockDay(ctx, local, (rules) => rules.schedules.find((s) => s.mode === mode))
  // The screen knows the policy of today, also when the clock-in is for the day about to begin.
  const shown = date === local.date ? policy : await workRules(ctx, ctx.member, local.date)
  if (!policy || shown?.version !== workPolicyVersion) fail(409, 'POLICY_CHANGED')
  const { rules } = policy
  const schedule = rules.schedules.find((s) => s.mode === mode)
  // Work happens at the office for now, whatever locations an earlier policy lists.
  if (!schedule || !rules.enabledModes.includes(mode) || location !== 'office') fail(422, 'INVALID_SHIFT')
  if (
    mode === 'flexible' &&
    (!schedule.flexStartFrom ||
      !schedule.flexStartTo ||
      ((time < schedule.flexStartFrom || time > schedule.flexStartTo) &&
        (await isWorkday(ctx, rules, date)) &&
        !(await mayArriveLate(ctx, schedule, date, timeZone, now))))
  )
    fail(422, 'FLEX_WINDOW')
  const day = schedule.autoClockOut && (await plannedDay(ctx, rules, schedule, date, timeZone, now))
  const autoEnd = day && day.working ? new Date(day.endsAt) : null
  if (day && day.working && (day.off || day.endsAt <= +now)) fail(409, 'WORKDAY_OVER')
  await checkInterval(ctx, ctx.member, now.toISOString(), null)
  // An unfinished request already stands for the shift in progress, until its work day is over.
  const waiting = await ctx.db.query(
    `SELECT 1 FROM staff_requests WHERE tenant_id=$1 AND member_id=$2 AND status='pending'
      AND blocked_at IS NOT NULL AND requested_end IS NULL AND NOT ${missedRequest}`,
    [ctx.tenant, ctx.member],
  )
  if (waiting.rowCount) fail(409, 'SHIFT_REQUESTED')
  if (await outsideOffice(ctx)) {
    ctx.onRollback = () =>
      recordBlock(ctx, {
        blockedAt: now,
        mode,
        workPolicyVersion: policy.version,
        policy,
        timeZone,
      })
    fail(422, 'OUTSIDE_OFFICE')
  }
  await clearBlock(ctx)
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_shifts
    (tenant_id,member_id,mode,location,work_policy_version,policy,time_zone,work_date,started_at,effective_start,auto_end)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10) RETURNING id`,
    [ctx.tenant, ctx.member, mode, location, policy.version, policy, timeZone, date, now, autoEnd],
  )
  await audit(ctx, ctx.op, 'shifts', id)
  await presenceChanged(ctx, ctx.member)
  return ok(await byId(ctx, id), 201)
}

async function clockOut(ctx: Access) {
  const row = await byId(ctx, ctx.params.id)
  check(ctx, row.version)
  // Ending a missed shift now would record the whole night. It is corrected instead.
  // One with a recorded end closes by itself.
  if (row.endedAt || row.effectiveEndedAt || row.missed || row.autoEndsAt) fail(409, 'SHIFT_CLOSED')
  // The shift stays open. Ended elsewhere, it is corrected once it counts as missed.
  if (await outsideOffice(ctx)) fail(422, 'OUTSIDE_OFFICE')
  const now = new Date().toISOString()
  await checkInterval(ctx, ctx.member, row.effectiveStartedAt ?? row.startedAt, now, row.id)
  await ctx.db.query(
    `UPDATE staff_shifts SET ended_at=$3,effective_end=$3,version=version+1
    WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, row.id, now],
  )
  await audit(ctx, ctx.op, 'shifts', row.id)
  await presenceChanged(ctx, ctx.member)
  return ok(await byId(ctx, row.id))
}

type RequestRow = Omit<
  CorrectionRequest,
  | 'etag'
  | 'shiftId'
  | 'shiftVersion'
  | 'originalStart'
  | 'originalEnd'
  | 'requestedStart'
  | 'requestedEnd'
  | 'requestedAt'
  | 'decidedAt'
  | 'blockedAt'
  | 'missed'
  | 'missingDate'
  | 'overtime'
> & {
  shiftId: string | null
  shiftVersion: number | null
  blockedAt: Date | null
  missingDate: string | null
  originalStart: Date | null
  originalEnd: Date | null
  requestedStart: Date
  requestedEnd: Date | null
  requestedAt: Date
  decidedAt: Date | null
  missed: boolean
  overtime: boolean
}
export async function requests(
  ctx: Access,
  memberId?: string,
  id?: string,
  allowed?: string[] | null,
  status?: string,
) {
  const { rows } = await ctx.db.query<RequestRow>(
    `SELECT id,member_id AS "memberId",version,shift_id AS "shiftId",
    shift_version AS "shiftVersion",CASE WHEN day_id IS NULL AND kind<>'overtime' THEN blocked_at END AS "blockedAt",
    CASE WHEN day_id IS NOT NULL OR (kind='overtime' AND blocked_at IS NOT NULL) THEN blocked_shift->>'workDate' END AS "missingDate",original_start AS "originalStart",original_end AS "originalEnd",
    requested_start AS "requestedStart",requested_end AS "requestedEnd",reason,requested_at AS "requestedAt",status,
    decided_at AS "decidedAt",decided_by AS "decidedBy",decision_reason AS "decisionReason",
    ${missedRequest} AS missed,kind='overtime' AS overtime
    FROM staff_requests WHERE tenant_id=$1 AND ($2::text IS NULL OR member_id=$2)
    AND ($3::text IS NULL OR id=$3) AND ($4::text[] IS NULL OR member_id=ANY($4))
    AND ($5::text IS NULL OR status=$5) ORDER BY requested_at DESC,id`,
    [ctx.tenant, memberId, id, allowed, status],
  )
  return rows.map(
    ({ missed, overtime, ...row }): CorrectionRequest => ({
      ...row,
      ...(missed ? { missed } : {}),
      ...(overtime ? { overtime } : {}),
      etag: tag(row.version),
      shiftId: row.shiftId ?? undefined,
      shiftVersion: row.shiftVersion ?? undefined,
      blockedAt: row.blockedAt?.toISOString(),
      missingDate: row.missingDate ?? undefined,
      originalStart: row.originalStart?.toISOString() ?? null,
      originalEnd: row.originalEnd?.toISOString() ?? null,
      requestedStart: row.requestedStart.toISOString(),
      requestedEnd: row.requestedEnd?.toISOString() ?? null,
      requestedAt: row.requestedAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString(),
      decidedBy: row.decidedBy ?? undefined,
      decisionReason: row.decisionReason ?? undefined,
    }),
  )
}

export async function corrections(ctx: Access, memberId?: string, id?: string) {
  const { rows } = await ctx.db.query<Schema['Correction']>(
    `SELECT c.id, c.shift_id AS "shiftId",c.actor_id AS "actorId",
    c.reason,c.started_at AS "startedAt",c.ended_at AS "endedAt",c.request_ref AS "requestId",
    c.previous_start AS "previousStart",c.previous_end AS "previousEnd",c.decided_at AS "decidedAt"
    FROM staff_corrections c JOIN staff_shifts s ON (s.tenant_id,s.id)=(c.tenant_id,c.shift_id)
    WHERE c.tenant_id=$1 AND ($2::text IS NULL OR s.member_id=$2)
    AND ($3::text IS NULL OR c.id=$3) ORDER BY c.decided_at DESC,c.id`,
    [ctx.tenant, memberId, id],
  )
  return rows.map(({ requestId, ...row }) => ({ ...row, ...(requestId ? { requestId } : {}) }))
}

async function requireReview(ctx: Access, memberId: string) {
  if (!mayReview(ctx, await loadLine(ctx, [memberId]), memberId)) fail(403, 'FORBIDDEN')
}

const asReview = (ctx: Access, line: ReviewLine, request: CorrectionRequest): Schema['ShiftReview'] => ({
  request,
  displayName: line.people.get(request.memberId)?.name ?? '',
  teamName: teamName(line, request.memberId),
  managed: inCharge(ctx.roles, line.people.get(request.memberId)?.teams),
})
export const waitingRequests = async (ctx: Access) =>
  (await requests(ctx, undefined, undefined, undefined, 'pending')).filter(
    (row) => row.memberId !== ctx.member,
  )
/** Requests waiting for this person, longest wait first. HR reads the others in its own list. */
export const myReviews = (ctx: Access, line: ReviewLine, waiting: CorrectionRequest[]) =>
  waiting
    .filter((row) => includes(reviewers(line, row.memberId), ctx.member))
    .map((request) => asReview(ctx, line, request))
    .reverse()
async function review(ctx: Access, id: string): Promise<Schema['ShiftReview']> {
  const request = (await requests(ctx, undefined, id))[0] ?? fail(404, 'NOT_FOUND')
  const line = await loadLine(ctx, [request.memberId])
  // The same answer as for a request that does not exist.
  if (!mayReview(ctx, line, request.memberId)) fail(404, 'NOT_FOUND')
  return asReview(ctx, line, request)
}

async function requestCorrection(ctx: Access) {
  const input = ctx.body as Schema['RequestCorrection']
  const shift = await byId(ctx, ctx.params.id)
  check(ctx, shift.version)
  const start = shift.effectiveStartedAt ?? shift.startedAt
  const end = shift.effectiveEndedAt ?? shift.endedAt
  // Only a shift in progress has no clock-out to ask for.
  if (!input.requestedEnd && (end || shift.missed)) fail(422, 'INVALID_SHIFT')
  const from = Date.parse(input.requestedStart)
  const until = input.requestedEnd ? Date.parse(input.requestedEnd) : null
  if (!Number.isFinite(from) || from > Date.now() || (until !== null && !Number.isFinite(until)))
    fail(422, 'INVALID_SHIFT')
  if (until !== null && until - from > longestShift) fail(422, 'INVALID_SHIFT')
  const requestedStart = new Date(from).toISOString()
  const requestedEnd = until === null ? null : new Date(until).toISOString()
  if (start === requestedStart && end === requestedEnd) fail(422, 'NO_CHANGES')
  await checkInterval(ctx, ctx.member, requestedStart, requestedEnd, shift.id)
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_requests(tenant_id,member_id,shift_id,
    shift_version,original_start,original_end,requested_start,requested_end,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      ctx.tenant,
      ctx.member,
      shift.id,
      shift.version,
      start,
      end,
      requestedStart,
      requestedEnd,
      clean(input.reason, 1000),
    ],
  )
  await notifyReviewers(ctx, id)
  return ok((await requests(ctx, ctx.member, id))[0], 201)
}

// The record itself never changes for overtime. Approval only says which part of it counts.
async function requestOvertime(ctx: Access) {
  const input = ctx.body as Schema['RequestOvertime']
  const [shift] = await withMarks(ctx, [await byId(ctx, ctx.params.id)])
  check(ctx, shift.version)
  // Asked for already, not finished, or not later than planned.
  const offer = shift.overtimeOffer ?? fail(409, 'CONFLICT')
  const from = Date.parse(input.startsAt)
  const until = Date.parse(input.endsAt)
  if (!(from < until) || from % 60_000 || until % 60_000) fail(422, 'INVALID_SHIFT')
  if (from < Date.parse(offer.startsAt) || until > Date.parse(offer.endsAt)) fail(422, 'OUTSIDE_OVERTIME')
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_requests(tenant_id,member_id,kind,shift_id,shift_version,original_start,original_end,
      requested_start,requested_end,reason) VALUES($1,$2,'overtime',$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      ctx.tenant,
      ctx.member,
      shift.id,
      shift.version,
      shift.effectiveStartedAt ?? shift.startedAt,
      shift.effectiveEndedAt ?? shift.endedAt,
      new Date(from),
      new Date(until),
      clean(input.reason, 1000),
    ],
  )
  await notifyReviewers(ctx, id)
  return ok((await requests(ctx, ctx.member, id))[0], 201)
}

/**
 * Overtime by date, where the clock-out is recorded by itself: no record shows how long someone stayed, so they
 * say so. It stands beside the day's record. On a day without one, approval makes the shift.
 */
async function requestDayOvertime(ctx: Access) {
  const { date, startsAt, endsAt, reason } = ctx.body as Schema['RequestDayOvertime']
  const { timeZone } = await tenant(ctx)
  const policy = await workRules(ctx, ctx.member, date)
  const schedule = policy && autoSchedule(policy.rules)
  if (!policy || !schedule) fail(409, 'CONFLICT')
  const from = Date.parse(startsAt)
  const until = Date.parse(endsAt)
  if (!(from < until) || from % 60_000 || until % 60_000 || until - from > longestShift || until > Date.now())
    fail(422, 'INVALID_SHIFT')
  const start = new Date(from).toISOString()
  const end = new Date(until).toISOString()
  const { same } = await one<{ same: boolean }>(
    ctx.db,
    'SELECT ($1::timestamptz AT TIME ZONE $2)::date BETWEEN $3::date AND $3::date+1 AS same',
    [start, timeZone, date],
  )
  if (!same) fail(422, 'INVALID_SHIFT')
  const day = await plannedDay(ctx, policy.rules, schedule, date, timeZone)
  // Planned hours without a record are corrected, not added on top.
  if (day.working && from < day.endsAt && until > day.startsAt) fail(422, 'OUTSIDE_OVERTIME')
  await checkInterval(ctx, ctx.member, start, end)
  const { rows: asked } = await ctx.db.query<{ status: string; same: boolean }>(
    `SELECT status,coalesce(r.blocked_shift->>'workDate',s.work_date::text)=$3 AS same FROM staff_requests r
    LEFT JOIN staff_shifts s ON s.tenant_id=r.tenant_id AND s.id=r.shift_id
    WHERE r.tenant_id=$1 AND r.member_id=$2 AND (
      (r.status='pending' AND coalesce(r.blocked_shift->>'workDate',s.work_date::text)=$3)
      OR (r.kind='overtime' AND r.status IN ('pending','approved')
        AND tstzrange(r.requested_start,r.requested_end,'[)') && tstzrange($4::timestamptz,$5::timestamptz,'[)')))`,
    [ctx.tenant, ctx.member, date, start, end],
  )
  if (asked.some((row) => row.status === 'pending' && row.same)) fail(409, 'CONFLICT')
  if (asked.length) fail(409, 'SHIFT_OVERLAP')
  const { rows } = await ctx.db.query<{ id: string; end: Date | null }>(
    `SELECT id,effective_end AS "end" FROM staff_shifts WHERE tenant_id=$1 AND member_id=$2 AND work_date=$3
    ORDER BY effective_start DESC LIMIT 1`,
    [ctx.tenant, ctx.member, date],
  )
  if (rows[0] && !rows[0].end) fail(409, 'CONFLICT')
  const note = clean(reason, 1000)
  const { id } = rows[0]
    ? await one<{ id: string }>(
        ctx.db,
        `INSERT INTO staff_requests(tenant_id,member_id,kind,shift_id,shift_version,original_start,original_end,
          requested_start,requested_end,reason)
        SELECT tenant_id,member_id,'overtime',id,version,effective_start,effective_end,$3,$4,$5
        FROM staff_shifts WHERE tenant_id=$1 AND id=$2 RETURNING id`,
        [ctx.tenant, rows[0].id, start, end, note],
      )
    : await one<{ id: string }>(
        ctx.db,
        `INSERT INTO staff_requests(tenant_id,member_id,kind,blocked_at,blocked_shift,requested_start,
          requested_end,reason) VALUES($1,$2,'overtime',$4,$3,$4,$5,$6) RETURNING id`,
        [
          ctx.tenant,
          ctx.member,
          { mode: schedule.mode, workPolicyVersion: policy.version, policy, timeZone, workDate: date },
          start,
          end,
          note,
        ],
      )
  await notifyReviewers(ctx, id)
  return ok((await requests(ctx, ctx.member, id))[0], 201)
}

async function notifyReviewers(ctx: Access, id: string) {
  const { people } = reviewers(await loadLine(ctx, [ctx.member]), ctx.member)
  await notify(
    ctx,
    'correction',
    id,
    people.map((person) => person.id),
  )
  await audit(ctx, ctx.op, 'correctionRequests', id)
}

// No shift exists for a blocked clock-in. Approval creates it from the captured policy.
async function requestBlockedShift(ctx: Access) {
  const input = ctx.body as Schema['RequestBlockedShift']
  const { blockedAt, workDate, ...shift } = (await openBlock(ctx)) ?? fail(409, 'NO_BLOCKED_SHIFT')
  const start = new Date(input.requestedStart)
  if (!Number.isFinite(start.getTime()) || start.getTime() > Date.now()) fail(422, 'INVALID_SHIFT')
  const { same } = await one<{ same: boolean }>(
    ctx.db,
    'SELECT ($1::timestamptz AT TIME ZONE $2)::date=$3::date AS same',
    [start, shift.timeZone, workDate],
  )
  if (!same) fail(422, 'INVALID_SHIFT')
  await checkInterval(ctx, ctx.member, start.toISOString(), null)
  const { date } = await clockDay(ctx, localAt(shift.timeZone, start), (rules) =>
    rules.schedules.find((s) => s.mode === shift.mode),
  )
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_requests(tenant_id,member_id,blocked_at,blocked_shift,requested_start,reason)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [ctx.tenant, ctx.member, blockedAt, { ...shift, workDate: date }, start, clean(input.reason, 1000)],
  )
  await notifyReviewers(ctx, id)
  return ok((await requests(ctx, ctx.member, id))[0], 201)
}

/** Work on a missing day starts on that day, or before a night shift is over, and lasts no more than a day. */
export async function checkMissingDay(
  ctx: Access,
  day: { memberId: string; date: string; endsAt: Date },
  startedAt: string,
  endedAt: string,
) {
  const start = Date.parse(startedAt)
  const end = Date.parse(endedAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start > longestShift)
    fail(422, 'INVALID_SHIFT')
  const { inside } = await one<{ inside: boolean }>(
    ctx.db,
    `SELECT $2::timestamptz>=($3::date::timestamp AT TIME ZONE d.time_zone)
      AND $2::timestamptz<greatest($4::timestamptz,($3::date+1)::timestamp AT TIME ZONE d.time_zone) AS inside
    FROM staff_missing_days d WHERE d.tenant_id=$1 AND d.member_id=$5 AND d.work_date=$3::date`,
    [ctx.tenant, new Date(start), day.date, day.endsAt, day.memberId],
  )
  if (!inside) fail(422, 'INVALID_SHIFT')
  const times = { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
  await checkInterval(ctx, day.memberId, times.start, times.end)
  return times
}

// A day without a clock-in is asked for with both times. Approval creates the shift from the day's own policy.
async function requestMissingDay(ctx: Access) {
  const input = ctx.body as Schema['RequestMissingDay']
  const day =
    (await missingDays(ctx, { memberId: ctx.member, id: ctx.params.id }))[0] ?? fail(404, 'NOT_FOUND')
  check(ctx, day.version)
  if (day.requested) fail(409, 'CONFLICT')
  const { start, end } = await checkMissingDay(ctx, day, input.requestedStart, input.requestedEnd)
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_requests(tenant_id,member_id,day_id,blocked_at,blocked_shift,requested_start,requested_end,reason)
    SELECT tenant_id,member_id,id,starts_at,jsonb_build_object('mode',mode,'workPolicyVersion',work_policy_version,
      'policy',policy,'timeZone',time_zone,'workDate',work_date),$3,$4,$5
    FROM staff_missing_days WHERE tenant_id=$1 AND id=$2 RETURNING id`,
    [ctx.tenant, day.id, start, end, clean(input.reason, 1000)],
  )
  await notifyReviewers(ctx, id)
  return ok((await requests(ctx, ctx.member, id))[0], 201)
}

// Until a reviewer decides, the clock-out is added to the request, under the same limit as any other.
async function endBlockedShift(ctx: Access) {
  const row = (await requests(ctx, ctx.member, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
  check(ctx, row.version)
  if (!row.blockedAt || row.status !== 'pending' || row.requestedEnd || row.missed) fail(409, 'SHIFT_CLOSED')
  if (await outsideOffice(ctx)) fail(422, 'OUTSIDE_OFFICE')
  const now = new Date().toISOString()
  await checkInterval(ctx, ctx.member, row.requestedStart, now)
  await ctx.db.query(
    'UPDATE staff_requests SET requested_end=$3,version=version+1 WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, row.id, now],
  )
  await audit(ctx, ctx.op, 'correctionRequests', row.id)
  return ok((await requests(ctx, ctx.member, row.id))[0])
}

async function createBlockedShift(ctx: Access, row: CorrectionRequest) {
  await checkInterval(ctx, row.memberId, row.requestedStart, row.requestedEnd, undefined, row.missed)
  // Without a clock-out it goes on like a clock-in of that moment, and ends by itself where that is the rule.
  let autoEnd: Date | null = null
  if (!row.requestedEnd) {
    const { policy, date, zone } = await one<{
      policy: { rules: Schema['WorkRules'] }
      date: string
      zone: string
    }>(
      ctx.db,
      `SELECT blocked_shift->'policy' AS policy,blocked_shift->>'workDate' AS date,blocked_shift->>'timeZone' AS zone
      FROM staff_requests WHERE tenant_id=$1 AND id=$2`,
      [ctx.tenant, row.id],
    )
    const schedule = autoSchedule(policy.rules)
    const from = new Date(row.requestedStart)
    const day =
      schedule &&
      (await plannedDay({ ...ctx, member: row.memberId }, policy.rules, schedule, date, zone, from))
    if (day && day.working && day.endsAt > +from) autoEnd = new Date(day.endsAt)
  }
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_shifts(tenant_id,member_id,mode,location,work_policy_version,policy,time_zone,work_date,
      started_at,ended_at,effective_start,effective_end,auto_end)
    SELECT tenant_id,member_id,blocked_shift->>'mode','office',(blocked_shift->>'workPolicyVersion')::integer,
      blocked_shift->'policy',blocked_shift->>'timeZone',(blocked_shift->>'workDate')::date,
      requested_start,requested_end,requested_start,requested_end,$3
    FROM staff_requests WHERE tenant_id=$1 AND id=$2 RETURNING id`,
    [ctx.tenant, row.id, autoEnd],
  )
  await endDue(ctx, row.memberId)
  await ctx.db.query('DELETE FROM staff_blocks WHERE tenant_id=$1 AND member_id=$2 AND blocked_at=$3', [
    ctx.tenant,
    row.memberId,
    row.blockedAt,
  ])
  await audit(ctx, ctx.op, 'shifts', id)
  await presenceChanged(ctx, row.memberId)
  return id
}

async function decision(ctx: Access) {
  const row = (await requests(ctx, undefined, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
  await requireReview(ctx, row.memberId)
  check(ctx, row.version)
  if (row.status !== 'pending') fail(409, 'CONFLICT')
  await endDue(ctx, row.memberId)
  const input = ctx.body as Schema['ReviewCorrection']
  const approve = input.decision === 'approve'
  const note = input.reason !== undefined ? clean(input.reason, 1000) : null
  if (!approve && !note) fail(422, 'INVALID_INPUT')
  const shift = row.blockedAt || row.missingDate ? null : await byId(ctx, row.shiftId ?? '', row.memberId)
  // A stale request may still be rejected with an explanation. Only an
  // approval attempts to apply the requested times to the captured version.
  // A request for the start alone keeps the clock-out recorded since then, the one change it allows.
  const ended = shift && !row.requestedEnd ? (shift.effectiveEndedAt ?? shift.endedAt) : null
  const end = row.requestedEnd ?? ended
  if (approve && shift) {
    if (shift.version !== (row.shiftVersion ?? 0) + (ended ? 1 : 0)) fail(409, 'SHIFT_CHANGED')
    if (!row.overtime) await checkInterval(ctx, row.memberId, row.requestedStart, end, shift.id, shift.missed)
  }
  const now = new Date()
  const created = approve && !shift ? await createBlockedShift(ctx, row) : null
  await ctx.db.query(
    `UPDATE staff_requests SET status=$3,version=version+1,decided_at=$4,
    decided_by=$5,decision_reason=$6,shift_id=coalesce($7,shift_id) WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, row.id, approve ? 'approved' : 'rejected', now, ctx.member, note, created],
  )
  if (approve && shift && !row.overtime) {
    const { id } = await one<{ id: string }>(
      ctx.db,
      `INSERT INTO staff_corrections(tenant_id,shift_id,request_id,actor_id,
      reason,previous_start,previous_end,started_at,ended_at,decided_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        ctx.tenant,
        shift.id,
        row.id,
        ctx.member,
        note ?? row.reason,
        row.originalStart,
        row.originalEnd ?? ended,
        row.requestedStart,
        end,
        now,
      ],
    )
    await ctx.db.query(
      `UPDATE staff_shifts SET effective_start=$3,effective_end=$4,correction_id=$5,version=version+1
      WHERE tenant_id=$1 AND id=$2`,
      [ctx.tenant, shift.id, row.requestedStart, end, id],
    )
    await audit(ctx, ctx.op, 'corrections', id)
  }
  await notify(ctx, 'correction', row.id, [row.memberId])
  await audit(ctx, ctx.op, 'correctionRequests', row.id)
  return ok((await requests(ctx, row.memberId, row.id))[0])
}

/** The clock alone ends shifts with a recorded end, so whoever looks at one first writes it down. */
async function endDue(ctx: Access, memberId: string) {
  if (!(await autoShiftDue(ctx, memberId))) return
  due(ctx)
  if ((await endAutoShifts(ctx, memberId)).length) await presenceChanged(ctx, memberId)
}

export async function hours(ctx: Access): Promise<Reply> {
  await endDue(ctx, ctx.member)
  switch (ctx.op) {
    case 'listShifts': {
      const { from, to } = ctx.query
      if (from >= to) fail(422, 'INVALID_INPUT')
      const listed = page(ctx, await shiftList(ctx, ctx.member, undefined, { from, to }))
      return ok({ ...listed, items: await withMarks(ctx, listed.items) })
    }
    case 'getShift':
      return ok((await withMarks(ctx, [await byId(ctx, ctx.params.id)]))[0])
    case 'getCurrentShift':
      return ok(await current(ctx))
    case 'clockIn':
      return clockIn(ctx)
    case 'clockOut':
      return clockOut(ctx)
    case 'requestCorrection':
      return requestCorrection(ctx)
    case 'requestOvertime':
      return requestOvertime(ctx)
    case 'requestDayOvertime':
      return requestDayOvertime(ctx)
    case 'requestBlockedShift':
      return requestBlockedShift(ctx)
    case 'endBlockedShift':
      return endBlockedShift(ctx)
    case 'decideCorrection':
    case 'decideShiftReview':
      return decision(ctx)
    case 'getShiftReview':
      return ok(await review(ctx, ctx.params.id))
    case 'listMissingDays': {
      if (ctx.query.from >= ctx.query.to) fail(422, 'INVALID_INPUT')
      return ok(page(ctx, await myMissingDays(ctx)))
    }
    case 'requestMissingDay':
      return requestMissingDay(ctx)
    case 'listMyCorrections':
      return ok(page(ctx, await requests(ctx, ctx.member)))
    case 'listCorrections': {
      const list = await requests(ctx, undefined, undefined, await visibleIds(ctx), ctx.query.status)
      await audit(ctx, ctx.op, 'correctionRequests')
      return ok(page(ctx, list))
    }
    default:
      return fail(404, 'NOT_FOUND')
  }
}

export async function replayHours(ctx: Access, id: string): Promise<Reply> {
  if (ctx.op === 'clockIn' || ctx.op === 'clockOut')
    return ok(await byId(ctx, id), ctx.op === 'clockIn' ? 201 : 200)
  const decision = ctx.op === 'decideCorrection' || ctx.op === 'decideShiftReview'
  if (
    decision ||
    [
      'requestCorrection',
      'requestOvertime',
      'requestDayOvertime',
      'requestBlockedShift',
      'requestMissingDay',
      'endBlockedShift',
    ].includes(ctx.op)
  ) {
    const row = (await requests(ctx, decision ? undefined : ctx.member, id))[0] ?? fail(404, 'NOT_FOUND')
    if (decision) await requireReview(ctx, row.memberId)
    return ok(row, decision || ctx.op === 'endBlockedShift' ? 200 : 201)
  }
  return fail(404, 'NOT_FOUND')
}
