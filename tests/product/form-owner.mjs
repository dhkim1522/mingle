import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'
import { peopleField, peopleList } from './people.mjs'

const url = '/admin/approval-forms'
const ownerUrl = '/admin/approval-form-owner'
const match = (item) => ({ 'If-Match': item.etag })

// One person per company edits approval forms: the top administrator, or the administrator they appoint.
export async function formOwnerTest(origin, keys) {
  const top = api(origin)
  const moon = api(origin)
  const [{ membershipId: topId }] = await top.login('min', keys.min, 'sand')
  const [{ membershipId: moonId }] = await moon.login('jin', keys.jin, 'moon')
  const login = async (alias) => {
    const client = api(origin)
    const [{ membershipId }] = await client.login(alias, keys[alias], 'sand')
    return [client, membershipId]
  }
  const [employee, yunId] = await login('yun')
  const [, solId] = await login('sol')
  const member = (id) => top.get(`/admin/members/${id}`)
  const patch = async (id, body) => top.patch(`/admin/members/${id}`, body, (await member(id)).etag)
  const appoint = (client, membershipId, status = 200, headers) =>
    client.request('PUT', ownerUrl, { membershipId }, status, headers)
  const current = async (client = top) => (await client.get(url)).owner
  const roleChanges = async () =>
    (await top.get('/admin/change-history?category=role&limit=100')).items.length
  const original = new Map([
    [yunId, await member(yunId)],
    [solId, await member(solId)],
  ])
  const restore = (id) => patch(id, { roles: original.get(id).roles, teamIds: original.get(id).teamIds })
  const promote = (id) => patch(id, { roles: { ...original.get(id).roles, admin: true } })
  const input = {
    name: `담당자 확인 ${randomUUID().slice(0, 8)}`,
    fields: [{ id: 'reason', label: '사유', kind: 'text', required: true }],
    approverIds: [],
    referenceIds: [],
    active: true,
  }

  // The top administrator owns the forms until someone else is appointed.
  const min = { membershipId: topId, displayName: (await member(topId)).displayName, owner: true }
  assert.deepEqual(await current(), min)
  assert.equal((await current(moon)).membershipId, moonId)
  assert.equal((await employee.get('/approval-forms')).owner, undefined)
  const form = await top.post(url, input, 201)

  // Regular members, another company's administrator and unknown people cannot be appointed.
  let changes = await roleChanges()
  await appoint(employee, yunId, 403)
  for (const id of [yunId, moonId, 'nobody'])
    assert.equal(await appoint(top, id, 409), 'FORM_OWNER_UNAVAILABLE')
  assert.deepEqual(await current(), min)
  assert.equal(await roleChanges(), changes)

  try {
    await promote(yunId)
    await promote(solId)
    const [yun] = await login('yun')
    const [sol] = await login('sol')
    // Other administrators only read. Neither may appoint anyone.
    assert.equal(await yun.post(url, { ...input, name: '거절' }, 403), 'FORM_OWNER_REQUIRED')
    assert.equal(await appoint(yun, yunId, 403), 'OWNER_REQUIRED')

    changes = await roleChanges()
    const receipt = { 'Idempotency-Key': randomUUID() }
    const chosen = { membershipId: yunId, displayName: original.get(yunId).displayName, owner: false }
    assert.deepEqual(await appoint(top, yunId, 200, receipt), chosen)
    assert.deepEqual(await appoint(top, yunId, 200, receipt), chosen)
    assert.deepEqual(await appoint(top, yunId), chosen)
    assert.equal(await roleChanges(), changes + 1)
    for (const client of [top, yun, sol]) assert.deepEqual(await current(client), chosen)
    assert.equal((await current(moon)).membershipId, moonId)

    // Everyone but the owner is refused, the top administrator included, and the form stays as it was.
    const put = (client, body, status) =>
      client.request('PUT', `${url}/${form.id}`, body, status, match(form))
    for (const client of [top, sol]) {
      assert.equal(await put(client, { ...input, active: false }, 403), 'FORM_OWNER_REQUIRED')
      assert.equal(await client.post(url, { ...input, name: '거절' }, 403), 'FORM_OWNER_REQUIRED')
      assert.equal(await client.post(`${url}/defaults`, undefined, 403), 'FORM_OWNER_REQUIRED')
    }
    const after = (await top.get(url)).items
    assert.deepEqual(
      after.find((f) => f.id === form.id),
      form,
    )
    assert.ok(!after.some((f) => f.name === '거절'))
    const refused = await fixture(origin, (db) =>
      db.query(
        `SELECT 1 FROM audit WHERE tenant_id='sand' AND actor_id=$1 AND action='replaceApprovalForm' AND result='denied'`,
        [solId],
      ),
    )
    assert.equal(refused.rowCount, 1)
    // The appointment reaches neither another company's forms nor the policies of this one.
    await yun.request('PUT', `${url}/${(await moon.get(url)).items[0].id}`, input, 404, match(form))
    await top.get('/admin/policies/approval')
    const edited = await put(yun, { ...input, description: '담당자가 고침' }, 200)
    assert.equal(edited.version, form.version + 1)

    // Concurrent choices leave exactly one owner.
    await Promise.all([appoint(top, solId), appoint(top, yunId), appoint(top, solId)])
    const rows = await fixture(origin, (db) =>
      db.query(`SELECT member_id FROM approval_form_owners WHERE tenant_id='sand'`),
    )
    assert.equal(rows.rowCount, 1)

    // Losing the role or being suspended hands the forms back, and returning does not undo that.
    await appoint(top, yunId)
    await patch(yunId, { roles: original.get(yunId).roles })
    assert.deepEqual(await current(), min)
    await promote(yunId)
    assert.deepEqual(await current(), min)
    await appoint(top, solId)
    await patch(solId, { status: 'suspended' })
    assert.deepEqual(await current(), min)
    assert.equal(await appoint(top, solId, 409), 'FORM_OWNER_UNAVAILABLE')
    await patch(solId, {
      status: 'active',
      roles: { ...original.get(solId).roles, admin: true },
      teamIds: original.get(solId).teamIds,
    })
    assert.deepEqual(await current(), min)
    // An unrelated profile change keeps the appointment, and the top administrator can take it back.
    await appoint(top, solId)
    await patch(solId, { contact: original.get(solId).contact })
    assert.equal((await current()).membershipId, solId)
    assert.deepEqual(await appoint(top, topId), min)
    await top.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(edited))
  } finally {
    await restore(yunId)
    await restore(solId)
  }
}

