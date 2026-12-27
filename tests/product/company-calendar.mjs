import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// 일정: 전 직원 부재(이름·기간만), 외근·미팅과 회사 행사의 권한, 고객사 분리,
// 내 본부·팀 캘린더 겹쳐 보기에서 다른 팀 일정이 섞이지 않는지 확인한다.
export async function companyCalendar(origin, keys) {
  const [admin, member, other, outsider] = [api(origin), api(origin), api(origin), api(origin)]
  const [minId, yunId, solId] = [
    (await admin.login('min', keys.min, 'sand'))[0].membershipId,
    (await member.login('yun', keys.yun, 'sand'))[0].membershipId,
    (await other.login('sol', keys.sol, 'sand'))[0].membershipId,
  ]
  await outsider.login('jin', keys.jin, 'moon')
  const people = (await admin.get('/members?limit=100')).items
  const sol = people.find((person) => person.id === solId)
  const tag = randomUUID().slice(0, 8)
  const month = '/company/calendar?from=2031-05-01&to=2031-06-01'
  const has = (result, id) => result.items.some((item) => item.type === 'company' && item.event.id === id)
  await member.get('/company/calendar?from=2032-01-01&to=2033-01-01')
  await member.get('/company/calendar?from=2032-01-01&to=2033-01-02', 422)
  await member.get('/company/calendar?from=2031-05-01&to=2031-05-01', 422)
  await member.get('/company/calendar?from=2031-02-30&to=2031-05-01', 400)
  const secret = '비공개 사유 ' + tag

  // An approved absence of a member in another team appears for everyone, without type or reason.
  // leave_type holds a policy type id, as in real leave requests.
  await fixture(origin, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO approvals(tenant_id,author_id,kind,title,state,policy_version)
       VALUES ('sand',$1,'leave',$2,'approved',1) RETURNING id`,
      [solId, '연차 ' + tag],
    )
    await db.query(
      `INSERT INTO leave_requests(tenant_id,approval_id,member_id,leave_type,unit,starts_at,ends_at,reason,
         work_version,leave_version,minutes,portions,allow_overlap)
       VALUES ('sand',$1,$2,'sick-' || $3,'day','2031-05-14T00:00:00+09:00','2031-05-15T00:00:00+09:00',$4,1,1,480,'[]',false)`,
      [rows[0].id, solId, tag, secret],
    )
  })
  const seen = await member.get(month)
  const absence = seen.items.find((item) => item.type === 'absence' && item.memberId === solId)
  assert.ok(absence, 'approved absence of another team is visible company-wide')
  assert.deepEqual(Object.keys(absence).sort(), ['endsAt', 'memberId', 'name', 'startsAt', 'type'])
  assert.equal(absence.name, sol.displayName)
  const text = JSON.stringify(seen)
  assert.ok(!text.includes(secret) && !text.includes('sick-' + tag) && !text.includes('연차 ' + tag))

  // 외근·미팅: any member creates; only the author or an admin edits or cancels.
  const meetingInput = {
    kind: 'meeting',
    title: '고객사 미팅 ' + tag,
    startsAt: '2031-05-12T01:00:00.000Z',
    endsAt: '2031-05-12T02:00:00.000Z',
    location: '3층 회의실',
    attendeeIds: [solId],
    audienceTeamIds: ['product', 'design'],
    timeZone: 'Asia/Seoul',
  }
  for (const audienceTeamIds of [undefined, [], ['product', 'product'], ['product', 'unknown-' + tag]]) {
    await member.post('/company/events', { ...meetingInput, audienceTeamIds }, 422)
  }
  const scopeIds = Array.from({ length: 501 }, (_, i) => 'scope-' + tag + '-' + String(i).padStart(3, '0'))
  await fixture(origin, (db) =>
    db.query("INSERT INTO teams(tenant_id,id,name) SELECT 'sand',id,id FROM unnest($1::text[]) id", [
      scopeIds,
    ]),
  )
  try {
    await member.post('/company/events', { ...meetingInput, audienceTeamIds: scopeIds }, 422)
    const audienceTeamIds = scopeIds.slice(0, 500)
    const large = await member.post('/company/events', { ...meetingInput, audienceTeamIds })
    const largePath = '/company/events/' + large.id
    assert.deepEqual((await member.get(largePath)).audienceTeamIds, audienceTeamIds)
    await outsider.get(largePath, 404)
    await member.post(largePath + '/cancel', undefined, 200, { 'If-Match': large.etag })
  } finally {
    await fixture(origin, (db) =>
      db.query("DELETE FROM teams WHERE tenant_id='sand' AND id=ANY($1::text[])", [scopeIds]),
    )
  }
  const createKey = { 'Idempotency-Key': randomUUID() }
  const meeting = await member.post('/company/events', meetingInput, 201, createKey)
  assert.deepEqual(await member.post('/company/events', meetingInput, 201, createKey), meeting)
  await member.post('/company/events', { ...meetingInput, audienceTeamIds: ['product'] }, 409, createKey)
  assert.deepEqual(meeting.audienceTeamIds, ['design', 'product'])
  assert.equal((await admin.get(month)).items.filter((item) => item.event?.id === meeting.id).length, 1)
  assert.equal(meeting.kind, 'meeting')
  assert.equal(meeting.createdBy, yunId)
  assert.equal(meeting.editable, true)
  assert.deepEqual(meeting.attendeeIds, [solId])
  const path = '/company/events/' + meeting.id
  assert.equal((await other.get(path)).editable, false)
  assert.equal(await other.patch(path, { title: '남의 일정' }, meeting.etag, 403), 'FORBIDDEN')
  await member.patch(path, { title: '오래된 버전' }, '"v9"', 412)
  const renamed = await member.patch(path, { title: '고객사 미팅 변경 ' + tag, location: '' }, meeting.etag)
  assert.equal(renamed.location, undefined)
  assert.deepEqual(renamed.audienceTeamIds, meeting.audienceTeamIds)
  const adminEdit = { title: '관리자 수정 ' + tag }
  const editKey = { 'Idempotency-Key': randomUUID() }
  const byAdmin = await admin.patch(path, adminEdit, renamed.etag, 200, editKey)
  assert.equal(byAdmin.title, '관리자 수정 ' + tag)
  await member.post('/company/events', { ...meetingInput, attendeeIds: ['nobody-' + tag] }, 422)

  // Someone suspended after being invited stays on the event. A new event cannot invite them.
  const setStatus = (status) =>
    fixture(origin, (db) => db.query('UPDATE members SET status=$2 WHERE id=$1', [solId, status]))
  const invited = await member.post('/company/events', { ...meetingInput, title: '정지 확인 ' + tag })
  await setStatus('suspended')
  try {
    const kept = await member.patch(
      '/company/events/' + invited.id,
      { title: '제목 수정 ' + tag },
      invited.etag,
    )
    assert.deepEqual([kept.title, kept.attendeeIds], ['제목 수정 ' + tag, [solId]])
    const same = { title: '다시 수정 ' + tag, attendeeIds: [solId] }
    const again = await member.patch('/company/events/' + invited.id, same, kept.etag)
    await member.post('/company/events', meetingInput, 422)
    const alone = await member.patch('/company/events/' + invited.id, { attendeeIds: [] }, again.etag)
    await member.patch('/company/events/' + invited.id, { attendeeIds: [solId] }, alone.etag, 422)
  } finally {
    await setStatus('active')
  }

  // Changing the audience must not grant readers access through the old attendee list.
  await member.patch(path, { audienceTeamIds: [] }, byAdmin.etag, 422)
  await member.patch(path, { audienceTeamIds: ['product', 'missing-' + tag] }, byAdmin.etag, 422)
  assert.deepEqual((await other.get(path)).audienceTeamIds, meeting.audienceTeamIds)
  const narrowed = await member.patch(path, { audienceTeamIds: ['product'] }, byAdmin.etag)
  assert.deepEqual(narrowed.audienceTeamIds, ['product'])
  assert.equal(has(await other.get(month + '&includeCancelled=true'), meeting.id), false)
  await other.get(path, 404)
  await other.patch(path, { title: '열람 불가' }, narrowed.etag, 404)
  await other.post(path + '/cancel', undefined, 404, { 'If-Match': narrowed.etag })
  assert.equal((await member.get(path)).etag, narrowed.etag)
  // An ongoing 외근·미팅 shows its author and attendees as 회의 중, then ends with the event.
  const now = Date.now()
  const live = await member.post('/company/events', {
    ...meetingInput,
    title: '지금 미팅 ' + tag,
    startsAt: new Date(now - 60_000).toISOString(),
    endsAt: new Date(now + 30 * 60_000).toISOString(),
  })
  assert.equal((await other.get('/me/presence')).auto, 'meeting')
  assert.equal((await member.get('/members/' + solId)).presence?.state, 'meeting')
  const privateLive = await member.patch(
    '/company/events/' + live.id,
    { audienceTeamIds: ['product'] },
    live.etag,
  )
  assert.notEqual((await other.get('/me/presence')).auto, 'meeting')
  assert.notEqual((await other.get('/members/' + yunId)).presence?.state, 'meeting')
  assert.notEqual((await member.get('/members/' + solId)).presence?.state, 'meeting')
  await member.post('/company/events/' + live.id + '/cancel', undefined, 200, {
    'If-Match': privateLive.etag,
    'Idempotency-Key': randomUUID(),
  })
  assert.notEqual((await other.get('/me/presence')).auto, 'meeting')

  // 회사 행사: admins only.
  const holiday = {
    kind: 'company',
    title: '창립기념일 ' + tag,
    startsAt: '2031-05-19T15:00:00.000Z',
    endsAt: '2031-05-20T15:00:00.000Z',
    allDay: true,
    audienceTeamIds: ['product'],
    timeZone: 'Asia/Seoul',
  }
  assert.equal(await member.post('/company/events', holiday, 403), 'FORBIDDEN')
  await admin.post('/company/events', { ...holiday, startsAt: '2031-05-19T15:00:01.000Z' }, 422)
  await admin.post('/company/events', { ...holiday, endsAt: '2031-05-20T15:30:00.000Z' }, 422)
  await admin.post('/company/events', { ...holiday, timeZone: 'UTC' }, 422)
  const event = await admin.post('/company/events', holiday)
  assert.equal(has(await member.get('/company/calendar?from=2031-05-19&to=2031-05-20'), event.id), false)
  assert.equal(has(await member.get('/company/calendar?from=2031-05-20&to=2031-05-21'), event.id), true)
  assert.equal(has(await member.get('/company/calendar?from=2031-05-21&to=2031-05-22'), event.id), false)
  assert.equal(event.allDay, true)
  const eventPath = '/company/events/' + event.id
  const viewed = await member.get(eventPath)
  assert.equal(viewed.editable, false)
  await member.patch(eventPath, { title: '바꿈' }, event.etag, 403)
  const cancel = eventPath + '/cancel'
  const keyed = { 'If-Match': event.etag, 'Idempotency-Key': randomUUID() }
  await member.post(cancel, undefined, 403, keyed)
  const history = (await admin.get('/admin/change-history')).items
  assert.ok(history.some((row) => row.category === 'calendar' && row.action === 'created'))

  // Another company sees nothing and cannot touch anything.
  const foreign = await outsider.get(month)
  assert.ok(!JSON.stringify(foreign).includes(tag))
  assert.ok(!foreign.items.some((item) => item.type === 'absence' && item.memberId === solId))
  await outsider.get(eventPath, 404)
  await outsider.patch(path, { title: '침범' }, byAdmin.etag, 404)
  await outsider.post(cancel, undefined, 404, { 'If-Match': event.etag, 'Idempotency-Key': randomUUID() })
  await outsider.post('/company/events', { ...holiday, kind: 'meeting', attendeeIds: [solId] }, 422)

  // Cancel with idempotent replay; cancelled events are hidden unless requested.
  const cancelled = await admin.post(cancel, undefined, 200, keyed)
  assert.ok(cancelled.cancelledAt)
  assert.equal(cancelled.cancelledBy, minId)
  assert.equal(cancelled.editable, false)
  assert.deepEqual(await admin.post(cancel, undefined, 200, keyed), cancelled)
  await admin.patch(eventPath, { title: '재수정' }, cancelled.etag, 409)
  const listed = await member.get(month)
  const ids = listed.items.filter((item) => item.type === 'company').map((item) => item.event.id)
  assert.ok(ids.includes(meeting.id))
  assert.ok(!ids.includes(event.id))
  const withCancelled = await member.get(month + '&includeCancelled=true')
  assert.ok(withCancelled.items.some((item) => item.type === 'company' && item.event.id === event.id))

  assert.equal(has(await other.get(month + '&includeCancelled=true'), event.id), false)
  await other.get(eventPath, 404)
  // Team overlays remain limited to direct memberships, even under a shared parent.
  const teamEvent = (team, title) =>
    admin.post(`/teams/${team}/events`, {
      title,
      startsAt: '2031-05-21T01:00:00.000Z',
      endsAt: '2031-05-21T02:00:00.000Z',
      timeZone: 'Asia/Seoul',
    })
  const design = await teamEvent('design', '디자인 리뷰 ' + tag)
  const product = await teamEvent('product', '제품 회고 ' + tag)
  assert.equal(await member.get(month + '&teamIds=design', 403), 'FORBIDDEN')
  assert.equal(await member.get(month + '&teamIds=product,design', 403), 'FORBIDDEN')
  const mine = await member.get(month + '&teamIds=product')
  const teamIds = mine.items.filter((item) => item.type === 'team').map((item) => item.event.id)
  assert.ok(teamIds.includes(product.id))
  assert.ok(!teamIds.includes(design.id))
  assert.ok(!(await member.get(month)).items.some((item) => item.type === 'team'))
  // The other company has its own team with the same identifier; nothing from this company leaks.
  assert.ok(!JSON.stringify(await outsider.get(month + '&teamIds=product')).includes(tag))
  const hq = 'hq-' + tag
  await fixture(origin, async (db) => {
    await db.query("INSERT INTO teams(tenant_id,id,name) VALUES ('sand',$1,$2)", [hq, '제품본부 ' + tag])
    await db.query("UPDATE teams SET parent_id=$1 WHERE tenant_id='sand' AND id='product'", [hq])
  })
  try {
    await member.get(month + `&teamIds=${hq},product`, 403)
    await other.get(month + `&teamIds=${hq}`, 403)
    await outsider.post('/company/events', { ...holiday, audienceTeamIds: [hq] }, 422)

    // A parent as an explicit audience includes current descendants, not siblings.
    const shared = await other.post('/company/events', { ...meetingInput, audienceTeamIds: [hq] })
    const sharedPath = '/company/events/' + shared.id
    assert.equal(has(await member.get(month), shared.id), true)
    assert.equal((await member.get(sharedPath)).editable, false)
    assert.equal((await other.get(sharedPath)).editable, true)
    await fixture(origin, (db) =>
      db.query("UPDATE teams SET parent_id=NULL WHERE tenant_id='sand' AND id='product'"),
    )
    await member.get(sharedPath, 404)
    await admin.get(sharedPath, 404)
    await admin.patch(sharedPath, { title: '열람 범위 밖' }, shared.etag, 404)
    assert.equal(has(await member.get(month), shared.id), false)

    // Add and remove a second membership without changing the event itself.
    await fixture(origin, (db) =>
      db.query("INSERT INTO team_members(tenant_id,team_id,member_id) VALUES ('sand',$1,$2)", [hq, yunId]),
    )
    assert.equal((await member.get(sharedPath)).id, shared.id)
    await member.get(month + `&teamIds=${hq},product`)
    await fixture(origin, (db) =>
      db.query("DELETE FROM team_members WHERE tenant_id='sand' AND team_id=$1", [hq]),
    )
    await member.get(sharedPath, 404)

    // If the admin no longer has access, idempotent replay cannot return old contents.
    // An authorized administrator can save a change which removes their own access.
    const transferKey = { 'Idempotency-Key': randomUUID() }
    const transfer = { audienceTeamIds: [hq] }
    await admin.patch(path, transfer, narrowed.etag, 204, transferKey)
    await admin.patch(path, transfer, narrowed.etag, 204, transferKey)
    await admin.get(path, 404)
    const reassigned = await member.get(path)
    assert.deepEqual(reassigned.audienceTeamIds, [hq])
    assert.equal(reassigned.version, narrowed.version + 1)
    await admin.patch(path, adminEdit, renamed.etag, 404, editKey)
    assert.equal((await member.get(path)).etag, reassigned.etag)
    await fixture(origin, async (db) => {
      const { rows } = await db.query(
        `SELECT resource_id FROM realtime_events
         WHERE tenant_id='sand' AND topic='calendar.changed' AND audience->>'company'='true'`,
      )
      assert.ok(rows.length && rows.every((row) => row.resource_id === 'schedule'))
    })
  } finally {
    await fixture(origin, async (db) => {
      await db.query("DELETE FROM team_members WHERE tenant_id='sand' AND team_id=$1", [hq])
      await db.query("UPDATE teams SET parent_id=NULL WHERE tenant_id='sand' AND id='product'")
      await db.query("DELETE FROM teams WHERE tenant_id='sand' AND id=$1", [hq])
    })
  }
  // As with an upgraded pre-audience event, no target rows means author-only.
  assert.deepEqual((await member.get(path)).audienceTeamIds, [])
  await admin.get(path, 404)
  await other.get(path, 404)
  await member.patch(path, { audienceTeamIds: ['design'] }, (await member.get(path)).etag)
  assert.equal((await other.get(path)).id, meeting.id)
  for (const client of [admin, member, other, outsider])
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
}
