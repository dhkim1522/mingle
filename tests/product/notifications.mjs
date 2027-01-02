import assert from 'node:assert/strict'
import { createECDH, randomBytes, randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { fixture, loginPage, testSite } from './managed-login.mjs'

const defaultPush = ['direct', 'mail', 'assigned', 'approvalRequest', 'attendance']
const legacyModes = ['push', 'list', 'push', 'list', 'push', 'list', 'push', 'list', 'off']

// The test worker never contacts a push provider. Generate fresh, disposable browser keys.
export function registration() {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomUUID(),
    auth: randomBytes(16).toString('base64url'),
    p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
  }
}

export async function notifications(origin, keys) {
  assert.equal(origin, testSite)
  const recipient = api(origin)
  const coworker = api(origin)
  const other = api(origin)
  const [{ membershipId }] = await recipient.login('min', keys.min, 'sand')
  await coworker.login('yun', keys.yun, 'sand')
  await other.login('jin', keys.jin, 'moon')
  try {
    const devices = '/notifications/devices/'
    const phone = devices + randomUUID()
    const browser = devices + randomUUID()
    const first = await recipient.get(phone)
    assert.equal(first.enabled, false)
    assert.equal(first.configured, false)
    assert.match(first.publicKey, /^[A-Za-z0-9_-]{87}$/)
    assert.deepEqual(first.options, {
      pushTypes: defaultPush,
      preview: 'hidden',
      sound: true,
      quiet: false,
      start: '22:00',
      end: '08:00',
      days: [1, 2, 3, 4, 5, 6, 7],
    })
    const put = (path, body, status = 200, headers) => recipient.request('PUT', path, body, status, headers)
    const subscription = registration()
    const options = { ...first.options, sound: false, preview: 'sender', quiet: true, days: [7] }
    const save = { options, subscription }
    const once = { 'Idempotency-Key': randomUUID() }
    const enabled = await put(phone, save, 200, once)
    assert.equal(enabled.enabled, true)
    assert.equal(enabled.configured, true)
    assert.deepEqual(enabled.options, options)
    assert.equal(Object.hasOwn(enabled, 'subscription'), false)
    assert.equal(JSON.stringify(enabled).includes(subscription.endpoint), false)
    assert.deepEqual(await recipient.get(phone), enabled)
    assert.deepEqual(await put(phone, save, 200, once), enabled)
    await put(phone, { ...save, subscription: null }, 409, once)
    for (const invalid of [
      { days: [] },
      { days: [1, 1] },
      { start: '24:00' },
      { end: options.start },
      { pushTypes: ['direct', 'direct'] },
      { pushTypes: ['policy'] },
      { pushTypes: ['unknown'] },
      { modes: legacyModes },
    ])
      await put(phone, { ...save, options: { ...options, ...invalid } }, 422)
    const legacy = { ...options, modes: legacyModes }
    delete legacy.pushTypes
    await put(phone, { ...save, options: legacy }, 422)
    await put(
      phone,
      { ...save, subscription: { ...subscription, endpoint: 'https://example.invalid/other' } },
      422,
    )
    await other.get(phone, 409, { 'X-Membership-Id': membershipId })
    await other.request('PUT', phone, { ...save, subscription: null }, 409, {
      'X-Membership-Id': membershipId,
    })
    for (const client of [coworker, other]) {
      const isolated = await client.get(phone)
      assert.equal(isolated.enabled, false)
      assert.equal(isolated.configured, false)
      assert.deepEqual(isolated.options, first.options)
    }
    assert.deepEqual(await recipient.get(phone), enabled)

    const room = await coworker.post('/rooms', { kind: 'direct', otherMemberIds: [membershipId] }, [200, 201])
    const messages = '/rooms/' + room.id + '/messages'
    const send = () =>
      coworker.post(messages, { body: '메시지 본문 ' + randomUUID(), clientMessageId: randomUUID() })
    const inbox = () => recipient.get('/notifications?limit=100')
    const position = async () =>
      (await recipient.get('/rooms')).items.find((item) => item.id === room.id).readSeq
    const task = await coworker.post('/teams/product/tasks', {
      title: '알림 권한 확인',
      assigneeId: membershipId,
    })
    const message = await send()
    const before = await inbox()
    const notice = before.items.find((n) => n.targetId === message.id)
    assert.equal(notice.category, 'direct')
    assert.equal(before.items.find((n) => n.targetId === task.id).category, 'assigned')
    assert.equal(JSON.stringify(before).includes(message.body), false)
    assert.equal((await recipient.get('/notifications?limit=1')).unreadCount, before.unreadCount)
    const read = '/notifications/' + notice.id + '/read'
    await other.request('PUT', read, undefined, 404)
    await coworker.request('PUT', read, undefined, 404)
    const readPosition = await position()
    const batch = '/notifications/read'
    const filter = { kind: 'message' }
    const key = { 'Idempotency-Key': randomUUID() }
    const result = await put(batch, filter, 200, key)
    assert.ok(result.count > 0)
    const after = await inbox()
    assert.equal(after.unreadCount, before.unreadCount - result.count)
    assert.equal(after.items.find((n) => n.id === notice.id).read, true)
    assert.equal(after.items.find((n) => n.targetId === task.id).read, false)
    const newer = await send()
    assert.deepEqual(await put(batch, filter, 200, key), result)
    const fresh = (await inbox()).items.find((n) => n.targetId === newer.id)
    assert.equal(fresh.read, false)
    assert.equal(await position(), readPosition)

    // A device can opt out of every push without removing notices on this account.
    assert.deepEqual(await recipient.get(browser), first)
    const silent = { ...first.options, pushTypes: [] }
    const second = await put(browser, { options: silent, subscription: registration() })
    assert.equal(second.enabled, true)
    assert.equal(second.configured, true)
    assert.deepEqual(second.options, silent)
    assert.deepEqual(await recipient.get(phone), enabled)
    assert.deepEqual(await recipient.get(browser), second)
    assert.deepEqual(await recipient.get(devices + randomUUID()), first)
    assert.deepEqual(
      (await inbox()).items.find((n) => n.id === fresh.id),
      fresh,
    )
    assert.equal((await inbox()).unreadCount, after.unreadCount + 1)
    assert.deepEqual((await other.get(phone)).options, first.options)
    const off = await put(browser, { options: silent, subscription: null })
    assert.deepEqual(off, { ...second, enabled: false })
    assert.deepEqual(await recipient.get(phone), enabled)
    await coworker.request('DELETE', messages + '/' + newer.id, undefined, 204)
    await put('/notifications/' + fresh.id + '/read', undefined, 404)
    assert.equal((await inbox()).unreadCount, after.unreadCount)
    const disabled = await put(phone, { options, subscription: null })
    assert.deepEqual(disabled, { ...enabled, enabled: false })
    await put(phone, save, 200, once)
    assert.deepEqual(await recipient.get(phone), disabled)
    await put(batch, {})
    assert.equal((await inbox()).unreadCount, 0)
    assert.equal(await position(), readPosition)
  } finally {
    for (const client of [recipient, coworker, other])
      await client.request('DELETE', '/auth/sessions/current', undefined, 204)
  }
}

