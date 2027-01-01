import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { blank, settle } from './mail.mjs'
import { clean, clearMails, put, stored } from './mail-box.mjs'
import { address, fixture, loginPage } from './managed-login.mjs'
import { program, zip } from './program-files.mjs'

const outside = { from: '한빛디자인 오세진', address: 'sejin@hanbit.example' }
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })

// Writing: drafts that survive, two tabs, attachments, sending once, taking back, answers and old trash.
export async function mailCompose(browser, origin, keys) {
  const [min, yun, sol, jin] = [api(origin), api(origin), api(origin), api(origin)]
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await sol.login('sol', keys.sol, 'sand')
  await jin.login('jin', keys.jin, 'moon')
  await clearMails(origin)
  await drafts({ min, yun, jin })
  await files(origin, { min, yun, sol })
  await oldTrash(origin, { min, yun })
  await clearMails(origin)
  await screens(browser, origin, keys, { min, yun, sol })
  await clearMails(origin)
}

const at = (draft) => ({ 'If-Match': draft.etag })
async function drafts({ min, yun, jin }) {
  const { items } = await min.get('/mail/people')
  assert.ok(items.some((p) => p.name === '이윤서' && p.address === address('yun') && p.memberId))
  assert.ok(items.every((p) => p.address.endsWith('@sand.mingle.test')))

  // A draft keeps everything as typed, also an address that is not finished.
  const first = await min.request(
    'POST',
    '/mail/drafts',
    { ...blank, to: [{ address: '이윤' }], subject: ' 회의 ', body: '첫 줄' },
    201,
  )
  assert.deepEqual(first.to, [{ name: '이윤', address: '이윤' }])
  assert.equal(first.subject, ' 회의 ')
  assert.deepEqual(await min.get('/mail/counts'), { unread: 0, drafts: 1 })
  const path = '/mail/drafts/' + first.id
  for (const other of [yun, jin]) {
    await other.request('GET', path, undefined, 404)
    await other.request('PUT', path, blank, 404, at(first))
    await other.request('POST', path + '/send', undefined, 404, at(first))
    await other.request('POST', path + '/cancel', undefined, 404)
  }
  // The second of two tabs learns that the mail changed; the first text stays.
  await min.request('PUT', path, blank, 428)
  const key = { ...at(first), 'Idempotency-Key': randomUUID() }
  const text = { ...blank, to: [{ address: address('yun') }], subject: '회의', body: '둘째 줄' }
  const second = await min.request('PUT', path, text, 200, key)
  assert.equal(second.to[0].name, '이윤서')
  assert.equal(
    await min.request('PUT', path, { ...text, body: '다른 탭' }, 412, at(first)),
    'VERSION_CONFLICT',
  )
  assert.equal((await min.get(path)).body, '둘째 줄')
  // An HTML original never changes, so it is read once and left out of what follows.
  const answer = await min.request('POST', '/mail/drafts', { ...blank, quote: '<p>원문</p>' }, 201)
  const own = '/mail/drafts/' + answer.id
  assert.ok(!('quote' in (await min.request('PUT', own, text, 200, at(answer)))))
  assert.equal((await min.get(own)).quote, '<p>원문</p>')
  const light = await min.get(own + '?quote=false')
  assert.ok(!('quote' in light) && light.body === '둘째 줄')
  // The server cleans the original itself, whatever sent it.
  const raw = '<p onclick="a()">원문</p><script>a()</script><img src="https://out.example/a.png">'
  const cleaned = await min.request('POST', '/mail/drafts', { ...blank, quote: raw }, 201)
  assert.equal(cleaned.quote, '<p>원문</p>')
  const empty = await min.request('POST', '/mail/drafts', { ...blank, quote: '<script>a()</script>' }, 201)
  assert.ok(!('quote' in empty))
  await min.request('POST', '/mail/changes', { ids: [cleaned.id, empty.id], action: 'trash' }, 204)
  await min.request('POST', '/mail/changes', { ids: [answer.id], action: 'trash' }, 204)
  // A lost answer can be asked for again, but not once another tab has saved.
  assert.equal((await min.request('PUT', path, text, 200, key)).etag, second.etag)
  const third = await min.request('PUT', path, { ...text, body: '셋째 줄' }, 200, at(second))
  await min.request('PUT', path, text, 412, key)

  // Sending uses the version the sender saw, and can be taken back until it is delivered.
  await min.request('POST', path + '/send', undefined, 412, at(second))
  await min.request('POST', path + '/send', undefined, 204, at(third))
  await min.request('PUT', path, text, 404, at(third))
  await min.request('POST', path + '/cancel', undefined, 204)
  // The answer may have been lost: asking again finds it taken back, not delivered.
  await min.request('POST', path + '/cancel', undefined, 204)
  const back = await min.get(path)
  assert.equal(back.body, '셋째 줄')
  await min.request('POST', path + '/send', undefined, 204, at(back))
}

