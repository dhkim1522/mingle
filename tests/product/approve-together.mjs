import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { loginPage } from './managed-login.mjs'

/** Several waiting documents are approved or rejected together after ‘일괄 처리’. */
export async function approveTogether(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '일괄 처리')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const author = await admin.colleague('ga', '가람', [team.id])
  const other = await admin.colleague('na', '나래', [team.id])
  const boss = await admin.colleague('ra', '라온', [team.id])
  const away = await admin.colleague('da', '다온', [team.id])
  const match = (row) => ({ 'If-Match': row.etag })
  await admin.request(
    'PUT',
    '/admin/policies/approval',
    {
      effectiveFrom: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
      reason: '일괄 처리',
      rules: { enabledModes: ['sequential', 'delegation'], parallelRule: 'all', amountRoutes: [] },
    },
    200,
    match(await admin.get('/admin/policies/approval')),
  )
  const { version } = (await author.get('/me/policies')).approval
  const submit = async (client, title, extra = {}, approver = boss) => {
    const draft = await client.post('/approvals', { title, body: title, ...extra })
    await client.post(
      `/approvals/${draft.id}/submit`,
      { policyVersion: version, stages: [{ mode: 'sequential', approverIds: [approver.id] }] },
      200,
      match(draft),
    )
    return draft.id
  }
  const state = async (client, id) => (await client.get('/approvals/' + id)).state

  const chair = await submit(author, '의자 구매', { amountKrw: 86000 })
  const desk = await submit(author, '책상 구매')
  const book = await submit(other, '도서 구매')

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await loginPage(page, origin, { [boss.email]: boss.password }, boss.email)
    const button = (name, root = page) => root.getByRole('button', { name, exact: true })
    const dialog = page.getByRole('dialog')
    const box = (title) => page.getByRole('checkbox', { name: title + ' 선택' })
    const all = () => page.getByRole('checkbox', { name: '전체 선택' })
    const shot = async (name) => {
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
    await page.locator('nav').getByRole('button', { name: '결재', exact: true }).first().click()
    const rows = page.locator('.biz-list > *')
    const head = page.locator('.biz-search')
    const search = page.getByRole('searchbox', { name: '제목 또는 작성자 검색' })
    const start = () => button('일괄 처리').click()
    await expect(rows).toHaveCount(3)
    await shot('list')

    // Checkboxes and answers show only when they are needed, and leaving forgets what was picked.
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await start()
    await expect(page.getByRole('heading', { name: '전체 선택' })).toBeVisible()
    await expect(button('승인')).toHaveCount(0)
    await box('의자 구매').check()
    await expect(page.getByRole('heading', { name: '1건 선택' })).toBeVisible()
    await shot('picked')
    await button('취소').click()
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await start()
    await expect(box('의자 구매')).not.toBeChecked()

    // One document asks the same question and has nothing to take out.
    await box('의자 구매').check()
    await button('승인', head).click()
    await expect(dialog.getByRole('heading', { name: '1건을 승인할까요?' })).toBeVisible()
    await expect(dialog.getByRole('listitem')).toHaveText('의자 구매가람 · 86,000원')
    await expect(button('의자 구매 빼기', dialog)).toHaveCount(0)
    await button('취소', dialog).click()
    assert.equal(await state(author, chair), 'pending')

    // Taking one out leaves it waiting.
    await box('책상 구매').check()
    await button('승인', head).click()
    await button('책상 구매 빼기', dialog).click()
    await expect(dialog.getByRole('heading', { name: '1건을 승인할까요?' })).toBeVisible()
    await button('승인', dialog).click()
    await expect(dialog).toHaveCount(0)
    await expect(rows).toHaveCount(2)
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    assert.equal(await state(author, chair), 'approved')
    assert.equal(await state(author, desk), 'pending')

    // A search narrows what is picked. The rest keeps waiting.
    await start()
    await all().check()
    await expect(page.getByRole('heading', { name: '2건 선택' })).toBeVisible()
    await search.fill('나래')
    await expect(page.getByRole('heading', { name: '1건 선택' })).toBeVisible()
    await button('승인', head).click()
    await expect(dialog.getByRole('listitem')).toHaveCount(1)
    await button('승인', dialog).click()
    await expect(dialog).toHaveCount(0)
    assert.equal(await state(other, book), 'approved')
    assert.equal(await state(author, desk), 'pending')
    await button('검색 지우기').click()
    // One waiting document is opened, not answered in bulk.
    await expect(rows).toHaveCount(1)
    await expect(button('일괄 처리')).toHaveCount(0)

    // A document taken back while the question is open is named with the reason, and the others go through.
    const lamp = await submit(author, '조명 구매')
    const shelf = await submit(other, '선반 구매')
    await expect(rows).toHaveCount(3)
    await start()
    await all().check()
    await button('승인', head).click()
    await expect(dialog.getByRole('heading', { name: '3건을 승인할까요?' })).toBeVisible()
    await shot('confirm')
    await author.post(
      `/approvals/${lamp}/withdraw`,
      undefined,
      200,
      match(await author.get('/approvals/' + lamp)),
    )
    await button('승인', dialog).click()
    await expect(dialog.getByRole('heading', { name: '1건을 승인하지 못했어요' })).toBeVisible()
    await expect(dialog.getByRole('listitem')).toHaveText('조명 구매가람기안자가 문서를 회수했어요.')
    await shot('refused')
    assert.equal(await state(author, lamp), 'withdrawn')
    assert.equal(await state(author, desk), 'approved')
    assert.equal(await state(other, shelf), 'approved')
    await button('확인', dialog).click()
    await expect(rows).toHaveCount(0)

    // Rejecting needs a reason, and every document keeps the same one.
    const rug = await submit(author, '러그 구매')
    const vase = await submit(other, '화병 구매')
    await expect(rows).toHaveCount(2)
    await start()
    await all().check()
    await button('반려', head).click()
    await button('반려', dialog).click()
    await expect(dialog.getByText('반려 사유를 입력해 주세요.')).toBeVisible()
    assert.equal(await state(author, rug), 'pending')
    await dialog.getByLabel('반려 사유').fill('다음 달에 다시 올려 주세요.')
    await shot('reject')
    await button('반려', dialog).click()
    await expect(dialog).toHaveCount(0)
    for (const [client, id] of [
      [author, rug],
      [other, vase],
    ]) {
      const doc = await client.get('/approvals/' + id)
      assert.deepEqual([doc.state, doc.steps[0].reason], ['rejected', '다음 달에 다시 올려 주세요.'])
    }

    // The answer to the first request is lost after it was saved. Trying again does not refuse it.
    const paper = await submit(author, '용지 구매')
    const ink = await submit(author, '잉크 구매')
    await expect(rows).toHaveCount(2)
    let lost = 0
    await page.route('**/decisions', async (route) => {
      if (lost++) return route.continue()
      await route.fetch()
      await route.abort()
    })
    await start()
    await all().check()
    await button('승인', head).click()
    await button('승인', dialog).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(dialog.getByRole('listitem')).toHaveCount(2)
    await button('승인', dialog).click()
    await expect(dialog).toHaveCount(0)
    await page.unroute('**/decisions')
    assert.deepEqual([await state(author, paper), await state(author, ink)], ['approved', 'approved'])

    // The same loss, but the reason is changed before trying again. The first answer stands.
    const mug = await submit(author, '머그컵 구매')
    const pen = await submit(author, '볼펜 구매')
    await expect(rows).toHaveCount(2)
    lost = 0
    await page.route('**/decisions', async (route) => {
      if (lost++) return route.continue()
      await route.fetch()
      await route.abort()
    })
    await start()
    await all().check()
    await button('반려', head).click()
    await dialog.getByLabel('반려 사유').fill('예산을 다시 확인해 주세요.')
    await button('반려', dialog).click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await dialog.getByLabel('반려 사유').fill('예산과 수량을 다시 확인해 주세요.')
    await button('반려', dialog).click()
    await expect(dialog).toHaveCount(0)
    await page.unroute('**/decisions')
    assert.deepEqual([await state(author, mug), await state(author, pen)], ['rejected', 'rejected'])

    // Answering one by one until none is left also ends picking.
    const cup = await submit(author, '컵 구매')
    const plate = await submit(author, '접시 구매')
    await expect(rows).toHaveCount(2)
    await start()
    await expect(page.locator('.biz-tick')).toHaveCount(2)
    for (const id of [cup, plate]) {
      const doc = await author.get('/approvals/' + id)
      await author.post(`/approvals/${id}/withdraw`, undefined, 200, match(doc))
    }
    await expect(rows).toHaveCount(0)
    const spoon = await submit(author, '숟가락 구매')
    await expect(rows).toHaveCount(1)
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await author.post(
      `/approvals/${spoon}/withdraw`,
      undefined,
      200,
      match(await author.get('/approvals/' + spoon)),
    )
    await expect(rows).toHaveCount(0)

    // Documents answered for someone away say so and carry the grant.
    await away.post('/me/delegations', {
      delegateId: boss.id,
      scope: 'all',
      fromTime: new Date(Date.now() - 60000).toISOString(),
      toTime: new Date(Date.now() + 3600000).toISOString(),
    })
    const cover = await submit(author, '표지 인쇄', {}, away)
    const tape = await submit(author, '테이프 구매')
    await page.reload()
    await page.locator('nav').getByRole('button', { name: '결재', exact: true }).first().click()
    await start()
    await all().check()
    await button('승인', head).click()
    await expect(dialog.getByRole('listitem').filter({ hasText: '표지 인쇄' })).toContainText(
      '다온님 대신 승인',
    )
    await expect(dialog.getByRole('listitem').filter({ hasText: '테이프 구매' })).not.toContainText('대신')
    await button('승인', dialog).click()
    await expect(rows).toHaveCount(0)
    assert.equal(await state(author, tape), 'approved')
    const [step] = (await author.get('/approvals/' + cover)).steps
    assert.equal(step.actualActorId, boss.id)
    assert.ok(step.delegationId)
  } finally {
    await context.close()
  }
}
