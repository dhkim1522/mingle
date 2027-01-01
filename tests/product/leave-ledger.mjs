import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { workRules } from './home.mjs'
import { fixture, loginPage, localDirectory, testPort } from './managed-login.mjs'

const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const match = (item) => ({ 'If-Match': item.etag })
const add = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
// The anniversary of a day in another year. February 29 is left out of the days used here.
const year = (date, years) => Number(date.slice(0, 4)) + years + date.slice(4)
const soon = (days) => (add(today(), days).endsWith('02-29') ? days + 1 : days)
const day = 540
const granted = 10 * day

const yearly = (more) => ({
  enabledUnits: ['day', 'halfDay'],
  allowOverlap: false,
  targetTeamIds: [],
  leaveTypes: [
    {
      code: 'annual',
      name: '연차',
      paid: true,
      usesBalance: true,
      grantMode: 'periodic',
      periodGrantMinutes: granted,
      carryLimitMinutes: 2 * day,
      carryValidDays: 366,
      ...more,
    },
  ],
})
const fiscal = (date) => ({
  periodBasis: 'fiscalYear',
  fiscalStartMonth: Number(date.slice(5, 7)),
  fiscalStartDay: Number(date.slice(8)),
})

/** A company where every day is worked, so any date is one day of leave. */
async function company(origin, operator, keys, label, leave) {
  const admin = await freshCompany(origin, operator, keys.owner, label)
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  await admin.patch('/admin/catalog', { ranks: ['사원'] }, (await admin.get('/catalog')).etag)
  const hr = await admin.colleague('hr', '인사', [team.id], { hrAll: true })
  const member = await admin.colleague('ga', '가람', [team.id])
  const publish = async (kind, rules, effectiveFrom = today(), status = 200) =>
    admin.request(
      'PUT',
      '/admin/policies/' + kind,
      { rules, reason: '시험 정책', effectiveFrom },
      status,
      match(await admin.get('/admin/policies/' + kind)),
    )
  await publish('approval', { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] })
  await publish('work', workRules)
  if (leave) await publish('leave', leave)
  await fixture(origin, (db) =>
    db.query(
      `INSERT INTO holiday_workdays(tenant_id,day) SELECT $1,d::date
        FROM generate_series($2::date-800,$2::date+800,'1 day') d ON CONFLICT DO NOTHING`,
      [admin.tenantId, today()],
    ),
  )
  const base = '/hr/records/' + member.id
  const hire = (joinedOn) =>
    hr.post('/hr/records', {
      memberId: member.id,
      position: '사원',
      department: '제품',
      joinedOn,
      endedOn: null,
      reason: '등록',
    })
  const correct = async (joinedOn, status = 200) => {
    const { etag } = await hr.get(base)
    const body = { joinedOn, effectiveFrom: joinedOn, reason: '입사일 정정' }
    return hr.patch(base, body, etag, status)
  }
  const list = async () => (await hr.get(base + '/leave-balances')).items
  const on = async (date) => {
    const found = (await list()).filter((row) => row.fromDate <= date && date < row.untilDate)
    assert.equal(found.length, 1, 'one balance holds a day')
    return found[0]
  }
  const post = async (date, body, status = 201) => {
    const row = await on(date)
    const { leaveType, fromDate, untilDate } = row
    const entry = { leaveType, fromDate, untilDate, reason: '수동 정정', ...body }
    return hr.post(base + '/leave-entries', entry, status, match(row))
  }
  const entriesOn = async (date) => {
    const { fromDate, untilDate } = await on(date)
    const { items } = await hr.get(`${base}/leave-entries?from=${fromDate}&to=${untilDate}`)
    return items.filter((entry) => entry.fromDate === fromDate)
  }
  const span = (from, days = 1) => ({
    leaveType: 'annual',
    unit: 'day',
    startsAt: from + 'T00:00:00+09:00',
    endsAt: add(from, days) + 'T00:00:00+09:00',
  })
  const preview = (from, days, status = 200) => member.post('/me/leave-preview', span(from, days), status)
  const request = async (from, days, extra = {}) => {
    const { work, leave } = await member.get('/me/policies')
    return member.post('/me/leaves', {
      period: span(from, days),
      workPolicyVersion: work.version,
      leavePolicyVersion: leave.version,
      ...extra,
    })
  }
  const submit = async (leave, status = 200) => {
    const doc = await member.get('/approvals/' + leave.approvalId)
    const { version } = (await member.get('/me/policies')).approval
    const stages = [{ mode: 'sequential', approverIds: [hr.id] }]
    return member.post(`/approvals/${doc.id}/submit`, { policyVersion: version, stages }, status, match(doc))
  }
  const approve = async (doc, status = 200) =>
    hr.post(
      `/approvals/${doc.id}/decisions`,
      { stepId: doc.steps[0].id, decision: 'approve' },
      status,
      match(doc),
    )
  const take = async (from, days) => {
    const leave = await request(from, days)
    await approve(await submit(leave))
    return member.get('/me/leaves/' + leave.id)
  }
  const cancel = async (id, status = 204) =>
    member.post(
      `/me/leaves/${id}/cancel`,
      { reason: '일정 변경' },
      status,
      match(await member.get('/me/leaves/' + id)),
    )
  const people = { admin, hr, member, team }
  const ledger = { base, hire, correct, list, on, post, entriesOn }
  return { ...people, ...ledger, publish, preview, request, submit, approve, take, cancel }
}

