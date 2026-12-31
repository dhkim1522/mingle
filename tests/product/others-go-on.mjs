import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { driveCalls } from './drive.mjs'
import { fixture, localDirectory } from './managed-login.mjs'

async function until(done, what) {
  for (let i = 0; i < 250 && !done(); i++) await pause(20)
  assert.ok(done(), what)
}
// What takes long for one person may take that long for them alone. Colleagues and other companies go on.
export async function othersGoOn(origin, keys) {
  const hold = join(localDirectory('test'), 'hold-outside')
  const min = api(origin)
  const yun = api(origin)
  const jin = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  const mine = driveCalls(min)
  const theirs = driveCalls(yun)
  const objects = () => {
    const folder = join(localDirectory('test'), 'assets', 'sand')
    return existsSync(folder) ? readdirSync(folder).length : 0
  }
  /** Starts `slow`, lets the others work while it stands still, then `meanwhile`, and gives its answer. */
  async function during(name, slow, meanwhile = async () => {}, waiting = 1) {
    writeFileSync(hold, '')
    let over = false
    try {
      const answer = slow().finally(() => {
        over = true
      })
      answer.catch(() => {})
      await until(
        () => over || readFileSync(hold, 'utf8').split('\n').length > waiting,
        name + ': not started',
      )
      for (const [who, work] of [
        ['colleague reads', () => yun.get('/rooms')],
        ['colleague writes', () => theirs.folder('동시 작업 ' + randomUUID())],
        ['other company reads', () => jin.get('/rooms')],
        ['same person reads', () => min.get('/rooms')],
      ]) {
        const from = performance.now()
        await work()
        const ms = performance.now() - from
        assert.ok(ms < 1000, `${name}: ${who} after ${Math.round(ms)}ms`)
      }
      await meanwhile()
      assert.equal(over, false, name + ': was not held')
      rmSync(hold)
      return await answer
    } finally {
      rmSync(hold, { force: true })
    }
  }
  const before = objects()
  const file = await during('upload', () => mine.upload('느린 전송.txt', '느린 전송 본문'))
  assert.equal(objects(), before + 1)
  const content = await during('download', () => mine.content(file))
  assert.equal(content.toString(), '느린 전송 본문')

  // The folder goes to the trash while the file is on its way: refused, and nothing stays behind.
  const folder = await mine.folder('사라질 폴더')
  await during(
    'refused upload',
    () => mine.upload('갈 곳 없는 파일.txt', '본문', folder.id, 404),
    () => mine.trash(folder),
  )
  await until(() => objects() === before + 1, 'a refused file stays stored')

  // The same request twice, as after a lost answer: one file, stored once.
  const key = randomUUID()
  const twice = () => mine.upload('두 번 보낸 파일.txt', '본문', undefined, 201, key)
  const [one, other] = await during('repeated upload', () => Promise.all([twice(), twice()]), undefined, 2)
  assert.equal(one.id, other.id)
  await until(() => objects() === before + 2, 'the repeated file is stored twice')
  assert.equal((await mine.content(one)).toString(), '본문')

  const kept = await fixture(origin, async (db) => {
    const { rows } = await db.query(
      "SELECT custom_domain,txt_value,domain_verified FROM tenants WHERE id='sand'",
    )
    await db.query(
      "UPDATE tenants SET custom_domain='slow.example.com',txt_value='x',domain_verified=false WHERE id='sand'",
    )
    return rows[0]
  })
  try {
    const code = await during('domain lookup', () => min.post('/admin/domain/verify', undefined, 422))
    assert.equal(code, 'DOMAIN_UNVERIFIED')
  } finally {
    await fixture(origin, (db) =>
      db.query("UPDATE tenants SET custom_domain=$1,txt_value=$2,domain_verified=$3 WHERE id='sand'", [
        kept.custom_domain,
        kept.txt_value,
        kept.domain_verified,
      ]),
    )
  }
}
