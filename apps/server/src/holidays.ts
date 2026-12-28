import type { Schema } from '@mingle/contracts'
import {
  type Access,
  type Company,
  type Context,
  change,
  check,
  clean,
  emit,
  empty,
  fail,
  ok,
  one,
  type Reply,
  tag,
} from './core'
import { holidayYears, publicHolidays } from './public-holidays'

type Closure = Schema['Closure']

const dayMs = 86_400_000
export const dayAfter = (date: string, days = 1) =>
  new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10)
const yearOf = (date: string) => Number(date.slice(0, 4))
// February 29 falls on the 28th in other years.
function inYear(date: string, year: number) {
  const moved = `${String(year).padStart(4, '0')}${date.slice(4)}`
  const time = Date.parse(moved)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(moved)
    ? moved
    : moved.slice(0, 8) + '28'
}

type ClosureRow = Omit<Closure, 'etag'>
type Span<T> = { from: string; through: string; closure: T }
const closureColumns = 'id,version,name,starts_on::text AS "startsOn",ends_on::text AS "endsOn",yearly'
async function closures(ctx: Company, id?: string): Promise<Closure[]> {
  const { rows } = await ctx.db.query<ClosureRow>(
    `SELECT ${closureColumns}
       FROM company_closures WHERE tenant_id=$1 AND ($2::text IS NULL OR id=$2) ORDER BY starts_on,id`,
    [ctx.tenant, id],
  )
  return rows.map((row) => ({ ...row, etag: tag(row.version) }))
}

/** Every time a closure falls between two dates, both included. A yearly one never reaches back before its start. */
function spans<T extends ClosureRow>(closure: T, from: string, through: string): Span<T>[] {
  const { startsOn, endsOn, yearly } = closure
  const first = yearOf(startsOn)
  const crossing = yearOf(endsOn) - first
  const found: Span<T>[] = []
  const last = yearly ? yearOf(through) : first
  for (let year = yearly ? Math.max(first, yearOf(from) - crossing) : first; year <= last; year++) {
    const span = { from: inYear(startsOn, year), through: inYear(endsOn, year + crossing), closure }
    if (span.from <= through && span.through >= from) found.push(span)
  }
  return found
}

async function worked(ctx: Company, from: string, through: string) {
  const { rows } = await ctx.db.query<{ day: string }>(
    'SELECT day::text FROM holiday_workdays WHERE tenant_id=$1 AND day BETWEEN $2::date AND $3::date',
    [ctx.tenant, from, through],
  )
  return new Set(rows.map(({ day }) => day))
}

/**
 * The days the company is closed between two dates, both included. The calendar, the scheduled hours and
 * the leave deduction all read this one list. Dates are calendar days in the company's own time zone.
 */
export async function daysOff(ctx: Company, from: string, through: string): Promise<Schema['DayOff'][]> {
  // Home, the calendar and leave wait for this list, so both tables are read in one round trip.
  const found = await one<{ working: string[]; closures: ClosureRow[] }>(
    ctx.db,
    `SELECT ARRAY(SELECT day::text FROM holiday_workdays WHERE tenant_id=$1 AND day BETWEEN $2::date AND $3::date) AS working,
      (SELECT coalesce(json_agg(c),'[]') FROM (SELECT ${closureColumns}
        FROM company_closures WHERE tenant_id=$1 ORDER BY starts_on,id) c) AS closures`,
    [ctx.tenant, from, through],
  )
  const days: Schema['DayOff'][] = publicHolidays(from, through).filter(
    ({ date }) => !found.working.includes(date),
  )
  for (const closure of found.closures)
    for (const span of spans(closure, from, through)) {
      const start = span.from > from ? span.from : from
      const end = span.through < through ? span.through : through
      // Counted, not compared: the day after 9999-12-31 has a longer year and sorts before it.
      const length = (Date.parse(end) - Date.parse(start)) / dayMs
      for (let offset = 0; offset <= length; offset++)
        days.push({ date: dayAfter(start, offset), name: closure.name })
    }
  return days.sort((a, b) => a.date.localeCompare(b.date))
}

/** Years on view. The current year stays open even before its public holidays are known. */
async function range(ctx: Context) {
  const { year } = await one<{ year: number }>(
    ctx.db,
    'SELECT extract(year FROM now() AT TIME ZONE time_zone)::int AS year FROM tenants WHERE id=$1',
    [ctx.tenant],
  )
  return { year, years: { first: holidayYears.first, last: Math.max(holidayYears.last, year) } }
}

async function list(ctx: Access): Promise<Schema['HolidayYear']> {
  const { year: current, years } = await range(ctx)
  const year = Number(ctx.query.year ?? Math.max(current, years.first))
  if (year < years.first || year > years.last) fail(422, 'INVALID_INPUT')
  const [from, through] = [`${year}-01-01`, `${year}-12-31`]
  const working = await worked(ctx, from, through)
  return {
    year,
    years,
    holidays: publicHolidays(from, through).map((day) => ({ ...day, off: !working.has(day.date) })),
    closures: (await closures(ctx))
      .flatMap((closure) => spans(closure, from, through))
      .sort((a, b) => a.from.localeCompare(b.from)),
  }
}

