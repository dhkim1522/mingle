import type { Schema } from '@mingle/contracts'
import { leaveTypeNameSql } from './business-ledger'
import { overlap, scheduledWithin, scheduleMinutes } from './business-policy'
import type { Access, Company } from './core'
import { dayAfter, daysOff } from './holidays'
import { scheduledEnd, scheduledStart } from './missing-days'

const minute = 60_000
/** How many minutes someone may leave before the planned end, arrive after the planned start, or stay on, without a mark. */
const earlyLimit = 10
const arriveLimit = 10
const lateLimit = 30

type Hours = { date: string; startsAt: number; endsAt: number }
export type WorkRecord = {
  id: string
  date: string
  start: number
  end: number | null
  workdays: number[]
  schedule: Schema['Schedule'] | null
  /** The hours planned for the record's own work day, and for the day before. */
  own: Hours
  before: Hours
}
export type WorkLeave = {
  startsAt: number
  endsAt: number
  unit: Schema['LeavePeriod']['unit']
  name: string
  /** The work days it was counted for. */
  dates: string[]
  /** What it counts for on each of those days. */
  minutes: number[]
}
export type OvertimeRequest = {
  shiftId: string
  kind: 'correction' | 'overtime'
  status: 'pending' | 'approved'
  start: number
  end: number | null
  /** Empty when there was no record that day: approval then made the shift out of the request. */
  originalStart: number | null
  originalEnd: number | null
}
type Marks = Pick<Schema['Shift'], 'late' | 'leftEarly' | 'leave' | 'overtime' | 'overtimeOffer'>

const floor = (at: number) => Math.floor(at / minute) * minute
/**
 * The work day a record belongs to, by the rule missing days follow: a night worker who clocks in after
 * midnight is still on the hours that began the evening before.
 */
const dayOf = ({ own, before, start }: Pick<WorkRecord, 'own' | 'before' | 'start'>) =>
  start >= own.endsAt - 24 * 60 * minute ? own.date : before.date
const iso = (at: number) => new Date(at).toISOString()

/**
 * The hours a record stands for. One that was over before its day's hours began is still about the evening
 * before: a night shift entered after midnight, or extra work that ran past it.
 */
function hoursOf(record: WorkRecord) {
  const { schedule, own, before, end } = record
  if (!schedule) return own
  if (end === null) return dayOf(record) === own.date ? own : before
  const { start } = scheduleMinutes(schedule)
  const [hour, minutes] = (schedule.flexStartFrom ?? schedule.window.start).split(':').map(Number)
  const opens = own.startsAt + (hour * 60 + minutes - start) * minute
  return end <= opens ? before : own
}

/** The planned start and end of a day. Home, early leaves and overtime all count from these. */
function planOn(hours: Hours, schedule: Schema['Schedule'], records: WorkRecord[], leaves: WorkLeave[]) {
  const { startsAt, endsAt } = hours
  if (!schedule.flexStartFrom) return { startsAt, endsAt }
  // Flexible hours keep their length and move with the day's first clock-in.
  const first = floor(
    Math.min(
      ...records
        .filter((other) => dayOf(other) === hours.date && hoursOf(other).date === hours.date)
        .map((other) => other.start),
    ),
  )
  if (!Number.isFinite(first)) return { startsAt, endsAt }
  return {
    startsAt: first,
    endsAt: endsAt + first - startsAt - leaveBefore(hours, first, schedule, leaves),
  }
}

/** The planned hours of a record still in progress. */
export function activePlan(record: WorkRecord, records: WorkRecord[], leaves: WorkLeave[]) {
  const { schedule } = record
  return schedule && planOn(hoursOf(record), schedule, records, leaves)
}

/**
 * Whether approved leave kept someone away past the last arrival time and is over by now. A break next to the
 * leave belongs to it, as in the planned end. Leave is asked for on the published hours, so it cannot begin
 * before them even when the last arrival time does.
 */
