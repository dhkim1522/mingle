import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { loginPage } from './managed-login.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const discard = (page) => page.getByRole('dialog', { name: '저장하지 않고 나갈까요?' })
const match = (row) => ({ 'If-Match': row.etag })
const down = (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })

async function open({ browser, origin, keys }, user, path = '/login', prepare) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  await prepare?.(context)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  if (typeof user === 'string') await loginPage(page, origin, keys, user, path)
  else await loginPage(page, origin, { [user.email]: user.password }, user.email, path)
  return page
}

/** Escape asks first: staying keeps what was written, leaving closes the window. */
async function asks(page, dialog, kept) {
  await page.keyboard.press('Escape')
  await button(discard(page), '계속 작성').click()
  await expect(discard(page)).toHaveCount(0)
  await kept()
  await page.keyboard.press('Escape')
  await button(discard(page), '나가기').click()
  await expect(dialog).toHaveCount(0)
}

/** Reloads the page and tells whether the browser asked. The answer is to stay. */
async function reloadAsks(page) {
  let asked = 0
  const stay = async (prompt) => {
    assert.equal(prompt.type(), 'beforeunload')
    asked++
    await prompt.dismiss()
  }
  page.on('dialog', stay)
  await page.evaluate(() => void setTimeout(() => location.reload()))
  await page.waitForTimeout(500)
  page.off('dialog', stay)
  return asked === 1
}

// Pressing 출근하기 again and again never records the clock-out that takes its place.
async function clock(world) {
  const { member } = world
  const page = await open(world, member)
  await expect(button(page, '출근하기')).toBeEnabled()
  const box = await button(page, '출근하기').boundingBox()
  for (let press = 0; press < 6; press++) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(250)
  }
  await expect(button(page, '퇴근하기')).toBeDisabled()
  const { active, latestCompleted } = await member.get('/me/shifts/current')
  assert.ok(active && !latestCompleted, 'clocked out by a repeated press')
  // The same button on the attendance screen is another place and was not pressed.
  await expect(button(page, '퇴근하기')).toBeEnabled()
  await button(page, '퇴근하기').click()
  await expect(page.getByRole('region', { name: '오늘의 근무' })).toContainText('퇴근 완료')
  return page
}

// A failed read of the people or teams after a reconnect leaves the open editor alone.
async function reconnect(world) {
  const { admin, member } = world
  const page = await open(world, member)
  await button(page, '업무').click()
  await button(page, '새 업무').click()
  const dialog = page.getByRole('dialog', { name: '새 업무' })
  const title = dialog.getByLabel('업무 제목')
  await title.fill('쓰던 업무')
  for (const list of ['teams?limit=100', 'members?limit=100']) {
    const url = `${world.origin}/v1/${list}`
    let failed = 0
    await page.route(url, (route) => {
      failed++
      return down(route)
    })
    await admin.post('/admin/teams', { name: '새 팀 ' + list.slice(0, 5) })
    await expect.poll(() => failed).toBeGreaterThan(0)
    await page.waitForTimeout(300)
    await expect(title).toHaveValue('쓰던 업무')
    await page.unroute(url)
  }
  // Losing access is not a passing failure: what may no longer be seen goes at once.
  await page.route(`${world.origin}/v1/teams?*`, (route) =>
    route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } }),
  )
  await admin.post('/admin/teams', { name: '새 팀 권한' })
  await expect(page.getByText('불러오지 못했어요')).toBeVisible()
  return page
}

