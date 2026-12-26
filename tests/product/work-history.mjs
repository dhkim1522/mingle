import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { fixture } from './managed-login.mjs'

const zone = 'Asia/Seoul'
const time = { startsAt: '2031-07-08T01:00:00.000Z', endsAt: '2031-07-08T02:00:00.000Z', timeZone: zone }
const later = '2031-07-08T03:00:00.000Z'

// Saving a task, a team event or a meeting leaves one audit row with the settings before and after.
// Titles, descriptions and places are named but their text never reaches the audit.
export async function workHistory(origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '저장 기록')
  const outsider = await freshCompany(origin, operator, keys.owner, '기록 없는 회사')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const otherTeam = await admin.post('/admin/teams', { name: '영업팀' })
  const ga = await admin.colleague('ga', '가람', [team.id], { leadTeamIds: [team.id] })
  const na = await admin.colleague('na', '나래', [team.id])
  const da = await admin.colleague('da', '다온', [otherTeam.id])
  const rows = (id, tenant = admin.tenantId) =>
    fixture(
      origin,
      async (db) =>
        (
          await db.query(
            `SELECT action,target_type AS target,actor_type AS type,actor_id AS actor,reason,detail FROM audit
              WHERE tenant_id=$1 AND target_id=$2 AND result='allowed' AND action<>'viewed' ORDER BY at`,
            [tenant, id],
          )
        ).rows,
    )
  const row = (action, target, by, detail = null) => ({
    action,
    target,
    type: 'member',
    actor: by.id,
    reason: null,
    detail,
  })
  const secret = '감사에 남으면 안 되는 글'

  const input = { title: secret, description: secret, assigneeId: ga.id, dueOn: '2031-07-10' }
  const key = { 'Idempotency-Key': randomUUID() }
  const task = await ga.post(`/teams/${team.id}/tasks`, input, 201, key)
  // Sending the same command again must not add a second row.
  assert.equal((await ga.post(`/teams/${team.id}/tasks`, input, 201, key)).id, task.id)
  const path = '/tasks/' + task.id
  const history = [
    row('created', 'tasks', ga, {
      after: { status: 'todo', assigneeId: ga.id, startOn: null, dueOn: '2031-07-10', projectId: null },
    }),
  ]
  assert.deepEqual(await rows(task.id), history)
  const moved = await ga.patch(
    path,
    { status: 'doing', assigneeId: na.id, title: secret + ' 2' },
    task.etag,
    200,
  )
  history.push(
    row('modified', 'tasks', ga, {
      before: { status: 'todo', assigneeId: ga.id },
      after: { status: 'doing', assigneeId: na.id },
      rewritten: ['title'],
    }),
  )
  assert.deepEqual(await rows(task.id), history)
  // Reordering, saving the same values, a stale save and a refused one leave nothing.
  const sorted = await ga.patch(path, { beforeTaskId: null }, moved.etag)
  const kept = await ga.patch(path, { status: 'doing' }, sorted.etag)
  await ga.patch(path, { status: 'done' }, task.etag, 412)
  await da.patch(path, { status: 'done' }, kept.etag, [403, 404])
  await outsider.patch(path, { status: 'done' }, kept.etag, [403, 404])
  assert.deepEqual(await rows(task.id), history)

  const event = await ga.post(`/teams/${team.id}/events`, { title: secret, ...time })
  const eventPath = '/events/' + event.id
  const longer = await ga.patch(eventPath, { endsAt: later }, event.etag)
  const same = await ga.patch(eventPath, { title: secret }, longer.etag)
  await ga.post(eventPath + '/cancel', undefined, 200, { 'If-Match': same.etag })
  assert.deepEqual(await rows(event.id), [
    row('created', 'event', ga, { after: time }),
    row('modified', 'event', ga, { before: { endsAt: time.endsAt }, after: { endsAt: later } }),
    row('cancelEvent', 'event', ga),
  ])

  const meeting = await na.post('/company/events', {
    kind: 'meeting',
    title: secret,
    location: secret,
    audienceTeamIds: [team.id],
    attendeeIds: [na.id, ga.id],
    ...time,
  })
  const meetingPath = '/company/events/' + meeting.id
  // The same people in another order are not a change.
  const reordered = await na.patch(meetingPath, { attendeeIds: [ga.id, na.id] }, meeting.etag)
  // An admin may move the meeting to a team that hides it from them.
  await na.patch(
    meetingPath,
    { audienceTeamIds: [otherTeam.id], attendeeIds: [ga.id], location: secret + ' 2' },
    reordered.etag,
  )
  const current = await na.get(meetingPath)
  await na.post(meetingPath + '/cancel', undefined, 200, { 'If-Match': current.etag })
  const saved = await rows(meeting.id)
  assert.deepEqual(
    saved.map(({ action, target, actor }) => [action, target, actor]),
    [
      ['created', 'calendar', na.id],
      ['modified', 'calendar', na.id],
      ['cancelled', 'calendar', na.id],
    ],
  )
  assert.deepEqual(saved[0].detail.after.audienceTeamIds, [team.id])
  assert.deepEqual([...saved[0].detail.after.attendeeIds].sort(), [ga.id, na.id].sort())
  assert.deepEqual(Object.keys(saved[1].detail.after).sort(), ['attendeeIds', 'audienceTeamIds'])
  assert.deepEqual(saved[1].detail.after, { attendeeIds: [ga.id], audienceTeamIds: [otherTeam.id] })
  assert.deepEqual(saved[1].detail.rewritten, ['location'])

  // The operator's edit stays one row, with the reason and what changed.
  const reason = '저장 기록 확인'
  const scope = await operator.post('/platform/tenant-sessions', {
    tenantId: admin.tenantId,
    password: keys.owner,
    reason,
  })
  const inScope = { 'X-Tenant-Session': scope.scopeId }
  await operator.patch(
    '/platform/data' + path,
    { collection: 'tasks', reason, changes: { dueOn: '2031-07-11' } },
    (await ga.get(path)).etag,
    200,
    inScope,
  )
  const [edited, ...rest] = (await rows(task.id)).slice(history.length)
  assert.equal(rest.length, 0)
  assert.deepEqual(
    [edited.action, edited.target, edited.type, edited.reason],
    ['modified', 'tasks', 'owner', reason],
  )
  assert.deepEqual(edited.detail, { before: { dueOn: '2031-07-10' }, after: { dueOn: '2031-07-11' } })
  // The list the operator reads does not carry the values.
  const listed = await operator.get('/platform/data/audit', 200, inScope)
  assert.ok(listed.items.some((item) => item.value.targetId === task.id))
  assert.ok(listed.items.every((item) => !('detail' in item.value)))
  await operator.request('DELETE', '/platform/tenant-sessions/current', undefined, 204, inScope)

  // Handing over the work of someone who leaves is recorded on each task.
  const member = await admin.get('/admin/members/' + na.id)
  await admin.patch('/admin/members/' + na.id, { status: 'departed', handoverId: ga.id }, member.etag)
  assert.deepEqual(
    (await rows(task.id)).at(-1),
    row('modified', 'tasks', admin, { before: { assigneeId: na.id }, after: { assigneeId: ga.id } }),
  )

  await fixture(origin, async (db) => {
    const { rows: leaked } = await db.query(
      'SELECT id FROM audit WHERE tenant_id=$1 AND strpos(audit::text,$2)>0',
      [admin.tenantId, secret],
    )
    assert.equal(leaked.length, 0)
  })
  assert.deepEqual(await rows(task.id, outsider.tenantId), [])
}
