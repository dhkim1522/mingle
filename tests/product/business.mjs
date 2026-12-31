import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

const key = () => ({ 'Idempotency-Key': randomUUID() })
const match = (item) => ({ 'If-Match': item.etag })
const date = (instant) => instant.toISOString().slice(0, 10)
const seq = (member) => ({ mode: 'sequential', approverIds: [member] })
const path = (doc) => `/approvals/${doc.id}`
const act = (client, doc, action, body, status = 200, headers = {}) =>
  client.post(`${path(doc)}/${action}`, body, status, { ...match(doc), ...headers })
const submit = (client, doc, policyVersion, stages, referenceIds = []) =>
  act(client, doc, 'submit', { policyVersion, stages, referenceIds })

async function publication(admin, employee, adminId, token) {
  const base = '/admin/policies'
  await employee.get(`${base}/work`, 403)
  const work = await admin.get(`${base}/work`)
  const leave = await admin.get(`${base}/leave`)
  const approval = await admin.get(`${base}/approval`)
  const future = new Date(Date.now() + 90 * 86400000)
  const effectiveFrom = date(
    new Date(
      Math.max(
        +future,
        Date.parse(leave.effectiveFrom) + 86400000,
        Date.parse(approval.effectiveFrom) + 86400000,
      ),
    ),
  )
  const policy = (rules) => ({ rules, reason: '검증용 예약 발행', effectiveFrom })
  // Team membership overlaps even when both policies start in the future.
  await admin.request(
    'PUT',
    `${base}/work`,
    policy({ ...work.rules, targetTeamIds: ['product', 'design'] }),
    409,
    match(work),
  )
  const leaveRules = structuredClone(leave.rules)
  leaveRules.leaveTypes[0].name = `연차 ${token}`
  const approvalRules = {
    ...approval.rules,
    enabledModes: [...new Set([...approval.rules.enabledModes, 'amountRoute'])],
    amountRoutes: [{ minKrw: 0, maxExclusiveKrw: null, stages: [seq(adminId)] }],
  }
  const batch = {
    leave: { expectedTag: leave.etag, policy: policy(leaveRules) },
    approval: { expectedTag: approval.etag, policy: policy(approvalRules) },
  }
  await admin.post(
    `${base}/publish`,
    { ...batch, approval: { ...batch.approval, expectedTag: '"stale"' } },
    412,
  )
  assert.equal((await admin.get(`${base}/leave`)).version, leave.version)
  const receipt = key()
  const published = await admin.post(`${base}/publish`, batch, 201, receipt)
  assert.equal((await admin.post(`${base}/publish`, batch, 201, receipt)).releaseId, published.releaseId)
  const history = (await admin.get('/admin/change-history')).items.filter(
    (row) => row.releaseId === published.releaseId,
  )
  assert.equal(history.length, 2)
  assert.ok(history.every((row) => row.effectiveFrom === effectiveFrom && !row.reason && !row.rules))
  const active = await employee.get('/me/policies')
  assert.notEqual(active.approval.version, published.approval.version)
  assert.equal(active.approval.amountRoutes, undefined)
  return active.approval.version
}

async function decisions(admin, employee, peer, adminId, peerId, version, title) {
  const make = () => employee.post('/approvals', { title, body: '검토 요청' })
  const draft = await make()
  await admin.get(path(draft), 404)
  const route = { policyVersion: version, stages: [seq(adminId)], referenceIds: [peerId] }
  const preview = await act(employee, draft, 'route-preview', route)
  assert.equal(preview.source, 'author')
  assert.equal((await employee.get(path(draft))).state, 'draft')
  const doc = await act(employee, draft, 'submit', route)
  const decision = { stepId: doc.steps[0].id, decision: 'approve' }
  assert.ok((await peer.get('/approvals?box=reference')).items.some((r) => r.id === doc.id))
  await act(peer, doc, 'decisions', decision, 403)
  const recalled = await act(employee, doc, 'withdraw')
  assert.equal(recalled.state, 'withdrawn')
  const contested = await submit(employee, await make(), version, [seq(adminId)])
  const outcomes = await Promise.all([
    act(employee, contested, 'withdraw', undefined, [200, 412]),
    act(admin, contested, 'decisions', { stepId: contested.steps[0].id, decision: 'approve' }, [200, 412]),
  ])
  assert.equal(outcomes.filter((value) => value === 'VERSION_CONFLICT').length, 1)
  const winner = outcomes.find((value) => value.state)
  assert.equal((await employee.get(path(contested))).state, winner.state)
  assert.ok(['approved', 'withdrawn'].includes(winner.state))

  const grant = await admin.post('/me/delegations', {
    delegateId: peerId,
    scope: 'general',
    fromTime: new Date(Date.now() - 60000).toISOString(),
    toTime: new Date(Date.now() + 3600000).toISOString(),
  })
  try {
    const current = await submit(employee, await make(), version, [seq(adminId)])
    assert.ok((await peer.get('/approvals?box=inbox')).items.some((d) => d.id === current.id))
    const choice = { stepId: current.steps[0].id, decision: 'approve', delegationId: grant.id }
    const once = key()
    const result = await act(peer, current, 'decisions', choice, 200, once)
    assert.equal(result.state, 'approved')
    assert.equal(result.steps[0].actualActorId, peerId)
    assert.equal(result.steps[0].approverId, adminId)
    await peer.get(path(current), 404)
    // 응답을 잃고 다시 보내도 처리된 결재라고 알리고, 문서는 보여 주지 않는다.
    assert.equal(await act(peer, current, 'decisions', choice, 409, once), 'ALREADY_DECIDED')
  } finally {
    await admin.post(`/me/delegations/${grant.id}/revoke`, undefined, 200, match(grant))
  }

  const terminal = await submit(employee, await make(), version, [seq(adminId), seq(peerId)])
  const memberPath = `/admin/members/${peerId}`
  const original = await admin.get(memberPath)
  const suspended = await admin.patch(memberPath, { status: 'suspended' }, original.etag)
  try {
    const closed = await employee.get(path(terminal))
    assert.equal(closed.state, 'systemClosed')
    assert.equal(closed.closedReason, 'approverSuspended')
    assert.ok(closed.steps.every((s) => s.state === 'cancelled'))
  } finally {
    await admin.patch(
      memberPath,
      { status: 'active', roles: original.roles, teamIds: original.teamIds },
      suspended.etag,
    )
  }
}

