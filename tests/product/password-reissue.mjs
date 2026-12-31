import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { blank, settle } from './mail.mjs'
import { fixture } from './managed-login.mjs'
import { lastWeek, longAgo, settleFrom } from './missed-shifts.mjs'

const match = (item) => ({ 'If-Match': item.etag })
const seq = (...people) => people.map(({ id }) => ({ mode: 'sequential', approverIds: [id] }))

/**
 * A new password for someone who already works here: mail, approvals and missing days go on as before, and
 * nobody gets in with the temporary one. Someone who never signed in is still left out of all three.
 */
export async function passwordReissue(origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '재발급')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const author = await admin.colleague('ga', '가람', [team.id])
  const lead = await admin.colleague('na', '나래', [team.id], { leadTeamIds: [team.id] })
  const newcomer = await admin.colleague('da', '다온', [team.id])
  const [monday] = lastWeek()
  await publish(admin, 'work', { ...workRules, workdays: [1, 2, 3, 4, 5] })
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'amountRoute', 'reference'],
    parallelRule: 'all',
    amountRoutes: [{ minKrw: 0, maxExclusiveKrw: null, stages: seq(lead) }],
  })
  await longAgo(origin, admin.tenantId)

  const state = ({ id }) =>
    fixture(origin, async (db) => {
      const { rows } = await db.query(
        `SELECT a.temporary_until IS NOT NULL AS temporary,a.signed_in AS "signedIn" FROM accounts a
          JOIN members m ON m.account_id=a.id WHERE m.id=$1`,
        [id],
      )
      return rows[0]
    })
  const reissue = async (person) => {
    const current = await admin.get('/admin/members/' + person.id)
    const path = `/admin/members/${person.id}/temporary-password`
    await admin.post(path, { password: admin.password }, 201, match(current))
  }
  await admin.post('/admin/approval-forms', {
    name: '조직장 결재',
    fields: [{ id: 'reason', label: '사유', kind: 'text', required: true }],
    approverIds: [],
    referenceIds: [],
    active: true,
    leadRoute: true,
  })
  const { version } = (await author.get('/me/policies')).approval
  const submit = async (status = 200) => {
    const draft = await author.post('/approvals', { title: '장비 구매', body: '', amountKrw: 1000 })
    return author.post(`/approvals/${draft.id}/submit`, { policyVersion: version }, status, match(draft))
  }
  const send = async (person) => {
    const draft = await author.post('/mail/drafts', { ...blank, to: [{ address: person.email }] })
    await author.post(`/mail/drafts/${draft.id}/send`, undefined, 204, match(draft))
    return (await settle(origin, author, draft.id, admin.tenantId)).failures.map((f) => f.reason)
  }
  const missing = async ({ id }) => {
    await fixture(origin, (db) => db.query('DELETE FROM staff_missing_days WHERE member_id=$1', [id]))
    await settleFrom(origin, admin, monday)
    return fixture(origin, async (db) => {
      const { rows } = await db.query(
        'SELECT count(*)::int AS days FROM staff_missing_days WHERE member_id=$1 AND work_date BETWEEN $2 AND $2::date+6',
        [id, monday],
      )
      return rows[0].days
    })
  }

  await reissue(lead)
  assert.deepEqual(await send(lead), [], 'mail arrives while the new password waits')
  assert.equal((await submit()).steps[0].approverId, lead.id)
  assert.deepEqual((await author.get('/approval-forms')).leadApproverIds, [lead.id])
  assert.equal(await missing(lead), 5)
  assert.deepEqual(await state(lead), { temporary: true, signedIn: true })
  // None of that lets anybody in: the session is gone and the old password no longer works.
  await lead.get('/me', 401)
  await api(origin).post('/auth/login', { email: lead.email, password: lead.password }, 401)
  // The administrator still sees an account that waits for its password.
  assert.equal((await admin.get('/admin/members/' + lead.id)).firstLogin, true)

  // Someone who never signed in is not a colleague yet, however often the password is issued again.
  await fixture(origin, (db) =>
    db.query(
      `UPDATE accounts SET signed_in=false,temporary_until=now()+interval '1 day'
        WHERE id=(SELECT account_id FROM members WHERE id=$1)`,
      [newcomer.id],
    ),
  )
  await reissue(newcomer)
  assert.deepEqual(await state(newcomer), { temporary: true, signedIn: false })
  assert.deepEqual(await send(newcomer), ['notFound'])
  assert.equal(await missing(newcomer), 0)
  const plain = await author.post('/approvals', { title: '참조', body: '', amountKrw: 1000 })
  const reference = { policyVersion: version, referenceIds: [newcomer.id] }
  const refused = await author.post(`/approvals/${plain.id}/submit`, reference, 409, match(plain))
  assert.equal(refused, 'APPROVER_UNAVAILABLE')
  // A server from before the column only clears the deadline at the first sign-in. That is enough.
  await fixture(origin, (db) =>
    db.query(
      `UPDATE accounts SET password_hash=$2,temporary_until=NULL
        WHERE id=(SELECT account_id FROM members WHERE id=$1)`,
      [newcomer.id, randomUUID()],
    ),
  )
  assert.deepEqual(await state(newcomer), { temporary: false, signedIn: true })
}