async function files(origin, { min, yun, sol }) {
  await clearMails(origin)
  const draft = await min.request(
    'POST',
    '/mail/drafts',
    { ...blank, to: [{ address: address('yun') }], bcc: [{ address: address('sol') }], subject: '첨부' },
    201,
  )
  const path = '/mail/drafts/' + draft.id
  const attach = (client, name, bytes, status = 201, extra) => {
    const form = new FormData()
    form.append('file', new Blob([bytes]), name)
    return client.request('POST', path + '/files', form, status, extra)
  }
  for (const [name, bytes, code] of [
    ['설치도구.exe', 'x', 'PROGRAM_FILE'],
    ['그림.png', program(), 'PROGRAM_FILE'],
    ['묶음.zip', zip([['run.exe', Buffer.from('x')]]), 'PROGRAM_IN_ZIP'],
    ['정산.xlsm', 'x', 'MACRO_FILE'],
    ['정산.xlsx', zip([['xl/vbaProject.bin', Buffer.from('x')]]), 'MACRO_FILE'],
    ['글.txt', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE', 'UNSAFE_FILE'],
    ['a/b.txt', 'x', 'INVALID_INPUT'],
  ])
    assert.equal(await attach(min, name, bytes, 422), code, name)
  await attach(yun, '남의.txt', 'x', 404)
  const key = { 'Idempotency-Key': randomUUID() }
  const file = await attach(min, '견적.txt', '금액', 201, key)
  assert.deepEqual(await attach(min, '견적.txt', '금액', 201, key), file)
  const extra = await attach(min, '빼기.txt', '뺄 파일')
  assert.equal((await min.get(path)).files.length, 2)
  assert.equal((await min.get(path)).etag, draft.etag)
  await yun.request('DELETE', `${path}/files/${extra.id}`, undefined, 404)
  await min.request('DELETE', `${path}/files/${extra.id}`, undefined, 204)
  await expect.poll(() => existsSync(stored(extra.id))).toBe(false)
  // Together at most 25MB and 20 files.
  const row = (count, bytes) =>
    fixture(origin, (db) =>
      db.query(
        `INSERT INTO mail_files(tenant_id,id,message_id,object_id,filename,bytes,digest,state)
         SELECT 'sand','fill'||n,(SELECT message_id FROM mail_entries WHERE id=$1),'fill','채움.txt',$3::int,'x','clean'
         FROM generate_series(1,$2::int) n`,
        [draft.id, count, bytes],
      ),
    )
  const clear = () => fixture(origin, (db) => db.query("DELETE FROM mail_files WHERE object_id='fill'"))
  await row(1, 20971520)
  assert.equal(await attach(min, '큰.bin', Buffer.alloc(6 * 1024 * 1024, 1), 409), 'MAIL_FILE_SIZE')
  await clear()
  await row(19, 1)
  assert.equal(await attach(min, '더.txt', 'x', 409), 'MAIL_FILE_COUNT')
  await clear()

  await min.request('POST', path + '/send', undefined, 204, at(draft))
  await settle(origin, min, draft.id)
  const [received] = (await yun.get('/mail?folder=inbox')).items
  // Forwarding takes the files from one's own mailbox only, and never says who had a blind copy.
  const start = { ...blank, to: [{ address: address('sol') }], filesFrom: received.id }
  await sol.request('POST', '/mail/drafts', start, 404)
  const forward = await yun.request('POST', '/mail/drafts', start, 201)
  assert.deepEqual(
    forward.files.map((f) => f.name),
    ['견적.txt'],
  )
  assert.notEqual(forward.files[0].id, file.id)
  assert.ok(!JSON.stringify(await yun.get('/mail/' + received.id)).includes(address('sol')))
  // The stored file stays until the last mail that uses it is gone.
  const remove = async (client, id) => {
    await client.request('POST', '/mail/changes', { ids: [id], action: 'trash' }, 204)
    await client.request('DELETE', '/mail/trash', undefined, 204)
  }
  await remove(min, draft.id)
  await remove(yun, received.id)
  await remove(sol, (await sol.get('/mail?folder=inbox')).items[0].id)
  assert.ok(existsSync(stored(file.id)))
  await yun.request('GET', `/mail/${forward.id}/files/${forward.files[0].id}`)
  await yun.request('DELETE', `/mail/drafts/${forward.id}/files/${forward.files[0].id}`, undefined, 204)
  await expect.poll(() => existsSync(stored(file.id))).toBe(false)
}

/** After 30 days the trash deletes itself: only that person's copy, and never a mail still waiting to leave. */
async function oldTrash(origin, { min, yun }) {
  await clearMails(origin)
  const draft = await min.request(
    'POST',
    '/mail/drafts',
    { ...blank, to: [{ address: address('yun') }], subject: '오래된 메일' },
    201,
  )
  const waiting = await min.request(
    'POST',
    '/mail/drafts',
    { ...blank, to: [{ address: address('yun') }] },
    201,
  )
  await min.request('POST', `/mail/drafts/${draft.id}/send`, undefined, 204, at(draft))
  await settle(origin, min, draft.id)
  await min.request('POST', `/mail/drafts/${waiting.id}/send`, undefined, 204, at(waiting))
  const [received] = (await yun.get('/mail?folder=inbox')).items
  const gone = await fixture(origin, (db) =>
    put(db, 'min', {
      ...outside,
      subject: '혼자 받은 메일',
      files: [['옛.txt', '옛 파일']],
      trashed: 'inbox',
      folder: 'trash',
    }),
  )
  const suspended = await fixture(origin, (db) =>
    put(db, 'sol', { ...outside, subject: '정지된 사람', trashed: 'inbox', folder: 'trash' }),
  )
  const ids = [draft.id, waiting.id]
  await min.request('POST', '/mail/changes', { ids, action: 'trash' }, 204)
  const age = (days) =>
    fixture(origin, (db) =>
      db.query("UPDATE mail_entries SET trashed_at=now()-make_interval(days=>$1) WHERE folder='trash'", [
        days,
      ]),
    )
  const status = (value) =>
    fixture(origin, (db) =>
      db.query("UPDATE members SET status=$1 WHERE tenant_id='sand' AND account_id='sol'", [value]),
    )
  try {
    await status('suspended')
    await age(29)
    await clean()
    assert.equal((await min.get('/mail?folder=trash')).items.length, 3)
    await age(31)
    await clean()
  } finally {
    await status('active')
  }
  assert.deepEqual(
    (await min.get('/mail?folder=trash')).items.map((m) => m.id),
    [waiting.id],
  )
  assert.equal((await yun.get('/mail/' + received.id)).subject, '오래된 메일')
  assert.equal(existsSync(stored(gone.files[0])), false)
  const left = await fixture(origin, (db) =>
    db.query('SELECT id FROM mail_messages WHERE id=ANY($1)', [[gone.message, suspended.message]]),
  )
  assert.deepEqual(
    left.rows.map((r) => r.id),
    [suspended.message],
  )
}

const compose = (page) => page.locator('.msw-mail-write')
const field = (page, name) => compose(page).getByLabel(name, { exact: true })
const saved = (page) => expect(compose(page).getByText(/저장됨$/)).toBeVisible()
const openMail = (page) => button(page.getByRole('navigation', { name: '주 메뉴' }), '메일').click()
const openRow = (page, subject) =>
  page.locator('.msw-mail-list > li').filter({ hasText: subject }).locator('.msw-mail-row').click()
/** Holds the delivery back, so that taking a mail back does not race with it. */
const hold = (origin) =>
  fixture(origin, (db) =>
    db.query("UPDATE mail_messages SET due_at=now()+interval '1 hour' WHERE state='queued'"),
  )

async function screens(browser, origin, keys, people) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await loginPage(page, origin, keys, 'min')
  await openMail(page)
  await writing(page, origin, people)
  await refusedText(page, origin, people)
  await refusedFiles(page)
  await failing(page, origin, people)
  await lostCreation(page, people)
  await answers(page, origin, people)
  await twoTabs(page, context, origin, people)
  await phone(page, origin)
  await context.close()
}

