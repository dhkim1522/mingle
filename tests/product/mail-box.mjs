import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { mkdir, rm, rmdir, writeFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { filterField, filterOption, pickFilter } from './list-filter.mjs'
import { fixture, localDirectory, loginPage } from './managed-login.mjs'

const letter = `안녕하세요, 김하늘 님.

12월 시안 검수를 마쳐 결과를 보내드립니다. 첫 화면 문구 두 곳과 신청 버튼 위치를 고쳤습니다.

첨부한 파일을 확인하시고 28일까지 의견 주시면 최종본에 반영하겠습니다.

감사합니다.
오세진 드림`
/** The hourly cleanup in a process of its own, set up as the server is, so that it finds the stored files. */
export const clean = () =>
  promisify(execFile)(
    process.execPath,
    [
      '-e',
      `const { Pool } = require('pg')
       const pool = new Pool(require('./dist/config.js').runtimeDb())
       require('./dist/mail-trash.js').cleanMailTrash(pool).then(() => pool.end())`,
    ],
    { cwd: new URL('../../apps/server', import.meta.url), env: { ...process.env, MINGLE_INSTANCE: 'test' } },
  )
export const stored = (id) => localDirectory('test') + '/assets/sand/' + id
/** Puts one mail into a member's mailbox, as if it had arrived. Files are kept as the server keeps them. */
export async function put(db, alias, mail) {
  const { from, address, subject, body = '', html = null, folder = 'inbox', read = false, files = [] } = mail
  const { at = new Date().toISOString(), origin = 'received', trashed = null, others = [] } = mail
  const message = randomUUID()
  await db.query(
    `INSERT INTO mail_messages(tenant_id,id,sender_id,from_name,from_address,subject,body,html,state,created_at)
     VALUES('sand',$1,(SELECT id FROM members WHERE tenant_id='sand' AND account_id=$9),$2,$3,$4,$5,$6,$7,$8)`,
    [
      message,
      from,
      address,
      subject,
      body,
      html,
      folder === 'drafts' ? 'draft' : 'sent',
      at,
      mail.sender ?? null,
    ],
  )
  const to = origin === 'sent' ? others : [['김하늘', 'min@sand.mingle.test'], ...others]
  for (const [position, [name, to_, reason = null]] of to.entries())
    await db.query(
      `INSERT INTO mail_recipients(tenant_id,message_id,position,kind,name,address,state,reason,member_id)
       VALUES('sand',$1,$2,'to',$3,$4,$5,$6,(SELECT m.id FROM members m JOIN accounts a ON a.id=m.account_id
         WHERE m.tenant_id='sand' AND a.email=$4))`,
      [
        message,
        position,
        name,
        to_,
        reason ? 'failed' : folder === 'drafts' ? 'pending' : 'delivered',
        reason,
      ],
    )
  const { rows } = await db.query(
    `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder,trashed_from,trashed_at,read_at,at)
     SELECT 'sand',id,$1,$2,$3,$4,CASE WHEN $4::text IS NULL THEN NULL ELSE now() END,
       CASE WHEN $5 THEN now() END,$6 FROM members WHERE tenant_id='sand' AND account_id=$7 RETURNING id`,
    [message, origin, folder, trashed, read, at, alias],
  )
  const ids = []
  for (const [filename, content, state = 'clean', size] of files) {
    const id = randomUUID()
    const bytes = Buffer.from(content)
    await mkdir(stored(''), { recursive: true })
    await writeFile(stored(id), bytes)
    await db.query(
      `INSERT INTO mail_files(tenant_id,id,message_id,object_id,filename,bytes,digest,state,rejection_code)
       VALUES('sand',$1,$2,$1,$3,$4,$5,$6,CASE WHEN $6='clean' THEN NULL ELSE 'format' END)`,
      [id, message, filename, size ?? bytes.length, createHash('sha256').update(bytes).digest('hex'), state],
    )
    ids.push(id)
  }
  return { id: rows[0].id, message, files: ids }
}
// Not TRUNCATE: that locks whole tables, and the server's own mail work may hold them the other way round.
// The companies come first, as in that work, so a mail being delivered is finished before.
export const clearMails = (origin) =>
  fixture(origin, (db) =>
    db.query(
      'SELECT 1 FROM tenants FOR UPDATE; DELETE FROM mail_entries; DELETE FROM mail_messages; DELETE FROM mail_purges',
    ),
  )
/** The confirmed design's own mails, for the layout check. */
export async function seedMails(origin, at) {
  const before = (hours) => new Date(Date.parse(at) - hours * 3600000).toISOString()
  const design = { from: '한빛디자인 오세진', address: 'sejin@hanbit.example' }
  const yun = { from: '이윤서', address: 'yun@sand.mingle.test', sender: 'yun' }
  const other = (from, address) => ({ from, address })
  const pdf = ['내역.pdf', '예시', 'clean', 120000]
  const mails = [
    {
      ...design,
      subject: '12월 시안 검수 결과 전달드립니다',
      body: letter,
      others: [['이윤서', 'yun@sand.mingle.test']],
      files: [
        ['검수 결과.pdf', '예시', 'clean', 1258291],
        ['첫 화면 시안.png', '예시', 'clean', 860160],
      ],
    },
    { ...yun, subject: '체험 신청 안내문 최종본이에요' },
    {
      from: '박솔',
      address: 'sol@sand.mingle.test',
      sender: 'sol',
      subject: '연말 소식지 이미지 골라 주세요',
      files: [pdf],
    },
    { ...other('나루인쇄 고객센터', 'help@naru.example'), subject: '견적서 요청이 접수되었습니다' },
    { ...other('정다은', 'daeun@hanbit.example'), subject: '디자인팀 새해 일정 공유', read: true, age: 24 },
    {
      ...other('푸른물류 배송팀', 'ship@pureun.example'),
      subject: '12월 23일 출고 내역',
      read: true,
      age: 25,
      files: [pdf],
    },
    { ...design, subject: 'Re: 시안 일정 조정 요청', read: true, age: 130 },
    {
      ...other('오름마켓', 'news@oreum.example'),
      subject: '주말 할인 소식',
      read: true,
      folder: 'trash',
      trashed: 'inbox',
      age: 180,
    },
    {
      ...other('김하늘', 'min@sand.mingle.test'),
      sender: 'min',
      origin: 'sent',
      folder: 'sent',
      read: true,
      age: 150,
      subject: '시안 일정 조정 요청',
      others: [[design.from, design.address]],
      files: [pdf],
    },
    {
      ...other('김하늘', 'min@sand.mingle.test'),
      sender: 'min',
      origin: 'sent',
      folder: 'sent',
      read: true,
      age: 151,
      subject: '소식지 인쇄 견적 문의',
      body: '안녕하세요.\n\n소식지 200부 인쇄 견적을 부탁드립니다.\n\n감사합니다.\n김하늘 드림',
      others: [[design.address, design.address, 'notFound']],
    },
  ]
  await fixture(origin, async (db) => {
    for (const [index, { age = index / 100, ...mail }] of mails.entries())
      await put(db, 'min', { ...mail, at: before(age) })
  })
}

// The mailbox itself: files, emptying the trash, reading without running anything, and the way back.
export async function mailBox(browser, origin, keys) {
  const min = api(origin)
  const yun = api(origin)
  await min.login('min', keys.min, 'sand')
  await yun.login('yun', keys.yun, 'sand')
  await clearMails(origin)
  await files(origin, { min, yun })
  await emptying(origin, { min, yun })
  await clearMails(origin)
  await screens(browser, origin, keys, min)
  await clearMails(origin)
}

async function files(origin, { min, yun }) {
  const outside = { from: '오세진', address: 'sejin@hanbit.example' }
  const [mine, theirs] = await fixture(origin, async (db) => [
    await put(db, 'min', {
      ...outside,
      subject: '파일',
      files: [
        ['시안.txt', '시안 내용'],
        ['거부.txt', '거부된 내용', 'rejected'],
        ['바뀐 파일.txt', '원래 내용'],
      ],
    }),
    await put(db, 'yun', { ...outside, subject: '다른 사람', files: [['비밀.txt', '비밀']] }),
  ])
  const [clean, rejected, changed] = mine.files
  // 안 읽음 and 첨부 있음 narrow one mailbox. A mail whose files were all refused has none to show.
  const [empty, plain] = await fixture(origin, async (db) => [
    await put(db, 'min', { ...outside, subject: '거절된 첨부만', files: [['a.exe', 'a', 'rejected']] }),
    await put(db, 'min', { ...outside, subject: '읽은 메일', read: true }),
  ])
  const only = async (kind, client = min) => {
    const ids = []
    let next = ''
    do {
      const page = await client.get(`/mail?folder=inbox&limit=1&only=${kind}${next}`)
      ids.push(...page.items.map((item) => item.id))
      next = page.nextCursor && '&cursor=' + encodeURIComponent(page.nextCursor)
    } while (next)
    return ids
  }
  const everything = (await min.get('/mail?folder=inbox&limit=100')).items
  assert.deepEqual(
    await only('unread'),
    everything.filter((item) => !item.read).map((item) => item.id),
  )
  assert.deepEqual(
    await only('files'),
    everything.filter((item) => item.hasFiles).map((item) => item.id),
  )
  assert.ok((await only('unread')).includes(empty.id) && !(await only('unread')).includes(plain.id))
  assert.ok((await only('files')).includes(mine.id) && !(await only('files')).includes(empty.id))
  assert.ok(!(await only('files')).includes(theirs.id))
  const first = await min.get('/mail?folder=inbox&limit=1&only=unread')
  await min.get(`/mail?folder=inbox&limit=1&cursor=${encodeURIComponent(first.nextCursor)}`, 400)
  await min.get('/mail?folder=inbox&only=old', 400)
  await min.post('/mail/changes', { ids: [empty.id, plain.id], action: 'trash' }, 204)
  assert.equal((await min.get(`/mail/${mine.id}/files/${clean}`)).toString(), '시안 내용')
  // Another person's entry, a file of another mail and a refused file all look like nothing is there.
  await yun.get(`/mail/${mine.id}/files/${clean}`, 404)
  await min.get(`/mail/${theirs.id}/files/${theirs.files[0]}`, 404)
  await min.get(`/mail/${mine.id}/files/${theirs.files[0]}`, 404)
  await min.get(`/mail/${mine.id}/files/${rejected}`, 404)
  await writeFile(stored(changed), '바뀐 내용')
  await min.get(`/mail/${mine.id}/files/${changed}`, 503)
  const { rows } = await fixture(origin, (db) =>
    db.query("SELECT * FROM audit WHERE action='downloaded' AND target_type='mail'"),
  )
  assert.deepEqual(
    rows.map((row) => row.target_id),
    [clean],
  )
  assert.ok(!JSON.stringify(rows).includes('시안'))
}

async function emptying(origin, { min, yun }) {
  const from = { from: '오세진', address: 'sejin@hanbit.example' }
  const { alone, shared, waiting, theirs } = await fixture(origin, async (db) => {
    const trash = { ...from, folder: 'trash', trashed: 'inbox' }
    const alone = await put(db, 'min', {
      ...trash,
      subject: '혼자',
      files: [
        ['혼자.txt', '혼자'],
        ['막힌.txt', '막힌'],
      ],
    })
    const shared = await put(db, 'min', { ...trash, subject: '함께', files: [['함께.txt', '함께']] })
    // A colleague still has the same mail.
    const { rows } = await db.query(
      `INSERT INTO mail_entries(tenant_id,member_id,message_id,origin,folder)
       SELECT 'sand',id,$1,'received','inbox' FROM members WHERE tenant_id='sand' AND account_id='yun' RETURNING id`,
      [shared.message],
    )
    const waiting = await put(db, 'min', {
      ...from,
      sender: 'min',
      subject: '전달 대기',
      origin: 'sent',
      folder: 'trash',
      trashed: 'sent',
    })
    await db.query("UPDATE mail_messages SET state='queued',due_at=now()+interval '1 day' WHERE id=$1", [
      waiting.message,
    ])
    // Long enough in the trash to go, but the sending must not be cancelled silently.
    await db.query("UPDATE mail_entries SET trashed_at=now()-interval '40 days' WHERE id=$1", [waiting.id])
    const theirs = await put(db, 'yun', { ...trash, subject: '남의 휴지통' })
    return { alone, shared: { ...shared, other: rows[0].id }, waiting, theirs }
  })
  // The storage refuses to remove one of the files.
  const [removed, stuck] = alone.files.map(stored)
  await rm(stuck)
  await mkdir(stuck)
  const key = { 'Idempotency-Key': randomUUID() }
  await min.request('DELETE', '/mail/trash', undefined, 204, key)
  await min.request('DELETE', '/mail/trash', undefined, 204, key)
  assert.deepEqual(
    (await min.get('/mail?folder=trash')).items.map((m) => m.id),
    [waiting.id],
  )
  await min.get('/mail/' + alone.id, 404)
  const left = await fixture(origin, (db) => db.query('SELECT id FROM mail_messages'))
  const messages = left.rows.map((row) => row.id)
  assert.ok(!messages.includes(alone.message))
  assert.ok(messages.includes(shared.message))
  await expect.poll(() => existsSync(removed)).toBe(false)
  // It is still known, and goes with the next cleanup.
  await pause(300)
  await rmdir(stuck)
  await writeFile(stuck, '막힌')
  await clean()
  assert.equal(existsSync(stuck), false)
  const purges = await fixture(origin, (db) => db.query('SELECT 1 FROM mail_purges'))
  assert.equal(purges.rowCount, 0)
  await storageDown()
  assert.equal((await yun.get(`/mail/${shared.other}/files/${shared.files[0]}`)).toString(), '함께')
  assert.equal((await yun.get('/mail/' + theirs.id)).folder, 'trash')
  assert.equal((await min.get('/mail/' + waiting.id)).folder, 'trash')
}

/** Waiting for the storage holds no connection, and a storage that does not answer is left alone soon. */
async function storageDown() {
  const { clearMailFiles } = createRequire(new URL('../../apps/server/package.json', import.meta.url))(
    './dist/mail-trash.js',
  )
  let held = 0
  let ids = ['a', 'b', 'c']
  const written = []
  const pool = {
    async connect() {
      held++
      return {
        async query(sql, params) {
          if (/^\s*(DELETE|UPDATE)/.test(sql)) written.push([sql.trim().slice(0, 6), params[1]])
          return { rows: /SELECT id FROM mail_purges/.test(sql) ? ids.map((id) => ({ id })) : [] }
        },
        release: () => held--,
      }
    },
  }
  await clearMailFiles(pool, 'sand', async (tenant, id) => {
    assert.deepEqual([tenant, held], ['sand', 0])
    if (id === 'b') throw Error('저장소')
  })
  assert.deepEqual(written, [
    ['DELETE', ['a', 'c']],
    ['UPDATE', ['b']],
  ])
  ids = Array.from({ length: 100 }, (_, n) => 'f' + n)
  const asked = []
  await clearMailFiles(pool, 'sand', async (_, id) => {
    asked.push(id)
    throw Error('저장소')
  })
  assert.deepEqual(asked, ['f0', 'f1', 'f2'])
}

// Everything a hostile letter could try. Nothing may run, load, navigate or read the product.
const hostile = (outside) => `<html><head><meta http-equiv="refresh" content="0;url=${outside}/refresh">
<link rel="stylesheet" href="${outside}/style.css"><base href="${outside}/">
<style>@import url(${outside}/import.css); p{background:url(${outside}/css.png)}</style></head>
<body onload="parent.hacked=1" background="${outside}/body.png"><p id="shown">본문이 보여요</p>
<script>parent.hacked=1</script><img src="${outside}/pixel.png" onerror="parent.hacked=1" alt="">
<img src="x" srcset="${outside}/set.png 2x" onerror="parent.hacked=1" alt=""><svg onload="parent.hacked=1"></svg>
<iframe src="${outside}/frame"></iframe><form action="${outside}/form"><button>제출</button></form>
<a id="bad" href="javascript:parent.hacked=1">나쁜 링크</a><a id="good" href="${outside}/page">좋은 링크</a>
<p id="written">${outside}/written 확인 https://naver.com@evil.example</p>
<div style="background-image:url(${outside}/inline.png);height:400px">아래</div></body></html>`

// A letter without a body of its own, one that grows as it gets narrower, and one that grows with its frame.
const frames = (outside) =>
  `<html><frameset cols="50%,50%"><frame src="${outside}/left"><frame src="${outside}/right"></frameset></html>`
const long = `<p id="long">${'폭에 따라 줄이 늘어나는 긴 글입니다. '.repeat(120)}</p>`
const endless = '<div id="endless" style="height:100vh">창 높이만큼 긴 편지</div>'

async function screens(browser, origin, keys, min) {
  const outside = 'https://tracker.hanbit.example'
  const now = Date.now()
  const at = (minutes) => new Date(now - minutes * 60000).toISOString()
  const from = { from: '오세진', address: 'sejin@hanbit.example' }
  await fixture(origin, async (db) => {
    await put(db, 'min', {
      ...from,
      subject: '검수 결과',
      body: letter,
      at: at(1),
      files: [['결과.txt', '결과입니다']],
    })
    await put(db, 'min', { ...from, subject: '꾸민 편지', body: '본문', html: hostile(outside), at: at(2) })
    for (const [subject, html] of [
      ['틀 편지', frames(outside)],
      ['긴 편지', long],
      ['창 편지', endless],
    ])
      await put(db, 'min', { ...from, subject, body: '글자 본문', html, read: true, at: at(4) })
    for (let index = 0; index < 60; index++)
      await put(db, 'min', { ...from, subject: '소식 ' + (10 + index), read: true, at: at(10 + index) })
    await put(db, 'min', {
      from: '김하늘',
      address: 'min@sand.mingle.test',
      sender: 'min',
      origin: 'sent',
      folder: 'sent',
      read: true,
      subject: '검수 요청',
      others: [['오세진', 'sejin@hanbit.example']],
      at: at(3),
    })
  })
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 900 } }),
    browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
  ])
  const errors = []
  const requested = []
  try {
    const open = async (context) => {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.message))
      // The frame's policy stops requests before this point; a 'request' event would report those too.
      await page.route(outside + '/**', (route) => {
        requested.push(route.request().url())
        return route.abort()
      })
      await loginPage(page, origin, keys, 'min')
      return page
    }
    await desktop(await open(contexts[0]), min)
    await mobile(await open(contexts[1]))
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(requested, [])
}