const rows = (origin, tenant, member) =>
  fixture(
    origin,
    async (db) =>
      (
        await db.query(
          `SELECT id,from_date::text AS "from",kind,minutes,periodic,reversal_of AS "back" FROM leave_entries
          WHERE tenant_id=$1 AND ($2::text IS NULL OR member_id=$2) ORDER BY at,id`,
          [tenant, member],
        )
      ).rows,
  )

/** What the server runs every hour, with the rights it has. */
async function grantLeave() {
  const { password } = JSON.parse(readFileSync(localDirectory('test') + '/runtime.json'))
  const pool = new (server('pg').Pool)({
    host: '127.0.0.1',
    database: 'mingle',
    port: testPort + 1,
    user: 'mingle_runtime',
    password,
    max: 3,
  })
  try {
    await server('./dist/leave-worker.js').grantLeave(pool)
  } finally {
    await pool.end()
  }
}

// A release replaces the earlier ones from its own start, whatever was planned before.
async function releases(origin, operator, keys) {
  const { admin, member, publish } = await company(
    origin,
    operator,
    keys,
    '정책 순서',
    yearly(fiscal(today())),
  )
  const rules = (start) => ({
    ...workRules,
    schedules: [
      {
        mode: 'fixed',
        window: { start: start + ':00', end: `${Number(start) + 9}:00`, endsNextDay: false },
        breaks: [],
      },
    ],
  })
  const later = add(today(), 30)
  await publish('work', rules('07'), later)
  // The same day again: the newer one counts.
  await publish('work', rules('08'), later)
  assert.equal(await publish('work', rules('08'), later, 409), 'NO_CHANGES')
  assert.equal(await publish('work', rules('08'), add(later, 5), 409), 'NO_CHANGES')
  // The planned rules can start earlier, and what applies until then can stay for good.
  await publish('work', rules('08'), add(later, -5))
  await publish('work', workRules, today())
  assert.equal(await publish('work', workRules, today(), 409), 'NO_CHANGES')
  await publish('work', rules('07'), later)
  await publish('work', rules('10'), today())
  const { version } = (await member.get('/me/policies')).work
  assert.equal(version, (await admin.get('/admin/policies/work')).version)

  // Forty days pass. The last release still applies, for the clock and for the days written down.
  await fixture(origin, (db) =>
    db.query(
      "UPDATE business_policies SET effective_from=effective_from-40 WHERE tenant_id=$1 AND kind='work'",
      [admin.tenantId],
    ),
  )
  const now = (await member.get('/me/policies')).work
  assert.deepEqual([now.version, now.schedules[0].window.start], [version, '10:00'])
  assert.equal(await publish('work', rules('10'), today(), 409), 'NO_CHANGES')
  const yesterday = add(today(), -1)
  await fixture(origin, async (db) => {
    await db.query("UPDATE members SET added_at='2020-01-01' WHERE tenant_id=$1", [admin.tenantId])
    await db.query(
      `INSERT INTO attendance_days(tenant_id,settled_through) VALUES($1,$2)
        ON CONFLICT (tenant_id) DO UPDATE SET settled_through=excluded.settled_through`,
      [admin.tenantId, add(yesterday, -1)],
    )
  })
  await admin.request('PUT', '/admin/holidays/2026-05-05', { off: false })
  const { rows: written } = await fixture(origin, (db) =>
    db.query(
      'SELECT DISTINCT work_policy_version AS version FROM staff_missing_days WHERE tenant_id=$1 AND work_date=$2',
      [admin.tenantId, yesterday],
    ),
  )
  assert.deepEqual(written, [{ version }])
}

