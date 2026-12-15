import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

// 회사 캘린더: 전 직원 부재(이름·기간만), 외근·미팅과 회사 행사의 권한, 고객사 분리,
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
    timeZone: 'Asia/Seoul',
  }
  const meeting = await member.post('/company/events', meetingInput)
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
  const byAdmin = await admin.patch(path, { title: '관리자 수정 ' + tag }, renamed.etag)
  assert.equal(byAdmin.title, '관리자 수정 ' + tag)
  await member.post('/company/events', { ...meetingInput, attendeeIds: ['nobody-' + tag] }, 422)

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
  await member.post('/company/events/' + live.id + '/cancel', undefined, 200, {
    'If-Match': live.etag,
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
    timeZone: 'Asia/Seoul',
  }
  assert.equal(await member.post('/company/events', holiday, 403), 'FORBIDDEN')
  const event = await admin.post('/company/events', holiday)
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

  // Team overlays: only my teams and their parent organizations; other teams are refused.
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
    const parent = await admin.post(`/teams/design/events`, {
      title: '본부 외 일정 ' + tag,
      startsAt: '2031-05-22T01:00:00.000Z',
      endsAt: '2031-05-22T02:00:00.000Z',
      timeZone: 'Asia/Seoul',
    })
    // yun belongs to 제품팀 only; 제품본부 above it is allowed, 디자인팀 still is not.
    const overlay = await member.get(month + `&teamIds=${hq},product`)
    assert.ok(!overlay.items.some((item) => item.type === 'team' && item.event.id === parent.id))
    await member.get(month + `&teamIds=${hq},design`, 403)
    await other.get(month + `&teamIds=${hq}`, 403)
  } finally {
    await fixture(origin, async (db) => {
      await db.query("UPDATE teams SET parent_id=NULL WHERE tenant_id='sand' AND id='product'")
      await db.query("DELETE FROM teams WHERE tenant_id='sand' AND id=$1", [hq])
    })
  }
  for (const client of [admin, member, other, outsider])
    await client.request('DELETE', '/auth/sessions/current', undefined, 204)
}
