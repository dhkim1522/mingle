import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { driveCompany } from './drive.mjs'
import { program, zip } from './program-files.mjs'
import { fieldsHold } from './field-alignment.mjs'
import { fixture, loginPage } from './managed-login.mjs'
import { chooseOne, choosePeople, draftStep, fillWhen, peopleField, peopleList } from './people.mjs'

const url = '/admin/approval-forms'
export const transferForm = '이체(지급) 신청서'
// What 030 and 039 gave the companies created earlier.
export const starterForms = [transferForm, '지출결의서', '출장 신청서', '품의서']
const item = (id, label, kind, required = false, more = {}) => ({ id, label, kind, required, ...more })
export const writerItems = [
  item('requester', '신청자', 'member', true),
  item('team', '부서', 'department', true),
]
// The form owner fits the forms to the company before switching them on.
const base = { approverIds: [], referenceIds: [], active: false }
// What a company created now starts with, besides the two forms that stayed the same.
export const expenseForm = {
  ...base,
  name: '지출결의서',
  description: '비용 정산이나 대금 지급을 요청해요.',
  fields: [
    ...writerItems,
    item('purpose', '지출 목적', 'text', true),
    item('method', '지급 방법', 'choice', true, { options: ['계좌이체', '법인카드', '개인 카드·현금'] }),
    item('spentOn', '지출일(지급 희망일)', 'date', true),
    item('total', '합계 금액(VAT 포함)', 'amount', true),
    item('proof', '증빙 종류', 'choice', true, {
      options: ['세금계산서', '계산서', '카드 영수증', '현금영수증', '그 외', '나중에 제출'],
    }),
    item('items', '지출 내역', 'table', false, {
      sum: true,
      columns: [
        { id: 'item', label: '항목', kind: 'text' },
        { id: 'cost', label: '금액', kind: 'amount' },
      ],
    }),
    item('accountInfo', '받는 계좌(이체할 때만)', 'divider'),
    item('payee', '받는 곳(예금주)', 'text'),
    item('bank', '은행', 'text'),
    item('account', '계좌번호', 'text'),
    item('receipt', '증빙 파일', 'file'),
  ],
}
export const purchaseForm = {
  ...base,
  name: '구매 요청서',
  description: '필요한 물품이나 서비스의 구매를 요청해요.',
  fields: [
    ...writerItems,
    item('purpose', '구매 목적', 'text', true),
    item('due', '필요한 날', 'date', true),
    item('amount', '예상 금액(VAT 포함)', 'amount', true),
    item('items', '구매 품목', 'table', true, {
      sum: true,
      columns: [
        { id: 'item', label: '품명', kind: 'text' },
        { id: 'count', label: '수량', kind: 'number' },
        { id: 'cost', label: '금액', kind: 'amount' },
      ],
    }),
    item('vendor', '구매처', 'text'),
    item('quote', '견적서', 'file'),
  ],
}
const absenceForm = {
  ...base,
  name: '부재 일정 신청서',
  description: '휴가가 아닌 교육·훈련 부재를 알려요.',
  fields: [
    ...writerItems,
    item('kind', '부재 종류', 'choice', true, { options: ['교육', '훈련', '기타'] }),
    item('period', '기간', 'period', true, { time: true }),
    item('place', '장소', 'text'),
    item('cover', '업무 대행자', 'member'),
  ],
}
const reasonForm = {
  ...base,
  name: '사유서',
  description: '지각·결근이나 업무 문제의 경위를 설명해요.',
  fields: [
    ...writerItems,
    item('day', '발생일', 'date', true),
    item('place', '장소', 'text'),
    item('detail', '경위와 사유', 'longText', true),
    item('plan', '재발 방지 계획', 'longText'),
    item('proof', '증빙 파일', 'file'),
  ],
}
const resignForm = {
  ...base,
  name: '사직서',
  description: '퇴직 의사와 예정일을 알려요.',
  fields: [
    ...writerItems,
    item('lastDay', '퇴직 예정일', 'date', true),
    item('reason', '사직 사유', 'longText', true),
    item('handover', '인수인계 계획', 'longText'),
  ],
}
const agreement = '위 내용을 모두 읽고 지키겠습니다.'
// Not a default form any more. A company that already has it keeps using it.
const pledgeForm = {
  ...base,
  name: '서약서',
  description: '회사가 정한 내용을 지키겠다고 확인해요.',
  fields: [
    ...writerItems,
    item('kind', '서약 구분', 'choice', true, { options: ['입사', '프로젝트 참여', '퇴사'] }),
    item('terms', '서약 내용', 'divider'),
    item('text', '서약 내용', 'notice', false, {
      text: '업무를 하며 알게 된 회사와 고객의 비공개 정보를 외부에 알리지 않습니다.\n회사 자료와 계정은 업무에만 사용합니다.\n퇴사할 때 회사 자료를 돌려주거나 삭제합니다.',
    }),
    item('agree', '확인', 'multiChoice', true, { options: [agreement] }),
  ],
}
export const addedForms = [expenseForm, purchaseForm, absenceForm, reasonForm, resignForm]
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
  const yunId = memberId(await employee.login('yun', keys.yun, 'sand'), 'sand')
  const moonId = memberId(await moon.login('jin', keys.jin, 'moon'), 'moon')
  const solId = memberId(await api(origin).login('sol', keys.sol, 'sand'), 'sand')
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
        required: true,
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

  // Every company starts with its own copy of the default forms, so they cannot be added again.
  await employee.post(`${url}/defaults`, undefined, 403)
  const starter = (await moon.get(url)).items.filter((f) => starterForms.includes(f.name))
  assert.deepEqual(starter.map((f) => f.name).sort(), starterForms)
  // 039 adds the transfer form switched off to a company that already had forms.
  assert.ok(starter.every((f) => f.active === (f.name !== transferForm)))
  await moon.post(`${url}/defaults`, undefined, 409)
  assert.ok(!(await admin.get(url)).items.some((f) => starter.some((s) => s.id === f.id)))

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
  const ids = Array.from({ length: 11 }, (_, i) => `test-person-${i}`)
  await admin.post(url, { ...input, approverIds: ids.slice(0, 6) }, 422)
  await admin.post(url, { ...input, referenceIds: ids }, 422)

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
  await employee.post(
    '/approvals',
    { title: '다른 회사 양식', body: '', formId: moonForm.id, formVersion: moonForm.version },
    409,
  )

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
  const data = { title, body: '', formId: created.id, formVersion: created.version }
  await employee.post('/approvals', { title, body: '', formId: created.id }, 422)
  await employee.post('/approvals', { ...data, values: { kind: '기타' } }, 422)
  await employee.post('/approvals', { ...data, values: { nope: '값' } }, 422)
  await employee.post('/approvals', { ...data, values: { spentOn: '2026-02-30' } }, 422)
  await employee.post('/approvals', { ...data, values: { spentOn: '2026-02-29' } }, 422)
  const leapDay = await employee.post('/approvals', { ...data, values: { spentOn: '2028-02-29' } }, 201)
  assert.equal(leapDay.values.spentOn, '2028-02-29')
  await employee.post('/approvals', { title, body: '', values: { purpose: '값' } }, 422)
  const values = {
    purpose: '팀 워크숍',
    kind: '행사',
    items: [
      { item: '대관비', cost: 350000 },
      { item: '준비물', cost: 100000 },
    ],
  }
  const draft = await employee.post('/approvals', { ...data, values }, 201)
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
  const blankTable = await employee.post(
    '/approvals',
    {
      ...data,
      values: { purpose: '팀 워크숍', spentOn: '2026-12-12', items: [{}, { item: '  ' }] },
    },
    201,
  )
  assert.equal(await act(employee, blankTable, 'route-preview', route, 422), 'REQUIRED_MISSING')
  assert.equal(await act(employee, blankTable, 'submit', route, 422), 'REQUIRED_MISSING')
  const zero = await employee.post(
    '/approvals',
    {
      ...data,
      values: { purpose: '팀 워크숍', spentOn: '2026-12-12', items: [{ cost: 0 }] },
    },
    201,
  )
  await act(employee, zero, 'route-preview', route)
  const complete = await employee.request(
    'PATCH',
    `/approvals/${draft.id}`,
    { ...data, values: { ...values, spentOn: '2026-12-12' } },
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
  const editedData = { ...data, formVersion: edited.version, values }
  const older = await employee.post('/approvals', editedData, 201)
  const latest = await admin.request(
    'PUT',
    `${url}/${created.id}`,
    { ...renamed, name: input.name },
    200,
    match(edited),
  )
  assert.equal(await employee.post('/approvals', editedData, 409), 'FORM_CHANGED')
  assert.equal(
    await employee.request('PATCH', `/approvals/${older.id}`, editedData, 409, match(older)),
    'FORM_CHANGED',
  )
  assert.equal((await employee.get(`/approvals/${older.id}`)).etag, older.etag)
  assert.equal(await act(employee, older, 'route-preview', route, 409), 'FORM_CHANGED')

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
  assert.equal(
    await employee.post('/approvals', { ...data, formVersion: latest.version, values }, 409),
    'FORM_INACTIVE',
  )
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

  await formItemKinds({ origin, admin, employee, moon, adminId, moonId, yunId, solId, token, route })
  await transferRequest({ admin, employee, yunId, token, route })
  await newDefaults({ admin, employee, yunId, token, route })

  // A retired approver must not prevent deactivating an unchanged form.
  const colleague = api(origin)
  const colleagueId = memberId(await colleague.login('sol', keys.sol, 'sand'), 'sand')
  const toDeactivate = { ...input, name: `사용 중지 ${token}`, approverIds: [colleagueId] }
  const active = await admin.post(url, toDeactivate, 201)
  const setAvailable = (status) =>
    fixture(origin, (db) =>
      db.query("UPDATE members SET status=$1 WHERE tenant_id='sand' AND id=$2", [status, colleagueId]),
    )
  try {
    await setAvailable('suspended')
    const target = `${url}/${active.id}`
    const disabled = { ...toDeactivate, active: false }
    assert.equal(
      await admin.request('PUT', target, { ...disabled, name: title }, 409, match(active)),
      'APPROVER_UNAVAILABLE',
    )
    const inactive = await admin.request('PUT', target, disabled, 200, match(active))
    assert.equal(inactive.active, false)
    assert.deepEqual(inactive.approverIds, [colleagueId])
    assert.equal(
      await admin.request('PUT', target, toDeactivate, 409, match(inactive)),
      'APPROVER_UNAVAILABLE',
    )
  } finally {
    await setAvailable('active')
  }
}

