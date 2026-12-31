import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { leaveRules, today, workRules } from './business-policy'
import { type Access, audit, check, clean, due, emit, fail, ok, page, tag, takeTurns } from './core'
import { hasHr } from './scope'

export type Period = { leaveType: string; fromDate: string; untilDate: string }
export type Portion = Period & { minutes: number; days: { date: string; minutes: number }[] }
type LeaveType = Schema['LeaveType']
type Entry = Schema['LeaveEntry']
type Internal = Entry & {
  carryUntil?: string
  carrySpent: number
  periodic: boolean
  requestId?: string
  /** The entry this one takes back. */
  reversalOf?: string
}
export type Ledger = {
  member: string
  date: string
  joined?: string
  ended?: string
  policy: Schema['LeavePolicy'] | null
  entries: Internal[]
}

// A document is titled after its leave type. `l` is the request and `a` its document.
export const leaveTypeNameSql = `regexp_replace(a.title,CASE WHEN l.replaces_id IS NULL THEN ' 신청$' ELSE ' 변경 신청$' END,'')`

export const isoDay = (date: Date) => date.toISOString().slice(0, 10)
export function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return isoDay(value)
}

/** The period of a type that starts in the given year. */
function periodFrom(type: LeaveType, year: number, joined?: string): Period {
  if (type.periodBasis === 'hireDate' && !joined) fail(409, 'HIRE_DATE_REQUIRED')
  const month =
    type.periodBasis === 'fiscalYear' ? Number(type.fiscalStartMonth) : Number(joined?.slice(5, 7))
  const day = type.periodBasis === 'fiscalYear' ? Number(type.fiscalStartDay) : Number(joined?.slice(8, 10))
  const anniversary = (year: number) =>
    isoDay(
      new Date(Date.UTC(year, month - 1, Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate()))),
    )
  return { leaveType: type.code, fromDate: anniversary(year), untilDate: anniversary(year + 1) }
}
const yearOf = (date: string) => Number(date.slice(0, 4))

// A leap-day hire anniversary falls on the last day of February in shorter years.
export function periodFor(type: LeaveType, date: string, joined?: string): Period {
  const period = periodFrom(type, yearOf(date), joined)
  return date < period.fromDate ? periodFrom(type, yearOf(date) - 1, joined) : period
}

export function samePeriod(a: Period, b: Period) {
  return a.leaveType === b.leaveType && a.fromDate === b.fromDate && a.untilDate === b.untilDate
}

export async function entries(ctx: Access, member?: string, id?: string) {
  const { rows } = await ctx.db.query<{ value: Internal }>(
    `SELECT jsonb_strip_nulls(jsonb_build_object(
       'id',id,'memberId',member_id,'leaveType',leave_type,'fromDate',from_date,'untilDate',until_date,
       'leaveTypeName',coalesce(leave_type_name, (SELECT ${leaveTypeNameSql}
          FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id
          WHERE l.tenant_id=e.tenant_id AND l.id=e.request_id)),
       'kind',CASE WHEN EXISTS (SELECT 1 FROM leave_entries o WHERE o.tenant_id=e.tenant_id AND o.id=e.reversal_of
          AND o.kind='debit') THEN 'refund' ELSE kind END,'minutes',minutes,'requestId',request_id,'reversalOf',reversal_of,'actorId',actor_id,'at',at,'reason',reason,'transferId',transfer_id,
       'sourceFromDate',source_from,'sourceUntilDate',source_until,'carryUntil',carry_until,
       'carrySpent',carry_spent,'periodic',periodic)) AS value
       FROM leave_entries e WHERE tenant_id=$1 AND ($2::text IS NULL OR member_id=$2) AND ($3::text IS NULL OR id=$3)
      ORDER BY at DESC,id`,
    [ctx.tenant, member, id],
  )
  return rows.map((row) => row.value)
}

export function entryValue({
  carryUntil: _until,
  carrySpent: _spent,
  periodic: _automatic,
  requestId: _request,
  reversalOf: _reversed,
  ...value
}: Internal): Entry {
  return value
}

/** What still counts. An entry that was taken back and the one that did so leave nothing. */
function standing(rows: Internal[]) {
  const gone = new Set(rows.map((row) => row.reversalOf))
  return rows.filter((row) => !row.reversalOf && !gone.has(row.id))
}