// Reseed the same three rows for both layout profiles after the keyboard read test.
// This helper is restricted to the disposable local sample DB by fixture().
export async function seedNotifications(origin, at) {
  await fixture(origin, (db) =>
    db.query(
      `INSERT INTO notices(tenant_id,id,member_id,kind,target_id,category,created_at)
      SELECT 'sand', 'sample-' || n.target, m.id, n.kind, n.target, n.category,
             $1::timestamptz - n.age
        FROM members m CROSS JOIN (VALUES
          ('task','questions','assigned',interval '3 minutes'),
          ('message','m5','group',interval '6 minutes'),
          ('task','notes','team',interval '9 minutes')
        ) n(kind,target,category,age)
       WHERE m.tenant_id='sand' AND m.account_id='min'
      ON CONFLICT (tenant_id,id) DO UPDATE SET read_at=NULL`,
      [at],
    ),
  )
}

// Exercise the real service worker registration and settings API. Replace only
// the browser prompt, PushManager transport and native notification UI.
export async function simulatePush(page) {
  await page.addInitScript(({ endpoint, auth, p256dh }) => {
    let permission = 'default'
    let subscription = null
    const state = { requests: 0, decision: 'granted', subscribed: false, shown: [] }
    window.testPush = state
    Object.defineProperty(Notification, 'permission', { get: () => permission })
    Notification.requestPermission = async () => {
      state.requests++
      permission = state.decision
      return permission
    }
    PushManager.prototype.getSubscription = async () => subscription
    PushManager.prototype.subscribe = async (options) => {
      if (
        permission !== 'granted' ||
        !options.userVisibleOnly ||
        options.applicationServerKey?.byteLength !== 65
      )
        throw Error('Unexpected push subscription')
      state.subscribed = true
      subscription = {
        options,
        toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
        unsubscribe: async () => {
          state.subscribed = false
          subscription = null
          return true
        },
      }
      return subscription
    }
    ServiceWorkerRegistration.prototype.showNotification = async (title, { body, silent }) => {
      state.shown.push({ title, body, silent })
    }
  }, registration())
}

