import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'
import { chooseOne, choosePeople, peopleField } from './people.mjs'
import { activateIssuedAccount } from './password-links.mjs'
import { listen } from './presence.mjs'

// Groups label people without granting anything. Two fresh companies keep the
// membership changes away from the shared fixtures.
export async function memberGroups(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const company = (name) =>
    operator.post('/platform/tenants', {
      slug: 'qa-' + randomUUID().slice(0, 8),
      username: 'leader',
      displayName: '그룹 관리자',
      name: name + ' ' + randomUUID().slice(0, 8),
      theme: 'lilac',
      timeZone: 'Asia/Seoul',
      password: keys.owner,
      reason: '그룹 확인',
    })
  async function activate(account) {
    const client = api(origin)
    const newPassword = randomUUID()
    await activateIssuedAccount(origin, client, account, newPassword)
    await client.post('/auth/sessions', { membershipId: account.id })
    return { client, newPassword }
  }
  const home = await company('그룹 검증')
  const away = await company('그룹 격리')
  const [leader] = home.issued.accounts
  const { client: admin, newPassword } = await activate(leader)
  const { client: outsider } = await activate(away.issued.accounts[0])
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const roles = { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] }
  const { accounts } = await admin.post('/admin/accounts', {
    accounts: ['ga', 'na', 'da', 'ra'].map((username, index) => ({
      username,
      personalEmail: username + '@example.com',
      displayName: ['가람', '나래', '다온', '라온'][index],
      teamIds: [team.id],
      roles,
    })),
  })
  const [ga, na, da, ra] = accounts
  const { client: gaClient, newPassword: gaPassword } = await activate(ga)
  await activate(na)
  await activate(da)
  // ra stays waiting for the first login.

  // Only company admins manage groups.
  await gaClient.get('/admin/groups', 403)
  await gaClient.post('/admin/groups', { name: '무단' }, 403)

  const path = '/admin/groups/'
  const group = await admin.post('/admin/groups', {
    name: '신제품 TF',
    description: '출시 준비',
    memberIds: [ga.id, na.id, ra.id],
    leaderId: ga.id,
  })
  assert.deepEqual([...group.memberIds].sort(), [ga.id, na.id, ra.id].sort())
  assert.equal(group.leaderId, ga.id)
  assert.equal(await admin.post('/admin/groups', { name: '신제품 tf' }, 409), 'GROUP_EXISTS')
  assert.equal(
    await admin.post('/admin/groups', { name: '그룹장 확인', memberIds: [ga.id], leaderId: na.id }, 422),
    'INVALID_MEMBER',
  )
  assert.equal(
    await admin.post('/admin/groups', { name: '다른 회사', memberIds: [away.issued.accounts[0].id] }, 422),
    'INVALID_MEMBER',
  )
  // Another company neither sees nor changes the group.
  assert.equal((await outsider.get('/admin/groups')).items.length, 0)
  assert.equal((await outsider.get('/groups')).items.length, 0)
  await outsider.patch(path + group.id, { name: '탈취' }, group.etag, 404)
  await outsider.request('DELETE', path + group.id, undefined, 404, { 'If-Match': group.etag })
  // Groups do not change teams or roles.
  const before = await admin.get('/admin/members/' + na.id)
  assert.deepEqual(before.teamIds, [team.id])
  assert.equal(before.roles.admin, false)

  // Colleagues only see active members who finished the first login.
  const [visible] = (await gaClient.get('/groups')).items
  assert.deepEqual(Object.keys(visible).sort(), [
    'description',
    'id',
    'leaderId',
    'memberIds',
    'name',
    'version',
  ])
  assert.deepEqual([...visible.memberIds].sort(), [ga.id, na.id].sort())

  assert.equal(visible.version, group.version)
  const direct = ({ id, version }, recipient) => ({
    kind: 'direct',
    otherMemberIds: [recipient],
    sourceGroup: { id, version },
  })
  // No login, an unrelated colleague, or a foreign group may not become
  // eligible by submitting their raw identifiers.
  for (const id of [ra.id, da.id, away.issued.accounts[0].id]) {
    assert.equal(await gaClient.post('/rooms', direct(visible, id), 409), 'GROUP_CHANGED')
  }
  await gaClient.post('/rooms', { kind: 'direct', otherMemberIds: [ra.id] }, 404)
  assert.equal(await outsider.post('/rooms', direct(visible, na.id), 409), 'GROUP_CHANGED')
  assert.equal((await gaClient.get('/rooms')).items.length, 0)

  // Replacing the member list needs the current version and replays safely.
  await admin.request('PATCH', path + group.id, { name: '버전 없음' }, 428)
  await admin.patch(path + group.id, { name: '오래된 버전' }, '"v99"', 412)
  const key = randomUUID()
  const body = { memberIds: [ga.id, na.id, da.id], description: null }
  const local = await listen(origin, gaClient)
  const foreign = await listen(origin, outsider)
  let edited
  try {
    edited = await admin.patch(path + group.id, body, group.etag, 200, { 'Idempotency-Key': key })
    await local.until((f) => f.type === 'groups.changed', 'group edit')
    const signal = local.frames.find((f) => f.type === 'groups.changed')
    assert.equal(signal.resourceId, 'groups')
    assert.deepEqual(Object.keys(signal).sort(), ['eventId', 'resourceId', 'type', 'version'])
    assert.ok(!foreign.frames.some((f) => f.type === 'groups.changed'))
  } finally {
    local.close()
    foreign.close()
  }
  assert.equal(await gaClient.post('/rooms', direct(visible, na.id), 409), 'GROUP_CHANGED')
  assert.equal(
    await gaClient.post(
      '/rooms',
      {
        kind: 'group',
        name: '수정 전',
        otherMemberIds: [na.id, da.id],
        sourceGroup: { id: visible.id, version: visible.version },
      },
      409,
    ),
    'GROUP_CHANGED',
  )
  // The omitted colleague stays out. Replaying never creates a second room.
  const invited = direct(edited, da.id)
  const command = { 'Idempotency-Key': randomUUID() }
  const createdRoom = await gaClient.post('/rooms', invited, 201, command)
  assert.deepEqual([...createdRoom.memberIds].sort(), [ga.id, da.id].sort())
  assert.equal((await gaClient.post('/rooms', invited, 201, command)).id, createdRoom.id)
  assert.deepEqual(
    await admin.patch(path + group.id, body, group.etag, 200, { 'Idempotency-Key': key }),
    edited,
  )
  assert.equal(edited.description, null)
  assert.equal(edited.leaderId, ga.id)
  assert.equal(edited.memberIds.includes(ra.id), false)

  // A departed member leaves every view and cannot be added again.
  const naRecord = await admin.get('/admin/members/' + na.id)
  await admin.patch('/admin/members/' + na.id, { status: 'departed' }, naRecord.etag)
  assert.equal(await gaClient.post('/rooms', direct(edited, na.id), 409), 'GROUP_CHANGED')
  const [current] = (await admin.get('/admin/groups')).items
  assert.deepEqual([...current.memberIds].sort(), [ga.id, da.id].sort())
  assert.equal((await gaClient.get('/groups')).items[0].memberIds.includes(na.id), false)
  assert.equal(
    await admin.patch(path + group.id, { memberIds: [na.id] }, current.etag, 422),
    'INVALID_MEMBER',
  )

  const spare = await admin.post('/admin/groups', { name: '사내 동호회', memberIds: [ga.id, da.id] })
  await admin.request('DELETE', path + spare.id, undefined, 412, { 'If-Match': '"v99"' })
  await admin.request('DELETE', path + spare.id, undefined, 204, { 'If-Match': spare.etag })
  assert.equal(await gaClient.post('/rooms', direct(spare, da.id), 409), 'GROUP_CHANGED')
  assert.equal((await gaClient.get('/rooms')).items.length, 1)
  assert.equal((await admin.get('/admin/groups')).items.length, 1)
  const history = (await admin.get('/admin/change-history?category=group')).items.map((c) => c.action)
  assert.deepEqual([...new Set(history)].sort(), ['created', 'deleted', 'updated'])

  // Admin screen: the 그룹 tab inside 조직·계정, creation and deletion.
  const page = await browser.newPage()
  const member = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const button = (target, name) => target.getByRole('button', { name, exact: typeof name === 'string' })
  try {
    await loginPage(page, origin, { [leader.email]: newPassword }, leader.email, '/admin')
    await button(page, '조직·계정').click()
    await button(page.getByRole('group', { name: '구성원 보기' }), '그룹').click()
    await expect(page.getByRole('heading', { name: '그룹 1개' })).toBeVisible()
    await button(page, '새 그룹').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('모든 구성원이 주소록에서 볼 수 있어요.')
    await dialog.getByLabel('그룹 이름').fill('보안 점검반')
    await dialog.getByLabel('설명').fill('분기별 점검')
    await expect(peopleField(dialog, '그룹장')).toBeDisabled()
    await choosePeople(peopleField(dialog, '구성원'), '다온', '가람')
    await chooseOne(dialog, '그룹장', '다온')
    await button(dialog, '만들기').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('그룹을 만들었어요.')).toBeVisible()
    await button(page, /보안 점검반/).click()
    const detail = page.getByRole('region', { name: '그룹 상세' })
    await expect(detail.getByText('그룹장')).toBeVisible()
    await expect(detail.getByText('분기별 점검')).toBeVisible()

    // Address book: the group filters the list and starts a group chat with the existing flow.
    await loginPage(member, origin, { [ga.email]: gaPassword }, ga.email)
    const groupList = '**/v1/groups*'
    await member.route(groupList, (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }))
    await button(member, '더보기').click()
    await button(member.getByRole('dialog', { name: '더보기' }), '주소록').click()
    // Narrow screens keep the teams and groups folded in one line.
    const fold = member.locator('.msw-org-fold')
    await fold.click()
    await expect(member.getByText('그룹을 불러오지 못했어요.')).toBeVisible()
    await expect(member.locator('.msw-person b', { hasText: /^다온$/ })).toBeVisible()
    await member.unroute(groupList)
    await button(member, '다시 시도').click()
    await button(member.getByRole('list', { name: '그룹' }), /신제품 TF/).click()
    await expect(member.locator('.msw-person b', { hasText: /^다온$/ })).toBeVisible()
    await expect(member.locator('.msw-person b', { hasText: /^라온$/ })).toHaveCount(0)
    const groupAction = member.locator('.msw-address-head')
    await button(groupAction, '1:1 대화').click()
    const room = member.getByRole('dialog')
    // Only one other visible member (다온) remains, so the 1:1 flow opens.
    await expect(room.getByRole('checkbox', { name: /다온/ })).toBeChecked()
    await expect(button(room, '1:1 대화 시작')).toBeEnabled()
    await expect(room.getByLabel('대화방 이름')).toHaveCount(0)
    await button(room, '취소').click()
    await fold.click()
    await button(member.getByRole('list', { name: '그룹' }), /보안 점검반/).click()
    await expect(button(groupAction, '1:1 대화')).toBeEnabled()
  } finally {
    await page.close()
    await member.close()
  }

  // Group chat with ≥2 others: the address book preset reuses POST /rooms.
  const trio = await admin.post('/admin/groups', { name: '세 명 모임', memberIds: [ga.id, da.id, leader.id] })
  const viewer = await browser.newPage()
  try {
    await loginPage(viewer, origin, { [ga.email]: gaPassword }, ga.email)
    await button(viewer, '주소록').click()
    await button(viewer.getByRole('list', { name: '그룹' }), /세 명 모임/).click()
    await button(viewer.locator('.msw-address-head'), '그룹 대화').click()
    const dialog = viewer.getByRole('dialog')
    await expect(dialog.getByLabel('대화방 이름')).toHaveValue('세 명 모임')
    const chosen = dialog.getByRole('checkbox', { name: /다온/ })
    await chosen.uncheck()
    // One remaining person turns the address book group into a 1:1 start.
    await expect(dialog.getByLabel('대화방 이름')).toHaveCount(0)
    await expect(button(dialog, '1:1 대화 시작')).toBeEnabled()
    const updated = await admin.patch(path + trio.id, { name: '변경된 모임' }, trio.etag)
    await expect(chosen).not.toBeChecked()
    await chosen.check()
    await expect(dialog.getByLabel('대화방 이름')).toHaveValue(updated.name)
    const created = viewer.waitForResponse(
      (r) => r.url().endsWith('/v1/rooms') && r.request().method() === 'POST',
    )
    await button(dialog, '대화 시작').click()
    const response = await created
    assert.equal(response.status(), 201)
    assert.deepEqual(response.request().postDataJSON().sourceGroup, { id: trio.id, version: updated.version })
    const room = await response.json()
    assert.equal(room.kind, 'group')
    assert.deepEqual([...room.memberIds].sort(), [ga.id, da.id, leader.id].sort())
    await expect(dialog).toHaveCount(0)
  } finally {
    await viewer.close()
  }
}
