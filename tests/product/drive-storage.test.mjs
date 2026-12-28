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