async function holiday(ctx: Access): Promise<Schema['Holiday']> {
  const { date } = ctx.params
  const day = publicHolidays(date, date)[0] ?? fail(404, 'NOT_FOUND')
  return { ...day, off: !(await worked(ctx, date, date)).has(date) }
}

// Everyone's calendar reads the days again. Approved and submitted leave keeps what it was counted with.
const announce = (ctx: Access) => emit(ctx, 'calendar.changed', 'schedule', Date.now(), { company: true })
const resting = (off: boolean) => (off ? '쉬는 날' : '근무하는 날')

async function setHoliday(ctx: Access) {
  const old = await holiday(ctx)
  const { off } = ctx.body as Schema['HolidayInput']
  if (old.off === off) return old
  await ctx.db.query(
    off
      ? 'DELETE FROM holiday_workdays WHERE tenant_id=$1 AND day=$2'
      : 'INSERT INTO holiday_workdays(tenant_id,day) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [ctx.tenant, old.date],
  )
  await change(ctx, 'holiday', 'updated', null, old.date, {
    kind: 'holiday',
    name: `${written(old.date)} ${old.name}`,
    before: resting(old.off),
    after: resting(off),
  })
  await announce(ctx)
  return { ...old, off }
}

const written = (date: string) => {
  const [year, month, day] = date.split('-').map(Number)
  return `${year}. ${month}. ${day}.`
}
const summary = ({ name, startsOn, endsOn, yearly }: Schema['ClosureInput']) =>
  [
    name,
    written(startsOn) + (startsOn === endsOn ? '' : ` ~ ${written(endsOn)}`),
    ...(yearly ? ['매년 반복'] : []),
  ].join(' · ')

async function validated(ctx: Access): Promise<Schema['ClosureInput']> {
  const { name, startsOn, endsOn, yearly } = ctx.body as Schema['ClosureInput']
  const { years } = await range(ctx)
  if (yearOf(startsOn) < years.first || yearOf(startsOn) > years.last) fail(422, 'CLOSURE_YEAR')
  // Under a year, so a yearly closure never meets its own next one.
  const length = (Date.parse(endsOn) - Date.parse(startsOn)) / dayMs
  if (length < 0 || length >= 365) fail(422, 'INVALID_INPUT')
  return { name: clean(name, 50), startsOn, endsOn, yearly }
}

async function saveClosure(ctx: Access): Promise<Reply> {
  const { id } = ctx.params
  const old = id ? ((await closures(ctx, id))[0] ?? fail(404, 'NOT_FOUND')) : undefined
  if (old) check(ctx, old.version)
  const input = await validated(ctx)
  if (old && summary(old) === summary(input)) return ok(old)
  const values = [ctx.tenant, input.name, input.startsOn, input.endsOn, input.yearly]
  const saved = await one<{ id: string; version: number }>(
    ctx.db,
    old
      ? `UPDATE company_closures SET name=$2,starts_on=$3,ends_on=$4,yearly=$5,version=version+1
          WHERE tenant_id=$1 AND id=$6 RETURNING id,version`
      : `INSERT INTO company_closures(tenant_id,name,starts_on,ends_on,yearly)
          VALUES($1,$2,$3,$4,$5) RETURNING id,version`,
    old ? [...values, old.id] : values,
  )
  await change(ctx, 'holiday', old ? 'updated' : 'created', saved.version, saved.id, {
    kind: 'closure',
    name: input.name,
    before: old ? summary(old) : null,
    after: summary(input),
  })
  await announce(ctx)
  return ok((await closures(ctx, saved.id))[0], old ? 200 : 201)
}

async function deleteClosure(ctx: Access) {
  const old = (await closures(ctx, ctx.params.id))[0] ?? fail(404, 'NOT_FOUND')
  check(ctx, old.version)
  await ctx.db.query('DELETE FROM company_closures WHERE tenant_id=$1 AND id=$2', [ctx.tenant, old.id])
  await change(ctx, 'holiday', 'deleted', old.version, old.id, {
    kind: 'closure',
    name: old.name,
    before: summary(old),
    after: null,
  })
  await announce(ctx)
  return empty
}

export async function holidays(ctx: Access): Promise<Reply> {
  switch (ctx.op) {
    case 'getHolidays':
      return ok(await list(ctx))
    case 'editHoliday':
      return ok(await setHoliday(ctx))
    case 'deleteClosure':
      return deleteClosure(ctx)
    default:
      return saveClosure(ctx)
  }
}

export async function replayHoliday(ctx: Access, id: string, status: number): Promise<Reply> {
  if (status === 204) return empty
  if (ctx.op === 'editHoliday') return ok(await holiday(ctx))
  return ok((await closures(ctx, id))[0] ?? fail(404, 'NOT_FOUND'), status)
}
