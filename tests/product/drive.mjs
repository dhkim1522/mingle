import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { PNG } from 'pngjs'
import { api } from './access.mjs'
import { fixture, localDirectory, loginPage } from './managed-login.mjs'
import { activateIssuedAccount } from './password-links.mjs'
import { program, zip } from './program-files.mjs'

const text = (body = '가상 자료') => Buffer.from(body)
export const picture = (() => {
  const image = new PNG({ width: 60, height: 40 })
  image.data.fill(160)
  return PNG.sync.write(image)
})()
/** Small to send, slow to paint: an SVG under the name of a picture. */
const heavyDrawing = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480"><filter id="f">${'<feTurbulence baseFrequency="0.9" numOctaves="9"/>'.repeat(100)}</filter><rect width="480" height="480" filter="url(#f)"/></svg>`,
)
function oldOffice(part) {
  const file = Buffer.alloc(2048)
  file.write('d0cf11e0a1b11ae1', 'hex')
  file.writeUInt16LE(9, 30)
  file.write(part, 1200, 'utf16le')
  return file
}
export async function driveCompany(origin, keys, usernames) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const company = await operator.post('/platform/tenants', {
    slug: 'qa-' + randomUUID().slice(0, 8),
    username: 'leader',
    displayName: '김하늘',
    name: '드라이브 검증 ' + randomUUID().slice(0, 6),
    theme: 'lilac',
    timeZone: 'Asia/Seoul',
    password: keys.owner,
    reason: '드라이브 확인',
  })
  async function activate(account) {
    const client = api(origin)
    const password = randomUUID()
    await activateIssuedAccount(origin, client, account, password)
    await client.post('/auth/sessions', { membershipId: account.id })
    return Object.assign(client, { id: account.id, email: account.email, password, ...driveCalls(client) })
  }
  const leader = await activate(company.issued.accounts[0])
  const team = await leader.post('/admin/teams', { name: '디자인팀' })
  const { accounts } = usernames.length
    ? await leader.post('/admin/accounts', {
        accounts: usernames.map(([username, displayName, teamed]) => ({
          username,
          personalEmail: username + '@example.com',
          displayName,
          teamIds: teamed ? [team.id] : [],
          roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
        })),
      })
    : { accounts: [] }
  const people = []
  for (const account of accounts) people.push(await activate(account))
  return { tenant: company.id ?? company.tenant?.id, leader, people, team }
}
export function driveCalls(client) {
  const each = (path) => client.get(path + (path.includes('?') ? '&' : '?') + 'limit=100')
  return {
    upload(name, body = text(), folderId, status = 201, key = randomUUID()) {
      const form = new FormData()
      if (folderId) form.append('folderId', folderId)
      form.append('file', new Blob([body]), name)
      return client.request('POST', '/drive/files', form, status, { 'Idempotency-Key': key })
    },
    folder: (name, folderId, status = 201) => client.post('/drive/folders', { name, folderId }, status),
    names: async (folderId) =>
      (await each('/drive/items' + (folderId ? '?folderId=' + folderId : ''))).items.map((i) => i.name),
    move: (item, folderId, status = 200, more = {}) =>
      client.request('POST', `/drive/items/${item.id}/move`, { folderId, ...more }, status, {
        'If-Match': item.etag,
      }),
    rename: (item, name, status = 200) =>
      client.patch('/drive/items/' + item.id, { name }, item.etag, status),
    trash: (item, status = 204) =>
      client.request('DELETE', '/drive/items/' + item.id, undefined, status, { 'If-Match': item.etag }),
    restore: (item, status = 200) => client.post(`/drive/items/${item.id}/restore`, undefined, status),
    trashed: async () => (await each('/drive/trash')).items,
    empty: () => client.request('DELETE', '/drive/trash', undefined, 204),
    find: (query) => client.request('POST', '/drive/search', { query }, 200),
    share: (name, sharedWith, status = 201) => client.post('/drive/shares', { name, sharedWith }, status),
    people: (item, sharedWith, status = 200) =>
      client.request('PUT', '/drive/shares/' + item.id, { sharedWith }, status, { 'If-Match': item.etag }),
    shareOwn: (item, sharedWith, status = 200) =>
      client.request('POST', `/drive/items/${item.id}/share`, { sharedWith }, status, {
        'If-Match': item.etag,
      }),
    shares: async () => (await each('/drive/shares')).items,
    content: (item, status) => client.get(`/drive/files/${item.id}/content`, status),
  }
}

