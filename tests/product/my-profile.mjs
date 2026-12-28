import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { expect } from '@playwright/test'
import { PNG } from 'pngjs'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'

const sharp = createRequire(new URL('../../apps/server/package.json', import.meta.url))('sharp')
const red = [200, 40, 40]
const green = [40, 160, 120]
// The left half red, the right half green.
const halves = (width, height) => {
  const image = new PNG({ width, height })
  for (let i = 0; i < width * height; i++)
    image.data.set([...(i % width < width / 2 ? red : green), 255], i * 4)
  return PNG.sync.write(image)
}
const form = (bytes, name = 'photo.png', type = 'image/png') => {
  const body = new FormData()
  body.append('file', new Blob([bytes], { type }), name)
  return body
}
const near = (actual, expected) =>
  assert.ok(
    expected.every((n, i) => Math.abs(actual[i] - n) < 24),
    `${actual} is not close to ${expected}`,
  )
async function pixels(bytes) {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { info, at: (x, y) => [...data.subarray((y * info.width + x) * 3).subarray(0, 3)] }
}

// Only the member sets a photo or phone number. Admins may take a photo down. Nobody else in another company sees it.
export async function myProfile(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '프로필')
  const other = await freshCompany(origin, operator, keys.owner, '다른 프로필')
  const team = await admin.post('/admin/teams', { name: '디자인팀' })
  const garam = await admin.colleague('ga', '가람', [team.id])
  const narae = await admin.colleague('na', '나래', [team.id])
  const outsider = await other.colleague('ga', '가람', [])

  // Refused files store nothing.
  const put = (client, body, status = 200, headers = {}) =>
    client.request('PUT', '/me/photo', body, status, headers)
  assert.equal(await put(garam, form(Buffer.from('not an image')), 422), 'LOGO_FORMAT')
  assert.equal(await put(garam, form(halves(120, 120), 'fake.jpg', 'image/jpeg'), 422), 'LOGO_FORMAT')
  assert.equal(await put(garam, form(halves(8, 8)), 422), 'LOGO_DIMENSIONS')
  assert.equal(await garam.request('DELETE', '/me/photo', undefined, 404), 'NOT_FOUND')
  assert.equal((await garam.get('/members/' + garam.id)).photoId, undefined)

  // The stored copy is small and carries nothing the camera wrote.
  const original = await sharp(halves(900, 600))
    .jpeg()
    .withExif({ IFD0: { Copyright: 'secret-place' } })
    .toBuffer()
  assert.ok(original.includes('secret-place'))
  const key = { 'Idempotency-Key': randomUUID() }
  const saved = await put(garam, form(original, 'photo.jpg', 'image/jpeg'), 200, key)
  assert.equal(saved.id, garam.id)
  assert.deepEqual(await put(garam, form(original, 'photo.jpg', 'image/jpeg'), 200, key), saved)
  const seen = (await narae.get('/members')).items.find((m) => m.id === garam.id)
  assert.equal(seen.photoId, saved.photoId)
  const stored = await narae.get('/member-photos/' + saved.photoId)
  assert.ok(!stored.includes('secret-place'))
  const meta = await sharp(stored).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height, meta.exif], ['webp', 320, 320, undefined])
  assert.equal(await outsider.get('/member-photos/' + saved.photoId, 404), 'NOT_FOUND')
  assert.equal(await other.get('/member-photos/' + saved.photoId, 404), 'NOT_FOUND')
  assert.equal(await other.request('DELETE', `/admin/members/${garam.id}/photo`, undefined, 404), 'NOT_FOUND')
  assert.equal(await narae.request('DELETE', `/admin/members/${garam.id}/photo`, undefined, 403), 'FORBIDDEN')
  // A replaced photo is gone at once.
  const next = await put(garam, form(halves(120, 120)))
  assert.notEqual(next.photoId, saved.photoId)
  assert.equal(await narae.get('/member-photos/' + saved.photoId, 404), 'NOT_FOUND')

  // A phone number: my other sign-ins stay, and an admin form opened before it cannot put the old one back.
  const second = api(origin)
  await second.post('/auth/login', { email: garam.email, password: garam.password }, 200)
  await second.post('/auth/sessions', { membershipId: garam.id })
  const before = await admin.get('/admin/members/' + garam.id)
  const phone = (workPhone, status = 200) => garam.request('PUT', '/me/phone', { workPhone }, status)
  assert.equal((await phone(' 02-555-0101 ')).workPhone, '02-555-0101')
  await phone('   ', [400, 422])
  await second.get('/me')
  const patch = (etag, status) =>
    admin.request('PATCH', '/admin/members/' + garam.id, { contact: before.contact ?? {} }, status, {
      'If-Match': etag,
    })
  assert.equal(await patch(before.etag, 412), 'VERSION_CONFLICT')
  const after = await admin.get('/admin/members/' + garam.id)
  assert.equal(after.contact.workPhone, '02-555-0101')
  assert.deepEqual({ ...after.contact, workPhone: undefined }, { ...before.contact, workPhone: undefined })
  assert.equal(after.version, before.version)
  assert.equal((await phone(null)).workPhone, undefined)
  await phone('02-555-0101')

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const watcher = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  watcher.setDefaultTimeout(10000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const dialog = page.getByRole('dialog')
  const toast = page.locator('.mg-toast').last()
  try {
    await admin.request('DELETE', `/admin/members/${garam.id}/photo`)
    await loginPage(page, origin, { [garam.email]: garam.password }, garam.email)
    await loginPage(watcher, origin, { [narae.email]: narae.password }, narae.email)
    await button('주소록', watcher).click()
    const row = watcher.locator('.msw-people button, .msw-directory button').filter({ hasText: '가람' })
    await expect(row.locator('.mg-avatar')).toHaveText('가람')
    await expect(row.locator('.mg-avatar img')).toHaveCount(0)

    // Without a photo, the picture itself opens the file chooser.
    await button(/^내 프로필/).click()
    await expect(dialog).toHaveAccessibleName('내 프로필')
    await expect(dialog.getByRole('link')).toHaveCount(0)
    const chooser = page.waitForEvent('filechooser')
    await button('프로필 사진 등록 · 가람', dialog).click()
    await (await chooser).setFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(10485761) })
    await expect(dialog.getByRole('alert')).toHaveText('10MB 이하의 이미지를 선택해 주세요.')
    const file = dialog.locator('input[type=file]')
    const wide = { name: 'wide.png', mimeType: 'image/png', buffer: halves(800, 400) }
    await file.setInputFiles(wide)
    await expect(dialog).toHaveAccessibleName('사진 등록')
    // Escape goes one step back, not out of the window.
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveAccessibleName('내 프로필')
    await expect(button('프로필 사진 등록 · 가람', dialog)).toBeFocused()

    const photoOf = async () => {
      const { photoId } = await garam.get('/members/' + garam.id)
      return pixels(await garam.get('/member-photos/' + photoId))
    }
    // Untouched, the middle square is kept and nothing is left empty.
    await file.setInputFiles(wide)
    await button('저장', dialog).click()
    await expect(toast).toHaveText('프로필 사진을 변경했어요.')
    await expect(dialog).toHaveAccessibleName('내 프로필')
    await expect(dialog.locator('.msw-photo img')).toBeVisible()
    await expect(button('프로필 사진 변경 · 가람', dialog)).toBeFocused()
    let image = await photoOf()
    near(image.at(8, 8), red)
    near(image.at(311, 311), green)
    // It reaches my menu and a colleague's open list without a reload.
    await expect(page.locator('.msw-self img')).toHaveCount(1)
    await expect(row.locator('.mg-avatar img')).toHaveCount(1)

    // Dragging far to the right stops at the edge of the picture.
    await button('프로필 사진 변경 · 가람', dialog).click()
    await expect(dialog).toHaveAccessibleName('사진 변경')
    await file.setInputFiles(wide)
    const stage = dialog.getByRole('application')
    const box = await stage.boundingBox()
    await page.mouse.move(box.x + 60, box.y + 100)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width + 300, box.y + 180, { steps: 4 })
    await page.mouse.up()
    await button('저장', dialog).click()
    await expect(dialog).toHaveAccessibleName('내 프로필')
    image = await photoOf()
    near(image.at(8, 160), red)
    near(image.at(311, 160), red)

    // The default image is previewed and changes nothing until it is saved.
    await button('프로필 사진 변경 · 가람', dialog).click()
    await button('기본 이미지 사용', dialog).click()
    await expect(dialog.locator('.msw-photo-now')).toHaveText('가람')
    await expect(button('기본 이미지 사용', dialog)).toBeDisabled()
    await button('취소', dialog).click()
    await expect(dialog.locator('.msw-photo img')).toBeVisible()
    await button('프로필 사진 변경 · 가람', dialog).click()
    await button('기본 이미지 사용', dialog).click()
    await button('저장', dialog).click()
    await expect(button('프로필 사진 등록 · 가람', dialog)).toBeVisible()
    await expect(row.locator('.mg-avatar img')).toHaveCount(0)
    assert.equal((await garam.get('/members/' + garam.id)).photoId, undefined)

    // The phone number is edited on its own line. Empty removes it.
    await button('연락처 변경', dialog).click()
    const field = dialog.getByLabel('연락처', { exact: true })
    await expect(field).toBeFocused()
    await field.fill('버릴 값')
    await field.press('Escape')
    await expect(button('연락처 변경', dialog)).toBeFocused()
    await expect(dialog).toContainText('02-555-0101')
    await button('연락처 변경', dialog).click()
    await field.fill('')
    await field.press('Enter')
    await expect(button('연락처 등록', dialog)).toBeVisible()
    // What was removed stays gone when a read from before the save arrives late and the next ones fail.
    const list = /\/v1\/members(\?|$)/
    let late
    const removed = Promise.withResolvers()
    await page.route(list, async (route) => {
      if (late) return route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' })
      const answered = Promise.withResolvers()
      late = answered.promise
      const response = await route.fetch()
      await removed.promise
      await route.fulfill({ response })
      answered.resolve()
    })
    await button('연락처 등록', dialog).click()
    await field.fill('02-555-0177')
    await field.press('Enter')
    await expect(dialog).toContainText('02-555-0177')
    await button('연락처 변경', dialog).click()
    await field.fill('')
    await field.press('Enter')
    await expect(button('연락처 등록', dialog)).toBeVisible()
    const refused = page.waitForResponse((response) => list.test(response.url()) && response.status() === 503)
    removed.resolve()
    await late
    await refused
    await expect(button('연락처 등록', dialog)).toBeVisible()
    await expect(dialog).not.toContainText('02-555-0177')
    await page.unroute(list)
    await button('연락처 등록', dialog).click()
    await field.fill('02-555-0199')
    await button('저장', dialog).click()
    await expect(dialog).toContainText('02-555-0199')
    await row.click()
    await expect(watcher.getByRole('dialog')).toContainText('02-555-0199')

    // An admin takes the photo down, and the change history keeps it.
    await put(garam, form(halves(120, 120)))
    await context.clearCookies()
    await loginPage(page, origin, { [admin.email]: admin.password }, admin.email, '/admin')
    await button('조직 관리').click()
    const line = page.locator('.ma-members > button').filter({ hasText: '가람' })
    await expect(line.locator('.mg-avatar img')).toBeVisible()
    await line.click()
    await button('프로필 사진 삭제', dialog).click()
    await button('프로필 사진 삭제', dialog).click()
    await expect(toast).toHaveText('프로필 사진을 삭제했어요.')
    await expect(line.locator('.mg-avatar img')).toHaveCount(0)
    await line.click()
    await expect(button('돌아가기', dialog)).toHaveCount(0)
    await expect(button('프로필 사진 삭제', dialog)).toHaveCount(0)
    await page.keyboard.press('Escape')
    const { items } = await admin.get('/admin/change-history?category=photo')
    assert.deepEqual(
      items.map((item) => item.action),
      ['deleted', 'deleted'],
    )

    // Outside the company settings, a list that could not be read again says so instead of staying as if it were new.
    const overview = '**/v1/admin/overview'
    await page.route(overview, (route) =>
      route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' }),
    )
    await button('관리 홈').click()
    await expect(button('다시 시도')).toBeVisible()
    await page.unroute(overview)
    await button('다시 시도').click()
    await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()
    await expect(button('다시 시도')).toHaveCount(0)

    // An editor opened while that read is under way keeps what was typed. The failure shows once it is closed.
    const asked = Promise.withResolvers()
    const answer = Promise.withResolvers()
    await page.route(overview, async (route) => {
      asked.resolve()
      await answer.promise
      await route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' })
    })
    await button('조직 관리').click()
    await asked.promise
    await button('계정 발급').click()
    const typed = dialog.getByRole('textbox').first()
    await typed.fill('작성 중')
    const failed = page.waitForResponse((r) => r.url().includes('/v1/admin/overview'))
    answer.resolve()
    await failed
    await page.waitForTimeout(500)
    await expect(typed).toHaveValue('작성 중')
    await page.keyboard.press('Escape')
    await button('나가기').click()
    await expect(button('다시 시도')).toBeVisible()
    await page.unroute(overview)
    await button('다시 시도').click()
    await expect(button('계정 발급')).toBeVisible()
  } finally {
    await context.close()
    await watcher.context().close()
  }

  // Leaving the company removes the photo.
  const last = await put(narae, form(halves(120, 120)))
  const member = await admin.get('/admin/members/' + narae.id)
  await admin.request('PATCH', '/admin/members/' + narae.id, { status: 'departed' }, 200, {
    'If-Match': member.etag,
  })
  assert.equal(await admin.get('/member-photos/' + last.photoId, 404), 'NOT_FOUND')
}
