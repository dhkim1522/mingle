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
    await expect(button('관리자')).toHaveCount(0)
    await page.goto(origin + '/admin')
    await expect(page.getByRole('heading', { name: '관리 권한이 필요해요' })).toBeVisible()
    await expect(button('조직·계정')).toHaveCount(0)
    await button('그룹웨어로 돌아가기').click()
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
    await button('관리자').click()
    page = await opened
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => failures.push(error.name))
    dialog = page.getByRole('dialog')
    await expect(app).toHaveURL(origin + '/app')
    await expect(page).toHaveURL(new URL('/admin', origin).href)
    await expect(page.getByRole('heading', { name: '관리 홈' })).toBeVisible()

    await button('조직·계정').click()
    await button('조직 만들기').click()
    const name = '연구소 ' + randomUUID().slice(0, 8)
    const type = dialog.getByRole('combobox', { name: '조직 유형' })
    await expect(type).toHaveValue('team')
    await button('조직 만들기', dialog).click()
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
        await expect(button('닫고 최신 정보 확인', dialog)).toBeVisible()
        await button(label, dialog).click()
        await expect(dialog).toHaveCount(0)
        expect(keys.length === 2 && !!keys[0] && keys[0] === keys[1]).toBe(true)
      } finally {
        await page.unroute(path, loseFirstResponse)
      }
    }
    await retrySave('POST', '조직 만들기')
    const node = page.getByRole('list', { name: '조직도' }).getByRole('button', { name: new RegExp(name) })
    await expect(node).toHaveAccessibleDescription('팀')
    await node.click()
    await button('조직 편집').click()
    await expect(type).toHaveValue('team')
    await type.selectOption('division')
    await retrySave('PATCH', '변경 저장')
    await expect(node).toHaveAccessibleDescription('본부')
    await page.reload()
    await button('조직·계정').click()
    await expect(node).toHaveAccessibleDescription('본부')
    await node.click()
    await button('조직 편집').click()
    await expect(dialog.getByLabel('조직 이름')).toHaveValue(name)
    await expect(type).toHaveValue('division')
    await expect(dialog.getByRole('combobox', { name: '상위 조직' })).toHaveValue('')
    await button('취소', dialog).click()
    await button('변경 이력').click()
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
    await expect(page.getByText('표시할 변경 이력이 없어요.')).toBeVisible()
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
    await button('변경 사항 버리기').click()
    await expect(dialog).toHaveCount(0)
    await button('고객사 등록').click()
    await expect(dialog.getByLabel('고객사 이름')).toHaveValue('')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: /모래상자/ }).click()
    await dialog.locator('input[name=reason]').fill('회사별 팀 등록 결과 확인')
    await dialog.locator('input[name=password]').fill(keys.owner)
    await button('운영 세션 열기', dialog).click()
    await expect(page.getByRole('timer')).toContainText('접근 종료까지')
    const settings = /\/v1\/platform\/data\/settings(?:\?|$)/
    const hold = Promise.withResolvers()
    await page.route(
      settings,
      async (route) => {
        await hold.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await Promise.all([page.waitForRequest(settings), button('수정').click()])
      await expect(button(/최고관리자 복구/)).toBeDisabled()
      await expect(button(/이용 상태 변경/)).toBeDisabled()
      await button('회사 자료').click()
      await expect(page.getByRole('heading', { name: '회사 정보' })).toBeVisible()
    } finally {
      hold.resolve()
    }
    await expect(dialog).toHaveCount(1)
    await button('닫기', dialog).click()
    await expect(dialog).toHaveCount(0)
    await button('회사 자료').click()
    await button('팀').click()
    await expect(page.getByText(name, { exact: true })).toBeVisible()
    await button('접근 종료').click()
    await expect(page.getByRole('heading', { name: '직전 회사 접근 기록' })).toBeVisible()
    await expect(page.getByText(name, { exact: true })).toHaveCount(0)
    await expect(page.getByText('접근 종료', { exact: true }).first()).toBeVisible()
    await button('실패').click()
    await expect(page.getByText('접근 종료', { exact: true })).toHaveCount(0)
    await button('성공').click()
    await expect(page.getByText('접근 종료', { exact: true }).first()).toBeVisible()
    const auditReload = page.waitForResponse((response) => {
      const url = new URL(response.url())
      return (
        url.pathname === '/v1/platform/audit' &&
        url.searchParams.has('scopeId') &&
        !url.searchParams.has('cursor')
      )
    })
    await returnToTab(page)
    expect((await auditReload).ok()).toBe(true)
    await expect(button('성공')).toHaveAttribute('aria-pressed', 'true')
    await button(/내 프로필/).click()
    await button('운영 종료').click()
    await button('운영 종료', dialog).click()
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