/**
 * Records the grant of a period unless it has one. A unique index makes this safe for readers at the same time.
 * A period that gets its grant back after a corrected hire date names the one that was taken back.
 */
async function postGrant(ctx: Access, state: Ledger, period: Period, minutes: number, typeName?: string) {
  const granted = state.entries.filter((row) => row.periodic && samePeriod(row, period))
  if (standing(state.entries).some((row) => granted.includes(row))) return
  await ctx.db.query(
    `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,reason,periodic,leave_type_name,moved_from)
      VALUES ($1,$2,$3,$4,$5,'grant',$6,'system','정기 부여',true,$7,$8) ON CONFLICT DO NOTHING`,
    [
      ctx.tenant,
      state.member,
      period.leaveType,
      period.fromDate,
      period.untilDate,
      minutes,
      typeName,
      // The newest comes first.
      granted[0]?.id,
    ],
  )
}

/** Not recorded: what the next period brings when it starts. Leave in that period can already be asked for. */
const expected = 'expected'
async function expectedGrants(ctx: Access, state: Ledger) {
  for (const type of state.policy?.rules.leaveTypes ?? []) {
    if (!type.usesBalance || (type.periodBasis === 'hireDate' && !state.joined)) continue
    const next = periodFor(type, periodFor(type, state.date, state.joined).untilDate, state.joined)
    if (state.ended && state.ended < next.fromDate) continue
    // The policy of that day decides, so an announced change counts.
    const grant = (await leaveRules(ctx, state.member, next.fromDate))?.rules.leaveTypes.find(
      ({ code }) => code === type.code,
    )
    if (
      !grant ||
      !granting(grant, next.fromDate, state.joined) ||
      !samePeriod(periodFor(grant, next.fromDate, state.joined), next) ||
      standing(state.entries).some((row) => row.periodic && samePeriod(row, next))
    )
      continue
    state.entries.push({
      ...next,
      id: expected,
      leaveTypeName: grant.name,
      kind: 'grant',
      minutes: Number(grant.periodGrantMinutes),
      actorId: 'system',
      memberId: state.member,
      carrySpent: 0,
      periodic: true,
      at: state.date,
    })
  }
}

/** Whether a type gives this member leave by itself on a day. */
export const granting = (type: LeaveType, date: string, joined?: string) =>
  type.grantMode === 'periodic' &&
  !!type.periodGrantMinutes &&
  (type.periodBasis !== 'hireDate' || (!!joined && joined <= date))

async function load(ctx: Access, member: string): Promise<Ledger> {
  const date = await today(ctx)
  const policy = await leaveRules(ctx, member, date)
  const record = (
    await ctx.db.query<{ joined: string; ended: string | null }>(
      'SELECT joined_on::text AS joined,ended_on::text AS ended FROM hr_records WHERE tenant_id=$1 AND member_id=$2',
      [ctx.tenant, member],
    )
  ).rows[0]
  return {
    member,
    date,
    policy,
    joined: record?.joined,
    ended: record?.ended ?? undefined,
    entries: await entries(ctx, member),
  }
}

// The due grant is shown immediately. A preview does not create ledger rows, but leave always follows its policy.
export async function ledger(ctx: Access, member: string, postDue: boolean): Promise<Ledger> {
  const state = await load(ctx, member)
  await followBasis(ctx, state)
  const { date, policy, joined } = state
  const open = (policy?.rules.leaveTypes ?? []).flatMap((type) => {
    if (!granting(type, date, joined)) return []
    const period = periodFor(type, date, joined)
    return standing(state.entries).some((row) => row.periodic && samePeriod(row, period))
      ? []
      : [{ ...period, minutes: Number(type.periodGrantMinutes), leaveTypeName: type.name }]
  })
  if (open.length && postDue) {
    due(ctx)
    for (const { minutes, leaveTypeName, ...period } of open)
      await postGrant(ctx, state, period, minutes, leaveTypeName)
    state.entries = await entries(ctx, member)
  } else
    for (const item of open)
      state.entries.push({
        ...item,
        id: 'preview',
        kind: 'grant',
        actorId: 'system',
        memberId: member,
        carrySpent: 0,
        periodic: true,
        at: date,
      })
  await expectedGrants(ctx, state)
  return state
}

