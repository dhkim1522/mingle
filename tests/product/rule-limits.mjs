import assert from 'node:assert/strict'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { company } from './leave-ledger.mjs'
import { fixture } from './managed-login.mjs'
import { lastWeek, longAgo, pastShift, settleFrom } from './missed-shifts.mjs'

// Limits that only show when something goes past them: whom a delegate may stand in for and until when, what
// has expired, and the edges of leave and attendance.
const match = (item) => ({ 'If-Match': item.etag })
const add = (date, days) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
const seoul = (date, time) => new Date(`${date}T${time}:00+09:00`).toISOString()
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
const day = 540
const yearly = (start, more) => ({
  enabledUnits: ['day'],
  allowOverlap: false,
  targetTeamIds: [],
  leaveTypes: [
    {
      code: 'annual',
      name: '연차',
      paid: true,
      usesBalance: true,
      grantMode: 'periodic',
      periodGrantMinutes: 10 * day,
      carryLimitMinutes: 2 * day,
      carryValidDays: 366,
      periodBasis: 'fiscalYear',
      fiscalStartMonth: Number(start.slice(5, 7)),
      fiscalStartDay: Number(start.slice(8)),
      ...more,
    },
  ],
})

async function delegation(origin, operator, keys) {
  const admin = await freshCompany(origin, operator, keys.owner, '위임 한도')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const [author, lead, stand] = await Promise.all(
    [
      ['ga', '가람'],
      ['na', '나래'],
      ['da', '다온'],
    ].map(([username, name]) => admin.colleague(username, name, [team.id])),
  )
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'parallel', 'delegation'],
    parallelRule: 'all',
    amountRoutes: [],
  })
  const grant = (scope, from = -60, to = 3600, status = 201) =>
    lead.post(
      '/me/delegations',
      {
        delegateId: stand.id,
        scope,
        fromTime: new Date(Date.now() + from * 1000).toISOString(),
        toTime: new Date(Date.now() + to * 1000).toISOString(),
      },
      status,
    )
  const draft = await author.post('/approvals', { title: '비품 구매', body: '검토 요청' })
  const { version } = (await author.get('/me/policies')).approval
  const stages = [{ mode: 'sequential', approverIds: [lead.id] }]
  const doc = await author.post(
    `/approvals/${draft.id}/submit`,
    { policyVersion: version, stages },
    200,
    match(draft),
  )
  const decide = (delegationId, status) =>
    stand.post(
      `/approvals/${doc.id}/decisions`,
      { stepId: doc.steps[0].id, decision: 'approve', delegationId },
      status,
      match(doc),
    )
  const listed = async () =>
    (await stand.get('/approvals?box=inbox')).items.some((item) => item.id === doc.id)

  // Leave only: other documents are neither shown nor decided.
  const leave = await grant('leave')
  assert.equal(await listed(), false)
  await stand.get('/approvals/' + doc.id, 404)
  await decide(leave.id, [403, 404])
  // Two delegations may not cover the same documents at the same time.
  assert.equal(typeof (await grant('leave', 0, 60, 409)), 'string')
  await grant('all', 0, 60, 409)
  await grant('leave', 7200, 9000)

  // The right ends with its time, also for a document that was already on the screen.
  const general = await grant('general')
  assert.equal(await listed(), true)
  await fixture(origin, (db) =>
    db.query("UPDATE delegations SET to_time=now()-interval '1 second' WHERE tenant_id=$1 AND id=$2", [
      admin.tenantId,
      general.id,
    ]),
  )
  assert.equal(await listed(), false)
  await decide(general.id, [403, 404])
  // It has not begun yet.
  const later = await grant('general', 600, 3600)
  assert.equal(await listed(), false)
  await decide(later.id, [403, 404])
  assert.equal((await author.get('/approvals/' + doc.id)).state, 'pending')

  // Whoever decided for themselves does not also decide for a colleague in the same step.
  const now = await grant('general', 0, 500)
  const shared = await author.post('/approvals', { title: '함께 결재', body: '검토 요청' })
  const both = [{ mode: 'parallel', approverIds: [lead.id, stand.id] }]
  const asked = { policyVersion: version, stages: both }
  const sent = await author.post(`/approvals/${shared.id}/submit`, asked, 200, match(shared))
  const approve = (from, approver, status, delegationId) =>
    stand.post(
      `/approvals/${shared.id}/decisions`,
      { stepId: from.steps.find((s) => s.approverId === approver).id, decision: 'approve', delegationId },
      status,
      match(from),
    )
  const own = await approve(sent, stand.id, 200)
  assert.equal(own.state, 'pending')
  await approve(own, lead.id, [403, 409], now.id)
  assert.equal((await author.get('/approvals/' + shared.id)).state, 'pending')
}

