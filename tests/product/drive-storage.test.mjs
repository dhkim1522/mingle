import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

// Made-up settings of the hosted kind: these need no database and no storage.
process.env.MINGLE_INSTANCE = 'pilot'
delete process.env.MINGLE_PUBLIC_ORIGIN
delete process.env.MINGLE_RELEASE_SHA
process.env.RENDER_GIT_COMMIT = 'a'.repeat(40)
process.env.RENDER_EXTERNAL_HOSTNAME = 'mingle-drive-test.onrender.com'
process.env.MINGLE_WEB = Buffer.from(
  JSON.stringify({
    signing: randomUUID(),
    password: randomUUID(),
    dbHost: 'example.pooler.supabase.com',
    project: 'a'.repeat(20),
  }),
).toString('base64url')
const { decoding, pictureFormat } = await import('../../apps/server/dist/pictures.js')
const { TransferBudget } = await import('../../apps/server/dist/transfers.js')
const { tidy } = await import('../../apps/server/dist/tidy.js')
const { clearStored } = await import('../../apps/server/dist/drive-trash.js')

test('그림 변환은 제한 시간에 포기하고 끝날 때까지 자리를 차지한다', async () => {
  const room = new TransferBudget(2)
  const ends = []
  const slow = () => new Promise((resolve) => ends.push(resolve))
  const begun = performance.now()
  assert.deepEqual(await Promise.all([decoding(slow, 50, room), decoding(slow, 50, room)]), [
    undefined,
    undefined,
  ])
  let ran = false
  const third = async () => {
    ran = true
    return '그림'
  }
  assert.equal(await decoding(third, 50, room), undefined)
  assert.equal(ran, false)
  assert.ok(performance.now() - begun < 1000)
  ends[0]()
  await pause(0)
  assert.equal(await decoding(third, 50, room), '그림')
  await assert.rejects(
    decoding(() => Promise.reject(Error('깨진 그림')), 50, room),
    /깨진 그림/,
  )
  assert.equal(await decoding(third, 50, room), '그림')
})

test('이름과 관계없이 앞부분으로 그림 형식을 안다', () => {
  const kinds = [
    ['png', Buffer.from('89504e470d0a1a0a00', 'hex')],
    ['jpeg', Buffer.from('ffd8ffe000', 'hex')],
    ['gif', Buffer.from('GIF89a')],
    ['webp', Buffer.from('RIFF0000WEBPVP8 ')],
    [undefined, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    [undefined, Buffer.from('RIFF0000WAVE')],
    [undefined, Buffer.alloc(0)],
  ]
  for (const [kind, file] of kinds) assert.equal(pictureFormat(file), kind)
})

test('저장 파일을 지우는 동안 DB 연결을 쥐지 않고, 응답이 없으면 멈춘다', async () => {
  let held = 0
  const saved = []
  const pool = {
    async connect() {
      held++
      return {
        async query(sql, params) {
          if (/^\s*(DELETE|UPDATE)/.test(sql)) saved.push([sql.trim().slice(0, 6), params[1]])
          return { rows: /SELECT id FROM drive_purges/.test(sql) ? ids.map((id) => ({ id })) : [] }
        },
        release: () => held--,
      }
    },
  }
  let ids = ['a', 'b', 'c']
  const asked = []
  await clearStored(pool, 'sand', async (tenant, id) => {
    assert.deepEqual([tenant, held], ['sand', 0])
    asked.push(id)
    if (id === 'b') throw Error('저장소')
  })
  assert.deepEqual(saved, [
    ['DELETE', ['a', 'c']],
    ['UPDATE', ['b']],
  ])
  ids = Array.from({ length: 100 }, (_, n) => 'f' + n)
  asked.length = 0
  await clearStored(pool, 'sand', async (_, id) => {
    asked.push(id)
    throw Error('저장소')
  })
  assert.deepEqual(asked, ['f0', 'f1', 'f2'])
  assert.equal(held, 0)
})

test('보내지 않은 첨부는 파일을 지운 뒤에 기록을 지우고, 못 지운 것은 남긴다', async () => {
  let held = 0
  const deleted = []
  const pool = {
    async connect() {
      held++
      return {
        async query(sql, params) {
          if (/^\s*DELETE FROM attachments/.test(sql)) deleted.push(params[1])
          return { rows: /SELECT id,state FROM attachments/.test(sql) ? rows : [] }
        },
        release: () => held--,
      }
    },
  }
  let rows = ['a', 'b', 'c'].map((id) => ({ id, state: id === 'c' ? 'rejected' : 'clean' }))
  const asked = []
  await tidy(pool, 'sand', async (tenant, id) => {
    assert.deepEqual([tenant, held], ['sand', 0])
    asked.push(id)
    if (id === 'b') throw Error('저장소')
  })
  assert.deepEqual([asked, deleted], [['a', 'b'], [['a', 'c']]])
  rows = Array.from({ length: 100 }, (_, n) => ({ id: 'f' + n, state: 'clean' }))
  asked.length = deleted.length = 0
  await tidy(pool, 'sand', async (_, id) => {
    asked.push(id)
    throw Error('저장소')
  })
  assert.deepEqual([asked, deleted], [['f0', 'f1', 'f2'], []])
})

test('대화와 메일 첨부의 파일 검사는 트랜잭션 밖으로 넘기고 그 전에는 아무것도 저장하지 않는다', async () => {
  const { files } = await import('../../apps/server/dist/files.js')
  const { mailDrafts } = await import('../../apps/server/dist/mail-drafts.js')
  const context = (op, body, written) => ({
    op,
    tenant: 'sand',
    member: 'min',
    params: { id: 'draft' },
    query: {},
    events: [],
    body,
    db: {
      query: async (sql) => {
        if (!/^\s*SELECT/.test(sql)) written.push(sql)
        return { rowCount: 1, rows: [{ message_id: 'mail', count: 0, bytes: 0 }] }
      },
    },
  })
  const chat = (name) => ({ parentType: 'messageDraft', roomId: 'room', clientMessageId: 'c', name })
  for (const [handle, op, body, refused] of [
    [files, 'upload', chat('자료.txt'), undefined],
    [mailDrafts, 'attachMailFile', { name: '자료.txt' }, 'UNSAFE_FILE'],
  ]) {
    const written = []
    const file = Buffer.from('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')
    const handed = await handle(context(op, { ...body, file, digest: '' }, written)).then(
      () => assert.fail(op + '가 트랜잭션 안에서 검사했습니다.'),
      (error) => error,
    )
    assert.equal(handed.constructor.name, 'Preparation')
    assert.deepEqual(written, [])
    if (refused) await assert.rejects(handed.job(), (error) => error.code === refused)
    else assert.equal((await handed.job()).code, 'unsafe')
  }
})
