import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { openLive } from './capacity.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'

// An approval alert says what happened and who did it, so the document need not be opened to find out.
export async function approvalNotices(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '결재 알림')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const author = await admin.colleague('ga', '가람', [team.id])
  const first = await admin.colleague('na', '나래', [team.id])
  const last = await admin.colleague('ra', '라온', [team.id])
  const match = (row) => ({ 'If-Match': row.etag })
  await admin.request(
    'PUT',
    '/admin/policies/approval',
    {
      effectiveFrom: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
      reason: '결재 알림',
      rules: {
        enabledModes: ['sequential', 'parallel', 'reference', 'delegation'],
        parallelRule: 'all',
        amountRoutes: [],
      },
    },
    200,
    match(await admin.get('/admin/policies/approval')),
  )
  const { version } = (await author.get('/me/policies')).approval
  const steps = [first, last].map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))
  const submit = async (title, stages = steps, referenceIds = []) => {
    const draft = await author.post('/approvals', { title, body: title })
    const input = { policyVersion: version, stages, referenceIds }
    await author.post(`/approvals/${draft.id}/submit`, input, 200, match(draft))
    return draft.id
  }
  const decide = async (client, id, step, body) => {
    const doc = await client.get('/approvals/' + id)
    const input = { stepId: doc.steps[step].id, ...body }
    await client.post(`/approvals/${id}/decisions`, input, 200, match(doc))
  }
  const alerts = async (client, id) =>
    (await client.get('/notifications')).items
      .filter((item) => item.targetId === id)
      .map(({ category, person, result }) => ({ category, person, result }))
  const request = { category: 'approvalRequest', person: '가람', result: undefined }
  const result = (person, state) => ({ category: 'approvalResult', person, result: state })

  const approved = await submit('모니터 구매')
  assert.deepEqual(await alerts(first, approved), [request])
  assert.deepEqual(await alerts(last, approved), [], 'not their turn yet')
  assert.deepEqual(await alerts(author, approved), [], 'nobody is told what they just did')
  await decide(first, approved, 0, { decision: 'approve' })
  assert.deepEqual(await alerts(last, approved), [request])
  assert.deepEqual(await alerts(first, approved), [request], 'their own approval is no news')
  assert.deepEqual(await alerts(author, approved), [], 'nothing is decided yet')
  await decide(last, approved, 1, { decision: 'approve' })
  assert.deepEqual(await alerts(last, approved), [request])
  assert.deepEqual(await alerts(first, approved), [result('라온', 'approved'), request])
  const rejected = await submit('의자 구매')
  await decide(first, rejected, 0, { decision: 'reject', reason: '예산 확인이 필요해요' })

  // The author reads the decision and whoever made it last, once.
  assert.deepEqual(await alerts(author, approved), [result('라온', 'approved')])
  assert.deepEqual(await alerts(author, rejected), [result('나래', 'rejected')])
  // A request keeps naming the author after the document is decided.
  assert.deepEqual(
    (await alerts(first, rejected)).filter((item) => item.category === 'approvalRequest'),
    [request],
  )
  await together({ origin, admin, author, first, last, submit, decide, alerts, request })

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await loginPage(page, origin, { [author.email]: author.password }, author.email)
    await page.getByRole('button', { name: /^알림/ }).click()
    const row = (title) => page.locator('.msw-notice-row').filter({ hasText: title })
    await expect(row('모니터 구매').filter({ hasText: '결재 승인 · 라온 · ' })).toHaveCount(1)
    await expect(row('의자 구매').filter({ hasText: '결재 반려 · 나래 · ' })).toHaveCount(1)
  } finally {
    await context.close()
  }
}

// Several people asked at once, a delegate, someone in reference, and screens that are open elsewhere.
async function together({ origin, admin, author, first, last, submit, decide, alerts, request }) {
  const [reader, delegate] = await Promise.all([
    admin.colleague('ma', '마루', []),
    admin.colleague('ba', '바다', []),
  ])
  await last.post('/me/delegations', {
    delegateId: delegate.id,
    scope: 'all',
    fromTime: new Date(Date.now() - 60_000).toISOString(),
    toTime: new Date(Date.now() + 3_600_000).toISOString(),
  })
  const stages = [
    { mode: 'parallel', approverIds: [first.id, last.id] },
    { mode: 'sequential', approverIds: [admin.id] },
  ]
  const id = await submit('공용 장비', stages, [reader.id])
  for (const person of [first, last, delegate]) assert.deepEqual(await alerts(person, id), [request])
  const shared = await alerts(reader, id)
  assert.equal(shared.length, 1)
  const step = async (person) =>
    (await author.get('/approvals/' + id)).steps.findIndex((s) => s.approverId === person.id)
  // One of two agrees. The other was asked already, and nothing is decided for anybody else.
  // Their open screens follow all the same.
  const heard = []
  const screens = []
  for (const person of [author, reader, last, first])
    screens.push(
      await openLive(origin, person, ({ type }) => type === 'approval.changed' && heard.push(person.id)),
    )
  try {
    await decide(first, id, await step(first), { decision: 'approve' })
    await expect.poll(() => new Set(heard).size, { timeout: 8000 }).toBe(4)
  } finally {
    for (const screen of screens) screen.close()
  }
  for (const person of [first, last, delegate]) assert.deepEqual(await alerts(person, id), [request])
  assert.deepEqual(await alerts(author, id), [])
  assert.equal((await alerts(reader, id)).length, 1)
  await decide(last, id, await step(last), { decision: 'approve' })
  assert.deepEqual(await alerts(admin, id), [request])
  assert.deepEqual(await alerts(author, id), [])
  await decide(admin, id, await step(admin), { decision: 'approve' })
  assert.deepEqual(
    (await alerts(author, id)).map((item) => item.result),
    ['approved'],
  )
  assert.equal((await alerts(reader, id)).length, 2)
  assert.deepEqual(await alerts(admin, id), [request])

  // Taking a document back tells whoever was asked, not the author.
  const back = await submit('회수할 기안')
  const doc = await author.get('/approvals/' + back)
  await author.post(`/approvals/${back}/withdraw`, undefined, 200, { 'If-Match': doc.etag })
  assert.deepEqual(await alerts(author, back), [])
  assert.equal((await alerts(first, back)).length, 2)
}