// Reloading asks while something is unsaved, and only then.
async function reload(world) {
  const page = await open(world, world.member)
  const dialog = page.getByRole('dialog', { name: '새 업무' })
  const start = async () => {
    await button(page, '업무').click()
    await button(page, '새 업무').click()
    await expect(dialog).toBeVisible()
  }
  await start()
  assert.equal(await reloadAsks(page), false, 'nothing is written yet')
  await start()
  await dialog.getByLabel('업무 제목').fill('새로고침 전 업무')
  assert.equal(await reloadAsks(page), true)
  await expect(dialog.getByLabel('업무 제목')).toHaveValue('새로고침 전 업무')
  await asks(page, dialog, () => expect(dialog.getByLabel('업무 제목')).toHaveValue('새로고침 전 업무'))
  assert.equal(await reloadAsks(page), false, 'nothing is left')
  // A window that compares its values instead of marking them asks as well.
  await button(page, '드라이브').click()
  await button(page, '새 폴더').click()
  const folder = page.getByRole('dialog', { name: '새 폴더' })
  await folder.getByLabel('폴더 이름').fill('쓰던 이름')
  assert.equal(await reloadAsks(page), true)
  await asks(page, folder, () => expect(folder.getByLabel('폴더 이름')).toHaveValue('쓰던 이름'))
  return page
}

async function submit({ member, first, last }, title) {
  const { version } = (await member.get('/me/policies')).approval
  const draft = await member.post('/approvals', { title, body: title })
  const stages = [{ mode: 'parallel', approverIds: [first.id, last.id] }]
  await member.post(`/approvals/${draft.id}/submit`, { policyVersion: version, stages }, 200, match(draft))
  return draft.id
}
async function approve(user, id) {
  const doc = await user.get('/approvals/' + id)
  const step = doc.steps.find((one) => one.approverId === user.id)
  await user.post(`/approvals/${id}/decisions`, { stepId: step.id, decision: 'approve' }, 200, match(doc))
}

// A reason being written survives a colleague's answer, a refused request and Escape.
async function reason(world) {
  const { first, last } = world
  const id = await submit(world, '모니터 구매')
  const page = await open(world, last)
  await button(page, '결재').click()
  await page.getByRole('button', { name: /모니터 구매/ }).click()
  const dialog = page.getByRole('dialog', { name: '모니터 구매' })
  const text = dialog.getByLabel('반려 사유')
  const kept = () => expect(text).toHaveValue('예산을 먼저 확인해 주세요')
  await button(dialog, '반려').click()
  await text.fill('예산을 먼저 확인해 주세요')
  await approve(first, id)
  await expect(dialog.locator('.biz-inset').filter({ hasText: first.actor.displayName })).toContainText(
    '승인',
  )
  await kept()
  await page.keyboard.press('Escape')
  await button(discard(page), '계속 작성').click()
  await kept()
  assert.equal(await reloadAsks(page), true)
  // Refused because the document moved on, while it is still this person's turn.
  await page.route('**/decisions', (route) =>
    route.fulfill({ status: 412, json: { code: 'VERSION_CONFLICT' } }),
  )
  await button(dialog, '반려 확정').click()
  await expect(dialog.getByRole('alert')).toContainText('다른 사람이 먼저 수정했어요')
  await kept()
  await page.unroute('**/decisions')
  await button(dialog, '반려 확정').click()
  await expect(dialog).toHaveCount(0)
  assert.equal((await last.get('/approvals/' + id)).state, 'rejected')

  // Settled by someone else, there is nothing left to answer. The screen says so.
  const gone = await submit(world, '의자 구매')
  await page.reload()
  await button(page, '결재').click()
  await page.getByRole('button', { name: /의자 구매/ }).click()
  const chairs = page.getByRole('dialog', { name: '의자 구매' })
  await button(chairs, '반려').click()
  await chairs.getByLabel('반려 사유').fill('이미 있어요')
  const doc = await first.get('/approvals/' + gone)
  const step = doc.steps.find((one) => one.approverId === first.id)
  await first.post(
    `/approvals/${gone}/decisions`,
    { stepId: step.id, decision: 'reject', reason: '중복' },
    200,
    match(doc),
  )
  await expect(chairs.getByRole('alert')).toContainText('이미 처리된 결재예요')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  return page
}