// The forms a new company starts with (access.mjs checks that it gets exactly these). Everything marked
// required blocks the request, the account and the files do not, and the first amount is the document's.
async function newDefaults({ admin, employee, yunId, token, route }) {
  const people = { requester: [yunId], team: ['product'] }
  const cases = [
    [
      expenseForm,
      330000,
      {
        purpose: '사무용품 대금',
        method: '계좌이체',
        spentOn: '2026-12-28',
        total: 330000,
        proof: '나중에 제출',
      },
      { proof: '영수증' },
    ],
    [
      purchaseForm,
      450000,
      {
        purpose: '새 자리 준비',
        due: '2026-12-28',
        amount: 450000,
        items: [{ item: '모니터 받침대', count: 3, cost: 450000 }],
      },
      { items: [{ item: '모니터 받침대', count: 3, cost: '450000' }] },
    ],
    [
      absenceForm,
      undefined,
      { kind: '교육', period: '2026-12-29T13:00/2026-12-29T18:00' },
      { period: '2026-12-29T18:00/2026-12-29T18:00' },
      { period: '2026-12-29/2026-12-30' },
      { period: '2026-12-29T13:00/2026-12-29T24:00' },
      { period: '2026-12-29T13:00/' },
    ],
    [reasonForm, undefined, { day: '2026-12-24', detail: '열차가 멈췄습니다.' }, { day: '어제' }],
    [resignForm, undefined, { lastDay: '2027-01-31', reason: '개인 사정' }, { lastDay: '2027-02-30' }],
    [pledgeForm, undefined, { kind: '입사', agree: [agreement] }, { agree: ['동의'] }, { text: '바꾼 내용' }],
  ]
  for (const [input, amount, required, ...wrongs] of cases) {
    const values = { ...people, ...required }
    const form = await admin.post(url, { ...input, name: `${input.name} 기본 ${token}`, active: true }, 201)
    const data = { title: `${input.name} ${token}`, body: '', formId: form.id, formVersion: form.version }
    assert.deepEqual(
      Object.keys(values),
      input.fields.filter((f) => f.required).map((f) => f.id),
    )
    for (const id of Object.keys(required)) {
      const { [id]: _, ...rest } = values
      const missing = await employee.post('/approvals', { ...data, values: rest }, 201)
      assert.equal(await act(employee, missing, 'route-preview', route, 422), 'REQUIRED_MISSING')
    }
    for (const wrong of wrongs)
      await employee.post('/approvals', { ...data, values: { ...values, ...wrong } }, 422)
    const written = await employee.post('/approvals', { ...data, values }, 201)
    assert.equal(written.amountKrw, amount)
    assert.equal((await act(employee, written, 'submit', route)).state, 'pending')
    await admin.request(
      'PUT',
      `${url}/${form.id}`,
      { ...input, name: form.name, active: false },
      200,
      match(form),
    )
  }
}

// The transfer form is switched on by its owner. Its one amount becomes the document's amount.
async function transferRequest({ admin, employee, yunId, token, route }) {
  const off = (await admin.get(url)).items.find((f) => f.name === transferForm)
  assert.equal(off.active, false)
  assert.ok(!(await employee.get('/approval-forms')).items.some((f) => f.id === off.id))
  const { name, description, fields, approverIds, referenceIds } = off
  const input = { name, description, fields, approverIds, referenceIds }
  const form = await admin.request('PUT', `${url}/${off.id}`, { ...input, active: true }, 200, match(off))
  try {
    const data = {
      title: `이체 신청 ${token}`,
      body: '',
      formId: form.id,
      formVersion: form.version,
    }
    const values = {
      requester: [yunId],
      team: ['product'],
      payee: '달빛문구',
      due: '2026-12-28',
      amount: 330000,
      bank: '가상은행',
      account: '000-0000-0000',
      holder: '달빛문구',
      proof: '나중에 제출',
    }
    for (const id of ['payee', 'due', 'amount', 'bank', 'account', 'holder', 'proof']) {
      const { [id]: _, ...rest } = values
      const missing = await employee.post('/approvals', { ...data, values: rest }, 201)
      assert.equal(await act(employee, missing, 'route-preview', route, 422), 'REQUIRED_MISSING')
    }
    await employee.post('/approvals', { ...data, values: { ...values, proof: '영수증' } }, 422)
    // A file is optional because the proof may follow later.
    const written = await employee.post('/approvals', { ...data, values }, 201)
    assert.equal(written.amountKrw, 330000)
    assert.equal((await act(employee, written, 'submit', route)).state, 'pending')
  } finally {
    await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
  }
}

