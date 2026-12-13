import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api, tokenFor } from './access.mjs'

export async function onboarding(browser, origin, keys) {
  const admin = api(origin)
  await admin.login('min', keys.min, 'sand')
  const email = randomUUID() + '@mingle.test'
  await admin.post('/admin/invitations', {
    email,
    teamIds: ['product'],
    roles: { admin: false, leadTeamIds: [], hrTeamIds: [], hrAll: false },
  })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(10000)
  const press = (name) => page.getByRole('button', { name, exact: true }).click()
  const fill = (name, value) => page.locator('input[name=' + name + ']').fill(value)
  async function openMail(path) {
    const token = await tokenFor(email, path)
    await page.goto(origin + '/' + path + '#token=' + token)
    await page.waitForFunction(() => location.hash === '')
  }
  try {
    await openMail('invite')
    await press('새 계정 만들기')
    await fill('email', email)
    await fill('displayName', '신규 구성원')
    const first = randomUUID()
    await fill('password', first)
    await fill('confirm', first)
    await press('계정 만들기')
    await press('초대 수락')
    await expect(page).toHaveURL(origin + '/app')
    await expect(page.getByRole('button', { name: '새 대화', exact: true })).toBeVisible()
    await page.goto(origin + '/login')
    await press('비밀번호 찾기')
    await fill('email', email)
    await press('재설정 링크 받기')
    await expect(page.getByRole('button', { name: '로그인으로 돌아가기' })).toBeVisible()
    await openMail('reset')
    const changed = randomUUID()
    await fill('password', changed)
    await fill('confirm', changed)
    await press('비밀번호 변경')
    await press('로그인으로 돌아가기')
    await fill('email', email)
    await fill('password', changed)
    await press('로그인')
    await expect(page).toHaveURL(origin + '/app')
  } finally {
    await page.close()
  }
}