// Approvers chosen for a draft are not saved with it, so leaving asks and going back to edit keeps them.
async function route(world) {
  const { member, first } = world
  const draft = await member.post('/approvals', { title: '책상 구매', body: '책상' })
  const page = await open(world, member)
  await button(page, '결재').click()
  await button(page, '내 기안').click()
  await page.getByRole('button', { name: /책상 구매/ }).click()
  const dialog = page.getByRole('dialog', { name: '새 기안' })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: /책상 구매/ }).click()
  await dialog.locator('.mg-pick-field, [aria-haspopup]').first().click()
  await page.locator('.mg-pick-row').filter({ hasText: first.actor.displayName }).click()
  await page.keyboard.press('Escape')
  const chosen = () => expect(dialog).toContainText(first.actor.displayName)
  await chosen()
  await button(dialog, '이전').click()
  await dialog.getByLabel('문서 제목').fill('책상 두 개 구매')
  await button(dialog, '다음').click()
  await expect(dialog.getByRole('heading', { name: '결재선', exact: true })).toBeVisible()
  await chosen()
  assert.equal(await reloadAsks(page), true)
  await asks(page, dialog, chosen)
  assert.equal((await member.get('/approvals/' + draft.id)).state, 'draft')
  return page
}

// What is typed in a draft saves itself. A picked file does not, so reloading asks about it alone.
async function file(world) {
  const { admin, member, first } = world
  await admin.post('/admin/approval-forms', {
    name: '파일 받는 양식',
    fields: [{ id: 'receipt', label: '영수증', kind: 'file', required: false }],
    active: true,
    approverIds: [first.id],
    referenceIds: [],
  })
  const page = await open(world, member)
  await button(page, '결재').click()
  await button(page, '새 기안').click()
  const dialog = page.getByRole('dialog', { name: '새 기안' })
  await dialog.getByText('파일 받는 양식', { exact: true }).click()
  await button(dialog, '다음').click()
  const picked = dialog.getByText('영수증.txt')
  const pick = async () => {
    await dialog.getByLabel('파일 첨부').setInputFiles({
      name: '영수증.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('가상 영수증'),
    })
    await expect(picked).toBeVisible()
  }
  await pick()
  await dialog.getByLabel('문서 제목').fill('첨부 기안')
  await expect.poll(async () => (await member.get('/approvals/recovery/new')).draft?.title).toBe('첨부 기안')
  await page.waitForTimeout(300)
  assert.equal(await reloadAsks(page), true)
  await expect(picked).toBeVisible()
  await button(dialog, '영수증.txt 제거').click()
  await expect(picked).toHaveCount(0)
  assert.equal(await reloadAsks(page), false, 'the title is saved')
  return page
}

// The keyboard goes on from the next document, or the list's title once it is empty.
async function focus(world) {
  const { last } = world
  for (const title of ['첫 문서', '둘째 문서']) await submit(world, title)
  const page = await open(world, last)
  await button(page, '결재').click()
  const rows = page.locator('.biz-list > button')
  await expect(rows).toHaveCount(2)
  for (const left of [1, 0]) {
    await rows.first().focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await button(dialog, '승인').click()
    await button(dialog, '승인 확정').click()
    await expect(dialog).toHaveCount(0)
    await expect(rows).toHaveCount(left)
    await expect(left ? rows.first() : page.locator('.biz-heading')).toBeFocused()
  }
  return page
}

