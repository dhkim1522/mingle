import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { PNG } from 'pngjs'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'
import { activateIssuedAccount } from './password-links.mjs'

const png = (width, height, color = [124, 92, 255]) => {
  const image = new PNG({ width, height })
  for (let i = 0; i < width * height; i++) image.data.set([...color, 255], i * 4)
  return PNG.sync.write(image)
}
// 1×1 lossless WebP: parsed as WebP, then refused for its size.
const tinyWebp = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64')
const form = (bytes, name, type) => {
  const body = new FormData()
  body.append('file', new Blob([bytes], { type }), name)
  return body
}

// Two separate companies: the logo must stay inside the company that set it.
export async function companyLogo(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  async function company(label) {
    const name = label + ' ' + randomUUID().slice(0, 8)
    const created = await operator.post('/platform/tenants', {
      slug: 'qa-' + randomUUID().slice(0, 8),
      username: 'leader',
      displayName: '회사 관리자',
      name,
      theme: 'ocean',
      timeZone: 'Asia/Seoul',
      password: keys.owner,
      reason: '회사 로고 확인',
    })
    return { name, leader: created.issued.accounts[0] }
  }
  async function activate(account) {
    const client = api(origin)
    const newPassword = randomUUID()
    await activateIssuedAccount(origin, client, account, newPassword)
    await client.post('/auth/sessions', { membershipId: account.id })
    return { client, newPassword }
  }
  const home = await company('로고 검증')
  const other = await company('다른 회사')
  const { client: admin, newPassword } = await activate(home.leader)
  const { client: outsider } = await activate(other.leader)
  const {
    accounts: [staff],
  } = await admin.post('/admin/accounts', {
    accounts: [
      {
        username: 'staff',
        personalEmail: 'staff@example.com',
        displayName: '일반 구성원',
        teamIds: [],
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
      },
    ],
  })
  const { client: member } = await activate(staff)
  const put = (client, body, etag, status, extra = {}) =>
    client.request('PUT', '/admin/settings/logo', body, status, etag ? { 'If-Match': etag, ...extra } : extra)

  let settings = await admin.get('/admin/settings')
  assert.equal(settings.logo, undefined)
  const logo = png(120, 120)
  // Validation happens before anything is stored.
  assert.equal(await put(admin, form(logo, 'logo.png', 'image/png'), undefined, 428), 'PRECONDITION_REQUIRED')
  assert.equal(await put(member, form(logo, 'logo.png', 'image/png'), settings.etag, 403), 'FORBIDDEN')
  assert.equal(
    await put(
      admin,
      form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'logo.svg', 'image/svg+xml'),
      settings.etag,
      422,
    ),
    'LOGO_FORMAT',
  )
  assert.equal(
    await put(admin, form(Buffer.from('not an image'), 'logo.png', 'image/png'), settings.etag, 422),
    'LOGO_FORMAT',
  )
  assert.equal(
    await put(admin, form(png(8, 8), 'small.png', 'image/png'), settings.etag, 422),
    'LOGO_DIMENSIONS',
  )
  assert.equal(
    await put(admin, form(tinyWebp, 'tiny.webp', 'image/webp'), settings.etag, 422),
    'LOGO_DIMENSIONS',
  )
  assert.equal(
    await put(admin, form(Buffer.alloc(1048577, 1), 'large.png', 'image/png'), settings.etag, 413),
    'LOGO_SIZE',
  )
  assert.deepEqual(await admin.get('/admin/settings'), settings)

  const key = { 'Idempotency-Key': randomUUID() }
  const saved = await put(admin, form(logo, 'logo.png', 'image/png'), settings.etag, 200, key)
  assert.deepEqual(saved.logo && { ...saved.logo, id: 'x' }, {
    id: 'x',
    mediaType: 'image/png',
    width: 120,
    height: 120,
  })
  assert.equal(saved.version, settings.version + 1)
  // A damaged pixel stream still has the correct magic bytes, IHDR and IEND.
  const broken = Buffer.from(logo)
  broken[broken.indexOf('IDAT') + 4] ^= 0xff
  assert.equal(await put(admin, form(broken, 'broken.png', 'image/png'), saved.etag, 422), 'LOGO_FORMAT')
  assert.equal(await put(admin, form(logo, 'fake.jpg', 'image/jpeg'), saved.etag, 422), 'LOGO_FORMAT')
  assert.deepEqual(await admin.get('/admin/settings'), saved)
  // A retried request returns the same result without storing the logo twice.
  assert.deepEqual(await put(admin, form(logo, 'logo.png', 'image/png'), settings.etag, 200, key), saved)
  assert.equal(await put(admin, form(logo, 'logo.png', 'image/png'), settings.etag, 412), 'VERSION_CONFLICT')
  settings = saved

  // Every active member of the company can show it. Other companies cannot read it.
  assert.deepEqual(await member.get('/company/logo/' + saved.logo.id), logo)
  assert.deepEqual((await member.get('/me')).logo, saved.logo)
  assert.equal(await outsider.get('/company/logo/' + saved.logo.id, 404), 'NOT_FOUND')
  assert.equal((await outsider.get('/me')).logo, undefined)
  const history = await admin.get('/admin/change-history?category=logo')
  assert.deepEqual(
    history.items.map((item) => item.action),
    ['updated'],
  )

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  try {
    await loginPage(page, origin, { [home.leader.email]: newPassword }, home.leader.email, '/admin')
    const alt = home.name + ' 로고'
    await expect(page.locator('.mg-management-scope').getByRole('img', { name: alt })).toBeVisible()
    await page.getByRole('button', { name: '테마·시간대' }).click()
    const card = page.locator('.ma-logo')
    await expect(card.getByRole('img', { name: alt })).toBeVisible()
    await expect(card).toContainText('PNG · 120×120px')
    // Replace through the card, then remove it and fall back to the company icon.
    await card.locator('input[type=file]').setInputFiles({
      name: 'next.png',
      mimeType: 'image/png',
      buffer: png(240, 120, [40, 160, 120]),
    })
    const dialog = page.getByRole('dialog')
    await expect(dialog).toHaveAccessibleName('회사 로고 확인')
    await expect(dialog.getByRole('img', { name: /미리보기/ })).toBeVisible()
    assert.equal((await admin.get('/admin/settings')).logo.id, saved.logo.id)
    await dialog.getByRole('button', { name: '등록', exact: true }).click()
    await expect(page.locator('.mg-toast')).toHaveText('회사 로고를 변경했어요.')
    await expect(card).toContainText('PNG · 240×120px')
    await card.locator('input[type=file]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('logo'),
    })
    await expect(card.getByRole('alert')).toContainText('PNG·JPG·WEBP 이미지만')
    // The workspace shows it beside the company name on mobile and in the rail on PC.
    await page.goto(origin + '/app')
    await expect(page.locator('.msw-brand')).toContainText(home.name)
    const rail = page.locator('.msw-brand').getByRole('img', { name: alt })
    await expect(rail).toBeVisible()
    // A wide logo keeps its own proportions.
    const { width, height } = await rail.boundingBox()
    assert.ok(Math.abs(width / height - 2) < 0.1, `logo ${width}×${height}`)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.msw-mobile-bar').getByRole('img', { name: alt })).toBeVisible()
    await expect(page.locator('.msw-mobile-bar')).toContainText(home.name)
    const offline = await context.newPage()
    try {
      await offline.route('**/company/logo/*', (route) => route.fulfill({ status: 503 }))
      await Promise.all([offline.waitForResponse('**/company/logo/*'), offline.goto(origin + '/app')])
      await expect(offline.locator('.msw-brand img[width="31"]')).toBeVisible()
      await offline.setViewportSize({ width: 390, height: 844 })
      await expect(offline.locator('.msw-mobile-bar')).toContainText(home.name)
      await expect(
        offline.locator('.msw-mobile-bar strong svg, .msw-mobile-bar .mg-company-logo'),
      ).toHaveCount(0)
    } finally {
      await offline.close()
    }
    await page.goto(origin + '/admin')
    await expect(page.locator('.mg-management-brand').getByRole('img', { name: alt })).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: '테마·시간대' }).click()
    await card.getByRole('button', { name: '삭제', exact: true }).click()
    await expect(dialog).toHaveAccessibleName('회사 로고를 삭제할까요?')
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(card).toContainText('PNG · 240×120px')
    await card.getByRole('button', { name: '삭제', exact: true }).click()
    await dialog.getByRole('button', { name: '삭제', exact: true }).click()
    await expect(page.locator('.mg-toast', { hasText: '회사 로고를 삭제했어요.' })).toBeVisible()
    await expect(card.getByRole('button', { name: '로고 등록' })).toBeVisible()
    await expect(page.locator('.mg-management-scope .mg-company-logo')).toHaveCount(0)
  } finally {
    await context.close()
  }
  const removed = await admin.get('/admin/settings')
  assert.equal(removed.logo, undefined)
  assert.equal(await member.get('/company/logo/' + saved.logo.id, 404), 'NOT_FOUND')
  assert.equal(
    await admin.request('DELETE', '/admin/settings/logo', undefined, 404, { 'If-Match': removed.etag }),
    'NOT_FOUND',
  )
  assert.deepEqual(
    (await admin.get('/admin/change-history?category=logo')).items.map((item) => item.action),
    ['revoked', 'updated', 'updated'],
  )
}