async function writing(page, origin, { min, yun }) {
  await button(page, '메일 쓰기').click()
  await expect(page.getByRole('heading', { name: '메일 쓰기' })).toBeVisible()
  await expect(field(page, '받는 사람')).toBeFocused()
  await button(page, '전송').click()
  await expect(page.getByText('받는 사람을 입력해 주세요')).toBeVisible()

  // A name finds the colleague; what matches nobody is marked and stops the sending.
  await field(page, '받는 사람').fill('이윤')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(button(page, '이윤서 빼기')).toBeVisible()
  await button(page, '참조 · 숨은 참조').click()
  await field(page, '숨은 참조').fill('없는 사람')
  await field(page, '제목').fill('회의 자료')
  await expect(page.locator('[data-bad]')).toHaveText(/없는 사람/)
  await button(page, '전송').click()
  await expect(page.getByText('메일 주소를 확인해 주세요')).toBeVisible()
  await button(page, '없는 사람 빼기').click()

  // What was typed is there after a reload, and Back and Forward keep one draft.
  await field(page, '내용').fill('자료를 보냅니다.')
  await saved(page)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '받은 메일' })).toBeVisible()
  await page.goForward()
  await expect(field(page, '내용')).toHaveValue('자료를 보냅니다.')
  await page.reload()
  await openMail(page)
  await button(page.getByRole('navigation', { name: '메일함' }), /^임시 저장/).click()
  await openRow(page, '회의 자료')
  await expect(field(page, '내용')).toHaveValue('자료를 보냅니다.')
  // Leaving right after typing still saves.
  await field(page, '내용').fill('자료를 다시 보냅니다.')
  await page.goBack()
  await openRow(page, '회의 자료')
  await expect(field(page, '내용')).toHaveValue('자료를 다시 보냅니다.')
  assert.equal((await min.get('/mail?folder=drafts')).items.length, 1)

  // Pressing twice sends once, and the sending can be taken back.
  await page.route('**/send', async (route) => {
    const response = await route.fetch()
    await hold(origin)
    await route.fulfill({ response })
  })
  await button(page, '전송').dblclick()
  await expect(page.getByText('메일을 전송했어요')).toBeVisible()
  assert.equal((await min.get('/mail?folder=sent')).items.length, 1)
  await button(page, '전송 취소').click()
  await expect(field(page, '내용')).toHaveValue('자료를 다시 보냅니다.')
  assert.equal((await min.get('/mail?folder=sent')).items.length, 0)
  await button(page, '전송').click()
  await expect(compose(page)).toHaveCount(0)
  const [sent] = (await min.get('/mail?folder=sent')).items
  await settle(origin, min, sent.id)
  assert.equal((await yun.get('/mail?folder=inbox')).items.length, 1)
}

