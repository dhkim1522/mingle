import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { driveCompany } from './drive.mjs'
import { loginPage } from './managed-login.mjs'
import { program } from './program-files.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })
const sign = '여기에 파일을 놓아 주세요.'

/** Files are brought over, dropped on, or pasted into an element. Text may come along with a paste. */
const bring = (target, kind, files, text = '') =>
  target.evaluate(
    (node, [type, given, words]) => {
      const data = new DataTransfer()
      for (const [name, body, mime] of given) data.items.add(new File([body], name, { type: mime }))
      if (words) data.setData('text/plain', words)
      const init = { bubbles: true, cancelable: true }
      node.dispatchEvent(
        type === 'paste'
          ? new ClipboardEvent('paste', { ...init, clipboardData: data })
          : new DragEvent(type, { ...init, dataTransfer: data }),
      )
    },
    [kind, files, text],
  )
const note = (name) => [name, '가상 내용', 'text/plain']

/** The sign covers the given part of the screen and nothing outside it. */
async function covers(page, part) {
  const shown = page.getByText(sign)
  await expect(shown).toHaveCount(1)
  await expect(shown).toBeVisible()
  const [sheet, box] = await Promise.all([shown.boundingBox(), part.boundingBox()])
  assert.ok(
    sheet.x >= box.x - 1 &&
      sheet.y >= box.y - 1 &&
      sheet.x + sheet.width <= box.x + box.width + 1 &&
      sheet.y + sheet.height <= box.y + box.height + 1,
    `놓을 자리가 칸을 벗어났습니다 ${JSON.stringify([sheet, box])}`,
  )
}

/** The message stands in the middle of `area`, once. */
async function centred(page, title, area) {
  const shown = page.locator('.mg-empty').filter({ hasText: title, visible: true })
  await expect(shown).toHaveCount(1)
  const gap = async () => {
    const box = await area.boundingBox()
    const [top, bottom] = await shown.evaluate((node) => [
      node.firstElementChild.getBoundingClientRect().top,
      node.lastElementChild.getBoundingClientRect().bottom,
    ])
    return Math.abs(top - box.y - (box.y + box.height - bottom))
  }
  await expect.poll(gap, { message: `${title} 안내가 가운데에 없습니다` }).toBeLessThan(60)
}

async function drive(page) {
  await button(page, '드라이브').click()
  const main = page.locator('main.drive')
  const area = main.locator('.drive-area')
  await centred(page, '파일이 없어요', area.locator('.drive-body'))
  await expect(button(page, '올리기').filter({ visible: true })).toHaveCount(1)
  await bring(main.locator('h1, h2').first(), 'dragover', [note('a.txt')])
  await covers(page, area)
  await bring(main.locator('h1, h2').first(), 'drop', [note('제목에 놓은 글.txt')])
  await expect(page.getByText(sign)).toHaveCount(0)
  await expect(area.getByText('제목에 놓은 글.txt', { exact: true })).toBeVisible()
  await bring(page.locator('body'), 'paste', [note('붙여넣은 글.txt')])
  await expect(area.getByText('붙여넣은 글.txt', { exact: true })).toBeVisible()
  // A closed box opens again for a file that could not be stored.
  const box = page.getByRole('region', { name: '올리기' })
  let go
  const held = new Promise((resolve) => {
    go = resolve
  })
  await page.route('**/v1/drive/files', async (route) => {
    await held
    await route.continue()
  })
  await page.locator('main.drive input[type=file]').setInputFiles([
    { name: '먼저.txt', mimeType: 'text/plain', buffer: Buffer.from('먼저') },
    { name: '설치.exe', mimeType: 'application/octet-stream', buffer: program() },
  ])
  await expect(box.getByRole('progressbar')).toBeVisible()
  await button(box, '닫기').click()
  await expect(box).toHaveCount(0)
  go()
  await expect(box.getByRole('alert')).toHaveText('실행 파일은 올릴 수 없어요')
  await page.unroute('**/v1/drive/files')
  await button(box, '닫기').click()
}

async function mail(page) {
  await button(page, '메일').click()
  await centred(page, '받은 메일이 없어요', page.locator('.msw-mail-scroll'))
  await button(page, '메일 쓰기').click()
  const form = page.locator('form.msw-mail-write')
  const picker = form.locator('.mg-file-picker')
  const body = form.getByLabel('내용', { exact: true })
  const [title, place, text] = await Promise.all(
    [form.getByLabel('제목', { exact: true }), picker, body].map((part) => part.boundingBox()),
  )
  assert.ok(title.y < place.y && place.y < text.y, '첨부 칸이 제목과 내용 사이에 없습니다')
  await bring(body, 'dragover', [note('a.txt')])
  await covers(page, picker)
  await bring(body, 'drop', [note('내용에 놓은 글.txt')])
  await expect(button(form, '내용에 놓은 글.txt 제거')).toBeVisible()
  // A file dropped on the picker itself is attached once.
  await bring(picker, 'drop', [note('칸에 놓은 글.txt')])
  await expect(button(form, '칸에 놓은 글.txt 제거')).toHaveCount(1)
  await bring(body, 'paste', [['image.png', 'x', 'image/png']])
  await expect(button(form, '붙여넣은 이미지.png 제거')).toBeVisible()
  await expect(page.getByText(/저장됨$/)).toBeVisible()
  await button(form, '삭제').click()
  await expect(page.getByText('메일을 삭제했어요')).toBeVisible()
}

