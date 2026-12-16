import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'

const url = '/admin/approval-forms'
const match = (item) => ({ 'If-Match': item.etag })
const seq = (member) => ({ mode: 'sequential', approverIds: [member] })
const act = (client, doc, action, body, status = 200) =>
  client.post(`/approvals/${doc.id}/${action}`, body, status, match(doc))

// A company administrator defines forms. Members of the same company write documents with them.
// Another company, a regular member and an edited or retired form must not change filed documents.
export async function approvalFormsTest(origin, keys) {
  const admin = api(origin),
    employee = api(origin),
    moon = api(origin)
  const memberId = (ids, tenant) => ids.find((m) => m.tenantId === tenant).membershipId
  const adminId = memberId(await admin.login('min', keys.min, 'sand'), 'sand')
  await employee.login('yun', keys.yun, 'sand')
  const moonId = memberId(await moon.login('jin', keys.jin, 'moon'), 'moon')
  const token = randomUUID().slice(0, 8)
  const input = {
    name: `지출결의서 ${token}`,
    description: '검증용 양식',
    fields: [
      { id: 'purpose', label: '지출 목적', kind: 'text', required: true },
      { id: 'spentOn', label: '지출 일자', kind: 'date', required: true },
      { id: 'kind', label: '구분', kind: 'choice', required: false, options: ['교육', '행사'] },
      {
        id: 'items',
        label: '지출 내역',
        kind: 'table',
        required: false,
        columns: [
          { id: 'item', label: '항목', kind: 'text' },
          { id: 'cost', label: '금액', kind: 'number' },
        ],
      },
      { id: 'receipt', label: '영수증', kind: 'file', required: false },
    ],
    approverIds: [adminId],
    referenceIds: [],
    active: true,
  }

  // Defaults are offered once to a company without forms.
  await employee.post(`${url}/defaults`, undefined, 403)
  const starter = await moon.post(`${url}/defaults`, undefined, 201)
  assert.deepEqual(starter.items.map((f) => f.name).sort(), ['지출결의서', '출장 신청서', '품의서'])
  await moon.post(`${url}/defaults`, undefined, 409)
  assert.ok(!(await admin.get(url)).items.some((f) => starter.items.some((s) => s.id === f.id)))

  // Only administrators manage forms.
  await employee.get(url, 403)
  await employee.post(url, input, 403)
  // Item and route validation.
  const twoFiles = [...input.fields, { id: 'more', label: '추가 파일', kind: 'file', required: false }]
  await admin.post(url, { ...input, fields: twoFiles }, 422)
  await admin.post(
    url,
    { ...input, fields: [{ id: 'x', label: '선택', kind: 'choice', required: true }] },
    422,
  )
  await admin.post(url, { ...input, approverIds: [moonId] }, 409)

  const receipt = { 'Idempotency-Key': randomUUID() }
  const created = await admin.post(url, input, 201, receipt)
  assert.equal((await admin.post(url, input, 201, receipt)).id, created.id)
  assert.equal(created.version, 1)
  await admin.post(url, { ...input, name: ` ${input.name} ` }, 409)

  // Another company neither sees nor changes the form, and may reuse the name.
  assert.ok(!(await moon.get(url)).items.some((f) => f.id === created.id))
  assert.ok(!(await moon.get('/approval-forms')).items.some((f) => f.id === created.id))
  await moon.request('PUT', `${url}/${created.id}`, input, 404, match(created))
  const moonForm = await moon.post(url, { ...input, approverIds: [] }, 201)
  assert.ok(!(await admin.get(url)).items.some((f) => f.id === moonForm.id))
  await employee.post('/approvals', { title: '다른 회사 양식', body: '', formId: moonForm.id }, 409)

  // Members pick active forms of their company.
  const usable = (await employee.get('/approval-forms')).items
  assert.ok(usable.some((f) => f.id === created.id))
  assert.ok(usable.every((f) => f.active))

  let policy = (await employee.get('/me/policies')).approval
  if (!policy) {
    // Run on its own: publish a minimal company approval policy first.
    const current = await admin.get('/admin/policies/approval')
    const effectiveFrom = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
    const rules = { enabledModes: ['sequential'], parallelRule: 'all', amountRoutes: [] }
    await admin.request(
      'PUT',
      '/admin/policies/approval',
      { effectiveFrom, reason: '양식 검증', rules },
      200,
      match(current),
    )
    policy = (await employee.get('/me/policies')).approval
  }
  const title = `워크숍 정산 ${token}`
  await employee.post('/approvals', { title, body: '', formId: created.id, values: { kind: '기타' } }, 422)
  await employee.post('/approvals', { title, body: '', formId: created.id, values: { nope: '값' } }, 422)
  await employee.post('/approvals', { title, body: '', values: { purpose: '값' } }, 422)
  const values = {
    purpose: '팀 워크숍',
    kind: '행사',
    items: [
      { item: '대관비', cost: 350000 },
      { item: '준비물', cost: 100000 },
    ],
  }
  const draft = await employee.post('/approvals', { title, body: '', formId: created.id, values })
  assert.deepEqual(draft.form, {
    id: created.id,
    version: 1,
    name: input.name,
    fields: input.fields,
  })
  assert.deepEqual(draft.values, values)
  await admin.get(`/approvals/${draft.id}`, 404)

  // A required item blocks the route preview and submission.
  const route = { policyVersion: policy.version, stages: [seq(adminId)] }
  await act(employee, draft, 'route-preview', route, 422)
  const complete = await employee.request(
    'PATCH',
    `/approvals/${draft.id}`,
    { title, body: '', formId: created.id, values: { ...values, spentOn: '2026-12-12' } },
    200,
    match(draft),
  )
  const filed = await act(employee, complete, 'submit', route)
  assert.equal(filed.state, 'pending')

  // Editing the form never changes the submitted document.
  const renamed = structuredClone(input)
  renamed.fields[0].label = '사용 목적'
  await admin.request('PUT', `${url}/${created.id}`, renamed, 412, { 'If-Match': '"v9"' })
  const edited = await admin.request('PUT', `${url}/${created.id}`, renamed, 200, match(created))
  assert.equal(edited.version, 2)
  const kept = await employee.get(`/approvals/${filed.id}`)
  assert.equal(kept.form.version, 1)
  assert.equal(kept.form.fields[0].label, '지출 목적')
  assert.deepEqual(kept.values, { ...values, spentOn: '2026-12-12' })

  // A draft written with an older form version must be saved again with the latest one.
  const older = await employee.post('/approvals', { title, body: '', formId: created.id, values })
  const latest = await admin.request(
    'PUT',
    `${url}/${created.id}`,
    { ...renamed, name: input.name },
    200,
    match(edited),
  )
  await act(employee, { ...older }, 'route-preview', route, 409)

  // A retired form disappears from new documents and blocks pending drafts.
  const retired = await admin.request(
    'PUT',
    `${url}/${created.id}`,
    { ...renamed, active: false },
    200,
    match(latest),
  )
  assert.equal(retired.active, false)
  assert.ok(!(await employee.get('/approval-forms')).items.some((f) => f.id === created.id))
  assert.ok((await admin.get(url)).items.some((f) => f.id === created.id && !f.active))
  await employee.post('/approvals', { title, body: '', formId: created.id, values }, 409)
  await act(employee, older, 'route-preview', route, 409)
  // The draft can switch to a plain document.
  const plain = await employee.request(
    'PATCH',
    `/approvals/${older.id}`,
    { title, body: '양식 없이 작성' },
    200,
    match(older),
  )
  assert.equal(plain.form, undefined)
  assert.equal(plain.values, undefined)
}