/** What the server will never take is explained once and tried again only after a change. */
async function refusedText(page, origin, { min }) {
  const writes = []
  const count = (request) => {
    if (/\/mail\/drafts/.test(request.url()) && request.method() !== 'GET') writes.push(request.method())
  }
  await button(page, '메일 쓰기').click()
  await field(page, '제목').fill('많은 사람')
  await saved(page)
  page.on('request', count)
  const crowd = Array.from({ length: 101 }, (_, n) => `p${n}@out.example`)
  await field(page, '받는 사람').fill(crowd.join(', ') + ',')
  await page.keyboard.press('Enter')
  await expect(page.getByText('받는 사람은 모두 100명까지 넣을 수 있어요')).toBeVisible()
  await expect(page.getByText('저장하지 못했어요')).toBeVisible()
  await page.waitForTimeout(6000)
  assert.deepEqual(writes, ['PUT'])
  await button(page, 'p100@out.example 빼기').click()
  await saved(page)
  await expect(page.getByText('받는 사람은 모두 100명까지 넣을 수 있어요')).toHaveCount(0)
  // What is changed while the refusal is still on its way is saved without another change.
  let answerNow
  const held = new Promise((resolve) => {
    answerNow = resolve
  })
  await page.route('**/mail/drafts/*', async (route) => {
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  const asked = page.waitForRequest((r) => r.method() === 'PUT' && r.postData().includes('p101@'))
  await field(page, '받는 사람').fill('p101@out.example,')
  await page.keyboard.press('Enter')
  await asked
  await button(page, 'p101@out.example 빼기').click()
  await page.waitForTimeout(1200)
  answerNow()
  await saved(page)
  await page.unroute('**/mail/drafts/*')
  await expect(page.getByText('받는 사람은 모두 100명까지 넣을 수 있어요')).toHaveCount(0)
  // It can also be thrown away as it is.
  await field(page, '받는 사람').fill('p100@out.example,')
  await page.keyboard.press('Enter')
  await expect(page.getByText('받는 사람은 모두 100명까지 넣을 수 있어요')).toBeVisible()
  page.off('request', count)
  await compose(page).getByRole('button', { name: '삭제', exact: true }).click()
  await expect(compose(page)).toHaveCount(0)
  assert.equal((await min.get('/mail?folder=drafts')).items.length, 0)
}

async function refusedFiles(page) {
  await button(page, '메일 쓰기').click()
  await compose(page)
    .locator('input[type=file]')
    .setInputFiles([
      { name: '설치도구.exe', mimeType: 'application/octet-stream', buffer: program() },
      { name: '정산.xlsm', mimeType: 'application/octet-stream', buffer: Buffer.from('x') },
      { name: '메모.txt', mimeType: 'text/plain', buffer: Buffer.from('메모') },
    ])
  await expect(page.getByText('실행 파일은 첨부할 수 없어요')).toBeVisible()
  await expect(page.getByText('매크로가 든 문서는 첨부할 수 없어요')).toBeVisible()
  await saved(page)
  for (const name of ['설치도구.exe', '정산.xlsm', '메모.txt']) {
    await button(page, name + ' 제거').click()
    await expect(button(page, name + ' 제거')).toHaveCount(0)
  }
  await compose(page).getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page.getByText('메일을 삭제했어요')).toBeVisible()
}

async function failing(page, origin, { min }) {
  await button(page, '메일 쓰기').click()
  await field(page, '받는 사람').fill('sejin@hanbit.example, nobody@sand.mingle.test,')
  await page.keyboard.press('Enter')
  await field(page, '제목').fill('외부 견적')
  await field(page, '내용').fill('견적 부탁드립니다.')
  await button(page, '전송').click()
  await expect(compose(page)).toHaveCount(0)
  const [sent] = (await min.get('/mail?folder=sent')).items
  // The server's own timer delivers; the sender hears of the failure wherever they are.
  await fixture(origin, (db) => db.query("UPDATE mail_messages SET due_at=now() WHERE state='queued'"))
  await button(page.getByRole('navigation', { name: '주 메뉴' }), '업무').click()
  await expect(page.getByText('sejin@hanbit.example 외 1곳에 메일을 전달하지 못했어요')).toBeVisible({
    timeout: 20000,
  })
  await button(page, '확인').click()
  await expect(page.getByRole('heading', { name: '외부 견적' })).toBeVisible()
  await expect(page.getByText('nobody@sand.mingle.test 주소를 찾을 수 없어')).toBeVisible()
  await expect(page.getByText('sejin@hanbit.example 회사 밖으로는 아직')).toBeVisible()
  for (const name of ['답장', '전달']) await expect(button(page, name)).toHaveCount(0)
  await button(page, '주소 고쳐 재전송').click()
  await expect(field(page, '내용')).toHaveValue('견적 부탁드립니다.')
  await expect(button(page, /빼기$/)).toHaveCount(2)
  // Nothing was changed, so nothing is saved.
  await page.goBack()
  assert.equal((await min.get('/mail?folder=drafts')).items.length, 0)
  await button(page.getByRole('navigation', { name: '메일함' }), '보낸 메일').click()
  await expect(page.getByRole('img', { name: '전달하지 못한 주소 있음' })).toHaveCount(1)
  assert.equal((await min.get('/mail/' + sent.id)).failures.length, 2)
  // Someone who did get it can still be answered.
  await fixture(origin, (db) =>
    db.query("UPDATE mail_recipients SET state='delivered',reason=NULL WHERE address LIKE 'nobody@%'"),
  )
  await openRow(page, '외부 견적')
  await expect(page.getByText('sejin@hanbit.example 회사 밖으로는 아직')).toBeVisible()
  for (const name of ['답장', '전달']) await expect(button(page, name)).toBeVisible()
  await page.goBack()
}

/** The first save arrived but its answer did not, and another tab changed that mail: both texts are kept. */
async function lostCreation(page, { min }) {
  let made
  const arrived = new Promise((resolve) => {
    made = resolve
  })
  await page.route('**/mail/drafts', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fetch()
    await route.abort()
    made()
  })
  await button(page, '메일 쓰기').click()
  await field(page, '내용').fill('여기서 쓴 글')
  await arrived
  await expect(page.getByText('저장하지 못했어요')).toBeVisible()
  const [first] = (await min.get('/mail?folder=drafts')).items
  const draft = await min.get('/mail/drafts/' + first.id)
  await min.request('PUT', '/mail/drafts/' + first.id, { ...blank, body: '다른 창의 글' }, 200, at(draft))
  await page.unroute('**/mail/drafts')
  await expect(page.locator('.msw-mail-pane').getByText('저장하지 못했어요')).toHaveCount(0, {
    timeout: 15000,
  })
  await saved(page)
  const { items } = await min.get('/mail?folder=drafts')
  const texts = await Promise.all(items.map(async ({ id }) => (await min.get('/mail/drafts/' + id)).body))
  assert.deepEqual(texts.sort(), ['다른 창의 글', '여기서 쓴 글'])
  await page.goBack()
}

