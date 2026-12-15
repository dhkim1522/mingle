import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'

const none = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }

// 직책·직급·사용자 유형 lists, and the first HR record written while issuing an account.
export async function catalogChecks(origin, keys) {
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
  async function activate(account) {
    const client = api(origin)
    await client.post(
      '/auth/login',
      { email: account.email, password: account.temporaryPassword, newPassword: randomUUID() },
      200,
    )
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
      { accounts: [{ displayName: '새 구성원', teamIds: [team.id], roles: none, ...input }] },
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
  const hr = await activate(hrAccount)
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

  const member = (await leader.get('/admin/members?q=hired')).items[0]
  assert.equal(member.userType, '계약직')
  const changed = await leader.patch('/admin/members/' + member.id, { userType: '정규직' }, member.etag)
  assert.equal(changed.userType, '정규직')
  assert.equal(
    await leader.patch('/admin/members/' + member.id, { userType: '인턴' }, changed.etag, 422),
    'INVALID_USER_TYPE',
  )

  // 주 소속 팀: the first requested team is stored as the main team and listed first.
  const design = await leader.post('/admin/teams', { name: '디자인팀' })
  await issue(leader, { username: 'two-teams', teamIds: [design.id, team.id] })
  const both = (await leader.get('/admin/members?q=two-teams')).items[0]
  assert.deepEqual(both.teamIds, [design.id, team.id])
  const swapped = await leader.patch(
    '/admin/members/' + both.id,
    { teamIds: [team.id, design.id] },
    both.etag,
  )
  assert.deepEqual(swapped.teamIds, [team.id, design.id])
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

  // Another company starts from its own empty lists.
  const other = await company('목록 분리')
  const separate = await other.get('/catalog')
  assert.deepEqual([separate.titles, separate.ranks, separate.userTypes], [[], [], []])
}