async function company(world) {
  const { admin } = world
  const page = await open(world, admin, '/admin')
  await button(page, '조직 관리').click()
  await button(page, '새 조직').click()
  const team = page.getByRole('dialog', { name: '새 조직' })
  await team.getByLabel('조직 이름').fill('쓰던 조직')
  await asks(page, team, () => expect(team.getByLabel('조직 이름')).toHaveValue('쓰던 조직'))

  // Someone else changed the company meanwhile. Pressing again saves the picture placed before.
  await button(page, '회사 설정').click()
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
    canvas.getContext('2d').fillRect(0, 0, 64, 64)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.getByLabel('회사 로고 파일').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  const logo = page.getByRole('dialog', { name: '회사 로고 맞추기' })
  await expect(logo).toBeVisible()
  await admin.patch('/admin/settings', { theme: 'ocean' }, (await admin.get('/admin/settings')).etag)
  const read = page.waitForResponse(
    (response) => response.url().endsWith('/v1/admin/settings') && response.request().method() === 'GET',
  )
  await button(logo, '등록').click()
  await expect(logo.getByRole('alert')).toContainText('다른 사람이 먼저 수정했어요')
  await read
  await page.waitForTimeout(300)
  await button(logo, '등록').click()
  await expect(logo).toHaveCount(0)
  assert.ok((await admin.get('/admin/settings')).logo)

  // Leaving for 밍글 asks once, in our words only.
  await page.getByLabel('시간대').selectOption({ index: 1 })
  let asked = 0
  page.on('dialog', async (prompt) => {
    asked++
    await prompt.accept()
  })
  await page.getByRole('button', { name: /작성 유지 관리자/ }).click()
  await page.getByRole('button', { name: '그룹웨어로 돌아가기' }).click()
  await button(discard(page), '나가기').click()
  await expect(page.getByRole('heading', { name: '홈', exact: true })).toBeVisible()
  assert.equal(asked, 0)
  return page
}

// Every problem of every row at once, numbers in use included.
async function bulk(world) {
  const { admin } = world
  const record = { position: '사원', joinedOn: '2026-03-02', employeeNumber: 'E-002' }
  const hr = await admin.colleague('hr', '인사', [world.team.id], { admin: true, hrAll: true })
  await admin.patch('/admin/catalog', { ranks: ['사원'] }, (await admin.get('/catalog')).etag)
  await hr.post('/admin/accounts', {
    accounts: [
      {
        username: 'numbered',
        personalEmail: 'numbered@example.com',
        displayName: '사번 있음',
        teamIds: [world.team.id],
        roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [] },
        record,
      },
    ],
  })
  const page = await open(world, hr, '/admin')
  await button(page, '일괄 발급').click()
  const dialog = page.getByRole('dialog')
  const file = (rows) =>
    dialog.getByLabel('구성원 명단').setInputFiles({
      name: 'members.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        ['아이디,이름,부서,개인 이메일,사용자 유형,직책,사번,직급,입사일', ...rows].join('\r\n'),
      ),
    })
  const people = [
    'one,새 사람,제품팀,one@example.com,,,E-001,사원,2026-03-02',
    'two,겹친 사번,제품팀,two@example.com,,,E-002,사원,2026-03-02',
    'three,,없는팀,three@example.com,,,,사원,2026-02-31',
  ]
  await file(people)
  const rows = dialog.locator('.ma-bulk-entry')
  await expect(dialog.getByText('3명 중 2명 확인 필요')).toBeVisible()
  await expect(rows.nth(0).getByRole('alert')).toHaveCount(0)
  await expect(rows.nth(1).getByRole('alert')).toHaveText('이미 사용 중인 사번')
  assert.deepEqual((await rows.nth(2).getByRole('alert').innerText()).split('\n').filter(Boolean), [
    '이름을 확인해 주세요.',
    '등록된 부서 이름을 입력해 주세요.',
    '입사일은 실제 날짜로 입력해 주세요. 예) 2026-03-02',
  ])
  // Numbers outside my range cannot be compared here, so the server's refusal has to say what is wrong.
  await page.route('**/v1/hr/records*', down)
  await file(people.slice(0, 2))
  await expect(dialog.getByText('2명 발급 준비 완료')).toBeVisible()
  await button(dialog, '2명 계정 발급').click()
  await expect(dialog.getByRole('alert')).toHaveText(
    '이미 사용 중인 사번이 있어요. 명단의 사번을 확인해 주세요.',
  )
  return page
}