async function answers(page, origin, { min, yun, sol }) {
  await clearMails(origin)
  const html = `<style>p{color:green}</style><p>원문입니다</p><script>top.hacked=1</script>
    <img src="https://out.example/open.png" onerror="top.hacked=1"><a href="javascript:top.hacked=1">링크</a>`
  await fixture(origin, (db) =>
    put(db, 'min', {
      ...outside,
      subject: '시안 문의',
      body: '원문입니다',
      html,
      others: [['이윤서', address('yun')]],
      files: [['시안.txt', '그림']],
    }),
  )
  // A mail of mine with a blind copy, answered to everyone.
  const draft = await min.request(
    'POST',
    '/mail/drafts',
    {
      ...blank,
      to: [{ address: address('yun') }],
      bcc: [{ address: address('sol') }],
      subject: '숨은 참조 메일',
      body: '본문 한 줄',
    },
    201,
  )
  await min.request('POST', `/mail/drafts/${draft.id}/send`, undefined, 204, at(draft))
  await settle(origin, min, draft.id)
  const box = page.getByRole('navigation', { name: '메일함' })
  await button(box, '보낸 메일').click()
  await openRow(page, '숨은 참조 메일')
  await expect(button(page, '전체 답장')).toHaveCount(0)
  for (const name of ['답장', '전달']) {
    await button(page, name).click()
    await expect(field(page, '내용')).toHaveValue(/본문 한 줄/)
    const all = await compose(page).evaluate((form) =>
      [form.textContent, ...Array.from(form.elements, (field) => field.value)].join(' '),
    )
    assert.ok(!all.includes('박솔') && !all.includes(address('sol')), name)
    await page.goBack()
  }

  await button(box, /^받은 메일/).click()
  await openRow(page, '시안 문의')
  await button(page, '전체 답장').click()
  await expect(field(page, '제목')).toHaveValue('Re: 시안 문의')
  await expect(field(page, '내용')).toBeFocused()
  await expect(button(page, '한빛디자인 오세진 빼기')).toBeVisible()
  await expect(button(page, '이윤서 빼기')).toBeVisible()
  await expect(button(page, '김하늘 빼기')).toHaveCount(0)
  await expect(page.frameLocator('iframe[title="원문"]').getByText('원문입니다')).toBeVisible()
  await page.goBack()

  await button(page, '전달').click()
  await expect(button(page, '시안.txt 제거')).toBeVisible()
  await field(page, '받는 사람').fill(address('yun'))
  await field(page, '제목').focus()
  await button(page, '전송').click()
  await expect(compose(page)).toHaveCount(0)
  const [sent] = (await min.get('/mail?folder=sent')).items
  await settle(origin, min, sent.id)
  const [item] = (await yun.get('/mail?folder=inbox')).items
  const mail = await yun.get('/mail/' + item.id)
  assert.equal(mail.subject, 'Fwd: 시안 문의')
  assert.match(mail.quote, /원문입니다/)
  assert.match(mail.quote, /color:green/)
  assert.doesNotMatch(mail.quote, /script|onerror|out\.example|hacked/)
  assert.deepEqual(
    mail.files.map((f) => f.name),
    ['시안.txt'],
  )
  assert.equal(await page.evaluate(() => window.hacked), undefined)
  assert.equal((await sol.get('/mail?folder=inbox')).items.length, 1)
}

