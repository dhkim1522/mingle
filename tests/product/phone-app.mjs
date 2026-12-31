import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture, loginPage } from './managed-login.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true }).first()
const viewport = (page) => page.locator('meta[name="viewport"]').getAttribute('content')
// What the Android shell does for the back button (`apps/mobile/android/.../MainActivity.java`).
const back = (page) =>
  page.evaluate(() => !window.dispatchEvent(new Event('mingle:back', { cancelable: true })))

async function openAlerts(page) {
  await button(page, '더보기').click()
  await button(page.getByRole('dialog', { name: '더보기' }), '개인 설정').click()
  const dialog = page.getByRole('dialog', { name: '개인 설정' })
  await button(dialog, '알림').click()
  return dialog
}

/** The Windows app keeps running for notifications, shows them itself and stops after a sign-out. */
export async function windowsApp(browser, origin, keys) {
  const sender = api(origin)
  await sender.login('yun', keys.yun, 'sand')
  const context = await browser.newContext()
  await context.addInitScript(() => {
    window.calls = []
    const state = { opened: null }
    window.pressed = (id) => {
      state.opened = id
      window.dispatchEvent(new Event('mingle:notification'))
    }
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        window.calls.push([command, args])
        if (command === 'push_permission') return 'granted'
        // Windows keeps this over a restart of the app.
        if (command === 'auto_start') return localStorage.getItem('test.auto') === 'true'
        if (command === 'set_auto_start') localStorage.setItem('test.auto', String(args.on))
        if (command === 'push_opened') {
          const id = state.opened
          state.opened = null
          return id
        }
        return false
      },
    }
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await loginPage(page, origin, keys, 'min')
    const calls = (name) =>
      page.evaluate(
        (name) => window.calls.filter(([command]) => command === name).map(([, args]) => args),
        name,
      )
    await expect.poll(async () => (await calls('keep_running')).at(-1)).toEqual({ on: true })

    // The queue itself is checked elsewhere. Here one delivery is marked as sent to this app.
    const { id: memberId } = (await sender.get('/members')).items.find(
      (item) => item.displayName === '김하늘',
    )
    const room = await sender.post('/rooms', { kind: 'direct', otherMemberIds: [memberId] }, [200, 201])
    const { id } = await sender.post(`/rooms/${room.id}/messages`, {
      clientMessageId: randomUUID(),
      body: 'Windows 알림 확인',
    })
    await fixture(origin, (db) =>
      db.query(
        `WITH q AS (UPDATE push_deliveries d SET attempts=1 FROM notices n, push_subscriptions s
            WHERE d.tenant_id='sand' AND n.tenant_id='sand' AND n.id=d.notice_id AND n.target_id=$1
              AND s.tenant_id='sand' AND s.member_id=d.member_id AND s.device_id=d.device_id
              AND s.registration->>'platform'='windows' RETURNING d.id)
          INSERT INTO realtime_events(tenant_id,event_id,topic,resource_id,revision,audience)
          SELECT 'sand',gen_random_uuid(),'push.ready',id,1,jsonb_build_object('memberId',$2::text) FROM q`,
        [id, memberId],
      ),
    )
    await expect.poll(async () => (await calls('push_show')).length).toBe(1)
    const [{ note }] = await calls('push_show')
    assert.deepEqual([note.title, note.body, note.sound], ['밍글', '새 메시지가 도착했어요.', true])
    await page.evaluate((id) => window.pressed(id), note.id)
    await expect(page.getByText('Windows 알림 확인').first()).toBeVisible()

    await button(page, '개인 설정').click()
    const dialog = page.getByRole('dialog', { name: '개인 설정' })
    await button(dialog, '알림').click()
    const push = dialog.getByRole('switch', { name: '이 기기 푸시 알림' })
    const auto = dialog.getByRole('switch', { name: 'Windows 시작 시 자동 실행' })
    await expect(push).toBeChecked()
    await expect(auto).not.toBeChecked()
    // Every switch ends where the one in the coloured push row does.
    const ends = await dialog
      .getByRole('switch')
      .evaluateAll((all) =>
        all.filter((el) => el.checkVisibility()).map((el) => Math.round(el.getBoundingClientRect().right)),
      )
    assert.ok(ends.length > 3 && new Set(ends).size === 1, 'switches end at ' + ends)
    await auto.click()
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(await calls('set_auto_start'), [{ on: true }])

    // Version 0.2.0 allows its commands in the first window only. Saving elsewhere leaves this device's push alone.
    const second = await context.newPage()
    const sent = []
    second.on('request', (request) => request.method() === 'PUT' && sent.push(request.url()))
    await second.addInitScript(() => {
      window.__TAURI_INTERNALS__ = {
        invoke: async () => {
          throw new Error('not allowed')
        },
      }
    })
    await second.goto(origin + '/app')
    await button(second, '개인 설정').click()
    const other = second.getByRole('dialog', { name: '개인 설정' })
    await button(other, '알림').click()
    await expect(other.getByText('푸시를 받으려면 앱을 업데이트해 주세요')).toBeVisible()
    await button(other, '저장').click()
    await expect(other).toHaveCount(0)
    // Reloading the first window would register it again, so the requests are what show it.
    assert.ok(!sent.some((url) => url.includes('/notifications/devices/')))
    // An app from before push is asked to update. The browser's advice would be wrong there.
    await second.addInitScript(() => {
      const agent = navigator.userAgent + ' MingleApp/0.1.1 (windows)'
      Object.defineProperty(navigator, 'userAgent', { get: () => agent })
    })
    await second.reload()
    await button(second, '개인 설정').click()
    await button(other, '알림').click()
    await expect(other.getByText('푸시를 받으려면 앱을 업데이트해 주세요')).toBeVisible()
    await expect(button(other, '자세히')).toHaveCount(0)
    await second.close()
    await page.reload()
    await expect.poll(async () => (await calls('keep_running')).at(-1)).toEqual({ on: true })
    await button(page, '개인 설정').click()
    await button(dialog, '알림').click()
    await expect(push).toBeChecked()
    await button(dialog, '취소').click()
    await expect(dialog).toHaveCount(0)

    // Turning push off is a choice that the next start keeps.
    await button(page, '개인 설정').click()
    await button(dialog, '알림').click()
    await push.click()
    // Starting with Windows does not depend on push.
    await auto.click()
    await expect(auto).not.toBeChecked()
    await button(dialog, '저장').click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual((await calls('keep_running')).at(-1), { on: false })
    assert.deepEqual((await calls('set_auto_start')).at(-1), { on: false })
    await page.reload()
    await expect(button(page, '개인 설정')).toBeVisible()
    await button(page, '개인 설정').click()
    await button(dialog, '알림').click()
    await expect(push).not.toBeChecked()
    assert.deepEqual(await calls('keep_running'), [])
  } finally {
    await context.close()
  }
}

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
      window.push = { status: 'default', calls: [] }
      // The phones' web views have no save picker of their own.
      window.showSaveFilePicker = undefined
      const pushPlugin = (method) => {
        const { push } = window
        push.calls.push(method)
        if (method === 'request') push.status = 'granted'
        if (method === 'register')
          return { platform: name, token: 'check_'.repeat(8) + name, key: 'A'.repeat(43) }
        if (method === 'opened') {
          const { id } = push
          push.id = undefined
          return { id }
        }
        return { status: push.status }
      }
      window.Capacitor = {
        getPlatform: () => name,
        nativePromise: async (...call) => {
          if (call[0] === 'Push') return pushPlugin(call[1])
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

      // The first login asks once and turns push on without a visit to the settings.
      const pushed = () => page.evaluate(() => window.push.calls)
      await expect.poll(async () => (await pushed()).includes('register')).toBe(true)
      assert.equal((await pushed()).filter((name) => name === 'request').length, 1)
      const settings = await openAlerts(page)
      await expect(settings.getByRole('switch', { name: '이 기기 푸시 알림' })).toBeChecked()
      await expect(settings.getByText('Windows 시작 시 자동 실행')).toHaveCount(0)
      assert.equal(await back(page), true)
      await expect(settings).toHaveCount(0)

      // Until the server is connected to Firebase, a newer app would not help either.
      const devices = '**/notifications/devices/*'
      await page.route(devices, async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), phone: false } })
      })
      const waiting = await openAlerts(page)
      await expect(waiting.getByText('아직 모바일 기기 푸시를 지원하지 않아요')).toBeVisible()
      await expect(waiting.getByRole('switch')).toHaveCount(0)
      await button(waiting, '취소').click()
      await expect(waiting).toHaveCount(0)
      await page.unroute(devices)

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
      // Leaving the page sends the copy once more, and now and then that gets past the block below. The next
      // phone would then go on with it instead of choosing a form.
      await fixture(origin, (db) => db.query('DELETE FROM approval_recoveries'))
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
