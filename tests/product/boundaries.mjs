import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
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
  await sender.request('DELETE', messages + '/' + saved.id, undefined, 204)
  const removed = (await sender.get(ownIds)).items[0]
  assert.equal(removed.deleted, true)
  assert.equal(removed.clientMessageId, undefined)
  await owner.get('/platform' + file, 404, h)
  await admin.get(file, 404)
  assert.ok(!(await admin.get('/notifications')).items.some((n) => n.targetId === saved.id))
  await owner.request('DELETE', '/platform/tenant-sessions/current', undefined, 204, h)
  await owner.get(path, 403, h)
}