async function twoTabs(page, context, origin, { min }) {
  await clearMails(origin)
  const draft = await min.request('POST', '/mail/drafts', { ...blank, subject: '두 창', body: '처음' }, 201)
  const other = await context.newPage()
  await other.goto(origin + '/app')
  await openMail(other)
  for (const tab of [page, other]) {
    await button(tab.getByRole('navigation', { name: '메일함' }), /^임시 저장/).click()
    await openRow(tab, '두 창')
    await expect(field(tab, '내용')).toHaveValue('처음')
  }
  // A tab with nothing unsaved follows the other one.
  await field(page, '내용').fill('첫 창에서 고침')
  await expect(field(other, '내용')).toHaveValue('첫 창에서 고침')
  // Both changed: the later one is told, and nothing is overwritten.
  await other.route('**/mail/drafts/*', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  )
  await field(other, '내용').fill('둘째 창에서 고침')
  await expect(other.getByText('저장하지 못했어요')).toBeVisible()
  await field(page, '내용').fill('첫 창에서 또 고침')
  await saved(page)
  await expect.poll(async () => (await min.get('/mail/drafts/' + draft.id)).body).toBe('첫 창에서 또 고침')
  await other.unroute('**/mail/drafts/*')
  await expect(other.getByText('다른 창에서 이 메일을 고쳤어요.')).toBeVisible({ timeout: 15000 })
  await expect(field(other, '내용')).toHaveValue('둘째 창에서 고침')
  await button(other, '최신 내용 불러오기').click()
  await expect(field(other, '내용')).toHaveValue('첫 창에서 또 고침')
  // Sent in one tab, it can no longer be changed in the other.
  await field(page, '받는 사람').fill(address('yun'))
  await field(page, '제목').focus()
  await button(page, '전송').click()
  await expect(other.getByText('이미 전송했거나 삭제한 메일이에요.')).toBeVisible()
  await other.close()
}

