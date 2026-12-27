import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true }).first()
const viewport = (page) => page.locator('meta[name="viewport"]').getAttribute('content')
// What the Android shell does for the back button (`apps/mobile/android/.../MainActivity.java`).
const back = (page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('mingle:back', { cancelable: true })))

/** The same screens inside the iPhone and Android shells, with the native side replaced by a recorder. */
export async function phoneApp(browser, origin, keys) {
  // The apps' connection screen (`packages/assets/app`) opens the product only when this picture loads from another origin.
  const picture = await fetch(origin + '/mingle.svg')
  assert.equal(picture.status, 200)
  assert.match(picture.headers.get('content-type'), /^image\/svg\+xml/)
  assert.equal(picture.headers.get('cross-origin-resource-policy'), null)
  for (const platform of ['ios', 'android']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.addInitScript((name) => {
      window.saved = []
      window.answer = async () => ({ saved: true })
      // The phones' web views have no save picker of their own.
      window.showSaveFilePicker = undefined
      window.Capacitor = {
        getPlatform: () => name,
        nativePromise: (...call) => {
          window.saved.push(call)
          return window.answer()
        },
      }
    }, platform)
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      await loginPage(page, origin, keys, 'min')
      await expect(button(page, '더보기')).toBeVisible()
      assert.equal((await viewport(page)).includes('viewport-fit=cover'), platform === 'ios')

      assert.equal(await back(page), false, 'Without a dialog the shell goes back itself')
      await button(page, '더보기').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      assert.equal(await back(page), true)
      await expect(page.getByRole('dialog')).toHaveCount(0)

      // Lists and menus without a dialog role close first too.
      const inbox = page.locator('.msw-inbox')
      await button(page, '알림').click()
      await expect(inbox).toBeVisible()
      assert.equal(await back(page), true)
      await expect(inbox).toHaveCount(0)
      await button(page, '대화').click()
      await page.locator('.msw-room-list button[aria-pressed]').first().click()
      await page.getByLabel('메시지 보내기').fill('휴대폰 앱에서 보냄')
      await button(page, '메시지 전송').click()
      await page.getByRole('button', { name: '메시지 메뉴' }).last().click()
      await expect(page.getByRole('menu')).toBeVisible()
      assert.equal(await back(page), true)
      await expect(page.getByRole('menu')).toHaveCount(0)
      await button(page, '이모지').click()
      const emojis = page.getByRole('group', { name: '이모지 선택' })
      await expect(emojis).toBeVisible()
      assert.equal(await back(page), true)
      await expect(emojis).toHaveCount(0)

      await button(page, '영역 캡처').click()
      const capture = page.getByRole('dialog', { name: '영역 캡처' })
      await expect(capture).toBeVisible()
      await page.mouse.move(12, 130)
      await page.mouse.down()
      await page.mouse.move(378, 380, { steps: 4 })
      await page.mouse.up()
      const save = button(capture, '저장')
      const note = capture.locator('.mc-hint')
      const settled = async (count) => {
        await expect.poll(() => page.evaluate(() => window.saved.length)).toBe(count)
        await expect(save).toBeEnabled()
      }
      await page.evaluate(() => {
        window.answer = async () => ({ saved: false })
      })
      await save.click()
      await settled(1)
      await expect(note).toHaveCount(0)
      await page.evaluate(() => {
        window.answer = async () => Promise.reject(new Error('disk full'))
      })
      await save.click()
      await expect(note).toHaveText('저장하지 못했어요. 다시 시도해 주세요.')
      await page.evaluate(() => {
        window.answer = async () => ({ saved: true })
      })
      await save.click()
      await expect(note).toHaveText('PNG로 저장했어요.')
      await settled(3)
      assert.equal(await back(page), true)
      await expect(capture).toHaveCount(0)

      const openAdmin = async () => {
        await button(page, '더보기').click()
        await button(page.getByRole('dialog'), '관리자 시스템').click()
      }
      const arrived = async () => {
        await expect(page).toHaveURL(origin + '/admin')
        await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()
      }
      const confirm = page.getByRole('dialog', { name: '저장하지 않고 나갈까요?' })
      const composer = page.getByLabel('메시지 보내기')
      let nativePrompts = 0
      page.on('dialog', (prompt) => {
        nativePrompts++
        return prompt.accept()
      })
      await composer.fill('아직 보내지 않은 글')
      await openAdmin()
      await button(confirm, '계속 작성').click()
      await expect(confirm).toHaveCount(0)
      await expect(page).toHaveURL(origin + '/app')
      await expect(composer).toHaveValue('아직 보내지 않은 글')
      await openAdmin()
      assert.equal(await back(page), true)
      await expect(confirm).toHaveCount(0)
      await expect(composer).toHaveValue('아직 보내지 않은 글')
      await openAdmin()
      await button(confirm, '나가기').click()
      await arrived()
      assert.equal(nativePrompts, 0, 'The person must not be asked twice')

      // An approval draft that could not be saved yet is asked about too.
      const recovery = '**/v1/approvals/recovery/new'
      await page.goBack()
      await button(page, '결재').click()
      await button(page, '새 기안').click()
      const draft = page.getByRole('dialog', { name: '새 기안' })
      await button(draft, '다음').click()
      await page.route(recovery, (route) =>
        route.request().method() === 'PUT' ? route.abort() : route.continue(),
      )
      const heading = draft.getByLabel('문서 제목')
      await heading.fill('아직 저장하지 못한 기안')
      await expect(button(draft, '다시 저장')).toBeVisible()
      // The draft covers the menu, so the click goes straight to 더보기.
      const leaveDraft = async () => {
        await page.locator('.msw-more').dispatchEvent('click')
        await button(page.getByRole('dialog', { name: '더보기' }), '관리자 시스템').click()
      }
      await leaveDraft()
      await button(confirm, '계속 작성').click()
      await expect(confirm).toHaveCount(0)
      await expect(page).toHaveURL(origin + '/app')
      await expect(heading).toHaveValue('아직 저장하지 못한 기안')
      await leaveDraft()
      await button(confirm, '나가기').click()
      await arrived()
      assert.equal(nativePrompts, 0)
      await page.unroute(recovery)

      // Nothing is left to lose, so the move does not ask.
      await page.goBack()
      await expect(button(page, '더보기')).toBeVisible()
      await openAdmin()
      await arrived()
      assert.equal(nativePrompts, 0)
      await button(page, '메뉴 열기').click()
      assert.equal(await back(page), true)
      await expect(button(page, '메뉴 열기')).toBeVisible()
      assert.equal(context.pages().length, 1, 'A new window would open a browser without the login')

      let downloads = 0
      page.on('download', () => downloads++)
      await button(page, '일괄 발급').click()
      const failed = page.getByText('저장하지 못했어요. 다시 시도해 주세요.', { exact: true })
      const template = async (count, answer) => {
        await page.evaluate((kind) => {
          window.answer = async () => {
            if (kind === 'fail') throw new Error('disk full')
            return { saved: kind === 'save' }
          }
        }, answer)
        await page.getByRole('link', { name: 'CSV 양식 받기' }).click()
        await expect.poll(() => page.evaluate(() => window.saved.length)).toBe(count)
      }
      await template(1, 'fail')
      await expect(failed).toBeVisible()
      await template(2, 'cancel')
      await expect(failed).toHaveCount(0)
      await template(3, 'fail')
      await expect(failed).toBeVisible()
      await template(4, 'save')
      await expect(failed).toHaveCount(0)
      const [plugin, method, file] = await page.evaluate(() => window.saved[0])
      assert.deepEqual([plugin, method], ['SaveFile', 'save'])
      assert.deepEqual([file.name, file.type], ['밍글-구성원.csv', 'text/csv'])
      assert.match(Buffer.from(file.data, 'base64').toString(), /^\ufeff아이디,이름,부서/)
      assert.equal(downloads, 0)
    } finally {
      await context.close()
    }
  }
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(origin + '/login')
    await expect(button(page, '로그인')).toBeVisible()
    assert.equal((await viewport(page)).includes('viewport-fit'), false, 'Browsers keep their own margins')
  } finally {
    await context.close()
  }
}