export async function notificationPreferences(browser, origin, keys) {
  assert.equal(origin, testSite)
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  const dialog = page.getByRole('dialog')
  const push = dialog.getByRole('switch', { name: '이 기기 푸시 알림' })
  const types = button(/종류별 푸시 설정/, dialog)
  const category = (name) => dialog.getByRole('switch', { name, exact: true })
  const direct = category('1:1 대화')
  const group = category('그룹 대화')
  const preview = dialog.getByRole('combobox', { name: '메시지 미리보기' })
  const state = () => page.evaluate(() => window.testPush)
  const open = () => button('알림 설정').click()
  const save = () => button('저장', dialog).click()
  page.setDefaultTimeout(10000)
  try {
    await simulatePush(page)
    const session = page.waitForResponse(origin + '/v1/auth/login')
    await loginPage(page, origin, keys, 'yun')
    await button('알림').waitFor()
    const { membership } = await (await session).json()
    const key = 'mingle.preferences.v1.' + JSON.stringify(['sand', membership.membershipId]) + '.message'
    await page.evaluate((key) => localStorage.setItem(key, 'false'), key)

    // The old browser switch may adjust the initial push selection, never list visibility.
    const title = `다음 주 공동 검토 회의 준비 자료에서 확인이 꼭 필요한 질문을 정리해 주세요 ${randomUUID().slice(0, 8)}`
    const sender = api(origin)
    await sender.login('min', keys.min, 'sand')
    try {
      const room = await sender.post(
        '/rooms',
        { kind: 'direct', otherMemberIds: [membership.membershipId] },
        [200, 201],
      )
      await sender.post('/rooms/' + room.id + '/messages', {
        body: '이전 설정과 알림 목록',
        clientMessageId: randomUUID(),
      })
      await sender.post('/teams/product/tasks', { title, assigneeId: membership.membershipId })
    } finally {
      await sender.request('DELETE', '/auth/sessions/current', undefined, 204)
    }
    await page.reload()
    const list = page.waitForResponse(origin + '/v1/notifications?limit=30')
    await button('알림').click()
    const { unreadCount } = await (await list).json()
    assert.ok(unreadCount > 0)
    await expect(button('알림')).toHaveAttribute('aria-description', `안 읽음 ${unreadCount}건`)
    const panel = page.getByRole('region', { name: '알림 목록' })
    await panel.getByLabel('알림 종류').selectOption('message')
    await expect(panel.locator('.msw-notice-row[data-read="false"]').first()).toBeVisible()
    const devices = origin + '/v1/notifications/devices/*'
    const failed = { status: 503, json: { code: 'UNAVAILABLE' } }
    const wait = Promise.withResolvers()
    const unavailable = async (route) => {
      await wait.promise
      await route.fulfill(failed)
    }
    await page.route(devices, unavailable)
    try {
      await open()
      await expect(dialog.getByRole('status')).toContainText('불러오는 중')
      await expect(push).toHaveCount(0)
      assert.equal((await state()).requests, 0)
    } finally {
      wait.resolve()
    }
    const retry = button('다시 시도', dialog)
    await expect(retry).toBeVisible()
    await page.unroute(devices, unavailable)
    await retry.click()
    await expect(push).toHaveAttribute('aria-checked', 'false')
    await expect(preview).toHaveCount(0)
    await expect(types).toHaveCount(0)
    await expect(dialog.getByRole('switch')).toHaveCount(1)
    assert.equal((await state()).requests, 0)
    await push.click()
    await expect(preview).toHaveValue('hidden')
    await types.click()
    await expect(direct).toHaveAttribute('aria-checked', 'false')
    await expect(category('내 업무 배정')).toBeChecked()
    // Going back to the defaults keeps the push that was just turned on.
    await button('기본값으로', dialog).click()
    await expect(push).toHaveAttribute('aria-checked', 'true')
    await expect(direct).toBeChecked()
    await preview.selectOption('full')
    await button('취소', dialog).click()
    await expect(dialog).toHaveCount(0)
    assert.equal((await state()).subscribed, false)
    await open()
    await expect(push).toHaveAttribute('aria-checked', 'false')
    await push.click()
    await expect(preview).toHaveValue('hidden')
    await preview.selectOption('sender')
    await button('테스트 알림', dialog).click()
    await expect
      .poll(async () => (await state()).shown)
      .toEqual([{ title: '이윤서', body: '새 메시지가 도착했어요.', silent: false }])
    await preview.selectOption('full')
    await expect(dialog).toContainText('회의 자료 확인 부탁드려요.')
    await verifyWorker(page.context())
    const sound = dialog.getByRole('switch', { name: '알림음' })
    await sound.click()
    await button('테스트 알림', dialog).click()
    await expect
      .poll(async () => (await state()).shown.at(-1))
      .toEqual({
        title: '이윤서',
        body: '회의 자료 확인 부탁드려요.',
        silent: true,
      })
    await types.click()
    await expect(direct).toHaveAttribute('aria-checked', 'false')
    await direct.click()
    await group.click()
    await expect(direct).toBeChecked()
    await expect(group).toBeChecked()
    await dialog.getByRole('switch', { name: '방해 금지' }).click()
    const end = dialog.getByLabel('종료 시간')
    await end.fill('22:00')
    await save()
    // The rejected time is marked under its own field, and focus lands there to fix it.
    await expect(dialog.locator('.mg-field-error')).toHaveText(
      '종료 시간을 시작 시간과 다르게 선택해 주세요.',
    )
    await expect(end).toHaveAttribute('aria-invalid', 'true')
    await expect(end).toBeFocused()
    await end.fill('07:30')
    await expect(end).not.toHaveAttribute('aria-invalid')
    await button('토요일', dialog).click()
    await page.route(
      devices,
      (route) => (route.request().method() === 'PUT' ? route.fulfill(failed) : route.continue()),
      { times: 1 },
    )
    await save()
    await expect(dialog).toContainText(/저장하지 못|다시 시도/)
    assert.equal((await state()).subscribed, false)
    await expect(preview).toHaveValue('full')
    await expect(end).toHaveValue('07:30')
    await expect(group).toBeChecked()
    await save()
    await expect(dialog).toHaveCount(0)
    assert.equal((await state()).subscribed, true)
    await open()
    await expect(preview).toHaveValue('full')
    await expect(end).toHaveValue('07:30')
    await expect(button('토요일', dialog)).toHaveAttribute('aria-pressed', 'false')
    await expect(sound).not.toBeChecked()
    await types.click()
    await expect(direct).toBeChecked()
    await expect(group).toBeChecked()
    await push.click()
    await expect(types).toHaveCount(0)
    await expect(dialog.getByRole('switch')).toHaveCount(1)
    await expect(preview).toHaveCount(0)
    await save()
    await expect(dialog).toHaveCount(0)
    await expect.poll(async () => (await state()).subscribed).toBe(false)
    assert.equal((await state()).requests, 1)
    // A stale browser flag cannot override this device after the first save.
    await page.evaluate((key) => localStorage.setItem(key, 'false'), key)
    await page.reload()
    await button('알림').click()
    await open()
    await expect(push).toHaveAttribute('aria-checked', 'false')
    await push.click()
    await expect(preview).toHaveValue('full')
    await expect(end).toHaveValue('07:30')
    await expect(types).toHaveAttribute('aria-expanded', 'false')
    await types.click()
    await expect(direct).toBeChecked()
    await expect(group).toBeChecked()
    await button('취소', dialog).click()
    await expect(dialog).toHaveCount(0)
    await page.reload()
    await page.evaluate(() => {
      window.testPush.decision = 'denied'
    })
    await button('알림').click()
    await open()
    await push.click()
    // The page cannot ask again, so it says where to allow it. The browser may allow it meanwhile.
    const blocked = dialog.getByText('알림이 막혀 있어요. 주소창 왼쪽의 아이콘을 눌러')
    await expect(blocked).toBeVisible()
    await expect(push).toHaveAttribute('aria-checked', 'false')
    await expect(preview).toHaveCount(0)
    await expect(types).toHaveCount(0)
    await push.click()
    await expect(blocked).toBeVisible()
    await expect(push).toHaveAttribute('aria-checked', 'false')
    await page.evaluate(async () => {
      window.testPush.decision = 'default'
      await Notification.requestPermission()
      window.dispatchEvent(new Event('focus'))
    })
    await expect(blocked).toHaveCount(0)
    await button('취소', dialog).click()
    await expect(page.getByLabel('알림 종류')).toBeVisible()
    assert.equal((await state()).subscribed, false)

    // Even without browser push support the account still has its full list.
    await page.evaluate(() => Reflect.deleteProperty(window, 'Notification'))
    await open()
    await expect(dialog).toContainText('현재 브라우저는 푸시 알림을 지원하지 않습니다.')
    await expect(push).toHaveCount(0)
    await expect(types).toHaveCount(0)
    await expect(dialog.getByRole('switch')).toHaveCount(0)
    await button('취소', dialog).click()
    await expect(dialog).toHaveCount(0)
    await panel.getByLabel('알림 종류').selectOption('message')
    await expect(panel.locator('.msw-notice-row[data-read="false"]').first()).toBeVisible()

    // Opening an item always closes the list. Reopening it keeps the tab and kind.
    await panel.getByLabel('알림 종류').selectOption('task')
    // Run in one go, the checks before this leave more than the tab has room for.
    const tab = (count) => `안 읽음 ${count > 99 ? '99+' : count}`
    await button(tab(unreadCount), panel).click()
    const task = panel.locator('.msw-notification').filter({ hasText: title })
    await expect(task).toHaveAccessibleDescription('안 읽음')
    assert.ok(await task.evaluate((item) => item.scrollWidth <= item.clientWidth + 1))
    await task.click()
    await expect(dialog.getByLabel('업무 제목')).toHaveValue(title)
    await button('닫기', dialog).click()
    await expect(dialog).toHaveCount(0)
    await expect(panel).toHaveCount(0)
    await button('알림').click()
    await expect(panel.getByLabel('알림 종류')).toHaveValue('task')
    await expect(button(tab(unreadCount - 1), panel)).toHaveAttribute('aria-pressed', 'true')
    await expect(button('알림')).toHaveAttribute('aria-description', `안 읽음 ${unreadCount - 1}건`)
    await expect(task).toHaveCount(0)
    await button('전체', panel).click()
    await expect(task).toHaveAccessibleDescription('읽음')
  } finally {
    await page.close()
  }
}

