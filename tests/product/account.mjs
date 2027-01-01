import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { adminUpdates } from './admin-updates.mjs'
import { catalogChecks } from './catalog.mjs'
import { loginPage, returnToTab } from './managed-login.mjs'

export async function account(browser, origin, keys) {
  const context = await browser.newContext({ viewport: { width: 1260, height: 860 } })
  let page = await context.newPage()
  const failures = []
  page.on('pageerror', (error) => failures.push(error.name))
  page.setDefaultTimeout(10_000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: typeof name === 'string' })
  let dialog = page.getByRole('dialog')
  const login = (path, alias) => loginPage(page, origin, keys, alias, path)
  try {
    const extra = []
    const record = (request) => {
      const path = new URL(request.url()).pathname
      if (['/v1/auth/memberships', '/v1/auth/sessions'].includes(path)) extra.push(path)
    }
    page.on('request', record)
    const request = page.waitForRequest(origin + '/v1/auth/login')
    await login('/login', 'yun')
    const loginRequest = await request
    expect(await loginRequest.headerValue('origin')).toBe(origin)
    expect(await loginRequest.headerValue('referer')).toBe(origin + '/')
    await expect(page.getByRole('navigation', { name: '주 메뉴' })).toBeVisible()
    page.off('request', record)
    expect(extra).toEqual([])
    await button('개인 설정').click()
    await expect(dialog.getByRole('heading', { name: '개인 설정' })).toBeVisible()
    await expect(button('관리자 시스템')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.goto(origin + '/admin')
    await expect(page.getByRole('heading', { name: '관리 권한이 필요해요' })).toBeVisible()
    await expect(button('조직 관리')).toHaveCount(0)
    await button('돌아가기').click()
    await expect(page).toHaveURL(origin + '/app')
    await page.reload()
    await expect(button(/내 프로필/)).toBeVisible()
    await expect(button('회사 전환')).toHaveCount(0)
    // A second tab inherits the same current company on opening.
    const [other] = await Promise.all([
      context.waitForEvent('page'),
      page.evaluate(() => {
        window.open('/app', '_blank')
      }),
    ])
    await expect(other.getByRole('navigation', { name: '주 메뉴' })).toBeVisible()
    await page.bringToFront()
    await button(/내 프로필/).click()
    await button('로그아웃').click()
    await button('로그아웃', dialog).click()
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
    await expect(other.getByRole('heading', { name: '로그인' })).toBeVisible()
    await expect(other.getByRole('navigation', { name: '주 메뉴' })).toHaveCount(0)
    await other.close()
    await login('/login', 'min')
    await expect(button('회사 전환')).toHaveCount(0)
    const app = page
    const opened = context.waitForEvent('page')
    await button('개인 설정').click()
    await button('관리자 시스템', dialog).click()
    page = await opened
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => failures.push(error.name))
    dialog = page.getByRole('dialog')
    await expect(app).toHaveURL(origin + '/app')
    await expect(page).toHaveURL(new URL('/admin', origin).href)
    await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()

    await button('조직 관리').click()
    await button('새 조직').click()
    const name = '연구소 ' + randomUUID().slice(0, 8)
    const type = dialog.getByRole('combobox', { name: '조직 유형' })
    await expect(type).toHaveValue('team')
    await button('만들기', dialog).click()
    await expect(dialog.getByText('조직 이름을 입력해 주세요.')).toBeVisible()
    await expect(dialog.getByLabel('조직 이름')).toBeFocused()
    await dialog.getByLabel('조직 이름').fill(name)
    await expect(dialog.getByText('조직 이름을 입력해 주세요.')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await button('계속 작성').click()
    await expect(dialog.getByLabel('조직 이름')).toHaveValue(name)
    const retrySave = async (method, label) => {
      const path = /\/v1\/admin\/teams(?:\/[^/?]+)?$/
      const keys = []
      const loseFirstResponse = async (route) => {
        if (route.request().method() !== method) return route.continue()
        keys.push(route.request().headers()['idempotency-key'])
        const response = await route.fetch()
        expect(response.ok()).toBe(true)
        if (keys.length === 1) return route.abort('failed')
        await route.fulfill({ response })
      }
      await page.route(path, loseFirstResponse)
      try {
        await button(label, dialog).click()
        await expect(button('최신 정보 보기', dialog)).toBeVisible()
        await button(label, dialog).click()
        await expect(dialog).toHaveCount(0)
        expect(keys.length === 2 && !!keys[0] && keys[0] === keys[1]).toBe(true)
      } finally {
        await page.unroute(path, loseFirstResponse)
      }
    }
    await retrySave('POST', '만들기')
    const node = page.getByRole('list', { name: '조직도' }).getByRole('button', { name: new RegExp(name) })
    await expect(node).toHaveAccessibleDescription('팀')
    await node.click()
    await button('조직 편집').click()
    await expect(type).toHaveValue('team')
    await type.selectOption('division')
    await retrySave('PATCH', '저장')
    await expect(node).toHaveAccessibleDescription('본부')
    await page.reload()
    await button('조직 관리').click()
    await expect(node).toHaveAccessibleDescription('본부')
    await node.click()
    await button('조직 편집').click()
    await expect(dialog.getByLabel('조직 이름')).toHaveValue(name)
    await expect(type).toHaveValue('division')
    await expect(dialog.getByRole('combobox', { name: '상위 조직' })).toHaveValue('')
    await button('취소', dialog).click()
    await button('보안').click()
    await expect(page.getByText('조직 등록', { exact: true }).first()).toBeVisible()

    await page.getByLabel('변경 분류').selectOption('organization')
    await button('전체 기간').click()
    await page.getByLabel('시작일', { exact: true }).fill('2032-05-01')
    await page.getByLabel('마지막 날').fill('2032-04-01')
    await button('조회').click()
    await expect(page.getByText('마지막 날은 시작일과 같거나 이후 날짜로 선택해 주세요.')).toBeVisible()
    await expect(page.getByLabel('마지막 날')).toHaveAttribute('aria-invalid', 'true')
    await page.getByLabel('시작일', { exact: true }).fill('2000-01-01')
    await page.getByLabel('마지막 날').fill('2000-01-01')
    await button('조회').click()
    await expect(page.getByText('검색 결과가 없어요')).toBeVisible()
    const historyReload = page.waitForResponse((response) => {
      const url = new URL(response.url())
      return (
        url.pathname === '/v1/admin/change-history' &&
        url.searchParams.get('category') === 'organization' &&
        url.searchParams.get('from') === '2000-01-01' &&
        url.searchParams.get('to') === '2000-01-02'
      )
    })
    await returnToTab(page)
    expect((await historyReload).ok()).toBe(true)
    await expect(page.getByLabel('변경 분류')).toHaveValue('organization')
    await button('초기화').click()
    await expect(page.getByText('조직 등록', { exact: true }).first()).toBeVisible()
    await button(/내 프로필/).click()
    await button('로그아웃').click()
    await button('로그아웃', dialog).click()
    await expect(app.getByRole('heading', { name: '로그인' })).toBeVisible()
    await app.close()
    await login('/platform', 'owner')
    await expect(page).toHaveURL(origin + '/admin')
    await button('고객사 등록').click()
    await dialog.getByLabel('고객사 이름').fill('임시 등록 확인')
    await page.keyboard.press('Escape')
    await button('계속 작성').click()
    await expect(dialog.getByLabel('고객사 이름')).toHaveValue('임시 등록 확인')
    await button('닫기', dialog).click()
    await button('나가기').click()
    await expect(dialog).toHaveCount(0)
    await button('고객사 등록').click()
    await expect(dialog.getByLabel('고객사 이름')).toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // Details open at once. Only an action asks for a reason and the operator's password.
    await button(/모래상자/).click()
    await expect(page.getByRole('heading', { name: '모래상자', level: 1 })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await button(/회사 자료 열람/).click()
    await button('열람 시작', dialog).click()
    await expect(dialog.locator('input[name=reason]')).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.locator('input[name=password]')).toHaveAttribute('aria-invalid', 'true')
    const reason = '회사별 팀 등록 결과 확인 ' + randomUUID().slice(0, 8)
    await dialog.locator('input[name=reason]').fill(reason)
    await dialog.locator('input[name=password]').fill(randomUUID())
    await button('열람 시작', dialog).click()
    await expect(dialog.getByText('플랫폼 운영자 비밀번호가 맞지 않아요. 다시 입력해 주세요.')).toBeVisible()
    await expect(dialog.locator('input[name=reason]')).toHaveValue(reason)
    await dialog.locator('input[name=password]').fill(keys.owner)
    await button('열람 시작', dialog).click()
    await expect(page.getByRole('timer')).toContainText('남은 시간')
    await expect(dialog).toHaveCount(0)
    // A slow answer for one kind of data never fills the next one.
    const members = /\/v1\/platform\/data\/members(?:\?|$)/
    const hold = Promise.withResolvers()
    await expect(page.locator('.mx-list > div').first()).toBeVisible()
    await button('업무').click()
    await expect(page.locator('.mx-list > div').first()).toBeVisible()
    await page.route(
      members,
      async (route) => {
        await hold.promise
        await route.continue().catch(() => {})
      },
      { times: 1 },
    )
    const kinds = page.getByRole('combobox', { name: '자료 종류' })
    try {
      await Promise.all([page.waitForRequest(members), button('구성원').click()])
      await expect(page.locator('.mx-list > div')).toHaveCount(0)
      await kinds.selectOption('teams')
      await expect(page.getByText(name, { exact: true })).toBeVisible()
    } finally {
      hold.resolve()
    }
    await expect(kinds).toHaveValue('teams')
    await expect(page.getByText(name, { exact: true })).toBeVisible()
    await button('나가기').click()
    await expect(page.getByRole('heading', { name: '모래상자', level: 1 })).toBeVisible()
    await expect(page.getByText(name, { exact: true })).toHaveCount(0)
    await button('운영 기록').click()
    const entry = page.locator('.ma-log-row').filter({ hasText: reason })
    // The wrong password is a refused access, and the accepted one is listed once.
    await expect(entry).toHaveCount(2)
    await button('거부').click()
    await expect(entry).toHaveCount(1)
    await button('성공').click()
    await expect(entry).toHaveCount(1)
    await entry.click()
    await expect(dialog.getByText(reason)).toBeVisible()
    await button('확인', dialog).click()
    await expect(dialog).toHaveCount(0)
    const auditReload = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/v1/platform/audit',
    )
    await returnToTab(page)
    expect((await auditReload).ok()).toBe(true)
    await expect(button('성공')).toHaveAttribute('aria-pressed', 'true')
    await button(/내 프로필/).click()
    await button('로그아웃').click()
    await button('로그아웃', dialog).click()
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
    await page.goto(origin + '/admin')
    await expect(button('로그인')).toBeVisible()
    await expect(page).toHaveURL(origin + '/login?next=admin')
    await login('/admin', 'min')
    await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()
    await button(/내 프로필/).click()
    await button('로그아웃').click()
    await button('로그아웃', dialog).click()
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
    expect(failures).toEqual([])
  } finally {
    await context.close()
  }
  await adminUpdates(browser, origin, keys)
  await catalogChecks(browser, origin, keys)
}