async function leaveApproval(origin, admin, employee, peer, adminId, employeeId, peerId, version) {
  const base = `/hr/records/${employeeId}`
  const now = new Date(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })}T00:00:00Z`)
  const day = new Date(+now + 14 * 86400000)
  while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1)
  if (day.getUTCFullYear() !== now.getUTCFullYear()) day.setUTCDate(day.getUTCDate() - 21)
  const begin = date(day)
  const end = date(new Date(+day + 86400000))
  const period = {
    leaveType: 'manual',
    unit: 'day',
    startsAt: `${begin}T00:00:00+09:00`,
    endsAt: `${end}T00:00:00+09:00`,
  }
  const range = `?from=${begin}&to=${end}`
  const account = async () => {
    const { items } = await admin.get(`${base}/leave-balances`)
    return items.find((b) => b.leaveType === 'manual' && b.fromDate <= begin && b.untilDate > begin)
  }
  const entry = (balance, kind, minutes) => ({
    kind,
    minutes,
    leaveType: 'manual',
    fromDate: balance.fromDate,
    untilDate: balance.untilDate,
    reason: '인수 검증',
  })
  const post = (balance, kind, minutes) =>
    admin.post(`${base}/leave-entries`, entry(balance, kind, minutes), 201, match(balance))
  const initial = await account()
  await employee.get(`${base}/leave-balances`, 403)
  await admin.post(`/hr/records/${adminId}/leave-entries`, entry(initial, 'grant', 720), 403, match(initial))
  await post(initial, 'grant', 720)
  const before = await account()
  assert.equal(before.remainingMinutes - initial.remainingMinutes, 720)
  // Span exactly the last and first working days, even when Jan 1 is a weekend.
  const next = async () =>
    (await admin.get(base + '/leave-balances')).items.find(
      (b) => b.leaveType === 'manual' && b.fromDate === before.untilDate,
    )
  const previousDay = new Date(Date.parse(before.untilDate) - 86400000)
  const nextDay = new Date(before.untilDate)
  while ([0, 6].includes(previousDay.getUTCDay())) previousDay.setUTCDate(previousDay.getUTCDate() - 1)
  while ([0, 6].includes(nextDay.getUTCDay())) nextDay.setUTCDate(nextDay.getUTCDate() + 1)
  const upcoming = await next()
  await post(upcoming, 'adjustment', 480)
  const across = await employee.post(
    '/me/leave-preview',
    {
      ...period,
      startsAt: date(previousDay) + 'T00:00:00+09:00',
      endsAt: date(new Date(+nextDay + 86400000)) + 'T00:00:00+09:00',
    },
    200,
  )
  assert.equal(across.workdays, 2)
  assert.equal(across.scheduledMinutes, 960)
  assert.deepEqual(across.balances, [
    {
      fromDate: before.fromDate,
      untilDate: before.untilDate,
      minutesToDebit: 480,
      remainingAfter: before.remainingMinutes - 480,
    },
    {
      fromDate: upcoming.fromDate,
      untilDate: upcoming.untilDate,
      minutesToDebit: 480,
      remainingAfter: upcoming.remainingMinutes,
    },
  ])
  await post(await next(), 'adjustment', -480)
  const partial = await employee.post(
    '/me/leave-preview',
    { ...period, unit: 'hour', startsAt: `${begin}T11:00:00+09:00`, endsAt: `${begin}T14:00:00+09:00` },
    200,
  )
  assert.equal(partial.minutesToDebit, 120)
  assert.equal(partial.scheduledMinutes, 120)
  const configured = await employee.get('/me/policies')
  assert.deepEqual(configured.work.workdays, [1, 2, 3, 4, 5])
  assert.equal(configured.leave.leaveTypes.find((type) => type.code === 'personal').paid, false)
  const night = {
    ...period,
    workMode: 'shiftNight',
    startsAt: `${begin}T22:00:00+09:00`,
    endsAt: `${end}T06:00:00+09:00`,
  }
  const overnight = await employee.post('/me/leave-preview', night, 200)
  assert.equal(overnight.scheduledMinutes, 420)
  assert.equal(overnight.minutesToDebit, 420)
  const free = await employee.post('/me/leave-preview', { ...night, leaveType: 'personal' }, 200)
  assert.equal(free.scheduledMinutes, 420)
  assert.equal(free.minutesToDebit, 0)
  assert.deepEqual(free.balances, [])
  assert.equal(free.workdays, 1)
  const applied = await employee.post('/me/leaves', {
    period: night,
    workPolicyVersion: overnight.workPolicyVersion,
    leavePolicyVersion: overnight.leavePolicyVersion,
  })
  assert.equal(applied.period.workMode, 'shiftNight')
  const nightDraft = await employee.get(`/approvals/${applied.approvalId}`)
  assert.equal(nightDraft.leave.period.workMode, 'shiftNight')
  assert.deepEqual(nightDraft.leave.duration, { days: 1, minutes: 420 })
  const nightDoc = await submit(employee, nightDraft, version, [seq(adminId)])
  assert.equal(nightDoc.leave.minutesToDebit, 420)
  await act(employee, nightDoc, 'withdraw')
  assert.equal((await account()).remainingMinutes, before.remainingMinutes)
  await employee.post('/me/leave-preview', { ...night, workMode: 'fixed' }, 422)
  const half = await employee.post(
    '/me/leave-preview',
    { ...night, unit: 'halfDay', endsAt: `${end}T01:30:00+09:00` },
    200,
  )
  assert.equal(half.minutesToDebit, 210)
  const quarter = await employee.post(
    '/me/leave-preview',
    { ...night, unit: 'quarterDay', startsAt: `${end}T03:00:00+09:00`, endsAt: `${end}T04:45:00+09:00` },
    200,
  )
  assert.equal(quarter.minutesToDebit, 105)
  await employee.post(
    '/me/leave-preview',
    { ...night, unit: 'quarterDay', endsAt: `${end}T00:00:00+09:00` },
    422,
  )
  const estimate = await employee.post('/me/leave-preview', period, 200)
  assert.equal(estimate.minutesToDebit, 480)
  const leave = await employee.post('/me/leaves', {
    period,
    reason: '팀 비공개',
    workPolicyVersion: estimate.workPolicyVersion,
    leavePolicyVersion: estimate.leavePolicyVersion,
  })
  const draft = await employee.get(`/approvals/${leave.approvalId}`)
  // Two days fit only if the first one is not counted: 720 minutes are left and each day takes 480.
  assert.equal(before.remainingMinutes, 720)
  const nextPeriod = {
    ...period,
    startsAt: `${end}T00:00:00+09:00`,
    endsAt: `${date(new Date(+day + 2 * 86400000))}T00:00:00+09:00`,
  }
  const nextLeave = await employee.post('/me/leaves', {
    period: nextPeriod,
    workPolicyVersion: estimate.workPolicyVersion,
    leavePolicyVersion: estimate.leavePolicyVersion,
  })
  const nextDraft = await employee.get(`/approvals/${nextLeave.approvalId}`)
  const doc = await submit(employee, draft, version, [{ mode: 'parallel', approverIds: [adminId, peerId] }])
  assert.equal(await employee.post('/me/leave-preview', nextPeriod, 409), 'INSUFFICIENT_BALANCE')
  const over = await act(
    employee,
    nextDraft,
    'submit',
    { policyVersion: version, stages: [seq(adminId)], referenceIds: [] },
    409,
  )
  assert.equal(over, 'INSUFFICIENT_BALANCE')
  assert.equal((await employee.get(path(nextDraft))).state, 'draft')
  const fits = { ...nextPeriod, unit: 'halfDay', workMode: 'fixed', startsAt: `${end}T14:00:00+09:00` }
  const rest = await employee.post('/me/leave-preview', { ...fits, endsAt: `${end}T18:00:00+09:00` }, 200)
  assert.deepEqual([rest.minutesToDebit, rest.remainingAfter], [240, 0])
  const first = await act(admin, doc, 'decisions', {
    stepId: doc.steps.find((s) => s.approverId === adminId).id,
    decision: 'approve',
  })
  assert.equal(first.state, 'pending')
  assert.equal((await account()).remainingMinutes, before.remainingMinutes)
  await act(employee, first, 'withdraw', undefined, 409)
  const choice = { stepId: doc.steps.find((s) => s.approverId === peerId).id, decision: 'approve' }
  await act(peer, doc, 'decisions', choice, 412)
  await post(before, 'adjustment', -before.remainingMinutes)
  await act(peer, first, 'decisions', choice, 409)
  assert.equal((await employee.get(path(first))).state, 'pending')
  await post(await account(), 'adjustment', before.remainingMinutes)
  const receipt = key()
  assert.equal((await act(peer, first, 'decisions', choice, 200, receipt)).state, 'approved')
  assert.equal((await act(peer, first, 'decisions', choice, 200, receipt)).state, 'approved')
  assert.equal((await account()).remainingMinutes, before.remainingMinutes - 480)
  await employee.post('/me/leave-preview', period, 409)
  const calendar = await employee.get(`/teams/product/calendar${range}`)
  const absence = calendar.items.find((item) => item.type === 'absence' && item.name === '이윤서')
  assert.deepEqual(Object.keys(absence).sort(), ['endsAt', 'name', 'startsAt', 'type'])
  const filtered = await employee.get(`/teams/product/calendar${range}&assigneeId=${employeeId}`)
  assert.ok(filtered.items.some((item) => item.type === 'absence' && item.name === '이윤서'))
  const debits = (await admin.get(`${base}/leave-entries${range}`)).items.filter(
    (e) => e.kind === 'debit' && e.leaveType === 'manual',
  )
  assert.equal(debits.length, 1)
  assert.equal(debits[0].reason, undefined)

  await post(await account(), 'grant', 480)
  const source = await account()
  const target = await next()
  const carry = {
    kind: 'carry',
    reason: '수동 이월',
    leaveType: 'manual',
    fromDate: target.fromDate,
    untilDate: target.untilDate,
    sourceFromDate: source.fromDate,
    sourceUntilDate: source.untilDate,
    sourceETag: source.etag,
  }
  const added = await admin.post(`${base}/leave-entries`, carry, 201, match(target))
  assert.equal(added.minutes, 480)
  const after = await account()
  assert.equal(after.remainingMinutes, source.remainingMinutes - 480)
  assert.equal((await next()).carriedMinutes, 480)
  assert.equal((await next()).carryRemainingMinutes, 480)
  assert.equal((await next()).expiredMinutes, 0)
  assert.equal((await next()).carryUntil, date(new Date(Date.parse(target.fromDate) + 90 * 86400000)))
  await admin.post(`${base}/leave-entries`, { ...carry, sourceETag: after.etag }, 409, match(await next()))

  // Use carry first, then reverse only the posted debit. This date is always after
  // the December browser fixtures and before the 90-day expiry.
  const future = new Date(Date.parse(target.fromDate) + 78 * 86400000)
  while (future.getUTCDay() !== 1) future.setUTCDate(future.getUTCDate() + 1)
  const scheduled = date(future)
  const query = `?from=${scheduled}&to=${date(new Date(+future + 86400000))}`
  const calendarIncludes = async () =>
    (await employee.get('/teams/product/calendar' + query)).items.some(
      (r) => r.type === 'absence' && r.name === '이윤서',
    )
  const time = {
    leaveType: 'manual',
    unit: 'halfDay',
    startsAt: scheduled + 'T09:00:00+09:00',
    endsAt: scheduled + 'T14:00:00+09:00',
  }
  const scheduledPath = base + '/leave-requests'
  const cancelBody = { reason: '일정 변경' }
  const apply = async (requested) => {
    const estimate = await employee.post('/me/leave-preview', requested, 200)
    const draft = await employee.post('/me/leaves', {
      period: requested,
      reason: '공개하지 않는 신청 사유',
      workPolicyVersion: estimate.workPolicyVersion,
      leavePolicyVersion: estimate.leavePolicyVersion,
    })
    await employee.post('/me/leaves/' + draft.id + '/cancel', cancelBody, 409, match(draft))
    const pending = await submit(employee, await employee.get('/approvals/' + draft.approvalId), version, [
      seq(adminId),
    ])
    await act(admin, pending, 'decisions', { stepId: pending.steps[0].id, decision: 'approve' })
    return employee.get('/me/leaves/' + draft.id)
  }
  assert.equal((await next()).leaveTypeName, '보상 휴가')
  const booked = await apply(time)
  assert.equal(booked.leaveTypeName, '보상 휴가')
  assert.ok(await calendarIncludes())
  assert.equal((await next()).carryRemainingMinutes, 240)
  await peer.get(scheduledPath, 403)
  const schedule = (await admin.get(scheduledPath)).items.find((r) => r.id === booked.id)
  assert.equal(schedule.reason, undefined)
  assert.equal(schedule.approvalId, undefined)
  assert.equal(schedule.etag, booked.etag)
  assert.deepEqual(schedule.duration, { days: 1, minutes: 240 })
  const decisions = async () =>
    (await employee.get('/notifications?limit=100')).items
      .filter((item) => item.targetId === booked.approvalId && item.category === 'attendance')
      .map(({ result, person }) => ({ result, person }))
  const decided = await decisions()
  assert.equal(decided.length, 1)
  assert.equal(decided[0].result, 'approved')
  assert.ok(decided[0].person)
  const mine = '/me/leaves/' + booked.id + '/cancel'
  const managed = scheduledPath + '/' + booked.id + '/cancel'
  await peer.post(mine, cancelBody, 404, match(booked))
  await employee.post(managed, cancelBody, 403, match(booked))
  await admin.post(
    '/hr/records/' + adminId + '/leave-requests/' + booked.id + '/cancel',
    cancelBody,
    403,
    match(booked),
  )
  await employee.post(mine, cancelBody, 428)
  await employee.post(mine, { reason: '   ' }, 422, match(booked))
  await employee.post(mine, cancelBody, 412, { 'If-Match': '"old"' })
  const competing = [
    [employee, mine],
    [admin, managed],
  ].map(([actor, url]) => {
    const headers = { ...match(booked), ...key() }
    return (status) => actor.post(url, cancelBody, status, headers)
  })
  const outcomes = await Promise.all(competing.map((run) => run([204, 412])))
  assert.equal(outcomes.filter((value) => value === 'VERSION_CONFLICT').length, 1)
  await competing[outcomes.indexOf(undefined)](204)
  assert.ok(!(await calendarIncludes()))
  assert.ok(!(await admin.get(scheduledPath)).items.some((i) => i.id === booked.id))
  const cancelled = await employee.get('/me/leaves/' + booked.id)
  assert.ok(cancelled.cancelledAt)
  assert.notEqual(cancelled.etag, booked.etag)
  await employee.post(mine, cancelBody, 409, match(cancelled))
  const retained = await employee.get('/approvals/' + booked.approvalId)
  // The cancellation notice does not read as another approval. Whoever cancels their own leave gets none.
  const told = outcomes[0] ? [{ result: undefined, person: undefined }] : []
  assert.deepEqual(await decisions(), [...told, ...decided])
  assert.equal(retained.state, 'approved')
  assert.equal(retained.leave.cancelledAt, cancelled.cancelledAt)
  const restored = await next()
  assert.equal(restored.usedMinutes, 0)
  assert.equal(restored.carryRemainingMinutes, 480)
  assert.equal(restored.remainingMinutes, 480)
  const entries = (await admin.get(base + '/leave-entries' + query)).items
  assert.equal(
    entries.filter((e) => e.kind === 'refund' && e.minutes === 240 && e.leaveTypeName === '보상 휴가').length,
    1,
  )
  assert.equal(entries.filter((e) => e.kind === 'debit' && e.minutes === -240).length, 1)
  const replacement = await apply(time)
  assert.notEqual(replacement.approvalId, booked.approvalId)
  await admin.post(scheduledPath + '/' + replacement.id + '/cancel', cancelBody, 204, match(replacement))
  assert.equal((await next()).carryRemainingMinutes, 480)
  await leaveChanges()
  const old = await apply({
    ...time,
    leaveType: 'personal',
    startsAt: '2024-04-01T09:00:00+09:00',
    endsAt: '2024-04-01T14:00:00+09:00',
  })
  assert.deepEqual(old.duration, { days: 1, minutes: 240 })
  assert.equal(old.minutesToDebit, 0)
  await employee.post('/me/leaves/' + old.id + '/cancel', cancelBody, 409, match(old))
  const past = { ...time, leaveType: 'personal', replacesId: old.id }
  assert.equal(await employee.post('/me/leave-preview', past, 409), 'LEAVE_NOT_CHANGEABLE')

  // An approved leave moves only when its new dates are approved.
  async function leaveChanges() {
    const day = (offset) => date(new Date(+future + offset * 86400000))
    const half = (offset) => ({
      ...time,
      startsAt: day(offset) + 'T09:00:00+09:00',
      endsAt: day(offset) + 'T14:00:00+09:00',
    })
    const whole = { ...time, unit: 'day', workMode: 'fixed', endsAt: scheduled + 'T18:00:00+09:00' }
    const leaveOf = (id) => employee.get('/me/leaves/' + id)
    const ask = async (from, wanted, extra = {}, status = 201) => {
      const { workPolicyVersion, leavePolicyVersion } = await employee.get('/me/policies').then((now) => ({
        workPolicyVersion: now.work.version,
        leavePolicyVersion: now.leave.version,
      }))
      return employee.post(
        '/me/leaves',
        {
          period: wanted,
          replacesId: from.id,
          reason: '회의 일정',
          workPolicyVersion,
          leavePolicyVersion,
          ...extra,
        },
        status,
      )
    }
    const send = async (draft, status, approver = adminId) => {
      const doc = await employee.get('/approvals/' + draft.approvalId)
      const body = { policyVersion: version, stages: [seq(approver)] }
      return act(employee, doc, 'submit', body, status)
    }
    const decide = (doc, decision, status, client = admin, extra = {}) =>
      act(client, doc, 'decisions', { stepId: doc.steps[0].id, decision, ...extra }, status)
    const yes = (doc, status) => decide(doc, 'approve', status)
    const cancel = async (id, status = 204) =>
      employee.post('/me/leaves/' + id + '/cancel', cancelBody, status, match(await leaveOf(id)))
    const kept = async (id) => {
      assert.equal((await leaveOf(id)).cancelledAt, undefined)
      assert.equal((await next()).usedMinutes, 240)
      assert.ok(await calendarIncludes())
    }

    const first = await apply(time)
    // Overlapping dates are free for the change alone, and what the leave took counts as returned.
    assert.equal(await employee.post('/me/leave-preview', whole, 409), 'LEAVE_OVERLAP')
    const seen = await employee.post('/me/leave-preview', { ...whole, replacesId: first.id }, 200)
    assert.deepEqual([seen.minutesToDebit, seen.remainingAfter], [480, 0])
    await peer.post('/me/leave-preview', { ...whole, replacesId: first.id }, 404)
    await ask(first, time, {}, 422)
    await ask(first, { ...whole, leaveType: 'personal' }, {}, 422)
    await ask(first, whole, { reason: ' ' }, 422)
    const draft = await ask(first, whole)
    const spare = await ask(first, half(1))
    assert.deepEqual([draft.leaveTypeName, draft.replaces.id], ['보상 휴가', first.id])
    const doc = await send(draft)
    assert.equal(doc.title, '보상 휴가 변경 신청')
    const read = await admin.get(path(doc))
    assert.equal(read.leave.replaces.period.startsAt, first.period.startsAt)
    assert.equal(read.leave.replaces.reason, undefined)
    assert.deepEqual((await leaveOf(first.id)).change, { approvalId: doc.id, state: 'pending' })
    await kept(first.id)
    // One change at a time. Only what goes beyond the approved leave is set aside.
    assert.equal(await send(spare, 409), 'LEAVE_CHANGE_PENDING')
    assert.equal(await employee.post('/me/leave-preview', half(1), 409), 'INSUFFICIENT_BALANCE')
    await decide(doc, 'reject', 200, admin, { reason: '날짜 확인' })
    assert.equal((await employee.post('/me/leave-preview', half(1), 200)).remainingAfter, 0)
    const recalled = await send(spare)
    // A change of the same length holds nothing more.
    assert.equal((await employee.post('/me/leave-preview', half(2), 200)).remainingAfter, 0)
    await act(employee, recalled, 'withdraw')
    await kept(first.id)

    // Cancelling the leave ends the change that waits for it.
    assert.equal((await employee.get(path(doc))).leave.replaces.cancelled, undefined)
    const orphan = await send(await ask(first, half(1)))
    await cancel(first.id)
    const closed = await employee.get(path(orphan))
    assert.deepEqual([closed.state, closed.closedReason], ['systemClosed', 'leaveCancelled'])
    // The rejected change says so too, so the form offers new leave instead of a change that cannot work.
    assert.equal((await employee.get(path(doc))).leave.replaces.cancelled, true)
    assert.equal((await leaveOf(first.id)).moved, undefined)
    await yes(orphan, 412)
    await yes(closed, 409)
    assert.equal((await next()).remainingMinutes, 480)

    // Approval and cancellation at once: exactly one leave remains, or none.
    const raced = await apply(time)
    const rival = await send(await ask(raced, half(1)))
    const target = match(await leaveOf(raced.id))
    await Promise.all([
      yes(rival, [200, 409, 412]),
      employee.post('/me/leaves/' + raced.id + '/cancel', cancelBody, [204, 409, 412], target),
    ])
    const moved = (await employee.get(path(rival))).state === 'approved'
    assert.ok((await leaveOf(raced.id)).cancelledAt)
    assert.equal((await next()).usedMinutes, moved ? 240 : 0)
    if (moved) await cancel(rival.leave.id)

    // A balance that shrank keeps both the leave and the waiting change. A deputy may then approve once.
    const booked = await apply(time)
    const grown = await send(await ask(booked, whole))
    const adjust = async (minutes) => {
      const now = await next()
      const { leaveType, fromDate, untilDate } = now
      await admin.post(
        base + '/leave-entries',
        { kind: 'adjustment', reason: '검사', leaveType, fromDate, untilDate, minutes },
        201,
        match(now),
      )
    }
    await adjust(-240)
    assert.equal(await yes(grown, 409), 'INSUFFICIENT_BALANCE')
    assert.equal((await employee.get(path(grown))).state, 'pending')
    await kept(booked.id)
    await adjust(240)
    const lend = () =>
      admin.post('/me/delegations', {
        delegateId: peerId,
        scope: 'leave',
        fromTime: new Date(Date.now() - 60000).toISOString(),
        toTime: new Date(Date.now() + 3600000).toISOString(),
      })
    const revoked = await lend()
    await revoke(revoked)
    await decide(grown, 'approve', [403, 404], peer, { delegationId: revoked.id })
    const grant = await lend()
    const deputy = await decide(grown, 'approve', 200, peer, { delegationId: grant.id })
    assert.equal(deputy.state, 'approved')
    await revoke(grant)
    const old = await leaveOf(booked.id)
    assert.deepEqual([old.change.state, old.cancelledBy, old.moved], ['approved', employeeId, true])
    assert.equal((await admin.get('/approvals/' + booked.approvalId)).leave.moved, true)
    const full = await next()
    assert.deepEqual([full.usedMinutes, full.remainingMinutes, full.carryRemainingMinutes], [480, 0, 0])
    assert.ok(await calendarIncludes())
    await ask(booked, half(1), {}, 409)

    // The moved leave is an ordinary one: it can move again, unless it began before the decision.
    const late = await send(await ask({ id: grown.leave.id }, half(1)))
    const shift = (interval) =>
      fixture(origin, (db) =>
        db.query(
          `UPDATE leave_requests SET starts_at=starts_at-$2::interval,ends_at=ends_at-$2::interval WHERE id=$1`,
          [grown.leave.id, interval],
        ),
      )
    // The leave can be over a year ahead, so go back further than that whatever today is.
    await shift('800 days')
    assert.equal(await yes(late, 409), 'LEAVE_NOT_CHANGEABLE')
    await shift('-800 days')
    assert.equal((await yes(late)).state, 'approved')
    assert.equal((await next()).usedMinutes, 240)
    // Whoever approved the earlier dates hears that they moved, even outside the new route.
    const told = async () =>
      (await admin.get('/notifications?limit=100')).items.filter((n) => n.targetId === late.id).length
    const before = await told()
    const last = await send(await ask(late.leave, half(2)), 200, peerId)
    await decide(last, 'approve', 200, peer)
    assert.equal(await told(), before + 1)
    await cancel(last.leave.id)
    assert.equal((await next()).remainingMinutes, 480)
  }
  function revoke(grant) {
    return admin.post('/me/delegations/' + grant.id + '/revoke', undefined, 200, match(grant))
  }
}

async function amountBoundaries(admin, employee, adminId, peerId) {
  const url = '/admin/policies/approval'
  const current = await admin.get(url)
  const effectiveFrom = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  const routes = [
    { minKrw: 0, maxExclusiveKrw: 1_000_000, stages: [seq(adminId)] },
    { minKrw: 1_000_000, maxExclusiveKrw: null, stages: [seq(adminId), seq(peerId)] },
  ]
  const publish = (amountRoutes, expected, status = 200) =>
    admin.request(
      'PUT',
      url,
      {
        effectiveFrom,
        reason: '결재선 경계 검증',
        rules: { ...current.rules, amountRoutes },
      },
      status,
      match(expected),
    )
  await publish([routes[0], { ...routes[1], minKrw: 1_000_001 }], current, 422)
  const active = await publish(routes, current)
  const preview = async (amountKrw, stages) => {
    const draft = await employee.post('/approvals', { title: '금액 기준 결재', body: '검토', amountKrw })
    const outcome = await act(employee, draft, 'route-preview', { policyVersion: active.version })
    assert.equal(outcome.source, 'policy')
    assert.deepEqual(outcome.stages, stages)
    return draft
  }
  const low = await preview(999_999, routes[0].stages)
  const high = await preview(1_000_000, routes[1].stages)
  await act(employee, high, 'submit', { policyVersion: active.version, stages: routes[0].stages }, 422)
  const document = await submit(employee, high, active.version)
  await publish(current.rules.amountRoutes, active)
  await act(employee, low, 'submit', { policyVersion: active.version }, 409)
  const original = await employee.get(path(document))
  assert.equal(original.policyVersion, active.version)
  assert.deepEqual(
    original.steps.map((step) => step.approverId),
    [adminId, peerId],
  )
  await act(employee, original, 'withdraw')
}

// The type of leave decides whether a file is needed. A draft that was not sent is continued, not copied.
async function leaveEvidence(admin, employee, peer, adminId) {
  const base = '/admin/policies/leave'
  const publish = async (evidence) => {
    const current = await admin.get(base)
    const rules = structuredClone(current.rules)
    const type = rules.leaveTypes.find((item) => item.code === 'personal')
    if (evidence) type.evidence = evidence
    else delete type.evidence
    const effectiveFrom = date(new Date(Date.now() + 9 * 3600000))
    await admin.request('PUT', base, { rules, reason: '증빙 확인', effectiveFrom }, 200, match(current))
    const { leave, approval } = await employee.get('/me/policies')
    assert.equal(leave.leaveTypes.find((item) => item.code === 'personal').evidence, evidence ?? 'none')
    return approval.version
  }
  const day = new Date(Date.now() + 45 * 86400000)
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1)
  const at = (time) => `${date(day)}T${time}:00+09:00`
  const period = {
    leaveType: 'personal',
    unit: 'day',
    workMode: 'fixed',
    startsAt: at('09:00'),
    endsAt: at('18:00'),
  }
  const ask = async (extra, status, client = employee) => {
    const wanted = extra?.period ?? period
    const seen = await client.post('/me/leave-preview', wanted, 200)
    const { workPolicyVersion, leavePolicyVersion } = seen
    const body = { period: wanted, workPolicyVersion, leavePolicyVersion, ...extra }
    return client.post('/me/leaves', body, status)
  }
  const attach = (doc, name) => {
    const form = new FormData()
    form.append('parentType', 'approval')
    form.append('parentId', doc.id)
    form.append('file', new Blob([name], { type: 'text/plain' }), name)
    return employee.post('/attachments', form)
  }
  const drafts = async () => (await employee.get('/approvals?box=drafts&limit=100')).items.length

  // A policy published before files were asked for keeps working without one.
  const configured = await employee.get('/me/policies')
  assert.equal(configured.leave.leaveTypes.find((item) => item.code === 'personal').evidence, 'none')
  const { version } = configured.approval
  const early = await ask()
  const count = await drafts()
  await publish('required')
  let doc = await employee.get(`/approvals/${early.approvalId}`)
  await act(employee, doc, 'submit', { policyVersion: version, stages: [seq(adminId)] }, 409)
  const again = await ask({ reason: '다시 계산', draft: { approvalId: doc.id, attachmentIds: [] } })
  assert.deepEqual([again.id, again.approvalId, again.reason], [early.id, doc.id, '다시 계산'])
  assert.equal(await drafts(), count)
  doc = await employee.get(path(doc))
  const body = { policyVersion: version, stages: [seq(adminId)] }
  assert.equal(await act(employee, doc, 'submit', body, 422), 'REQUIRED_MISSING')
  const [kept, dropped] = [await attach(doc, '확인서.txt'), await attach(doc, '잘못.txt')]
  await ask({ draft: { approvalId: doc.id, attachmentIds: [kept.id] } })
  doc = await employee.get(path(doc))
  assert.deepEqual(doc.attachmentIds, [kept.id])
  assert.notEqual(dropped.id, kept.id)
  // Nobody else can write into it, and what was sent stays as it is.
  await ask({ draft: { approvalId: doc.id, attachmentIds: [] } }, 404, peer)
  const sent = await submit(employee, doc, version, [seq(adminId)])
  assert.deepEqual([sent.state, sent.attachmentIds], ['pending', [kept.id]])
  const week = (instant) => new Date(Date.parse(instant) + 7 * 86400000).toISOString()
  const later = { ...period, startsAt: week(period.startsAt), endsAt: week(period.endsAt) }
  assert.equal(
    await ask({ period: later, draft: { approvalId: doc.id, attachmentIds: [] } }, 409),
    'NOT_DRAFT',
  )
  await act(employee, sent, 'withdraw')
  await publish()
  const [own] = (await employee.get('/me/leave-balances')).items
  assert.equal(own.dailyMinutes, 480)
}

export async function businessTest(origin, keys) {
  const admin = api(origin),
    employee = api(origin),
    peer = api(origin)
  const memberId = (ids) => ids.find((m) => m.tenantId === 'sand').membershipId
  const adminId = memberId(await admin.login('min', keys.min, 'sand'))
  const employeeId = memberId(await employee.login('yun', keys.yun, 'sand'))
  const peerId = memberId(await peer.login('sol', keys.sol, 'sand'))
  const token = randomUUID().slice(0, 8)
  await leaveEvidence(admin, employee, peer, adminId)
  const version = await publication(admin, employee, adminId, token)
  await leaveApproval(origin, admin, employee, peer, adminId, employeeId, peerId, version)
  await decisions(admin, employee, peer, adminId, peerId, version, `결재 확인 ${token}`)
  await amountBoundaries(admin, employee, adminId, peerId)
}
