import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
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
      rules: { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] },
    },
    200,
    match(await admin.get('/admin/policies/approval')),
  )
  const { version } = (await author.get('/me/policies')).approval
  const submit = async (title) => {
    const draft = await author.post('/approvals', { title, body: title })
    const stages = [first, last].map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))
    await author.post(`/approvals/${draft.id}/submit`, { policyVersion: version, stages }, 200, match(draft))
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

  const approved = await submit('모니터 구매')
  assert.deepEqual(await alerts(first, approved), [request])
  await decide(first, approved, 0, { decision: 'approve' })
  assert.deepEqual(await alerts(last, approved), [request])
  await decide(last, approved, 1, { decision: 'approve' })
  const rejected = await submit('의자 구매')
  await decide(first, rejected, 0, { decision: 'reject', reason: '예산 확인이 필요해요' })

  // The author reads the decision and whoever made it last.
  // Alerts from submission and earlier steps do not turn into the outcome.
  const outcome = async (id) => (await alerts(author, id)).filter((item) => item.result || item.person)
  assert.deepEqual(await outcome(approved), [
    { category: 'approvalResult', person: '라온', result: 'approved' },
  ])
  assert.deepEqual(await outcome(rejected), [
    { category: 'approvalResult', person: '나래', result: 'rejected' },
  ])
  // A request keeps naming the author after the document is decided.
  assert.deepEqual(
    (await alerts(first, rejected)).filter((item) => item.category === 'approvalRequest'),
    [request],
  )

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