export function backFromLeave(
  days: Pick<WorkRecord, 'own' | 'before'>,
  schedule: Schema['Schedule'],
  now: number,
  leaves: WorkLeave[],
) {
  if (!schedule.flexStartTo) return false
  const hours = dayOf({ ...days, start: now }) === days.own.date ? days.own : days.before
  const { start, breaks } = scheduleMinutes(schedule)
  const [hour, minutes] = schedule.flexStartTo.split(':').map(Number)
  const latest = hour * 60 + minutes
  const local = (at: number) => start + (at - hours.startsAt) / minute
  return leaves.some(({ startsAt, endsAt }) => {
    const from = local(startsAt)
    const to = local(endsAt)
    const joined = breaks.filter((pause) => from <= pause.end && to >= pause.start)
    return (
      endsAt <= now &&
      Math.min(from, ...joined.map((pause) => pause.start)) <= Math.max(latest, start) &&
      Math.max(to, ...joined.map((pause) => pause.end)) > latest
    )
  })
}

/**
 * The time between clock-in and clock-out without the breaks, as home shows a finished day (dayWorked in
 * home-day.ts). Nobody knows it before the clock-out.
 */
export function workedMinutes({ schedule, own, start, end }: WorkRecord) {
  if (!schedule || end === null) return undefined
  const shift = scheduleMinutes(schedule)
  // Minutes since midnight of the record's work day.
  const local = (at: number) => shift.start + (floor(at) - own.startsAt) / minute
  const [from, to] = [local(start), local(end)]
  const day = 24 * 60
  let midnight = Math.floor(from / day) * day
  // After midnight a night shift still has the breaks of the evening before.
  if (schedule.window.endsNextDay && from - midnight < shift.end - day) midnight -= day
  return shift.breaks.reduce(
    (worked, pause) => worked - overlap(from, to, midnight + pause.start, midnight + pause.end),
    to - from,
  )
}

/** Whether overtime was asked for next to the record, on a day whose clock-out is recorded by itself. */
const beside = ({ start, end, originalStart, originalEnd }: OvertimeRequest) =>
  originalStart !== null &&
  originalEnd !== null &&
  (start >= originalEnd || (end !== null && end <= originalStart))

/**
 * What a record says beside its times. `records` are all of the same member's around it. A list of everybody's
 * records does not offer overtime to ask for, and goes without the work it takes.
 */
export function shiftMarks(
  record: WorkRecord,
  records: WorkRecord[],
  closed: Set<string>,
  leaves: WorkLeave[],
  requests: OvertimeRequest[],
  offers = true,
): Marks {
  const { schedule } = record
  if (!schedule) return {}
  const start = floor(record.start)
  const hours = hoursOf(record)
  const working = record.workdays.includes(new Date(hours.date).getUTCDay() || 7) && !closed.has(hours.date)
  const { startsAt, endsAt } = planOn(hours, schedule, records, leaves)
  const marks: Marks = {}

  // Only the first record of the day can begin it late. Flexible hours begin with the clock-in itself.
  const first = () => !records.some((other) => other.start < record.start && dayOf(other) === hours.date)
  if (working && start - startsAt > arriveLimit * minute && first()) {
    const from = startAfterLeave(hours, { startsAt, endsAt }, schedule, leaves)
    const { until } = endAfterLeave(hours, { startsAt, endsAt }, schedule, leaves)
    if (start < until && start - from > arriveLimit * minute) marks.late = true
  }
  if (record.end === null) return marks
  const end = floor(record.end)

  // Only the last record of the day can end it early.
  const last = () => !records.some((other) => other.start > record.start && dayOf(other) === hours.date)
  if (working && end > startsAt && endsAt - end > earlyLimit * minute && last()) {
    const { until, leave } = endAfterLeave(hours, { startsAt, endsAt }, schedule, leaves)
    if (until - end > earlyLimit * minute) marks.leftEarly = true
    else if (leave) marks.leave = { unit: leave.unit, leaveTypeName: leave.name }
  }

  const own = requests.filter((request) => request.shiftId === record.id)
  const waiting = own.find((request) => request.status === 'pending')
  const accepted = own.filter((request) => request.status === 'approved' && request.kind === 'overtime')
  const approved = accepted.find((request) => !beside(request))
  // Time beside the record adds up. Within it, the last approval replaces the one before.
  const shown =
    waiting?.kind === 'overtime' ? [waiting] : [...accepted.filter(beside), ...(approved ? [approved] : [])]
  const counted = shown
    .map((request) =>
      beside(request)
        ? { from: request.start, until: request.end ?? request.start }
        : // A correction approved later may have shortened the record. Overtime never counts beyond it.
          { from: Math.max(request.start, start), until: Math.min(request.end ?? end, end) },
    )
    .filter(({ from, until }) => until > from)
  if (counted.length)
    marks.overtime = {
      status: shown[0].status,
      startsAt: iso(Math.min(...counted.map(({ from }) => from))),
      endsAt: iso(Math.max(...counted.map(({ until }) => until))),
      minutes: counted.reduce((sum, { from, until }) => sum + (until - from) / minute, 0),
    }
  if (!offers) return marks
  const from = working ? Math.max(start, endsAt) : start
  // A record corrected to run longer may now hold time that was approved beside it.
  const counts = accepted.some(
    (request) => beside(request) && request.start < end && (request.end ?? 0) > from,
  )
  // Once approved, only time the record has gained since then is worth asking for again.
  const gained =
    !approved ||
    record.end > (approved.originalEnd ?? approved.end ?? 0) ||
    (!working && record.start < (approved.originalStart ?? approved.start))
  if (!waiting && gained && !counts && end - from > lateLimit * minute)
    marks.overtimeOffer = {
      startsAt: iso(from),
      endsAt: iso(end),
      ...(working ? { plannedStart: iso(startsAt), plannedEnd: iso(endsAt) } : {}),
    }
  return marks
}