async function expiry(origin, operator, keys) {
  const sql = (text, values) => fixture(origin, (db) => db.query(text, values))
  const admin = await freshCompany(origin, operator, keys.owner, '만료 한도')
  // The platform operator's recovery always answers with a temporary password.
  const { etag } = (await operator.get('/platform/tenants')).items.find((item) => item.id === admin.tenantId)
  const {
    accounts: [{ email, temporaryPassword }],
  } = await operator.post(
    `/platform/tenants/${admin.tenantId}/recover`,
    { password: keys.owner, reason: '만료 확인' },
    201,
    match({ etag }),
  )
  const login = (body, status) =>
    api(origin).post('/auth/login', { email, password: temporaryPassword, ...body }, status)
  await login({}, 202)
  await sql("UPDATE accounts SET temporary_until=now()-interval '1 second' WHERE email=$1", [email])
  assert.equal(await login({}, 403), 'TEMP_EXPIRED')
  assert.equal(await login({ newPassword: 'changed-' + temporaryPassword }, 403), 'TEMP_EXPIRED')

  // A company is open to the operator for ten minutes, and an operator who does nothing is out after ten.
  const mine = api(origin, 'platform')
  await mine.login('owner', keys.owner)
  const near = (at, minutes) =>
    assert.ok(Math.abs(Date.parse(at) - Date.now() - minutes * 60_000) < 60_000, `${minutes} minutes`)
  const scope = await mine.post('/platform/tenant-sessions', {
    tenantId: admin.tenantId,
    password: keys.owner,
    reason: '만료 확인',
  })
  near(scope.expiresAt, 10)
  const open = (status) => mine.get('/platform/data/teams', status, { 'X-Tenant-Session': scope.scopeId })
  await open(200)
  await sql("UPDATE sessions SET scope_end=now()-interval '1 second' WHERE scope_id=$1", [scope.scopeId])
  assert.equal(await open(403), 'SCOPE_EXPIRED')
  const idle = api(origin, 'platform')
  const { ownerId } = await idle.login('owner', keys.owner)
  const { rows } = await sql(
    `SELECT digest,idle_until AS until FROM sessions WHERE surface='platform' AND account_id IS NOT NULL
      ORDER BY expires_at DESC LIMIT 1`,
  )
  assert.ok(ownerId)
  near(rows[0].until, 10)
  await idle.get('/platform/tenants')
  await sql("UPDATE sessions SET idle_until=now()-interval '1 second' WHERE digest=$1", [rows[0].digest])
  await idle.get('/platform/tenants', 401)
}

async function leave(origin, operator, keys) {
  // Forty days into the period. What was carried into it can be used for twenty more.
  const start = add(today(), add(today(), -40).endsWith('02-29') ? -41 : -40)
  const end = add(today(), 20)
  const carryValidDays = (Date.parse(end) - Date.parse(start)) / 86_400_000
  const c = await company(origin, operator, keys, '휴가 한도', yearly(start, { carryValidDays }))
  await c.post(add(start, -1), { kind: 'grant', minutes: 5 * day })
  const carry = async (status) => {
    const source = await c.on(add(start, -1))
    return c.post(
      today(),
      {
        kind: 'carry',
        sourceFromDate: source.fromDate,
        sourceUntilDate: source.untilDate,
        sourceETag: source.etag,
      },
      status,
    )
  }
  await carry(201)
  // Three days are left in the old period, and the new one took its share already.
  assert.equal((await c.on(add(start, -1))).remainingMinutes, 3 * day)
  assert.equal(await carry(409), 'CARRY_CONFLICT')
  const now = await c.on(today())
  assert.deepEqual([now.carriedMinutes, now.carryUntil, now.remainingMinutes], [2 * day, end, 12 * day])
  // The last day takes one of the two. From the day after, neither is left.
  await c.preview(add(end, -1), 11)
  assert.equal(await c.preview(add(end, -1), 12, 409), 'INSUFFICIENT_BALANCE')
  await c.preview(end, 10)
  assert.equal(await c.preview(end, 11, 409), 'INSUFFICIENT_BALANCE')

  assert.equal(await c.preview(today(), 3 * 366 + 1, 422), 'INVALID_LEAVE_PERIOD')
  assert.equal(await c.preview(today(), 3 * 366, 409), 'INSUFFICIENT_BALANCE')

  // Two requests were apart when they were sent. At the last approval they are not.
  const [first, second] = [await c.request(add(today(), 3), 1), await c.request(add(today(), 5), 1)]
  await c.submit(first)
  const doc = await c.submit(second)
  await fixture(origin, (db) =>
    db.query(
      `UPDATE leave_requests SET starts_at=o.starts_at,ends_at=o.ends_at FROM leave_requests o
        WHERE leave_requests.tenant_id=$1 AND leave_requests.id=$2 AND o.tenant_id=$1 AND o.id=$3`,
      [c.admin.tenantId, first.id, second.id],
    ),
  )
  assert.equal(await c.approve(doc, 409), 'LEAVE_OVERLAP')
  assert.equal((await c.member.get('/approvals/' + doc.id)).state, 'pending')
  assert.equal((await c.on(today())).usedMinutes, 0)
}