async function phone(page, origin) {
  await clearMails(origin)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await button(page, '더보기').click()
  await button(page, '메일').click()
  // Someone without a single mail can still write one. The trash has no button to write.
  await expect(page.getByText('받은 메일이 없어요')).toBeVisible()
  await expect(button(page, '쓰기')).toBeVisible()
  await fixture(origin, async (db) => {
    await put(db, 'min', { ...outside, subject: '받은 메일' })
    await put(db, 'min', { ...outside, subject: '지운 메일', folder: 'trash', trashed: 'inbox' })
  })
  await page.reload()
  await button(page, '더보기').click()
  await button(page, '메일').click()
  await button(page, '받은 메일, 메일함 선택').click()
  await page.getByRole('menuitem', { name: '휴지통' }).click()
  await expect(page.getByText('지운 메일')).toBeVisible()
  await expect(button(page, '쓰기')).toHaveCount(0)
  await page.goBack()
  await button(page, '쓰기').click()
  await expect(field(page, '받는 사람')).toBeFocused()
  await expect(page.locator('.msw-mobile-bar')).toBeHidden()
  await field(page, '받는 사람').fill('이윤서')
  await page.getByRole('option').click()
  await expect(button(page, '이윤서 빼기')).toBeVisible()
  // A connection lost while leaving keeps the text, one press away.
  await page.route('**/mail/drafts', (route) => route.abort())
  await field(page, '내용').fill('이동 중에 쓴 글')
  await button(page, '쓰기 닫기').click()
  await expect(page.getByText('메일을 저장하지 못했어요')).toBeVisible()
  await page.unroute('**/mail/drafts')
  await button(page, '다시 열기').click()
  await expect(field(page, '내용')).toHaveValue('이동 중에 쓴 글')
  await saved(page)
}