/**
 * How much of the planned hours approved leave had already used up at the first clock-in. A break that the
 * leave runs into, or that led up to it, is over by then as well. Time in between without leave still counts.
 */
function leaveBefore(hours: Hours, first: number, schedule: Schema['Schedule'], leaves: WorkLeave[]) {
  const shift = scheduleMinutes(schedule)
  const local = (at: number) => shift.start + (at - hours.startsAt) / minute
  const arrival = local(first)
  let used = 0
  let counted = shift.start
  const taken = leaves
    .map(({ startsAt, endsAt }) => ({ from: local(startsAt), to: Math.min(local(endsAt), arrival) }))
    .filter(({ from, to }) => from < to && to > shift.start && from < shift.end)
    .sort((a, b) => a.from - b.from)
  for (const { from, to } of taken) {
    used += scheduledWithin(shift, Math.max(from, counted), Math.max(to, counted))
    counted = Math.max(counted, to)
  }
  for (const pause of shift.breaks)
    if (taken.some(({ from, to }) => from <= pause.end && to >= pause.start))
      used += overlap(shift.start, arrival, pause.start, pause.end)
  return used * minute
}

/** The planned start once approved leave, and a break right after it, have been taken off. */
function startAfterLeave(
  hours: Hours,
  planned: { startsAt: number; endsAt: number },
  schedule: Schema['Schedule'],
  leaves: WorkLeave[],
) {
  const { start, breaks } = scheduleMinutes(schedule)
  const pauses = breaks.map((pause) => ({
    startsAt: hours.startsAt + (pause.start - start) * minute,
    endsAt: hours.startsAt + (pause.end - start) * minute,
  }))
  let from = planned.startsAt
  for (let moved = true; moved; ) {
    // A break only counts once leave has reached it.
    const next = [...leaves, ...(from > planned.startsAt ? pauses : [])].find(
      ({ startsAt, endsAt }) => startsAt <= from && endsAt > from,
    )
    moved = !!next
    if (next) from = next.endsAt
  }
  return from
}

/** The planned end once approved leave, and a break right before it, have been taken off. */
function endAfterLeave(
  hours: Hours,
  planned: { startsAt: number; endsAt: number },
  schedule: Schema['Schedule'],
  leaves: WorkLeave[],
) {
  const { start, breaks } = scheduleMinutes(schedule)
  const pauses = breaks.map((pause) => ({
    from: hours.startsAt + (pause.start - start) * minute,
    to: hours.startsAt + (pause.end - start) * minute,
  }))
  let until = planned.endsAt
  let leave: WorkLeave | undefined
  for (let moved = true; moved; ) {
    moved = false
    for (const taken of leaves) {
      const wholeDay = taken.unit === 'day' && taken.dates.includes(hours.date)
      const from = wholeDay ? Math.min(taken.startsAt, planned.startsAt) : taken.startsAt
      // Leave is asked for on the published hours, which flexible ones may have moved away from.
      if (from < until && (wholeDay || taken.endsAt >= Math.min(until, hours.endsAt))) {
        until = from
        leave ??= taken
        moved = true
      }
    }
    const pause = leave && pauses.find(({ from, to }) => from < until && to >= until)
    if (pause) {
      until = pause.from
      moved = true
    }
  }
  return { until, leave }
}