// Leave in the next period takes from what that period will bring, and the current one keeps its own.
async function ahead(origin, operator, keys) {
  const start = add(today(), soon(10))
  const c = await company(origin, operator, keys, '다음 기간', yearly(fiscal(start)))
  const other = await company(origin, operator, keys, '다른 회사', yearly(fiscal(start)))
  // Nobody opens a balance here. The current period is granted all the same, once.
  const { tenantId } = c.admin
  await Promise.all([grantLeave(), grantLeave()])
  const automatic = async (tenant = tenantId, id = c.member.id) =>
    (await rows(origin, tenant, id)).filter((row) => row.periodic).map((row) => row.from)
  assert.deepEqual(await automatic(), [year(start, -1)])
  assert.deepEqual(await automatic(other.admin.tenantId, other.member.id), [year(start, -1)])

  const near = add(start, 3)
  assert.equal((await c.preview(near, 1)).remainingAfter, granted - day)
  const across = await c.preview(add(start, -1), 2)
  assert.deepEqual(
    across.balances.map(({ fromDate, remainingAfter }) => [fromDate, remainingAfter]),
    [
      [year(start, -1), granted - day],
      [start, granted - day],
    ],
  )
  assert.equal(await c.preview(near, 11, 409), 'INSUFFICIENT_BALANCE')
  // Only the period right after this one.
  assert.equal(await c.preview(year(near, 1), 1, 409), 'INSUFFICIENT_BALANCE')

  // Two requests for six of ten days, sent at once.
  const drafts = [await c.request(near, 6), await c.request(add(near, 10), 6)]
  const sent = await Promise.all(drafts.map((leave) => c.submit(leave, [200, 409])))
  assert.equal(sent.filter((result) => result === 'INSUFFICIENT_BALANCE').length, 1)
  await c.approve(sent.find((result) => result.id))
  const [now, next] = [await c.on(today()), await c.on(start)]
  assert.deepEqual([now.usedMinutes, now.remainingMinutes], [0, granted])
  assert.deepEqual(
    [next.grantedMinutes, next.usedMinutes, next.remainingMinutes],
    [granted, 6 * day, 4 * day],
  )
  assert.deepEqual(
    (await c.entriesOn(start)).map((entry) => entry.kind),
    ['debit'],
    'the coming grant is not in the records yet',
  )
  // It cannot be carried on before it is there.
  const far = { fromDate: next.untilDate, untilDate: year(next.untilDate, 1) }
  const carry = {
    kind: 'carry',
    reason: '이월',
    leaveType: 'annual',
    ...far,
    sourceFromDate: next.fromDate,
    sourceUntilDate: next.untilDate,
    sourceETag: next.etag,
  }
  const refused = await c.hr.post(c.base + '/leave-entries', carry, 409, { 'If-Match': '"v0"' })
  assert.equal(refused, 'CARRY_CONFLICT')
  // An announced change of the policy counts from its day.
  await c.publish('leave', yearly({ ...fiscal(start), periodGrantMinutes: 7 * day }), start)
  assert.equal((await c.on(start)).remainingMinutes, day)
  assert.equal(await c.preview(add(near, 20), 2, 409), 'INSUFFICIENT_BALANCE')
  assert.equal((await c.on(today())).grantedMinutes, granted)
  await c.publish('leave', yearly(fiscal(start)), start)

  // The next period begins, and nobody looked in the meantime.
  await fixture(origin, async (db) => {
    const begins = today()
    await db.query(
      `UPDATE leave_entries SET from_date=$2,until_date=$3 WHERE tenant_id=ANY($1::text[]) AND from_date=$4`,
      [[tenantId, other.admin.tenantId], begins, year(begins, 1), start],
    )
    await db.query(
      `UPDATE leave_entries SET from_date=$2,until_date=$3 WHERE tenant_id=ANY($1::text[]) AND from_date=$4`,
      [[tenantId, other.admin.tenantId], year(begins, -1), begins, year(start, -1)],
    )
    await db.query(
      `UPDATE business_policies SET effective_from=least(effective_from,$2::date),
        rules=jsonb_set(rules,'{leaveTypes,0}',rules#>'{leaveTypes,0}'||$3::jsonb)
        WHERE tenant_id=ANY($1::text[]) AND kind='leave'`,
      [[tenantId, other.admin.tenantId], begins, JSON.stringify(fiscal(begins))],
    )
    // Who has left gets nothing.
    await db.query(
      `INSERT INTO hr_records(tenant_id,member_id,employee_number,department,position,joined_on,ended_on)
        VALUES($1,$2,'gone','제품','사원',$3,$4)`,
      [other.admin.tenantId, other.member.id, year(begins, -1), add(begins, -1)],
    )
  })
  if (today().endsWith('02-29')) return
  await Promise.all([grantLeave(), c.list(), grantLeave(), c.member.get('/me/leave-balances')])
  assert.deepEqual(await automatic(), [year(today(), -1), today()])
  assert.deepEqual(await automatic(other.admin.tenantId, other.member.id), [year(today(), -1)])
  const begun = await c.on(today())
  assert.deepEqual([begun.grantedMinutes, begun.remainingMinutes], [granted, 4 * day])
  // The period that ended kept its leave, so it can still be carried over.
  const ended = await c.on(add(today(), -1))
  assert.equal(ended.remainingMinutes, granted)
  await c.post(today(), {
    kind: 'carry',
    sourceFromDate: ended.fromDate,
    sourceUntilDate: ended.untilDate,
    sourceETag: ended.etag,
  })
  assert.equal((await c.on(today())).remainingMinutes, 6 * day)
}