const button = (root, name) => root.getByRole('button', { name, exact: true })
const row = (page, subject) => page.locator('.msw-mail-list > li').filter({ hasText: subject })
const openRow = (page, subject) => row(page, subject).locator('.msw-mail-row').click()

async function desktop(page, min) {
  const rail = page.getByRole('navigation', { name: '주 메뉴' })
  const side = page.getByRole('navigation', { name: '메일함' })
  await button(rail, '메일').click()
  await expect(page.getByRole('heading', { name: '받은 메일' })).toBeVisible()
  await expect(button(side, /^받은 메일/)).toHaveAccessibleName('받은 메일 안 읽음 2')
  await expect(button(rail, '메일')).toHaveAccessibleDescription('안 읽음 2건')
  await expect(button(rail, '메일').locator('.msw-count')).toHaveAttribute('data-count', '2')
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(50)
  await pickFilter(page, '메일 보기', '안 읽음')
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(2)
  await pickFilter(page, '메일 보기', '첨부 있음')
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(1)
  // Another mailbox has no such choice, and coming back starts with every mail.
  await button(side, '보낸 메일').click()
  await expect(filterField(page, '메일 보기')).toHaveCount(0)
  await side.getByRole('button', { name: /^받은 메일/ }).click()
  await expect(filterField(page, '메일 보기')).toHaveText('모든 메일')
  await button(page, '더 보기').click()
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(65)

  // Reading marks it read, Back returns to the same place, and the envelope undoes the mark.
  await openRow(page, '소식 65')
  await expect(page.getByRole('heading', { name: '소식 65' })).toBeVisible()
  await page.goBack()
  await expect(row(page, '소식 65')).toBeInViewport()
  await expect(row(page, '소식 65').locator('.msw-mail-row')).toBeFocused()
  await openRow(page, '검수 결과')
  await expect(page.getByRole('heading', { name: '검수 결과' })).toBeFocused()
  await expect(page.locator('.msw-mail-text')).toHaveText(letter)
  await expect(button(side, /^받은 메일/)).toHaveAccessibleName('받은 메일 안 읽음 1')
  await expect(button(rail, '메일')).toHaveAccessibleDescription('안 읽음 1건')
  await expect(button(rail, '메일').locator('.msw-count')).toHaveAttribute('data-count', '1')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^결과\.txt .* 내려받기$/ }).click(),
  ])
  assert.equal(download.suggestedFilename(), '결과.txt')
  assert.equal(readFileSync(await download.path(), 'utf8'), '결과입니다')
  await button(page, '안 읽음으로 표시').click()
  await expect(row(page, '검수 결과')).toHaveAttribute('data-unread', 'true')
  await expect(button(side, /^받은 메일/)).toHaveAccessibleName('받은 메일 안 읽음 2')

  // A hostile letter shows its text and nothing else happens.
  await openRow(page, '꾸민 편지')
  const frame = page.frameLocator('.msw-mail-html')
  await expect(frame.locator('#shown')).toHaveText('본문이 보여요')
  await expect(frame.locator('script,iframe,form,button,link,base,svg')).toHaveCount(0)
  await expect(frame.locator('#bad')).not.toHaveAttribute('href')
  await expect(frame.locator('#good')).toHaveAttribute('rel', 'noopener noreferrer')
  // An address written as text opens the same way. One that leads elsewhere than it reads stays text.
  const written = frame.locator('#written a')
  await expect(written).toHaveText(['https://tracker.hanbit.example/written'])
  await expect(written).toHaveAttribute('href', 'https://tracker.hanbit.example/written')
  await expect(written).toHaveAttribute('target', '_blank')
  await expect(written).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.locator('.msw-mail-html')).not.toHaveAttribute(
    'sandbox',
    /allow-scripts|allow-forms|top-nav/,
  )
  await expect
    .poll(async () => (await page.locator('.msw-mail-html').boundingBox()).height)
    .toBeGreaterThan(400)
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => window.hacked), undefined)
  await page.goBack()

  // A letter that cannot be shown as it was made shows its text, and can still be answered.
  await openRow(page, '틀 편지')
  await expect(page.locator('.msw-mail-text')).toHaveText('글자 본문')
  await button(page, '답장').click()
  await expect(page.getByRole('heading', { name: '메일 쓰기' })).toBeVisible()
  await expect(page.getByLabel('내용', { exact: true })).toHaveValue(/글자 본문$/)
  await page.goBack()
  await page.goBack()
  await resizing(page)

  // Search covers every folder and Back leaves it.
  await page.getByRole('searchbox', { name: '메일 검색' }).fill('검수')
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(2)
  await expect(page.locator('.msw-mail-total')).toHaveText('2건')
  await openRow(page, '검수 요청')
  // What I sent never becomes a received mail or spam.
  await expect(button(page, '이동')).toBeDisabled()
  await page.goBack()
  await expect(page.getByRole('searchbox', { name: '메일 검색' })).toHaveValue('검수')
  await page.getByRole('searchbox', { name: '메일 검색' }).fill('없는 낱말')
  await expect(page.getByText('검색 결과가 없어요')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('searchbox', { name: '메일 검색' })).toHaveValue('')
  await expect(page.getByRole('heading', { name: '받은 메일' })).toBeVisible()

  // Choose two, move them to spam, and delete one with undo.
  const pick = (subject) => row(page, subject).getByRole('checkbox').check()
  await pick('소식 10')
  await pick('소식 13')
  await expect(page.getByRole('heading', { name: '2개 선택' })).toBeVisible()
  await button(page, '이동').click()
  await expect(page.getByRole('menuitem')).toHaveText(['스팸'])
  await page.getByRole('menuitem', { name: '스팸' }).click()
  await expect(row(page, '소식 13')).toHaveCount(0)
  await pick('소식 15')
  await page.keyboard.press('Escape')
  await expect(row(page, '소식 15').getByRole('checkbox')).not.toBeChecked()
  await pick('소식 15')
  await button(page, '삭제').click()
  await expect(row(page, '소식 15')).toHaveCount(0)
  await button(page, '되돌리기').click()
  await expect(row(page, '소식 15')).toHaveCount(1)

  // Deleted elsewhere: this tab follows without a reload.
  const target = (await min.get('/mail?folder=inbox')).items.find((m) => m.subject === '소식 17')
  await min.request('POST', '/mail/changes', { ids: [target.id], action: 'trash' }, 204)
  await expect(row(page, '소식 17')).toHaveCount(0)
  // Undo returns only what this deletion moved, not a mail that was in the trash before.
  await expect(button(page, '되돌리기')).toHaveCount(0)
  await page.getByRole('searchbox', { name: '메일 검색' }).fill('소식 1')
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(10)
  await pick('소식 17')
  await pick('소식 18')
  await button(page, '삭제').click()
  await button(page, '되돌리기').click()
  await expect(page.getByText('메일을 삭제했어요')).toHaveCount(0)
  await page.goBack()
  await expect(row(page, '소식 18')).toHaveCount(1)
  await button(side, '휴지통').click()
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(1)
  await button(page, '비우기').click()
  const dialog = page.getByRole('dialog', { name: '휴지통을 비울까요?' })
  await button(dialog, '취소').click()
  await expect(row(page, '소식 17')).toHaveCount(1)
  await button(page, '비우기').click()
  await button(dialog, '비우기').click()
  await expect(page.getByText('휴지통이 비어 있어요')).toBeVisible()
  await expect(button(page, '비우기')).toBeDisabled()
}

