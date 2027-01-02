import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

// Runs in a separate node:test process. Never use deployment credentials.
process.env.MINGLE_INSTANCE = 'pilot'
delete process.env.MINGLE_PUBLIC_ORIGIN
delete process.env.MINGLE_RELEASE_SHA
delete process.env.MINGLE_MAIL_FROM
delete process.env.MINGLE_INQUIRY_TO
process.env.RENDER_GIT_COMMIT = 'a'.repeat(40)
process.env.RENDER_EXTERNAL_HOSTNAME = 'mingle-inquiry-test.onrender.com'
process.env.MINGLE_WEB = Buffer.from(JSON.stringify({ signing: randomUUID() })).toString('base64url')
process.env.RESEND_API_KEY = randomUUID()
process.env.MINGLE_MAIL_TEST_TO = 'owner@example.com'
const { sendInquiry } = await import('../../apps/server/dist/inquiry.js')
const { drainMail } = await import('../../apps/server/dist/password-mail.js')

const inquiry = {
  company: '푸른<b>물류',
  name: '한도윤',
  email: 'doyun@pureun.example',
  phone: '010-0000-0000',
  people: '21~50명',
  body: '첫 줄\n<i>둘째 줄',
}
const failure = (status) => (error) => error.status === status

test('도입 문의를 받는 사람에게 한 통으로 보내고 회신은 문의한 사람에게 간다', async (t) => {
  const sent = []
  let answer = () => Response.json({ id: randomUUID() })
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'] })
    return answer()
  })
  await sendInquiry(inquiry, 'a')
  const [mail] = sent
  assert.deepEqual(mail.to, ['owner@example.com'])
  assert.equal(mail.reply_to, inquiry.email)
  assert.equal(mail.subject, '푸른<b>물류에서 도입 문의가 왔어요')
  for (const text of ['한도윤', inquiry.email, inquiry.phone, inquiry.people, '첫 줄<br>&lt;i&gt;둘째 줄'])
    assert.ok(mail.html.includes(text), text)
  assert.ok(!mail.html.includes('<b>') && !mail.html.includes('<i>') && mail.text.includes(inquiry.body))

  // Wrong or missing values never reach the provider.
  for (const wrong of [
    { company: ' ' },
    { name: '널\0문자' },
    { name: '\n\t' },
    { email: 'doyun@pureun' },
    { email: 'a@b.example,c@d.example' },
    { people: '아주 많이' },
    { body: '가'.repeat(20_001) },
  ])
    await assert.rejects(sendInquiry({ ...inquiry, ...wrong }, 'a'), failure(422))
  await assert.rejects(sendInquiry(undefined, 'a'), failure(422))
  assert.equal(sent.length, 1)

  // A refusal is not a success, and sending the same inquiry again is the same mail.
  answer = () => new Response('', { status: 500 })
  await assert.rejects(sendInquiry(inquiry, 'a'), (error) => error.statusCode === 500)
  answer = () => Response.json({})
  await assert.rejects(sendInquiry(inquiry, 'a'))
  answer = () => Response.json({ id: randomUUID() })
  await sendInquiry({ ...inquiry, name: ' 한\t도윤 ', phone: undefined, body: '' }, 'a')
  assert.ok(sent[3].html.includes('한 도윤'))
  assert.ok(sent[1].key === mail.key && sent[2].key === mail.key && sent[3].key !== mail.key)
  assert.ok(!sent[3].html.includes('연락처'))
})

test('한곳에서 한 시간에 5건, 모두 합쳐 하루 30건까지만 보낸다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 25 * 60 * 60 * 1000 })
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 500 }))
  // Failures do not count.
  for (let n = 0; n < 6; n++)
    await assert.rejects(sendInquiry(inquiry, 'b'), (error) => error.statusCode === 500)
  fetched.mock.resetCalls()
  fetched.mock.mockImplementation(async () => Response.json({ id: randomUUID() }))
  for (let n = 0; n < 5; n++) await sendInquiry(inquiry, 'b')
  await assert.rejects(sendInquiry(inquiry, 'b'), failure(429))
  for (let n = 0; n < 24; n++) await sendInquiry(inquiry, 'other' + n)
  t.mock.timers.tick(60 * 60 * 1000)
  await sendInquiry(inquiry, 'b')
  await assert.rejects(sendInquiry(inquiry, 'c'), failure(429))
  assert.equal(fetched.mock.callCount(), 30)
  t.mock.timers.tick(24 * 60 * 60 * 1000)
  await sendInquiry(inquiry, 'c')
})

