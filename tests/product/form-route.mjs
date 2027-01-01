import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { fixture, loginPage } from './managed-login.mjs'
import { choosePeople, draftStep, peopleField } from './people.mjs'

const url = '/admin/approval-forms'
const match = (item) => ({ 'If-Match': item.etag })
const seq = (...people) => people.map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())

async function setRules(admin, rules) {
  await admin.request(
    'PUT',
    '/admin/policies/approval',
    {
      effectiveFrom: today(),
      reason: '조직장 자동 지정',
      rules: {
        enabledModes: ['sequential', 'reference', 'delegation'],
        parallelRule: 'all',
        amountRoutes: [],
        ...rules,
      },
    },
    200,
    match(await admin.get('/admin/policies/approval')),
  )
}

/** A form can leave the approval to the leads above its author. The server decides who they are. */
export async function formRouteTest(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '조직장 결재')
  const other = await freshCompany(origin, operator, keys.owner, '다른 조직장')
  const add = (name, parentId) => admin.post('/admin/teams', { name, ...(parentId ? { parentId } : {}) })
  const company = await add('본사')
  const division = await add('제품본부', company.id)
  const part = await add('빈 파트', division.id)
  const team = await add('제품팀', part.id)
  const side = await add('겸직팀')
  const leads = (...teams) => ({ leadTeamIds: teams.map((t) => t.id) })
  const author = await admin.colleague('ga', '가람', [team.id, side.id])
  const lead = await admin.colleague('na', '나래', [team.id], leads(team))
  const boss = await admin.colleague('da', '다온', [division.id], leads(division))
  const chief = await admin.colleague('ra', '라온', [company.id], leads(company))
  const sideLead = await admin.colleague('ma', '마루', [side.id], leads(side))
  const spare = await admin.colleague('ba', '바다', [team.id])
  const loner = await admin.colleague('sa', '사랑', [])
  await setRules(admin)

  // The members' roles and teams change underneath, as an administrator would do between two steps.
  const change = (sql, ...values) => fixture(origin, (db) => db.query(sql, [admin.tenantId, ...values]))
  const setLeads = ({ id }, ...teams) =>
    change(
      `UPDATE members SET roles=jsonb_set(roles,'{leadTeamIds}',$3::jsonb) WHERE tenant_id=$1 AND id=$2`,
      id,
      JSON.stringify(teams.map((t) => t.id)),
    )
  const setStatus = ({ id }, status) =>
    change('UPDATE members SET status=$3 WHERE tenant_id=$1 AND id=$2', id, status)

  const input = {
    name: '자동 결재 양식',
    fields: [
      { id: 'reason', label: '사유', kind: 'text', required: true },
      { id: 'cost', label: '비용', kind: 'amount', required: false },
    ],
    approverIds: [spare.id],
    referenceIds: [],
    active: true,
  }
  const put = (form, body, status = 200) =>
    admin.request('PUT', `${url}/${form.id}`, { ...input, ...body }, status, match(form))

  // Forms start without it. Switching it on keeps the chosen approvers for later.
  let form = await admin.post(url, input, 201)
  assert.equal(form.leadRoute, false)
  assert.ok((await admin.get(url)).items.every((f) => !f.leadRoute))
  assert.deepEqual((await author.get('/approval-forms')).leadApproverIds, [])
  form = await put(form, { leadRoute: true })
  assert.deepEqual([form.leadRoute, form.approverIds], [true, [spare.id]])
  // An app from before this setting leaves it out and must not switch it off.
  form = await put(form, { description: '이전 화면에서 저장' })
  assert.equal(form.leadRoute, true)
  await admin.post(url, { ...input, name: '다른 회사 사람', leadRoute: true, approverIds: [other.id] }, 409)
  // An approver who left is out of sight, so saving works until the leads are switched off again.
  await setStatus(spare, 'suspended')
  form = await put(form, { leadRoute: true, description: '정지된 결재자 보관' })
  assert.deepEqual(form.approverIds, [spare.id])
  assert.equal(await put(form, { leadRoute: false }, 409), 'APPROVER_UNAVAILABLE')
  await setStatus(spare, 'active')

  const { version } = (await author.get('/me/policies')).approval
  const write = (client, title, more = {}) =>
    client.post(
      '/approvals',
      { title, body: '', formId: form.id, formVersion: form.version, values: { reason: '확인' }, ...more },
      201,
    )
  const act = (client, doc, action, body, status = 200) =>
    client.post(`/approvals/${doc.id}/${action}`, { policyVersion: version, ...body }, status, match(doc))
  const approvers = async (client) => (await client.get('/approval-forms')).leadApproverIds
  // What the list promises is what the server puts on the document.
  const expectRoute = async (client, ...people) => {
    assert.deepEqual(
      await approvers(client),
      people.map((p) => p.id),
    )
    const doc = await write(client, '결재선 확인')
    if (people.length) {
      const shown = await act(client, doc, 'route-preview')
      assert.deepEqual([shown.source, shown.stages], ['lead', seq(...people)])
      assert.equal(await act(client, doc, 'route-preview', { stages: seq(spare) }, 409), 'ROUTE_CHANGED')
    } else {
      // Never approved by nobody: the author has to choose.
      assert.equal(await act(client, doc, 'route-preview', {}, 422), 'INVALID_ROUTE')
      assert.equal(await act(client, doc, 'submit', {}, 422), 'INVALID_ROUTE')
      const chosen = client === spare ? chief : spare
      const shown = await act(client, doc, 'route-preview', { stages: seq(chosen) })
      assert.deepEqual([shown.source, shown.stages], ['author', seq(chosen)])
    }
  }
  // The main team first, past a team without a lead, two at most. A second post does not count.
  await expectRoute(author, lead, boss)
  // Authors are skipped where they lead themselves.
  await expectRoute(lead, boss, chief)
  await expectRoute(boss, chief)
  await expectRoute(chief)
  await expectRoute(loner)
  // One person leading two levels approves once, and the walk goes on.
  await setLeads(boss, division, team)
  await setLeads(lead)
  await expectRoute(author, boss, chief)
  await setLeads(chief)
  await expectRoute(author, boss)
  // Several leads of one team settle nothing, even when the author is one of them.
  await setLeads(chief, company)
  await setLeads(lead, team)
  await expectRoute(author)
  await expectRoute(lead)
  await setLeads(boss, division)
  // Above the second approver it does not matter.
  await setLeads(sideLead, company)
  await expectRoute(author, lead, boss)
  await expectRoute(lead)
  await setLeads(sideLead, side)
  // Someone suspended or not signed in yet is no lead.
  await setStatus(lead, 'suspended')
  await expectRoute(author, boss, chief)
  await setStatus(lead, 'active')
  await change(
    `UPDATE accounts SET temporary_until=now()+interval '1 day',signed_in=false WHERE company_id=$1
       AND id=(SELECT account_id FROM members WHERE tenant_id=$1 AND id=$2)`,
    boss.id,
  )
  await expectRoute(author, lead, chief)
  await change(
    `UPDATE accounts SET temporary_until=NULL WHERE company_id=$1
       AND id=(SELECT account_id FROM members WHERE tenant_id=$1 AND id=$2)`,
    boss.id,
  )
  // Teams without a main one give no starting point.
  const primary = (on) =>
    change(
      'UPDATE team_members SET is_primary=$4 WHERE tenant_id=$1 AND member_id=$2 AND team_id=$3',
      author.id,
      team.id,
      on,
    )
  await primary(false)
  await expectRoute(author)
  await primary(true)

  // The lead changed after the review: the old route is refused and nothing is filed.
  const moved = await write(author, '조직장이 바뀐 기안')
  const reviewed = await act(author, moved, 'route-preview', { stages: seq(lead, boss) })
  await setLeads(lead)
  await setLeads(spare, team)
  assert.equal(await act(author, moved, 'submit', { stages: reviewed.stages }, 409), 'ROUTE_CHANGED')
  assert.equal((await author.get('/approvals/' + moved.id)).state, 'draft')
  // Nobody leads any more: the reviewed person must not be filed as the author's own choice.
  for (const person of [spare, boss, chief]) await setLeads(person)
  const alone = { stages: seq(lead), source: 'lead' }
  assert.equal(await act(author, moved, 'submit', alone, 409), 'ROUTE_CHANGED')
  assert.equal((await author.get('/approvals/' + moved.id)).state, 'draft')
  await setLeads(chief, company)
  await setLeads(boss, division)
  await setLeads(spare, team)
  // The draft saved earlier follows whoever leads now. Once filed, the route stays.
  let filed = await act(author, moved, 'submit', { stages: seq(spare, boss), referenceIds: [loner.id] })
  await setLeads(spare)
  await setLeads(lead, team)
  filed = await author.get('/approvals/' + filed.id)
  assert.deepEqual(
    filed.steps.map((s) => [s.order, s.approverId, s.state]),
    [
      [1, spare.id, 'active'],
      [2, boss.id, 'waiting'],
    ],
  )
  // A draft moved to another form follows that form.
  const plain = await admin.post(url, { ...input, name: '직접 고르는 양식' }, 201)
  const switched = await write(author, '양식을 바꾼 기안')
  const onForm = (item, { id, version: formVersion }) =>
    author.patch(
      '/approvals/' + item.id,
      { title: item.title, body: '', formId: id, formVersion, values: { reason: '확인' } },
      item.etag,
    )
  const onPlain = await onForm(switched, plain)
  assert.equal((await act(author, onPlain, 'route-preview', { stages: seq(chief) })).source, 'author')
  const back = await onForm(onPlain, form)
  assert.equal(await act(author, back, 'submit', { stages: seq(chief) }, 409), 'ROUTE_CHANGED')
  // A form edited after the draft was saved asks for the draft first, whatever the route.
  const stale = await write(author, '양식이 바뀐 기안')
  form = await put(form, { description: '다시 저장' })
  assert.equal(await act(author, stale, 'submit', { stages: seq(lead, boss) }, 409), 'FORM_CHANGED')
  // A lead cannot be in reference as well.
  const both = await write(author, '참조 겹침')
  assert.equal(await act(author, both, 'submit', { referenceIds: [boss.id] }, 422), 'INVALID_ROUTE')

  // A lead's delegate answers for them, and the next lead follows.
  const doc = await act(author, await write(author, '위임한 기안'), 'submit', {})
  const grant = await lead.post(
    '/me/delegations',
    {
      delegateId: loner.id,
      scope: 'general',
      fromTime: new Date(Date.now() - 60_000).toISOString(),
      toTime: new Date(Date.now() + 3_600_000).toISOString(),
    },
    201,
  )
  const decide = (client, item, order, more = {}) =>
    client.post(
      `/approvals/${item.id}/decisions`,
      { stepId: item.steps.find((s) => s.order === order).id, decision: 'approve', ...more },
      200,
      match(item),
    )
  const half = await decide(loner, doc, 1, { delegationId: grant.id })
  assert.equal(half.state, 'pending')
  assert.equal((await decide(boss, half, 2)).state, 'approved')

  // The company's amount routes come first. Without sequential approval the author chooses.
  await setRules(admin, {
    enabledModes: ['sequential', 'reference', 'amountRoute'],
    amountRoutes: [{ minKrw: 0, maxExclusiveKrw: null, stages: seq(chief) }],
  })
  const later = (await author.get('/me/policies')).approval.version
  const paid = await write(author, '금액 기안', { values: { reason: '확인', cost: 1000 } })
  const byAmount = await act(author, paid, 'route-preview', { policyVersion: later })
  assert.deepEqual([byAmount.source, byAmount.stages], ['policy', seq(chief)])
  const free = await act(author, await write(author, '금액 없음'), 'route-preview', { policyVersion: later })
  assert.deepEqual([free.source, free.stages], ['lead', seq(lead, boss)])
  await setRules(admin, { enabledModes: ['parallel'] })
  const parallel = (await author.get('/me/policies')).approval.version
  const pair = [{ mode: 'parallel', approverIds: [chief.id, spare.id] }]
  const byAuthor = { policyVersion: parallel, stages: pair }
  assert.equal(
    (await act(author, await write(author, '병렬 합의'), 'route-preview', byAuthor)).source,
    'author',
  )
  await setRules(admin)

  // Another company's leads, forms and documents stay apart.
  assert.deepEqual((await other.get('/approval-forms')).leadApproverIds, [])
  await other.request('PUT', `${url}/${form.id}`, { ...input, leadRoute: false }, 404, match(form))
  await author.request('PUT', `${url}/${form.id}`, { ...input, leadRoute: false }, 403, match(form))

  await screens({ browser, origin, admin, author, lead, boss, spare, form, write, setLeads, team })
}