const hoursSql = (schedule: string, date: string, zone: string) => `jsonb_build_object('date',${date},
    'startsAt',extract(epoch FROM ${scheduledStart(schedule, date, zone)})*1000,
    'endsAt',extract(epoch FROM ${scheduledEnd(schedule, date, zone)})*1000)`

const epoch = (value: string) => `floor(extract(epoch FROM ${value})*1000)::float8`

/** Reads each different text once. Thousands of records share a few schedules. */
function readOnce<T>() {
  const known = new Map<string, T>()
  return (text: string) => {
    const value = known.get(text) ?? (JSON.parse(text) as T)
    known.set(text, value)
    return value
  }
}

/**
 * Everything the members of the listed shifts recorded around them, from the day before each one's first to the
 * day after the last. `listed` is a condition on staff_shifts, with its parameters from $2 on. The rows are plain
 * text and numbers: the driver reads a long list in one go, and everybody else waits for as long as that takes.
 */
export async function recordsAround(ctx: Company, listed: string, params: unknown[]) {
  const { rows } = await ctx.db.query<{
    id: string
    memberId: string
    date: string
    dateBefore: string
    startsOn: string
    start: number
    end: number | null
    workdays: string
    schedule: string | null
    from: number
    until: number
    fromBefore: number
    untilBefore: number
  }>(
    `SELECT s.id,s.member_id AS "memberId",s.work_date::text AS date,(s.work_date-1)::text AS "dateBefore",
      (s.effective_start AT TIME ZONE s.time_zone)::date::text AS "startsOn",${epoch('s.effective_start')} AS start,
      -- A recorded end that has come counts even before somebody writes it down.
      ${epoch('coalesce(s.effective_end,CASE WHEN s.auto_end<=now() THEN s.auto_end END)')} AS "end",
      coalesce(s.policy#>>'{rules,workdays}','[]') AS workdays,plan.value::text AS schedule,
      ${epoch(scheduledStart('plan.value', 's.work_date', 's.time_zone'))} AS "from",
      ${epoch(scheduledEnd('plan.value', 's.work_date', 's.time_zone'))} AS until,
      ${epoch(scheduledStart('plan.value', '(s.work_date-1)', 's.time_zone'))} AS "fromBefore",
      ${epoch(scheduledEnd('plan.value', '(s.work_date-1)', 's.time_zone'))} AS "untilBefore"
    FROM (SELECT member_id,min(work_date)-1 AS first,max(work_date)+1 AS last FROM staff_shifts
      WHERE tenant_id=$1 AND ${listed} GROUP BY member_id) around
    JOIN staff_shifts s ON s.tenant_id=$1 AND s.member_id=around.member_id
      AND s.work_date BETWEEN around.first AND around.last
    LEFT JOIN LATERAL (SELECT value FROM jsonb_array_elements(s.policy#>'{rules,schedules}')
      WHERE value->>'mode'=s.mode LIMIT 1) plan ON true
    ORDER BY s.work_date,s.effective_start,s.id`,
    [ctx.tenant, ...params],
  )
  const workdays = readOnce<number[]>()
  const schedules = readOnce<Schema['Schedule']>()
  return rows.map((row): WorkRecord & { memberId: string; startsOn: string } => ({
    id: row.id,
    memberId: row.memberId,
    date: row.date,
    startsOn: row.startsOn,
    start: row.start,
    end: row.end,
    workdays: workdays(row.workdays),
    schedule: row.schedule === null ? null : schedules(row.schedule),
    own: { date: row.date, startsAt: row.from, endsAt: row.until },
    before: { date: row.dateBefore, startsAt: row.fromBefore, endsAt: row.untilBefore },
  }))
}