// Periods, people, departments, several choices, notices and table totals.
async function formItemKinds({ origin, admin, employee, moon, adminId, moonId, yunId, solId, token, route }) {
  // 민 belongs to 제품팀 and 디자인팀, 윤 only to 제품팀.
  const team = 'design'
  // Sample companies share department IDs, so the refused one must exist in the other company only.
  const moonTeam = (await moon.post('/admin/teams', { name: `새벽팀 ${token}` }, 201)).id
  assert.ok(!(await employee.get('/teams')).items.some((t) => t.id === moonTeam))
  const fields = [
    { id: 'guide', label: '안내 문구', kind: 'notice', required: false, text: '영수증을 함께 올려 주세요.' },
    { id: 'days', label: '기간', kind: 'period', required: true },
    { id: 'who', label: '함께 가는 사람', kind: 'member', required: true, multiple: true },
    { id: 'lead', label: '담당자', kind: 'member', required: false },
    { id: 'team', label: '부서', kind: 'department', required: true },
    { id: 'line', label: '비용', kind: 'divider', required: false },
    { id: 'needs', label: '준비물', kind: 'multiChoice', required: true, options: ['노트북', '명함'] },
    {
      id: 'costs',
      label: '비용 내역',
      kind: 'table',
      required: false,
      sum: true,
      columns: [
        { id: 'type', label: '구분', kind: 'choice', options: ['교통', '숙박'] },
        { id: 'cost', label: '금액', kind: 'amount' },
      ],
    },
  ]
  const input = { name: `새 항목 ${token}`, fields, approverIds: [], referenceIds: [], active: true }
  const form = await admin.post(url, input, 201)
  assert.deepEqual(form.fields, fields)

  // Settings that do not belong to a kind are refused.
  const field = (id) => fields.find((f) => f.id === id)
  for (const wrong of [
    { ...field('guide'), required: true },
    { ...field('guide'), text: '  ' },
    { ...field('line'), required: true },
    { ...field('line'), text: '설명' },
    { ...field('days'), multiple: true },
    { ...field('lead'), time: true },
    // A department is always required.
    { ...field('team'), required: false },
    { ...field('needs'), options: [] },
    { ...field('needs'), options: ['같음', '같음'] },
    { ...field('needs'), sum: true },
    { ...field('costs'), columns: [{ id: 'type', label: '구분', kind: 'choice' }] },
    { ...field('costs'), columns: [{ id: 'cost', label: '금액', kind: 'amount', options: ['교통'] }] },
  ])
    await admin.post(url, { ...input, name: `잘못된 항목 ${token}`, fields: [field('lead'), wrong] }, 422)
  await admin.post(url, { ...input, name: `안내만 ${token}`, fields: [field('guide'), field('line')] }, 422)

  const data = { title: `새 항목 ${token}`, body: '', formId: form.id, formVersion: form.version }
  const values = {
    days: '2026-12-21/2026-12-23',
    who: [adminId],
    lead: [adminId],
    team: [team],
    needs: ['명함'],
    costs: [{ type: '교통', cost: 30000 }],
  }
  for (const wrong of [
    { days: '2026-12-23/2026-12-21' },
    { days: '2026-12-21/' },
    { days: '2026-12-21' },
    { who: adminId },
    { who: [adminId, adminId] },
    { lead: [adminId, adminId] },
    // People and departments of another company look the same as ones that do not exist.
    { who: [moonId] },
    { who: [adminId, moonId] },
    { who: ['nobody'] },
    { team: [moonTeam] },
    { team: ['nowhere'] },
    // The department follows the person chosen in 담당자 and must be one of theirs.
    { lead: [yunId] },
    { lead: [] },
    { needs: ['없는 선택지'] },
    { needs: '명함' },
    { costs: [{ type: '식비', cost: 1 }] },
    { guide: '값' },
    { line: '값' },
  ])
    await employee.post('/approvals', { ...data, values: { ...values, ...wrong } }, 422)

  const { needs: _, ...partial } = values
  // A draft may leave items out or hold an empty selection. Filing it may not.
  for (const values of [partial, { ...partial, needs: ['명함'], who: [] }]) {
    const unfinished = await employee.post('/approvals', { ...data, values }, 201)
    assert.equal(await act(employee, unfinished, 'route-preview', route, 422), 'REQUIRED_MISSING')
  }
  const written = await employee.post('/approvals', { ...data, values }, 201)
  assert.deepEqual(written.values, values)
  const filed = await act(employee, written, 'submit', route)
  assert.equal(filed.state, 'pending')
  assert.deepEqual((await admin.get(`/approvals/${filed.id}`)).values, values)
  await moon.get(`/approvals/${filed.id}`, 404)
  await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
  await departmentless({ origin, admin, employee, yunId, adminId, token, route })
  await suspendedPeople({ origin, admin, employee, adminId, solId, token, route })
}

// A saved draft may name someone who was suspended afterwards. Filing must refuse it, for one person
// and for several, as a new draft with the same values is refused.
async function suspendedPeople({ origin, admin, employee, adminId, solId, token, route }) {
  const fields = [
    { id: 'lead', label: '출장자', kind: 'member', required: true },
    { id: 'crew', label: '함께 가는 사람', kind: 'member', required: false, multiple: true },
  ]
  const input = { name: `정지된 구성원 ${token}`, fields, approverIds: [], referenceIds: [], active: true }
  const form = await admin.post(url, input, 201)
  const data = { title: `정지된 구성원 ${token}`, body: '', formId: form.id, formVersion: form.version }
  const one = await employee.post('/approvals', { ...data, values: { lead: [solId] } }, 201)
  const many = await employee.post('/approvals', { ...data, values: { lead: [adminId], crew: [solId] } }, 201)
  await fixture(origin, (db) => db.query(`UPDATE members SET status='suspended' WHERE id=$1`, [solId]))
  try {
    for (const doc of [one, many])
      for (const action of ['route-preview', 'submit'])
        assert.equal(await act(employee, doc, action, route, 422), 'INVALID_INPUT')
    await employee.post('/approvals', { ...data, values: { lead: [solId] } }, 422)
  } finally {
    await fixture(origin, (db) => db.query(`UPDATE members SET status='active' WHERE id=$1`, [solId]))
  }
  await act(employee, many, 'route-preview', route)
  await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
}

// Someone without a department files with the required department left empty. A department that is
// no longer the person's is refused when filing.
async function departmentless({ origin, admin, employee, yunId, adminId, token, route }) {
  const fields = [
    { id: 'lead', label: '출장자', kind: 'member', required: true },
    { id: 'team', label: '부서', kind: 'department', required: true },
  ]
  const input = { name: `부서 따라가기 ${token}`, fields, approverIds: [], referenceIds: [], active: true }
  const form = await admin.post(url, input, 201)
  const data = { title: `부서 따라가기 ${token}`, body: '', formId: form.id, formVersion: form.version }
  const moved = await employee.post(
    '/approvals',
    { ...data, values: { lead: [yunId], team: ['product'] } },
    201,
  )
  const empty = await employee.post('/approvals', { ...data, values: { lead: [adminId] } }, 201)
  assert.equal(await act(employee, empty, 'route-preview', route, 422), 'REQUIRED_MISSING')
  const teams = await fixture(origin, (db) =>
    db.query('DELETE FROM team_members WHERE member_id=$1 RETURNING tenant_id,team_id,member_id,is_primary', [
      yunId,
    ]),
  )
  try {
    assert.equal(await act(employee, moved, 'route-preview', route, 422), 'INVALID_INPUT')
    const none = await employee.post('/approvals', { ...data, values: { lead: [yunId] } }, 201)
    assert.equal((await act(employee, none, 'submit', route)).state, 'pending')
  } finally {
    await fixture(origin, async (db) => {
      for (const row of teams.rows)
        await db.query(
          'INSERT INTO team_members(tenant_id,team_id,member_id,is_primary) VALUES ($1,$2,$3,$4)',
          [row.tenant_id, row.team_id, row.member_id, row.is_primary],
        )
    })
  }
  await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
}

/** A company that has not set its approvals up yet still writes, reads and changes drafts. */
export async function draftWithoutPolicy(origin, keys, browser) {
  const { leader } = await driveCompany(origin, keys, [])
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ko-KR' })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      await loginPage(page, origin, { [leader.email]: leader.password }, leader.email)
      const title = `정책 전 기안 ${width}`
      await leader.post('/approvals', { title, body: '처음 내용' }, 201)
      const button = (name, root = page) => root.getByRole('button', { name, exact: true })
      await button('결재').click()
      await button('내 기안').click()
      await page.getByRole('button', { name: new RegExp(title) }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByText('결재 정책이 없어 결재를 요청할 수 없어요.')).toBeVisible()
      await expect(dialog.getByText(title, { exact: true })).toBeVisible()
      await dialog
        .locator('input[type=file]')
        .setInputFiles({ name: '견적.txt', mimeType: 'text/plain', buffer: Buffer.from('가상 견적') })
      await expect(dialog.getByText('견적.txt')).toBeVisible()
      await button('이전', dialog).click()
      await expect(dialog.getByLabel('문서 제목')).toHaveValue(title)
      await expect(dialog.getByText('처음 내용')).toBeVisible()
    } finally {
      await context.close()
    }
  }
}

