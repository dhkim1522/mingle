import { setImmediate } from 'node:timers/promises'
import type { Schema } from '@mingle/contracts'
import { type Access, audit, fail, ok, page, type Reply } from './core'
import { dayAfter, daysOff } from './holidays'
import { missingDays } from './missing-days'
import { approvedLeaves, overtimeRequests, recordsAround, shiftMarks, workedMinutes } from './overtime'
import { visibleIds } from './staff-scope'

export const worklogOperations = new Set(['getWorkLog', 'listWorkLogDays'])

// Three months at most, so that one look stays small whatever the company's history.
const longest = 92
const dayMs = 86_400_000
// A few milliseconds of work. Everybody shares one server, so a long list lets other requests in between.
const atOnce = 200
// The driver reads the answer to one query in one go, so a long list is asked for in parts of about this many.
const readAtOnce = 4000

type Person = { id: string; name: string; teamName?: string; active: boolean; dailyMinutes?: number }
// Times stay numbers until a row is sent: a list has thousands of rows and shows a page of them.
type Day = Omit<Schema['WorkLogDay'], 'displayName' | 'leave' | 'startedAt' | 'endedAt'> & {
  leaveMinutes: number
  start?: number
  end?: number | null
}
type State = NonNullable<Schema['WorkLogState']>

/** The members this person settles attendance for, and the length of a working day each of them has today. */
async function people(ctx: Access): Promise<Person[]> {
  const { memberId, teamId, q } = ctx.query
  const { rows } = await ctx.db.query<Person>(
    `SELECT m.id,m.display_name AS name,m.status='active' AND NOT a.archived AS active,
      (SELECT t.name FROM team_members tm JOIN teams t ON t.tenant_id=tm.tenant_id AND t.id=tm.team_id
        WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id ORDER BY tm.is_primary DESC,tm.team_id LIMIT 1) AS "teamName",
      (SELECT (p.rules->>'dailyMinutes')::int FROM business_policies p JOIN tenants t ON t.id=p.tenant_id
        WHERE p.tenant_id=m.tenant_id AND p.kind='work' AND p.effective_from<=(now() AT TIME ZONE t.time_zone)::date
          AND (cardinality(p.team_ids)=0 OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.tenant_id=p.tenant_id
            AND tm.member_id=m.id AND tm.team_id=ANY(p.team_ids)))
        ORDER BY (cardinality(p.team_ids)>0) DESC,p.version DESC LIMIT 1) AS "dailyMinutes"
    FROM members m JOIN accounts a ON a.id=m.account_id
    WHERE m.tenant_id=$1 AND ($2::text[] IS NULL OR m.id=ANY($2)) AND ($3::text IS NULL OR m.id=$3)
      AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM team_members tm
        WHERE tm.tenant_id=m.tenant_id AND tm.member_id=m.id AND tm.team_id=$4))
      AND ($5::text IS NULL OR strpos(lower(m.display_name),lower($5))>0)
    ORDER BY m.display_name,m.id`,
    [ctx.tenant, await visibleIds(ctx), memberId, teamId, q?.trim()],
  )
  return rows
}

const group = <T>(rows: T[], by: (row: T) => string) => {
  const found = new Map<string, T[]>()
  for (const row of rows) {
    const own = found.get(by(row))
    if (own) own.push(row)
    else found.set(by(row), [row])
  }
  return found
}
const byMember = (row: { memberId: string }) => row.memberId

/**
 * One row for each record, as the members see them in their own list, and one for each day that has only leave or
 * an absence. Nothing is locked or written down here, so nobody's save waits for a long list.
 */