/** A notification opens a new window. Nobody has used the keyboard there, so nothing is outlined as if they had. */
export async function openedByNotification(browser, origin, keys) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  const reader = api(origin)
  const sender = api(origin)
  try {
    const page = await context.newPage()
    await loginPage(page, origin, keys, 'yun')
    await page.getByRole('button', { name: '알림', exact: true }).first().waitFor()
    await page.close()
    const [{ membershipId }] = await reader.login('yun', keys.yun, 'sand')
    await sender.login('min', keys.min, 'sand')
    const room = await sender.post('/rooms', { kind: 'direct', otherMemberIds: [membershipId] }, [200, 201])
    const text = '알림으로 여는 메시지 ' + randomUUID().slice(0, 8)
    const title = '알림으로 여는 업무 ' + randomUUID().slice(0, 8)
    await sender.post('/rooms/' + room.id + '/messages', { body: text, clientMessageId: randomUUID() })
    await sender.post('/teams/product/tasks', { title, assigneeId: membershipId })
    const { items } = await reader.get('/notifications?limit=20')
    const focused = (opened) =>
      opened.evaluate(() => {
        // Without a focus of its own the page would answer with everything it shows.
        const place = document.activeElement
        const text = place.matches('[data-seq], [role="dialog"]') ? place.textContent : ''
        return { text, outlined: getComputedStyle(place).outlineStyle !== 'none' }
      })
    for (const [kind, shown] of [
      ['message', text],
      ['task', '업무 상세'],
    ]) {
      const opened = await context.newPage()
      await opened.goto(origin + '/app#notification=' + items.find((item) => item.kind === kind).id)
      // It still has the focus, for a screen reader to go on from there.
      await expect.poll(async () => (await focused(opened)).text).toContain(shown)
      assert.equal((await focused(opened)).outlined, false, kind)
      if (kind === 'task') {
        await opened.keyboard.press('Tab')
        await expect(opened.getByRole('button', { name: '닫기', exact: true })).toBeFocused()
        assert.equal((await focused(opened)).outlined, true, 'the keyboard keeps its outline')
      }
      await opened.close()
    }
  } finally {
    for (const client of [reader, sender])
      await client.request('DELETE', '/auth/sessions/current', undefined, 204).catch(() => {})
    await context.close()
  }
}