test('받는 주소를 따로 정할 수 있고, 설정이 없으면 보내지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 100 * 60 * 60 * 1000 })
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push(JSON.parse(options.body))
    return Response.json({ id: randomUUID() })
  })
  delete process.env.MINGLE_MAIL_TEST_TO
  await assert.rejects(sendInquiry(inquiry, 'd'), failure(503))
  process.env.MINGLE_INQUIRY_TO = 'sales@example.com'
  await assert.rejects(sendInquiry(inquiry, 'd'), failure(503))
  process.env.MINGLE_MAIL_FROM = 'Mingle <noreply@mail.example.com>'
  await sendInquiry(inquiry, 'd')
  assert.deepEqual(sent[0].to, ['sales@example.com'])
  delete process.env.RESEND_API_KEY
  await assert.rejects(sendInquiry(inquiry, 'd'), failure(503))
  assert.equal(sent.length, 1)
})

test('운영자 계정이 바뀌면 비밀번호 메일을 끈 시범판에서도 같은 주소로 알린다', async (t) => {
  process.env.RESEND_API_KEY = randomUUID()
  process.env.MINGLE_MAIL_TEST_TO = 'owner@example.com'
  delete process.env.MINGLE_INQUIRY_TO
  const sent = []
  let refused = true
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'] })
    return refused ? new Response('', { status: 500 }) : Response.json({ id: randomUUID() })
  })
  const errors = t.mock.method(console, 'error', () => {})
  const rows = ['otpRegistered', 'recoveryCodeUsed', 'passwordChanged'].map((action) => ({
    id: randomUUID(),
    action,
    at: new Date('2027-01-02T06:20:30Z'),
    email: 'owner@mingle.test',
  }))
  const cleared = []
  const pool = (ready) => ({
    query: async (sql, params) => {
      // Password links are off here, so nothing else is read.
      assert.match(sql, /^UPDATE global_activity/)
      if (params) cleared.push(params[0])
      return { rows: params ? [] : ready.splice(0, 1) }
    },
  })
  await drainMail(pool([rows[0]]))
  assert.equal(sent.length, 1)
  assert.deepEqual(cleared, [])
  refused = false
  await drainMail(pool([...rows]))
  // The mail that failed goes out again under the same key.
  assert.deepEqual(
    sent.map((mail) => mail.key),
    [rows[0].id, ...rows.map((row) => row.id)],
  )
  assert.deepEqual(
    cleared,
    rows.map((row) => row.id),
  )
  assert.deepEqual(
    sent.slice(1).map((mail) => mail.subject),
    ['인증 앱이 등록됐어요.', '복구 코드를 사용했어요.', '비밀번호가 변경됐어요.'],
  )
  for (const mail of sent) {
    assert.deepEqual(mail.to, ['owner@example.com'])
    assert.ok(mail.text.includes('owner@mingle.test') && mail.text.includes('2027. 1. 2. 15:20'))
  }

  // Settings that do not fit are in the log, and the entry stays due.
  const logged = errors.mock.callCount()
  process.env.MINGLE_INQUIRY_TO = 'sales@example.com'
  await drainMail(pool([rows[0]]))
  delete process.env.MINGLE_INQUIRY_TO
  delete process.env.MINGLE_MAIL_TEST_TO
  await drainMail(pool([rows[0]]))
  assert.equal(errors.mock.callCount(), logged + 2)
  assert.equal(sent.length, rows.length + 1)
  assert.equal(cleared.length, rows.length)
})
