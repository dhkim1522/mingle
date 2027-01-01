import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { api } from './access.mjs'
import { program, zip } from './program-files.mjs'
import { fixture, localDirectory } from './managed-login.mjs'
export function draft(roomId, clientMessageId, body, name = '점검.txt') {
  const form = new FormData()
  form.append('parentType', 'messageDraft')
  form.append('roomId', roomId)
  form.append('clientMessageId', clientMessageId)
  form.append('file', new Blob([body], { type: 'text/plain' }), name)
  return form
}
/** A file of a message that was never sent goes after a day. When it can not go, its row waits with it. */
async function unsent(origin, { id }, stored) {
  const { tidy } = createRequire(new URL('../../apps/server/package.json', import.meta.url))('./dist/tidy.js')
  await fixture(origin, async (db) => {
    const pool = { connect: async () => ({ query: db.query.bind(db), release() {} }) }
    const row = () => db.query('SELECT 1 FROM attachments WHERE id=$1', [id])
    const run = (remove) => tidy(pool, 'sand', async (_, file) => remove(file))
    const old = (age) =>
      db.query('UPDATE attachments SET created_at=now()-$2::interval WHERE id=$1', [id, age])
    await old('24 hours')
    const early = []
    await run((file) => early.push(file))
    assert.ok(!early.includes(id))
    await old('26 hours')
    await run(() => {
      throw Error('storage')
    })
    assert.equal((await row()).rowCount, 1)
    await run((file) => unlinkSync(stored(file)))
    assert.equal((await row()).rowCount, 0)
    assert.equal(existsSync(stored(id)), false)
    // Notices go after thirty days, read or not.
    const notice = async (age, read) =>
      (
        await db.query(
          `INSERT INTO notices(tenant_id,member_id,kind,target_id,created_at,read_at)
          SELECT tenant_id,id,'approval','none',now()-$1::interval,CASE WHEN $2 THEN now() END
          FROM members WHERE tenant_id='sand' ORDER BY id LIMIT 1 RETURNING id`,
          [age, read],
        )
      ).rows[0].id
    const kept = await notice('29 days', true)
    const ids = [kept, await notice('31 days', false), await notice('31 days', true)]
    await run(() => {})
    const left = await db.query('SELECT id FROM notices WHERE id=ANY($1::text[])', [ids])
    assert.deepEqual(left.rows, [{ id: kept }])
  })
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
  // Any format but programs is accepted and comes back as a download with the same bytes.
  for (const [name, body] of [
    ['자동 집계.xlsm', Buffer.from('PK\u0003\u0004xl/vbaProject.bin')],
    ['잠긴 자료.zip', Buffer.from('PK\u0003\u0004 synthetic locked')],
    ['주소 목록.csv', Buffer.from('이름,번호')],
    ['그림 아님.png', Buffer.from(bytes)],
  ]) {
    const key = randomUUID()
    const kept = await sender.post('/attachments', draft(direct.id, key, body, name))
    assert.deepEqual([kept.name, kept.state, kept.sizeBytes], [name, 'clean', body.length])
    const own = '/attachments/' + kept.id + '/content'
    assert.deepEqual(await sender.get(own), body)
    await admin.get(own, 404)
    await moon.get(own, 404)
  }
  // A program is refused under any name and inside a ZIP, and nobody can download it.
  for (const [name, body] of [
    ['설치 프로그램.exe', Buffer.from('가상 자료')],
    ['견적서.pdf', program()],
    ['자료 모음.zip', zip([['설치.dat', program()]])],
  ]) {
    const refused = await sender.post('/attachments', draft(direct.id, randomUUID(), body, name))
    assert.deepEqual([refused.name, refused.state, refused.rejectionCode], [name, 'rejected', 'format'])
    await sender.get('/attachments/' + refused.id + '/content', 409)
  }
  // One message takes five files.
  const sheet = { clientMessageId: randomUUID(), body: '자료를 차례로 올려요' }
  const { id: parentId } = await sender.post('/rooms/' + direct.id + '/messages', sheet)
  const add = (n, status) => {
    const form = new FormData()
    form.append('parentType', 'message')
    form.append('parentId', parentId)
    form.append('file', new Blob(['자료 ' + n], { type: 'text/plain' }), `자료 ${n}.txt`)
    return sender.post('/attachments', form, status)
  }
  for (let n = 1; n <= 5; n++) await add(n)
  assert.equal(await add(6, 409), 'FILE_LIMIT')
  // 20 MB is the last size that fits.
  const largest = Buffer.alloc(20 * 1024 * 1024, 7)
  const full = await sender.post('/attachments', draft(direct.id, randomUUID(), largest, '가득 찬 자료.bin'))
  assert.deepEqual([full.state, full.sizeBytes], ['clean', largest.length])
  assert.deepEqual(await sender.get('/attachments/' + full.id + '/content'), largest)
  const over = Buffer.alloc(largest.length + 1, 7)
  await sender.post('/attachments', draft(direct.id, randomUUID(), over, '넘친 자료.bin'), 413)
  // Large files take turns instead of being refused, and a small one still goes through beside them.
  const together = await Promise.all(
    [largest, largest, Buffer.from('작은 자료')].map((body, n) =>
      sender.post('/attachments', draft(direct.id, randomUUID(), body, `함께 ${n}.bin`)),
    ),
  )
  assert.deepEqual(
    together.map((f) => f.sizeBytes),
    [largest.length, largest.length, 13],
  )
  const again = await Promise.all(
    [full, full, full, full, together[1]].map((f) => sender.get('/attachments/' + f.id + '/content')),
  )
  for (const body of again) assert.ok(body.equals(largest))
  // A name keeps what the browser escaped; a body that ends early or has no file is refused.
  const quoted = await sender.post(
    '/attachments',
    draft(direct.id, randomUUID(), '가상', '견적 "최종" 100%.txt'),
  )
  assert.equal(quoted.name, '견적 "최종" 100%.txt')
  // macOS sends Korean names split into letters. The limit counts the letters people see.
  const long = '가'.repeat(100) + '.txt'
  const split = await sender.post(
    '/attachments',
    draft(direct.id, randomUUID(), '가상', long.normalize('NFD')),
  )
  assert.equal(split.name, long)
  await sender.post('/attachments', draft(direct.id, randomUUID(), '가상', 'a/b.txt'), 422)
  await sender.post('/attachments', draft(direct.id, randomUUID(), '', '빈 파일.txt'), 422)
  await sender.post('/attachments', draft(direct.id, randomUUID(), '가상'), 400, {
    'Content-Type': 'multipart/form-data; boundary=other',
  })
  const failfile = await sender.post(
    '/attachments',
    draft(direct.id, randomUUID(), 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE', '금지.txt'),
  )
  assert.deepEqual([failfile.state, failfile.rejectionCode], ['rejected', 'unsafe'])
  await sender.get('/attachments/' + failfile.id + '/content', 409)
  const send = () => draft(direct.id, code, bytes)
  const same = { 'Idempotency-Key': randomUUID() }
  const item = await sender.post('/attachments', send(), 201, same)
  assert.equal(item.state, 'clean')
  assert.equal((await sender.post('/attachments', send(), 201, same)).id, item.id)
  const stored = (id) => join(localDirectory('test'), 'assets', 'sand', id)
  await unsent(origin, await sender.post('/attachments', draft(direct.id, randomUUID(), bytes)), stored)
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
  // A file that turns out damaged is refused outside the transaction, and still leaves its record.
  const refusals = () =>
    fixture(origin, async (db) => {
      const { rows } = await db.query(
        "SELECT count(*)::int AS n FROM audit WHERE tenant_id='sand' AND scope_id=$1 AND result='denied'",
        [scope.scopeId],
      )
      return rows[0].n
    })
  const refused = await refusals()
  const original = readFileSync(stored(item.id))
  writeFileSync(stored(item.id), '손상된 파일')
  assert.equal(await owner.get('/platform' + file, 503, h), 'CORRUPT_OBJECT')
  writeFileSync(stored(item.id), original)
  assert.equal(await refusals(), refused + 1)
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