// Someone who may not take over the open work is not asked for again as if nobody had been chosen.
async function handover({ admin, team, member }) {
  const other = await admin.post('/admin/teams', { name: '다른 팀' })
  const leaving = await admin.colleague('gone', '떠날 사람', [team.id])
  const outside = await admin.colleague('away', '다른 팀 사람', [other.id])
  await member.post(`/teams/${team.id}/tasks`, { title: '남은 업무', assigneeId: leaving.id })
  const { etag } = (await admin.get('/admin/members?q=' + encodeURIComponent('떠날'))).items[0]
  const leave = (handoverId) =>
    admin.patch('/admin/members/' + leaving.id, { status: 'departed', handoverId }, etag, 409)
  assert.equal(await leave(undefined), 'HANDOVER_REQUIRED')
  assert.equal(await leave(outside.id), 'INVALID_HANDOVER')
}

async function platform(world) {
  const page = await open(world, 'owner', '/admin')
  await page.getByRole('button', { name: new RegExp(world.name) }).click()
  await button(page, '회사 정보 수정').click()
  const dialog = page.locator('.mg-modal').first()
  const name = dialog.getByLabel('고객사 이름')
  await name.fill('고치던 이름')
  assert.equal(await reloadAsks(page), true)
  await asks(page, name, () => expect(name).toHaveValue('고치던 이름'))

  await page.getByRole('button', { name: /회사 자료 열람/ }).click()
  await dialog.locator('[name=reason]').fill('자료 확인')
  await dialog.locator('[name=password]').fill(world.keys.owner)
  await button(dialog, '열람 시작').click()
  await expect(dialog).toHaveCount(0)
  await button(page, '수정').first().click()
  const field = page.getByRole('dialog', { name: /수정$/ }).getByRole('textbox').first()
  await field.fill('고치던 이름')
  await asks(page, field, () => expect(field).toHaveValue('고치던 이름'))
  return page
}

// The name of a button neither covers what is under it nor takes the Escape meant for the window.
async function tooltips(world) {
  const { member } = world
  for (const name of ['가 폴더', '나 폴더']) await member.post('/drive/folders', { name })
  const page = await open(world, member)
  const tip = page.locator('.mg-tip')
  await button(page, '드라이브').click()
  const more = (name) => button(page, name + ' 메뉴')
  await more('나 폴더').click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(more('나 폴더')).toBeFocused()
  await page.waitForTimeout(500)
  await expect(tip).toHaveCount(0)
  await more('가 폴더').click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  // Moving with Tab still names the button, and the name lets clicks through.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(tip).toBeVisible()
  assert.equal(await tip.evaluate((node) => getComputedStyle(node.parentElement).pointerEvents), 'none')

  const room = await member.post('/rooms', { kind: 'direct', otherMemberIds: [world.first.id] }, [200, 201])
  await member.post(`/rooms/${room.id}/messages`, { body: '사진', clientMessageId: crypto.randomUUID() })
  await button(page, '대화').click()
  await page.locator('.msw-room-list button[aria-pressed]').first().click()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  )
  await page
    .locator('.msw-conversation input[type=file]')
    .first()
    .setInputFiles({ name: '점.png', mimeType: 'image/png', buffer: png })
  await expect(button(page, '메시지 전송')).toBeEnabled()
  await button(page, '메시지 전송').click()
  const picture = page.getByRole('button', { name: /점\.png/ }).first()
  const viewer = page.locator('.mg-viewer')
  for (const show of [() => picture.click(), () => picture.press('Enter')]) {
    await show()
    await expect(viewer.getByRole('img')).toBeVisible()
    await page.waitForTimeout(500)
    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
  }
  // Even with the name showing, one press is enough.
  await picture.click()
  await button(viewer, '내려받기').hover()
  await expect(tip).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  return page
}