function account(state: Ledger, period: Period, asOf = state.date) {
  let grantedMinutes = 0,
    carriedMinutes = 0,
    usedMinutes = 0,
    adjustedMinutes = 0,
    transferredOutMinutes = 0,
    spent = 0
  let expiry: string | undefined
  // What was taken back still counts as a change of the period.
  const version = state.entries.filter((e) => samePeriod(e, period)).length
  for (const e of standing(state.entries)) {
    if (!samePeriod(e, period)) continue
    spent += e.kind === 'refund' ? -e.carrySpent : e.carrySpent
    if (e.kind === 'grant') grantedMinutes += e.minutes
    if (e.kind === 'debit' || e.kind === 'refund') usedMinutes -= e.minutes
    if (e.kind === 'adjustment') adjustedMinutes += e.minutes
    if (e.kind === 'carry' && e.minutes < 0) transferredOutMinutes -= e.minutes
    if (e.kind === 'carry' && e.minutes > 0) {
      carriedMinutes += e.minutes
      expiry = e.carryUntil
    }
  }
  const unspent = Math.max(0, carriedMinutes - spent)
  const expired = expiry && expiry <= asOf ? unspent : 0
  const remainingMinutes = Math.max(
    0,
    grantedMinutes + carriedMinutes + adjustedMinutes - usedMinutes - transferredOutMinutes - expired,
  )
  const value: Schema['Balance'] = {
    leaveType: period.leaveType,
    leaveTypeName:
      state.policy?.rules.leaveTypes.find((t) => t.code === period.leaveType)?.name ??
      state.entries.find((e) => samePeriod(e, period) && e.leaveTypeName)?.leaveTypeName,
    fromDate: period.fromDate,
    untilDate: period.untilDate,
    grantedMinutes,
    carriedMinutes,
    ...(expiry
      ? { carryUntil: expiry, carryRemainingMinutes: unspent - expired, expiredMinutes: expired }
      : {}),
    usedMinutes,
    adjustedMinutes,
    transferredOutMinutes,
    remainingMinutes,
    version,
    etag: tag(version),
  }
  return { value, unspent: unspent - expired, expiry }
}

function carryShare(portion: Portion, unspent: number, expiry?: string) {
  const eligible = expiry
    ? portion.days.filter((d) => d.date < expiry).reduce((sum, d) => sum + d.minutes, 0)
    : 0
  return Math.min(eligible, unspent)
}

/** Sets leave that still waits for approval aside, as if it were already used. Nothing is stored. */
export function reserve(state: Ledger, portion: Portion) {
  if (!portion.minutes) return
  const { leaveType, fromDate, untilDate } = portion
  const { unspent, expiry } = account(state, portion, portion.days[0].date)
  state.entries.push({
    leaveType,
    fromDate,
    untilDate,
    id: 'pending',
    memberId: state.member,
    kind: 'debit',
    minutes: -portion.minutes,
    actorId: state.member,
    at: state.date,
    carrySpent: carryShare(portion, unspent, expiry),
    periodic: false,
  })
}

/** Not taken back. A corrected hire date moves what a leave took, and only the last entry of it counts. */
const kept = `NOT EXISTS (SELECT 1 FROM leave_entries back WHERE back.tenant_id=e.tenant_id AND back.reversal_of=e.id)`

/** Gives back what an approved leave took, for this calculation only. Nothing is stored. */
export async function release(ctx: Access, state: Ledger, requestId: string) {
  const { rows } = await ctx.db.query<Period & { minutes: number; carrySpent: number }>(
    `SELECT leave_type AS "leaveType",from_date::text AS "fromDate",until_date::text AS "untilDate",
            -minutes AS minutes,carry_spent AS "carrySpent"
       FROM leave_entries e WHERE tenant_id=$1 AND member_id=$2 AND request_id=$3 AND kind='debit' AND ${kept}`,
    [ctx.tenant, state.member, requestId],
  )
  for (const row of rows)
    state.entries.push({
      ...row,
      id: 'released',
      memberId: state.member,
      kind: 'refund',
      actorId: state.member,
      at: state.date,
      periodic: false,
    })
}

export function debitCalculation(state: Ledger, portion: Portion) {
  const { value, unspent, expiry } = account(state, portion, portion.days[0].date)
  const carrySpent = carryShare(portion, unspent, expiry)
  const usable = value.remainingMinutes - (expiry && portion.days[0].date < expiry ? unspent - carrySpent : 0)
  if (usable < portion.minutes) fail(409, 'INSUFFICIENT_BALANCE')
  return { carrySpent, remaining: value.remainingMinutes - portion.minutes }
}

