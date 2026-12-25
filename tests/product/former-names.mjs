import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'
import { peopleField, peopleList } from './people.mjs'

const timeZone = 'Asia/Seoul'
const list = '/inactive-members?limit=100'

// Records keep the real name of whoever wrote them after that person left or was suspended.
// Only the name goes out, only within the company, and nobody can choose them again.
export async function formerNames(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '이름 유지')
  const outsider = await freshCompany(origin, operator, keys.owner, '다른 회사')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const me = await admin.colleague('ga', '가람', [team.id], { leadTeamIds: [team.id] })
  const gone = await admin.colleague('na', '나래', [team.id])
  const held = await admin.colleague('ra', '라온', [team.id])
  const seq = (id) => ({ mode: 'sequential', approverIds: [id] })
  const match = (row) => ({ 'If-Match': row.etag })
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date())

  // What both of them leave behind.
  await gone.post(`/teams/${team.id}/tasks`, { title: '견적 정리', assigneeId: held.id })
  const room = await me.post('/rooms', {
    kind: 'group',
    name: '자료 확인',
    otherMemberIds: [gone.id, held.id],
  })
  for (const [client, body] of [
    [gone, '정리한 자료예요'],
    [held, '확인했어요'],
  ])
    await client.post(`/rooms/${room.id}/messages`, { clientMessageId: randomUUID(), body })
  await admin.request(
    'PUT',
    '/admin/policies/approval',
    {
      effectiveFrom: today,
      reason: '이름 유지',
      rules: { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] },
    },
    200,
    match(await admin.get('/admin/policies/approval')),
  )
  const { version } = (await gone.get('/me/policies')).approval
  const draft = await gone.post('/approvals', { title: '비품 구매', body: '모니터 두 대' })
  const route = { policyVersion: version, stages: [seq(me.id), seq(held.id)] }
  await gone.post(`/approvals/${draft.id}/submit`, route, 200, match(draft))
  const filed = await me.get('/approvals/' + draft.id)
  await me.post(
    `/approvals/${draft.id}/decisions`,
    { stepId: filed.steps[0].id, decision: 'approve' },
    200,
    match(filed),
  )

  assert.deepEqual((await me.get(list)).items, [])
  const status = async (id, change) => {
    const { etag } = await admin.get('/admin/members/' + id)
    await admin.patch('/admin/members/' + id, change, etag)
  }
  const back = {
    status: 'active',
    teamIds: [team.id],
    roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
  }
  await status(held.id, { status: 'suspended' })
  await status(gone.id, { status: 'departed', handoverId: me.id })
  // Issued but never signed in: still unknown to colleagues.
  const waiting = await admin.post('/admin/accounts', {
    accounts: [
      {
        username: 'da',
        personalEmail: 'da@example.com',
        displayName: '다온',
        teamIds: [team.id],
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
      },
    ],
  })

  // Exactly the ID and the name, in name order.
  const former = [
    { id: gone.id, displayName: '나래' },
    { id: held.id, displayName: '라온' },
  ]
  assert.deepEqual((await me.get(list)).items, former)
  const first = await me.get('/inactive-members?limit=1')
  assert.deepEqual(first.items, [former[0]])
  const second = await me.get('/inactive-members?limit=1&cursor=' + encodeURIComponent(first.nextCursor))
  assert.deepEqual(second, { items: [former[1]], nextCursor: null })
  // Neither can be chosen, and another company or a signed-out browser learns nothing.
  const active = (await me.get('/members?limit=100')).items.map((person) => person.id)
  for (const id of [gone.id, held.id, waiting.accounts[0].id]) assert.ok(!active.includes(id))
  assert.deepEqual((await outsider.get(list)).items, [])
  await outsider.get(list, 409, { 'X-Membership-Id': me.id })
  await gone.get(list, 401)
  await api(origin).get(list, 401, { 'X-Membership-Id': me.id })

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ko-KR',
    timezoneId: timeZone,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const dialog = page.getByRole('dialog')
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  try {
    await loginPage(page, origin, { [me.email]: me.password }, me.email)
    await button('업무').click()
    await button('견적 정리').click()
    await expect(dialog.locator('.mg-update-info')).toContainText('생성자: 나래')
    // The assignee stays selected by name and is not among the people offered next.
    const assignee = peopleField(dialog, '담당자')
    await expect(assignee).toHaveText('라온')
    await assignee.click()
    await expect(peopleList(page, '담당자').getByRole('listitem')).toHaveText([
      '미지정',
      '라온선택 불가',
      '가람 (나)',
    ])
    await page.keyboard.press('Escape')
    await button('취소', dialog).click()

    await button('대화').click()
    await page
      .getByRole('button', { name: /자료 확인/ })
      .first()
      .click()
    for (const [name, body] of [
      ['나래', '정리한 자료예요'],
      ['라온', '확인했어요'],
    ])
      await expect(page.locator('[data-seq]').filter({ hasText: body })).toContainText(name)

    await button('결재').click()
    await page.getByText('처리 내역', { exact: true }).click()
    const row = page.getByRole('button').filter({ hasText: '비품 구매' })
    await expect(row).toContainText('나래')
    await row.click()
    await expect(page.locator('.biz-person')).toContainText('나래')
    await expect(page.getByText(/2단계 · 라온/)).toBeVisible()
    await expect(page.getByText('이전 구성원')).toHaveCount(0)

    // Losing only these names never holds the workspace back.
    const former = (url) => url.pathname === '/v1/inactive-members'
    await page.route(former, (route) => route.fulfill({ status: 500, json: {} }))
    await page.reload()
    await button('업무').click()
    await button('견적 정리').click()
    await expect(dialog.locator('.mg-update-info')).toContainText('생성자: 이전 구성원')
    await expect(assignee).toHaveText('이전 구성원')
    await page.unroute(former)

    // Someone suspended while the task is open leaves the list, not the record.
    await status(held.id, back)
    await page.reload()
    await button('업무').click()
    await button('견적 정리').click()
    await assignee.click()
    const offered = peopleList(page, '담당자').getByRole('listitem')
    await expect(offered).toHaveText(['미지정', '가람 (나)', '라온'])
    await status(held.id, { status: 'suspended' })
    await expect(offered).toHaveText(['미지정', '라온선택 불가', '가람 (나)'])
    await expect(assignee).toHaveText('라온')
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }

  // Back at work, the person is an ordinary colleague again.
  await status(held.id, back)
  assert.deepEqual((await me.get(list)).items, [former[0]])
}