// A push for new mail opens that mail, although the list of notices never shows it.
export async function mailFromPush(browser, origin, keys) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  try {
    await loginPage(page, origin, keys, 'yun')
    await page.getByRole('button', { name: '알림', exact: true }).waitFor()
    // The mail tests before this one leave every mailbox empty.
    const subject = '푸시로 여는 메일 ' + randomUUID().slice(0, 8)
    const sender = api(origin)
    await sender.login('min', keys.min, 'sand')
    try {
      const input = { ...blank, to: [{ address: address('yun') }], subject, body: '본문' }
      const draft = await sender.request('POST', '/mail/drafts', input, 201)
      await sender.request('POST', `/mail/drafts/${draft.id}/send`, undefined, 204, {
        'If-Match': draft.etag,
      })
      await settle(origin, sender, draft.id)
    } finally {
      await sender.request('DELETE', '/auth/sessions/current', undefined, 204)
    }
    const { id } = await fixture(origin, async (db) => {
      const { rows } = await db.query(
        `INSERT INTO notices(tenant_id,member_id,kind,target_id,category)
         SELECT e.tenant_id,e.member_id,'mail',e.id,'mail' FROM mail_entries e
           JOIN mail_messages msg ON msg.tenant_id=e.tenant_id AND msg.id=e.message_id
          WHERE e.tenant_id='sand' AND e.origin='received' AND msg.subject=$1
         RETURNING id`,
        [subject],
      )
      return rows[0]
    })
    // The worker opens a new window when the app is closed.
    await page.goto('about:blank')
    await page.goto(origin + '/app#notification=' + id)
    await expect(page.getByRole('heading', { name: subject, exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: '알림 목록' })).toHaveCount(0)
  } finally {
    await page.close()
  }
}