/** The letter follows every width without a scroll bar of its own, and one that grows with its frame stops. */
async function resizing(page) {
  const frame = page.locator('.msw-mail-html')
  const spare = () =>
    frame.evaluate((node) => node.clientHeight - node.contentDocument.body.getBoundingClientRect().height)
  await openRow(page, '긴 편지')
  await expect(page.frameLocator('.msw-mail-html').locator('#long')).toBeVisible()
  for (let width = 1420; width >= 800; width -= 20) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(30)
  }
  await expect.poll(spare).toBeGreaterThanOrEqual(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goBack()
  await openRow(page, '창 편지')
  await expect(page.frameLocator('.msw-mail-html').locator('#endless')).toBeVisible()
  await page.waitForTimeout(1000)
  const { height } = await frame.boundingBox()
  await page.setViewportSize({ width: 1300, height: 900 })
  await page.waitForTimeout(500)
  assert.equal((await frame.boundingBox()).height, height)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goBack()
}

async function mobile(page) {
  await button(page, '더보기').click()
  await button(page.getByRole('dialog'), '메일').click()
  const bar = page.locator('.msw-rail')
  await expect(bar).toBeVisible()
  await button(page, '받은 메일, 메일함 선택').click()
  await page.getByRole('menuitem', { name: '스팸' }).click()
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(2)
  await page.goBack()
  await expect(button(page, '받은 메일, 메일함 선택')).toBeVisible()
  await openRow(page, '검수 결과')
  await expect(page.getByRole('heading', { name: '검수 결과' })).toBeVisible()
  await expect(bar).toBeHidden()
  await button(page, '목록으로').click()
  await expect(bar).toBeVisible()
  await button(page, '필터').click()
  await filterOption(page, '첨부 있음').click()
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(1)
  await button(page, '첨부 있음 필터 해제').click()
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(50)
  await button(page, '메일 검색').click()
  await expect(page.getByRole('searchbox', { name: '메일 검색' })).toBeFocused()
  await page.keyboard.insertText('검수')
  await expect(page.locator('.msw-mail-list > li')).toHaveCount(2)
  await button(page, '검색 닫기').click()
  await expect(page.getByRole('searchbox', { name: '메일 검색' })).toBeHidden()

  // A long press chooses instead of opening.
  const target = row(page, '소식 19').locator('.msw-mail-row')
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  const touch = await page.context().newCDPSession(page)
  const point = { x: box.x + 80, y: box.y + box.height / 2 }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await expect(page.getByRole('heading', { name: '1개 선택' })).toBeVisible()
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(row(page, '소식 19').getByRole('checkbox')).toBeChecked()
  await button(page, '선택 취소').click()
  await expect(bar).toBeVisible()
}