async function chat(page, name) {
  await button(page, '대화').click()
  await page.getByRole('button', { name: new RegExp(name) }).click()
  const room = page.locator('main.msw-conversation')
  const write = page.getByLabel('메시지 보내기')
  await expect(write).toBeEnabled()
  await centred(page, '메시지가 없어요', room.locator('.msw-history'))
  await write.fill('쓰던 글')
  await bring(write, 'dragover', [note('a.txt')])
  await covers(page, room.locator('.msw-thread'))
  await bring(write, 'drop', [note('놓은 글.txt')])
  await expect(button(page, '놓은 글.txt 제거')).toBeVisible()
  await bring(write, 'paste', [['image.png', 'x', 'image/png']])
  await expect(button(page, '붙여넣은 이미지.png 제거')).toBeVisible()
  // Copied cells bring a picture of themselves. Only the text is meant.
  await bring(write, 'paste', [['image.png', 'x', 'image/png']], '표의 글')
  await expect(page.getByRole('button', { name: /제거$/ })).toHaveCount(2)
  // A file copied in a file manager brings its name as text. The file is meant.
  await bring(write, 'paste', [note('복사한 글.txt')], '복사한 글.txt')
  await expect(button(page, '복사한 글.txt 제거')).toBeVisible()
  // A picture dragged from the page itself is not a new file.
  const list = room.locator('.msw-thread')
  await bring(list, 'dragstart', [['사진.png', 'x', 'image/png']])
  await bring(list, 'dragover', [['사진.png', 'x', 'image/png']])
  await expect(page.getByText(sign)).toHaveCount(0)
  await bring(list, 'drop', [['사진.png', 'x', 'image/png']])
  await bring(list, 'dragend', [])
  await expect(page.getByRole('button', { name: /제거$/ })).toHaveCount(3)
  await expect(write).toHaveValue(/쓰던 글/)
}

/** The address book keeps its two columns when the one on the right has nobody to show. */
async function address(page) {
  await button(page, '주소록').click()
  const columns = page.locator('.msw-address')
  const places = () =>
    columns.evaluate((node) => [...node.children].map((part) => Math.round(part.getBoundingClientRect().x)))
  await expect(columns.getByRole('searchbox').first()).toBeVisible()
  const before = await places()
  assert.equal(new Set(before).size, 2)
  await columns.getByRole('searchbox').first().fill('없는 사람')
  await expect(columns.getByText('검색 결과가 없어요')).toBeVisible()
  assert.deepEqual(await places(), before)
}

/** Projects and tasks are read apart. When both fail there is still one message and one press. */
async function board(page) {
  const read = /\/v1\/teams\/[^/]+\/(projects|tasks)/
  const stop = (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{"code":"UNAVAILABLE"}' })
  await page.route(read, stop)
  await button(page, '업무').click()
  await centred(page, '불러오지 못했어요', page.locator('.msw-panel-empty'))
  await page.unroute(read, stop)
  await button(page, '다시 시도').click()
  await expect(page.getByText('업무가 없어요')).toBeVisible()
  await expect(page.getByLabel('프로젝트 필터')).toBeEnabled()
}

/** One message in the middle, and one press reads everything again. */
async function failures(page, origin) {
  const read = '**/v1/**'
  const stop = (route) =>
    route.request().method() === 'GET' && !/session|csrf|events|socket/.test(route.request().url())
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"code":"UNAVAILABLE"}' })
      : route.continue()
  const title = '불러오지 못했어요'
  await button(page, '근태').click()
  const leave = page.getByRole('button', { name: '내 휴가' })
  await expect(leave).toBeVisible()
  await page.route(read, stop)
  await leave.click()
  await centred(page, title, page.locator('.biz-body'))
  await page.unroute(read, stop)
  await button(page, '다시 시도').click()
  await expect(page.getByText('신청한 휴가가 없어요')).toBeVisible()
  await expect(page.getByText(title).filter({ visible: true })).toHaveCount(0)
  await page.goto(origin + '/admin')
  await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()
  await page.route(read, stop)
  await button(page, '결재 설정').click()
  await centred(
    page,
    title,
    page.locator('.mg-management-body > .msw-section, .mg-management-body > .mx-body'),
  )
  await page.unroute(read, stop)
}

export async function fileDrop(browser, origin, keys) {
  const { leader, people } = await driveCompany(origin, keys, [
    ['yun', '이윤서', true],
    ['sol', '박솔', true],
  ])
  const name = '파일 놓기 확인'
  await leader.post('/rooms', { kind: 'group', name, otherMemberIds: people.map((one) => one.id) })
  const errors = []
  const look = async (job, who = leader) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.message))
      await loginPage(page, origin, { [who.email]: who.password }, who.email)
      await job(page)
    } finally {
      await context.close()
    }
  }
  await Promise.all([
    look(drive),
    look(address),
    look(board, people[0]),
    look(mail),
    look((page) => chat(page, name)),
    look((page) => failures(page, origin)),
  ])
  assert.deepEqual(errors, [])
}
