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
