import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { fixture, loginPage, testSite } from './managed-login.mjs'
import { api } from './access.mjs'
import { openLive } from './capacity.mjs'
import { activateLink } from './password-links.mjs'

// Different processes, same PostgreSQL window. No real login or personal data.
function independentLimit() {
  const bucket = randomUUID()
  const claim = () =>
    execFileSync(
      process.execPath,
      [
        '-e',
        `
    const {reserve}=require('./apps/server/dist/throttle.js')
    reserve(process.argv[1],1).then(()=>console.log(200)).catch(e=>console.log(e.status))
  `,
        bucket,
      ],
      { env: { ...process.env, MINGLE_INSTANCE: 'test' } },
    )
      .toString()
      .trim()
  assert.equal(claim(), '200')
  assert.equal(claim(), '429')
}

async function remoteEvent(origin, client, member) {
  const frames = []
  const live = await openLive(origin, client, (e) => frames.push(e))
  try {
    const id = randomUUID()
    await fixture(origin, async (db) => {
      const insert = `INSERT INTO realtime_events(tenant_id,event_id,topic,resource_id,revision,audience)
       VALUES('sand',$1,'settings.changed','policy',1700000000000,jsonb_build_object('memberId',$2::text))`
      await db.query('BEGIN')
      await db.query(insert, [randomUUID(), member])
      await db.query('ROLLBACK')
      await db.query(insert, [randomUUID(), 'different-member'])
      await db.query(insert, [id, member])
    })
    for (let n = 0; n < 100 && !frames.length; n++) await pause(50)
    assert.deepEqual(frames, [
      { type: 'settings.changed', eventId: id, resourceId: 'policy', version: 1700000000000 },
    ])
  } finally {
    live.terminate()
  }
}
export async function securityTest(browser, origin, keys) {
  assert.equal(origin, testSite)
  independentLimit()
  const manager = api(origin),
    client = api(origin)
  await manager.login('min', keys.min, 'sand')
  const username = 'my' + randomUUID().slice(0, 8)
  const {
    accounts: [issued],
  } = await manager.post('/admin/accounts', {
    accounts: [
      {
        username,
        personalEmail: username + '@example.com',
        displayName: '내 계정 시험',
        teamIds: ['product'],
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
      },
    ],
  })
  const first = await manager.get('/admin/change-history?limit=1')
  assert.ok(first.nextCursor)
  const cursor = encodeURIComponent(first.nextCursor)
  const second = await manager.get('/admin/change-history?limit=1&cursor=' + cursor)
  assert.notEqual(first.items[0].id, second.items[0].id)
  await manager.get('/admin/change-history?limit=1&category=organization&cursor=' + cursor, 400)
  await manager.get('/admin/change-history?limit=1&cursor=' + cursor + '-invalid', 400)
  const { email } = issued
  const password = randomUUID()
  await activateLink(origin, client, issued, password)
  const {
    items: [{ membershipId }],
  } = await client.get('/auth/memberships')
  await client.post('/auth/sessions', { membershipId })
  await remoteEvent(origin, client, membershipId)
  const path = '/auth/security'
  assert.deepEqual(await client.get(path), {
    email,
    otherSessions: 0,
    recovery: { maskedEmail: 'my******@example.com' },
  })
  await client.post(path, { action: 'password', password }, 422)
  await client.post(path, { action: 'password', password: 'wrong', newPassword: randomUUID() }, 401)
  assert.equal(
    await client.post(path, { action: 'password', password, newPassword: password }, 422),
    'PASSWORD_REUSED',
  )
  assert.equal(
    await client.post(path, { action: 'password', password, newPassword: 'short12' }, 422),
    'PASSWORD_TOO_SHORT',
  )
  assert.equal(
    await client.post(path, { action: 'password', password, newPassword: 'password2026' }, 422),
    'PASSWORD_COMMON',
  )
  await client.get('/platform/security', 401)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(9000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    await loginPage(page, origin, { [email]: password }, email)
    await button('더보기').click()
    await page.locator('.msw-mine').click()
    await button('계정 보안').click()
    await expect(dialog.getByText(email)).toBeVisible()
    await dialog.getByRole('button', { name: /^다른 기기 로그아웃/ }).click()
    await dialog.getByLabel('현재 비밀번호').fill(password)
    await button('다른 기기 로그아웃').click()
    await expect(dialog.locator('dd').last()).toHaveText('0개')
    await client.get('/me', 401)
    await dialog.getByRole('button', { name: /^비밀번호 변경/ }).click()
    // Empty fields are named under each field on submit instead of a browser bubble.
    await button('변경').click()
    await expect(dialog.getByText('현재 비밀번호를 입력해 주세요.')).toBeVisible()
    await expect(dialog.getByLabel('현재 비밀번호')).toBeFocused()
    await expect(dialog.locator('[name="confirm"]')).toHaveAttribute('aria-invalid', 'true')
    await dialog.getByLabel('현재 비밀번호').fill(password)
    await expect(dialog.getByText('현재 비밀번호를 입력해 주세요.')).toHaveCount(0)
    const next = randomUUID()
    await dialog.locator('[name="newPassword"]').fill(next)
    await dialog.locator('[name="confirm"]').fill(next)
    await button('변경').click()
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
    const fresh = api(origin)
    await fresh.post('/auth/login', { email, password }, 401)
    await fresh.login(email, next, 'sand')
    assert.equal((await fresh.get(path)).otherSessions, 0)
  } finally {
    await context.close()
  }
  const owner = api(origin, 'platform')
  await owner.login('owner', keys.owner)
  assert.deepEqual(Object.keys(await owner.get('/platform/security')).sort(), ['email', 'otherSessions'])
  await owner.post('/platform/security', { action: 'signOutOthers', password: keys.owner }, 204)
  await owner.get('/platform/security')
}