// Correcting the hire date moves what was used and changed by hand, and grants again.
async function hireDate(origin, operator, keys) {
  const leave = yearly({ periodBasis: 'hireDate' })
  const c = await company(origin, operator, keys, '입사일', leave)
  const other = await company(origin, operator, keys, '이웃 회사', leave)
  // Forty days into the second year.
  const first = add(year(today(), -1), -soon(40))
  assert.ok(!first.endsWith('02-29'))
  await c.hire(first)
  await other.hire(first)
  await other.take(add(today(), 20), 2)
  const neighbour = await rows(origin, other.admin.tenantId)

  const { tenantId } = c.admin
  const start = year(first, 1)
  const before = add(start, -1)
  await c.post(before, { kind: 'grant', minutes: 5 * day })
  const source = await c.on(before)
  await c.post(today(), {
    kind: 'carry',
    sourceFromDate: source.fromDate,
    sourceUntilDate: source.untilDate,
    sourceETag: source.etag,
  })
  await c.post(today(), { kind: 'adjustment', minutes: -day })
  await c.post(today(), { kind: 'grant', minutes: 2 * day })
  const gone = await c.take(add(today(), 60), 1)
  await c.cancel(gone.id)
  const taken = await c.take(add(today(), 20), 3)
  const waiting = await c.submit(await c.request(add(today(), 30), 1))
  const upcoming = add(start, 375)
  await c.take(upcoming, 1)

  // What each period holds, without its dates.
  const amounts = async (joined) => {
    const now = year(joined, 1)
    const seen = []
    for (const date of [joined, now, year(now, 1)]) {
      const row = await c.on(date)
      assert.equal(row.fromDate, date)
      const { grantedMinutes, usedMinutes, adjustedMinutes, carriedMinutes } = row
      const { transferredOutMinutes, remainingMinutes, carryRemainingMinutes = 0 } = row
      seen.push([grantedMinutes, usedMinutes, adjustedMinutes, carriedMinutes, transferredOutMinutes])
      seen.push([remainingMinutes, carryRemainingMinutes])
    }
    // No period of an earlier date is left beside them.
    assert.ok((await c.list()).every((row) => row.fromDate.slice(5) === joined.slice(5)))
    return seen
  }
  const held = [
    [5 * day, 0, 0, 0, 2 * day],
    [3 * day, 0],
    [12 * day, 3 * day, -day, 2 * day, 0],
    [10 * day, 0],
    [granted, day, 0, 0, 0],
    [9 * day, 0],
  ]
  assert.deepEqual(await amounts(first), held)
  const second = add(first, first.endsWith('02-26') ? 4 : 3)
  await c.correct(second)
  assert.deepEqual(await amounts(second), held)
  const told = await c.entriesOn(today())
  const debit = told.find((entry) => entry.kind === 'debit')
  assert.deepEqual(
    [debit.minutes, debit.reason, debit.sourceFromDate, debit.sourceUntilDate, debit.actorId],
    [-3 * day, '입사일 변경', start, year(start, 1), c.hr.id],
  )
  assert.equal(
    told.find((entry) => entry.minutes === -day && entry.kind === 'adjustment').reason,
    '수동 정정',
  )
  assert.equal(told.filter((entry) => entry.reason === '정기 부여').length, 1)

  // A waiting request, a change of dates and a cancellation find the moved leave.
  await c.approve(await c.member.get('/approvals/' + waiting.id))
  assert.deepEqual(
    [(await c.on(today())).usedMinutes, (await c.on(today())).remainingMinutes],
    [4 * day, 9 * day],
  )
  const change = await c.request(add(today(), 22), 3, { replacesId: taken.id, reason: '회의' })
  // Nine are left, and the change itself holds nothing more.
  const asked = await c.submit(change)
  assert.equal((await c.preview(add(today(), 40), 9)).remainingAfter, 0)
  assert.equal(await c.preview(add(today(), 40), 10, 409), 'INSUFFICIENT_BALANCE')
  await c.approve(asked)
  assert.equal((await c.on(today())).usedMinutes, 4 * day)
  await c.cancel(change.id)
  assert.equal((await c.on(today())).usedMinutes, day)
  await c.take(add(today(), 20), 3)
  const settled = await amounts(second)

  // Back and forth: nothing is lost, given twice or posted again.
  for (const date of [first, second, first]) {
    await c.correct(date)
    assert.deepEqual(await amounts(date), settled)
    await Promise.all([grantLeave(), c.list(), c.member.get('/me/leave-balances')])
    assert.deepEqual(await amounts(date), settled)
  }
  const stored = await rows(origin, tenantId, c.member.id)
  const back = new Set(stored.map((row) => row.back))
  const live = stored.filter((row) => !row.back && !back.has(row.id))
  assert.equal(live.filter((row) => row.periodic).length, 1)
  for (const from of new Set(stored.map((row) => row.from)))
    if (!live.some((row) => row.from === from))
      assert.equal(
        stored.filter((row) => row.from === from).reduce((sum, row) => sum + row.minutes, 0),
        0,
      )

  // At the same time as an approval and a cancellation: whichever comes first, the leave ends in one place.
  const leaving = await c.take(add(today(), 50), 1)
  const pending = await c.submit(await c.request(add(today(), 52), 2))
  await Promise.all([c.correct(second), c.approve(pending), c.cancel(leaving.id)])
  const raced = await amounts(second)
  assert.equal(raced[2][1], settled[2][1] + 2 * day)
  assert.equal(raced[3][0], settled[3][0] - 2 * day)

  // The first year never was. Its leave belongs to the first period now, and nothing is carried into it.
  await c.correct(year(second, 1))
  const only = await c.on(today())
  assert.equal(only.fromDate, year(second, 1))
  assert.deepEqual(
    [only.grantedMinutes, only.usedMinutes, only.adjustedMinutes, only.carriedMinutes],
    [17 * day, 6 * day, -day, 0],
  )
  assert.equal(only.remainingMinutes, 10 * day)
  // Someone who has not joined yet has no grant until then.
  const joining = add(today(), soon(5))
  await c.correct(joining)
  const waitingFor = await c.on(joining)
  assert.equal(waitingFor.fromDate, joining)
  assert.equal(waitingFor.usedMinutes, 7 * day)
  assert.ok(!(await c.list()).some((row) => row.fromDate < joining && row.grantedMinutes))

  assert.deepEqual(await rows(origin, other.admin.tenantId), neighbour)
}