export async function driveTest(origin, keys) {
  const { leader, people } = await driveCompany(origin, keys, [
    ['ga', '박솔', true],
    ['na', '이윤서', false],
  ])
  const [ga, na] = people
  const { leader: outsider } = await driveCompany(origin, keys, [])
  const { tenant } = await fixture(
    origin,
    async (db) => (await db.query('SELECT tenant_id AS tenant FROM members WHERE id=$1', [ga.id])).rows[0],
  )
  const sql = (query, params) => fixture(origin, (db) => db.query(query, params))
  const stored = (id) => existsSync(join(localDirectory('test'), 'assets', tenant, id))

  // Files and folders of my own.
  const plan = await ga.folder('2027 제품 계획')
  const inner = await ga.folder('회의', plan.id)
  const first = await ga.upload('회의록.pdf', text('처음'), inner.id)
  assert.deepEqual([first.name, first.sizeBytes, first.parentName], ['회의록.pdf', 6, '회의'])
  assert.deepEqual(await ga.content(first), text('처음'))
  assert.deepEqual(
    (await ga.get('/drive/folders/' + inner.id)).path.map((p) => p.name),
    ['2027 제품 계획', '회의'],
  )
  // The same name is kept apart, also when two arrive together, and in macOS's split spelling.
  const same = await Promise.all([
    ga.upload('회의록.PDF', text('둘'), inner.id),
    ga.upload('회의록.pdf', text('셋'), inner.id),
    ga.upload('회의록.pdf'.normalize('NFD'), text('넷'), inner.id),
  ])
  assert.equal(new Set(same.map((f) => f.name.toLowerCase())).size, 3)
  assert.deepEqual((await ga.names(inner.id)).map((n) => n.toLowerCase()).sort(), [
    '회의록 (1).pdf',
    '회의록 (2).pdf',
    '회의록 (3).pdf',
    '회의록.pdf',
  ])
  const long = 'ㄱ'.repeat(176) + '.txt'
  assert.equal((await ga.upload(long)).name, long)
  assert.equal((await ga.upload(long)).name, 'ㄱ'.repeat(172) + ' (1).txt')
  // Trying the same upload again does not store it twice.
  const key = randomUUID()
  const once = await ga.upload('한 번.txt', text(), undefined, 201, key)
  assert.equal((await ga.upload('한 번.txt', text(), undefined, 201, key)).id, once.id)
  assert.equal(await ga.upload('한 번.txt', text('다름'), undefined, 409, key), 'KEY_CONFLICT')
  assert.equal(await ga.folder('2027 제품 계획', undefined, 409), 'DRIVE_NAME')
  for (const name of ['', ' ', 'a/b', 'a\\b', 'a\nb', 'ㄱ'.repeat(181)]) await ga.folder(name, undefined, 422)

  // Nobody else, colleague, administrator or another company, can reach them by ID.
  for (const other of [na, leader, outsider]) {
    await other.get('/drive/items?folderId=' + plan.id, 404)
    await other.get('/drive/folders/' + plan.id, 404)
    await other.content(first, 404)
    await other.get(`/drive/files/${first.id}/preview`, 404)
    await other.rename(first, '훔침.pdf', 404)
    await other.move(first, null, 404)
    await other.trash(first, 404)
    await other.restore(first, 404)
    await other.upload('넣기.txt', text(), plan.id, 404)
    await other.folder('넣기', plan.id, 404)
    assert.deepEqual(await other.names(), [])
    assert.deepEqual(await other.find('회의'), { items: [], total: 0 })
    assert.deepEqual((await other.get('/drive/folders')).items, [])
    const own = await other.folder('내 것')
    await other.move(own, plan.id, 404)
    await other.trash(own)
    await other.empty()
  }

  // Programs and macro documents, also renamed ones.
  for (const [name, body, code] of [
    ['설치.exe', text(), 'PROGRAM_FILE'],
    ['보고서.pdf', program(), 'PROGRAM_FILE'],
    ['자료.zip', zip([['a.dat', program()]]), 'PROGRAM_IN_ZIP'],
    ['정산.xlsm', text(), 'MACRO_FILE'],
    ['정산.xlsx', zip([['xl/vbaProject.bin', text()]]), 'MACRO_FILE'],
    ['묶음.zip', zip([['정산.docm', text()]]), 'MACRO_FILE'],
    ['예전.xls', oldOffice('_VBA_PROJECT_CUR'), 'MACRO_FILE'],
    ['검사.txt', text('X EICAR-STANDARD-ANTIVIRUS-TEST-FILE'), 'UNSAFE_FILE'],
  ])
    assert.equal(await ga.upload(name, body, undefined, 422), code, name)
  await ga.upload('예전 문서.doc', oldOffice('WordDocument'))
  await ga.upload('빈 파일.txt', Buffer.alloc(0), undefined, 422)
  assert.equal(await ga.upload('큰 파일.bin', Buffer.alloc(20971521), undefined, 413), 'FILE_SIZE')
  assert.equal(await ga.rename(once, '한 번.exe', 422), 'PROGRAM_FILE')
  assert.equal(await ga.rename(once, '한 번.docm', 422), 'MACRO_FILE')
  assert.equal(await ga.rename(once, long, 409), 'DRIVE_NAME')

  // Pictures get a small copy; a broken one is still a file.
  const photo = await ga.upload('첫 화면.png', picture)
  assert.equal(photo.hasPreview, true)
  assert.equal((await ga.get(`/drive/files/${photo.id}/preview`)).toString('latin1', 8, 12), 'WEBP')
  assert.equal((await ga.upload('깨진 그림.png', text())).hasPreview, false)
  // A drawing that takes long to paint is only stored, and nobody in the company waits for it.
  const begun = performance.now()
  const heavy = ga.upload('무거운 그림.png', heavyDrawing)
  await pause(200)
  await na.folder('기다리지 않음')
  assert.ok(performance.now() - begun < 3000)
  assert.equal((await heavy).hasPreview, false)

  // Renaming and moving check the version the person saw, and never make a loop.
  const renamed = await ga.rename(once, '두 번.txt')
  assert.equal(await ga.rename(once, '세 번.txt', 412), 'VERSION_CONFLICT')
  await ga.rename(renamed, '두 번.TXT')
  const { items: top } = await ga.get('/drive/items?limit=100')
  const planNow = top.find((i) => i.id === plan.id)
  assert.equal(await ga.move(planNow, inner.id, 422), 'DRIVE_LOOP')
  assert.equal(await ga.move(planNow, plan.id, 422), 'DRIVE_LOOP')
  await ga.move(planNow, first.id, 404)
  const loose = await ga.upload('회의록.pdf', text('밖'))
  assert.equal((await ga.move(loose, inner.id)).name, '회의록 (4).pdf')
  assert.deepEqual((await ga.find('회의')).items.map((i) => i.kind)[0], 'folder')
  assert.equal((await ga.find('회의')).total, 6)
  assert.equal((await ga.find('%')).total, 0)

  // Trash keeps a folder whole; what was deleted before it stays separate.
  await ga.trash(first)
  await ga.content(first, 404)
  await ga.trash(inner, 204)
  assert.deepEqual(await ga.names(plan.id), [])
  assert.equal((await ga.find('회의')).total, 0)
  await ga.content(same[0], 404)
  assert.deepEqual(
    (await ga.trashed()).map((i) => [i.name, i.parentName]),
    [
      ['회의', '2027 제품 계획'],
      ['회의록.pdf', '회의'],
    ],
  )
  await na.restore(inner, 404)
  // Its folder is in the trash, so the file comes back to the top.
  assert.equal((await ga.restore(first)).parentId, null)
  await ga.folder('회의', plan.id)
  assert.equal((await ga.restore(inner)).name, '회의 (1)')
  assert.equal((await ga.names(inner.id)).length, 4)
  await ga.restore(inner, 404)

  // Emptying removes only my trash, and the stored bytes with it.
  await ga.trash(await ga.get('/drive/items?limit=100').then((r) => r.items.find((i) => i.id === first.id)))
  const kept = await na.upload('남의 휴지통.txt')
  await na.trash(kept)
  assert.ok(stored(first.id) && stored(kept.id))
  await ga.empty()
  for (let n = 0; n < 40 && stored(first.id); n++) await pause(50)
  assert.ok(!stored(first.id) && stored(kept.id) && stored(same[0].id))
  assert.equal((await na.trashed()).length, 1)
  assert.equal((await sql('SELECT 1 FROM drive_purges WHERE tenant_id=$1', [tenant])).rowCount, 0)

  // Uploads that arrive together can not pass the company's limit, trash included.
  const { usedBytes } = await ga.get('/drive/usage')
  await sql('UPDATE tenants SET drive_limit=$2 WHERE id=$1', [tenant, usedBytes + 250])
  const sent = await Promise.all(
    [ga, na, leader].map((client, n) =>
      client.upload(`용량 ${n}.bin`, Buffer.alloc(100), undefined, [201, 409]),
    ),
  )
  assert.equal(sent.filter((reply) => reply === 'DRIVE_FULL').length, 1)
  assert.equal((await na.get('/drive/usage')).usedBytes, usedBytes + 200)
  await sql('UPDATE tenants SET drive_limit=DEFAULT WHERE id=$1', [tenant])

  // After 30 days the trash of people who are here goes; that of someone who left stays.
  const old = await leader.upload('오래된 파일.txt')
  await leader.trash(old)
  await sql("UPDATE drive_items SET trashed_at=now()-interval '31 days' WHERE id=ANY($1)", [
    [old.id, kept.id],
  ])
  await sql("UPDATE members SET status='departed',version=version+1 WHERE id=$1", [na.id])
  await na.get('/drive/items', [401, 404, 409])
  cleanDrives()
  assert.ok(!stored(old.id) && stored(kept.id))
  assert.equal((await sql('SELECT 1 FROM drive_items WHERE owner_id=$1', [na.id])).rowCount > 0, true)

  // A file for the recovery rehearsal.
  const min = api(origin)
  await min.login('min', keys.min, 'sand')
  const { upload, folder } = driveCalls(min)
  const shelf = await folder('복구 확인')
  await upload('복구.png', picture, shelf.id)
}
const team = (id, role = 'view') => ({ kind: 'team', id, role })
const member = (id, role = 'view') => ({ kind: 'member', id, role })
/** A folder of my drive becomes a shared one: only mine, only whole, and only for the people I chose. */
async function shareOwnTest(origin, keys, outsider) {
  const { leader, people } = await driveCompany(origin, keys, [
    ['ga', '박솔', true],
    ['na', '이윤서', true],
    ['da', '정다은', false],
  ])
  const [ga, na, da] = people
  const view = member(na.id)
  const top = await ga.folder('상위')
  const folder = await ga.folder('자료', top.id)
  const deep = await ga.folder('안쪽', folder.id)
  const file = await ga.upload('내용.txt', text('내용'), deep.id)
  const thrown = await ga.upload('버린 파일.txt', text(), folder.id)
  await ga.trash(thrown)

  // Nobody else can share it, not even the administrator or someone of another company.
  for (const other of [na, leader, outsider]) await other.shareOwn(folder, [member(other.id)], 404)
  await ga.shareOwn(file, [view], 404)
  // It takes someone to share with, each once and of this company, and the version the person saw.
  for (const wrong of [[], [view, view], [member(outsider.id)], [member(randomUUID())]])
    await ga.shareOwn(folder, wrong, 422)
  assert.equal(await ga.shareOwn({ ...folder, etag: '"99"' }, [view], 412), 'VERSION_CONFLICT')
  await na.content(file, 404)
  assert.deepEqual(await ga.names(top.id), ['자료'])

  // Not from the trash.
  await ga.trash(folder)
  await ga.shareOwn(folder, [view], 404)
  const back = await ga.restore(folder)

  // Two windows at once: it is shared once.
  const both = await Promise.all([1, 2].map(() => ga.shareOwn(back, [view], [200, 403, 412])))
  const done = both.filter((one) => one?.id)
  assert.equal(done.length, 1)
  const [shared] = done
  assert.deepEqual(
    [shared.id, shared.access, shared.shared, shared.parentId, shared.createdById, shared.sharedWith],
    [folder.id, 'manage', true, null, ga.id, [view]],
  )
  assert.deepEqual(await ga.names(top.id), [])
  assert.deepEqual(await na.content(file), text('내용'))
  await na.rename(file, '바꿈.txt', 403)
  for (const other of [da, leader, outsider]) {
    await other.content(file, 404)
    await other.get('/drive/folders/' + deep.id, 404)
    assert.deepEqual(await other.shares(), [])
  }
  // What was thrown away before stays mine.
  assert.deepEqual(await na.trashed(), [])
  const own = await ga.restore(thrown)
  assert.deepEqual([own.shared, own.parentId], [false, null])
  await na.content(own, 404)

  // Inside a shared folder nothing is shared further, by those who may edit or by the one who manages it.
  const open = await ga.people(shared, [member(na.id, 'edit')])
  const inner = (await na.get('/drive/items?folderId=' + folder.id)).items.find((one) => one.id === deep.id)
  for (const who of [ga, na]) {
    await who.shareOwn(inner, [member(da.id)], 403)
    await who.shareOwn(open, [member(da.id)], 403)
  }
  assert.deepEqual(await da.shares(), [])

  // Made by someone else and moved out to my drive: whoever shares it manages it, its maker does not.
  const lent = await na.folder('남이 만든 폴더', folder.id)
  const moved = await ga.move(lent, null)
  assert.equal(moved.createdById, na.id)
  await na.shareOwn(moved, [member(da.id)], 404)
  const theirs = await ga.shareOwn(moved, [view])
  assert.deepEqual([theirs.createdById, theirs.access], [ga.id, 'manage'])
  assert.equal((await na.shares()).find((one) => one.id === theirs.id).access, 'view')
  await na.people(theirs, [], 403)
  // Taking everyone off closes it at once.
  await ga.people(theirs, [])
  await na.get('/drive/items?folderId=' + theirs.id, 404)
}
export async function driveShareTest(origin, keys) {
  const {
    leader,
    people,
    team: design,
  } = await driveCompany(origin, keys, [
    ['ga', '박솔', true],
    ['na', '이윤서', false],
    ['da', '정다은', false],
    ['ra', '최은호', false],
  ])
  const [ga, na, da, ra] = people
  const { leader: outsider, team: otherTeam } = await driveCompany(origin, keys, [])
  const patch = async (id, body) => {
    const { etag } = await leader.get('/admin/members/' + id)
    return leader.patch('/admin/members/' + id, body, etag)
  }
  const signIn = async (who) => {
    const client = api(origin)
    await client.post('/auth/login', { email: who.email, password: who.password }, 200)
    await client.post('/auth/sessions', { membershipId: who.id })
    Object.assign(who, client, driveCalls(client))
  }
  const closed = async (who, folder, file) => {
    assert.ok(!(await who.shares()).some((one) => one.id === folder.id))
    await who.get('/drive/folders/' + folder.id, 404)
    await who.get('/drive/items?folderId=' + folder.id, 404)
    await who.content(file, 404)
    await who.get(`/drive/files/${file.id}/preview`, 404)
    await who.rename(file, '훔침.png', 404)
    await who.trash(file, 404)
    await who.move(file, null, 404)
    await who.upload('넣기.txt', text(), folder.id, 404)
    assert.ok(!(await who.find('시안')).items.some((one) => one.id === file.id))
  }

  // A team below the shared one is included. Everyone else, another company too, sees nothing.
  const below = await leader.post('/admin/teams', { name: '브랜드팀', parentId: design.id })
  await patch(da.id, { teamIds: [below.id] })
  await signIn(da)
  let folder = await leader.share('디자인 자료', [team(design.id, 'edit'), member(na.id)])
  assert.deepEqual([folder.access, folder.shared, folder.parentId], ['manage', true, null])
  assert.deepEqual(folder.sharedWith, [team(design.id, 'edit'), member(na.id)])
  const draft = await ga.upload('첫 화면 시안.png', picture, folder.id)
  assert.deepEqual([draft.createdById, draft.access, draft.shared], [ga.id, 'edit', true])
  assert.deepEqual(await da.names(folder.id), ['첫 화면 시안.png'])
  assert.deepEqual(await na.content(draft), picture)
  await closed(ra, folder, draft)
  await closed(outsider, folder, draft)

  // Looking on is not changing, and editing inside is not managing the folder.
  assert.equal((await na.shares())[0].access, 'view')
  await na.upload('넣기.txt', text(), folder.id, 403)
  await na.folder('넣기', folder.id, 403)
  await na.rename(draft, '바꿈.png', 403)
  await na.move(draft, null, 403)
  await na.trash(draft, 403)
  await na.move(await na.upload('내 것.txt'), folder.id, 403)
  assert.ok(!(await na.get('/drive/folders')).items.some((one) => one.id === folder.id))
  for (const who of [ga, na]) {
    await who.people(folder, [], 403)
    await who.rename(folder, '바꿈', 403)
    await who.trash(folder, 403)
  }
  await ga.move(folder, null, 403)
  await leader.move(folder, null, 403)
  const inside = await ga.folder('로고', folder.id)
  await leader.people(inside, [], 404)
  await outsider.people(folder, [], 404)

  // Only people and teams of this company, each once.
  for (const wrong of [
    [member(outsider.id)],
    [team(otherTeam.id)],
    [member(ga.id), member(ga.id, 'edit')],
    [{ kind: 'everyone', id: ga.id, role: 'view' }],
    [{ kind: 'team', id: null, role: 'view' }],
    [{ kind: 'member', id: design.id, role: 'view' }],
  ]) {
    await leader.share('틀림', wrong, 422)
    await leader.people(folder, wrong, 422)
  }
  assert.equal((await leader.shares()).length, 1)

  // Moving in shows it to the folder's people, but only when the mover saw who they are now.
  const mine = await ga.folder('초안')
  const secret = await ga.upload('비공개 시안.txt', text(), mine.id)
  const thrown = await ga.upload('버린 시안.txt', text(), mine.id)
  await ga.trash(thrown)
  await na.content(secret, 404)
  assert.equal(await ga.move(mine, folder.id, 409), 'DRIVE_SHARE_CHANGED')
  const seen = (await ga.get('/drive/folders')).items.find((one) => one.id === folder.id).share
  assert.deepEqual(seen.sharedWith, folder.sharedWith)
  folder = await leader.people(folder, [team(design.id, 'edit'), member(na.id), member(ra.id)])
  assert.equal(await leader.people({ ...folder, etag: seen.etag }, [], 412), 'VERSION_CONFLICT')
  assert.equal(await ga.move(mine, folder.id, 409, { shareEtag: seen.etag }), 'DRIVE_SHARE_CHANGED')
  let moved = await ga.move(mine, folder.id, 200, { shareEtag: folder.etag })
  await na.content(secret)
  // What was thrown away before stays with the one who did, out of the shared folder.
  assert.deepEqual(
    (await ga.trashed()).map((one) => [one.name, one.shared]),
    [['버린 시안.txt', false]],
  )
  assert.equal((await ga.restore(thrown)).shared, false)
  // Inside the same shared folder nothing changes for anyone, so nothing has to be confirmed.
  moved = await ga.move(moved, inside.id)
  assert.equal(
    await ga.move(await ga.get('/drive/folders/' + inside.id).then(() => inside), moved.id, 422),
    'DRIVE_LOOP',
  )
  moved = await ga.move(moved, null)
  assert.equal(moved.shared, false)
  await na.content(secret, 404)
  await leader.content(secret, 404)

  // A folder moved to another shared folder follows the people of that one, all the way down.
  const second = await leader.share('디자인 자료', [member(ra.id)])
  const sub = await leader.folder('하위', inside.id)
  const deep = await leader.upload('깊은 시안.txt', text(), sub.id)
  await na.content(deep)
  const insideNow = (await leader.get('/drive/items?folderId=' + folder.id)).items.find(
    (one) => one.id === inside.id,
  )
  await leader.move(insideNow, second.id, 200, { shareEtag: second.etag })
  await na.content(deep, 404)
  await na.get('/drive/folders/' + sub.id, 404)
  await ra.content(deep)

  // Taken off the folder: closed from the next request, without signing out.
  folder = await leader.people(folder, [team(design.id, 'edit')])
  await closed(na, folder, draft)
  // Everyone: the one who was nowhere on the list can look too.
  folder = await leader.people(folder, [
    { kind: 'everyone', id: null, role: 'view' },
    team(design.id, 'edit'),
  ])
  await ra.content(draft)
  await na.trash(draft, 403)
  await outsider.content(draft, 404)
  assert.equal((await da.shares()).length, 1)
  folder = await leader.people(folder, [team(design.id, 'edit')])

  // Leaving the team closes the folder, also for what they had thrown away there.
  const old = await da.upload('옛 시안.txt', text(), folder.id)
  await da.trash(old)
  // The one who manages the folder finds it too, and can bring it back.
  assert.deepEqual(
    (await leader.trashed()).map((one) => [one.id, one.access]),
    [[old.id, 'manage']],
  )
  assert.deepEqual(await ga.trashed(), [])
  await ga.restore(old, 404)
  assert.deepEqual(
    [(await da.trashed())[0].parentName, (await da.trashed())[0].access],
    ['디자인 자료', 'edit'],
  )
  // Only the one who manages it can delete it for good.
  const own = await da.upload('내 휴지통.txt')
  await da.trash(own)
  await da.empty()
  assert.deepEqual(
    (await da.trashed()).map((one) => one.id),
    [old.id],
  )
  await patch(da.id, { teamIds: [] })
  await signIn(da)
  await closed(da, folder, draft)
  assert.deepEqual(await da.trashed(), [])
  await da.restore(old, 404)
  await patch(da.id, { teamIds: [below.id] })
  await signIn(da)
  assert.equal((await leader.restore(old)).parentId, folder.id)
  assert.deepEqual(await da.trashed(), [])

  // Thrown away whole: gone for everyone, back as it was.
  await leader.trash(folder)
  await closed(ga, folder, draft)
  await closed(leader, folder, draft)
  await ga.restore(folder, 404)
  folder = await leader.restore(folder)
  assert.deepEqual(folder.sharedWith, [team(design.id, 'edit')])
  await ga.content(draft)

  // The one who left takes nothing along, and those who may edit look after their folder.
  const theirs = await ga.share('팀 양식', [member(na.id, 'edit'), member(ra.id)])
  const form = await ga.upload('양식 시안.txt', text(), theirs.id)
  await na.people(theirs, [], 403)
  await patch(ga.id, { status: 'departed', handoverId: leader.id })
  assert.deepEqual(await leader.content(draft), picture)
  assert.deepEqual(await na.content(form), text())
  assert.equal((await ra.shares()).find((one) => one.id === theirs.id).access, 'view')
  const taken = (await na.shares())[0]
  assert.equal(taken.access, 'manage')
  await ra.people(taken, [], 403)
  // Someone has to look after it, so the one who does can not step down.
  for (const less of [[], [member(na.id)], [member(ra.id, 'edit')]])
    assert.equal(await na.people(taken, less, 422), 'DRIVE_SHARE_SELF')
  await na.people(taken, [member(na.id, 'edit')])
  await ra.content(form, 404)
  assert.equal(await leader.people(folder, [member(ga.id)], 422), 'INVALID_INPUT')

  // Suspended: the one who may edit looks after the folder and deletes it. Back again: only the maker may empty it.
  const back = {
    status: 'active',
    teamIds: [],
    roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
  }
  const lent = await ra.share('맡긴 자료', [member(na.id, 'edit')])
  const lentFile = await ra.upload('맡긴 시안.txt', text(), lent.id)
  await patch(ra.id, { status: 'suspended' })
  await na.trash((await na.shares()).find((one) => one.id === lent.id))
  assert.equal((await na.trashed())[0].access, 'manage')
  await patch(ra.id, back)
  await signIn(ra)
  assert.equal((await na.trashed())[0].access, 'edit')
  await na.empty()
  assert.deepEqual(
    (await ra.trashed()).map((one) => [one.id, one.access]),
    [[lent.id, 'manage']],
  )
  assert.equal((await ra.restore(lent)).id, lent.id)
  await ra.content(lentFile)
  // Taken off the folder after deleting something: the maker still finds it.
  await na.trash((await na.get('/drive/items?folderId=' + lent.id)).items[0])
  await ra.people(
    (await ra.shares()).find((one) => one.id === lent.id),
    [],
  )
  assert.deepEqual(await na.trashed(), [])
  await na.restore(lentFile, 404)
  await na.empty()
  // With nobody who could restore it, it is kept past the 30 days.
  const past = (id) =>
    fixture(origin, (db) =>
      db.query("UPDATE drive_items SET trashed_at=now()-interval '31 days' WHERE trash_id=$1", [id]),
    )
  await past(lentFile.id)
  await patch(ra.id, { status: 'suspended' })
  cleanDrives()
  await patch(ra.id, back)
  await signIn(ra)
  assert.equal((await ra.restore(lentFile)).parentId, lent.id)

  // Folders go 100 deep, however they get there.
  let end = (await ra.folder('깊은 폴더')).id
  await fixture(origin, (db) =>
    db.query(
      `WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i+1 FROM n WHERE i<99)
       INSERT INTO drive_items(tenant_id,id,space,owner_id,parent_id,kind,name,created_by)
       SELECT d.tenant_id,d.id||'-'||i,d.space,d.owner_id,CASE i WHEN 2 THEN d.id ELSE d.id||'-'||(i-1) END,'folder','폴더',d.created_by
       FROM drive_items d,n WHERE d.id=$1`,
      [end],
    ),
  )
  end += '-99'
  const pair = await ra.folder('둘')
  const pairInside = await ra.folder('안', pair.id)
  assert.equal(await ra.move(pair, end, 422), 'DRIVE_DEPTH')
  const last = await ra.move(pairInside, end)
  assert.equal(await ra.folder('101단계', last.id, 422), 'DRIVE_DEPTH')
  await ra.upload('가장 깊은 파일.txt', text(), last.id)
  // Its place moved down meanwhile, so it comes back at the top.
  await ra.trash(last)
  const again = await ra.folder('다시', end)
  await ra.trash(again)
  await ra.move(pair, end)
  await fixture(origin, (db) =>
    db.query('UPDATE drive_items SET parent_id=$2 WHERE id=$1', [again.id, pair.id]),
  )
  assert.equal((await ra.restore(again)).parentId, null)

  // Emptying the trash after deleting a shared folder removes everything that was in it.
  const { tenant } = await fixture(
    origin,
    async (db) => (await db.query('SELECT tenant_id AS tenant FROM members WHERE id=$1', [na.id])).rows[0],
  )
  const stored = (id) => existsSync(join(localDirectory('test'), 'assets', tenant, id))
  await da.trash(await da.upload('따로 버림.txt', text(), folder.id))
  await leader.trash(folder)
  await leader.empty()
  for (let n = 0; n < 40 && stored(draft.id); n++) await pause(50)
  assert.ok(!stored(draft.id) && stored(form.id) && stored(deep.id))
  assert.deepEqual(await da.trashed(), [])

  await shareOwnTest(origin, keys, outsider)

  // For the recovery rehearsal.
  const min = api(origin)
  await min.login('min', keys.min, 'sand')
  await driveCalls(min).share('복구 확인', [{ kind: 'everyone', id: null, role: 'view' }])
}
export async function driveShareScreens(browser, origin, keys) {
  const {
    leader: me,
    people: [sol, yun],
  } = await driveCompany(origin, keys, [
    ['sol', '박솔', true],
    ['yun', '이윤서', false],
  ])
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const main = page.locator('main.drive')
  const dialog = page.getByRole('dialog')
  const places = page.getByRole('navigation', { name: '드라이브' })
  const row = (name) =>
    main
      .locator('.drive-body')
      .getByRole('listitem')
      .filter({ has: page.getByText(name, { exact: true }) })
  const menuOf = async (name) => {
    await button(name + ' 메뉴', main).click()
    return page.getByRole('menuitem')
  }
  try {
    await loginPage(page, origin, { [me.email]: me.password }, me.email)
    await button('드라이브').click()
    await button('공유 폴더', places).click()
    await expect(main.getByText('공유 폴더가 없어요')).toBeVisible()
    await button('공유 폴더 만들기', main).click()
    await dialog.getByLabel('폴더 이름').fill('디자인 자료')
    await button(/^함께 쓰는 사람/, dialog).click()
    const list = page.getByRole('group', { name: '함께 쓰는 사람', exact: true })
    await expect(list.getByRole('checkbox', { name: /김하늘/ })).toHaveCount(0)
    await list.getByRole('searchbox', { name: '팀·이름 검색' }).fill('디자인팀')
    await list.getByRole('checkbox', { name: /^디자인팀/ }).check()
    await list.getByRole('searchbox').fill('이윤서')
    await list.getByRole('checkbox', { name: /이윤서/ }).check()
    await page.keyboard.press('Escape')
    // Someone new may only look until told otherwise.
    await expect(button('디자인팀 권한 보기', dialog)).toBeVisible()
    await button('디자인팀 권한 보기', dialog).click()
    await page.getByRole('menuitemradio', { name: '편집' }).click()
    await expect(button('디자인팀 권한 편집', dialog)).toBeVisible()
    await button('만들기', dialog).click()
    // It opens right away, so the first file goes there.
    await expect(main.getByRole('heading', { level: 1 })).toContainText('디자인 자료')
    await expect(button('함께 쓰는 사람 3명', main)).toBeVisible()
    await page
      .locator('main.drive input[type=file]')
      .setInputFiles({ name: '공개.txt', mimeType: 'text/plain', buffer: text() })
    await expect(row('공개.txt')).toContainText('김하늘')
    const [folder] = await yun.shares()
    assert.deepEqual(folder.sharedWith, [team((await me.get('/teams')).items[0].id, 'edit'), member(yun.id)])

    // Who will see it is said before moving.
    await button('내 드라이브', places).click()
    await page
      .locator('main.drive input[type=file]')
      .setInputFiles({ name: '초안.txt', mimeType: 'text/plain', buffer: text() })
    await expect(row('초안.txt')).toBeVisible()
    await (await menuOf('초안.txt')).filter({ hasText: '이동' }).click()
    await button('디자인 자료', dialog).click()
    await expect(dialog.getByRole('status')).toHaveText('공개 대상: 디자인팀, 이윤서')
    // Changed meanwhile: nothing moves, and the new people are shown.
    const now = await me.people(folder, [member(sol.id)])
    await button('이동', dialog).click()
    await expect(dialog.getByText('함께 쓰는 사람이 바뀌었어요. 확인하고 다시 옮겨 주세요.')).toBeVisible()
    await expect(dialog.getByRole('status')).toHaveText('공개 대상: 박솔')
    await button('이동', dialog).click()
    await expect(dialog).toHaveCount(0)
    await expect(row('초안.txt')).toHaveCount(0)

    // Somebody who is taken off sees it on the screen they have open.
    const guest = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
    const theirs = await guest.newPage()
    await loginPage(theirs, origin, { [sol.email]: sol.password }, sol.email)
    await theirs.getByRole('button', { name: '드라이브', exact: true }).click()
    await theirs.getByRole('button', { name: '공유 폴더', exact: true }).click()
    await theirs
      .getByRole('button', { name: /^디자인 자료/ })
      .first()
      .click()
    await expect(theirs.getByText('초안.txt', { exact: true })).toBeVisible()

    // Taking someone off.
    await button('공유 폴더', places).click()
    await expect(row('디자인 자료')).toContainText('박솔')
    await expect(await menuOf('디자인 자료')).toHaveText(['이름 변경', '함께 쓰는 사람', '삭제'])
    await page.keyboard.press('Escape')
    await (await menuOf('디자인 자료')).filter({ hasText: '함께 쓰는 사람' }).click()
    await expect(dialog).toHaveAccessibleName('디자인 자료 공유')
    await button('박솔 권한 보기', dialog).click()
    await page.getByRole('menuitem', { name: '공유 해제' }).click()
    await button('저장', dialog).click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(await sol.shares(), [])
    await expect(theirs.getByText('초안.txt', { exact: true })).toHaveCount(0)
    await guest.close()
    const [open] = await me.shares()
    assert.notEqual(open.etag, now.etag)

    // A folder of my drive is shared from its own menu, with someone chosen first, and opens right away.
    const plan = await me.folder('행사 준비')
    await me.upload('일정표.txt', text(), plan.id)
    await button('내 드라이브', places).click()
    await row('행사 준비').getByRole('button').first().click()
    await expect(row('일정표.txt')).toBeVisible()
    await button('내 드라이브', places).click()
    await (await menuOf('행사 준비')).filter({ hasText: /^공유$/ }).click()
    await expect(dialog).toHaveAccessibleName('행사 준비 공유')
    await expect(button('공유', dialog)).toBeDisabled()
    await button(/^함께 쓰는 사람/, dialog).click()
    await list.getByRole('checkbox', { name: /박솔/ }).check()
    await page.keyboard.press('Escape')
    await expect(button('박솔 권한 보기', dialog)).toBeVisible()
    await button('공유', dialog).click()
    await expect(page.locator('.mg-toast').last()).toHaveText('폴더를 공유했어요.')
    await expect(main.getByRole('heading', { level: 1 })).toContainText('행사 준비')
    await expect(row('일정표.txt')).toBeVisible()
    assert.deepEqual(
      (await sol.shares()).map((one) => [one.id, one.access]),
      [[plan.id, 'view']],
    )
    // Back to when it was still mine: it is shown where it is now.
    await page.goBack()
    await expect(button('내 드라이브', places)).toHaveAttribute('aria-current', 'page')
    await page.goBack()
    await expect(row('일정표.txt')).toBeVisible()
    await expect(button('공유 폴더', places)).toHaveAttribute('aria-current', 'page')
    await expect(button('공유 폴더', main.locator('.drive-bar'))).toBeVisible()
    await me.trash((await me.shares()).find((one) => one.id === plan.id))

    // The one who may only look gets nothing to change with.
    await me.people(open, [member(yun.id)])
    const other = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    other.setDefaultTimeout(10000)
    await loginPage(other, origin, { [yun.email]: yun.password }, yun.email)
    await button('더보기', other).click()
    await button('드라이브', other.getByRole('dialog')).click()
    const phone = other.locator('main.drive')
    await button('공유 폴더', phone).click()
    await phone.getByRole('listitem').getByRole('button').first().click()
    await expect(phone.getByText('초안.txt')).toBeVisible()
    await expect(button('올리기', phone)).toHaveCount(0)
    await expect(button('새 폴더', phone)).toHaveCount(0)
    await button('초안.txt 메뉴', phone).click()
    await expect(other.getByRole('dialog').getByRole('button')).toHaveText(['내려받기'])
    await other.keyboard.press('Escape')
    await button('함께 쓰는 사람 2명', phone).click()
    await expect(button('저장', other.getByRole('dialog'))).toHaveCount(0)
    // The maker's access cannot change, so they stand above the list instead of leaving a gap in it.
    await expect(other.getByRole('dialog').getByText('만든 사람', { exact: true })).toBeVisible()
    await expect(other.getByRole('dialog').getByRole('listitem')).toHaveCount(1)
    await other.context().close()
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}
/** What somebody has open goes away in every way a folder can stop being theirs. */
export async function driveSharingEnds(browser, origin, keys) {
  const { leader, people, team } = await driveCompany(origin, keys, [['ga', '박솔', true]])
  const [reader] = people
  const top = await leader.post('/admin/teams', { name: '본부' })
  const under = (parentId) => async () => {
    const now = (await leader.get('/teams')).items.find(({ id }) => id === team.id)
    await leader.patch('/admin/teams/' + team.id, { parentId }, now.etag)
  }
  const grant = (id) => [{ kind: 'team', id, role: 'view' }]
  const folder = await leader.share('함께 보는 폴더', grant(team.id))
  const [moved, deleted] = [
    await leader.upload('옮길 파일.txt', text(), folder.id),
    await leader.upload('지울 파일.txt', text(), folder.id),
  ]
  await under(top.id)()
  const above = await leader.share('본부 폴더', grant(top.id))
  await leader.upload('본부 자료.txt', text(), above.id)
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  try {
    const page = await context.newPage()
    await loginPage(page, origin, { [reader.email]: reader.password }, reader.email)
    const button = (name) => page.getByRole('button', { name }).first()
    const shown = (name) => page.getByText(name, { exact: true })
    await button('드라이브').click()
    await button('공유 폴더').click()
    await button(/^함께 보는 폴더/).click()
    for (const [name, end] of [
      ['옮길 파일.txt', () => leader.move(moved, null)],
      ['지울 파일.txt', () => leader.trash(deleted)],
    ]) {
      await expect(shown(name)).toBeVisible()
      await end()
      await expect(shown(name)).toHaveCount(0)
    }
    await button('공유 폴더').click()
    await button(/^본부 폴더/).click()
    await expect(shown('본부 자료.txt')).toBeVisible()
    await under(null)()
    await expect(shown('본부 자료.txt')).toHaveCount(0)
    await expect(page.getByText('항목을 찾을 수 없거나 열람할 수 없어요.')).toBeVisible()
  } finally {
    await context.close()
  }
}

export async function driveScreens(browser, origin, keys) {
  const { leader: me } = await driveCompany(origin, keys, [])
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const main = page.locator('main.drive')
  const dialog = page.getByRole('dialog')
  const toast = page.locator('.mg-toast').last()
  const box = page.getByRole('region', { name: '올리기' })
  const row = (name) =>
    main
      .locator('.drive-body')
      .getByRole('listitem')
      .filter({ has: page.getByText(name, { exact: true }) })
  const menu = async (name, action) => {
    await button(name + ' 메뉴', main).click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
  }
  const add = (...files) =>
    page
      .locator('main.drive input[type=file]')
      .setInputFiles(files.map(([name, buffer]) => ({ name, mimeType: 'application/octet-stream', buffer })))
  try {
    await loginPage(page, origin, { [me.email]: me.password }, me.email)
    await button('드라이브').click()
    await expect(main.getByText('파일이 없어요')).toBeVisible()
    // A name macOS sends in split letters counts as it reads.
    const korean = '값'.repeat(100) + '.txt'
    await add([korean.normalize('NFD'), text()])
    await expect(row(korean)).toBeVisible()
    await menu(korean, '삭제')
    await expect(row(korean)).toHaveCount(0)
    await me.empty()
    await button('닫기', box).click()

    // A lost connection can be tried again, a program can not, and a running upload can be stopped.
    let lost = true
    const keysSent = []
    await page.route('**/v1/drive/files', async (route) => {
      const body = route.request().postDataBuffer()?.toString() ?? ''
      if (body.includes('느린.bin')) return
      if (body.includes('영상.mp4')) {
        keysSent.push(route.request().headers()['idempotency-key'])
        if (lost) return route.abort()
      }
      await route.continue()
    })
    await add(
      ['회의록.pdf', text()],
      ['영상.mp4', text()],
      ['설치.txt', program()],
      ['느린.bin', Buffer.alloc(300000)],
      ['다음.txt', text()],
    )
    await expect(box.getByRole('status')).toHaveText('파일 5개 올리는 중')
    await expect(box.getByRole('alert')).toHaveText(['연결이 끊겼어요', '실행 파일은 올릴 수 없어요'])
    await expect(box.getByRole('progressbar', { name: '느린.bin' })).toBeVisible()
    await expect(row('회의록.pdf')).toBeVisible()
    // It goes on while another menu is open.
    await button('홈').click()
    await button('드라이브').click()
    await button('느린.bin 올리기 취소', box).click()
    await expect(row('다음.txt')).toBeVisible()
    await button('설치.txt 지우기', box).click()
    lost = false
    await button('영상.mp4 다시 시도', box).click()
    await expect(row('영상.mp4')).toBeVisible()
    await expect(box.getByRole('status')).toHaveText('파일 3개 완료')
    assert.equal(new Set(keysSent).size, 1)
    await button('닫기', box).click()
    await expect(box).toHaveCount(0)
    await add(['회의록.pdf', text('둘째')])
    await expect(row('회의록 (1).pdf')).toBeVisible()
    await button('닫기', box).click()

    // Folder, rename, move.
    await button('새 폴더', main).click()
    await expect(dialog.getByLabel('폴더 이름')).toBeFocused()
    await button('만들기', dialog).click()
    await expect(dialog.getByText('폴더 이름을 입력해 주세요.')).toBeVisible()
    await dialog.getByLabel('폴더 이름').fill('자료')
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await menu('회의록 (1).pdf', '이름 변경')
    await dialog.getByLabel('파일 이름').fill('회의록.pdf')
    await button('저장', dialog).click()
    await expect(dialog.getByText('같은 이름이 있어요. 다른 이름을 입력해 주세요.')).toBeVisible()
    await dialog.getByLabel('파일 이름').fill('결정.pdf')
    await button('저장', dialog).click()
    await expect(dialog).toHaveCount(0)
    await menu('결정.pdf', '이동')
    await expect(button('이동', dialog)).toBeDisabled()
    await button('자료', dialog).click()
    await button('이동', dialog).click()
    await expect(row('결정.pdf')).toHaveCount(0)
    await button('자료', main).click()
    await expect(main.getByRole('heading', { level: 1 })).toContainText('자료')
    const downloading = page.waitForEvent('download')
    await button('결정.pdf', main).click()
    assert.equal((await downloading).suggestedFilename(), '결정.pdf')

    // Deleting can be taken back at once, or from the trash.
    await menu('결정.pdf', '삭제')
    await button('되돌리기', toast).click()
    await expect(row('결정.pdf')).toBeVisible()
    await menu('결정.pdf', '삭제')
    await expect(row('결정.pdf')).toHaveCount(0)
    const places = page.getByRole('navigation', { name: '드라이브' })
    await button('휴지통', places).click()
    await expect(row('결정.pdf')).toContainText('자료')
    await button('결정.pdf 복원', main).click()
    await expect(main.getByText('휴지통이 비어 있어요')).toBeVisible()
    await expect(button('비우기', main)).toBeDisabled()
    await button('내 드라이브', places).click()
    await menu('다음.txt', '삭제')
    await expect(row('다음.txt')).toHaveCount(0)
    await button('휴지통', places).click()
    await button('비우기', main).click()
    await button('비우기', dialog).click()
    await expect(main.getByText('휴지통이 비어 있어요')).toBeVisible()
    await button('내 드라이브', places).click()

    // Search covers every folder.
    await main.getByRole('searchbox', { name: '파일 이름 검색' }).click()
    await main.getByRole('searchbox', { name: '파일 이름 검색' }).fill('결정')
    await expect(main.getByRole('status')).toHaveText('1건')
    await expect(row('결정.pdf')).toContainText('자료')
    await page.keyboard.press('Escape')
    await expect(row('영상.mp4')).toBeVisible()

    // Back returns through the folders, then to the menu before. Up does not add a step.
    const title = (name) =>
      expect(main.locator('.drive-bar h1 > span').last()).toHaveText(name, { timeout: 10000 })
    const shelf = (await me.get('/drive/items?limit=100')).items.find((one) => one.name === '자료')
    const below = await me.folder('하위', shelf.id)
    await me.folder('더 하위', below.id)
    await button('홈').click()
    await button('드라이브').click()
    await title('내 드라이브')
    for (const name of ['자료', '하위', '더 하위']) {
      await button(name, main).click()
      await title(name)
    }
    await page.goBack()
    await title('하위')
    await page.goBack()
    await title('자료')
    await page.goForward()
    await title('하위')
    await button('자료', main).click()
    await title('자료')
    await page.goBack()
    await title('내 드라이브')
    await page.goBack()
    await expect(main).toHaveCount(0)
    await page.goForward()
    await title('내 드라이브')

    // The chosen view is remembered on this device.
    await button('카드', main).click()
    await page.reload()
    await button('드라이브').click()
    await expect(main.locator('.drive-cards')).toBeVisible()
    await button('목록', main).click()

    // The same on a phone, with a sheet for the menu.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(places).toBeHidden()
    await button('영상.mp4 메뉴', main).click()
    await button('삭제', dialog).click()
    await expect(row('영상.mp4')).toHaveCount(0)
    await row('자료').getByRole('button').first().click()
    await button('상위 폴더', main).click()
    await expect(row('회의록.pdf')).toBeVisible()
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}
/** Runs the hourly cleanup at once, as the restricted database role the app uses. */
function cleanDrives() {
  execFileSync(
    process.execPath,
    [
      '-e',
      `const pool = new (require('pg').Pool)(require('./dist/config.js').runtimeDb())
       require('./dist/drive-trash.js').cleanDrives(pool).then(() => pool.end())`,
    ],
    { cwd: 'apps/server', env: { ...process.env, MINGLE_INSTANCE: 'test' }, stdio: 'inherit' },
  )
}
