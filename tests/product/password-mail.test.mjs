import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

// Runs in a separate node:test process. Never use deployment credentials.
process.env.MINGLE_INSTANCE = 'pilot'
process.env.MINGLE_PASSWORD_LINKS_ENABLED = 'true'
delete process.env.MINGLE_PUBLIC_ORIGIN
delete process.env.MINGLE_RELEASE_SHA
process.env.RENDER_GIT_COMMIT = 'a'.repeat(40)
process.env.RENDER_EXTERNAL_HOSTNAME = 'mingle-mail-test.onrender.com'
process.env.MINGLE_WEB = Buffer.from(JSON.stringify({ signing: randomUUID() })).toString('base64url')
delete process.env.RESEND_API_KEY
delete process.env.MINGLE_MAIL_FROM
delete process.env.MINGLE_MAIL_TEST_TO
const { deliverySettings, drainMail, recoveryCode } = await import('../../apps/server/dist/password-mail.js')

test('시범판은 발신 설정을 모두 갖춘 경우에만 메일을 예약한다', () => {
  const checkDelivery = () => deliverySettings('owner@example.com')
  const unavailable = (error) => error.status === 503 && error.code === 'MAIL_UNAVAILABLE'
  assert.throws(checkDelivery, unavailable)
  process.env.RESEND_API_KEY = randomUUID()
  assert.throws(checkDelivery, unavailable)
  process.env.MINGLE_MAIL_TEST_TO = 'Owner@example.com'
  assert.ok(checkDelivery()?.from === 'Mingle <onboarding@resend.dev>')
  assert.throws(() => deliverySettings('other@example.com'), unavailable)
  process.env.MINGLE_MAIL_FROM = 'onboarding@resend.dev'
  assert.throws(() => deliverySettings('other@example.com'), unavailable)
  process.env.MINGLE_MAIL_FROM = 'Mingle <other@resend.dev>'
  assert.throws(checkDelivery, unavailable)
  process.env.MINGLE_MAIL_FROM = 'Mingle <noreply@mail.example.com>'
  assert.throws(() => deliverySettings('other@example.com'), unavailable)
  delete process.env.MINGLE_MAIL_FROM
  delete process.env.MINGLE_MAIL_TEST_TO
  assert.throws(checkDelivery, unavailable)
  process.env.MINGLE_MAIL_FROM = 'Mingle <noreply@mail.example.com>'
  assert.doesNotThrow(checkDelivery)
  assert.doesNotThrow(() => deliverySettings('other@example.com'))
})

test('시범판은 계정별 등록 주소에만 공개 HTTPS 링크를 보내고 접수 확인 후 발송 대기를 해제한다', async (t) => {
  const from = 'Mingle <noreply@mail.example.com>'
  const key = randomUUID()
  process.env.RESEND_API_KEY = key
  process.env.MINGLE_MAIL_FROM = from
  const rows = ['sand', 'moon'].map((company, i) => ({
    id: randomUUID(),
    company_id: company,
    company,
    display_name: '가상 구성원',
    email: 'test@' + company + '.mingle.test',
    personal_email: company + '@example.com',
    link_nonce: randomUUID(),
    first: i === 0,
  }))
  const ready = [rows[0], rows[1], rows[1]]
  const sent = []
  const pool = {
    query: async (sql, params) => {
      if (params) sent.push(params)
      return { rows: !params && sql.startsWith('UPDATE accounts') ? ready.splice(0, 1) : [] }
    },
  }
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...options })
    return Response.json(requests.length === 2 ? {} : { id: randomUUID() })
  })
  const errors = t.mock.method(console, 'error', () => {})
  await drainMail(pool)
  assert.equal(errors.mock.callCount(), 1)
  assert.equal(requests.length, 3)
  assert.equal(sent.length, 2)
  for (const [i, row] of rows.entries()) {
    const req = requests[i]
    const body = JSON.parse(req.body)
    assert.ok(
      req.url === 'https://api.resend.com/emails' && req.method === 'POST' && req.redirect === 'error',
    )
    assert.ok(
      req.headers.Authorization === 'Bearer ' + key && req.headers['Idempotency-Key'] === row.link_nonce,
    )
    assert.ok(body.from === from && !body.cc && !body.bcc)
    assert.deepEqual(body.to, [row.personal_email])
    assert.ok(body.html.includes(row.email) && body.text.includes(row.email))
    const title = row.first ? '계정 생성이 완료되었어요.' : '비밀번호 재설정 안내'
    assert.ok(
      body.subject === title && body.text.startsWith(title + '\n') && body.html.includes('>' + title + '<'),
    )
    const [logo] = body.attachments
    assert.ok(logo.content_type === 'image/png' && logo.content.startsWith('iVBORw0KGgo'))
    assert.ok(body.html.includes('src="cid:' + logo.content_id + '"'))
    assert.ok(!body.html.includes('<main') && body.html.includes('<table role="presentation"'))
    const href = body.html.match(/href="([^"]+)"/)?.[1]
    assert.ok(href && body.text.includes(href))
    const link = new URL(href)
    assert.ok(
      link.origin === 'https://mingle-mail-test.onrender.com' && link.pathname === '/login' && !link.search,
    )
    assert.ok(link.hash.startsWith((row.first ? '#setup=' : '#reset=') + row.link_nonce + '.'))
    assert.ok(sent[i][0] === row.id && sent[i][1] === row.link_nonce)
  }
  assert.ok(requests[1].headers['Idempotency-Key'] === requests[2].headers['Idempotency-Key'])
})

