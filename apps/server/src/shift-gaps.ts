import type { Schema } from '@mingle/contracts'
import { type Access, audit, check, clean, empty, fail, notify, ok, one, type Reply, tag } from './core'
import { missedShift } from './missed-shift'
import { type MissingDay, missingDays, scheduledEnd } from './missing-days'
import { presenceChanged } from './presence'
import { attendanceStaff, includes, loadLine, type ReviewLine, teamName } from './review-line'
import { byId, checkInterval, checkMissingDay, longestShift, myReviews, waitingRequests } from './staff-hours'

export const gapOperations = new Set(['listShiftGaps', 'remindShiftGaps', 'resolveShiftGap'])

type Gap = Omit<Schema['ShiftGap'], 'displayName' | 'teamName'>
type Where = { id?: string; from?: string; to?: string }

async function openShifts(ctx: Access, { id, from, to }: Where): Promise<Gap[]> {
  const { rows } = await ctx.db.query<{
    id: string
    memberId: string
    version: number
    date: string
    startedAt: Date
    endsAt: Date | null
  }>(
    `SELECT s.id,s.member_id AS "memberId",s.version,s.work_date::text AS date,s.effective_start AS "startedAt",
      (SELECT ${scheduledEnd('plan', 's.work_date', 's.time_zone')} FROM jsonb_array_elements(s.policy#>'{rules,schedules}') plan
        WHERE plan->>'mode'=s.mode LIMIT 1) AS "endsAt"
    FROM staff_shifts s WHERE s.tenant_id=$1 AND ($2::text IS NULL OR s.id=$2)
      AND ($3::date IS NULL OR s.work_date>=$3) AND ($4::date IS NULL OR s.work_date<$4) AND ${missedShift('s')}
      AND NOT EXISTS (SELECT 1 FROM staff_requests r WHERE r.tenant_id=s.tenant_id AND r.shift_id=s.id AND r.status='pending')`,
    [ctx.tenant, id, from, to],
  )
  return rows.map(({ version, startedAt, endsAt, ...row }) => ({
    ...row,
    kind: 'clockOut',
    etag: tag(version),
    startsAt: startedAt.toISOString(),
    // Someone who came in after the planned hours has no time to suggest.
    ...(endsAt && endsAt > startedAt ? { endsAt: endsAt.toISOString() } : {}),
  }))
}
const openDay = ({ result, requested }: MissingDay) => !result && !requested
const asGap = (day: MissingDay): Gap => ({
  id: day.id,
  memberId: day.memberId,
  date: day.date,
  kind: 'clockIn',
  etag: tag(day.version),
  startsAt: day.startsAt.toISOString(),
  endsAt: day.endsAt.toISOString(),
})

const mine = (ctx: Access, line: ReviewLine, memberId: string) =>
  includes(attendanceStaff(line, memberId), ctx.member)

type Week = { from: string; through: string; to: string }
/** Last week, Monday to Sunday, in the company's time zone. */
const lastWeek = (ctx: Access) =>
  one<Week>(
    ctx.db,
    `SELECT (monday-7)::text AS from,(monday-1)::text AS through,monday::text AS to FROM (
      SELECT date_trunc('week',now() AT TIME ZONE time_zone)::date AS monday FROM tenants WHERE id=$1) week`,
    [ctx.tenant],
  )
/** A cheap look at whether anyone's record may be missing between two days. The list itself decides. */
export const anyGap = (tenant: string, from: string, to: string) =>
  `(EXISTS (SELECT 1 FROM staff_missing_days d WHERE d.tenant_id=${tenant} AND d.result IS NULL
      AND d.work_date>=${from} AND d.work_date<${to})
    OR EXISTS (SELECT 1 FROM staff_shifts s WHERE s.tenant_id=${tenant} AND s.work_date>=${from}
      AND s.work_date<${to} AND ${missedShift('s')}))`

