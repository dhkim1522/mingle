import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'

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

  const grant = await admin.post('/me/delegations', {
    delegateId: peerId,
    scope: 'general',
    fromTime: new Date(Date.now() - 60000).toISOString(),
    toTime: new Date(Date.now() + 3600000).toISOString(),
  })
  try {
    const current = await submit(employee, await make(), version, [seq(adminId)])
    assert.ok((await peer.get('/approvals?box=inbox')).items.some((d) => d.id === current.id))
    const result = await act(peer, current, 'decisions', {
      stepId: current.steps[0].id,
      decision: 'approve',
      delegationId: grant.id,
    })
    assert.equal(result.state, 'approved')
    assert.equal(result.steps[0].actualActorId, peerId)
    assert.equal(result.steps[0].approverId, adminId)
    await peer.get(path(current), 404)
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

async function leaveApproval(admin, employee, peer, adminId, employeeId, peerId, version) {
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
  const partial = await employee.post(
    '/me/leave-preview',
    { ...period, unit: 'hour', startsAt: `${begin}T11:00:00+09:00`, endsAt: `${begin}T14:00:00+09:00` },
    200,
  )
  assert.equal(partial.minutesToDebit, 120)
  const estimate = await employee.post('/me/leave-preview', period, 200)
  assert.equal(estimate.minutesToDebit, 480)
  const leave = await employee.post('/me/leaves', {
    period,
    reason: '팀 비공개',
    workPolicyVersion: estimate.workPolicyVersion,
    leavePolicyVersion: estimate.leavePolicyVersion,
  })
  const draft = await employee.get(`/approvals/${leave.approvalId}`)
  const doc = await submit(employee, draft, version, [{ mode: 'parallel', approverIds: [adminId, peerId] }])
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
  const debits = (await admin.get(`${base}/leave-entries${range}`)).items.filter(
    (e) => e.kind === 'debit' && e.leaveType === 'manual',
  )
  assert.equal(debits.length, 1)
  assert.equal(debits[0].reason, undefined)

  await post(await account(), 'grant', 480)
  const source = await account()
  const next = async () =>
    (await admin.get(`${base}/leave-balances`)).items.find(
      (b) => b.leaveType === 'manual' && b.fromDate === source.untilDate,
    )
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
  await admin.post(`${base}/leave-entries`, { ...carry, sourceETag: after.etag }, 409, match(await next()))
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
  const version = await publication(admin, employee, adminId, token)
  await leaveApproval(admin, employee, peer, adminId, employeeId, peerId, version)
  await decisions(admin, employee, peer, adminId, peerId, version, `결재 확인 ${token}`)
}