test('기본 발신 주소를 쓸 때 다른 구성원의 링크를 가입자에게 전달하지 않는다', async (t) => {
  process.env.RESEND_API_KEY = randomUUID()
  process.env.MINGLE_MAIL_TEST_TO = 'owner@example.com'
  delete process.env.MINGLE_MAIL_FROM
  const deliveries = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    deliveries.push(JSON.parse(options.body))
    return Response.json({ id: randomUUID() })
  })
  t.mock.method(console, 'error', () => {})
  const ready = ['other', 'owner'].map((name) => ({
    id: randomUUID(),
    company_id: 'sand',
    company: '모래상자',
    display_name: name,
    email: name + '@sand.mingle.test',
    personal_email: name + '@example.com',
    link_nonce: randomUUID(),
    first: false,
  }))
  await drainMail({
    query: async (sql, params) => ({
      rows: !params && sql.startsWith('UPDATE accounts') ? ready.splice(0, 1) : [],
    }),
  })
  assert.equal(deliveries.length, 1)
  assert.deepEqual(deliveries[0].to, ['owner@example.com'])
  assert.equal(deliveries[0].from, 'Mingle <onboarding@resend.dev>')
  assert.ok(
    deliveries[0].html.includes('owner@sand.mingle.test') &&
      !deliveries[0].html.includes('other@sand.mingle.test'),
  )
})

test('확인 숫자는 새 주소로, 변경 통지는 이전 주소로 한 번씩 보낸다', async (t) => {
  process.env.RESEND_API_KEY = randomUUID()
  process.env.MINGLE_MAIL_FROM = 'Mingle <noreply@mail.example.com>'
  delete process.env.MINGLE_MAIL_TEST_TO
  const bodies = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    bodies.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'] })
    return Response.json({ id: randomUUID() })
  })
  const mails = [
    ['recoveryCode', 'new@example.com'],
    ['recoveryChanged', 'old@example.com'],
    ['passwordChanged', 'new@example.com'],
  ].map(([kind, recipient]) => ({
    id: randomUUID(),
    account_id: 'member',
    kind,
    recipient,
    email: 'member@sand.mingle.test',
    display_name: '<b>가상</b>',
  }))
  const ready = [...mails]
  const removed = []
  await drainMail({
    query: async (sql, params) => {
      if (params) removed.push(params[0])
      return { rows: !params && sql.includes('account_mails') ? ready.splice(0, 1) : [] }
    },
  })
  assert.deepEqual(
    removed,
    mails.map((mail) => mail.id),
  )
  assert.deepEqual(
    bodies.map((body) => body.key),
    removed,
  )
  assert.deepEqual(
    bodies.map((body) => body.to),
    mails.map((mail) => [mail.recipient]),
  )
  const digits = recoveryCode(mails[0].id, 'member', 'new@example.com')
  assert.match(digits, /^\d{6}$/)
  assert.ok(bodies[0].html.includes('>' + digits + '<') && bodies[0].text.includes(digits))
  assert.ok(!bodies[0].subject.includes(digits) && !bodies[0].text.includes('member@sand.mingle.test'))
  for (const body of bodies.slice(1)) {
    assert.ok(!body.html.includes('<b>가상') && body.text.includes('member@sand.mingle.test'))
    assert.ok(!body.text.includes('@example.com') && body.text.includes('관리자에게 바로 알려 주세요.'))
  }
  assert.notEqual(digits, recoveryCode(mails[0].id, 'other', 'new@example.com'))
})
