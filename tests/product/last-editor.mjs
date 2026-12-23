import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'
import { activateIssuedAccount } from './password-links.mjs'

const operatorName = { kind: 'owner', displayName: '플랫폼 운영자' }
const zone = 'Asia/Seoul'
const time = { startsAt: '2031-07-08T01:00:00.000Z', endsAt: '2031-07-08T02:00:00.000Z', timeZone: zone }
const range = '?from=2031-07-01&to=2031-08-01'

// Tasks and schedules say who saved their current version, but only to people who can already
// read them. Two fresh companies keep the departure away from the shared fixtures.
export async function lastEditor(origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  async function company(label) {
    const { id, issued } = await operator.post('/platform/tenants', {
      slug: 'qa-' + randomUUID().slice(0, 8),
      username: 'leader',
      displayName: label + ' 관리자',
      name: label + ' ' + randomUUID().slice(0, 8),
      theme: 'lilac',
      timeZone: zone,
      password: keys.owner,
      reason: '마지막 수정자 확인',
    })
    return Object.assign(await activate(issued.accounts[0], label + ' 관리자'), { tenantId: id })
  }
  async function activate(account, displayName) {
    const client = api(origin)
    await activateIssuedAccount(origin, client, account, randomUUID())
    await client.post('/auth/sessions', { membershipId: account.id })
    const actor = { kind: 'member', membershipId: account.id, displayName }
    return Object.assign(client, { id: account.id, actor })
  }
  const admin = await company('수정자')
  const outsider = await company('다른 회사')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const otherTeam = await admin.post('/admin/teams', { name: '영업팀' })
  async function colleague(username, displayName, { id }, roles = {}) {
    const { accounts } = await admin.post('/admin/accounts', {
      accounts: [
        {
          username,
          personalEmail: username + '@example.com',
          displayName,
          teamIds: [id],
          roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [], ...roles },
        },
      ],
    })
    return activate(accounts[0], displayName)
  }
  const ga = await colleague('ga', '가람', team)
  // Only the author, a team lead or an admin edits a team event.
  const na = await colleague('na', '나래', team, { leadTeamIds: [team.id] })
  const ra = await colleague('ra', '라온', team, { admin: true })
  const da = await colleague('da', '다온', otherTeam)
  const match = (row) => ({ 'If-Match': row.etag })

  // Creating is not editing. The next save names its author together with the version.
  const task = await ga.post(`/teams/${team.id}/tasks`, { title: '견적 정리', assigneeId: na.id })
  const event = await ga.post(`/teams/${team.id}/events`, { title: '주간 회의', ...time })
  const meeting = await ga.post('/company/events', {
    kind: 'meeting',
    title: '현장 방문',
    audienceTeamIds: [team.id],
    attendeeIds: [],
    ...time,
  })
  const rows = [
    ['/tasks/' + task.id, task],
    ['/events/' + event.id, event],
    ['/company/events/' + meeting.id, meeting],
  ]
  for (const [path, row] of rows) {
    assert.ok(!('updatedBy' in row))
    assert.ok(!('updatedBy' in (await na.get(path))))
  }

  // A stale save changes neither the version nor the name. Rereading gives both at once.
  const taskPath = rows[0][0]
  const key = { 'Idempotency-Key': randomUUID() }
  const change = { title: '견적 정리 완료' }
  const saved = await na.patch(taskPath, change, task.etag, 200, key)
  assert.deepEqual(saved.updatedBy, na.actor)
  assert.equal(saved.version, task.version + 1)
  assert.equal(await ga.patch(taskPath, { title: '늦은 저장' }, task.etag, 412), 'VERSION_CONFLICT')
  assert.deepEqual(await ga.get(taskPath), saved)
  const moved = await ga.patch(taskPath, { status: 'doing' }, saved.etag)
  assert.deepEqual(moved.updatedBy, ga.actor)
  // Replaying an earlier save reports the current row, not the replayed author.
  assert.deepEqual((await na.patch(taskPath, change, task.etag, 200, key)).updatedBy, ga.actor)

  const eventPath = rows[1][0]
  const renamed = await na.patch(eventPath, { title: '주간 점검' }, event.etag)
  assert.deepEqual(renamed.updatedBy, na.actor)
  const meetingPath = rows[2][0]
  const relocated = await ra.patch(meetingPath, { location: '2층' }, meeting.etag)
  assert.deepEqual(relocated.updatedBy, ra.actor)

  // Boards and calendars carry the same value as the single row.
  const listed = async (client, path, id) =>
    (await client.get(path)).items
      .map((item) => item.event ?? item.task ?? item)
      .find((item) => item.id === id)
  const companyCalendar = `/company/calendar${range}&teamIds=${team.id}`
  for (const [path, id, actor] of [
    [`/teams/${team.id}/tasks`, task.id, ga.actor],
    [`/teams/${team.id}/calendar${range}`, event.id, na.actor],
    [companyCalendar, event.id, na.actor],
    [companyCalendar, meeting.id, ra.actor],
  ])
    assert.deepEqual((await listed(ga, path, id)).updatedBy, actor, path)

  // Another team, people outside the audience and another company get neither the row nor a name.
  for (const reader of [da, outsider]) {
    for (const [path, row] of rows) {
      const refused = [403, 404]
      assert.equal(typeof (await reader.get(path, refused)), 'string')
      assert.equal(typeof (await reader.patch(path, { title: '침범' }, row.etag, refused)), 'string')
    }
  }
  // Even an admin outside the audience cannot learn who changed a company event.
  await admin.get(meetingPath, 404)
  const outside = JSON.stringify(await da.get('/company/calendar' + range))
  assert.ok(![event.id, meeting.id, ga.id, na.id, ra.id].some((id) => outside.includes(id)))
  assert.deepEqual((await ga.get(taskPath)).updatedBy, ga.actor)

  // The operator edits through a company scope and stays nameless, without an account ID.
  const reason = '마지막 수정자 확인'
  const scope = await operator.post('/platform/tenant-sessions', {
    tenantId: admin.tenantId,
    password: keys.owner,
    reason,
  })
  const inScope = { 'X-Tenant-Session': scope.scopeId }
  for (const [collection, path] of [
    ['tasks', taskPath],
    ['events', eventPath],
  ]) {
    const current = await ga.get(path)
    const { value } = await operator.patch(
      '/platform/data' + path,
      { collection, reason, changes: { title: '운영자 정정' } },
      current.etag,
      200,
      inScope,
    )
    assert.deepEqual(value.updatedBy, operatorName)
    assert.deepEqual((await ga.get(path)).updatedBy, operatorName)
  }
  await operator.request('DELETE', '/platform/tenant-sessions/current', undefined, 204, inScope)

  // Cancelling is a save as well.
  const spare = await ga.post(`/teams/${team.id}/events`, { title: '취소할 회의', ...time })
  const cancelled = await na.post(`/events/${spare.id}/cancel`, undefined, 200, match(spare))
  assert.ok(cancelled.cancelledAt)
  assert.deepEqual(cancelled.updatedBy, na.actor)
  const ended = await ga.post(meetingPath + '/cancel', undefined, 200, match(relocated))
  assert.deepEqual(ended.updatedBy, ga.actor)

  // People who left keep their name on what they saved. Their open tasks name whoever moved them.
  const last = await na.patch(eventPath, { title: '월간 점검' }, (await na.get(eventPath)).etag)
  const member = await admin.get('/admin/members/' + na.id)
  await admin.patch('/admin/members/' + na.id, { status: 'departed', handoverId: ga.id }, member.etag)
  assert.deepEqual(await ga.get(eventPath), last)
  assert.deepEqual(last.updatedBy, na.actor)
  const handed = await ga.get(taskPath)
  assert.equal(handed.assigneeId, ga.id)
  assert.deepEqual(handed.updatedBy, admin.actor)

  // A previous server raises only the version. Say nothing rather than name the wrong person.
  await fixture(origin, async (db) => {
    for (const [table, id] of [
      ['tasks', task.id],
      ['events', event.id],
      ['company_events', meeting.id],
    ])
      await db.query(`UPDATE ${table} SET version=version+1 WHERE tenant_id=$1 AND id=$2`, [
        admin.tenantId,
        id,
      ])
  })
  for (const [path] of rows) assert.ok(!('updatedBy' in (await ga.get(path))))
  const current = await ga.get(taskPath)
  assert.deepEqual((await ga.patch(taskPath, { status: 'done' }, current.etag)).updatedBy, ga.actor)
}