async function screens({ browser, origin, admin, author, lead, boss, spare, form, write, setLeads, team }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const button = (page, name) => page.getByRole('button', { name, exact: true })
  const open = async (person) => {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await context.clearCookies()
    await loginPage(page, origin, { [person.email]: person.password }, person.email)
    return page
  }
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
  try {
    // The form owner switches it off and on. The approvers chosen before come back.
    const { page: _, ...original } = { ...(await admin.get(url)).items.find((f) => f.id === form.id) }
    const editor = await open(admin)
    await editor.goto(origin + '/admin')
    await button(editor, '결재 설정').click()
    await button(editor, '결재 양식').click()
    const row = editor.locator('.biz-list').getByRole('button', { name: new RegExp(`^${form.name}`) })
    await expect(row).toContainText('조직장 자동 지정')
    await row.click()
    const panel = editor.locator('.bfe').getByRole('complementary', { name: '설정' })
    const auto = panel.getByRole('switch', { name: '조직장 자동 지정' })
    await expect(auto).toBeChecked()
    await expect(peopleField(panel, '기본 결재자')).toHaveCount(0)
    await shot(editor, 'form-lead-on')
    await auto.click()
    await expect(peopleField(panel, '기본 결재자')).toContainText('바다')
    await shot(editor, 'form-lead-off')
    await auto.click()
    // Someone kept out of sight can still be put in reference, and is then no longer an approver.
    await choosePeople(peopleField(panel, '기본 참조자'), '바다')
    await editor.locator('.bfe').getByRole('button', { name: '저장', exact: true }).click()
    await expect(editor.locator('.bfe')).toHaveCount(0)
    const kept = (await admin.get(url)).items.find((f) => f.id === form.id)
    assert.deepEqual([kept.leadRoute, kept.approverIds, kept.referenceIds], [true, [], [spare.id]])
    assert.equal(kept.version, original.version + 1)

    // The author sees fixed approvers and changes only the people in reference.
    const draft = (title) => write(author, title, { formVersion: kept.version })
    await draft('자동 결재 화면')
    const page = await open(author)
    const route = draftStep(page, '결재선', '요청')
    const show = async (title) => {
      await page.goto(origin + '/app')
      await page.locator('nav').getByRole('button', { name: '결재', exact: true }).first().click()
      await button(page, '내 기안').click()
      await page
        .getByRole('button', { name: new RegExp(title) })
        .first()
        .click()
    }
    await show('자동 결재 화면')
    await expect(route.getByText('조직장 자동 지정', { exact: true })).toBeVisible()
    await expect(route.locator('.biz-person')).toHaveText([/나래.*1단계/, /다온.*2단계/])
    await expect(route.getByText('바다', { exact: true })).toBeVisible()
    await expect(button(route, '결재선 수정')).toHaveCount(0)
    await shot(page, 'route-lead')
    await button(route, '참조자 수정').click()
    await expect(peopleField(route, '참조자')).toBeVisible()
    await expect(peopleField(route, '결재자')).toHaveCount(0)
    await expect(button(route, '병렬 합의 추가')).toHaveCount(0)
    await shot(page, 'route-lead-reference')
    await choosePeople(peopleField(route, '참조자'), '사랑')
    // The lead changes while the route is reviewed: it is said, and the new route is shown to check.
    await button(route, '다음').click()
    await expect(route.getByText('요청 전 확인', { exact: true })).toBeVisible()
    await expect(route.locator('[aria-current=step]')).toHaveText('4요청')
    await shot(page, 'route-lead-review')
    await setLeads(lead)
    await button(route, '결재 요청').click()
    await expect(route.getByText('결재선이 바뀌었어요. 다시 확인해 주세요.')).toBeVisible()
    await expect(route.getByText('나래')).toHaveCount(0)
    await expect(route.locator('[aria-current=step]')).toHaveText('3결재선')
    await button(route, '다음').click()
    await expect(route.getByText(/다온/)).toBeVisible()
    await button(route, '결재 요청').click()
    await expect(route).toHaveCount(0)
    const [sent] = (await author.get('/approvals?box=sent&limit=100')).items.filter(
      (d) => d.title === '자동 결재 화면',
    )
    const full = await author.get('/approvals/' + sent.id)
    assert.equal(full.steps[0].approverId, boss.id)
    assert.equal(full.referenceIds.length, 2)

    // With two leads in one team nothing is fixed, and the author chooses on the usual screen.
    await setLeads(lead, team)
    await setLeads(spare, team)
    await draft('직접 고르는 화면')
    await show('직접 고르는 화면')
    // Nothing to sum up, so the field is open from the start.
    await expect(peopleField(route, '결재자')).toHaveText('결재자를 선택해 주세요')
    await expect(route.getByText('조직장 자동 지정')).toHaveCount(0)
    await shot(page, 'route-lead-none')
    await expect(button(route, '결재선 수정')).toHaveCount(0)
    await choosePeople(peopleField(route, '결재자'), '라온')
    // Now a lead can be settled, so the server refuses the choice and the fixed route takes its place.
    await setLeads(spare)
    await button(route, '다음').click()
    await expect(route.getByText('결재선이 바뀌었어요. 다시 확인해 주세요.')).toBeVisible()
    await expect(route.getByText('조직장 자동 지정', { exact: true })).toBeVisible()
    await expect(route.getByText('라온')).toHaveCount(0)
  } finally {
    await context.close()
  }
}