/** The members' approved leave that may touch the work days from `from` to `through`. */
export async function approvedLeaves(
  ctx: Company,
  members: string[],
  from: string,
  through: string,
): Promise<(WorkLeave & { memberId: string })[]> {
  const { rows } = await ctx.db.query<
    Omit<WorkLeave, 'startsAt' | 'endsAt'> & { memberId: string; startsAt: Date; endsAt: Date }
  >(
    `SELECT l.member_id AS "memberId",l.starts_at AS "startsAt",l.ends_at AS "endsAt",l.unit,${leaveTypeNameSql} AS name,
        ARRAY(SELECT slot->>'date' ${slots}) AS dates,ARRAY(SELECT (slot->>'minutes')::int ${slots}) AS minutes
      FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
      WHERE l.tenant_id=$1 AND l.member_id=ANY($2::text[]) AND a.state='approved' AND l.cancelled_at IS NULL
        AND l.starts_at<($4::date+3)::timestamptz AND l.ends_at>($3::date-2)::timestamptz
      ORDER BY l.starts_at,l.id`,
    [ctx.tenant, members, from, through],
  )
  return rows.map((row) => ({ ...row, startsAt: +row.startsAt, endsAt: +row.endsAt }))
}
const slots = `FROM jsonb_array_elements(l.portions) WITH ORDINALITY part(value,n),
  jsonb_array_elements(part.value->'days') WITH ORDINALITY day(slot,n) ORDER BY part.n,day.n`

/** Whether the member may clock in after the last arrival time, because approved leave has just ended. */
export async function mayArriveLate(
  ctx: Access,
  schedule: Schema['Schedule'],
  date: string,
  zone: string,
  now: Date,
) {
  const { rows } = await ctx.db.query<Pick<WorkRecord, 'own' | 'before'>>(
    `SELECT ${hoursSql('$1::jsonb', '$2::date', '$3')} AS own,${hoursSql('$1::jsonb', '($2::date-1)', '$3')} AS before`,
    [JSON.stringify(schedule), date, zone],
  )
  return backFromLeave(
    rows[0],
    schedule,
    +now,
    await approvedLeaves(ctx, [ctx.member], dayAfter(date, -1), date),
  )
}

const recordsOf = (ctx: Access, ids: string[]) =>
  recordsAround(ctx, 'member_id=$2 AND id=ANY($3::text[])', [ctx.member, ids])

/** When the shift in progress is planned to start and end. */
export async function activeHours(ctx: Access, id: string) {
  const records = await recordsOf(ctx, [id])
  const record = records.find((one) => one.id === id)
  if (!record) return undefined
  const leaves = record.schedule?.flexStartFrom
    ? await approvedLeaves(ctx, [ctx.member], dayAfter(record.date, -1), record.date)
    : []
  const plan = activePlan(record, records, leaves)
  const { rows } = await ctx.db.query<{ end: Date }>(
    'SELECT auto_end AS "end" FROM staff_shifts WHERE tenant_id=$1 AND id=$2 AND auto_end IS NOT NULL',
    [ctx.tenant, id],
  )
  if (plan && rows[0]) return { startsAt: iso(plan.startsAt), endsAt: rows[0].end.toISOString() }
  return plan ? { startsAt: iso(plan.startsAt), endsAt: iso(plan.endsAt) } : undefined
}

/** Whether the company's schedule and days off leave this date a work day. */
export const isWorkday = async (ctx: Company, rules: Schema['WorkRules'], date: string) =>
  rules.workdays.includes(new Date(date).getUTCDay() || 7) && !(await daysOff(ctx, date, date)).length

/** The hours a clock-in at this moment, or a request about this date, belongs to. Leave is already taken off. */
export async function plannedDay(
  ctx: Pick<Access, 'db' | 'tenant' | 'member'>,
  rules: Schema['WorkRules'],
  schedule: Schema['Schedule'],
  date: string,
  zone: string,
  now?: Date,
) {
  const { rows } = await ctx.db.query<Pick<WorkRecord, 'own' | 'before'>>(
    `SELECT ${hoursSql('$1::jsonb', '$2::date', '$3')} AS own,${hoursSql('$1::jsonb', '($2::date-1)', '$3')} AS before`,
    [JSON.stringify(schedule), date, zone],
  )
  const [days] = rows
  const hours = now && dayOf({ ...days, start: +now }) !== days.own.date ? days.before : days.own
  const working = await isWorkday(ctx, rules, hours.date)
  const leaves = await approvedLeaves(ctx, [ctx.member], dayAfter(hours.date, -1), hours.date)
  const { until, leave } = endAfterLeave(hours, hours, schedule, leaves)
  const startsAt = startAfterLeave(hours, hours, schedule, leaves)
  return { working, startsAt, endsAt: until, off: !!leave && until <= startsAt }
}

