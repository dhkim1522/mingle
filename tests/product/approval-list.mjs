import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { filterField, filterOption, pickFilter } from './list-filter.mjs'
import { loginPage } from './managed-login.mjs'
import { publish } from './home.mjs'

/** Which boxes, documents and statuses of 결재 each person sees. */
export async function approvalList(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '결재 목록')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const author = await admin.colleague('ga', '가람', [team.id])
  const first = await admin.colleague('na', '나래', [team.id])
  const second = await admin.colleague('ra', '라온', [team.id])
  const reader = await admin.colleague('da', '다온', [team.id])
  const match = (row) => ({ 'If-Match': row.etag })
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'reference', 'delegation'],
    parallelRule: 'all',
    amountRoutes: [],
  })
  const { version } = (await author.get('/me/policies')).approval
  const submit = async (client, title, approvers, referenceIds = []) => {
    const draft = await client.post('/approvals', { title, body: title, amountKrw: 86000 })
    const stages = approvers.map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))
    return client.post(
      `/approvals/${draft.id}/submit`,
      { policyVersion: version, stages, referenceIds },
      200,
      match(draft),
    )
  }
  const decide = async (client, { id }, decision) => {
    const doc = await client.get('/approvals/' + id)
    const { id: stepId } = doc.steps.find((step) => step.state === 'active')
    const reason = decision === 'reject' ? { reason: '다시 확인해 주세요.' } : {}
    return client.post(`/approvals/${id}/decisions`, { stepId, decision, ...reason }, 200, match(doc))
  }
  const box = async (client, name) => {
    const { items, approver } = await client.get('/approvals?box=' + name)
    return { titles: items.map((item) => item.title), approver, items }
  }

  // Nobody has asked anyone yet.
  assert.equal((await box(author, 'inbox')).approver, false)
  const draft = await author.post('/approvals', { title: '쓰다 만 기안', body: '' })
  assert.equal((await author.get('/approvals/' + draft.id)).submittedAt, undefined)

  const done = await submit(author, '승인된 문서', [first, second], [reader.id])
  await decide(first, done, 'approve')
  const { submittedAt } = await decide(second, done, 'approve')
  assert.equal(submittedAt, done.submittedAt, '처리해도 작성 날짜는 바뀌지 않습니다')
  const refused = await submit(author, '반려된 문서', [first, second], [reader.id])
  await decide(first, refused, 'reject')
  const recalled = await submit(author, '회수한 문서', [first])
  await author.post(
    `/approvals/${recalled.id}/withdraw`,
    undefined,
    200,
    match(await author.get('/approvals/' + recalled.id)),
  )
  const halfway = await submit(author, '진행 중인 문서', [first, second], [reader.id])
  await decide(first, halfway, 'approve')
  const own = await submit(first, '결재자가 쓴 문서', [second])
  await decide(second, own, 'approve')
  await submit(author, '기다리는 문서', [first])

  // 처리 내역 holds documents this person was asked about, never their own or the ones they only read.
  assert.deepEqual((await box(first, 'history')).titles, [
    '진행 중인 문서',
    '회수한 문서',
    '반려된 문서',
    '승인된 문서',
  ])
  assert.deepEqual((await box(second, 'history')).titles, ['결재자가 쓴 문서', '반려된 문서', '승인된 문서'])
  assert.deepEqual((await box(author, 'history')).titles, [])
  assert.deepEqual((await box(reader, 'history')).titles, [])
  assert.deepEqual((await box(first, 'inbox')).titles, ['기다리는 문서'])
  for (const [client, approver] of [
    [first, true],
    [second, true],
    [author, false],
    [reader, false],
  ])
    assert.equal((await box(client, 'inbox')).approver, approver)

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Seoul',
    locale: 'ko-KR',
  })
  try {
    const open = async (person) => {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      await context.clearCookies()
      await loginPage(page, origin, { [person.email]: person.password }, person.email)
      await page.locator('nav').getByRole('button', { name: '결재', exact: true }).first().click()
      const tabs = page.getByRole('group', { name: '결재함' }).getByRole('button')
      return { page, tabs, rows: page.locator('.biz-list > button'), state: filterField(page, '결재 상태') }
    }
    const today = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' })
    const day = today.format(new Date(done.submittedAt))
    const shot = async (page, name) => {
      const dir = process.env.MINGLE_TEST_SHOTS
      if (!dir) return
      for (const [width, height] of [
        [390, 844],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(300)
        await page.screenshot({ path: `${dir}/${name}-${width}.png` })
      }
    }

    // Someone nobody asked starts at their own documents and has no empty 결재 대기.
    const mine = await open(author)
    await expect(mine.tabs).toHaveText(['내 기안', '참조'])
    await expect(mine.tabs.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(mine.rows).toHaveCount(6)
    // The draft is on top and has no date. The others show the date alone, without the amount.
    await expect(mine.rows.first()).toHaveText('쓰다 만 기안작성 중')
    await expect(mine.rows.nth(1)).toHaveText(`기다리는 문서${day}결재 중`)
    await mine.state.click()
    const offered = mine.page.getByRole('menuitemradio')
    await expect(offered).toHaveText(['모든 상태', '작성 중', '결재 중', '승인 완료', '반려', '취소'])
    // The choices look like the labels in the rows.
    await expect(offered.nth(4).locator('.mg-badge')).toHaveAttribute('data-tone', 'rose')
    await mine.page.keyboard.press('Escape')
    await shot(mine.page, 'list-member')
    await pickFilter(mine.page, '결재 상태', '취소')
    await expect(mine.rows).toHaveText([`회수한 문서${day}회수`])
    await pickFilter(mine.page, '결재 상태', '승인 완료')
    await expect(mine.rows).toHaveText([`승인된 문서${day}승인 완료`])
    await mine.page.getByLabel('제목 검색').fill('없는 문서')
    await expect(mine.page.getByText('검색 결과가 없어요')).toBeVisible()
    // The first request brings 결재 대기 to a page that is already open. The person stays where they were,
    // although they never chose a box, and keeps the filter and the search.
    await submit(first, '처음 받은 결재', [author])
    await expect(mine.tabs).toHaveText(['결재 대기', '내 기안', '처리 내역', '참조'])
    await expect(mine.tabs.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await expect(mine.state).toHaveText('승인 완료')
    await mine.page.getByLabel('제목 검색').fill('')
    await expect(mine.rows).toHaveText([`승인된 문서${day}승인 완료`])

    // Another box starts without the filter and the search of this one.
    await mine.tabs.last().click()
    await expect(mine.state).toHaveText('모든 상태')
    await expect(mine.page.getByLabel('제목 또는 작성자 검색')).toHaveValue('')
    await expect(mine.page.getByText('문서가 없어요')).toBeVisible()

    // A phone keeps one icon beside the search. What is chosen stands above the list and is pressed to take it back.
    await mine.tabs.nth(1).click()
    await mine.page.setViewportSize({ width: 390, height: 844 })
    await expect(mine.state).toHaveCount(0)
    await mine.page.getByRole('button', { name: '필터', exact: true }).click()
    await filterOption(mine.page, '반려').click()
    await expect(mine.rows).toHaveText([`반려된 문서${day}반려`])
    await mine.page.getByRole('button', { name: '반려 필터 해제' }).click()
    await expect(mine.rows).toHaveCount(6)
    await expect(mine.page.getByRole('button', { name: /필터 해제$/ })).toHaveCount(0)

    await mine.page.close()

    // A reader sees the real status of a document.
    const reading = await open(reader)
    await expect(reading.tabs).toHaveText(['내 기안', '참조'])
    await reading.tabs.last().click()
    await expect(reading.rows).toHaveText([
      `진행 중인 문서가람 · ${day}결재 중`,
      `반려된 문서가람 · ${day}반려`,
      `승인된 문서가람 · ${day}승인 완료`,
    ])
    await reading.page.close()

    const asked = await open(first)
    // Until the boxes are known their place is kept empty, and the list does not move when they come.
    const roles = (url) => url.pathname === '/v1/approvals' && url.searchParams.get('limit') === '1'
    const bar = asked.page.locator('.biz-tabs')
    let answer
    const held = new Promise((resolve) => (answer = resolve))
    await asked.page.route(roles, async (route) => {
      await held
      await route.continue()
    })
    await asked.page.reload()
    await asked.page.locator('nav').getByRole('button', { name: '결재', exact: true }).first().click()
    await expect(bar).toBeHidden()
    const { height: kept } = await bar.boundingBox()
    answer()
    await expect(asked.tabs).toHaveCount(4)
    assert.equal(kept, (await bar.boundingBox()).height)
    await asked.page.unroute(roles)
    await expect(asked.tabs).toHaveText(['결재 대기', '내 기안', '처리 내역', '참조'])
    await expect(asked.rows).toHaveText([`기다리는 문서가람 · ${day}`])
    await expect(asked.state).toHaveCount(0)
    await asked.tabs.nth(2).click()
    await expect(asked.rows).toHaveCount(4)
    await asked.state.click()
    const choices = asked.page.getByRole('menuitemradio')
    await expect(choices).toHaveText(['모든 상태', '결재 중', '승인 완료', '반려', '취소'])
    await asked.page.keyboard.press('Escape')
    await shot(asked.page, 'list-history')
    await asked.page.close()
  } finally {
    await context.close()
  }

  // Being trusted with someone's approvals also counts, even after it was taken back.
  const grant = await first.post('/me/delegations', {
    delegateId: reader.id,
    scope: 'all',
    fromTime: new Date(Date.now() - 60000).toISOString(),
    toTime: new Date(Date.now() + 3600000).toISOString(),
  })
  assert.equal((await box(reader, 'inbox')).approver, true)
  await first.post(`/me/delegations/${grant.id}/revoke`, undefined, 200, match(grant))
  assert.equal((await box(reader, 'inbox')).approver, true)
}