// Run after other layout captures because this fixture publishes an amount-based policy.
export async function approvalFormLayout(page, origin, keys, inspect, large = false) {
  const admin = api(origin)
  const reviewer = api(origin)
  const [member] = await admin.login('min', keys.min, 'sand')
  const [second] = await reviewer.login('sol', keys.sol, 'sand')
  const current = await admin.get('/admin/policies/approval')
  const effectiveFrom = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  await admin.request(
    'PUT',
    '/admin/policies/approval',
    {
      effectiveFrom,
      reason: '결재 양식 화면 검증',
      rules: {
        enabledModes: ['sequential', 'reference', 'amountRoute'],
        parallelRule: 'all',
        amountRoutes: [{ minKrw: 0, maxExclusiveKrw: null, stages: [seq(member.membershipId)] }],
      },
    },
    200,
    match(current),
  )
  const input = {
    name: '결재 화면 검증용 양식',
    fields: [
      { id: 'purpose', label: '검증 목적', kind: 'text', required: true },
      { id: 'amount', label: '검증 금액', kind: 'amount', required: false },
      { id: 'receipt', label: '검증 파일', kind: 'file', required: false },
    ],
    active: true,
    approverIds: [second.membershipId],
    referenceIds: [member.membershipId],
  }
  const form = await admin.post(url, input, 201)
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const draft = draftStep(page, '양식', '작성')
  await button('돌아가기').click()
  if (large) {
    await button('개인 설정').click()
    const settings = page.getByRole('dialog')
    await button('다크', settings).click()
    await settings.getByRole('switch', { name: '본문 글자 크게' }).click()
    await button('저장', settings).click()
    await expect(settings).toHaveCount(0)
  }
  await button('결재').click()
  await button('새 기안').click()
  await draft.getByRole('group', { name: '양식', exact: true }).getByText(input.name, { exact: true }).click()
  await button('다음', draft).click()
  // The form is chosen once, at the start. Closing and starting again is the way to choose another.
  await expect(draft.getByRole('button', { name: /양식 (변경|선택)/ })).toHaveCount(0)
  const title = '양식 버전 확인용 기안'
  await draft.getByLabel('문서 제목').fill(title)
  await inspect('compose-form')
  await button('다음', draft).click()
  await expect(draft.getByText('검증 목적을 입력해 주세요.', { exact: true })).toBeVisible()
  await expect(draft.getByLabel('검증 목적')).toBeFocused()
  await inspect('compose-form-missing')
  await draft.getByLabel('검증 목적').fill('기존 입력')
  await draft.getByLabel('검증 금액').fill('450000')
  // Files that cannot be attached stay in the list with their reasons; the ones picked with them are kept.
  const picker = draft.getByLabel('파일 첨부')
  await expect(draft.getByText('파일당 최대 20MB', { exact: true })).toBeVisible()
  await picker.setInputFiles([
    { name: '넘친 자료.zip', mimeType: 'application/zip', buffer: Buffer.alloc(20 * 1024 * 1024 + 1) },
    { name: '빈 문서.xlsx', mimeType: '', buffer: Buffer.alloc(0) },
    { name: '자료 모음.zip', mimeType: '', buffer: zip([['설치.dat', program()]]) },
    { name: '설치.exe', mimeType: '', buffer: Buffer.from('가상 자료') },
    { name: '자동 집계.xlsm', mimeType: '', buffer: Buffer.from('가상 매크로 문서') },
  ])
  const refused = draft.locator('.mg-attachment-list [role=alert]')
  await expect(refused).toHaveText([
    '20MB까지 첨부할 수 있어요',
    '빈 파일은 첨부할 수 없어요',
    '압축 안에 실행 파일이 있어요',
    '실행 파일은 첨부할 수 없어요',
  ])
  await expect(draft.getByText('넘친 자료.zip', { exact: true })).toBeVisible()
  await inspect('compose-form-file-refused')
  await button('자동 집계.xlsm 제거', draft).click()
  for (const name of ['넘친 자료.zip', '자료 모음.zip', '설치.exe'])
    await button(name + ' 제거', draft).click()
  await expect(refused).toHaveText(['빈 파일은 첨부할 수 없어요'])
  await button('빈 문서.xlsx 제거', draft).click()
  await expect(refused).toHaveCount(0)
  await draft.getByLabel('파일 첨부').setInputFiles({
    name: '영수증.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('가상 영수증'),
  })
  const updatedInput = {
    ...input,
    fields: [{ ...input.fields[0], label: '바뀐 목적' }, ...input.fields.slice(1)],
  }
  const updated = await admin.request('PUT', `${url}/${form.id}`, updatedInput, 200, match(form))
  await button('다음', draft).click()
  const update = page.getByRole('dialog', { name: '양식이 변경됐어요', exact: true })
  await expect(update).toBeVisible()
  await inspect('compose-form-changed')
  await button('계속 작성', update).click()
  await expect(draft.getByLabel('검증 목적')).toHaveValue('기존 입력')
  await button('다음', draft).click()
  await button('최신 양식 확인', update).click()
  await expect(draft.getByLabel('바뀐 목적')).toHaveValue('기존 입력')
  await expect(draft.getByText('영수증.txt', { exact: true })).toBeVisible()
  await button('다음', draft).click()
  const route = draftStep(page, '결재선', '요청')
  await expect(route.getByText('금액 기준으로 지정된 결재선', { exact: true })).toBeVisible()
  await expect(route.getByText('지정된 참조자가 없어요.', { exact: true })).toBeVisible()
  await inspect('route-form')
  await button('다음', route).click()
  await expect(button('결재 요청', route)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(route).toHaveCount(0)
  await admin.request('PUT', `${url}/${form.id}`, { ...updatedInput, active: false }, 200, match(updated))
  await button('내 기안').click()
  await page.getByRole('button', { name: new RegExp(title) }).click()
  await expect(page.getByText(/이 양식은 사용이 중지/)).toBeVisible()
  await inspect('compose-form-inactive')
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /영수증\.txt/ }).click(),
  ])
  assert.equal(saved.suggestedFilename(), '영수증.txt')
  // Only a form that was turned off lets a written draft move to another one. Entered items are asked about.
  const editor = page.getByRole('dialog').first()
  const change = page.getByRole('dialog', { name: '양식을 변경할까요?', exact: true })
  const pick = async (name) => {
    await button('다른 양식 선택').click()
    await page.getByRole('group', { name: '양식', exact: true }).getByText(name, { exact: true }).click()
    await button('다음').click()
  }
  await button('초안 편집').click()
  await expect(button('다른 양식 선택')).toBeVisible()
  await inspect('compose-form-other')
  await pick('품의서')
  await expect(change).toBeVisible()
  await inspect('compose-pick-change')
  await button('취소', change).click()
  await expect(change).toHaveCount(0)
  await button('취소').click()
  await expect(editor.getByLabel('바뀐 목적')).toHaveValue('기존 입력')
  await pick('품의서')
  await button('변경', change).click()
  await expect(editor.getByLabel('바뀐 목적')).toHaveCount(0)
  await expect(editor.getByLabel('문서 제목')).toHaveValue(title)
  await expect(button('다른 양식 선택')).toHaveCount(0)
  // Nothing was typed after the switch, so leaving asks nothing and the saved draft stays as it was.
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)

  const memberForm = await admin.post(url, { ...input, name: '기본 참조자 검증' }, 201)
  const memberClient = api(origin)
  const [writer] = await memberClient.login('yun', keys.yun, 'sand')
  const savedTitle = '기본 참조자 검증 기안'
  await memberClient.post(
    '/approvals',
    {
      title: savedTitle,
      body: '',
      formId: memberForm.id,
      formVersion: memberForm.version,
      values: { purpose: '기본 참조자 확인' },
    },
    201,
  )
  const formList = origin + '/v1/approval-forms'
  await page.route(formList, async (request) => {
    const response = await request.fetch()
    await new Promise((resolve) => setTimeout(resolve, 300))
    await request.fulfill({ response })
  })
  await page.goto(origin + '/app')
  await button('결재').click()
  await button('내 기안').click()
  await page.getByRole('button', { name: new RegExp(savedTitle) }).click()
  await expect(route.getByText('참조자', { exact: true }).locator('..')).toContainText('김하늘')
  await page.unroute(formList)
  await page.keyboard.press('Escape')
  await newKindsLayout({
    page,
    admin,
    button,
    draft,
    route,
    inspect,
    large,
    approver: second.membershipId,
    boss: member.membershipId,
  })
  await absenceLayout({ page, admin, button, draft, route, inspect, boss: member.membershipId })
  await transferLayout({ page, admin, button, draft, route, inspect })
  await newDefaultsLayout({ page, admin, button, draft, route, inspect, large })
  await stepButtons({ page, admin, button, writer: writer.membershipId, large })
  await leadLayout({ page, origin, admin, button, route, inspect, client: memberClient, writer })
  await staleLayout({ page, origin, keys, admin, button, route, boss: member.membershipId })
}

