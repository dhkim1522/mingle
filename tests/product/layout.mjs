// Disposable test DB in CI. Direct local runs can target the seeded development server.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { appearanceIssues, recordMenuCoverage } from './appearance.mjs'
import { fixDisplayTime } from './visual-fixture.mjs'
import { address, localDirectory, testSite } from './managed-login.mjs'
import { PNG } from 'pngjs'
import { checkLanding } from './landing.mjs'

import { developmentPort, workspace } from '../../scripts/local-runtime.mjs'

const logoFixture = (() => {
  const image = new PNG({ width: 96, height: 48 })
  for (let i = 0; i < 96 * 48; i++) image.data.set([124, 92, 255, 255], i * 4)
  return PNG.sync.write(image)
})()

const instance = process.env.MINGLE_INSTANCE ?? 'dev'
assert.ok(instance === 'test' || instance === 'dev', 'Layout checks require local sample data')
const origin = instance === 'test' ? testSite : 'http://127.0.0.1:' + developmentPort()
if (instance === 'dev' && process.env.MINGLE_DEV_PORT) {
  const response = await fetch(origin + '/health/ready')
  assert.equal(response.headers.get('x-mingle-workspace'), workspace, '다른 작업 폴더의 앱입니다.')
}
const visual = process.env.MINGLE_VISUAL === '1'
if (visual) assert.equal(instance, 'test')
const base = process.env.MINGLE_LAYOUT_DIR
if (base) mkdirSync(base, { recursive: true })
const keys = JSON.parse(readFileSync(localDirectory(instance) + '/accounts.json', 'utf8'))
const data = []
const problems = []
const stableTabs = new Map([
  ['정책 종류', { rules: '근무 정책', 'leave-policy': '휴가 정책', 'approval-policy': '결재 정책' }],
  ['구성원별 인사 메뉴', { hr: '인사 정보', contracts: '계약 문서', ledger: '휴가 원장' }],
  [
    '결재함',
    {
      approvals: '결재 대기',
      sent: '내 기안',
      draft: '임시 저장',
      history: '처리 내역',
      reference: '참조·열람',
      delegation: '위임 관리',
    },
  ],
  ['근태·휴가 메뉴', { attendance: '내 근태', leave: '내 휴가' }],
])
const browser = await chromium.launch()
async function review(owner, large) {
  const tabPositions = new Map()
  const menuCoverage = new Map()
  const profile = large ? 'dark-large' : 'default'
  const directory = base && (large ? `${base}/dark-large` : base)
  if (directory) mkdirSync(directory, { recursive: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    timezoneId: 'Asia/Seoul',
    ...(visual && { reducedMotion: 'reduce' }),
    locale: 'ko-KR',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => problems.push([profile, 'pageerror', page.viewportSize().width, e.name]))
  const alias = owner ? 'owner' : 'min'
  const dialog = page.getByRole('dialog')
  const btn = (name, root = page) =>
    root.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name, root) => btn(name, root).click()
  const wait = (ms) => page.waitForTimeout(ms)
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: w < 380 ? 700 : w < 800 ? 844 : w < 1300 ? 768 : 900 })
    if (visual) await page.mouse.move(1, 1)
    await page.evaluate(() => document.fonts.ready)
    await wait(75)
  }
  async function inspect(id) {
    const html = page.locator('html')
    if (!['login', 'login-return', 'landing', 'no-access'].includes(id)) {
      await expect(html).toHaveAttribute('data-mode', large ? 'dark' : 'light')
      await expect(html).toHaveAttribute('data-text-size', large ? 'large' : 'normal')
    }
    if (id === 'login' || id === 'login-return') {
      await expect(page.getByRole('link', { name: '서비스 소개' })).toHaveCount(0)
      await expect(page.getByText(/아이디나 비밀번호를 잊었다면/)).toHaveCount(0)
      await expect(page.getByPlaceholder('비밀번호 입력')).toBeVisible()
    }
    if (id === 'ops') {
      await expect(page.getByRole('button', { name: /달빛정원/ }).first()).toBeVisible()
      await expect(page.getByText('고객사 선택', { exact: true })).toHaveCount(0)
      await expect(page.getByText(/접근 사유와 조회·변경 내역/)).toBeVisible()
    }
    if (id === 'new-room') await expect(dialog.getByRole('radio').first()).toBeVisible()
    if (id === 'task') {
      await expect(dialog.getByText(/공개 대상.*구성원 \d+명/)).toBeVisible()
      await expect(dialog.getByRole('combobox', { name: '공개할 팀' })).toHaveCount(0)
    }
    await wait(165)
    for (const w of [1440, 1024, 820, 390, 320]) {
      await width(w)
      if (w === 1440) await recordMenuCoverage(page, menuCoverage)
      if (id === 'start') {
        await expect(page.locator('.msw-brand')).toHaveCount(1)
        await expect(page.locator('.msw-mobile-bar [aria-label="메뉴 열기"]')).toHaveCount(0)
        if (w < 701) await expect(btn('더보기')).toBeVisible()
      }
      if ((id === 'company-calendar' && w > 900) || id === 'company-calendar-filter') {
        const panel = page.locator('.msw-cal-filters:visible').last()
        await expect(panel.getByRole('group', { name: '조직 캘린더' })).toBeVisible()
        await expect(panel.locator('.mg-check-dot')).toHaveCount(3)
        const edges = await panel
          .locator('.mg-check-item input')
          .evaluateAll((checks) => checks.map((check) => check.getBoundingClientRect().right))
        assert.ok(edges.length >= 4 && Math.max(...edges) - Math.min(...edges) < 1, '체크박스 오른쪽 정렬')
      }
      if (id === 'team' || id === 'team-edit') {
        await expect(dialog.getByLabel('조직 유형')).toHaveValue('team')
        await expect(dialog.getByLabel('상위 조직')).toBeVisible()
      }
      if (id === 'task' || id === 'detail') {
        await expect(btn(id === 'task' ? '업무 만들기' : '변경 저장', dialog)).toBeInViewport({ ratio: 0.99 })
        if (w <= 700) {
          const notice = dialog.getByText(/공개 대상.*구성원 \d+명/)
          await expect(notice).toBeInViewport({ ratio: 0.99 })
          assert.ok((await notice.boundingBox()).y < (await dialog.locator('#msw-title').boundingBox()).y)
        }
      }
      if (id === 'attendance') await expect(btn('출근 기록하기')).toBeInViewport({ ratio: 0.99 })
      if (id === 'message-reply') {
        const latest = page.locator('.msw-latest')
        if (await latest.isVisible()) {
          const list = await page.locator('.msw-history').boundingBox()
          assert.ok(list.y + list.height <= (await latest.boundingBox()).y, '최근 메시지가 본문을 가립니다')
        }
      }
      if (id === 'theme-logo') {
        const logo = page.locator(w < 701 ? '.mg-management-brand' : '.mg-management-scope')
        await expect(logo.getByRole('img', { name: /로고$/ })).toBeVisible()
        const box = await logo.locator('.mg-company-logo').boundingBox()
        assert.equal(Math.round(box.width), w < 701 ? 24 : 28)
      }
      if (id === 'changes' && w < 701) {
        await expect(page.locator('.mg-management-toggle')).toHaveAttribute('data-current', 'true')
        await expect(btn('개인 설정')).toHaveText('개인 설정')
      }
      if (w === (large ? 390 : 1440)) {
        const rules = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        for (const v of rules.violations) problems.push([profile, id, w, v.id, v.nodes[0].target])
      }
      const result = await page.evaluate(() => {
        const root = document.querySelector('dialog[open],[role="dialog"]') || document.body
        const clipped = [],
          tiny = [],
          escaped = []
        for (const node of root.querySelectorAll('*')) {
          if (
            !(node instanceof HTMLElement) ||
            !node.clientWidth ||
            !node.clientHeight ||
            !node.innerText ||
            node.closest('option,svg,.sr-only,.msw-sr,.mg-sr-only') ||
            ['SELECT', 'TEXTAREA', 'INPUT'].includes(node.tagName)
          )
            continue
          const rect = node.getBoundingClientRect(),
            style = getComputedStyle(node)
          const name = node.tagName + '.' + (node.className || '').slice(0, 28)
          if (style.overflowX === 'visible' && node.scrollWidth > node.clientWidth + 3)
            escaped.push([name, node.scrollWidth - node.clientWidth])
          if (
            /hidden|clip/.test(style.overflowX) &&
            style.textOverflow !== 'ellipsis' &&
            node.scrollWidth > node.clientWidth + 3 &&
            rect.width > 3
          )
            clipped.push([name, node.scrollWidth - node.clientWidth])
          if (
            parseFloat(style.fontSize) < 12 &&
            [...node.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
          )
            tiny.push(name)
        }
        return {
          over: document.documentElement.scrollWidth - innerWidth,
          clipped: [...new Set(clipped.map((c) => c.join('/')))],
          escaped: [...new Set(escaped.map((c) => c.join('/')))],
          tiny: [...new Set(tiny)],
        }
      })
      if (['members', 'org', 'permissions', 'catalog', 'groups'].includes(id)) {
        const tabs = page.getByRole('group', { name: '구성원 보기', exact: true })
        await expect(tabs.getByRole('button')).toHaveText(
          w <= 700
            ? ['구성원', '조직', '권한', '목록', '그룹']
            : ['전체 구성원', '조직', '권한', '직책·직급·유형', '그룹'],
        )
        assert.ok(
          await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          '조직·계정 탭 가로 넘침 ' + w,
        )
        const top = Math.round((await tabs.boundingBox()).y)
        const key = 'members-' + w
        if (!tabPositions.has(key)) tabPositions.set(key, top)
        else assert.ok(Math.abs(top - tabPositions.get(key)) <= 1, '조직·계정 탭 위치 ' + id + ' ' + w)
      }
      const styles = await page.evaluate(appearanceIssues, id === 'landing')
      if (styles.length) problems.push([profile, id, w, ...styles])
      for (const [group, states] of stableTabs) {
        if (!Object.hasOwn(states, id)) continue
        const tabs = page.getByRole('group', { name: group, exact: true })
        await expect(tabs).toHaveClass(/\bmg-tabs\b/)
        if (w === 1440) await expect(tabs.getByRole('button')).toHaveText(Object.values(states))
        await expect(tabs.getByRole('button', { pressed: true })).toHaveText(states[id])
        const box = await tabs.boundingBox()
        assert.ok(box, group)
        const key = group + '-' + w
        const position = [box.x, box.y, box.height].map(Math.round)
        const initial = tabPositions.get(key)
        if (!initial) tabPositions.set(key, position)
        else if (position.some((value, i) => Math.abs(value - initial[i]) > 1))
          problems.push([profile, id, w, 'tab movement', initial, position])
      }
      data.push({ profile, id, w, styles, ...result })

      if (result.over || result.clipped.length || result.escaped.length || result.tiny.length)
        problems.push([profile, id, w, result])
      const duplicate = visual && large && ['login', 'login-return', 'landing', 'no-access'].includes(id)
      if (directory && [1440, 390, 320].includes(w) && !duplicate) {
        await page.screenshot({ path: `${directory}/${id}-${w}.png`, animations: 'disabled', caret: 'hide' })
      }
    }
    await width(1440)
    console.log('checked', profile, id)
  }
  async function item(key, name, modal = false) {
    if (name) await click(name)
    if (modal) await dialog.first().waitFor()
    await inspect(key)
    if (modal) {
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
  }
  try {
    if (visual) await fixDisplayTime(page, origin)
    if (owner) {
      await page.goto(origin + '/platform')
    } else {
      await page.goto(origin + '/')
      await inspect('landing')
      await checkLanding(page, large ? 390 : 1440)
      await width(1440)
      await page.goto(origin + '/login')
    }
    await btn('로그인').waitFor()
    // Compare settled screens with deterministic glyph coverage for the seeded
    // messages and documents. The separate rendering job measures cold paints.
    if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
    assert.equal(new URL(page.url()).origin, origin)
    if (!owner) {
      await expect(btn('다른 계정으로 로그인')).toHaveCount(0)
      await inspect('login')
    }
    await expect(page.getByText('시범 환경', { exact: false })).toHaveCount(0)
    const loginId = page.locator('[name=email]')
    await expect(loginId).toHaveAttribute('type', 'text')
    await loginId.fill(owner && !large ? alias : address(alias))
    await page.locator('[name=password]').fill(keys[alias])
    await click('로그인')
    await btn(owner ? '고객사 등록' : '새 대화').waitFor()
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light')
    if (large) {
      if (owner) await click(/내 프로필/)
      await click('개인 설정')
      await click('다크', dialog)
      await dialog.getByRole('switch', { name: '본문 글자 크게' }).click()
      if (!owner) {
        await click('대화와 업무', dialog)
        await dialog.getByRole('switch', { name: '업무 카드 간격 좁게' }).click()
      }
      await click('저장', dialog)
      await expect(dialog).toHaveCount(0)
      if (!owner) await expect(page.locator('html')).toHaveAttribute('data-cards', 'compact')
    }
    if (owner) {
      await item('ops')
      await click('고객사 등록')
      await dialog.waitFor()
      await inspect('create-company')
      await click('다음', dialog)
      await expect(dialog.locator('[name=slug]')).toHaveAttribute('aria-invalid', 'true')
      await inspect('invalid')
      for (const [name, value] of Object.entries({
        name: '모아컴퍼니',
        slug: 'moa',
        displayName: '김지우',
        username: 'jiwoo',
      })) {
        await dialog.locator('[name=' + name + ']').fill(value)
      }
      await click('다음', dialog)
      await expect(dialog.locator('[name=reason]')).toBeVisible()
      await inspect('review')
      await click('이전', dialog)
      await expect(dialog.locator('[name=slug]')).toHaveValue('moa')
      await page.keyboard.press('Escape')
      await click('변경 사항 버리기')
      await expect(dialog).toHaveCount(0)
      await item('events', '운영 기록')
      await page.locator('.ma-log-row').first().click()
      await expect(dialog).toHaveAccessibleName('운영 기록 상세')
      await item('event-log', undefined, true)
      await click(/내 프로필/)
      await item('ops-settings', '개인 설정', true)
    } else {
      await item('start')
      await item('new-room', '새 대화', true)
      await item('chat', /신규 서비스 출시 준비/)
      const history = page.locator('.msw-history')
      const latest = page.locator('.msw-latest')
      const distance = () => history.evaluate((box) => box.scrollHeight - box.clientHeight - box.scrollTop)
      await width(390)
      if (await latest.isVisible()) await latest.click()
      await expect.poll(distance).toBeLessThanOrEqual(1)
      await width(320)
      await expect.poll(distance).toBeLessThanOrEqual(1)
      await expect(latest).toBeHidden()
      if (large) {
        await history.evaluate((box) => {
          box.scrollTop = 0
        })
        await expect(latest).toBeVisible()
        await width(390)
        await expect(latest).toBeVisible()
        await latest.click()
        await expect.poll(distance).toBeLessThanOrEqual(1)
      }
      await width(390)
      await page.goBack()
      await expect(btn('새 대화')).toBeVisible()
      await page.goForward()
      await expect(btn('대화 목록')).toBeVisible()
      await click('대화 목록')
      const keyword = page.getByLabel('대화방·메시지 검색')
      await keyword.fill('확인 메일')
      const hit = page
        .getByRole('region', { name: '메시지 검색 결과' })
        .getByRole('button')
        .filter({ hasText: '확인 메일' })
        .first()
      await hit.waitFor()
      await inspect('message-search')
      await width(390)
      await hit.click()
      const source = page.locator('[data-source=true]').filter({ hasText: '확인 메일' })
      await expect(source).toBeFocused()
      await click('메시지 메뉴', source)
      await page.getByRole('menuitem', { name: '답장' }).click()
      await btn('답장 취소').waitFor()
      await inspect('message-reply')
      await click('답장 취소')
      // Cancelling a reply returns focus to the composer on the next frame.
      // Clearing search before then can send the Delete key to the composer.
      await expect(page.getByLabel('메시지 보내기')).toBeFocused()
      await keyword.fill('')
      await expect(keyword).toHaveValue('')
      await item('unread', '안 읽음')
      await item('board', '업무')
      await width(390)
      await click('업무 검색')
      const taskSearch = page.getByLabel('업무 제목 또는 설명 검색')
      await expect(taskSearch).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(taskSearch).toBeHidden()
      await width(1440)
      await item('task', '새 업무', true)
      await item('project', '새 프로젝트', true)
      await item('detail', /자주 묻는 질문/, true)
      await item('calendar', '캘린더')
      await page.setViewportSize({ width: 375, height: 667 })
      await page.locator('.msw-grid [data-faded="false"] .msw-pick-day').nth(3).click()
      await expect(page.locator('.msw-agenda > :nth-child(2)')).toBeInViewport({ ratio: 0.99 })
      await click('오늘')
      await width(1440)
      await item('event', '새 일정', true)
      await item('company-calendar', '일정')
      await expect(page.getByRole('checkbox', { name: '외근·미팅' })).toBeChecked()
      await click('일정 등록')
      await expect(dialog.getByRole('checkbox', { name: '제품팀' })).toBeVisible()
      await item('company-event', null, true)
      await width(390)
      await click('일정 등록')
      await expect(page.getByRole('dialog', { name: '일정 공개 대상' })).toBeVisible()
      await inspect('company-audience')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await width(390)
      await click(/^캘린더 선택/)
      await dialog.first().waitFor()
      await inspect('company-calendar-filter')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await width(1440)
      await item('contacts', '주소록')
      await width(390)
      const branch = page.locator('.mg-org-expand').first()
      await branch.click()
      await expect(branch).toHaveAttribute('aria-expanded', 'false')
      await branch.press('Enter')
      await expect(branch).toHaveAttribute('aria-expanded', 'true')
      await width(1440)
      await click(/신제품 TF/)
      await inspect('contacts-group')
      await item('group-room', '그룹 대화', true)
      await item('profile', /이윤서/, true)
      await click(/내 프로필/)
      await click('내 상태', dialog)
      await dialog.getByRole('heading', { name: '내 상태' }).waitFor()
      await expect(dialog.getByRole('radio', { name: /바쁨/ })).toBeVisible()
      await expect(dialog.getByRole('radio')).toHaveCount(3)
      await item('my-status', null, true)
      await item('inbox', '알림')
      await click('결재')
      await expect(page.getByText('문서가 없습니다', { exact: true })).toBeVisible()
      await inspect('approvals')
      await item('compose', '새 기안', true)
      for (const [key, n] of [
        ['sent', '내 기안'],
        ['draft', '임시 저장'],
        ['history', '처리 내역'],
        ['reference', '참조·열람'],
        ['delegation', '위임 관리'],
      ])
        await item(key, n)
      await item('delegate', '위임 등록', true)
      await item('attendance', '근태·휴가')
      await click('내 휴가')
      const leaveTabs = page.getByRole('group', { name: '휴가 신청 분류' })
      await expect(leaveTabs).toBeVisible()
      await inspect('leave')
      for (const name of ['진행 중', '완료', '전체']) {
        await click(name, leaveTabs)
        await expect(btn(name, leaveTabs)).toHaveAttribute('aria-pressed', 'true')
      }
      await item('request', '휴가 신청', true)
      await click(/내 프로필/)
      await click('내 계정', dialog)
      await expect(dialog.getByRole('heading', { name: '내 계정' })).toBeVisible()
      await inspect('account')
      await click(/^비밀번호 변경/, dialog)
      await expect(dialog).toHaveAccessibleName('비밀번호 변경')
      await item('password', undefined, true)
      await click('개인 설정')
      await dialog.waitFor()
      await inspect('settings')
      await click('대화와 업무', dialog)
      await inspect('settings-work')
      await click('알림', dialog)
      await inspect('alerts')
      await click('취소', dialog)
      await expect(dialog).toHaveCount(0)
      await item('hr', '인사 관리')
      await item('register', '인사 기록 등록', true)
      await item('contracts', '계약 문서')
      await item('ledger', '휴가 원장')
      await item('correction', '근태 정정')
      await page.goto(origin + '/admin')
      await btn('계정 발급').waitFor()
      await item('home')
      await item('members-suspended', /^이용 정지/)
      await item('members', '조직·계정')
      await item('org', '조직')
      await page
        .locator('.ma-tree')
        .getByRole('button', { name: /제품팀/ })
        .click()
      await item('team-edit', '조직 편집', true)
      await click('전체 구성원')
      await item('permissions', '권한')
      await item('catalog', '직책·직급·유형')
      await item('catalog-edit', '목록 변경', true)
      await item('groups', '그룹')
      await item('group-edit', '구성원 편집', true)
      await item('group-create', '그룹 만들기', true)
      await item('group-delete', '삭제', true)
      await click('전체 구성원')
      for (const [key, n] of [
        ['roles', '역할 관리'],
        ['manage', '계정 관리'],
        ['team', '조직 만들기'],
        ['issue', '계정 발급'],
        ['import', '일괄 발급'],
      ])
        await item(key, n, true)
      await item('domain', '회사 도메인')
      await item('theme', '테마·시간대')
      await item('edit-theme', '테마·시간대 변경', true)
      await item('rules', '정책 설정')
      await item('leave-policy', '휴가 정책')
      await item('approval-policy', '결재 정책')
      await item('versions', '발행 이력', true)
      await item('changes', '변경 이력')
      if (!visual) {
        // A set logo must keep the brand row and the card stable at every width.
        // Removed again so later screens and the image baselines stay unchanged.
        await click('테마·시간대')
        const card = page.locator('.ma-logo')
        await card.locator('input[type=file]').setInputFiles({
          name: 'logo.png',
          mimeType: 'image/png',
          buffer: logoFixture,
        })
        await expect(dialog).toHaveAccessibleName('회사 로고 확인')
        await inspect('logo-check')
        await click('로고 등록', dialog)
        await expect(card.getByRole('img', { name: /로고$/ })).toBeVisible()
        await inspect('theme-logo')
        await click('삭제', card)
        await expect(dialog).toHaveAccessibleName('회사 로고를 삭제할까요?')
        await inspect('logo-remove')
        await click('삭제', dialog)
        await expect(btn('로고 등록', card)).toBeVisible()
      }
    }

    if (!owner) {
      // Read-only preview data keeps the regular two-team directory unchanged.
      const directory = /\/v1\/teams(?:\?.*)?$/
      await page.route(directory, async (route) => {
        const response = await route.fetch()
        const result = await response.json()
        const extra = ['경영지원본부', '인사팀', '재무팀', '고객성공팀', '구매팀', '법무팀'].map(
          (name, i) => ({
            ...result.items[0],
            id: 'preview-' + i,
            name,
            organizationType: i ? 'team' : 'division',
            parentId: i === 1 || i === 2 ? 'preview-0' : null,
          }),
        )
        await route.fulfill({ response, json: { ...result, items: [...extra, ...result.items] } })
      })
      await page.goto(origin + '/app')
      await click('일정')
      await width(390)
      await click('일정 등록')
      for (const name of ['경영지원본부', '고객성공팀', '구매팀', '법무팀'])
        await dialog.getByRole('checkbox', { name, exact: true }).check()
      await expect(dialog.locator('.msw-audience-note strong')).toHaveText('경영지원본부 전체 외 3개')
      await inspect('audience-summary')
      await click('전체 보기', dialog)
      await expect(btn('접기', dialog)).toHaveAttribute('aria-expanded', 'true')
      await inspect('audience-expanded')
      await width(390)
      await click('선택 적용', dialog)
      await expect(dialog.locator('.msw-public-summary strong')).toHaveText('경영지원본부 전체 외 3개')
      await inspect('audience-applied')
      await click('전체 보기', dialog.locator('.msw-public-summary'))
      await inspect('audience-applied-expanded')
      await page.keyboard.press('Escape')
      await click('변경 사항 버리기')
      await page.unroute(directory)
      await page.goto(origin + '/admin')
      await btn('계정 발급').waitFor()
    }

    for (const name of owner ? ['관리자 시스템'] : ['주 메뉴', '관리자 시스템']) {
      const seen = menuCoverage.get(name)
      assert.ok(seen?.size, `Missing navigation: ${name}`)
      for (const [label, visited] of seen) {
        if (!visited) problems.push([profile, name, 1440, 'Add a screen check for this menu', label])
      }
    }
    const out = owner ? '운영 종료' : '로그아웃'
    await click(/내 프로필/)
    await click(out)
    await click(out, dialog)
    await btn('로그인').waitFor()
    if (!owner) {
      await page.goto(origin + '/admin')
      await expect(loginId).toHaveValue('')
      await expect(loginId).toHaveAccessibleDescription('@sand.mingle.test')
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await inspect('login-return')
      await click('다른 계정으로 로그인')
      await expect(loginId).toBeFocused()
      await expect(loginId).toHaveAccessibleDescription('')
      await loginId.fill(address('yun'))
      await page.locator('[name=password]').fill(keys.yun)
      await click('로그인')
      await btn('그룹웨어로 돌아가기').waitFor()
      await inspect('no-access')
    }
  } finally {
    await context.close()
  }
}
try {
  for (const large of [false, true]) {
    await Promise.all([review(true, large), review(false, large)])
  }
  for (const profile of ['default', 'dark-large']) {
    const screens = new Set(data.filter((entry) => entry.profile === profile).map((entry) => entry.id))
    assert.ok(screens.size >= 64, `${profile}: only ${screens.size} screen states checked`)
  }
  if (base) writeFileSync(`${base}/report.json`, JSON.stringify({ data, problems }, null, 2))
  for (const [profile, screen, width, ...result] of problems)
    console.error('UI regression:', profile, screen, width, JSON.stringify(result))
  assert.equal(problems.length, 0, 'See UI regression details above')
  console.log('PASS', data.length, 'viewport checks,', data.length / 5, 'desktop/mobile accessibility scans')
} finally {
  await browser.close()
}
