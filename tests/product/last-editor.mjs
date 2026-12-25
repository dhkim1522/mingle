import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { fixture } from './managed-login.mjs'

const operatorName = { kind: 'owner', displayName: '플랫폼 운영자' }
const zone = 'Asia/Seoul'
const time = { startsAt: '2031-07-08T01:00:00.000Z', endsAt: '2031-07-08T02:00:00.000Z', timeZone: zone }
const range = '?from=2031-07-01&to=2031-08-01'

// Tasks and schedules say who last changed them and when, but only to people who can already
// read them. Two fresh companies keep the departure away from the shared fixtures.
export async function lastEditor(origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '수정자')
  const outsider = await freshCompany(origin, operator, keys.owner, '다른 회사')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const otherTeam = await admin.post('/admin/teams', { name: '영업팀' })
  const ga = await admin.colleague('ga', '가람', [team.id])
  // Only the author, a team lead or an admin edits a team event.
  const na = await admin.colleague('na', '나래', [team.id], { leadTeamIds: [team.id] })
  const ra = await admin.colleague('ra', '라온', [team.id], { admin: true })
  const da = await admin.colleague('da', '다온', [otherTeam.id])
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
    for (const value of [row, await na.get(path)])
      assert.ok(!('updatedBy' in value) && !('updatedAt' in value))
  }

  // A stale save changes neither the version nor the name. Rereading gives both at once.
  const taskPath = rows[0][0]
  const key = { 'Idempotency-Key': randomUUID() }
  const change = { title: '견적 정리 완료' }
  const saved = await na.patch(taskPath, change, task.etag, 200, key)
  assert.deepEqual(saved.updatedBy, na.actor)
  assert.ok(Math.abs(Date.now() - Date.parse(saved.updatedAt)) < 60_000)
  assert.equal(saved.version, task.version + 1)
  assert.equal(await ga.patch(taskPath, { title: '늦은 저장' }, task.etag, 412), 'VERSION_CONFLICT')
  assert.deepEqual(await ga.get(taskPath), saved)
  const moved = await ga.patch(taskPath, { status: 'doing' }, saved.etag)
  assert.deepEqual(moved.updatedBy, ga.actor)
  assert.ok(moved.updatedAt > saved.updatedAt)
  // Replaying an earlier save reports the current row, not the replayed author.
  assert.deepEqual((await na.patch(taskPath, change, task.etag, 200, key)).updatedBy, ga.actor)

  // Moving a card within its column is not an edit: the version rises, the name and time stay.
  const second = await na.post(`/teams/${team.id}/tasks`, { title: '계약 검토', status: 'doing' })
  const sorted = await na.patch(taskPath, { beforeTaskId: null }, moved.etag)
  assert.ok(sorted.rank > second.rank)
  assert.equal(sorted.version, moved.version + 1)
  assert.deepEqual([sorted.updatedBy, sorted.updatedAt], [ga.actor, moved.updatedAt])
  const untouched = await ga.patch(`/tasks/${second.id}`, { beforeTaskId: null }, second.etag)
  assert.ok(!('updatedBy' in untouched) && !('updatedAt' in untouched))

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
  ]) {
    const item = await listed(ga, path, id)
    assert.deepEqual(item.updatedBy, actor, path)
    assert.ok(item.updatedAt, path)
  }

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
  for (const [path] of rows) {
    const value = await ga.get(path)
    assert.ok(!('updatedBy' in value) && !('updatedAt' in value))
  }
  const current = await ga.get(taskPath)
  assert.deepEqual((await ga.patch(taskPath, { status: 'done' }, current.etag)).updatedBy, ga.actor)
}