export async function debit(
  ctx: Access,
  member: string,
  requestId: string,
  portions: Portion[],
  typeName: string,
) {
  if (!portions.length) return
  const state = await ledger(ctx, member, true)
  for (const part of portions) {
    const { carrySpent } = debitCalculation(state, part)
    await ctx.db.query(
      `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,request_id,carry_spent,leave_type_name)
       VALUES($1,$2,$3,$4,$5,'debit',$6,$7,$8,$9,$10)`,
      [
        ctx.tenant,
        member,
        part.leaveType,
        part.fromDate,
        part.untilDate,
        -part.minutes,
        ctx.member,
        requestId,
        carrySpent,
        typeName,
      ],
    )
  }
  await audit(ctx, 'debited', 'leaveEntries', requestId)
  await emit(ctx, 'leave.changed', requestId, 1, { memberId: member })
}

// Refund exactly the posted debits, including carry usage, never a later policy's rate.
// Reversals stay paired with the original immutable entries. The original expiry still applies.
export async function reverseDebits(
  ctx: Access,
  member: string,
  requestId: string,
  minutes: number,
  typeName: string,
  reason: string,
) {
  const { rows } = await ctx.db.query<{ minutes: number }>(
    `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,
       reason,carry_spent,leave_type_name,reversal_of)
     SELECT tenant_id,member_id,leave_type,from_date,until_date,'adjustment',-minutes,$4,
       $6,carry_spent,coalesce(leave_type_name,$5),id
       FROM leave_entries e
       WHERE tenant_id=$1 AND member_id=$2 AND request_id=$3 AND kind='debit' AND ${kept}
     RETURNING minutes`,
    [ctx.tenant, member, requestId, ctx.member, typeName, reason],
  )
  if (rows.reduce((total, row) => total + row.minutes, 0) !== minutes) fail(409, 'LEDGER_CONFLICT')
  if (rows.length) await audit(ctx, 'reversed', 'leaveEntries', requestId)
}

export async function managedMember(ctx: Access, write = false) {
  const member = ctx.params.memberId
  if ((write && ctx.member === member) || !(await hasHr(ctx, member))) fail(403, 'FORBIDDEN')
  return member
}

export async function balances(ctx: Access) {
  const managed = ctx.op === 'getManagedBalances'
  const member = managed ? await managedMember(ctx) : ctx.member
  const state = await ledger(ctx, member, true)
  const periods = new Map<string, Period>()
  const add = (p: Period) => periods.set([p.leaveType, p.fromDate, p.untilDate].join(':'), p)
  for (const e of standing(state.entries)) add(e)
  for (const type of state.policy?.rules.leaveTypes ?? []) {
    if (!type.usesBalance || (type.periodBasis === 'hireDate' && !state.joined)) continue
    const current = periodFor(type, state.date, state.joined)
    const prior = periodFor(type, addDays(current.fromDate, -1), state.joined)
    const next = periodFor(type, current.untilDate, state.joined)
    for (const period of [prior, current, next]) {
      if (type.periodBasis !== 'hireDate' || (state.joined && state.joined <= period.fromDate)) add(period)
    }
  }
  // Lets the amount of leave be read and written in working days.
  const dailyMinutes = (await workRules(ctx, member, state.date))?.rules.dailyMinutes
  const rows = Array.from(periods.values()).map((p) => ({
    ...account(state, p).value,
    ...(dailyMinutes ? { dailyMinutes } : {}),
  }))
  const active = (row: Period) => Number(row.fromDate <= state.date && state.date < row.untilDate)
  rows.sort(
    (a, b) =>
      active(b) - active(a) || b.fromDate.localeCompare(a.fromDate) || a.leaveType.localeCompare(b.leaveType),
  )
  if (managed) await audit(ctx, 'viewed', 'leaveBalances', member)
  return ok(page(ctx, rows))
}

export async function listEntries(ctx: Access) {
  const member = await managedMember(ctx)
  const { from, to } = ctx.query
  if (from >= to) fail(422, 'INVALID_INPUT')
  const state = await ledger(ctx, member, true)
  await audit(ctx, 'listed', 'leaveEntries', member)
  const rows = state.entries.filter((e) => e.id !== expected && e.fromDate < to && e.untilDate > from)
  return ok(page(ctx, rows.map(entryValue)))
}