/** Approved leave moves the recorded end of a shift that ends by itself. A corrected end is left alone. */
export async function moveAutoEnds(source: Access, member: string) {
  const ctx = { ...source, member }
  const { rows } = await ctx.db.query<{
    id: string
    rules: Schema['WorkRules']
    schedule: Schema['Schedule']
    date: string
    zone: string
    start: Date
    end: Date
  }>(
    `SELECT s.id,s.policy->'rules' AS rules,plan.value AS schedule,s.work_date::text AS date,s.time_zone AS zone,
      s.effective_start AS start,s.auto_end AS "end"
    FROM staff_shifts s CROSS JOIN LATERAL (SELECT value FROM jsonb_array_elements(s.policy#>'{rules,schedules}')
      WHERE value->>'mode'=s.mode LIMIT 1) plan
    WHERE s.tenant_id=$1 AND s.member_id=$2 AND s.auto_end IS NOT NULL
      AND (s.effective_end IS NULL OR s.effective_end=s.auto_end) AND EXISTS (
        SELECT 1 FROM leave_requests l WHERE l.tenant_id=s.tenant_id AND l.member_id=s.member_id
          AND l.starts_at<s.auto_end+interval '1 day' AND l.ends_at>s.effective_start-interval '1 day')`,
    [ctx.tenant, member],
  )
  for (const { id, rules, schedule, date, zone, start, end } of rows) {
    const { endsAt, off } = await plannedDay(ctx, rules, schedule, date, zone, start)
    // Leave approved for time that was worked, or for the whole day, leaves the record as it is.
    if (off || endsAt === +end || endsAt <= +start) continue
    await ctx.db.query(
      `UPDATE staff_shifts SET auto_end=$3,effective_end=CASE WHEN $3<=now() THEN $3::timestamptz END,version=version+1
      WHERE tenant_id=$1 AND id=$2`,
      [ctx.tenant, id, new Date(endsAt)],
    )
  }
}

/** What these shifts wait for, and the overtime approved on them. The latest decision comes first. */
export async function overtimeRequests(ctx: Company, shifts: string[]): Promise<OvertimeRequest[]> {
  const { rows } = await ctx.db.query<
    Pick<OvertimeRequest, 'shiftId' | 'kind' | 'status'> & {
      start: Date
      end: Date | null
      originalStart: Date | null
      originalEnd: Date | null
    }
  >(
    `SELECT shift_id AS "shiftId",kind,status,requested_start AS start,requested_end AS "end",
      original_start AS "originalStart",original_end AS "originalEnd"
    FROM staff_requests WHERE tenant_id=$1 AND shift_id=ANY($2::text[])
      AND (status='pending' OR (status='approved' AND kind='overtime'))
    ORDER BY decided_at DESC,id`,
    [ctx.tenant, shifts],
  )
  return rows.map((row) => ({
    ...row,
    start: +row.start,
    end: row.end && +row.end,
    originalStart: row.originalStart && +row.originalStart,
    originalEnd: row.originalEnd && +row.originalEnd,
  }))
}

/** Adds late arrivals, early leaves and overtime to one member's own shifts, from the records as they are now. */
export async function withMarks(ctx: Access, shifts: Schema['Shift'][]): Promise<Schema['Shift'][]> {
  if (!shifts.length) return shifts
  const ids = shifts.map(({ id }) => id)
  const records = await recordsOf(ctx, ids)
  if (!records.length) return shifts
  const from = dayAfter(records[0].date, -1)
  const through = records[records.length - 1].date
  const closed = new Set((await daysOff(ctx, from, through)).map(({ date }) => date))
  const leaves = await approvedLeaves(ctx, [ctx.member], from, through)
  const asked = await overtimeRequests(ctx, ids)
  const byId = new Map(records.map((record) => [record.id, record]))
  return shifts.map((shift) => {
    const record = byId.get(shift.id)
    return record ? { ...shift, ...shiftMarks(record, records, closed, leaves, asked) } : shift
  })
}

/** How long before hours that begin at midnight, or soon after it, a clock-in already belongs to them. */
const eveMinutes = 120
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
/** Whether a clock-in at this time of the evening already belongs to hours that start at `start` the next day. */
export const opensTonight = (time: string, start: string) =>
  1440 - minutesOf(time) + minutesOf(start) <= eveMinutes
