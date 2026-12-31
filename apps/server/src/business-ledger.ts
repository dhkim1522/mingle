import { randomUUID } from 'node:crypto'
import type { Schema } from '@mingle/contracts'
import { leaveRules, today, workRules } from './business-policy'
import { type Access, audit, check, clean, due, emit, fail, ok, page, tag } from './core'
import { hasHr } from './scope'

export type Period = { leaveType: string; fromDate: string; untilDate: string }
export type Portion = Period & { minutes: number; days: { date: string; minutes: number }[] }
type LeaveType = Schema['LeaveType']
type Entry = Schema['LeaveEntry']
type Internal = Entry & { carryUntil?: string; carrySpent: number; periodic: boolean }
export type Ledger = {
  member: string
  date: string
  joined?: string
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

// A leap-day hire anniversary falls on the last day of February in shorter years.
export function periodFor(type: LeaveType, date: string, joined?: string): Period {
  if (type.periodBasis === 'hireDate' && !joined) fail(409, 'HIRE_DATE_REQUIRED')
  const month =
    type.periodBasis === 'fiscalYear' ? Number(type.fiscalStartMonth) : Number(joined?.slice(5, 7))
  const day = type.periodBasis === 'fiscalYear' ? Number(type.fiscalStartDay) : Number(joined?.slice(8, 10))
  const anniversary = (year: number) =>
    isoDay(
      new Date(Date.UTC(year, month - 1, Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate()))),
    )
  const y = Number(date.slice(0, 4))
  const start = date < anniversary(y) ? y - 1 : y
  return { leaveType: type.code, fromDate: anniversary(start), untilDate: anniversary(start + 1) }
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
       'kind',CASE WHEN reversal_of IS NULL THEN kind ELSE 'refund' END,'minutes',minutes,'actorId',actor_id,'at',at,'reason',reason,'transferId',transfer_id,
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
  ...value
}: Internal): Entry {
  return value
}

// The due grant is shown immediately. A preview does not create ledger rows.
// A unique partial index makes the periodic posting safe on concurrent balance reads.
export async function ledger(ctx: Access, member: string, postDue: boolean): Promise<Ledger> {
  const date = await today(ctx)
  const policy = await leaveRules(ctx, member, date)
  const joined = (
    await ctx.db.query<{ joined: string }>(
      'SELECT joined_on::text AS joined FROM hr_records WHERE tenant_id=$1 AND member_id=$2',
      [ctx.tenant, member],
    )
  ).rows[0]?.joined
  const open: Internal[] = []
  for (const type of policy?.rules.leaveTypes ?? []) {
    if (
      type.grantMode !== 'periodic' ||
      !type.periodGrantMinutes ||
      (type.periodBasis === 'hireDate' && (!joined || date < joined))
    )
      continue
    const period = periodFor(type, date, joined)
    if (postDue && !ctx.snapshot) {
      await ctx.db.query(
        `INSERT INTO leave_entries (tenant_id,member_id,leave_type,from_date,until_date,kind,minutes,actor_id,reason,periodic,leave_type_name)
          VALUES ($1,$2,$3,$4,$5,'grant',$6,'system','정기 부여',true,$7) ON CONFLICT DO NOTHING`,
        [
          ctx.tenant,
          member,
          type.code,
          period.fromDate,
          period.untilDate,
          type.periodGrantMinutes,
          type.name,
        ],
      )
    } else {
      open.push({
        ...period,
        id: 'preview',
        leaveTypeName: type.name,
        kind: 'grant',
        minutes: type.periodGrantMinutes,
        actorId: 'system',
        memberId: member,
        carrySpent: 0,
        periodic: true,
        at: date,
      })
    }
  }
  const rows = await entries(ctx, member)
  for (const item of open) {
    if (rows.some((r) => r.periodic && samePeriod(r, item))) continue
    if (postDue) due(ctx)
    rows.push(item)
  }
  return { member, date, policy, joined, entries: rows }
}

function account(state: Ledger, period: Period, asOf = state.date) {
  let grantedMinutes = 0,
    carriedMinutes = 0,
    usedMinutes = 0,
    adjustedMinutes = 0,
    transferredOutMinutes = 0,
    version = 0,
    spent = 0
  let expiry: string | undefined
  for (const e of state.entries) {
    if (!samePeriod(e, period)) continue
    version++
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

/** Gives back what an approved leave took, for this calculation only. Nothing is stored. */
export async function release(ctx: Access, state: Ledger, requestId: string) {
  const { rows } = await ctx.db.query<Period & { minutes: number; carrySpent: number }>(
    `SELECT leave_type AS "leaveType",from_date::text AS "fromDate",until_date::text AS "untilDate",
            -minutes AS minutes,carry_spent AS "carrySpent"
       FROM leave_entries WHERE tenant_id=$1 AND member_id=$2 AND request_id=$3 AND kind='debit'`,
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
       FROM leave_entries
       WHERE tenant_id=$1 AND member_id=$2 AND request_id=$3 AND kind='debit'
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
  for (const e of state.entries) add(e)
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
  const rows = state.entries.filter((e) => e.fromDate < to && e.untilDate > from)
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
    const amount = Math.min(type.carryLimitMinutes, previous.value.remainingMinutes)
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
