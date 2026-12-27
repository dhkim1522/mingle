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

// The rest of the company settings: only the owner renames the company or connects its domain.
async function companyFacts({ page, admin, helper, outsider, home }) {
  const before = await admin.get('/admin/settings')
  assert.equal(before.name, home.name)
  const rename = (client, body, etag, status) =>
    client.request('PATCH', '/admin/settings', body, status, { 'If-Match': etag })
  // Another administrator changes the theme but not the name, and a refused name changes nothing.
  assert.equal(await rename(helper, { name: '다른 이름' }, before.etag, 403), 'OWNER_REQUIRED')
  assert.equal(
    await rename(helper, { name: '다른 이름', theme: 'forest' }, before.etag, 403),
    'OWNER_REQUIRED',
  )
  assert.deepEqual(await admin.get('/admin/settings'), before)
  const themed = await rename(helper, { name: home.name, theme: 'forest' }, before.etag, 200)
  assert.equal(themed.theme, 'forest')
  assert.equal(await rename(admin, { name: '   ' }, themed.etag, 422), 'INVALID_INPUT')

  const dialog = page.getByRole('dialog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const card = page.locator('.ma-card', { hasText: '회사 정보' })
  const events = []
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => events.push(JSON.parse(String(payload)).type)),
  )
  await page.reload()
  await button('회사 설정').click()
  await button('회사 이름 변경').click()
  const nameField = card.getByRole('textbox', { name: '회사 이름' })
  await expect(nameField).toBeFocused()
  await nameField.fill('버릴 이름')
  await nameField.press('Escape')
  await expect(button('회사 이름 변경')).toBeFocused()
  await expect(card).toContainText(home.name)
  await button('회사 이름 변경').click()
  await nameField.fill(' ')
  await button('저장', card).click()
  await expect(nameField).toHaveAttribute('aria-invalid', 'true')
  const renamed = home.name + ' 새'
  await nameField.fill(renamed)
  await button('저장', card).click()
  await expect(nameField).toHaveCount(0)
  // The page and the shell around it follow at once.
  await expect(card).toContainText(renamed)
  await expect(page.locator('.mg-management-company')).toContainText(renamed)
  assert.equal((await admin.get('/admin/settings')).name, renamed)
  assert.equal((await helper.get('/me')).membership.tenantName, renamed)
  assert.notEqual((await outsider.get('/me')).membership.tenantName, renamed)
  assert.equal((await admin.get('/admin/change-history?category=name')).items.length, 1)

  // Theme and time zone wait for 저장. Another administrator's change in between is kept.
  const look = page.locator('.ma-card', { hasText: '테마·시간대' })
  const swatch = (name) => look.getByRole('button', { name })
  await expect(button('저장', look)).toHaveCount(0)
  // The name is only shown. What is saved stays the standard one, as Tokyo below.
  await expect(look.getByLabel('시간대')).toHaveValue('Asia/Seoul')
  await expect(look.getByLabel('시간대').locator('option:checked')).toHaveText('서울 (한국 표준시)')
  await swatch('오션').click()
  await button('조직 관리').click()
  await expect(dialog).toHaveAccessibleName('저장하지 않고 나갈까요?')
  await button('계속 작성', dialog).click()
  await button('취소', look).click()
  await expect(look).toContainText('포레스트')
  await expect(button('저장', look)).toHaveCount(0)
  // The buttons are gone, so the keyboard continues from the theme in use.
  await expect(swatch('포레스트')).toBeFocused()
  await swatch('오션').click()
  const latest = await admin.get('/admin/settings')
  await rename(helper, { timeZone: 'Asia/Tokyo' }, latest.etag, 200)
  // Reading the newer values fails as well: what was chosen stays, and the next save reads them again.
  let failed = 0
  await page.route('**/v1/admin/overview', (route) => {
    failed++
    return route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' })
  })
  await button('저장', look).click()
  await expect(look.getByRole('alert')).toBeVisible()
  await expect.poll(() => failed).toBeGreaterThan(0)
  await expect(swatch('오션')).toHaveAttribute('aria-pressed', 'true')
  await page.unroute('**/v1/admin/overview')
  await button('저장', look).click()
  await expect(look.getByLabel('시간대')).toHaveValue('Asia/Tokyo')
  await button('저장', look).click()
  await expect(button('저장', look)).toHaveCount(0)
  await expect(swatch('오션')).toBeFocused()
  const applied = await admin.get('/admin/settings')
  assert.deepEqual([applied.theme, applied.timeZone], ['ocean', 'Asia/Tokyo'])
  await look.getByLabel('시간대').selectOption(home.timeZone ?? 'Asia/Seoul')
  await button('저장', look).click()
  await expect(button('저장', look)).toHaveCount(0)

  await button('도메인 연결').click()
  await expect(dialog).toHaveAccessibleName('회사 도메인 연결')
  const field = dialog.getByLabel('회사 보유 도메인')
  await field.fill('company.local')
  await button('인증 값 받기', dialog).click()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await field.fill('example.org')
  await button('인증 값 받기', dialog).click()
  await expect(dialog).toHaveAccessibleName('example.org 연결')
  const { txtValue } = await admin.get('/admin/overview')
  await expect(dialog).toContainText(txtValue)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await button('값 복사', dialog).click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), txtValue)
  // The record is not on the test domain, so the dialog stays with the reason.
  await page.route('**/admin/domain/verify', (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'DOMAIN_UNVERIFIED', status: 422, title: 'Unverified' }),
    }),
  )
  await button('인증 확인', dialog).click()
  await expect(dialog.getByRole('alert')).toContainText('DNS에서 확인 값을 찾지 못했어요.')
  await button('도메인 변경', dialog).click()
  await expect(dialog).toHaveAccessibleName('회사 도메인 연결')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByLabel('회사 보유 도메인').fill('example.net')
  // Setting DNS up takes a while. A background read waits for the dialog, so its failure cannot erase the draft.
  let reads = 0
  const failing = async (route) => {
    reads++
    await route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' })
  }
  await page.route('**/admin/overview', failing)
  events.length = 0
  await helper.post('/admin/teams', { name: '새 팀' }, 201)
  await expect.poll(() => events).toContain('organization.changed')
  await page.waitForTimeout(500)
  assert.equal(reads, 0)
  await expect(dialog.getByLabel('회사 보유 도메인')).toHaveValue('example.net')
  await page.unroute('**/admin/overview', failing)
  await button('인증 값 받기', dialog).click()
  await expect(dialog).toHaveAccessibleName('example.net 연결')
  await page.keyboard.press('Escape')
  await expect(card).toContainText('인증 대기')
  await button('이어서 연결').click()
  await expect(dialog).toHaveAccessibleName('example.net 연결')
  await page.keyboard.press('Escape')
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
  // An administrator is never issued in a batch, so each account is its own request.
  const issue = async (username, displayName, isAdmin) => {
    const roles = { admin: isAdmin, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
    const account = { username, personalEmail: username + '@example.com', displayName, teamIds: [], roles }
    return (await admin.post('/admin/accounts', { accounts: [account] })).accounts[0]
  }
  const staff = await issue('staff', '일반 구성원', false)
  const appointed = await issue('helper', '일반 관리자', true)
  const { client: member } = await activate(staff)
  const { client: helper, newPassword: helperPassword } = await activate(appointed)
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
    await expect(page.locator('.mg-management-company').getByRole('img', { name: alt })).toBeVisible()
    await page.getByRole('button', { name: '회사 설정' }).click()
    const card = page.locator('.ma-card', { hasText: '회사 정보' })
    await expect(card.getByRole('img', { name: alt })).toBeVisible()
    await expect(card.getByRole('button', { name: '로고 변경' })).toBeVisible()
    // Replace through the card, then remove it and fall back to the Mingle mark.
    await card.locator('input[type=file]').setInputFiles({
      name: 'next.png',
      mimeType: 'image/png',
      buffer: png(240, 120, [40, 160, 120]),
    })
    const dialog = page.getByRole('dialog')
    await expect(dialog).toHaveAccessibleName('회사 로고 변경')
    // The preview shows both shells: beside the name on mobile and above it on PC.
    await expect(dialog.getByRole('img', { name: alt })).toHaveCount(2)
    assert.equal((await admin.get('/admin/settings')).logo.id, saved.logo.id)
    const upload = async () => {
      await dialog.getByRole('button', { name: '저장', exact: true }).click()
      await expect(page.locator('.mg-toast').last()).toHaveText('회사 로고를 변경했어요.')
      await expect(dialog).toHaveCount(0)
      const { logo } = await admin.get('/admin/settings')
      const image = PNG.sync.read(await admin.get('/company/logo/' + logo.id))
      const at = (x, y) => [
        ...image.data.subarray(
          ...[0, 4].map(
            (n) => (Math.floor(y * image.height) * image.width + Math.floor(x * image.width)) * 4 + n,
          ),
        ),
      ]
      return { image, at }
    }
    const white = [255, 255, 255, 255]
    // Untouched, the whole wide logo sits on white inside a square.
    const fitted = await upload()
    assert.deepEqual([fitted.image.width, fitted.image.height], [240, 240])
    assert.deepEqual(fitted.at(0.5, 0.1), white)
    assert.deepEqual(fitted.at(0.5, 0.9), white)
    assert.deepEqual(fitted.at(0.02, 0.5), [40, 160, 120, 255])
    assert.deepEqual(fitted.at(0.98, 0.5), [40, 160, 120, 255])
    // A see-through logo with a red left half: zooming and moving keep only that half, on white.
    const halves = new PNG({ width: 240, height: 120 })
    for (let i = 0; i < 240 * 120; i++) if (i % 240 < 120) halves.data.set([200, 30, 30, 255], i * 4)
    await card
      .locator('input[type=file]')
      .setInputFiles({ name: 'halves.png', mimeType: 'image/png', buffer: PNG.sync.write(halves) })
    const zoom = dialog.getByRole('slider', { name: '로고 확대' })
    await zoom.fill('50')
    const stage = dialog.getByRole('application')
    const area = await stage.boundingBox()
    const [x, y] = [area.x + area.width / 2, area.y + area.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    // A fast drag sends several moves before the next render. None of them may be lost.
    await stage.evaluate(
      (node, [x, clientY]) => {
        for (const dx of [20, 40, 60, 80])
          node.dispatchEvent(
            new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: x + dx, clientY }),
          )
      },
      [x, y],
    )
    await page.mouse.move(x + 80, y)
    await page.mouse.up()
    // The arrow keys finish the move: 2 × 4px on top of the 80px drag centres the red half.
    await stage.press('ArrowRight')
    await stage.press('ArrowRight')
    const cropped = await upload()
    assert.equal(cropped.image.width, cropped.image.height)
    assert.deepEqual(cropped.at(0.5, 0.5), [200, 30, 30, 255])
    assert.deepEqual(cropped.at(0.1, 0.5), [200, 30, 30, 255])
    // The right edge stays white when any of the moves is lost.
    assert.deepEqual(cropped.at(0.9, 0.5), [200, 30, 30, 255])
    // Nothing is left transparent.
    for (let i = 3; i < cropped.image.data.length; i += 4) assert.equal(cropped.image.data[i], 255)
    await expect(async () => {
      const box = await card.getByRole('img', { name: alt }).boundingBox()
      assert.deepEqual([box.width, box.height], [48, 48])
    }).toPass()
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
    const { width, height } = await rail.boundingBox()
    assert.deepEqual([width, height], [40, 40])
    await expect(page).toHaveTitle(home.name)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.msw-mobile-bar').getByRole('img', { name: alt })).toBeVisible()
    await expect(page.locator('.msw-mobile-bar')).toContainText(home.name)
    const offline = await context.newPage()
    try {
      await offline.route('**/company/logo/*', (route) => route.fulfill({ status: 503 }))
      await Promise.all([offline.waitForResponse('**/company/logo/*'), offline.goto(origin + '/app')])
      await expect(offline.locator('.msw-brand').getByRole('img', { name: 'Mingle' })).toBeVisible()
      await expect(offline.locator('.msw-brand')).toContainText(home.name)
      await offline.setViewportSize({ width: 390, height: 844 })
      await expect(offline.locator('.msw-mobile-bar')).toContainText(home.name)
      await expect(offline.locator('.msw-mobile-bar').getByRole('img', { name: 'Mingle' })).toBeVisible()
      await expect(offline.getByRole('img', { name: alt })).toHaveCount(0)
    } finally {
      await offline.close()
    }
    await page.goto(origin + '/admin')
    await expect(page).toHaveTitle(home.name + ' · 관리자 시스템')
    await expect(page.locator('.mg-management-company').getByRole('img', { name: alt })).toBeVisible()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: '회사 설정' }).click()
    // The Mingle mark is only previewed until it is saved.
    await card.getByRole('button', { name: '로고 변경' }).click()
    const plain = dialog.getByRole('button', { name: '기본 로고 사용' })
    await plain.click()
    await expect(plain).toBeDisabled()
    await expect(dialog.getByRole('img', { name: 'Mingle' })).toBeVisible()
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(card.getByRole('img', { name: alt })).toBeVisible()
    await card.getByRole('button', { name: '로고 변경' }).click()
    await expect(dialog.getByRole('img', { name: alt })).toBeVisible()
    await plain.click()
    await dialog.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.locator('.mg-toast', { hasText: '기본 로고로 변경했어요.' })).toBeVisible()
    await expect(card.getByRole('button', { name: '로고 등록' })).toBeVisible()
    await expect(page.locator('.mg-management-company').getByRole('img', { name: 'Mingle' })).toBeVisible()
    await companyFacts({ page, admin, helper, outsider, home })
  } finally {
    await context.close()
  }
  // Other administrators see the same facts without the owner's two buttons.
  const appointedContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const view = await appointedContext.newPage()
    await loginPage(view, origin, { [appointed.email]: helperPassword }, appointed.email, '/admin')
    await view.getByRole('button', { name: '회사 설정' }).click()
    const facts = view.locator('.ma-card', { hasText: '회사 정보' })
    await expect(facts).toContainText('example.net')
    await expect(facts.getByRole('button')).toHaveText(['등록'])
  } finally {
    await appointedContext.close()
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
    ['revoked', 'updated', 'updated', 'updated'],
  )
}