async function days(ctx: Access, members: string[], from: string, to: string): Promise<Day[]> {
  if (!members.length) return []
  const records: Awaited<ReturnType<typeof recordsAround>> = []
  const together = Math.ceil((readAtOnce * dayMs) / (Date.parse(to) - Date.parse(from)))
  for (let next = 0; next < members.length; next += together) {
    const part = await recordsAround(
      ctx,
      // The index knows work days only. A corrected clock-in may have left its own,
      // and one moved by more than a month is not found.
      `member_id=ANY($2::text[]) AND work_date BETWEEN $3::date-31 AND $4::date+31
        AND (effective_start AT TIME ZONE time_zone)::date>=$3 AND (effective_start AT TIME ZONE time_zone)::date<$4`,
      [members.slice(next, next + together), from, to],
    )
    for (const record of part) records.push(record)
  }
  const listed = records.filter(({ startsOn }) => startsOn >= from && startsOn < to)
  const dates = records.map(({ date }) => date)
  const first = dates.reduce((a, b) => (b < a ? b : a), from)
  const last = dates.reduce((a, b) => (b > a ? b : a), to)
  const closed = new Set((await daysOff(ctx, dayAfter(first, -1), last)).map(({ date }) => date))
  const leaves = await approvedLeaves(ctx, members, dayAfter(first, -1), last)
  const requests = await overtimeRequests(
    ctx,
    listed.map(({ id }) => id),
  )
  // Time still waiting for an answer does not count, and what was approved before counts until then.
  const approved = group(
    requests.filter(({ status }) => status === 'approved'),
    ({ shiftId }) => shiftId,
  )
  const around = group(records, byMember)
  const taken = group(leaves, byMember)
  const rows: Day[] = []
  for (const [index, record] of listed.entries()) {
    if (index % atOnce === atOnce - 1) await setImmediate()
    const own = around.get(record.memberId) ?? []
    const { late, leftEarly, overtime } = shiftMarks(
      record,
      own,
      closed,
      taken.get(record.memberId) ?? [],
      approved.get(record.id) ?? [],
      false,
    )
    const worked = workedMinutes(record)
    rows.push({
      memberId: record.memberId,
      date: record.startsOn,
      start: record.start,
      end: record.end,
      ...(worked === undefined ? {} : { workedMinutes: worked }),
      overtimeMinutes: overtime?.minutes ?? 0,
      late: !!late,
      leftEarly: !!leftEarly,
      absent: false,
      leaveMinutes: 0,
    })
  }
  // Leave and absences belong to the day, so the first record of the day carries them.
  const byDay = new Map<string, Day>()
  for (const row of rows) {
    const key = `${row.memberId} ${row.date}`
    const other = byDay.get(key)
    if (!other || (row.start ?? 0) < (other.start ?? 0)) byDay.set(key, row)
  }
  const on = (memberId: string, date: string) => {
    const key = `${memberId} ${date}`
    const row = byDay.get(key) ?? {
      memberId,
      date,
      overtimeMinutes: 0,
      late: false,
      leftEarly: false,
      absent: false,
      leaveMinutes: 0,
    }
    if (!byDay.has(key)) {
      byDay.set(key, row)
      rows.push(row)
    }
    return row
  }
  for (const { memberId, dates, minutes } of leaves)
    for (const [index, date] of dates.entries())
      if (date >= from && date < to) on(memberId, date).leaveMinutes += minutes[index]
  // It stays an absence while the member's request to correct it waits for an answer.
  for (const day of await missingDays(ctx, { from, to, absentOf: members }))
    on(day.memberId, day.date).absent = true
  return rows
}

const has: Record<State, (day: Day) => boolean> = {
  late: (day) => day.late,
  leftEarly: (day) => day.leftEarly,
  absent: (day) => day.absent,
  overtime: (day) => day.overtimeMinutes > 0,
  leave: (day) => day.leaveMinutes > 0,
}

/** Leave reads in days only where everybody it is about has working days of the same length. */
function totals(rows: Day[], of: Person[]): Schema['WorkLogTotals'] {
  const sum = (value: (day: Day) => number | boolean | undefined) =>
    rows.reduce((total, day) => total + Number(value(day) ?? 0), 0)
  const lengths = new Set(of.map(({ dailyMinutes }) => dailyMinutes))
  const [dailyMinutes] = lengths
  return {
    workedMinutes: sum((day) => day.workedMinutes),
    overtimeMinutes: sum((day) => day.overtimeMinutes),
    late: sum((day) => day.late),
    leftEarly: sum((day) => day.leftEarly),
    absent: sum((day) => day.absent),
    leaveMinutes: sum((day) => day.leaveMinutes),
    ...(lengths.size === 1 && dailyMinutes ? { dailyMinutes } : {}),
  }
}

export async function worklog(ctx: Access): Promise<Reply> {
  const { from, to, state } = ctx.query
  if (from >= to || Date.parse(to) - Date.parse(from) > longest * dayMs) fail(422, 'INVALID_INPUT')
  const visible = await people(ctx)
  const all = await days(
    ctx,
    visible.map(({ id }) => id),
    from,
    to,
  )
  const rows = state ? all.filter(has[state as State]) : all
  const own = group(rows, byMember)
  // Those who left stay on the list for as long as the period has something about them.
  const shown = visible.filter(({ id, active }) => own.has(id) || (active && !state))
  const total = totals(
    rows,
    shown.filter(({ id }) => own.get(id)?.some(has.leave)),
  )
  // The record of who looked comes last. It touches the company, so a save could wait for what follows it.
  const seen = () => audit(ctx, ctx.op, 'attendance', ctx.query.memberId)
  if (ctx.op === 'getWorkLog') {
    const people = shown.map((person): Schema['WorkLogPerson'] => ({
      memberId: person.id,
      displayName: person.name,
      ...(person.teamName ? { teamName: person.teamName } : {}),
      ...totals(own.get(person.id) ?? [], [person]),
    }))
    await seen()
    return ok({ total, people } satisfies Schema['WorkLog'])
  }
  const order = new Map(visible.map(({ id, name }, index) => [id, { name, index }]))
  const place = (row: Day) => order.get(row.memberId)?.index ?? 0
  // Dates and times in one format sort as they are. A locale would take its time over thousands of them.
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  rows.sort((a, b) => compare(b.date, a.date) || place(a) - place(b) || (a.start ?? 0) - (b.start ?? 0))
  const listed = page(ctx, rows)
  const items = listed.items.map(({ leaveMinutes, start, end, ...row }): Schema['WorkLogDay'] => ({
    ...row,
    ...(start === undefined ? {} : { startedAt: new Date(start).toISOString() }),
    ...(end == null ? {} : { endedAt: new Date(end).toISOString() }),
    displayName: order.get(row.memberId)?.name ?? '',
    leave: leaveMinutes > 0,
  }))
  await seen()
  return ok({ total, items, nextCursor: listed.nextCursor } satisfies Schema['WorkLogDays'])
}