// Another basis in the policy: what is left stays the same, and leave that was used does not come back.
async function basis(origin, operator, keys) {
  const start = add(today(), -soon(40))
  const c = await company(origin, operator, keys, '기준 변경', yearly(fiscal(start)))
  const joined = add(today(), -500)
  await c.hire(joined)
  await c.post(today(), { kind: 'adjustment', minutes: -day })
  await c.take(add(today(), 20), 3)
  const waiting = await c.submit(await c.request(add(today(), 25), 1))
  const seen = async () => {
    const { grantedMinutes, usedMinutes, adjustedMinutes, remainingMinutes } = await c.on(today())
    return [grantedMinutes, usedMinutes, adjustedMinutes, remainingMinutes]
  }
  const held = [granted, 3 * day, -day, 6 * day]
  assert.deepEqual(await seen(), held)

  // Another start of the fiscal year. Everybody looks at once, and the hourly job runs meanwhile.
  const second = add(today(), -soon(10))
  await c.publish('leave', yearly(fiscal(second)))
  await Promise.all([
    c.list(),
    grantLeave(),
    c.list(),
    c.preview(add(today(), 40), 1),
    grantLeave(),
    c.list(),
  ])
  assert.deepEqual(await seen(), held)
  assert.equal((await c.on(today())).fromDate, second)
  assert.ok((await c.list()).every((row) => row.fromDate.slice(5) === second.slice(5)))
  const told = (await c.entriesOn(today())).filter((entry) => entry.reason === '휴가 기준 변경')
  assert.deepEqual(
    told.map((entry) => [entry.kind, entry.minutes, entry.sourceFromDate, entry.actorId]),
    [['debit', -3 * day, start, 'system']],
  )
  // Five are free: the request that waits holds one. It is taken from the new period.
  assert.equal((await c.preview(add(today(), 40), 5)).remainingAfter, 0)
  assert.equal(await c.preview(add(today(), 40), 6, 409), 'INSUFFICIENT_BALANCE')
  await c.approve(await c.member.get('/approvals/' + waiting.id))
  assert.deepEqual(await seen(), [granted, 4 * day, -day, 5 * day])

  // By hire date, with nobody looking, and with more leave than before: what was given stays what it was.
  const before = await rows(origin, c.admin.tenantId, c.member.id)
  await c.publish('leave', yearly({ periodBasis: 'hireDate', periodGrantMinutes: 12 * day }))
  await grantLeave()
  const moved = await rows(origin, c.admin.tenantId, c.member.id)
  assert.ok(moved.length > before.length)
  assert.deepEqual(moved.slice(0, before.length), before)
  assert.deepEqual(await seen(), [granted, 4 * day, -day, 5 * day])
  assert.equal((await c.on(today())).fromDate.slice(5), joined.slice(5))
  await grantLeave()
  assert.equal((await rows(origin, c.admin.tenantId, c.member.id)).length, moved.length)

  // And back again, approved in the same moment as it starts.
  const last = await c.submit(await c.request(add(today(), 28), 2))
  await c.publish('leave', yearly(fiscal(second)))
  await c.approve(last)
  assert.deepEqual(await seen(), [granted, 6 * day, -day, 3 * day])
  assert.equal((await c.on(today())).fromDate, second)

  // On the first day of a new fiscal year, with a request from the evening before. The year that ended becomes
  // the one before, so it can still be carried over.
  const turn = await company(origin, operator, keys, '첫날', yearly(fiscal(today())))
  await turn.hire(joined)
  await fixture(origin, (db) =>
    db.query('DELETE FROM leave_entries WHERE tenant_id=$1', [turn.admin.tenantId]),
  )
  await turn.post(add(today(), -1), { kind: 'grant', minutes: 4 * day })
  const eve = await turn.submit(await turn.request(add(today(), 15), 2))
  await fixture(origin, (db) =>
    db.query('DELETE FROM leave_entries WHERE tenant_id=$1 AND periodic', [turn.admin.tenantId]),
  )
  await turn.publish('leave', yearly({ periodBasis: 'hireDate' }))
  await grantLeave()
  assert.equal((await turn.preview(add(today(), 40), 8)).remainingAfter, 0)
  assert.equal(await turn.preview(add(today(), 40), 9, 409), 'INSUFFICIENT_BALANCE')
  await turn.approve(eve)
  const now = await turn.on(today())
  assert.deepEqual([now.grantedMinutes, now.usedMinutes, now.remainingMinutes], [granted, 2 * day, 8 * day])
  const ended = await turn.on(add(now.fromDate, -1))
  assert.equal(ended.remainingMinutes, 4 * day)
  await turn.post(today(), {
    kind: 'carry',
    sourceFromDate: ended.fromDate,
    sourceUntilDate: ended.untilDate,
    sourceETag: ended.etag,
  })
  assert.equal((await turn.on(today())).carriedMinutes, 2 * day)

  // Leave that is only given by hand moves without anybody looking, too.
  const byHand = { grantMode: 'manual', periodGrantMinutes: undefined }
  const hand = await company(origin, operator, keys, '수동 부여', yearly({ ...fiscal(start), ...byHand }))
  await hand.hire(joined)
  await hand.post(today(), { kind: 'grant', minutes: 6 * day })
  await hand.publish('leave', yearly({ ...fiscal(second), ...byHand }))
  await grantLeave()
  const kept = (await rows(origin, hand.admin.tenantId, hand.member.id)).filter(
    (row, _, all) => !row.back && !all.some(({ back }) => back === row.id),
  )
  assert.deepEqual(
    kept.map((row) => [row.from, row.minutes]),
    [[second, 6 * day]],
  )

  // Hired on a leap day, and changed on February 28 of a leap year: that period has one more day to go.
  const { byBasis } = server('./dist/business-ledger.js')
  const period = (fromDate, untilDate) => ({ leaveType: 'annual', fromDate, untilDate })
  const leap = period('2027-02-28', '2028-02-29')
  const [type] = yearly({ periodBasis: 'fiscalYear', fiscalStartMonth: 1, fiscalStartDay: 1 }).leaveTypes
  const at = (date) => byBasis(type, date, '2024-02-29', [leap, period('2028-02-29', '2029-02-28')])(leap)
  assert.deepEqual(at('2028-02-28'), period('2028-01-01', '2029-01-01'))
  assert.deepEqual(at('2028-02-29'), period('2027-01-01', '2028-01-01'))

  // A period that would come before the hire date stays, and so does what was used in it.
  const early = await company(origin, operator, keys, '첫 기간', yearly(fiscal(start)))
  await early.hire(add(today(), -100))
  await early.post(add(start, -1), { kind: 'grant', minutes: 4 * day })
  await early.publish('leave', yearly({ periodBasis: 'hireDate' }))
  const list = await early.list()
  const left = (date) => list.find((row) => row.fromDate === date)?.remainingMinutes
  assert.deepEqual([left(add(today(), -100)), left(year(start, -1))], [granted, 4 * day])
  assert.equal((await early.list()).length, list.length)
}

