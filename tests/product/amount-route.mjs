import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish } from './home.mjs'
import { loginPage } from './managed-login.mjs'
import { choosePeople, draftStep, peopleField } from './people.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seq = (...people) => people.map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))

/** Someone on the company's amount route files a document of that amount: the others approve it. */
export async function amountRoute(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '금액 결재선')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const [author, second, third] = await Promise.all(
    [
      ['ga', '가람'],
      ['na', '나래'],
      ['da', '다온'],
    ].map(([id, name]) => admin.colleague(id, name, [team.id], { leadTeamIds: [team.id] })),
  )
  const parallel = { mode: 'parallel', approverIds: [author.id, second.id, third.id] }
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'parallel', 'amountRoute', 'reference'],
    parallelRule: 'all',
    amountRoutes: [
      { minKrw: 0, maxExclusiveKrw: 1000, stages: seq(author) },
      { minKrw: 1000, maxExclusiveKrw: 2000, stages: seq(author, second) },
      { minKrw: 2000, maxExclusiveKrw: 9000, stages: [parallel, ...seq(admin)] },
      {
        minKrw: 9000,
        maxExclusiveKrw: null,
        stages: [{ mode: 'parallel', approverIds: [author.id, second.id] }],
      },
    ],
  })
  const { version } = (await author.get('/me/policies')).approval
  const write = (client, title, amountKrw) => client.post('/approvals', { title, body: '', amountKrw })
  const act = (client, doc, action, more = {}, status = 200) =>
    client.post(`/approvals/${doc.id}/${action}`, { policyVersion: version, ...more }, status, match(doc))
  const preview = async (client, amount) => {
    const { source, stages } = await act(client, await write(client, '확인', amount), 'route-preview')
    return [source, stages]
  }

  // A step that was only the author disappears, and one step of several keeps the others.
  assert.deepEqual(await preview(author, 1500), ['policy', seq(second)])
  assert.deepEqual(await preview(author, 5000), [
    'policy',
    [{ mode: 'parallel', approverIds: [second.id, third.id] }, ...seq(admin)],
  ])
  assert.deepEqual(await preview(author, 9000), ['policy', seq(second)], 'one person is no longer together')
  assert.deepEqual(await preview(third, 1500), ['policy', seq(author, second)])
  const sent = await act(author, await write(author, '노트북 구매', 1500), 'submit', { source: 'policy' })
  assert.deepEqual(
    sent.steps.map(({ order, approverId, state }) => [order, approverId, state]),
    [[1, second.id, 'active']],
  )
  // The rest is still the company's choice.
  const other = await write(author, '다른 결재자', 1500)
  assert.equal(await act(author, other, 'submit', { stages: seq(third) }, 422), 'INVALID_ROUTE')

  // Nobody is left: the author chooses, never themselves, and nothing is filed without an approver.
  assert.deepEqual(await preview(author, 500), ['author', []])
  const alone = await write(author, '소모품 구매', 500)
  assert.equal(await act(author, alone, 'submit', {}, 422), 'INVALID_ROUTE')
  assert.equal(await act(author, alone, 'submit', { stages: seq(author) }, 422), 'INVALID_ROUTE')
  const chosen = { stages: seq(third), source: 'author' }
  assert.equal((await act(author, alone, 'submit', chosen)).steps[0].approverId, third.id)

  await screens(browser, origin, { author, write })
}

async function screens(browser, origin, { author, write }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await loginPage(page, origin, { [author.email]: author.password }, author.email)
    const route = draftStep(page, '결재선', '요청')
    const button = (name) => route.getByRole('button', { name, exact: true })
    const show = async (title, amount) => {
      await write(author, title, amount)
      await page.goto(origin + '/app')
      await page.locator('nav').getByRole('button', { name: '결재', exact: true }).first().click()
      await page.getByRole('button', { name: '내 기안', exact: true }).click()
      await page
        .getByRole('button', { name: new RegExp(title) })
        .first()
        .click()
    }
    await show('본인을 뺀 결재선', 1500)
    // The steps show who approves from the start, with no one to choose.
    await expect(route.getByText('금액 기준으로 지정된 결재선')).toBeVisible()
    await expect(route.locator('.biz-person')).toHaveText([/나래.*1단계/])
    await expect(peopleField(route, '결재자')).toHaveCount(0)
    await button('다음').click()
    await expect(button('결재 요청')).toBeVisible()
    // The last check says what is asked for and who answers.
    await expect(route.locator('.biz-inset').first()).toHaveText(/^본인을 뺀 결재선.*1,500원$/)
    await expect(route.locator('dl')).toHaveText(/^결재자\s*나래$/)

    await show('직접 고르는 결재선', 500)
    await expect(peopleField(route, '결재자')).toBeVisible()
    await expect(route.getByText('금액 기준으로 지정된 결재선')).toHaveCount(0)
    await choosePeople(peopleField(route, '결재자'), '다온')
    await button('다음').click()
    await expect(route.locator('dl')).toHaveText(/^결재자\s*다온$/)
    await button('결재 요청').click()
    await expect(route).toHaveCount(0)
    const [doc] = (await author.get('/approvals?box=sent&limit=100')).items
    assert.equal(doc.title, '직접 고르는 결재선')
  } finally {
    await context.close()
  }
}
