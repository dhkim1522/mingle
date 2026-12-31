import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { api } from './access.mjs'
import { driveCalls } from './drive.mjs'
import { address, fixture, localDirectory } from './managed-login.mjs'

async function until(done, what) {
  for (let i = 0; i < 250 && !done(); i++) await pause(20)
  assert.ok(done(), what)
}
async function company(origin, keys) {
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
  const sql = (text, values) => fixture(origin, (db) => db.query(text, values))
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
  return { min, yun, mine, theirs, objects, during, sql }
}
/** Accounts issued with a temporary password: one hash each. Only without password links. */
export async function issuingGoesOn(origin, keys) {
  const { min, during } = await company(origin, keys)
  const roles = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
  const usernames = Array.from({ length: 3 }, () => 'many' + randomUUID().slice(0, 8))
  const { accounts } = await during('issuing accounts', () =>
    min.post('/admin/accounts', {
      accounts: usernames.map((username) => ({
        username,
        displayName: '일괄 발급',
        teamIds: ['product'],
        roles,
      })),
    }),
  )
  assert.deepEqual(
    accounts.map(({ email }) => email.split('@')[0]),
    usernames,
  )
  for (const { email, temporaryPassword: password } of accounts)
    assert.equal((await api(origin).post('/auth/login', { email, password }, 202)).step, 'change')
}
async function passwords(origin, keys, { min, during, sql }) {
  const email = address('yun')
  const signIn = (status) => () => api(origin).post('/auth/login', { email, password: keys.yun }, status)
  await sql('DELETE FROM login_attempts')
  await during('sign-in', signIn(200))
  const change = { action: 'signOutOthers', password: keys.min }
  await during('password asked again', () => min.post('/auth/security', change, 204))

  // The password is replaced while the old one is being checked: the old one no longer signs in.
  const { rows } = await sql('SELECT password_hash FROM accounts WHERE email=$1', [email])
  const store = (hash) => sql('UPDATE accounts SET password_hash=$2 WHERE email=$1', [email, hash])
  await sql('DELETE FROM login_attempts')
  try {
    await during('replaced password', signIn(401), () => store('!pending'))
  } finally {
    await store(rows[0].password_hash)
  }
  // Checked twice, but counted as the one attempt it was.
  const counted = await sql('SELECT max(cardinality(attempts)) AS most FROM login_attempts')
  assert.equal(counted.rows[0].most, 1)
}
// What takes long for one person may take that long for them alone. Colleagues and other companies go on.
export async function othersGoOn(origin, keys) {
  const all = await company(origin, keys)
  const { min, mine, objects, during } = all
  await passwords(origin, keys, all)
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