// One leave reads the same wherever it is listed.
async function dates(origin, operator, keys, browser) {
  const c = await company(origin, operator, keys, '휴가 표시', yearly(fiscal(today())))
  await c.publish('work', {
    ...workRules,
    enabledModes: ['fixed', 'shiftNight'],
    schedules: [
      ...workRules.schedules,
      { mode: 'shiftNight', window: { start: '22:00', end: '07:00', endsNextDay: true }, breaks: [] },
    ],
  })
  const korean = (date, long) => {
    const [y, m, d] = date.split('-').map(Number)
    return `${long || y !== Number(today().slice(0, 4)) ? `${y}년 ` : ''}${m}월 ${d}일`
  }
  const { work, leave } = await c.member.get('/me/policies')
  const send = async (unit, workMode, startsAt, endsAt) => {
    const made = await c.member.post('/me/leaves', {
      period: { leaveType: 'annual', unit, workMode, startsAt, endsAt },
      workPolicyVersion: work.version,
      leavePolicyVersion: leave.version,
    })
    return c.submit(made)
  }
  const [one, two] = [add(today(), 7), add(today(), 9)]
  await send('day', 'shiftNight', one + 'T22:00:00+09:00', add(one, 1) + 'T07:00:00+09:00')
  await send('halfDay', 'fixed', two + 'T13:30:00+09:00', two + 'T18:00:00+09:00')
  const shown = [korean(one), `${korean(two)} 13:30 ~ 18:00`]
  // Another year than the device's is written out, and CI is still in the old one on New Year's morning.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Seoul',
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await loginPage(page, origin, { [c.hr.email]: c.hr.password }, c.hr.email)
    for (const text of shown)
      await expect(page.getByText('결재 · 가람 · ' + text, { exact: true })).toBeVisible()
    const button = (name, root = page) => root.getByRole('button', { name, exact: true })
    await button('결재', page.locator('nav')).first().click()
    await button('일괄 처리').click()
    await page.getByRole('checkbox', { name: '전체 선택' }).check()
    await button('승인', page.locator('.biz-search')).click()
    const dialog = page.getByRole('dialog')
    for (const text of shown) await expect(dialog.getByText('가람 · ' + text, { exact: true })).toBeVisible()
    await button('승인', dialog).click()
    await expect(dialog).toHaveCount(0)
    await page.goto(origin + '/admin')
    await page.getByRole('button').filter({ hasText: '가람' }).first().click()
    await button('휴가 원장').click()
    for (const text of shown) await expect(page.getByText(text, { exact: true })).toBeVisible()
    await page.locator('.staff-row', { hasText: shown[0] }).getByRole('button', { name: '휴가 취소' }).click()
    await expect(dialog.getByText(shown[0], { exact: true })).toBeVisible()
  } finally {
    await context.close()
  }
}

export async function leaveLedgerTest(
  origin,
  keys,
  browser,
  parts = [releases, ahead, hireDate, basis, dates],
) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  for (const part of parts) await part(origin, operator, keys, browser)
}
export { ahead, basis, company, dates, hireDate, releases }
