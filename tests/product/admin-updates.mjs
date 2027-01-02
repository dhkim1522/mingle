import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { filterField, filterOption, pickFilter } from './list-filter.mjs'
import { fixture, loginPage } from './managed-login.mjs'
import { activateLink } from './password-links.mjs'
import { chooseOne, peopleField, peopleList } from './people.mjs'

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
  // An administrator who is not the owner opens only the people they may change.
  async function limitedAdmin() {
    // Administrators are issued one at a time.
    const issueAdmin = async (username) => {
      const { accounts } = await client.post('/admin/accounts', {
        accounts: [
          {
            username,
            personalEmail: username + '@example.com',
            displayName: '관리자 ' + username,
            teamIds: [team.id],
            roles: { admin: true, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
          },
        ],
      })
      return accounts[0]
    }
    const deputy = await issueAdmin('deputy')
    const second = await issueAdmin('second')
    const { client: helper, newPassword: password } = await activate(deputy)
    // Another administrator and an ordinary member share a title, for the list of people under it.
    // Not the owner: a change to them would sign the owner's open page out.
    const { etag: listTag } = await client.get('/catalog')
    await client.patch('/admin/catalog', { titles: ['팀원'] }, listTag)
    for (const id of [second.id, account.id]) {
      const { etag } = await client.get('/admin/members/' + id)
      await client.patch('/admin/members/' + id, { contact: { title: '팀원' } }, etag)
    }
    for (const id of [leader.id, second.id]) {
      const { etag, ...before } = await helper.get('/admin/members/' + id)
      await helper.patch('/admin/members/' + id, { status: 'suspended' }, etag, [403, 409])
      expect((await helper.get('/admin/members/' + id)).status).toBe(before.status)
    }
    const context = await browser.newContext()
    try {
      const page = await context.newPage()
      await loginPage(page, origin, { [deputy.email]: password }, deputy.email, '/admin')
      await button(page, '조직 관리').click()
      const list = page.locator('.ma-members')
      const dialog = page.getByRole('dialog')
      await expect(list.locator('> div').filter({ hasText: leader.email })).toBeVisible()
      await expect(list.locator('> div').filter({ hasText: second.email })).toBeVisible()
      await expect(list.locator('> div')).toHaveCount(3) // and the one who left
      await list.getByRole('button').filter({ hasText: deputy.email }).click()
      await expect(dialog.locator('.ma-shortcuts button')).toHaveText([/^내 정보/])
      await button(dialog, /^내 정보/).click()
      await expect(dialog.getByLabel('주 소속 조직', { exact: true })).toBeDisabled()
      await page.keyboard.press('Escape')
      await list.getByRole('button').filter({ hasText: account.email }).click()
      await expect(button(dialog, /^소속·역할/)).toBeVisible()
      await expect(button(dialog, /^퇴사 처리/)).toBeVisible()
      await expect(button(dialog, /^최고관리자 이관/)).toHaveCount(0)
      await page.keyboard.press('Escape')
      // The same people are out of reach from the list under a title.
      await button(page, '직책·직급·유형').click()
      await button(page, /^팀원 구성원 2명/).click()
      const person = (name) => dialog.locator('.ma-members > div').filter({ hasText: name })
      await expect(person('관리자 second')).toBeVisible()
      await expect(button(person('관리자 second'), '구성원 관리')).toHaveCount(0)
      await expect(button(person('신규 구성원'), '구성원 관리')).toBeVisible()
    } finally {
      await context.close()
    }
  }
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
    await button(admin, '조직 관리').click()
    const dialog = admin.getByRole('dialog')
    // The whole row opens one window, by keyboard too, and closing it returns to the row.
    const row = (email) => admin.locator('.ma-members').getByRole('button').filter({ hasText: email })
    await row(account.email).focus()
    await admin.keyboard.press('Enter')
    await expect(dialog).toHaveAccessibleName('구성원 관리')
    await expect(button(dialog, /^소속·역할/)).toContainText('신규팀')
    await admin.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(row(account.email)).toBeFocused()
    // My own window has my teams and roles, and nothing that would lock me out.
    await row(leader.email).click()
    await expect(dialog.locator('.ma-shortcuts button')).toHaveCount(1)
    await button(dialog, /^소속·역할/).click()
    await expect(dialog).toHaveAccessibleName('소속·역할 관리')
    await admin.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await row(account.email).click()
    await button(dialog, /^이용 정지/).click()
    await button(dialog, '이용 정지').click()
    await expect(row(account.email)).toContainText('이용 정지')
    await row(account.email).click()
    // A suspended account has no password to send again and is not suspended twice.
    await expect(dialog.locator('.ma-shortcuts button')).toHaveText([/^재활성화/, /^퇴사 처리/])
    await button(dialog, /^재활성화/).click()
    const membership = dialog.getByRole('group', { name: '소속 조직' })
    const teamChoice = membership.getByLabel('주 소속 조직', { exact: true })
    // The previous team is filled in, but not the roles held there.
    await expect(teamChoice).toHaveValue(team.id)
    await expect(dialog.getByText('이전 조직을 채웠어요.')).toBeVisible()
    await teamChoice.selectOption('')
    // Saving without a team names the problem under the team fields instead of blocking the button.
    const noTeam = membership.getByRole('checkbox', { name: '소속 조직 없이 복직' })
    const teamError = dialog.getByText('복직할 조직을 선택하거나 소속 조직 없이 복직을 선택해 주세요.')
    await button(dialog, '다음').click()
    await expect(teamError).toBeVisible()
    await expect(noTeam).toHaveAttribute('aria-invalid', 'true')
    await expect(noTeam).toBeFocused()
    await noTeam.check()
    await expect(teamError).toHaveCount(0)
    await teamChoice.selectOption({ label: '신규팀' })
    await expect(membership.getByRole('checkbox', { name: '소속 조직 없이 복직' })).not.toBeChecked()
    await button(dialog, '다음').click()
    await expect(dialog.getByRole('heading', { name: '소속·역할 관리' })).toBeVisible()
    await expect(dialog.locator('[aria-current=step]')).toHaveText('2변경 확인')
    await button(dialog, '계정 재활성화').click()
    await expect(dialog).toHaveCount(0)
    expect((await client.get('/admin/members/' + account.id)).teamIds).toEqual([team.id])

    // Every member state on 관리 홈 opens the account list with the same filter.
    const issue = (username) => ({
      username,
      personalEmail: username + '@example.com',
      displayName: '상태 ' + username,
      teamIds: [team.id],
      roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
    })
    const {
      accounts: [held, gone, stale],
    } = await client.post('/admin/accounts', { accounts: [issue('held'), issue('gone'), issue('stale')] })
    const heldRow = await client.get('/admin/members/' + held.id)
    await client.patch('/admin/members/' + held.id, { status: 'suspended' }, heldRow.etag)
    // The chosen successor is what the departure sends.
    await row(gone.email).click()
    await button(dialog, /^퇴사/).click()
    const successor = '미완료 업무 인계 대상'
    await peopleField(dialog, successor).click()
    await expect(peopleList(admin, successor)).toBeVisible()
    // The list starts listening for presses outside one timer after it opens.
    await admin.evaluate(() => new Promise((done) => setTimeout(done)))
    // The first press outside closes the list and leaves the window open.
    await admin.mouse.click(5, 5)
    await expect(peopleList(admin, successor)).toHaveCount(0)
    await expect(dialog).toBeVisible()
    await chooseOne(dialog, successor, '신규 구성원')
    const [departure] = await Promise.all([
      admin.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/admin/members/' + gone.id)),
      button(dialog, /^퇴사/).click(),
    ])
    expect(departure.postDataJSON()).toEqual({ status: 'departed', handoverId: account.id })
    await expect(dialog).toHaveCount(0)
    await fixture(origin, (db) =>
      db.query("UPDATE accounts SET temporary_until=now()-interval '1 hour' WHERE email=$1", [stale.email]),
    )
    expect(await client.get('/admin/overview')).toMatchObject({
      activeMembers: 2,
      pendingAccounts: 0,
      expiredAccounts: 1,
      suspendedMembers: 1,
      departedMembers: 1,
    })
    const filter = filterField(admin, '계정 상태')
    for (const [label, value, who, count] of [
      ['사용 중', 'active', account, 2],
      ['재발급 필요', 'expired', stale, 1],
      ['이용 정지', 'suspended', held, 1],
      // 퇴사 has no card. Its people are reached through the filter.
      [undefined, 'departed', gone, 1],
    ]) {
      if (label) {
        await button(admin, '관리 홈').click()
        const state = button(admin, new RegExp('^' + label))
        await expect(state).toContainText(count + '명')
        // One state has one colour, on the card here and on the label in the list.
        const blocked = value !== 'active'
        await expect(state.locator('.mg-tile')).toHaveAttribute('data-tone', blocked ? 'rose' : 'mint')
        await state.click()
        if (blocked)
          await expect(row(who.email).locator('.mg-badge', { hasText: label })).toHaveAttribute(
            'data-tone',
            'rose',
          )
      } else await pickFilter(admin, '계정 상태', '퇴사')
      await expect(filter).toHaveText(label ?? '퇴사')
      await expect(admin.getByText(who.email, { exact: true })).toBeVisible()
      await expect(admin.locator('.ma-members > *')).toHaveCount(count)
      // Nothing can be changed after a departure, so that row alone does not open.
      await expect(row(who.email)).toHaveCount(value === 'departed' ? 0 : 1)
    }
    // A phone keeps the filter in one icon, and pressing the chosen state above the list takes it back.
    const size = admin.viewportSize()
    await admin.setViewportSize({ width: 390, height: 844 })
    await button(admin, '퇴사 필터 해제').click()
    await expect(row(stale.email)).toBeVisible()
    await button(admin, '필터').click()
    await filterOption(admin, '재발급 필요').click()
    await expect(admin.locator('.ma-members > *')).toHaveCount(1)
    await expect(button(admin, '재발급 필요 필터 해제')).toBeVisible()
    await admin.setViewportSize(size)
    await button(admin, '관리 홈').click()
    await expect(admin.getByRole('heading', { name: '구성원 4명 퇴사 1명' })).toBeVisible()
    await button(admin, '조직 관리').click()
    await limitedAdmin()

    await loginPage(ops, origin, keys, 'owner', '/admin')
    await button(ops, '필터').click()
    await expect(ops.getByRole('menuitemradio')).toHaveText(['모든 상태', '운영 중', '개설 중', '정지'])
    await filterOption(ops, '정지').click()
    await expect(button(ops, new RegExp(name))).toHaveCount(0)
    await button(ops, '정지 필터 해제').click()
    await button(ops, new RegExp(name)).click()
    const modal = ops.getByRole('dialog')
    async function act(label, reason, submit) {
      await button(ops, label).click()
      await modal.locator('[name=reason]').fill(reason)
      await modal.locator('[name=password]').fill(keys.owner)
      await button(modal, submit).click()
      await expect(modal).toHaveCount(0)
    }
    await act(/회사 자료 열람/, '신규 회사 지원', '열람 시작')
    const kinds = ops.getByRole('combobox', { name: '자료 종류' })
    await kinds.selectOption('teams')
    await expect(ops.getByText('2건', { exact: true })).toBeVisible()
    await expect(ops.getByText('상위 조직 · 운영실')).toBeVisible()
    await button(ops, '대화').click()
    await kinds.selectOption('messages')
    await expect(ops.getByText(/작성자 신규 구성원/)).toBeVisible()
    await button(ops, '나가기').click()

    // Renaming asks once more and shows at once.
    const renamed = name + ' 스튜디오'
    await button(ops, '회사 정보 수정').click()
    await modal.locator('[name=name]').fill(renamed)
    await modal.locator('[name=reason]').fill('회사 이름 변경 요청')
    await modal.locator('[name=password]').fill(keys.owner)
    await button(modal, '저장').click()
    await expect(modal).toHaveCount(0)
    await expect(ops.locator('.mx-header h1')).toHaveText(renamed)

    // A company changed elsewhere is reported, not overwritten.
    await button(ops, '회사 정보 수정').click()
    const latest = (await operator.get('/platform/tenants')).items.find((item) => item.id === company.id)
    await operator.patch(
      '/platform/tenants/' + company.id + '/settings',
      { name, timeZone: latest.timeZone, theme: 'ocean', reason: '다른 창에서 수정', password: keys.owner },
      latest.etag,
    )
    await modal.locator('[name=name]').fill('덮어쓴 이름')
    await modal.locator('[name=reason]').fill('늦은 수정')
    await modal.locator('[name=password]').fill(keys.owner)
    await button(modal, '저장').click()
    await expect(modal).toHaveCount(0)
    await expect(ops.getByRole('alert').first()).toBeVisible()
    await expect(ops.locator('.mx-header h1')).toHaveText(name)

    await expect(admin.getByText(account.email, { exact: true })).toBeVisible()
    await act(/운영 정지/, '운영 상태 전환 확인', '운영 정지')
    await expect(button(ops, /운영 재개/)).toBeVisible()
    await expect(button(ops, /회사 자료 열람/)).toHaveCount(0)
    await expect(admin).toHaveURL(origin + '/login?next=admin', { timeout: 4500 })
    await expect(admin.getByText(account.email, { exact: true })).toHaveCount(0)
    await client.get('/admin/overview', 401)
    await act(/운영 재개/, '운영 상태 전환 확인', '운영 재개')
    await expect(button(ops, /운영 정지/)).toBeVisible()
    await button(ops, '운영 기록').click()
    await ops.getByRole('combobox', { name: '고객사' }).selectOption(company.id)
    for (const action of ['운영 정지', '운영 재개'])
      await expect(ops.locator('.ma-log-row').filter({ hasText: action })).toContainText(
        '운영 상태 전환 확인',
      )
    await expect(ops.locator('.ma-log-row').filter({ hasText: '늦은 수정' })).toContainText('거부')
  } finally {
    await admin.close()
    await ops.close()
  }
}
