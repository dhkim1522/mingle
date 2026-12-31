import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { api } from './access.mjs'
import { address, fixture, localDirectory, testPort } from './managed-login.mjs'

export const blank = { to: [], cc: [], bcc: [], subject: '', body: '' }
const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))

// Company mail without an outside provider: delivery between colleagues, blind copies, one person's own
// mailbox, search, moves, failures and repeated or parallel delivery.
export async function mailTest(origin, keys) {
  const min = api(origin),
    yun = api(origin),
    sol = api(origin),
    jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await sol.login('sol', keys.sol, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  const people = (await min.get('/members')).items
  const id = (name) => people.find((m) => m.displayName === name).id
  const [minId, yunId, solId] = ['김하늘', '이윤서', '박솔'].map(id)
  const to = (...names) => names.map((name) => ({ address: address(name) }))
  const folder = async (client, name = 'inbox') => (await client.get('/mail?folder=' + name)).items
  const change = (client, ids, action, status = 204) =>
    client.request('POST', '/mail/changes', { ids, action }, status)
  const write = (input, status = 201, extra) =>
    min.request('POST', '/mail/drafts', { ...blank, ...input }, status, extra)
  async function send(input, status = 204) {
    const { id, etag } = await write(input)
    const code = await min.request('POST', `/mail/drafts/${id}/send`, undefined, status, { 'If-Match': etag })
    return status === 204 ? min.get('/mail/' + id) : code
  }
  const settled = (entry) => settle(origin, min, entry)

  // One mail to a colleague, a copy and a blind copy. Repeating the request sends nothing more.
  const key = { 'Idempotency-Key': randomUUID() }
  const input = {
    to: [{ address: 'YUN@sand.mingle.test', name: '다른 이름' }],
    cc: to('min', 'yun'),
    bcc: to('sol', 'min'),
    subject: '  시안 검수 결과 ',
    body: '첫 화면 문구를 고쳤어요.\n100% 확인했습니다.',
  }
  const draft = await write(input, 201, key)
  assert.equal((await write(input, 201, key)).id, draft.id)
  await write({ ...input, subject: '다른 제목' }, 409, key)
  const once = { 'Idempotency-Key': randomUUID(), 'If-Match': draft.etag }
  const sending = (extra, status) =>
    min.request('POST', `/mail/drafts/${draft.id}/send`, undefined, status, extra)
  await Promise.all([sending(once, 204), sending(once, 204)])
  assert.equal(await sending({ 'If-Match': draft.etag }, 404), 'NOT_FOUND')
  const sent = await min.get('/mail/' + draft.id)
  assert.equal(sent.folder, 'sent')
  assert.equal(sent.read, true)
  assert.equal(sent.delivering, true)
  assert.deepEqual(await folder(yun), [])
  const mine = await settled(sent.id)
  const known = (name, alias, memberId) => ({ name, address: address(alias), memberId })
  assert.deepEqual(mine.to, [known('이윤서', 'yun', yunId)])
  assert.deepEqual(mine.cc, [known('김하늘', 'min', minId)])
  assert.deepEqual(mine.bcc, [known('박솔', 'sol', solId)])
  assert.deepEqual(mine.failures, [])
  assert.equal(mine.subject, '시안 검수 결과')
  assert.equal((await folder(min, 'sent')).length, 1)
  for (const client of [min, yun, sol]) assert.equal((await folder(client)).length, 1)
  assert.deepEqual(await folder(jin), [])
  assert.deepEqual(await yun.get('/mail/counts'), { unread: 1, drafts: 0 })

  // Nobody but the sender's sent copy says there was a blind copy, not even the blind recipient's own.
  for (const client of [yun, sol, min]) {
    const [item] = await folder(client)
    const mail = await client.get('/mail/' + item.id)
    assert.equal(item.recipientCount, 2)
    assert.equal(mail.body, input.body)
    for (const field of ['bcc', 'failures', 'delivering']) assert.ok(!(field in mail), field)
    assert.ok(!JSON.stringify([item, mail]).includes(solId))
    assert.ok(!JSON.stringify([item, mail]).includes(address('sol')))
  }
  const search = async (client, keyword, query = '') =>
    client.request('POST', '/mail/search' + query, { keyword })
  for (const word of ['박솔', address('sol')]) {
    assert.equal((await search(yun, word)).total, 0)
    assert.equal((await search(sol, word)).total, 0)
    // The sender finds the sent copy and not the copy received as a colleague.
    assert.deepEqual(
      (await search(min, word)).items.map((m) => m.sent),
      [true],
    )
  }

  // Search reads the subject, text and people literally, in every folder of this person only.
  for (const [word, total] of [
    ['검수', 1],
    ['100%', 1],
    ['1_0%', 0],
    ['이윤서', 1],
    ['YUN@SAND', 1],
  ])
    assert.equal((await search(yun, word)).total, total, word)
  assert.equal((await search(jin, '검수')).total, 0)
  await min.request('POST', '/mail/search', { keyword: '   ' }, 422)
  // The first page has the number of all hits; the next ones go on without counting again.
  const hits = await search(min, '검수', '?limit=1')
  assert.deepEqual([hits.items.length, hits.total], [1, 2])
  const rest = await search(min, '검수', '?limit=1&cursor=' + encodeURIComponent(hits.nextCursor))
  assert.deepEqual([rest.items.length, rest.nextCursor, 'total' in rest], [1, null, false])
  assert.notEqual(rest.items[0].id, hits.items[0].id)

  // Another person's or company's mail id opens and changes nothing, alone or among one's own.
  const [received] = await folder(yun)
  for (const client of [min, sol, jin]) {
    await client.request('GET', '/mail/' + received.id, undefined, 404)
    assert.equal(await change(client, [received.id], 'trash', 404), 'NOT_FOUND')
  }
  const [own] = await folder(sol)
  await change(sol, [own.id, received.id], 'trash', 404)
  assert.equal((await folder(sol)).length, 1)
  assert.equal((await folder(yun))[0].read, false)

  // Reading, moving and restoring. Each can be repeated, and a mail returns to where it was.
  await yun.get('/mail/' + received.id)
  assert.equal((await yun.get('/mail/counts')).unread, 1)
  for (const action of ['read', 'read', 'spam', 'trash', 'trash']) await change(yun, [received.id], action)
  assert.deepEqual(await folder(yun), [])
  assert.equal((await folder(yun, 'trash'))[0].read, true)
  assert.equal((await search(yun, '검수')).items[0].folder, 'trash')
  for (let again = 0; again < 2; again++) await change(yun, [received.id], 'restore')
  assert.equal((await folder(yun, 'spam')).length, 1)
  for (const action of ['inbox', 'unread']) await change(yun, [received.id], action)
  assert.equal((await yun.get('/mail/counts')).unread, 1)
  // Moving one's own copy leaves the others; a written mail never becomes a received one.
  await change(min, [sent.id], 'trash')
  assert.equal((await folder(yun)).length, 1)
  assert.equal(await change(min, [sent.id], 'inbox', 422), 'INVALID_MOVE')
  await change(min, [sent.id], 'restore')
  assert.equal((await folder(min, 'sent')).length, 1)

  // Outside addresses and unknown colleagues fail visibly; the rest is still delivered.
  await fixture(origin, (db) =>
    db.query("UPDATE members SET status='suspended' WHERE tenant_id='sand' AND id=$1", [solId]),
  )
  const partly = await send({
    to: to('yun', 'nobody@sand.mingle.test', 'sol', 'jin', 'sejin@hanbit.example'),
    subject: '일부만 전달',
  })
  const result = await settled(partly.id)
  assert.deepEqual(result.failures, [
    { address: 'nobody@sand.mingle.test', reason: 'notFound' },
    { address: address('sol'), reason: 'notFound' },
    // Whether another company uses Mingle is not told apart from any outside address.
    { address: address('jin'), reason: 'externalOff' },
    { address: 'sejin@hanbit.example', reason: 'externalOff' },
  ])
  await fixture(origin, (db) =>
    db.query("UPDATE members SET status='active' WHERE tenant_id='sand' AND id=$1", [solId]),
  )
  assert.equal((await folder(min, 'sent'))[0].failed, true)
  const [partial] = await folder(yun)
  assert.equal(partial.subject, '일부만 전달')
  assert.equal(partial.failed, false)
  assert.equal((await folder(sol)).length, 1)
  assert.deepEqual(await folder(jin), [])

  // Limits and input that could alter a mail header.
  assert.equal(await send({}, 422), 'NO_RECIPIENT')
  const crowd = (count) => Array.from({ length: count }, (_, i) => ({ address: `p${i}@out.example` }))
  assert.equal(await write({ to: crowd(100), bcc: to('yun') }, 422), 'TOO_MANY_RECIPIENTS')
  // An address that is not finished waits in the draft; only sending refuses it.
  assert.equal(await send({ to: [{ address: '주소 아님' }] }, 422), 'INVALID_ADDRESS')
  for (const wrong of [
    { to: [{ address: 'a@out.example\r\nBcc: x@out.example' }] },
    { to: to('yun'), subject: '제목\r\nBcc: x@out.example' },
    { to: [{ address: 'a@out.example', name: '이름\n' }] },
    { to: to('yun'), body: '가'.repeat(30001) },
  ])
    assert.equal(await write(wrong, 422), 'INVALID_INPUT')

  // Pages follow the time order, and a cursor works only for the person and folder it was given to.
  for (const subject of ['쪽 1', '쪽 2']) await settled((await send({ to: to('yun'), subject })).id)
  const first = await yun.get('/mail?folder=inbox&limit=3')
  assert.deepEqual(
    first.items.map((m) => m.subject),
    ['쪽 2', '쪽 1', '일부만 전달'],
  )
  const next = '&limit=3&cursor=' + encodeURIComponent(first.nextCursor)
  await change(yun, [first.items[2].id], 'spam')
  const second = await yun.get('/mail?folder=inbox' + next)
  assert.deepEqual(
    second.items.map((m) => m.subject),
    ['시안 검수 결과'],
  )
  assert.equal(second.nextCursor, null)
  await yun.request('GET', '/mail?folder=trash' + next, undefined, 400)
  await sol.request('GET', '/mail?folder=inbox' + next, undefined, 400)

  await delivery(origin, { minId, yunId, solId, yun, folder })
  await traces(origin, { minId, yunId })
  await rowSecurity({ minId, yunId, solId })
}

// The worker itself, with the restricted database account and its own connections.
async function delivery(origin, { minId, yunId, yun, folder }) {
  const { startMailDelivery } = server('./dist/mail-delivery.js')
  const pool = runtime()
  const queue = (subject, from = "'sand'") =>
    fixture(origin, async (db) => {
      const message = randomUUID()
      await db.query(
        `INSERT INTO mail_messages(tenant_id,id,sender_id,from_name,from_address,subject,state,due_at)
         VALUES(${from},$1,$2,'김하늘','min@sand.mingle.test',$3,'queued',clock_timestamp())`,
        [message, minId, subject],
      )
      await db.query(
        `INSERT INTO mail_recipients(tenant_id,message_id,position,kind,name,address)
         VALUES(${from},$1,0,'to','이윤서','yun@sand.mingle.test')`,
        [message],
      )
      return message
    })
  const state = (message) =>
    fixture(
      origin,
      async (db) => (await db.query('SELECT state FROM mail_messages WHERE id=$1', [message])).rows[0].state,
    )
  const company = (value) =>
    fixture(origin, (db) => db.query("UPDATE tenants SET state=$1 WHERE id='sand'", [value]))
  try {
    const events = []
    const workers = [1, 2, 3].map(() => startMailDelivery(pool, (list) => events.push(...list)))
    // A suspended company keeps its mail waiting; it goes out once after the company resumes.
    await company('suspended')
    const message = await queue('동시 전달')
    await workers[0]('sand')
    assert.equal(await state(message), 'queued')
    await company('active')
    await Promise.all(workers.map((deliver) => deliver('sand')))
    assert.equal((await folder(yun)).filter((m) => m.subject === '동시 전달').length, 1)
    for (const event of events) {
      assert.equal(event.type, 'mail.changed')
      assert.equal(event.resourceId, 'mailbox')
      assert.ok([minId, yunId].includes(event.audience.memberId))
    }
    // A crash after storing a copy but before closing the mail does not add a second copy.
    await fixture(origin, async (db) => {
      await db.query("UPDATE mail_messages SET state='queued',due_at=now() WHERE id=$1", [message])
      await db.query("UPDATE mail_recipients SET state='pending' WHERE message_id=$1", [message])
    })
    await workers[0]('sand')
    assert.equal(await state(message), 'sent')
    assert.equal((await folder(yun)).filter((m) => m.subject === '동시 전달').length, 1)
    // One mail that fails is put off, and the next one still arrives.
    await fixture(origin, (db) =>
      db.query(`CREATE FUNCTION break_mail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF EXISTS (SELECT 1 FROM mail_messages WHERE id=NEW.message_id AND subject='고장') THEN
          RAISE EXCEPTION 'broken'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER break_mail BEFORE INSERT ON mail_entries FOR EACH ROW EXECUTE FUNCTION break_mail()`),
    )
    let broken
    let hopeless
    try {
      broken = await queue('고장')
      const behind = await queue('뒤에 온 메일')
      await workers[0]('sand')
      assert.equal(await state(broken), 'queued')
      assert.equal(await state(behind), 'sent')
      // After the last attempt it stops waiting, and the sender is told.
      hopeless = await queue('고장')
      await fixture(origin, (db) => db.query('UPDATE mail_messages SET attempts=6 WHERE id=$1', [hopeless]))
      events.length = 0
      await workers[0]('sand')
      assert.deepEqual(
        events.map((event) => event.audience.memberId),
        [minId],
      )
    } finally {
      await fixture(origin, (db) => db.query('DROP FUNCTION break_mail CASCADE'))
    }
    await fixture(origin, (db) => db.query('UPDATE mail_messages SET due_at=now() WHERE id=$1', [broken]))
    await workers[0]('sand')
    assert.equal(await state(broken), 'sent')
    assert.equal(await state(hopeless), 'sent')
    const { rows } = await fixture(origin, (db) =>
      db.query('SELECT state,reason FROM mail_recipients WHERE message_id=$1', [hopeless]),
    )
    assert.deepEqual(rows, [{ state: 'failed', reason: 'undelivered' }])
    assert.equal((await folder(yun)).filter((m) => m.subject === '고장').length, 1)
  } finally {
    await pool.end()
  }

  // A mail from outside: the original HTML is kept beside its text, and a refused file is not listed.
  const outside = randomUUID()
  await fixture(origin, async (db) => {
    await db.query(
      `INSERT INTO mail_messages(tenant_id,id,from_name,from_address,subject,body,html,state)
       VALUES('sand',$1,'한빛디자인 오세진','sejin@hanbit.example','외부 시안','시안입니다','<p>시안입니다</p>','sent')`,
      [outside],
    )
    await db.query(
      `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder) VALUES('sand',$1,$2,'received','inbox')`,
      [yunId, outside],
    )
    await db.query(
      `INSERT INTO mail_files(tenant_id,message_id,object_id,filename,bytes,digest,state,rejection_code)
       VALUES('sand',$1,'none','시안.png',10,'x','clean',NULL),('sand',$1,'none','설치.exe',10,'x','rejected','format')`,
      [outside],
    )
  })
  const [item] = await folder(yun)
  assert.equal(item.hasFiles, true)
  assert.deepEqual(item.from, { name: '한빛디자인 오세진', address: 'sejin@hanbit.example' })
  const mail = await yun.get('/mail/' + item.id)
  assert.equal(mail.html, '<p>시안입니다</p>')
  assert.deepEqual(
    mail.files.map((f) => f.name),
    ['시안.png'],
  )
}

// The audit and the realtime outbox name who acted, never what was written or to whom.
async function traces(origin, { minId, yunId }) {
  const { audit, events } = await fixture(origin, async (db) => ({
    audit: (await db.query("SELECT * FROM audit WHERE action='mailSent'")).rows,
    events: (await db.query("SELECT * FROM realtime_events WHERE topic='mail.changed'")).rows,
  }))
  assert.equal(audit.length, 4)
  assert.ok(audit.every((row) => row.actor_id === minId && row.tenant_id === 'sand'))
  assert.ok(events.some((row) => row.audience.memberId === yunId))
  for (const secret of ['시안', '검수', '쪽', '전달', '이윤서', '@', '문구'])
    assert.ok(!JSON.stringify([audit, events]).includes(secret), secret)
}

/** Delivers a sent mail now, instead of waiting until it can no longer be taken back. */
export async function settle(origin, client, entry, tenant = 'sand') {
  const pool = runtime()
  try {
    await fixture(origin, (db) =>
      db.query(
        `UPDATE mail_messages SET due_at=clock_timestamp() WHERE state='queued'
         AND id=(SELECT message_id FROM mail_entries WHERE id=$1)`,
        [entry],
      ),
    )
    const { startMailDelivery } = server('./dist/mail-delivery.js')
    await startMailDelivery(pool, () => {})(tenant)
  } finally {
    await pool.end()
  }
  const mail = await client.get('/mail/' + entry)
  assert.equal(mail.delivering, false)
  return mail
}
export function runtime() {
  return new (server('pg').Pool)({
    host: '127.0.0.1',
    database: 'mingle',
    port: testPort + 1,
    user: 'mingle_runtime',
    password: JSON.parse(readFileSync(localDirectory('test') + '/runtime.json')).password,
    max: 6,
  })
}
// The database refuses on its own, even when a query forgets who is asking.
async function rowSecurity({ minId, yunId, solId }) {
  const pool = runtime()
  const db = await pool.connect()
  const as = async (tenant, mailbox, run) => {
    await db.query('BEGIN')
    await db.query("SELECT set_config('mingle.tenant',$1,true)", [tenant])
    if (mailbox) await db.query("SELECT set_config('mingle.mailbox',$1,true)", [mailbox])
    try {
      return await run((table, where = 'true') =>
        db.query(`SELECT * FROM ${table} WHERE ${where}`).then((r) => r.rows),
      )
    } finally {
      await db.query('ROLLBACK')
    }
  }
  const tables = ['mail_messages', 'mail_recipients', 'mail_entries', 'mail_files', 'mail_purges']
  try {
    for (const [tenant, mailbox] of [
      ['sand', undefined],
      ['moon', minId],
      ['moon', '*'],
    ])
      await as(tenant, mailbox, async (read) => {
        for (const table of tables) assert.equal((await read(table)).length, 0, table)
      })
    await as('sand', yunId, async (read) => {
      assert.ok((await read('mail_entries')).every((row) => row.member_id === yunId))
      assert.ok((await read('mail_messages')).length > 0)
      assert.equal((await read('mail_recipients', "kind='bcc'")).length, 0)
      assert.equal((await read('mail_files')).length, 2)
    })
    await as('sand', solId, async (read) => {
      assert.equal((await read('mail_messages')).length, 1)
      assert.equal((await read('mail_files')).length, 0)
    })
    await as('sand', minId, async (read) => {
      assert.equal((await read('mail_recipients', "kind='bcc'")).length, 1)
    })
    // A recipient cannot rewrite the mail, and nobody can put one into another mailbox.
    await as('sand', yunId, () =>
      assert.rejects(db.query("UPDATE mail_messages SET body='위조'"), { code: '42501' }),
    )
    // Nor delete it or what belongs to it. The sender can.
    for (const table of ['mail_recipients', 'mail_files', 'mail_messages'])
      await as('sand', yunId, async () =>
        assert.equal((await db.query('DELETE FROM ' + table)).rowCount, 0, table),
      )
    await as('sand', minId, async () =>
      assert.ok((await db.query('DELETE FROM mail_recipients')).rowCount > 0),
    )
    await as('sand', yunId, () =>
      assert.rejects(
        db.query(
          `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder)
           SELECT 'sand',$1,id,'received','inbox' FROM mail_messages LIMIT 1`,
          [solId],
        ),
        { code: '42501' },
      ),
    )
  } finally {
    db.release()
    await pool.end()
  }
}
