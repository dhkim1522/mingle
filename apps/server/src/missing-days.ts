import type { Schema } from '@mingle/contracts'
import { type Access, type Company, due, tag } from './core'
import { dayAfter, daysOff } from './holidays'
import { plannedDay } from './overtime'

const dayMs = 86_400_000
// Days checked in one run. A longer gap is caught up by the next runs.
const backlog = 31

/**
 * Writes down who had a work day without clocking in, for each day that is over in the company's time zone.
 * The caller holds the company's write lock. Leave is not looked at here: a leave cancelled later leaves the day open.
 */
export async function settleDays(ctx: Company) {
  const { rows } = await ctx.db.query<{ zone: string; active: boolean; last: string; done: string | null }>(
    `SELECT t.time_zone AS zone,t.state='active' AS active,((now() AT TIME ZONE t.time_zone)::date-1)::text AS last,
      d.settled_through::text AS done
    FROM tenants t LEFT JOIN attendance_days d ON d.tenant_id=t.id WHERE t.id=$1`,
    [ctx.tenant],
  )
  const { zone, active, last, done } = rows[0]
  const settled = (day: string) =>
    ctx.db.query(
      `INSERT INTO attendance_days(tenant_id,settled_through) VALUES($1,$2)
      ON CONFLICT (tenant_id) DO UPDATE SET settled_through=excluded.settled_through`,
      [ctx.tenant, day],
    )
  if (done && done >= last) return
  // Nobody can clock in while the company is closed off, so those days are passed over.
  if (!done || !active) return void (await settled(last))
  const count = Math.min((Date.parse(last) - Date.parse(done)) / dayMs, backlog)
  const through = dayAfter(done, count)
  const closed = new Set((await daysOff(ctx, dayAfter(done), through)).map(({ date }) => date))
  for (let offset = 1; offset <= count; offset++) {
    const date = dayAfter(done, offset)
    if (!closed.has(date)) await writeDay(ctx, date, zone)
  }
  await settled(through)
}

// The same choice of policy as the clock-in: the member's own team first, then the latest release in effect.
const writeDay = (
  ctx: Company,
  date: string,
  zone: string,
  today?: { memberId?: string; onlyLook?: boolean },
) =>
  ctx.db.query(
    `${
      today?.onlyLook
        ? ''
        : `INSERT INTO staff_missing_days
      (tenant_id,member_id,work_date,mode,work_policy_version,policy,time_zone,starts_at,ends_at)`
    }
    SELECT member.tenant_id,member.id,$2::date,plan.mode,plan.version,plan.policy,$3,plan.starts_at,plan.ends_at
    FROM members member JOIN accounts a ON a.id=member.account_id
    LEFT JOIN hr_records r ON r.tenant_id=member.tenant_id AND r.member_id=member.id
    CROSS JOIN LATERAL (
      SELECT p.version,p.rules,jsonb_build_object('version',p.version,'releaseId',p.release_id,
        'effectiveFrom',p.effective_from,'rules',p.rules,'etag','"v' || p.version || '"') AS policy
      FROM business_policies p WHERE p.tenant_id=member.tenant_id AND p.kind='work' AND p.effective_from<=$2::date
        AND (cardinality(p.team_ids)=0 OR EXISTS (SELECT 1 FROM team_members tm
          WHERE tm.tenant_id=p.tenant_id AND tm.member_id=member.id AND tm.team_id=ANY(p.team_ids)))
      ORDER BY (cardinality(p.team_ids)>0) DESC,p.version DESC LIMIT 1) chosen
    CROSS JOIN LATERAL (
      SELECT chosen.version,chosen.policy,s->>'mode' AS mode,coalesce((s->>'autoClockOut')::boolean,false) AS auto,
        ${scheduledStart('s', '$2::date', '$3')} AS starts_at,${scheduledEnd('s', '$2::date', '$3')} AS ends_at
      FROM jsonb_array_elements(chosen.rules->'schedules') s
      WHERE s->>'mode'=chosen.rules#>>'{enabledModes,0}' LIMIT 1) plan
    WHERE member.tenant_id=$1 AND member.status='active' AND member.added_at<plan.starts_at
      AND a.surface='app' AND NOT a.archived AND a.signed_in
      AND (r.member_id IS NULL OR (r.joined_on<=$2::date AND (r.ended_on IS NULL OR r.ended_on>=$2::date)))
      AND (chosen.rules->'workdays') @> to_jsonb(extract(isodow FROM $2::date)::int)
      AND NOT EXISTS (SELECT 1 FROM staff_shifts x WHERE x.tenant_id=member.tenant_id AND x.member_id=member.id
        AND ${clockedInFor('x', '$2::date', 'plan')} AND NOT ${onlyOvertime('x')})
      AND (NOT $4 OR (plan.auto AND ($5::text IS NOT NULL OR plan.ends_at<=now()))) AND ($5::text IS NULL OR member.id=$5)
    ${today?.onlyLook ? '' : 'ON CONFLICT DO NOTHING'}`,
    [ctx.tenant, date, zone, !!today, today?.memberId ?? null],
  )