async function attendance(origin, operator, keys) {
  const admin = await freshCompany(origin, operator, keys.owner, '근태 한도')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const lead = await admin.colleague('lead', '팀장', [team.id], { leadTeamIds: [team.id] })
  const member = await admin.colleague('ga', '가람', [team.id])
  const hr = await admin.colleague('hr', '인사', [team.id], { hrAll: true })
  await publish(admin, 'work', workRules)
  await longAgo(origin, admin.tenantId)
  const [mon, tue, wed, thu, fri, , sun] = lastWeek()

  // A correction is asked for, and another shift fills that time before it is approved.
  const morning = await pastShift(origin, member, tue, '09:00', '12:00')
  const asked = await member.post(
    `/me/shifts/${morning.id}/correction-requests`,
    { requestedStart: seoul(tue, '09:00'), requestedEnd: seoul(tue, '18:00'), reason: '퇴근을 일찍 누름' },
    201,
    match(morning),
  )
  await pastShift(origin, member, tue, '14:00', '16:00')
  const approve = (status) =>
    lead.post(`/me/shift-reviews/${asked.id}/decisions`, { decision: 'approve' }, status, match(asked))
  assert.equal(await approve(409), 'SHIFT_OVERLAP')
  assert.equal((await member.get('/me/shifts/' + morning.id)).effectiveEndedAt, morning.effectiveEndedAt)

  // Nobody is missed before the day they joined or after the day they left.
  await fixture(origin, async (db) => {
    for (const [id, joined, ended] of [
      [lead.id, wed, null],
      [hr.id, '2020-01-02', thu],
    ])
      await db.query(
        `INSERT INTO hr_records(tenant_id,member_id,employee_number,department,position,joined_on,ended_on)
          VALUES($1,$2,$2,'제품','사원',$3,$4)`,
        [admin.tenantId, id, joined, ended],
      )
  })
  await settleFrom(origin, admin, mon)
  const missing = async (user) =>
    (await user.get(`/me/shift-days?from=${mon}&to=${add(sun, 1)}`)).items.map((item) => item.date).sort()
  assert.deepEqual(await missing(lead), [wed, thu, fri, add(fri, 1), sun])
  assert.deepEqual(await missing(hr), [mon, tue, wed, thu])
}

// The last minute a flexible day may start in still counts.
async function lastMinute(origin, operator, keys) {
  const admin = await freshCompany(origin, operator, keys.owner, '유연근무 한도')
  await publish(admin, 'work', workRules)
  await longAgo(origin, admin.tenantId)
  const clock = () =>
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', timeStyle: 'short' }).format(new Date())
  const schedule = (flexStartTo) =>
    fixture(origin, (db) =>
      db.query(
        `UPDATE business_policies SET rules=rules||jsonb_build_object('enabledModes','["flexible"]'::jsonb,
          'schedules',jsonb_build_array((rules#>'{schedules,0}')||$2::jsonb)) WHERE tenant_id=$1 AND kind='work'`,
        [admin.tenantId, JSON.stringify({ mode: 'flexible', flexStartFrom: '00:00', flexStartTo })],
      ),
    )
  for (let attempt = 0; ; attempt++) {
    const time = clock()
    await schedule(time)
    const result = await admin.post(
      '/me/shifts',
      { mode: 'flexible', location: 'office', workPolicyVersion: 1 },
      [201, 422],
    )
    if (result.id) return
    // The minute went by in between.
    assert.ok(clock() !== time && attempt < 3, String(result))
  }
}

export async function ruleLimitsTest(
  origin,
  keys,
  parts = [delegation, expiry, leave, attendance, lastMinute],
) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  for (const part of parts) await part(origin, operator, keys)
}
