import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'
export function draft(roomId, clientMessageId, body, name = '점검.txt') {
  const form = new FormData()
  form.append('parentType', 'messageDraft')
  form.append('roomId', roomId)
  form.append('clientMessageId', clientMessageId)
  form.append('file', new Blob([body], { type: 'text/plain' }), name)
  return form
}
export async function boundaries(origin, keys) {
  const admin = api(origin),
    sender = api(origin),
    other = api(origin),
    moon = api(origin),
    owner = api(origin, 'platform')
  const id = (await admin.login('min', keys.min, 'sand')).find((m) => m.tenantId === 'sand').membershipId
  const yun = (await admin.get('/admin/members')).items.find((m) => m.email === 'yun@sand.mingle.test')
  const contact = { title: yun.contact.title, workEmail: 'public@sand.test', workPhone: '내선 10' }
  await admin.patch('/admin/members/' + yun.id, { contact }, yun.etag)
  await sender.login('yun', keys.yun, 'sand')
  await other.login('sol', keys.sol, 'sand')
  await moon.login('jin', keys.jin, 'moon')
  await owner.login('owner', keys.owner)
  const me = (await sender.get('/members')).items.find((m) => m.id === yun.id)
  assert.equal(me.workEmail, contact.workEmail)
  assert.equal(me.email, undefined)
  await sender.get('/hr/records', 403)
  const room = await sender.post(
    '/rooms',
    { kind: 'group', otherMemberIds: [id, me.id].filter((m) => m !== me.id), name: '자료 확인' },
    422,
  )
  assert.ok(room)
  const direct =
    (await sender.get('/rooms')).items.find((r) => r.kind === 'direct' && r.memberIds.includes(id)) ??
    (await sender.post('/rooms', { kind: 'direct', otherMemberIds: [id] }))
  const code = randomUUID(),
    bytes = '첨부 확인 ' + code
  // 작성창 캡처도 같은 경로로 올린다. 그 대화방 참여자가 아니거나 다른 고객사면 올릴 수 없다.
  await other.post('/attachments', draft(direct.id, randomUUID(), bytes, '캡처.png'), 404)
  await moon.post('/attachments', draft(direct.id, randomUUID(), bytes, '캡처.png'), 404)
  const failfile = await sender.post('/attachments', draft(direct.id, randomUUID(), bytes, '금지.png'))
  assert.equal(failfile.state, 'rejected')
  await sender.get('/attachments/' + failfile.id + '/content', 409)
  const send = () => draft(direct.id, code, bytes)
  const same = { 'Idempotency-Key': randomUUID() }
  const item = await sender.post('/attachments', send(), 201, same)
  assert.equal(item.state, 'clean')
  assert.equal((await sender.post('/attachments', send(), 201, same)).id, item.id)
  const file = '/attachments/' + item.id + '/content'
  await admin.get(file, 404)
  const messages = '/rooms/' + direct.id + '/messages'
  const payload = { clientMessageId: code, body: '첨부를 확인해 주세요.', attachmentIds: [item.id] }
  await sender.post(messages, { ...payload, clientMessageId: randomUUID() }, 409)
  const saved = await sender.post(messages, payload)
  const tail = messages + '?afterSeq=' + (saved.seq - 1)
  const ownIds = tail + '&includeOwnIds=true'
  assert.equal(saved.clientMessageId, undefined)
  assert.equal((await sender.get(tail)).items[0].clientMessageId, undefined)
  assert.equal((await sender.get(ownIds)).items[0].clientMessageId, code)
  assert.equal((await admin.get(ownIds)).items[0].clientMessageId, undefined)
  await other.get(ownIds, 404)
  await moon.get(ownIds, 404)
  const listRoom = async () => (await sender.get('/rooms')).items.find((row) => row.id === direct.id)
  const beforeAttachment = await listRoom()
  const existingMessage = new FormData()
  existingMessage.append('parentType', 'message')
  existingMessage.append('parentId', saved.id)
  existingMessage.append(
    'file',
    new Blob(['기존 메시지에 추가한 자료'], { type: 'text/plain' }),
    '추가 자료.txt',
  )
  const extra = await sender.post('/attachments', existingMessage)
  assert.equal(extra.state, 'clean')
  const afterAttachment = await listRoom()
  assert.equal(afterAttachment.lastSeq, beforeAttachment.lastSeq)
  assert.equal(afterAttachment.messageVersion, beforeAttachment.messageVersion + 1)
  assert.equal((await admin.get(file)).toString(), bytes)
  await other.get(file, 404)
  await moon.get(file, 404)
  const note = (await admin.get('/notifications')).items.find((n) => n.targetId === saved.id)
  assert.equal(note.read, false)
  await other.request('PUT', '/notifications/' + note.id + '/read', undefined, 404)
  assert.equal((await admin.request('PUT', '/notifications/' + note.id + '/read')).read, true)
  const reason = '권한과 수정 이력 확인'
  const scope = await owner.post('/platform/tenant-sessions', {
    tenantId: 'sand',
    password: keys.owner,
    reason,
  })
  const h = { 'X-Tenant-Session': scope.scopeId }
  assert.equal((await owner.get('/platform' + file, 200, h)).toString(), bytes)
  const datasets =
    'members profiles teams invitations rooms messages projects tasks events approvals delegations shifts corrections leaves leaveEntries records history contracts attachments settings workPolicies leavePolicies approvalPolicies notifications audit correctionRequests'.split(
      ' ',
    )
  for (const name of datasets) await owner.get('/platform/data/' + name, 200, h)
  const task = (await owner.get('/platform/data/tasks', 200, h)).items[0]
  const path = '/platform/data/tasks/' + task.id
  const edit = { collection: 'tasks', reason, changes: { title: '운영자 수정 확인' } }
  const updated = await owner.patch(path, edit, task.etag, 200, h)
  assert.equal(updated.value.title, edit.changes.title)
  await owner.patch(path, edit, task.etag, 412, h)
  // Only the sender edits text. Other members, other tenants and empty text are refused.
  const editPath = messages + '/' + saved.id
  const beforeEdit = await listRoom()
  const fixed = { body: '첨부와 함께 확인해 주세요. 오늘 오후까지 부탁드려요.' }
  await admin.request('PATCH', editPath, fixed, 403)
  await other.request('PATCH', editPath, fixed, 404)
  await moon.request('PATCH', editPath, fixed, 404)
  await sender.request('PATCH', editPath, { body: '   ' }, 422)
  await sender.request('PATCH', messages + '/' + randomUUID(), fixed, 404)
  // A later upload attached one more file to this message, so compare with its current list.
  const unedited = (await sender.get(tail)).items[0]
  assert.equal(unedited.body, payload.body)
  const secondTab = api(origin)
  await secondTab.login('yun', keys.yun, 'sand')
  assert.equal((await secondTab.get(tail)).items[0].body, unedited.body)
  const editKey = { 'Idempotency-Key': randomUUID() }
  const edited = await sender.request('PATCH', editPath, fixed, 200, editKey)
  assert.equal(edited.body, fixed.body)
  assert.ok(edited.editedAt)
  assert.deepEqual(edited.attachmentIds, unedited.attachmentIds)
  assert.equal(edited.seq, saved.seq)
  assert.deepEqual(await sender.request('PATCH', editPath, fixed, 200, editKey), edited)
  const seen = (await admin.get(tail)).items[0]
  assert.equal(seen.body, fixed.body)
  assert.equal(seen.editedAt, edited.editedAt)
  const afterEdit = await listRoom()
  assert.equal(afterEdit.lastSeq, beforeEdit.lastSeq)
  assert.equal(afterEdit.messageVersion, beforeEdit.messageVersion + 1)
  // Saving the same text again changes nothing.
  assert.equal((await sender.request('PATCH', editPath, fixed)).editedAt, edited.editedAt)
  assert.equal((await listRoom()).messageVersion, afterEdit.messageVersion)
  // Both sessions saw the original text. The later save wins, and replaying the first save cannot undo it.
  const latest = { body: '다른 탭에서 저장한 최신 본문' }
  assert.equal((await secondTab.request('PATCH', editPath, latest)).body, latest.body)
  assert.equal((await sender.request('PATCH', editPath, fixed, 200, editKey)).body, latest.body)
  assert.equal((await admin.get(tail)).items[0].body, latest.body)
  assert.equal((await listRoom()).messageVersion, afterEdit.messageVersion + 1)
  const moveSentTime = (age) =>
    fixture(origin, (db) =>
      db.query(
        "UPDATE messages SET created_at=clock_timestamp()-$1::interval WHERE tenant_id='sand' AND room_id=$2 AND id=$3",
        [age, direct.id, saved.id],
      ),
    )
  await moveSentTime('23 hours 59 minutes')
  const nearDeadline = { body: '마감 전 메시지 수정' }
  assert.equal((await sender.request('PATCH', editPath, nearDeadline)).body, nearDeadline.body)
  await moveSentTime('24 hours 1 second')
  const expired = await sender.request('PATCH', editPath, { body: '마감 후 메시지 수정' }, 409)
  assert.equal(expired, 'EDIT_EXPIRED')
  assert.equal((await sender.get(tail)).items[0].body, nearDeadline.body)
  // Delete shares the window, judged on the server clock. Others are refused as before,
  // so they learn nothing about the window, and nobody (an admin included) gets an exception.
  assert.equal(await sender.request('DELETE', editPath, undefined, 409), 'DELETE_EXPIRED')
  await admin.request('DELETE', editPath, undefined, 403)
  await other.request('DELETE', editPath, undefined, 404)
  await moon.request('DELETE', editPath, undefined, 404)
  assert.equal((await admin.get(tail)).items[0].body, nearDeadline.body)
  await moveSentTime('23 hours 59 minutes')
  await moon.request('DELETE', editPath, undefined, 404)
  await admin.request('DELETE', editPath, undefined, 403)
  await sender.request('DELETE', editPath, undefined, 204)
  // Retrying a delete that already succeeded still answers 204 after the window.
  await moveSentTime('24 hours 1 second')
  await sender.request('DELETE', editPath, undefined, 204)
  await sender.request('PATCH', editPath, fixed, 404)
  const removed = (await sender.get(ownIds)).items[0]
  assert.equal(removed.deleted, true)
  assert.equal(removed.clientMessageId, undefined)
  await owner.get('/platform' + file, 404, h)
  await admin.get(file, 404)
  assert.ok(!(await admin.get('/notifications')).items.some((n) => n.targetId === saved.id))
  await owner.request('DELETE', '/platform/tenant-sessions/current', undefined, 204, h)
  await owner.get(path, 403, h)
}