/**
 * Where the clock-out is recorded by itself, nobody can clock in any more once the planned hours are over. That
 * day is written down at once, so its correction does not have to wait for midnight. A caller that names the
 * member has seen that the hours are over, which afternoon leave brings forward.
 */
export async function settleToday(ctx: Company & { snapshot?: boolean }, memberId?: string) {
  const { rows } = await ctx.db.query<{ zone: string; date: string }>(
    `SELECT time_zone AS zone,(now() AT TIME ZONE time_zone)::date::text AS date FROM tenants t
    WHERE id=$1 AND state='active' AND EXISTS (SELECT 1 FROM business_policies p WHERE p.tenant_id=t.id
      AND p.kind='work' AND p.rules->'schedules' @> '[{"autoClockOut":true}]')`,
    [ctx.tenant],
  )
  if (!rows.length || (await daysOff(ctx, rows[0].date, rows[0].date)).length) return
  const { date, zone } = rows[0]
  if (ctx.snapshot) {
    if ((await writeDay(ctx, date, zone, { memberId, onlyLook: true })).rowCount) due(ctx)
    return
  }
  await writeDay(ctx, date, zone, { memberId })
}

/** Whether a shift of this member has reached its recorded end and nobody wrote it down yet. */
export async function autoShiftDue({ db, tenant }: Company, memberId: string) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM staff_shifts
    WHERE tenant_id=$1 AND member_id=$2 AND effective_end IS NULL AND auto_end<=now()`,
    [tenant, memberId],
  )
  return !!rowCount
}

/** Ends the shifts whose recorded end has come, and says whose. Nobody presses a button for these. */
export async function endAutoShifts(ctx: Company, memberId?: string) {
  const { rows } = await ctx.db.query<{ memberId: string }>(
    `UPDATE staff_shifts SET effective_end=auto_end,version=version+1
    WHERE tenant_id=$1 AND effective_end IS NULL AND auto_end<=now() AND ($2::text IS NULL OR member_id=$2)
    RETURNING member_id AS "memberId"`,
    [ctx.tenant, memberId],
  )
  return rows.map((row) => row.memberId)
}

/**
 * Whether a record of this date stands for this date's hours. A night worker who clocks in after midnight is
 * still on the hours that began the evening before, so tonight's hours remain open.
 */
const clockedInFor = (shift: string, date: string, plan: string) =>
  `(${shift}.work_date=${date} AND ${shift}.effective_start>=${plan}.ends_at-interval '24 hours')`

/**
 * A record that approved overtime made on a day without one. It says nothing about the planned hours. Only a
 * correction that moves it into them can answer the day.
 */
const onlyOvertime = (shift: string) =>
  `EXISTS (SELECT 1 FROM staff_requests o WHERE o.tenant_id=${shift}.tenant_id AND o.shift_id=${shift}.id
    AND o.kind='overtime' AND o.status='approved' AND o.blocked_at IS NOT NULL)`

/** When a schedule starts on a given work day. */
export const scheduledStart = (schedule: string, date: string, zone: string) =>
  `((${date}+(${schedule}#>>'{window,start}')::time) AT TIME ZONE ${zone})`

/** When a schedule ends on a given work day. Night work ends on the next one. */
export const scheduledEnd = (schedule: string, date: string, zone: string) =>
  `((${date}+(CASE WHEN (${schedule}#>>'{window,endsNextDay}')::boolean THEN 1 ELSE 0 END)+(${schedule}#>>'{window,end}')::time)
    AT TIME ZONE ${zone})`

export type MissingDay = {
  id: string
  version: number
  memberId: string
  date: string
  startsAt: Date
  endsAt: Date
  result: 'absent' | null
  reason: string | null
  requested: boolean
}
/**
 * Days that still have no clock-in. A shift, a holiday or approved leave added later answers the day, overtime
 * alone does not.
 * A day settled as an absence stays in the list, because the member may still ask to correct it.
 * Where the clock-out is recorded by itself, leave for part of the day answers only that part: nobody can clock
 * in for the rest once it is over.
 * `absentOf` narrows the list to what HR settled as an absence of these members.
 */
export async function missingDays(
  ctx: Company,
  where: { memberId?: string; id?: string; from?: string; to?: string; absentOf?: string[] },
): Promise<MissingDay[]> {
  const { rows: found } = await ctx.db.query<
    MissingDay & { onLeave: boolean; rules: Schema['WorkRules']; schedule: Schema['Schedule']; zone: string }
  >(
    `SELECT d.id,d.version,d.member_id AS "memberId",d.work_date::text AS date,d.starts_at AS "startsAt",
      d.ends_at AS "endsAt",d.result,d.reason,
      EXISTS (SELECT 1 FROM staff_requests r WHERE r.tenant_id=d.tenant_id AND r.member_id=d.member_id
        AND r.status='pending' AND r.kind<>'overtime' AND (r.day_id=d.id OR r.blocked_shift->>'workDate'=d.work_date::text)) AS requested,
      taken."onLeave",d.policy->'rules' AS rules,plan.schedule,d.time_zone AS zone
    FROM staff_missing_days d
    CROSS JOIN LATERAL (SELECT value AS schedule FROM jsonb_array_elements(d.policy#>'{rules,schedules}')
      WHERE value->>'mode'=d.mode LIMIT 1) plan
    CROSS JOIN LATERAL (SELECT count(*)>0 AS "onLeave",
        coalesce(bool_or(l.unit='day' OR (l.starts_at<=d.starts_at AND l.ends_at>=d.ends_at)),false) AS "wholeDay"
        FROM leave_requests l
        JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id AND a.state='approved'
        WHERE l.tenant_id=d.tenant_id AND l.member_id=d.member_id AND l.cancelled_at IS NULL
          AND (EXISTS (SELECT 1 FROM jsonb_array_elements(l.portions) part,jsonb_array_elements(part->'days') slot
              WHERE slot->>'date'=d.work_date::text)
            OR (l.starts_at<=d.starts_at AND l.ends_at>=d.ends_at)
            OR (jsonb_array_length(l.portions)=0 AND l.starts_at<d.ends_at AND l.ends_at>d.starts_at))) taken
    WHERE d.tenant_id=$1 AND CASE WHEN taken."onLeave" THEN NOT taken."wholeDay" AND coalesce((plan.schedule->>'autoClockOut')::boolean,false)
        ELSE d.ends_at<=now() END AND d.result IS DISTINCT FROM 'worked'
      AND ($2::text IS NULL OR d.member_id=$2) AND ($3::text IS NULL OR d.id=$3)
      AND ($4::date IS NULL OR d.work_date>=$4) AND ($5::date IS NULL OR d.work_date<$5)
      AND ($6::text[] IS NULL OR (d.member_id=ANY($6) AND d.result='absent'))
      AND NOT EXISTS (SELECT 1 FROM staff_shifts s WHERE s.tenant_id=d.tenant_id AND s.member_id=d.member_id
        AND CASE WHEN ${onlyOvertime('s')}
          THEN s.correction_id IS NOT NULL AND tstzrange(s.effective_start,s.effective_end,'[)') && tstzrange(d.starts_at,d.ends_at,'[)')
          ELSE ${clockedInFor('s', 'd.work_date', 'd')} OR tstzrange(s.effective_start,coalesce(s.effective_end,s.effective_start),'[]')
            && tstzrange(d.starts_at,d.ends_at,'[)') END)
    ORDER BY d.work_date DESC,d.id`,
    [ctx.tenant, where.memberId, where.id, where.from, where.to, where.absentOf],
  )
  const rows: MissingDay[] = []
  for (const { onLeave, rules, schedule, zone, ...day } of found) {
    if (onLeave) {
      const rest = await plannedDay({ ...ctx, member: day.memberId }, rules, schedule, day.date, zone)
      if (rest.off || rest.endsAt > Date.now()) continue
      day.startsAt = new Date(rest.startsAt)
      day.endsAt = new Date(rest.endsAt)
    }
    rows.push(day)
  }
  if (!rows.length) return rows
  const closed = new Set(
    (await daysOff(ctx, rows[rows.length - 1].date, rows[0].date)).map(({ date }) => date),
  )
  return rows.filter(({ date }) => !closed.has(date))
}

export const asMissingDay = (row: MissingDay): Schema['MissingDay'] => ({
  id: row.id,
  etag: tag(row.version),
  date: row.date,
  startsAt: row.startsAt.toISOString(),
  endsAt: row.endsAt.toISOString(),
  state: row.requested ? 'requested' : row.result === 'absent' ? 'absent' : 'missing',
  ...(row.reason ? { reason: row.reason } : {}),
})

/** A member's own months, newest first. */
export const myMissingDays = async (ctx: Access) =>
  (await missingDays(ctx, { memberId: ctx.member, from: ctx.query.from, to: ctx.query.to })).map(asMissingDay)
