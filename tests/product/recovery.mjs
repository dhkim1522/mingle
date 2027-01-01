import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture } from './managed-login.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const match = (tag) => ({ 'If-Match': tag })
const path = '/approvals/recovery/new'
const empty = '"empty"'

export async function recoveryTest(origin, keys, author, reviewer) {
  const app = api(origin),
    other = api(origin),
    peer = api(origin)
  const [{ membershipId: me }] = await app.login('yun', keys.yun, 'sand')
  await other.login('jin', keys.jin, 'moon')
  await peer.login('sol', keys.sol, 'sand')

  const suggestions = (await app.get('/me/policies')).approval
  assert.equal(suggestions.leaveDefault.source, 'teamLead')
  const lead = suggestions.leaveDefault.stages[0].approverIds[0]
  assert.notEqual(lead, me)
  assert.equal((await peer.get('/me/policies')).approval.leaveDefault.source, 'hr')

  const value = { title: '복구 ' + randomUUID(), body: '공유되지 않은 본문', amount: '0' }
  const headers = { ...match(empty), 'Idempotency-Key': randomUUID() }
  const save = () => app.request('PUT', path, value, 200, headers)
  const saved = await save()
  assert.equal((await save()).etag, saved.etag)
  assert.deepEqual((await app.get(path)).draft, value)
  for (const outsider of [other, peer]) assert.deepEqual(await outsider.get(path), { etag: empty })
  await app.request('PUT', path, value, 412, match(empty))
  await app.request('DELETE', path, undefined, 412, match(empty))
  await fixture(origin, async (db) => {
    const {
      rows: [row],
    } = await db.query(
      "SELECT payload FROM approval_recoveries WHERE tenant_id='sand' AND member_id=$1 AND slot='new'",
      [me],
    )
    assert.equal(row.payload.includes(Buffer.from(value.body)), false)
    await db.query(
      "UPDATE approval_recoveries SET updated_at=now()-interval '25 hours' WHERE tenant_id='sand' AND member_id=$1 AND slot='new'",
      [me],
    )
  })
  assert.deepEqual(await app.get(path), { etag: empty })

  const panel = author.getByRole('dialog')
  await button(author, '새 기안').click()
  // Without a saved copy the dialog starts with the form picker.
  await button(panel, '다음').click()
  await expect(panel.getByLabel('문서 제목')).toBeVisible()
  // Commit a PUT but lose the response. Discard must replay that exact PUT then erase its revision.
  await author.route(
    '**/v1/approvals/recovery/new',
    async (route) => {
      const response = await route.fetch()
      assert.equal(response.status(), 200)
      await route.abort()
    },
    { times: 1 },
  )
  await panel.getByLabel('문서 제목').fill('응답 유실')
  await expect(button(panel, '다시 저장')).toBeVisible()
  assert.equal((await app.get(path)).draft.title, '응답 유실')
  await author.keyboard.press('Escape')
  await button(author, '나가기').click()
  await expect(panel).toHaveCount(0)
  assert.deepEqual(await app.get(path), { etag: empty })

  await button(author, '새 기안').click()
  await button(panel, '다음').click()
  await panel.getByLabel('문서 제목').fill(value.title)
  await panel.getByLabel('본문').fill(value.body)
  // A manual save can race the debounce. Even a failed POST must leave a recoverable copy.
  await author.route(
    '**/v1/approvals',
    (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  await panel.getByLabel('금액').fill('0')
  await button(panel, '다음').click()
  await expect(button(panel, '다음')).toBeEnabled()
  await expect(panel.getByText(/자동 저장 ·/)).toBeVisible()
  assert.deepEqual((await app.get(path)).draft, value)
  assert.equal(
    await author.evaluate(
      (text) => [localStorage, sessionStorage].some((storage) => JSON.stringify(storage).includes(text)),
      value.body,
    ),
    false,
  )
  await button(reviewer, '새 기안').click()
  await button(reviewer.getByRole('dialog'), '다음').click()
  await expect(reviewer.getByLabel('문서 제목')).toHaveValue('')
  await reviewer.keyboard.press('Escape')

  await author.reload()
  await button(author, '결재').click()
  await button(author, '이어 쓰기').click()
  await expect(panel.getByLabel('문서 제목')).toHaveValue(value.title)
  await expect(panel.getByLabel('본문')).toHaveValue(value.body)
  await expect(panel.getByLabel('금액')).toHaveValue('0')
  await button(panel, '다음').click()
  await button(panel, '이전').click()
  assert.deepEqual(await app.get(path), { etag: empty })
  const doc = (await app.get('/approvals?box=drafts')).items.find((d) => d.title === value.title)
  const edit = '/approvals/recovery/' + doc.id
  await panel.getByLabel('본문').fill('수정본')
  await expect(panel.getByText(/자동 저장 ·/)).toBeVisible()
  await peer.get(edit, 404)
  assert.equal((await app.get(edit)).draft.body, '수정본')
  await app.post(
    '/approvals/' + doc.id + '/submit',
    { policyVersion: suggestions.version, stages: suggestions.leaveDefault.stages },
    409,
    match(doc.etag),
  )
  await button(panel, '편집 취소').click()
  await button(author, '나가기').click()
  await expect(button(panel, '이전')).toBeVisible()
  assert.deepEqual(await app.get(edit), { etag: empty })
  await expect(panel.getByText(value.title, { exact: true })).toBeVisible()
  // A second session saves and submits this draft while the first window is still editing.
  await button(panel, '이전').click()
  await expect(panel.getByLabel('본문')).toHaveValue(value.body)
  await panel.getByLabel('본문').fill('열린 창의 수정 내용')
  await expect(panel.getByText(/자동 저장 ·/)).toBeVisible()
  const copy = await app.get(edit)
  const filed = await app.patch(
    '/approvals/' + doc.id,
    { title: doc.title, body: '다른 창에서 저장', recoveryEtag: copy.etag },
    doc.etag,
  )
  const submitted = await app.post(
    '/approvals/' + doc.id + '/submit',
    { policyVersion: suggestions.version, stages: suggestions.leaveDefault.stages },
    200,
    match(filed.etag),
  )
  await author.evaluate(() => window.dispatchEvent(new Event('mingle:business')))
  await expect(button(panel, '저장')).toBeVisible()
  await expect(panel.getByLabel('본문')).toHaveValue('열린 창의 수정 내용')
  await button(panel, '저장').click()
  await button(panel, '이전').click()
  await expect(panel.getByLabel('본문')).toHaveValue('열린 창의 수정 내용')
  assert.equal((await app.get('/approvals/' + doc.id)).body, '다른 창에서 저장')
  await app.post('/approvals/' + doc.id + '/withdraw', undefined, 200, match(submitted.etag))
  await button(panel, '닫기').click()

  // A newer copy from another tab must survive even if this editor closes.
  await button(author, '새 기안').click()
  await button(panel, '다음').click()
  await panel.getByLabel('문서 제목').fill('다른 창 확인')
  await expect(panel.getByText(/자동 저장 ·/)).toBeVisible()
  const previous = await app.get(path)
  const next = await app.request('PUT', path, value, 200, match(previous.etag))
  await panel.getByLabel('본문').fill('나중에 저장')
  await expect(button(panel, '저장')).toBeVisible()
  await author.keyboard.press('Escape')
  await button(author, '나가기').click()
  await expect(panel).toHaveCount(0)
  assert.equal((await app.get(path)).etag, next.etag)
  await app.request('DELETE', path, undefined, 204, match(next.etag))
}

export async function defaultRouteTest(origin, keys) {
  const admin = api(origin),
    employee = api(origin),
    reviewer = api(origin)
  await admin.login('min', keys.min, 'sand')
  await employee.login('yun', keys.yun, 'sand')
  const [{ membershipId: id }] = await reviewer.login('sol', keys.sol, 'sand')
  const policy = '/admin/policies/approval'
  const before = await admin.get(policy)
  const stages = [{ mode: 'sequential', approverIds: [id] }]
  const write = (rules, expected) =>
    admin.request(
      'PUT',
      policy,
      {
        rules,
        effectiveFrom: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }),
        reason: '휴가 기본 결재선 검증',
      },
      200,
      match(expected.etag),
    )
  const current = await write({ ...before.rules, leaveDefaultStages: stages }, before)
  try {
    assert.deepEqual((await employee.get('/me/policies')).approval.leaveDefault, {
      source: 'company',
      stages,
    })
    assert.equal((await reviewer.get('/me/policies')).approval.leaveDefault, undefined)
    await fixture(origin, async (db) => {
      // Simulate accounts without changing a real one or using a temporary password.
      await db.query("UPDATE accounts SET temporary_until=now()+interval '24 hours' WHERE id='sol'")
      try {
        // A new password is no reason to go around someone who already works here.
        assert.deepEqual((await employee.get('/me/policies')).approval.leaveDefault?.stages, stages)
        await db.query("UPDATE accounts SET signed_in=false WHERE id='sol'")
        assert.equal((await employee.get('/me/policies')).approval.leaveDefault, undefined)
        const item = await employee.post('/approvals', { title: '미활성 결재자 검증', body: '테스트' })
        await employee.post(
          '/approvals/' + item.id + '/route-preview',
          { stages, policyVersion: current.version },
          409,
          match(item.etag),
        )
      } finally {
        await db.query("UPDATE accounts SET temporary_until=NULL WHERE id='sol'")
      }
    })
  } finally {
    await write(before.rules, current)
  }
}