// Starts and ends on the form list of the top administrator.
export async function formOwnerLayout({ page, inspect, click, origin }) {
  const setAdmin = (admin) =>
    fixture(origin, (db) =>
      db.query(
        `UPDATE members SET roles=jsonb_set(roles,'{admin}',$1::jsonb) WHERE tenant_id='sand' AND display_name='박솔'`,
        [String(admin)],
      ),
    )
  const box = page.locator('.biz-form-owner')
  const change = peopleField(page, '양식 담당자')
  const create = page.getByRole('button', { name: '새 양식', exact: true })
  const choice = (name) => peopleList(page, '양식 담당자').getByRole('radio', { name })
  const reopen = async () => {
    await click('결재선')
    await click('결재 양식')
  }
  await setAdmin(true)
  try {
    await reopen()
    await expect(box).toContainText('김하늘 (최고관리자)')
    await expect(create).toBeVisible()
    await change.focus()
    await page.keyboard.press('Enter')
    await expect(peopleList(page, '양식 담당자').getByRole('listitem')).toHaveText([
      /^김하늘 \(나\)/,
      /^박솔/,
    ])
    await expect(choice(/^김하늘/)).toBeChecked()
    await inspect('approval-form-owner')
    await choice(/박솔/).click()
    await expect(page.getByText('양식 담당자를 박솔님으로 바꿨어요.')).toBeVisible()
    await expect(page.getByText('결재 양식은 담당자 박솔님만 고칠 수 있어요.')).toBeVisible()
    await expect(create).toHaveCount(0)
    await expect(page.getByText('보기만', { exact: true }).first()).toBeVisible()
    await inspect('approval-forms-view')
    // A form opens as the preview members would fill in, without anything that changes the form.
    await page.getByRole('button', { name: /^지출결의서/ }).click()
    const preview = page.getByRole('dialog', { name: '지출결의서', exact: true })
    await preview.getByLabel('문서 제목').fill('저장되지 않는 입력')
    await expect(page.locator('.bfe')).toHaveCount(0)
    // The table has its ready row, whose own button takes away what was typed and not a part of the form.
    await expect(preview.getByRole('button', { name: /저장|(?<!\d행 )삭제|양식 설정/ })).toHaveCount(0)
    await inspect('approval-forms-view-open')
    await preview.getByRole('button', { name: '닫기', exact: true }).last().click()
    await expect(preview).toHaveCount(0)
    await change.click()
    await choice(/김하늘/).click()
    await expect(create).toBeVisible()
    await expect(page.getByText('보기만', { exact: true })).toHaveCount(0)
  } finally {
    await setAdmin(false)
  }
}