const weekGaps = async (ctx: Access, week: Week) => [
  ...(await openShifts(ctx, week)),
  ...(await missingDays(ctx, week)).filter(openDay).map(asGap),
]
/** Records missing last week among the people this person settles attendance for. Requested ones are left out. */
async function list(ctx: Access): Promise<Schema['ShiftGaps']> {
  const week = await lastWeek(ctx)
  const found = await weekGaps(ctx, week)
  const line = found.length ? await loadLine(ctx, memberIds(found)) : undefined
  return line
    ? listed(ctx, week, found, line)
    : { from: week.from, through: week.through, people: 0, items: [] }
}
const memberIds = (rows: { memberId: string }[]) => [...new Set(rows.map((row) => row.memberId))]
function listed(ctx: Access, { from, through }: Week, found: Gap[], line: ReviewLine): Schema['ShiftGaps'] {
  const handled = new Map<string, boolean>()
  const items = found
    .filter(({ memberId }) => {
      const allowed = handled.get(memberId) ?? mine(ctx, line, memberId)
      handled.set(memberId, allowed)
      return allowed
    })
    .map((gap) => ({
      ...gap,
      displayName: line.people.get(gap.memberId)?.name ?? '',
      teamName: teamName(line, gap.memberId),
    }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.displayName.localeCompare(b.displayName, 'ko'))
  return { from, through, people: new Set(items.map((gap) => gap.memberId)).size, items }
}

/** What home shows of other people's attendance. The caller has already seen that there may be some. */
export async function homeShifts(
  ctx: Access,
  { waiting, gaps, ...week }: Week & { waiting: boolean; gaps: boolean },
): Promise<Pick<Schema['Home'], 'shiftGaps' | 'shiftReviews'>> {
  const asked = waiting ? await waitingRequests(ctx) : []
  const found = gaps ? await weekGaps(ctx, week) : []
  if (!asked.length && !found.length) return { shiftReviews: [] }
  const line = await loadLine(ctx, memberIds([...asked, ...found]))
  const { from, through, people } = listed(ctx, week, found, line)
  return {
    ...(people ? { shiftGaps: { from, through, people } } : {}),
    shiftReviews: myReviews(ctx, line, asked),
  }
}

/**
 * One notice per person and day, about their latest missing record. Their own list shows the rest. Any reminder
 * sent today counts, whichever day it named; the notice that a manager has filled a record in does not.
 */
async function remind(ctx: Access): Promise<Schema['ShiftGapReminder']> {
  const latest = new Map<string, string>()
  const { items } = await list(ctx)
  for (const { memberId, id } of items) if (!latest.has(memberId)) latest.set(memberId, id)
  const { rows } = await ctx.db.query<{ id: string }>(
    `SELECT m.id FROM members m JOIN accounts a ON a.id=m.account_id JOIN tenants t ON t.id=m.tenant_id
    WHERE m.tenant_id=$1 AND m.id=ANY($2::text[]) AND m.status='active' AND NOT a.archived
      AND NOT EXISTS (SELECT 1 FROM notices n CROSS JOIN LATERAL (
          SELECT (SELECT min(c.decided_at) FROM staff_corrections c WHERE c.tenant_id=s.tenant_id
            AND c.shift_id=s.id AND c.request_ref IS NULL) AS settled
          FROM staff_shifts s WHERE s.tenant_id=n.tenant_id AND s.id=n.target_id AND s.member_id=n.member_id
          UNION ALL SELECT d.resolved_at FROM staff_missing_days d
          WHERE d.tenant_id=n.tenant_id AND d.id=n.target_id AND d.member_id=n.member_id) gap
        WHERE n.tenant_id=m.tenant_id AND n.member_id=m.id AND n.kind='correction'
          AND (gap.settled IS NULL OR gap.settled>n.created_at)
          AND (n.created_at AT TIME ZONE t.time_zone)::date=(clock_timestamp() AT TIME ZONE t.time_zone)::date)`,
    [ctx.tenant, [...latest.keys()]],
  )
  for (const { id } of rows) await notify(ctx, 'correction', latest.get(id) ?? '', [id])
  await audit(ctx, ctx.op, 'shiftGaps')
  return { count: rows.length }
}

async function endShift(ctx: Access, gap: Gap, endedAt: string, reason: string) {
  const shift = await byId(ctx, gap.id, gap.memberId)
  const start = shift.effectiveStartedAt ?? shift.startedAt
  const end = new Date(endedAt)
  if (!Number.isFinite(end.getTime()) || end.getTime() - Date.parse(start) > longestShift)
    fail(422, 'INVALID_SHIFT')
  await checkInterval(ctx, gap.memberId, start, end.toISOString(), shift.id)
  const { id } = await one<{ id: string }>(
    ctx.db,
    `INSERT INTO staff_corrections(tenant_id,id,request_id,shift_id,actor_id,reason,previous_start,started_at,
      ended_at,decided_at)
    SELECT $1,own.id,own.id,$2,$3,$4,$5,$5,$6,date_trunc('milliseconds',clock_timestamp())
    FROM (SELECT gen_random_uuid()::text AS id) own RETURNING id`,
    [ctx.tenant, shift.id, ctx.member, reason, start, end],
  )
  await ctx.db.query(
    'UPDATE staff_shifts SET effective_end=$3,correction_id=$4,version=version+1 WHERE tenant_id=$1 AND id=$2',
    [ctx.tenant, shift.id, end, id],
  )
  await audit(ctx, ctx.op, 'corrections', id, 'allowed', reason)
}

async function settleDay(
  ctx: Access,
  day: MissingDay,
  times: { start: string; end: string } | undefined,
  reason: string,
) {
  if (times) {
    const { id } = await one<{ id: string }>(
      ctx.db,
      `INSERT INTO staff_shifts(tenant_id,member_id,mode,location,work_policy_version,policy,time_zone,work_date,
        started_at,ended_at,effective_start,effective_end)
      SELECT tenant_id,member_id,mode,'office',work_policy_version,policy,time_zone,work_date,$3,$4,$3,$4
      FROM staff_missing_days WHERE tenant_id=$1 AND id=$2 RETURNING id`,
      [ctx.tenant, day.id, times.start, times.end],
    )
    await audit(ctx, ctx.op, 'shifts', id, 'allowed', reason)
  }
  await ctx.db.query(
    `UPDATE staff_missing_days SET result=$3,resolved_by=$4,reason=$5,version=version+1,
      resolved_at=date_trunc('milliseconds',clock_timestamp()) WHERE tenant_id=$1 AND id=$2`,
    [ctx.tenant, day.id, times ? 'worked' : 'absent', ctx.member, reason],
  )
  await audit(ctx, ctx.op, 'missingDays', day.id, 'allowed', reason)
}

// For someone who cannot ask any more, such as after leaving. The member's own request always comes first.
async function resolve(ctx: Access): Promise<Reply> {
  const { id } = ctx.params
  const { result, startedAt, endedAt, reason } = ctx.body as Schema['ResolveShiftGap']
  const day = (await missingDays(ctx, { id }))[0]
  const gap = day ? asGap(day) : (await openShifts(ctx, { id }))[0]
  if (!gap) {
    // Settled or requested meanwhile. Whoever may not see it gets the same answer as for an unknown one.
    const known = await ctx.db.query<{ member_id: string }>(
      `SELECT member_id FROM staff_shifts WHERE tenant_id=$1 AND id=$2
      UNION ALL SELECT member_id FROM staff_missing_days WHERE tenant_id=$1 AND id=$2`,
      [ctx.tenant, id],
    )
    if (!known.rows[0] || !mine(ctx, await loadLine(ctx, [known.rows[0].member_id]), known.rows[0].member_id))
      fail(404, 'NOT_FOUND')
    return fail(409, 'CONFLICT')
  }
  if (!mine(ctx, await loadLine(ctx, [gap.memberId]), gap.memberId)) fail(404, 'NOT_FOUND')
  check(ctx, day?.version ?? Number(gap.etag.slice(2, -1)))
  if (day && !openDay(day)) fail(409, 'CONFLICT')
  const note = clean(reason, 1000)
  if (day) {
    if (result === 'worked' && !(startedAt && endedAt)) fail(422, 'INVALID_SHIFT')
    const times =
      result === 'worked' ? await checkMissingDay(ctx, day, startedAt ?? '', endedAt ?? '') : undefined
    await settleDay(ctx, day, times, note)
  } else {
    // The person did clock in that day, so only the end can be missing.
    if (result !== 'worked' || !endedAt) fail(422, 'INVALID_SHIFT')
    await endShift(ctx, gap, endedAt, note)
  }
  await presenceChanged(ctx, gap.memberId)
  await notify(ctx, 'correction', id, [gap.memberId])
  return empty
}

export async function gaps(ctx: Access): Promise<Reply> {
  if (ctx.op === 'resolveShiftGap') return resolve(ctx)
  if (ctx.op === 'remindShiftGaps') return ok(await remind(ctx))
  const found = await list(ctx)
  if (found.items.length) await audit(ctx, ctx.op, 'shiftGaps')
  return ok(found)
}
export const replayGaps = (ctx: Access, id: string): Reply =>
  ctx.op === 'remindShiftGaps' ? ok({ count: Number(id) }) : empty