export async function replayEntry(ctx: Access, id: string) {
  const member = await managedMember(ctx, true)
  const row = (await entries(ctx, member, id))[0] ?? fail(404, 'NOT_FOUND')
  return ok(entryValue(row), 201)
}

export async function addEntry(ctx: Access) {
  const member = await managedMember(ctx, true)
  const state = await ledger(ctx, member, true)
  const input = ctx.body as Schema['PostLeaveEntry']
  const reason = clean(input.reason, 500)
  const type = state.policy?.rules.leaveTypes.find((t) => t.code === input.leaveType && t.usesBalance)
  if (!type) fail(422, 'INVALID_INPUT')
  if (
    !samePeriod(input, periodFor(type, input.fromDate, state.joined)) ||
    (type.periodBasis === 'hireDate' && state.joined && input.fromDate < state.joined)
  )
    fail(422, 'INVALID_LEAVE_PERIOD')
  const target = account(state, input)
  check(ctx, target.value.version)
  let id: string
  if (input.kind === 'carry') {
    const source = periodFor(type, addDays(input.fromDate, -1), state.joined)
    if (
      !type.carryLimitMinutes ||
      !type.carryValidDays ||
      input.sourceFromDate !== source.fromDate ||
      input.sourceUntilDate !== source.untilDate
    )
      fail(422, 'INVALID_LEAVE_PERIOD')
    const previous = account(state, source)
    if (input.sourceETag !== previous.value.etag) fail(412, 'VERSION_CONFLICT')
    // Leave that is still to be granted cannot move on.
    const { value: real } = account(
      { ...state, entries: state.entries.filter((e) => e.id !== expected) },
      source,
    )
    const amount = Math.min(type.carryLimitMinutes, real.remainingMinutes)
    // A carry cannot outlive the target period, even with an unusually long configured window.
    const expiry = [addDays(input.fromDate, Math.min(type.carryValidDays, 366)), input.untilDate].sort()[0]
    if (!amount || target.value.carriedMinutes || expiry <= state.date) fail(409, 'CARRY_CONFLICT')
    id = randomUUID()
    const transferId = randomUUID()
    await ctx.db.query(
      `INSERT INTO leave_entries (tenant_id,id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,
        reason,transfer_id,source_from,source_until,carry_until,carry_spent,leave_type_name) VALUES
       ($1,gen_random_uuid()::text,$2,$3,$4::date,$5::date,'carry',-$6::int,$7,$8,$9,$4,$5,NULL,$13,$14),
       ($1,$10,$2,$3,$5,$11,'carry',$6,$7,$8,$9,$4,$5,$12,0,$14)`,
      [
        ctx.tenant,
        member,
        type.code,
        source.fromDate,
        source.untilDate,
        amount,
        ctx.member,
        reason,
        transferId,
        id,
        input.untilDate,
        expiry,
        Math.min(amount, previous.unspent),
        type.name,
      ],
    )
  } else {
    if (!Number.isSafeInteger(input.minutes) || Math.abs(input.minutes) > 2147483647)
      fail(422, 'INVALID_INPUT')
    if (input.minutes + target.value.remainingMinutes < 0) fail(409, 'INSUFFICIENT_BALANCE')
    const spent = input.minutes < 0 ? Math.min(-input.minutes, target.unspent) : 0
    const inserted = await ctx.db.query<{ id: string }>(
      `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,reason,carry_spent,leave_type_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [
        ctx.tenant,
        member,
        type.code,
        input.fromDate,
        input.untilDate,
        input.kind,
        input.minutes,
        ctx.member,
        reason,
        spent,
        type.name,
      ],
    )
    id = inserted.rows[0].id
  }
  await audit(ctx, input.kind, 'leaveEntries', id, 'allowed', reason)
  await emit(ctx, 'leave.changed', id, 1, { memberId: member })
  return replayEntry(ctx, id)
}

/**
 * Moves leave counted from the hire date to the periods of a corrected date: what was used, given and corrected
 * by hand, and carried over. Automatic grants are taken back and given anew. The current period becomes the
 * current one, the one before it the one before, and none starts before the hire date.
 */
export async function moveLeave(ctx: Access, member: string, before: string, actorId: string) {
  const state = await load(ctx, member)
  const { date, joined } = state
  if (!joined || joined === before) return
  for (const type of state.policy?.rules.leaveTypes ?? []) {
    if (!type.usesBalance || type.periodBasis !== 'hireDate') continue
    const old = yearOf(periodFor(type, date, before).fromDate)
    const now = yearOf(periodFor(type, date, joined).fromDate)
    /** Where the content of a period belongs, or nothing when it stays or never followed the old date. */
    const target = (period: Period) => {
      const year = yearOf(period.fromDate)
      if (!samePeriod(period, periodFrom(type, year, before))) return
      const next = periodFrom(type, Math.max(year - old + now, yearOf(joined)), joined)
      return samePeriod(period, next) ? undefined : next
    }
    // The new date decides what the current period brings.
    const amount = Number(type.periodGrantMinutes)
    if (!(await moveEntries(ctx, state, type, target, actorId, '입사일 변경', amount))) continue
    await audit(ctx, 'moved', 'leaveEntries', member, 'allowed', '입사일 변경')
    await emit(ctx, 'leave.changed', member, 1, { memberId: member })
  }
}

/** The day of the year a period starts on. A leap-day anniversary counts as the day before. */
const startDay = (period: Period) => period.fromDate.slice(5).replace('02-29', '02-28')

/**
 * Where leave belongs whose periods follow another basis than the policy: hire dates instead of the fiscal
 * year, or another start of it. The current period becomes the current one, and those around it keep their
 * order. One that would come before the hire date stays where it is. Nothing when all of it is in place.
 */
export function byBasis(type: LeaveType, date: string, joined: string | undefined, periods: Period[]) {
  if (!type.usesBalance || (type.periodBasis === 'hireDate' && (!joined || date < joined))) return
  const own = periods.filter((period) => period.leaveType === type.code)
  const now = yearOf(periodFor(type, date, joined).fromDate)
  const move = (period: Period) => {
    const year = yearOf(period.fromDate)
    if (period.leaveType !== type.code || samePeriod(period, periodFrom(type, year, joined))) return
    const day = startDay(period)
    const holds = own.find((p) => startDay(p) === day && p.fromDate <= date && date < p.untilDate)
    const current = holds ? yearOf(holds.fromDate) : yearOf(date) - Number(date.slice(5) < day)
    const next = periodFrom(type, year - current + now, joined)
    return type.periodBasis === 'hireDate' && joined && next.fromDate < joined ? undefined : next
  }
  // A new basis often starts on the day a period ends. Those that were over before stay unless others move.
  const days = new Set(own.filter((period) => date <= period.untilDate && move(period)).map(startDay))
  return days.size ? (period: Period) => (days.has(startDay(period)) ? move(period) : undefined) : undefined
}

/** The periods a member has leave in, with those that a request waiting for approval will take from. */
export const heldPeriodsSql = (tenant: string, member: string) => `
  SELECT e.leave_type AS "leaveType",e.from_date::text AS "fromDate",e.until_date::text AS "untilDate"
    FROM leave_entries e WHERE e.tenant_id=${tenant} AND e.member_id=${member} AND e.reversal_of IS NULL AND ${kept}
  UNION SELECT part->>'leaveType',part->>'fromDate',part->>'untilDate'
    FROM leave_requests l JOIN approvals a ON a.tenant_id=l.tenant_id AND a.id=l.approval_id,
      jsonb_array_elements(l.portions) part
    WHERE l.tenant_id=${tenant} AND l.member_id=${member} AND l.minutes>0 AND l.cancelled_at IS NULL AND a.state='pending'`

/** Moves the leave of a member once a policy with another basis applies. What is left stays the same. */
async function followBasis(ctx: Access, state: Ledger) {
  const { member, date, joined } = state
  const types = state.policy?.rules.leaveTypes ?? []
  const targets = async () => {
    const { rows } = await ctx.db.query<Period>(heldPeriodsSql('$1', '$2'), [ctx.tenant, member])
    return types.flatMap((type) => {
      const target = byBasis(type, date, joined, rows)
      return target ? [{ type, target }] : []
    })
  }
  if (!(await targets()).length) return
  due(ctx)
  // Somebody else may be looking at the same member. Whoever comes second finds it done.
  await takeTurns(ctx.db, ctx.tenant, [`leave:${member}`])
  state.entries = await entries(ctx, member)
  for (const { type, target } of await targets())
    await moveEntries(ctx, state, type, target, 'system', '휴가 기준 변경')
  state.entries = await entries(ctx, member)
}

/** With `amount` the current period is granted that much anew. Otherwise every grant keeps what it was. */
async function moveEntries(
  ctx: Access,
  state: Ledger,
  type: LeaveType,
  target: (period: Period) => Period | undefined,
  actorId: string,
  reason: string,
  amount?: number,
) {
  await movePortions(ctx, state.member, type.code, target)
  const { member, date, joined } = state
  const stored = state.entries.filter((e) => e.id !== expected && e.id !== 'preview')
  const moving = standing(stored).flatMap((entry) => {
    const next = entry.leaveType === type.code && target(entry)
    return next ? [{ entry, next }] : []
  })
  if (!moving.length) return false
  // A carry has two sides. One that stays goes with the other.
  for (const { entry } of [...moving]) {
    const other = entry.transferId && stored.find((e) => e.transferId === entry.transferId && e !== entry)
    if (other && !moving.some((m) => m.entry === other)) moving.push({ entry: other, next: other })
  }
  await ctx.db.query(
    `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,
       reason,carry_spent,leave_type_name,reversal_of)
     SELECT tenant_id,member_id,leave_type,from_date,until_date,'adjustment',-minutes,$3,$4,carry_spent,leave_type_name,id
       FROM leave_entries WHERE tenant_id=$1 AND member_id=$2 AND id=ANY($5::text[])`,
    [ctx.tenant, member, actorId, reason, moving.map(({ entry }) => entry.id)],
  )
  const transfers = new Map<string, string>()
  for (const { entry, next } of moving) {
    if (entry.periodic) continue
    // For what moves by itself, the period it came from.
    let source: Pick<Period, 'fromDate' | 'untilDate'> = entry
    let carryUntil: string | undefined
    if (entry.kind === 'carry') {
      const other = moving.find((m) => m.entry.transferId === entry.transferId && m.entry !== entry)
      // Both sides in the first period: nothing is carried any more.
      if (!other || samePeriod(other.next, next)) continue
      source = entry.minutes > 0 ? other.next : next
      carryUntil = entry.carryUntil && [entry.carryUntil, next.untilDate].sort()[0]
      if (!transfers.has(String(entry.transferId))) transfers.set(String(entry.transferId), randomUUID())
    }
    await ctx.db.query(
      `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,reason,
         request_id,transfer_id,source_from,source_until,carry_until,carry_spent,leave_type_name,moved_from)
       SELECT tenant_id,member_id,leave_type,$4,$5,kind,minutes,$6,coalesce(reason,$7),
         request_id,$8,$9,$10,$11,carry_spent,leave_type_name,id
         FROM leave_entries WHERE tenant_id=$1 AND member_id=$2 AND id=$3`,
      [
        ctx.tenant,
        member,
        entry.id,
        next.fromDate,
        next.untilDate,
        actorId,
        reason,
        transfers.get(String(entry.transferId)),
        source.fromDate,
        source.untilDate,
        carryUntil,
      ],
    )
  }
  // Periods still to come get their grant when they start.
  for (const { entry, next } of moving) {
    if (!entry.periodic || next.fromDate > date) continue
    state.entries = await entries(ctx, member)
    const current = granting(type, date, joined) && date < next.untilDate
    await postGrant(ctx, state, next, (current && amount) || entry.minutes, type.name)
  }
  return true
}

/** Requests remember which period each day is taken from. They follow, whether they are decided or not. */
async function movePortions(
  ctx: Access,
  member: string,
  leaveType: string,
  target: (period: Period) => Period | undefined,
) {
  const { rows } = await ctx.db.query<{ id: string; portions: Portion[] }>(
    `SELECT id,portions FROM leave_requests WHERE tenant_id=$1 AND member_id=$2 AND leave_type=$3 AND minutes>0
      ORDER BY id`,
    [ctx.tenant, member, leaveType],
  )
  for (const { id, portions } of rows) {
    if (!portions.some(target)) continue
    const moved: Portion[] = []
    for (const portion of portions) {
      const next = { ...portion, ...target(portion) }
      const same = moved.find((other) => samePeriod(other, next))
      if (same) {
        same.minutes += next.minutes
        same.days = [...same.days, ...next.days]
      } else moved.push(next)
    }
    await ctx.db.query('UPDATE leave_requests SET portions=$3 WHERE tenant_id=$1 AND id=$2', [
      ctx.tenant,
      id,
      JSON.stringify(moved),
    ])
  }
}