// The real registered worker handles both events. Stand in for the OS and
// the preview endpoint so this also works without an external push provider.
async function verifyWorker(context) {
  const worker = context.serviceWorkers().find((sw) => sw.url().endsWith('/notification-worker.js'))
  assert.ok(worker)
  const { shown, opened, requests } = await worker.evaluate(async () => {
    const shown = [],
      opened = [],
      requests = []
    let allowed = true
    const data = { id: 'sample-delivery', membershipId: 'sample-member' }
    const dispatch = async (type, fields) => {
      let pending
      self.dispatchEvent(
        Object.assign(new Event(type), fields, {
          waitUntil(task) {
            pending = task
          },
        }),
      )
      await pending
    }
    const push = (payload) => dispatch('push', { data: { json: () => payload } })
    const click = () => dispatch('notificationclick', { notification: { data: shown[0].data, close() {} } })
    try {
      self.fetch = async (path, options) => {
        requests.push([path, options.headers['X-Membership-Id'], options.cache])
        return Response.json(
          { title: '밍글', body: '새 메시지가 도착했어요.', notificationId: 'sample-note', sound: false },
          { status: allowed ? 200 : 404 },
        )
      }
      self.registration.showNotification = async (title, options) => shown.push({ title, ...options })
      self.clients.matchAll = async () => [
        { url: self.location.origin + '/app', postMessage: (event) => opened.push(event), focus() {} },
      ]
      await push(data)
      await click()
      allowed = false
      await push(data)
      await click()
      await push({ ...data, id: '../invalid' })
      return { shown, opened, requests }
    } finally {
      delete self.fetch
      delete self.registration.showNotification
      delete self.clients.matchAll
    }
  })
  assert.equal(shown.length, 1)
  assert.equal(shown[0].silent, true)
  assert.equal(shown[0].body, '새 메시지가 도착했어요.')
  assert.deepEqual(shown[0].data, { id: 'sample-delivery', membershipId: 'sample-member' })
  assert.deepEqual(opened, [{ type: 'mingle-open-notification', notificationId: 'sample-note' }])
  assert.deepEqual(
    requests,
    Array(4).fill(['/v1/notifications/push/sample-delivery', 'sample-member', 'no-store']),
  )
}
