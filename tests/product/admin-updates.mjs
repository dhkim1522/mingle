import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'
import { activateLink } from './password-links.mjs'

// A separate company keeps suspension and recovery isolated from the other suites.
export async function adminUpdates(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const name = '조직 검증 ' + randomUUID().slice(0, 8)
  const company = await operator.post('/platform/tenants', {
    slug: 'qa-' + randomUUID().slice(0, 8),
    username: 'leader',
    displayName: '회사 관리자',
    name,
    theme: 'forest',
    timeZone: 'Asia/Seoul',
    password: keys.owner,
    reason: '관리자 갱신 확인',
  })
  async function activate(account) {
    const client = api(origin)
    const newPassword = randomUUID()
    if (!account.temporaryPassword) await activateLink(origin, client, account, newPassword)
    else
      await client.post(
        '/auth/login',
        {
          email: account.email,
          password: account.temporaryPassword,
          newPassword,
        },
        200,
      )
    await client.post('/auth/sessions', { membershipId: account.id })
    return { client, newPassword }
  }
  const [leader] = company.issued.accounts
  const { client, newPassword } = await activate(leader)
  const top = await client.post('/admin/teams', { name: '운영실' })
  const team = await client.post('/admin/teams', { name: '신규팀', parentId: top.id })
  const {
    accounts: [account],
  } = await client.post('/admin/accounts', {
    accounts: [
      {
        username: 'newbie',
        personalEmail: 'newbie@example.com',
        displayName: '신규 구성원',
        teamIds: [team.id],
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
      },
    ],
  })
  const admin = await browser.newPage()
  const ops = await browser.newPage({ viewport: { width: 320, height: 670 } })
  const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  try {
    await loginPage(admin, origin, { [leader.email]: newPassword }, leader.email, '/admin')
    const pending = button(admin, /첫 로그인 대기/)
    await expect(pending).toContainText('1명')
    const { client: newcomer } = await activate(account)
    // No navigation or refresh is needed on the monitoring admin screen.
    await expect(pending).toContainText('0명')
    const room = await newcomer.post('/rooms', { kind: 'direct', otherMemberIds: [leader.id] })
    await newcomer.post('/rooms/' + room.id + '/messages', {
      clientMessageId: randomUUID(),
      body: '소속 확인',
    })
    await button(admin, '조직·계정').click()
    const dialog = admin.getByRole('dialog')
    await button(admin, '계정 관리').click()
    await button(dialog, /^계정 정지/).click()
    await button(dialog, '계정 정지').click()
    await button(admin, '재활성화').click()
    const membership = dialog.getByRole('group', { name: '소속 팀' })
    const teamChoice = membership.getByRole('checkbox', { name: '신규팀' })
    await expect(teamChoice).not.toBeChecked()
    await expect(button(dialog, '변경 내용 확인')).toBeDisabled()
    await membership.getByRole('checkbox', { name: '소속 팀 없이 복직' }).check()
    await expect(button(dialog, '변경 내용 확인')).toBeEnabled()
    await teamChoice.check()
    await expect(membership.getByRole('checkbox', { name: '소속 팀 없이 복직' })).not.toBeChecked()
    await button(dialog, '변경 내용 확인').click()
    await button(dialog, '계정 재활성화').click()
    await expect(dialog).toHaveCount(0)
    expect((await client.get('/admin/members/' + account.id)).teamIds).toEqual([team.id])

    await loginPage(ops, origin, keys, 'owner', '/admin')
    await button(ops, new RegExp(name)).click()
    const modal = ops.getByRole('dialog')
    await modal.locator('[name=reason]').fill('신규 회사 지원')
    await modal.locator('[name=password]').fill(keys.owner)
    await button(modal, '운영 세션 열기').click()
    await button(ops, '회사 자료').click()
    const kinds = ops.getByRole('combobox', { name: '자료 종류' })
    await kinds.selectOption('teams')
    const heading = ops.getByRole('heading', { name: '팀 · 2건' })
    await expect(heading).toBeFocused()
    await expect(heading).toBeInViewport({ ratio: 1 })
    await expect(ops.getByText('상위 팀 · 운영실')).toBeVisible()
    await kinds.selectOption('messages')
    await expect(ops.getByText(/작성자 신규 구성원/)).toBeVisible()

    async function changeState(label) {
      await button(ops, new RegExp(label)).click()
      await modal.locator('[name=reason]').fill('운영 상태 전환 확인')
      await button(modal, '운영 상태 변경').click()
    }
    await expect(admin.getByText(account.email, { exact: true })).toBeVisible()
    await button(ops, '기본 정보').click()
    await changeState('회사 정지')
    await expect(button(ops, /회사 재개/)).toBeVisible()
    await expect(admin).toHaveURL(origin + '/login?next=admin', { timeout: 4500 })
    await expect(admin.getByText(account.email, { exact: true })).toHaveCount(0)
    await client.get('/admin/overview', 401)
    await changeState('회사 재개')
    await expect(button(ops, /회사 정지/)).toBeVisible()
    await button(ops, '접근 종료').click()
    await expect(ops.getByText('회사 재개', { exact: true })).toBeVisible()
    await expect(ops.getByText('회사 정지', { exact: true })).toBeVisible()
    await expect(ops.getByText('운영 상태 전환 확인')).toHaveCount(0)
  } finally {
    await admin.close()
    await ops.close()
  }
}