// A device clock a day ahead does not end the login. The server's clock does.
async function fastClock(world) {
  const page = await open(world, world.member, '/login', (context) =>
    context.addInitScript(() => {
      const Real = Date
      const ahead = 26 * 3_600_000
      globalThis.Date = class extends Real {
        constructor(...value) {
          super(...(value.length ? value : [Real.now() + ahead]))
        }
        static now() {
          return Real.now() + ahead
        }
      }
    }),
  )
  await expect(button(page, '업무')).toBeVisible()
  await page.waitForTimeout(1000)
  await expect(button(page, '업무')).toBeVisible()
  return page
}

// The Windows app asks before it installs an update or closes.
async function desktop(world) {
  const page = await open(world, world.member, '/login', (context) =>
    context.addInitScript(() => {
      window.calls = []
      window.__TAURI_INTERNALS__ = {
        invoke: async (command, args) => {
          window.calls.push([command, args])
          if (command === 'push_permission') return 'denied'
          return command === 'check_update'
        },
      }
      // What the shell runs in the page (`holds` in apps/desktop/src-tauri/src/background.rs).
      window.closing = (quit) =>
        dispatchEvent(new CustomEvent('mingle:leave', { cancelable: true, detail: quit }))
    }),
  )
  const calls = (name) =>
    page.evaluate((name) => window.calls.filter(([one]) => one === name).map(([, args]) => args), name)
  const update = page.locator('.mg-toast').getByRole('button', { name: '업데이트', exact: true })
  await expect(update).toBeVisible()
  assert.equal(await page.evaluate(() => window.closing(true)), true, 'nothing to lose')
  await button(page, '업무').click()
  await button(page, '새 업무').click()
  const title = page.getByRole('dialog').getByLabel('업무 제목')
  await title.fill('업데이트 전 업무')
  await update.click()
  await button(discard(page), '계속 작성').click()
  await expect(title).toHaveValue('업데이트 전 업무')
  assert.deepEqual(await calls('install_update'), [])
  await expect(update).toBeVisible()
  for (const quit of [true, false]) {
    assert.equal(await page.evaluate((quit) => window.closing(quit), quit), false)
    await button(discard(page), '계속 작성').click()
    await expect(title).toHaveValue('업데이트 전 업무')
    assert.deepEqual(await calls('leave'), quit ? [] : [{ quit: true }])
    assert.equal(await page.evaluate((quit) => window.closing(quit), quit), false)
    await button(discard(page), '나가기').click()
    await expect.poll(async () => (await calls('leave')).at(-1)).toEqual({ quit })
  }
  await update.click()
  await button(discard(page), '나가기').click()
  await expect.poll(async () => (await calls('install_update')).length).toBe(1)
  return page
}

export const parts = {
  clock,
  reconnect,
  reload,
  reason,
  route,
  file,
  focus,
  company,
  bulk,
  handover,
  platform,
  tooltips,
  fastClock,
  desktop,
}

export async function keepDraftsWorld(browser, origin, keys) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '작성 유지')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const [member, first, last] = [
    await admin.colleague('ga', '가람', [team.id]),
    await admin.colleague('na', '나래', [team.id]),
    await admin.colleague('ra', '라온', [team.id]),
  ]
  await publish(admin, 'work', workRules)
  await publish(admin, 'approval', {
    enabledModes: ['sequential', 'parallel', 'reference'],
    parallelRule: 'all',
    amountRoutes: [],
  })
  const { name } = (await operator.get('/platform/tenants')).items.find((item) => item.id === admin.tenantId)
  return { browser, origin, keys, admin, team, member, first, last, name }
}

/** Nothing being written disappears without a word: reload, reconnect, Escape, or an app update. */
export async function keepDrafts(browser, origin, keys) {
  const world = await keepDraftsWorld(browser, origin, keys)
  for (const part of Object.values(parts)) await (await part(world))?.context().close()
}