// The approvers are the leads above the author: fixed, with only the people in reference to change.
async function leadLayout({ page, origin, admin, button, route, inspect, client, writer }) {
  const input = {
    name: '조직장 결재 확인',
    fields: [{ id: 'reason', label: '사유', kind: 'text', required: true }],
    active: true,
    leadRoute: true,
    approverIds: [],
    referenceIds: [],
  }
  const form = await admin.post(url, input, 201)
  const title = '조직장이 결재할 기안'
  await client.post(
    '/approvals',
    { title, body: '', formId: form.id, formVersion: form.version, values: { reason: '확인' } },
    201,
  )
  const member = [writer.membershipId]
  const main = await fixture(origin, async (db) => {
    const where = "WHERE tenant_id='sand' AND member_id=$1 AND team_id='product'"
    const { rows } = await db.query(`SELECT is_primary FROM team_members ${where}`, member)
    await db.query(`UPDATE team_members SET is_primary=true ${where}`, member)
    return rows[0].is_primary
  })
  try {
    await page.goto(origin + '/app')
    await button('결재').click()
    await button('내 기안').click()
    await page.getByRole('button', { name: new RegExp(title) }).click()
    await expect(route.getByText('조직장 자동 지정', { exact: true })).toBeVisible()
    await expect(route.locator('.biz-person')).toHaveCount(1)
    await inspect('route-form-lead')
    await button('참조자 수정', route).click()
    await expect(peopleField(route, '참조자')).toBeVisible()
    await inspect('route-form-lead-reference')
    await button('다음', route).click()
    await expect(button('결재 요청', route)).toBeVisible()
    await inspect('route-form-lead-review')
    await page.keyboard.press('Escape')
    await expect(route).toHaveCount(0)
  } finally {
    await fixture(origin, (db) =>
      db.query(
        "UPDATE team_members SET is_primary=$2 WHERE tenant_id='sand' AND member_id=$1 AND team_id='product'",
        [...member, main],
      ),
    )
  }
  await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
}

