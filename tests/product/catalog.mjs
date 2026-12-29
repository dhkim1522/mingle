import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'
import { activateIssuedAccount } from './password-links.mjs'

const none = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }

// 직책·직급·사용자 유형 lists, and the first HR record written while issuing an account.
export async function catalogChecks(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  async function company(label) {
    const created = await operator.post('/platform/tenants', {
      slug: 'qa-' + randomUUID().slice(0, 8),
      username: 'leader',
      displayName: '목록 관리자',
      name: label + ' ' + randomUUID().slice(0, 8),
      theme: 'lilac',
      timeZone: 'Asia/Seoul',
      password: keys.owner,
      reason: '목록 기준 확인',
    })
    return activate(created.issued.accounts[0])
  }
  async function activate(account, newPassword = randomUUID()) {
    const client = api(origin)
    await activateIssuedAccount(origin, client, account, newPassword)
    await client.post('/auth/sessions', { membershipId: account.id })
    return client
  }
  const leader = await company('목록 검증')
  const team = await leader.post('/admin/teams', { name: '제품팀' })
  const empty = await leader.get('/catalog')
  assert.deepEqual([empty.titles, empty.ranks, empty.userTypes], [[], [], []])
  assert.deepEqual(empty.usage, { titles: {}, ranks: {}, userTypes: {} })

  assert.equal(
    await leader.patch('/admin/catalog', { titles: ['팀장', '팀장'] }, empty.etag, 422),
    'DUPLICATE_ENTRY',
  )
  assert.equal(
    await leader.post(
      '/admin/accounts',
      {
        accounts: [
          {
            username: 'unknown-title',
            personalEmail: 'unknown-title@example.com',
            displayName: '비어 있는 목록',
            contact: { title: '임의 직책' },
            teamIds: [team.id],
            roles: none,
          },
        ],
      },
      422,
    ),
    'INVALID_TITLE',
  )
  assert.equal(
    await leader.patch('/admin/catalog', { titles: ['팀장', ' 팀장 '] }, empty.etag, 422),
    'DUPLICATE_ENTRY',
  )
  const saved = await leader.patch(
    '/admin/catalog',
    { titles: ['팀장', '팀원'], ranks: ['사원', '대리'], userTypes: ['정규직', '계약직'] },
    empty.etag,
  )
  assert.deepEqual(saved.userTypes, ['정규직', '계약직'])
  assert.equal(
    await leader.patch('/admin/catalog', { titles: ['팀원'] }, empty.etag, 412),
    'VERSION_CONFLICT',
  )
  assert.equal(
    await leader.patch('/admin/catalog', { titles: ['팀장', '팀원'] }, saved.etag, 422),
    'NO_CHANGES',
  )

  const issue = (client, input, status = 201) =>
    client.post(
      '/admin/accounts',
      {
        accounts: [
          {
            displayName: '새 구성원',
            personalEmail: input.username + '@example.com',
            teamIds: [team.id],
            roles: none,
            ...input,
          },
        ],
      },
      status,
    )
  assert.equal(await issue(leader, { username: 'odd-type', userType: '파견' }, 422), 'INVALID_USER_TYPE')
  assert.equal(
    await issue(leader, { username: 'odd-title', contact: { title: '본부장' } }, 422),
    'INVALID_TITLE',
  )
  const record = {
    employeeNumber: 'QA-' + randomUUID().slice(0, 6),
    position: '대리',
    joinedOn: '2026-12-21',
  }
  // Company admins without HR scope cannot open an HR record, and nothing is created.
  assert.equal(await issue(leader, { username: 'no-scope', record }, 403), 'FORBIDDEN')
  const listed = await leader.get('/admin/members?q=no-scope')
  assert.equal(listed.items.length, 0)

  const {
    accounts: [hrAccount],
  } = await issue(leader, {
    username: 'people',
    displayName: '인사 담당',
    roles: { admin: true, hrAll: true, hrTeamIds: [], leadTeamIds: [], hrPermissions: ['records'] },
  })
  const hrPassword = randomUUID()
  const hr = await activate(hrAccount, hrPassword)
  assert.equal(
    await issue(hr, { username: 'wrong-rank', record: { ...record, position: '부장' } }, 422),
    'INVALID_RANK',
  )
  const {
    accounts: [hired],
  } = await issue(hr, {
    username: 'hired',
    userType: '계약직',
    contact: { title: '팀원' },
    record,
  })
  const opened = await hr.get('/hr/records/' + hired.id)
  assert.equal(opened.employeeNumber, record.employeeNumber)
  assert.equal(opened.position, '대리')
  assert.equal(opened.joinedOn, '2026-12-21')
  assert.equal(opened.department, '제품팀')

  // Without a number the company gives the next free one, also within one batch.
  const unnumbered = { position: '사원', joinedOn: '2026-12-21' }
  const numberOf = async ({ id }) => (await hr.get('/hr/records/' + id)).employeeNumber
  const pair = await hr.post('/admin/accounts', {
    accounts: ['auto-one', 'auto-two'].map((username) => ({
      username,
      personalEmail: username + '@example.com',
      displayName: '사번 자동 부여',
      teamIds: [team.id],
      roles: none,
      record: unnumbered,
    })),
  })
  assert.deepEqual(await Promise.all(pair.accounts.map(numberOf)), ['1001', '1002'])
  await issue(hr, { username: 'auto-taken', record: { ...unnumbered, employeeNumber: '1003' } })
  const { accounts: afterTaken } = await issue(hr, { username: 'auto-next', record: unnumbered })
  assert.equal(await numberOf(afterTaken[0]), '1004')

  assert.ok(!(await hr.get('/members')).items.some((item) => item.id === hired.id))
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    await loginPage(page, origin, { [hrAccount.email]: hrPassword }, hrAccount.email)
    await page.goto(origin + '/admin')
    await page.getByRole('button', { name: '인사 관리', exact: true }).click()
    const row = page.locator('.staff-person-list button').filter({ hasText: '새 구성원' }).first()
    await expect(row).toContainText('제품팀')
    await expect(row).not.toContainText('이전 구성원')
    const original = await hr.get('/catalog')
    const amended = await hr.patch(
      '/admin/catalog',
      { titles: [...original.titles, '__proto__', 'constructor'] },
      original.etag,
    )
    await page.goto(origin + '/admin')
    await page.getByText('조직 관리', { exact: true }).first().click()
    await page.getByText('직책·직급·유형', { exact: true }).first().click()
    for (const value of ['__proto__', 'constructor']) {
      await expect(page.getByRole('button', { name: value + ' 구성원 0명 보기' })).toBeVisible()
    }
    await hr.patch('/admin/catalog', { titles: original.titles }, amended.etag)
  } finally {
    await page.close()
  }

  const member = (await leader.get('/admin/members?q=hired')).items[0]
  assert.equal(member.userType, '계약직')
  const changed = await leader.patch('/admin/members/' + member.id, { userType: '정규직' }, member.etag)
  assert.equal(changed.userType, '정규직')
  assert.equal(
    await leader.patch('/admin/members/' + member.id, { userType: '인턴' }, changed.etag, 422),
    'INVALID_USER_TYPE',
  )
  // The account form sends the same roles again with every edit; only different roles are a role change.
  const latest = async () => (await leader.get('/admin/change-history?limit=1')).items[0].category
  const { roles, teamIds } = changed
  const edited = await leader.patch(
    '/admin/members/' + member.id,
    { roles, teamIds, contact: { ...changed.contact, workPhone: '02-000-0000' } },
    changed.etag,
  )
  assert.equal(await latest(), 'membership')
  const promoted = await leader.patch(
    '/admin/members/' + member.id,
    { roles: { ...roles, leadTeamIds: teamIds } },
    edited.etag,
  )
  assert.equal(await latest(), 'role')
  const restored = await leader.patch('/admin/members/' + member.id, { roles }, promoted.etag)

  // 주 소속 팀: the first requested team is stored as the main team and listed first.
  const design = await leader.post('/admin/teams', { name: '디자인팀' })
  await issue(leader, {
    username: 'two-teams',
    teamIds: [design.id, team.id],
    roles: { ...none, leadTeamIds: [design.id] },
  })
  const both = (await leader.get('/admin/members?q=two-teams')).items[0]
  assert.deepEqual(both.teamIds, [design.id, team.id])
  const swapped = await leader.patch(
    '/admin/members/' + both.id,
    { teamIds: [team.id, design.id] },
    both.etag,
  )
  assert.deepEqual(swapped.teamIds, [team.id, design.id])
  assert.deepEqual(swapped.roles.leadTeamIds, [design.id])
  assert.equal(
    await leader.patch('/admin/members/' + both.id, { teamIds: [team.id] }, swapped.etag, 422),
    'INVALID_TEAM',
  )
  const single = await leader.patch('/admin/members/' + both.id, { teamIds: [design.id] }, swapped.etag)
  assert.deepEqual(single.teamIds, [design.id])

  const counted = await leader.get('/catalog')
  assert.equal(counted.usage.titles['팀원'], 1)
  assert.equal(counted.usage.ranks['대리'], 1)
  assert.equal(counted.usage.userTypes['정규직'], 1)

  // 인사 기록의 부서에는 주 소속 팀 이름만 들어간다.
  const {
    accounts: [mainOnly],
  } = await issue(hr, {
    username: 'main-only',
    teamIds: [design.id, team.id],
    record: { ...record, employeeNumber: 'QA-' + randomUUID().slice(0, 6) },
  })
  assert.equal((await hr.get('/hr/records/' + mainOnly.id)).department, '디자인팀')

  // Ordinary members can read the lists for their own forms but not the counts.
  const plain = await activate(hired)
  const visible = await plain.get('/catalog')
  assert.deepEqual(visible.titles, ['팀장', '팀원'])
  assert.equal(visible.usage, undefined)
  assert.equal(await plain.patch('/admin/catalog', { titles: [] }, visible.etag, 403), 'FORBIDDEN')

  const {
    accounts: [limitedAccount],
  } = await issue(leader, {
    username: 'limited-hr',
    roles: { ...none, admin: true, hrTeamIds: [team.id], hrPermissions: ['records'] },
  })
  const limited = await activate(limitedAccount)
  const candidate = { displayName: '일괄 발급 검증', teamIds: [team.id], roles: none }
  const batch = (second) => ({
    accounts: [
      { ...candidate, username: 'batch-first', personalEmail: 'batch-first@example.com' },
      { ...candidate, username: 'batch-last', personalEmail: 'batch-last@example.com', ...second },
    ],
  })
  // A secondary assignment alone never grants access to the primary department's initial record.
  assert.equal(
    await limited.post(
      '/admin/accounts',
      batch({ teamIds: [design.id, team.id], record: { ...record, employeeNumber: 'SECONDARY' } }),
      403,
    ),
    'FORBIDDEN',
  )
  assert.equal(
    await hr.post('/admin/accounts', batch({ record: { ...record, joinedOn: '2026-02-29' } }), 422),
    'INVALID_INPUT',
  )
  // The duplicate is found at the last insert. Roll back both accounts, including their memberships.
  assert.equal(await hr.post('/admin/accounts', batch({ record }), 409), 'EMPLOYEE_NUMBER_TAKEN')
  assert.equal((await leader.get('/admin/members?q=batch-')).items.length, 0)
  const accepted = await limited.post(
    '/admin/accounts',
    batch({ record: { ...record, employeeNumber: 'BATCH-OK' } }),
  )
  assert.equal(accepted.accounts.length, 2)
  assert.equal((await limited.get('/hr/records/' + accepted.accounts[1].id)).department, '제품팀')

  // Someone who has not joined yet can still be corrected, but only from the joining day.
  const joinedOn = '2099-03-02'
  const {
    accounts: [waiting],
  } = await issue(hr, { username: 'joins-later', record: { ...record, employeeNumber: 'LATER', joinedOn } })
  const later = await hr.get('/hr/records/' + waiting.id)
  const correct = (effectiveFrom, status) =>
    hr.patch(
      '/hr/records/' + waiting.id,
      { department: '고객지원팀', effectiveFrom, reason: '입사 전 정정' },
      later.etag,
      status,
    )
  assert.equal(await correct('2099-03-03', 422), 'FUTURE_EFFECTIVE_DATE')
  const moved = await correct(joinedOn)
  assert.equal(moved.department, '고객지원팀')
  // A joining day that already passed can be put off, and brought back again.
  const put = (joinedOn, effectiveFrom, etag) =>
    hr.patch('/hr/records/' + waiting.id, { joinedOn, effectiveFrom, reason: '입사일 정정' }, etag)
  const past = await put(record.joinedOn, record.joinedOn, moved.etag)
  assert.equal((await put(joinedOn, joinedOn, past.etag)).joinedOn, joinedOn)

  const leaderId = (await leader.get('/admin/members?q=leader')).items[0].id
  const ownerPath = '/admin/members/' + leaderId
  const owner = await leader.get(ownerPath)
  const self = await leader.patch(ownerPath, { userType: '정규직' }, owner.etag)
  assert.equal((await leader.get(ownerPath)).userType, '정규직')
  await leader.patch('/admin/catalog', { titles: [], ranks: [], userTypes: [] }, counted.etag)
  assert.equal(await leader.patch(ownerPath, { userType: '계약직' }, self.etag, 422), 'INVALID_USER_TYPE')
  const updated = await leader.patch(
    '/admin/members/' + member.id,
    { userType: '정규직', contact: { title: '팀원', workPhone: '내선 123' } },
    restored.etag,
  )
  assert.equal(updated.contact.title, '팀원')
  assert.equal(updated.userType, '정규직')
  assert.equal(
    await issue(hr, { username: 'empty-rank', record: { ...record, employeeNumber: 'EMPTY' } }, 422),
    'INVALID_RANK',
  )
  const preserved = await hr.patch(
    '/hr/records/' + hired.id,
    {
      position: opened.position,
      department: '고객지원팀',
      effectiveFrom: opened.joinedOn,
      reason: '직급 목록 변경 후 부서만 정정',
    },
    opened.etag,
  )
  assert.equal(preserved.position, opened.position)
  assert.equal(
    await hr.patch(
      '/hr/records/' + hired.id,
      { position: '사원', effectiveFrom: opened.joinedOn, reason: '목록에 없는 직급' },
      preserved.etag,
      422,
    ),
    'INVALID_RANK',
  )

  // Another company starts from its own empty lists.
  const other = await company('목록 분리')
  const separate = await other.get('/catalog')
  assert.deepEqual([separate.titles, separate.ranks, separate.userTypes], [[], [], []])
}