// Answering a document asks its question at the end of a long dialog. The buttons of that step stay
// below the question and the reason, and only the buttons of a whole dialog stick to its edge.
async function stepButtons({ page, admin, button, writer, large }) {
  const title = `버튼 위치 확인 문서${large ? ' 큰 글자' : ''}`
  const body = Array.from({ length: 30 }, (_, i) => `${i + 1}번째 준비 항목을 확인합니다.`).join('\n')
  const { approval } = await admin.get('/me/policies')
  const filed = await act(admin, await admin.post('/approvals', { title, body }, 201), 'submit', {
    policyVersion: approval.version,
    stages: [seq(writer)],
  })
  const dialog = page.getByRole('dialog').last()
  const steps = [
    ['결재 대기', title, '승인', '이 문서를 승인할까요?'],
    ['결재 대기', title, '반려', '문서를 반려할까요?'],
    ['내 기안', '새 항목 화면 검증', '회수', '결재를 요청한 문서를 회수할까요?'],
  ]
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    for (const [list, name, action, question] of steps) {
      await page.setViewportSize({ width: 1440, height: 900 })
      await button(list).click()
      await page
        .getByRole('button', { name: new RegExp(name) })
        .first()
        .click()
      await expect(button(action, dialog)).toBeVisible()
      await page.setViewportSize({ width, height })
      if (action === '반려') {
        // The button stands out from the box it is in.
        const shades = await button(action, dialog).evaluate((node) =>
          [node, node.closest('.biz-inset')].map((part) => getComputedStyle(part).backgroundColor),
        )
        assert.notEqual(shades[0], shades[1], '반려 버튼이 상자와 같은 색입니다')
      }
      // Someone who read to the end presses the button there.
      await dialog.evaluate((node) => node.scrollTo(0, node.scrollHeight))
      await button(action, dialog).click()
      await expect(dialog.getByText(question, { exact: true })).toBeVisible()
      const covered = await dialog.evaluate((node) => {
        const form = [...node.querySelectorAll('form')].at(-1)
        const top = form.querySelector('.mx-actions').getBoundingClientRect().top
        return [...form.querySelectorAll('b, textarea')]
          .map((part) => [part.tagName, part.getBoundingClientRect().bottom - top])
          .filter(([, over]) => over > 0)
      })
      assert.deepEqual(covered, [], `${action} 확인의 질문과 사유가 버튼에 가립니다 (${width}px)`)
      await button('취소', dialog).click()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await act(admin, filed, 'withdraw')
}

// The absence form: people in a row of their own and a period with times. It comes before the company's
// own forms, which sort by name.
async function absenceLayout({ page, admin, button, draft, route, inspect, boss }) {
  // Forms are never deleted, so a second pass switches on the ones made by the first.
  const start = async (input) => {
    const old = (await admin.get(url)).items.find((f) => f.name === input.name)
    return old
      ? admin.request('PUT', `${url}/${old.id}`, { ...input, active: true }, 200, match(old))
      : admin.post(url, { ...input, active: true }, 201)
  }
  const ownForm = { ...reasonForm, name: '가장 앞 이름' }
  const form = await start({ ...absenceForm, approverIds: [boss] })
  const own = await start(ownForm)
  await page.goto(page.url())
  await button('결재').click()
  await button('새 기안').click()
  const names = draft.getByRole('group', { name: '양식', exact: true }).locator('strong')
  await expect(names.filter({ hasText: absenceForm.name })).toBeVisible()
  const listed = await names.allTextContents()
  assert.equal(listed[0], '일반 기안')
  assert.ok(listed.indexOf('품의서') < listed.indexOf('지출결의서'))
  assert.ok(listed.indexOf('지출결의서') < listed.indexOf(form.name))
  assert.ok(listed.indexOf(form.name) < listed.indexOf(own.name))
  await draft.getByText(form.name, { exact: true }).click()
  await button('다음', draft).click()
  await draft.getByLabel('문서 제목').fill('12월 29일 외부 교육')
  const rows = await draft
    .locator('.biz-form-row')
    .evaluateAll((all) => all.map((row) => row.childElementCount))
  assert.deepEqual(rows, [2, 1, 1, 2])
  await draft.getByLabel('부재 종류').selectOption('교육')
  await fillWhen(draft, '기간 시작', '2026-12-29T13:00')
  await draft.getByLabel('기간 종료 날짜').fill('2026-12-29')
  // A day without its time is no value, and only the empty field is marked.
  await button('다음', draft).click()
  await expect(draft.getByText('시작 시간과 종료 시간을 모두 선택해 주세요.')).toBeVisible()
  await expect(draft.getByLabel('기간 종료 시간')).toHaveAttribute('aria-invalid', 'true')
  await expect(draft.getByLabel('기간 종료 날짜')).not.toHaveAttribute('aria-invalid', 'true')
  await draft.getByLabel('기간 종료 시간').fill('13:00')
  await draft.getByLabel('장소 (선택)').click()
  await expect(draft.getByText('종료 시간을 시작 시간보다 늦게 선택해 주세요.')).toBeVisible()
  await draft.getByLabel('기간 종료 시간').fill('18:00')
  await expect(draft.getByText('종료 시간을 시작 시간보다 늦게 선택해 주세요.')).toHaveCount(0)
  await inspect('compose-form-absence')
  await button('다음', draft).click()
  await button('다음', route).click()
  await button('결재 요청', route).click()
  await expect(route).toHaveCount(0)
  await button('내 기안').click()
  await page
    .getByRole('button', { name: /12월 29일 외부 교육/ })
    .first()
    .click()
  await expect(page.getByText(/12월 29일 13:00 ~ 18:00/)).toBeVisible()
  await inspect('compose-form-absence-filed')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await admin.request('PUT', `${url}/${form.id}`, absenceForm, 200, match(form))
  await admin.request('PUT', `${url}/${own.id}`, ownForm, 200, match(own))
}

// The starter transfer form: the writer and department are filled in, the rest is required but the file.
async function transferLayout({ page, admin, button, draft, route, inspect }) {
  const off = (await admin.get(url)).items.find((f) => f.name === transferForm)
  const { name, description, fields, approverIds, referenceIds } = off
  const input = { name, description, fields, approverIds, referenceIds }
  const form = await admin.request('PUT', `${url}/${off.id}`, { ...input, active: true }, 200, match(off))
  await page.goto(page.url())
  await button('결재').click()
  await button('새 기안').click()
  await draft.getByText(transferForm, { exact: true }).click()
  // The department is not there yet. It fills itself in, so the focus goes to what the writer left out.
  const teams = /\/v1\/teams(\?|$)/
  let arrive
  const late = new Promise((resolve) => {
    arrive = resolve
  })
  await page.route(teams, async (request) => {
    await late
    await request.continue()
  })
  await button('다음', draft).click()
  await draft.getByLabel('문서 제목').fill('12월 사무용품 대금 지급')
  await expect(draft.getByLabel('부서', { exact: true })).toHaveValue('불러오는 중…')
  await button('다음', draft).click()
  await expect(draft.getByText('받는 곳을 입력해 주세요.', { exact: true })).toBeVisible()
  await expect(draft.getByLabel('받는 곳')).toBeFocused()
  await expect(draft.getByText('부서를 선택해 주세요.', { exact: true })).toHaveCount(0)
  arrive()
  await expect(draft.getByLabel('부서', { exact: true })).not.toHaveValue('불러오는 중…')
  await expect(draft.getByLabel('받는 곳')).toBeFocused()
  await page.unroute(teams)
  await draft.getByLabel('받는 곳').fill('달빛문구')
  await draft.getByLabel('지급 희망일').fill('2026-12-28')
  await draft.getByLabel('금액(VAT 포함)').fill('330000')
  await draft.getByLabel('은행').fill('가상은행')
  await draft.getByLabel('계좌번호').fill('000-0000-0000')
  await draft.getByLabel('예금주').fill('달빛문구')
  await draft.getByLabel('증빙 종류').selectOption('나중에 제출')
  const team = draft.getByRole('combobox', { name: '부서' })
  if (await team.count()) await team.selectOption({ index: 1 })
  await inspect('compose-form-transfer')
  await button('다음', draft).click()
  await expect(route.getByText(/330,000원/).first()).toBeVisible()
  await button('다음', route).click()
  await button('결재 요청', route).click()
  await expect(route).toHaveCount(0)
  await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
}

// The expense and purchase forms of a new company. The table's total fills the amount with one press.
async function newDefaultsLayout({ page, admin, button, draft, route, inspect, large }) {
  const suffix = large ? ' 큰 글자' : ''
  const write = async (input, scene, title, fill, total) => {
    const name = `새 ${input.name}${suffix}`
    const form = await admin.post(url, { ...input, name, active: true }, 201)
    await page.goto(page.url())
    await button('결재').click()
    await button('새 기안').click()
    await draft.getByText(name, { exact: true }).click()
    await button('다음', draft).click()
    await draft.getByLabel('문서 제목').fill(title)
    // The department fills itself in. Until then the draft does not go on.
    await expect(draft.getByLabel('부서', { exact: true })).not.toHaveValue('불러오는 중…')
    await fill()
    await button(`표 합계 ${total} 넣기`, draft).click()
    await inspect(scene)
    await button('다음', draft).click()
    await expect(route.getByText(new RegExp(total)).first()).toBeVisible()
    await button('다음', route).click()
    await button('결재 요청', route).click()
    await expect(route).toHaveCount(0)
    await admin.request('PUT', `${url}/${form.id}`, { ...input, name, active: false }, 200, match(form))
  }
  const cell = (label) => draft.getByLabel(label, { exact: true })
  await write(
    expenseForm,
    'compose-form-expense',
    '연말 워크숍 비용 정산',
    async () => {
      await draft.getByLabel('지출 목적').fill('워크숍 대관')
      await draft.getByLabel('지급 방법').selectOption('개인 카드·현금')
      await draft.getByLabel('지출일(지급 희망일)').fill('2026-12-12')
      await draft.getByLabel('증빙 종류').selectOption('카드 영수증')
      // The ready row left empty is not saved, and the optional table does not hold the document back.
      await draft.getByLabel('합계 금액(VAT 포함)').fill('1')
      await button('다음', draft).click()
      await button('이전', route).click()
      await expect(draft.locator('tbody tr')).toHaveCount(1)
      await expect(button('1행 삭제', draft)).toBeDisabled()
      await cell('1행 항목').fill('대관비')
      await cell('1행 금액').fill('350000')
    },
    '350,000원',
  )
  await write(
    purchaseForm,
    'compose-form-purchase',
    '새 자리 사무용품 구매',
    async () => {
      await draft.getByLabel('구매 목적').fill('새 자리 준비')
      await draft.getByLabel('필요한 날').fill('2026-12-28')
      await cell('1행 품명').fill('모니터 받침대')
      await cell('1행 수량').fill('5')
      await cell('1행 금액').fill('150000')
    },
    '150,000원',
  )
}

// A saved draft whose department no longer fits the writer goes back to the item to fix. A draft
// left without a department for someone in several says it was not chosen, while a document filed for
// someone who had none keeps saying so after they join one.
async function staleLayout({ page, origin, keys, admin, button, route, boss }) {
  const writer = api(origin)
  const yunId = (await writer.login('yun', keys.yun, 'sand')).find((m) => m.tenantId === 'sand').membershipId
  const input = {
    name: '부서 다시 고르기 검증',
    fields: [
      { id: 'lead', label: '작성자', kind: 'member', required: true },
      { id: 'team', label: '부서', kind: 'department', required: true },
    ],
    active: true,
    approverIds: [boss],
    referenceIds: [],
  }
  const form = await admin.post(url, input, 201)
  const data = { body: '', formId: form.id, formVersion: form.version }
  const solId = (await admin.get('/members')).items.find((p) => p.displayName === '박솔').id
  const join = (team, member = yunId) =>
    fixture(origin, (db) =>
      db.query('INSERT INTO team_members(tenant_id,team_id,member_id,is_primary) VALUES ($1,$2,$3,false)', [
        'sand',
        team,
        member,
      ]),
    )
  const leave = (team, member = yunId) =>
    fixture(origin, (db) =>
      db.query('DELETE FROM team_members WHERE tenant_id=$1 AND team_id=$2 AND member_id=$3', [
        'sand',
        team,
        member,
      ]),
    )
  const filed = '부서 없이 올린 기안'
  const teams = await fixture(origin, (db) =>
    db.query(
      `DELETE FROM team_members WHERE tenant_id='sand' AND member_id=$1
       RETURNING tenant_id,team_id,member_id,is_primary`,
      [solId],
    ),
  )
  try {
    const none = await writer.post('/approvals', { ...data, title: filed, values: { lead: [solId] } }, 201)
    const { version } = await admin.get('/admin/policies/approval')
    await act(writer, none, 'submit', { policyVersion: version, stages: [seq(boss)] })
  } finally {
    await fixture(origin, async (db) => {
      for (const row of teams.rows)
        await db.query(
          'INSERT INTO team_members(tenant_id,team_id,member_id,is_primary) VALUES ($1,$2,$3,$4)',
          [row.tenant_id, row.team_id, row.member_id, row.is_primary],
        )
    })
  }
  await join('design')
  await join('product', solId)
  const settled = '부서가 하나로 바뀐 기안'
  try {
    const moved = '부서가 바뀐 기안'
    await writer.post(
      '/approvals',
      { ...data, title: moved, values: { lead: [yunId], team: ['design'] } },
      201,
    )
    await writer.post(
      '/approvals',
      { ...data, title: '부서를 고르지 않은 기안', values: { lead: [boss] } },
      201,
    )
    await writer.post(
      '/approvals',
      { ...data, title: settled, values: { lead: [solId], team: ['product'] } },
      201,
    )
    await leave('design')
    await leave('product', solId)
    await fixture(origin, async (db) => {
      await db.query(`INSERT INTO teams(tenant_id,id,name) VALUES ('sand','stale-lab','연구소')`)
    })
    await join('stale-lab')
    await page.goto(page.url())
    await button('결재').click()
    await button('내 기안').click()
    await page.getByRole('button', { name: new RegExp(moved) }).click()
    await button('다음', route).click()
    const editor = draftStep(page, '작성')
    const team = editor.getByRole('combobox', { name: '부서' })
    await expect(team).toBeFocused()
    await expect(team).toHaveValue('')
    await expect(
      editor.getByText('이윤서님은 이제 디자인팀이 아니에요. 부서를 다시 골라 주세요.'),
    ).toBeVisible()
    await team.selectOption({ label: '제품팀' })
    await expect(editor.getByText(/부서를 다시 골라 주세요/)).toHaveCount(0)
    // The document just saved is used at once, even while it is still being read again.
    const slow = /\/v1\/approvals\/[0-9a-f-]{36}$/
    await page.route(slow, async (call) => {
      if (call.request().method() === 'GET') await new Promise((done) => setTimeout(done, 2000))
      await call.continue().catch(() => {})
    })
    await button('다음', editor).click()
    await button('다음', route).click()
    await button('결재 요청', route).click()
    await page.unroute(slow)
    await expect(route).toHaveCount(0)
    // With one department left there is nothing to choose: it is set right and said plainly.
    await button('내 기안').click()
    await page.getByRole('button', { name: new RegExp(settled) }).click()
    await button('다음', route).click()
    const fixed = editor.getByRole('textbox', { name: '부서' })
    await expect(fixed).toHaveValue('디자인팀')
    await expect(fixed).toBeFocused()
    const told = editor.getByText('박솔님은 이제 제품팀이 아니에요. 부서를 디자인팀으로 바꿨어요.')
    await expect(told).toBeVisible()
    await expect(told).not.toHaveClass(/mg-field-error/)
    await expect(fixed).not.toHaveAttribute('aria-invalid', 'true')
    await button('다음', editor).click()
    await button('다음', route).click()
    await button('결재 요청', route).click()
    await expect(route).toHaveCount(0)
    // A required item left empty in a draft leads back to it. A single department is filled in and said.
    const gap = '부서를 비워 둔 기안'
    await writer.post('/approvals', { ...data, title: gap, values: { lead: [solId] } }, 201)
    await page.goto(page.url())
    await button('결재').click()
    await button('내 기안').click()
    await page.getByRole('button', { name: new RegExp(gap) }).click()
    await button('다음', route).click()
    await expect(fixed).toHaveValue('디자인팀')
    await expect(editor.getByText('박솔님의 부서를 디자인팀으로 채웠어요.')).toBeVisible()
    await expect(fixed).not.toHaveAttribute('aria-invalid', 'true')
    await button('다음', editor).click()
    await button('다음', route).click()
    await button('결재 요청', route).click()
    await expect(route).toHaveCount(0)
    // The same holds for a form that names no one, where there is no directory to wait for.
    const plain = await admin.post(
      url,
      {
        ...input,
        name: '빈칸 이어 주기 검증',
        fields: [{ id: 'why', label: '사유', kind: 'text', required: true }],
      },
      201,
    )
    const blank = '사유를 비워 둔 기안'
    await writer.post(
      '/approvals',
      { body: '', formId: plain.id, formVersion: plain.version, title: blank, values: {} },
      201,
    )
    await page.goto(page.url())
    await button('결재').click()
    await button('내 기안').click()
    await page.getByRole('button', { name: new RegExp(blank) }).click()
    await button('다음', route).click()
    const why = editor.getByLabel('사유')
    await expect(why).toBeFocused()
    await expect(why).toHaveAttribute('aria-invalid', 'true')
    await why.fill('행사 준비')
    await button('다음', editor).click()
    await button('다음', route).click()
    await button('결재 요청', route).click()
    await expect(route).toHaveCount(0)
    await admin.request(
      'PUT',
      `${url}/${plain.id}`,
      { ...input, name: plain.name, fields: plain.fields, active: false },
      200,
      match(plain),
    )
    // Once the form is retired the draft shows its values; the missing choice is not a lack of one.
    await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
    await button('내 기안').click()
    await page.getByRole('button', { name: /부서를 고르지 않은 기안/ }).click()
    await expect(page.getByText('선택하지 않음', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await button('내 기안').click()
    await page.getByRole('button', { name: new RegExp(filed) }).click()
    await expect(page.getByText('소속 부서 없음', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
  } finally {
    await leave('design')
    await leave('stale-lab')
    await leave('product', solId)
    await fixture(origin, (db) => db.query(`DELETE FROM teams WHERE tenant_id='sand' AND id='stale-lab'`))
  }
}

// Writes and files a document that uses every newer kind of item.
async function newKindsLayout({ page, admin, button, draft, route, inspect, large, approver, boss }) {
  const long = '전시회 준비를 위해 함께 이동하는 협력 부서'
  const input = {
    name: `새 항목 화면 검증${large ? ' 큰 글자' : ''}`,
    fields: [
      { id: 'guide', label: '안내', kind: 'notice', required: false, text: '출발 3일 전까지 올려 주세요.' },
      { id: 'days', label: '출장 기간', kind: 'period', required: true },
      { id: 'lead', label: '출장자', kind: 'member', required: true },
      { id: 'who', label: '동행자', kind: 'member', required: true, multiple: true },
      { id: 'team', label: long, kind: 'department', required: true },
      { id: 'line', label: '준비와 비용', kind: 'divider', required: false },
      { id: 'needs', label: '준비물', kind: 'multiChoice', required: true, options: ['노트북', '명함'] },
      {
        id: 'costs',
        label: '비용 내역',
        kind: 'table',
        required: false,
        sum: true,
        columns: [
          { id: 'type', label: '구분', kind: 'choice', options: ['교통', '숙박'] },
          { id: 'cost', label: '금액', kind: 'amount' },
          { id: 'count', label: '수량', kind: 'number' },
        ],
      },
      { id: 'total', label: '신청 금액', kind: 'amount', required: true },
    ],
    active: true,
    approverIds: [approver],
    referenceIds: [],
  }
  const form = await admin.post(url, input, 201)
  await page.goto(page.url())
  await button('결재').click()
  await button('새 기안').click()
  await draft.getByText(input.name, { exact: true }).click()
  await button('다음', draft).click()
  await draft.getByLabel('문서 제목').fill(input.name)
  await draft.getByLabel('출장 기간 시작일').fill('2026-12-23')
  await draft.getByLabel('출장 기간 종료일').fill('2026-12-21')
  await button('다음', draft).click()
  await expect(draft.getByText('종료일을 시작일과 같거나 늦게 선택해 주세요.')).toBeVisible()
  await expect(draft.getByLabel('출장 기간 시작일')).toBeFocused()
  await draft.getByLabel('출장 기간 종료일').fill('2026-12-24')
  // The writer starts as 출장자, and the department follows whoever is chosen there.
  const lead = peopleField(draft, '출장자')
  await expect(lead).not.toHaveText('구성원을 선택해 주세요')
  await expect(draft.getByRole('textbox', { name: long })).toHaveValue('제품팀')
  // Someone in two departments gets the choice between them.
  const traveller = (await admin.get('/members')).items.find((p) => p.id === boss).displayName
  // Three items share a row here. The narrow list still keeps every name on one line.
  await lead.click()
  const narrow = peopleList(draft, '출장자')
  await narrow.getByRole('searchbox').fill('팀')
  await expect(narrow.getByRole('listitem').first()).toBeVisible()
  const broken = await narrow
    .locator('.mg-check-name > b')
    .evaluateAll((names) => names.filter((e) => e.getClientRects().length > 1).map((e) => e.textContent))
  assert.deepEqual(broken, [], '좁은 목록에서 꺾인 이름')
  if (process.env.MINGLE_VISUAL !== '1') await inspect('compose-form-narrow')
  // Escape right after opening closes the list, not the dialog around it.
  await page.keyboard.press('Escape')
  await expect(narrow).toHaveCount(0)
  await lead.click()
  await page.keyboard.press('Escape')
  await expect(narrow).toHaveCount(0)
  await expect(draft).toBeVisible()
  await chooseOne(draft, '출장자', traveller)
  await expect(lead).toHaveText(traveller)
  const team = draft.getByRole('combobox', { name: long })
  await expect(team.getByRole('option')).toHaveCount(3)
  await expect(team).toHaveValue('')
  // Someone in two departments must choose one before filing.
  await button('다음', draft).click()
  await expect(draft.getByText(`${long}를 선택해 주세요.`)).toBeVisible()
  await team.selectOption({ label: '디자인팀' })
  const people = peopleField(draft, '동행자')
  // The folded field is as tall as the fields beside it.
  assert.equal(Math.round((await people.boundingBox()).height), Math.round((await lead.boundingBox()).height))
  await people.click()
  const list = peopleList(draft, '동행자')
  const search = list.getByRole('searchbox')
  await search.fill('없는 사람')
  await expect(list.getByText('검색 결과가 없어요.')).toBeVisible()
  // A team name finds its people, and Enter takes the only match without submitting the form.
  await search.fill('제품팀')
  await expect(list.getByRole('listitem').filter({ hasText: '이윤서' })).toContainText('제품팀')
  await search.fill('이윤서')
  await search.press('Enter')
  await expect(people).toHaveText('이윤서')
  await choosePeople(people, '박솔')
  await expect(people).toHaveText('이윤서, 박솔')
  await people.click()
  if (process.env.MINGLE_VISUAL !== '1') await inspect('compose-form-people')
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await draft.getByLabel('명함').check()
  // One row is ready to type in, and there is nothing to take away yet.
  await expect(draft.locator('tbody tr')).toHaveCount(1)
  await expect(button('1행 삭제', draft)).toBeDisabled()
  await draft.getByLabel('1행 구분').selectOption('교통')
  await expect(button('1행 삭제', draft)).toBeEnabled()
  // An amount that can never be right is marked as it is typed, and the total says it cannot add up.
  const cost = draft.getByLabel('1행 금액')
  const issue = draft.getByText('0 이상의 원 단위 숫자로 입력해 주세요.', { exact: true })
  await cost.fill('1.5')
  await expect(draft.locator('tfoot')).toHaveText(/합계.*금액을 확인해 주세요/)
  await expect(cost).toHaveAttribute('aria-invalid', 'true')
  await expect(issue).toBeVisible()
  await cost.fill('-500')
  await draft.getByLabel('명함').focus()
  await button('다음', draft).click()
  await expect(cost).toBeFocused()
  await expect(cost).toHaveAttribute('aria-invalid', 'true')
  await expect(issue).toBeVisible()
  await expect(draft).toBeVisible()
  // The cell stays marked until its amount is right.
  await cost.fill('-5')
  await expect(cost).toHaveAttribute('aria-invalid', 'true')
  await cost.fill('30000')
  await expect(issue).toHaveCount(0)
  // Copied amounts lose their unit and gain commas.
  await cost.fill('30,000원')
  await expect(cost).toHaveValue('30,000')
  await expect(cost).not.toHaveAttribute('aria-invalid', 'true')
  await expect(draft.locator('tfoot')).toHaveText(/합계.*30,000원/)
  // Each wrong cell says its own reason, and the cells beside it stay where they were.
  const count = draft.getByLabel('1행 수량')
  await expect(cost).toHaveAttribute('inputmode', 'numeric')
  await expect(count).toHaveAttribute('inputmode', 'decimal')
  await fieldsHold({
    page,
    root: draft,
    label: '결재 양식 표',
    provoke: async () => {
      await count.fill('두 장')
      await expect(draft.getByText('숫자로 입력해 주세요.', { exact: true })).toBeVisible()
      await expect(cost).not.toHaveAttribute('aria-invalid', 'true')
    },
  })
  await button('다음', draft).click()
  await expect(count).toBeFocused()
  await count.fill('1.5')
  await expect(count).not.toHaveAttribute('aria-invalid', 'true')
  // Marks follow their row: removing a row takes its marks away and moves the ones below up.
  await button('행 추가', draft).click()
  await button('행 추가', draft).click()
  await draft.getByLabel('3행 금액').fill('-7')
  await button('다음', draft).click()
  await expect(draft.getByLabel('3행 금액')).toBeFocused()
  await draft.getByLabel('2행 수량').fill('2')
  await button('2행 삭제', draft).click()
  await expect(draft.getByLabel('2행 금액')).toHaveValue('-7')
  await expect(draft.getByLabel('2행 금액')).toHaveAttribute('aria-invalid', 'true')
  await expect(issue).toHaveCount(1)
  await button('2행 삭제', draft).click()
  await expect(issue).toHaveCount(0)
  await expect(cost).not.toHaveAttribute('aria-invalid', 'true')
  // The total is offered beside the amount and goes in only when pressed.
  const total = draft.getByLabel('신청 금액')
  await expect(total).toHaveValue('')
  await button('표 합계 30,000원 넣기', draft).click()
  await expect(total).toHaveValue('30,000')
  await expect(button('표 합계 30,000원 넣기', draft)).toHaveCount(0)
  await inspect('compose-form-items')
  await button('다음', draft).click()
  await button('다음', route).click()
  await button('결재 요청', route).click()
  await expect(route).toHaveCount(0)
  await button('내 기안').click()
  await page
    .getByRole('button', { name: new RegExp(input.name) })
    .first()
    .click()
  // The year shows once these days are no longer in the current year.
  await expect(page.getByText(/^(2026년 )?12월 23일 ~ (2026년 )?12월 24일$/)).toBeVisible()
  await expect(page.getByText('이윤서, 박솔')).toBeVisible()
  await expect(page.getByText(traveller, { exact: true }).first()).toBeVisible()
  await expect(page.getByText('디자인팀', { exact: true }).first()).toBeVisible()
  // The wrapper takes no space of its own, so its parts keep the dialog's gaps.
  await expect(page.locator('.biz-editor').first()).toHaveCSS('display', 'contents')
  await inspect('approval-form-values')
  await admin.request('PUT', `${url}/${form.id}`, { ...input, active: false }, 200, match(form))
}
