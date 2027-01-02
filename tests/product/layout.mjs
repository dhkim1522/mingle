// Disposable test DB in CI. Direct local runs can target the seeded development server.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium, expect } from '@playwright/test'
import { PNG } from 'pngjs'
import { developmentPort, workspace } from '../../scripts/local-runtime.mjs'
import { appearanceIssues, frameIssues, recordMenuCoverage } from './appearance.mjs'
import { approvalFormEditor } from './approval-editor.mjs'
import { approvalFormLayout } from './approval-forms.mjs'
import { autoClockOutLayout } from './auto-clock-out.mjs'
import { fieldsHold } from './field-alignment.mjs'
import { formOwnerLayout } from './form-owner.mjs'
import { homeLayout, press, seoulDay } from './home.mjs'
import { checkLanding } from './landing.mjs'
import { clearMails, seedMails } from './mail-box.mjs'
import { pickFilter } from './list-filter.mjs'
import { address, appCode, fixture, forgetOperator, localDirectory, testSite } from './managed-login.mjs'
import { menuOrderLayout } from './menu-order.mjs'
import { missedShiftsLayout } from './missed-shifts.mjs'
import { seedNotifications, simulatePush } from './notifications.mjs'
import { overtimeLayout } from './overtime.mjs'
import { choosePeople, fillWhen, leaveForm, peopleField, peopleList } from './people.mjs'
import { fixDisplayTime, visualInstant } from './visual-fixture.mjs'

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
  ['회사 설정 메뉴', { theme: '회사 정보', holidays: '휴일' }],
  ['근태 설정 메뉴', { rules: '근무 시간', 'leave-policy': '휴가', 'attendance-check': '출퇴근 제한' }],
  ['결재 설정 메뉴', { 'approval-policy': '결재선', 'approval-forms': '결재 양식' }],
  ['인사 관리 메뉴', { hr: '구성원', worklog: '근무 조회', correction: '근태 정정' }],
  ['구성원별 인사 메뉴', { hr: '인사 정보', contracts: '계약 문서', ledger: '휴가 원장' }],
  [
    '결재함',
    {
      approvals: '결재 대기',
      sent: '내 기안',
      history: '처리 내역',
      reference: '참조',
    },
  ],
  ['근태 메뉴', { attendance: '내 근무', leave: '내 휴가' }],
])
// CI runs each profile on its own runner and database. Unset runs both in order.
const only = process.env.MINGLE_LAYOUT_PROFILE
assert.ok(!only || ['default', 'dark-large'].includes(only), 'MINGLE_LAYOUT_PROFILE: default | dark-large')
const profiles = ['default', 'dark-large'].filter((profile) => !only || profile === only)
const routeDraft = '결재선 배치 확인'
const browser = await chromium.launch()
// The Windows app is stood in for by its two update commands: the first install fails, the retry succeeds.
// Like version 0.1.1, it refuses the commands for notifications.
async function updateNotice(context) {
  const page = await context.newPage()
  await page.addInitScript(() => {
    window.calls = []
    window.__TAURI_INTERNALS__ = {
      invoke: async (command) => {
        if (!command.endsWith('_update')) throw new Error('not allowed')
        window.calls.push(command)
        if (command === 'check_update') return true
        if (window.calls.length < 3) throw new Error('offline')
      },
    }
  })
  await page.goto(origin + '/app')
  const shown = page.locator('.mg-toast')
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(shown).toHaveText('새 버전이 있어요.업데이트')
    await expect(shown).toBeInViewport()
  }
  // Longer than a notice with a button normally stays.
  await page.waitForTimeout(6500)
  await shown.getByRole('button', { name: '업데이트' }).click()
  await expect(shown).toHaveText('업데이트하지 못했어요.다시 시도')
  await shown.getByRole('button', { name: '다시 시도' }).click()
  await expect(shown).toHaveCount(0)
  assert.deepEqual(await page.evaluate(() => window.calls), [
    'check_update',
    'install_update',
    'install_update',
  ])
  await page.close()
}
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
  const sampleNotifications = !owner && instance === 'test'
  const panel = page.getByRole('region', { name: '알림 목록' })
  const alias = owner ? 'owner' : 'min'
  const dialog = page.getByRole('dialog')
  const btn = (name, root = page) =>
    root.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name, root) => btn(name, root).click()
  const nextPaint = () =>
    page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: w < 380 ? 700 : w < 800 ? 844 : w < 1300 ? 768 : 900 })
    if (visual) await page.mouse.move(1, 1)
    await page.evaluate(() => document.fonts.ready)
    if (visual) await nextPaint()
    else await page.waitForTimeout(75)
  }
  async function inspect(id, capture = true) {
    const html = page.locator('html')
    if (
      !['login', 'login-return', 'landing', 'no-access', 'operator-enroll', 'operator-codes'].includes(id)
    ) {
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
      await expect(page.locator('main .mg-notice')).toHaveCount(0)
    }
    if (id === 'new-room') {
      await expect(dialog.getByRole('radio')).toHaveCount(0)
      await expect(btn('대화 시작', dialog)).toBeDisabled()
    }
    if (id === 'new-room-group') await expect(dialog.getByLabel('대화방 이름')).toBeVisible()
    // 업무 목록을 받기 전이나 받지 못한 화면을 보드로 잘못 검사하지 않는다.
    if (id === 'board') await expect(page.locator('.msw-board')).toBeVisible()
    if (['task', 'task-more', 'from-chat', 'from-chat-more'].includes(id)) {
      await expect(dialog.locator('#msw-task-more')).toBeVisible({ visible: id.endsWith('-more') })
      await expect(dialog.getByText(/구성원 \d+명에게 공개/)).toBeVisible()
      await expect(dialog.getByRole('combobox', { name: '공개할 팀' })).toHaveCount(
        id.startsWith('from-chat') ? 1 : 0,
      )
    }
    if (visual) await nextPaint()
    else await page.waitForTimeout(165)
    for (const w of [1440, 1024, 820, 390, 320]) {
      await width(w)
      if (w === 1440) await recordMenuCoverage(page, menuCoverage)
      if (id === 'home') {
        // Four equal cards share one row on PC and two rows on narrow screens.
        const cards = page.locator('.mx-metrics > button')
        await expect(cards).toHaveCount(4)
        const rows = await cards.evaluateAll((all) => new Set(all.map((x) => x.offsetTop)).size)
        assert.equal(rows, w > 1030 ? 1 : 2)
      }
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
      if (id.startsWith('inbox')) {
        await expect(panel).toBeVisible()
        const bounds = await panel.boundingBox()
        assert.equal(Math.round(bounds.width), w <= 700 ? w : 360)
        await expect(btn('알림 닫기', panel)).toBeInViewport()
        if (sampleNotifications) {
          const unread = id.startsWith('inbox-unread')
          const count = id.endsWith('-read') ? 2 : 3
          await expect(btn('알림')).toHaveAttribute('aria-description', `안 읽음 ${count}건`)
          const badge = page.locator(
            w <= 700 ? '.msw-mobile-bar .msw-count' : '.msw-rail > .msw-bell .msw-count',
          )
          await expect(badge).toBeVisible()
          await expect(badge).toHaveAttribute('data-count', String(count))
          await expect(btn(`안 읽음 ${count}`, panel)).toHaveAttribute('aria-pressed', String(unread))
          await expect(btn('전체', panel)).toHaveAttribute('aria-pressed', String(!unread))
          await expect(panel.locator('.msw-read')).toHaveCount(count)
          await expect(panel.locator('.msw-notification')).toHaveCount(unread ? count : 3)
        }
        if (w === 1440) {
          const rail = page.getByRole('navigation', { name: '주 메뉴' })
          await expect(rail.getByRole('button').nth(4)).toHaveAccessibleName('일정')
          await expect(rail.getByRole('button').nth(9)).toHaveAccessibleName('알림')
          await expect(rail.getByRole('button')).toHaveCount(12)
          await expect(btn('새 기안')).toBeVisible()
        }
        if (w <= 700) {
          await expect(page.locator('.msw-mobile-bar').getByRole('button', { name: '알림' })).toBeVisible()
          await expect(btn('새 기안')).toBeHidden()
        }
      }
      if (/^(task|from-chat)/.test(id) || id === 'detail') {
        const save = id === 'detail' ? '저장' : id.startsWith('task') ? '만들기' : '팀에 공유'
        await expect(btn(save, dialog)).toBeInViewport({ ratio: 0.99 })
        // The short form fits without scrolling, and each pair keeps one line.
        if (id === 'task' && w >= 390 && !large)
          await expect(btn('상세 설정', dialog)).toBeInViewport({ ratio: 0.99 })
        if (id !== 'detail' && w >= 390) {
          const rows = await dialog
            .locator('.msw-pair:visible')
            .evaluateAll((all) => all.map((row) => new Set([...row.children].map((x) => x.offsetTop)).size))
          assert.deepEqual(rows, id.endsWith('-more') ? [1, 1] : [1])
        }
        if (id === 'detail' && w <= 700) {
          const notice = dialog.getByText(/구성원 \d+명에게 공개/)
          await expect(notice).toBeInViewport({ ratio: 0.99 })
          assert.ok((await notice.boundingBox()).y < (await dialog.locator('#msw-title').boundingBox()).y)
        }
      }
      if (id === 'today-missed') {
        // New mail sits under today's schedule and never stretches a card; on a phone it comes last.
        const [todo, events, mail] = await Promise.all(
          ['할 일', '오늘 일정', '새 메일'].map((name) => page.getByRole('region', { name }).boundingBox()),
        )
        assert.equal(Math.round(mail.x), Math.round(events.x))
        assert.equal(Math.round(mail.y - events.y - events.height), w <= 700 ? 14 : 20)
        // A 1440px window enlarged to 200% still has the rail, so the cards need the whole width.
        assert.equal(todo.x < events.x, w > 900)
        const lines = await page
          .locator('.home h2:visible')
          .evaluateAll((all) => all.map((h) => h.clientHeight / parseFloat(getComputedStyle(h).lineHeight)))
        assert.ok(
          lines.every((n) => n < 1.6),
          '홈 카드 제목 줄바꿈 ' + w,
        )
      }
      if (['settings', 'settings-menu', 'settings-work', 'alerts'].includes(id) && !large && w >= 390) {
        // Changing the tab moves neither the tabs nor the save button.
        const places = await Promise.all(
          [dialog.locator('.mg-tabs').first(), btn('저장', dialog)].map((one) => one.boundingBox()),
        )
        const tops = places.map((box) => Math.round(box.y))
        const first = tabPositions.get('settings-' + w) ?? tops
        tabPositions.set('settings-' + w, first)
        if (tops.some((top, i) => Math.abs(top - first[i]) > 1))
          problems.push([profile, id, w, 'settings movement', first, tops])
      }
      if (['chat', 'mail', 'board', 'drive'].includes(id) && w === 1440) {
        // The menus whose list touches the page share the height of their titles and the width of the list.
        const title = await page.locator('.msw-side h2:visible').first().boundingBox()
        assert.ok(Math.abs(title.y + title.height / 2 - 43.5) <= 0.75, '목록 제목 높이 ' + id)
        const side = await page.locator('.msw-side:visible').first().boundingBox()
        assert.equal(Math.round(side.width), id === 'chat' ? 311 : 232, '목록 폭 ' + id)
      }
      if (id === 'sent') {
        const [search, filter] = await Promise.all(
          ['.mg-search:visible', ':is(.list-filter, .list-filter-icon):visible'].map((one) =>
            page.locator(one).first().boundingBox(),
          ),
        )
        assert.ok(Math.abs(search.height - filter.height) <= 0.5, '검색칸과 필터 높이 ' + w)
      }
      if (id === 'settings') await expect(btn('관리자 시스템', dialog)).toBeVisible({ visible: w > 700 })
      if (id === 'attendance') await expect(btn('출근하기')).toBeInViewport({ ratio: 0.99 })
      if (id === 'message-edit')
        await expect(page.locator('[data-editing=true] .mg-bubble-body')).toBeInViewport({ ratio: 0.99 })
      if (id === 'chat' || id === 'message-reply') {
        const attachment = page.locator('.msw-attach input[type="file"]')
        await expect(attachment).toHaveAccessibleName('파일 첨부')
        await expect(attachment).toBeInViewport({ ratio: 0.99 })
        await expect(attachment).toBeEnabled()
        assert.ok(
          await attachment.evaluate((input) => {
            const { left, width, top, bottom } = input.getBoundingClientRect()
            const x = left + width / 2
            return [top + 1, bottom - 1].every((y) => document.elementFromPoint(x, y) === input)
          }),
          '파일 첨부 버튼의 위아래 끝에서 파일을 선택할 수 없습니다',
        )
      }
      if (id === 'message-reply') {
        const latest = page.locator('.msw-latest')
        // 최신 메시지는 목록 위에 뜨므로 목록 안에 있고 작성창을 가리지 않는다.
        if (await latest.isVisible()) {
          const list = await page.locator('.msw-history').boundingBox()
          const button = await latest.boundingBox()
          assert.ok(
            button.y >= list.y && button.y + button.height <= list.y + list.height,
            '최신 메시지 버튼이 메시지 목록 밖으로 나갑니다',
          )
        }
      }
      if (id === 'theme-logo') {
        const logo = page.locator('.mg-management-company')
        await expect(logo.getByRole('img', { name: /로고$/ })).toBeVisible()
        const box = await logo.locator('.mg-company-logo').boundingBox()
        // The fixture is twice as wide as it is tall and still takes the same square.
        const side = w < 701 ? 34 : 40
        assert.deepEqual([box.width, box.height], [side, side])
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
      if (w === 1440 && !large) {
        const rail = page.locator('.msw-rail')
        if ((await rail.count()) && (await rail.evaluate((node) => node.scrollHeight > node.clientHeight)))
          problems.push([profile, id, w, 'menu scroll'])
      }
      const result = await page.evaluate(() => {
        const root = document.querySelector('dialog[open],[role="dialog"]') || document.body
        const floating = [...document.querySelectorAll('.mg-pick-menu')].filter((one) => !root.contains(one))
        const clipped = [],
          tiny = [],
          escaped = []
        for (const node of [root, ...floating].flatMap((one) => [...one.querySelectorAll('*')])) {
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
      for (const tabs of await page.locator('.mg-tabs:visible').all()) {
        const over = await tabs.evaluate((el) => el.scrollWidth - el.clientWidth)
        if (over > 0)
          problems.push([profile, id, w, '탭 가로 넘침', await tabs.getAttribute('aria-label'), over])
      }
      if (['members', 'org', 'org-order', 'permissions', 'catalog', 'groups'].includes(id)) {
        const tabs = page.getByRole('group', { name: '구성원 보기', exact: true })
        await expect(tabs.getByRole('button')).toHaveText(
          w <= 700
            ? ['구성원', '조직', '권한', '목록', '그룹']
            : ['전체 구성원', '조직', '권한', '직책·직급·유형', '그룹'],
        )
        assert.ok(
          await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          '조직 관리 탭 가로 넘침 ' + w,
        )
        const top = Math.round((await tabs.boundingBox()).y)
        const key = 'members-' + w
        if (!tabPositions.has(key)) tabPositions.set(key, top)
        else assert.ok(Math.abs(top - tabPositions.get(key)) <= 1, '조직 관리 탭 위치 ' + id + ' ' + w)
      }
      // Beside a list that touches the page, the title lines up with the list's own.
      const listed = w === 1440 && (await page.locator('.msw-side:visible').count())
      const frame = await page.evaluate(frameIssues, listed ? 43.5 : { 1440: 56.5, 390: 105.5 }[w])
      if (frame.length) problems.push([profile, id, w, ...frame])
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
      if (directory && capture && [1440, 390].includes(w) && !duplicate) {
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
  // 오늘 뒤의 발령 적용일. 시험 회사에는 인사 기록이 없어 응답만 채우고 저장하지 않는다.
  async function futureChange() {
    const sample = {
      id: 'sample',
      memberId: 'sample',
      version: 1,
      etag: '"v1"',
      displayName: '예시 구성원',
      employeeNumber: '9001',
      department: '제품팀',
      position: '팀장',
      joinedOn: '2025-03-04',
      endedOn: null,
    }
    const records = /\/v1\/hr\/records(\/sample(\/history)?)?(\?.*)?$/
    await page.route(records, (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname.endsWith('/sample')) return route.fulfill({ json: sample })
      const items = pathname.endsWith('/history') ? [] : [sample]
      return route.fulfill({ json: { items, nextCursor: null } })
    })
    await click('관리 홈')
    await click('인사 관리')
    await click(/예시 구성원/)
    await click('재직 정보 변경')
    await dialog.getByLabel('발령 적용일').fill('2099-01-01')
    await dialog.getByLabel('변경 사유').focus()
    await expect(dialog.getByText('오늘까지의 날짜를 선택해 주세요.')).toBeVisible()
    await inspect('hr-future')
    await page.keyboard.press('Escape')
    await click('나가기')
    await expect(dialog).toHaveCount(0)
    // A contract that still waits for its file, and the form that corrects it.
    const contract = {
      id: 'sample',
      versionId: 'sample',
      memberId: 'sample',
      version: 1,
      etag: '"v5"',
      title: '근로계약서',
      validFrom: '2025-03-04',
      validTo: null,
      reason: '신규 입사',
      status: 'pendingFile',
      actorId: 'sample',
      createdAt: '2026-12-15T01:24:00.000Z',
    }
    const contracts = /\/v1\/hr\/records\/sample\/contracts(\?.*)?$/
    await page.route(contracts, (route) => route.fulfill({ json: { items: [contract], nextCursor: null } }))
    await item('contracts-pending', '계약 문서')
    await item('contract-edit', '계약 수정', true)
    await page.unroute(contracts)
    // No ranks yet: an administrator gets a way to the rank list.
    const catalog = /\/v1\/catalog(\?.*)?$/
    await page.route(catalog, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), ranks: [] } })
    })
    await click('인사 정보')
    await page.locator('.staff-person-list button').filter({ hasText: '미등록' }).first().click()
    await click('정보 등록')
    await expect(btn('직급 등록', dialog)).toBeVisible()
    await inspect('register-empty')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.unrouteAll({ behavior: 'wait' })
  }
  // 고객사 상세와 처리 창, 회사 자료, 정지된 회사. 회사 상태는 실제로 바꾸지 않는다.
  async function companyDetails() {
    await item('company', /모래상자/)
    await item('company-edit', '회사 정보 수정', true)
    await item('company-recover', /최고관리자 복구/, true)
    await item('company-stop', /운영 정지/, true)
    await click(/회사 자료 열람/)
    await click('열람 시작', dialog)
    await expect(dialog.locator('[name=reason]')).toHaveAttribute('aria-invalid', 'true')
    await inspect('company-access')
    await dialog.locator('[name=reason]').fill('화면 배치 확인')
    await dialog.locator('[name=password]').fill(keys.owner)
    await click('열람 시작', dialog)
    await expect(dialog).toHaveCount(0)
    const first = page.locator('.mx-list > div').first()
    await expect(first).toBeVisible()
    await inspect('company-data', false)
    await click('업무')
    await first.locator('summary').click()
    await inspect('company-record', false)
    await page.getByRole('combobox', { name: '자료 종류' }).selectOption('events')
    await click('수정', first)
    await inspect('company-record-edit', false)
    await click('취소', dialog)
    await expect(dialog).toHaveCount(0)
    await click('나가기')
    await expect(btn(/회사 자료 열람/)).toBeVisible()
    const companies = origin + '/v1/platform/tenants'
    await page.route(companies + '*', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      await route.fulfill({
        response,
        json: { ...json, items: json.items.map((company) => ({ ...company, state: 'suspended' })) },
      })
    })
    await page.reload()
    await click(/모래상자/)
    await expect(btn(/회사 자료 열람/)).toHaveCount(0)
    await item('company-stopped')
    await item('company-resume', /운영 재개/, true)
    await page.unrouteAll({ behavior: 'wait' })
    await page.reload()
    await btn('고객사 등록').waitFor()
  }
  // 발행 전 확인: 한 항목(접힘·펼침), 여러 항목, 결재선, 금액과 결재자, 긴 삭제, 먼저 발행됨, 첫 발행.
  // 실제로 발행하지 않고 나온다.
  async function policyReview() {
    const box = (name) => page.getByRole('checkbox', { name, exact: true })
    const open = async () => {
      await page.getByLabel('적용 시작일').fill('2027-03-02')
      // The first release has nothing to give a reason for.
      const reason = page.getByLabel('변경 사유')
      if (await reason.count()) await reason.fill('근무 기준 정리')
      await click('변경 검토')
      await expect(dialog).toHaveAccessibleName('발행 전 확인')
    }
    const back = () => click('이전', dialog)
    const leave = async () => {
      await click('회사 설정')
      await click('나가기', dialog)
      await expect(dialog).toHaveCount(0)
    }
    // Only the answers to this page are replaced, so nothing is published for later screens.
    const setups = /\/v1\/admin\/policies\/(work|leave|approval)(?:\?|$)/
    let published = false
    const answer = async (edits, menu = '근태 설정') => {
      await page.unroute(setups)
      await page.route(setups, async (route) => {
        if (route.request().method() !== 'GET') {
          published = true
          return route.fulfill({ status: 412, json: { code: 'VERSION_CONFLICT' } })
        }
        const response = await route.fetch()
        const setup = await response.json()
        const edit = edits[route.request().url().match(setups)[1]]
        await route.fulfill({ response, json: edit ? { ...setup, ...edit(setup) } : setup })
      })
      await click(menu)
    }
    const withRules =
      (change) =>
      ({ rules }) => ({ rules: { ...rules, ...change(rules) } })
    // The sample policy still allows every work type, and any edit leaves only one of them.
    const single = withRules(({ schedules }) => ({
      enabledModes: ['flexible'],
      enabledLocations: ['office'],
      schedules: schedules.filter((s) => s.mode === 'flexible'),
    }))
    await click('회사 설정')
    await answer({ work: single })
    await box('금요일').uncheck()
    await open()
    await expect(dialog.getByText('2027년 3월 2일 (Asia/Seoul)', { exact: true })).toBeVisible()
    await expect(dialog.getByText('1개 변경', { exact: true })).toBeVisible()
    await expect(dialog.locator('.biz-diff-old s')).toHaveText('금')
    await inspect('policy-review-one')
    const same = dialog.locator('.biz-same')
    await expect(same.getByText('하루 기준 근무 시간')).toBeHidden()
    await same.locator('summary').click()
    await expect(same.getByText('하루 기준 근무 시간')).toBeVisible()
    await inspect('policy-review-open')
    await back()
    await page.getByLabel('가장 이른 출근').fill('07:00')
    await click('휴가')
    await page.locator('.biz-list button').first().click()
    await inspect('leave-type')
    await dialog.getByLabel('이월 상한 일').fill('5')
    await click('적용', dialog)
    await box('휴가 중복 신청 허용').click()
    await open()
    await expect(dialog.getByText('2개 변경', { exact: true })).toHaveCount(2)
    await inspect('policy-review-many')
    await back()
    await leave()
    await click('결재 설정')
    await box('금액별 결재선').click()
    await click('금액 구간 추가')
    await page.getByLabel('상한 미만 (원)').fill('1000000')
    for (const field of await peopleField(page, '결재자').all()) await choosePeople(field, '김하늘')
    if (!visual) await inspect('policy-approval-people')
    await open()
    await expect(dialog.getByText('100만 원 미만', { exact: false }).first()).toBeVisible()
    await inspect('policy-review-route')
    const asked = page.waitForRequest((request) => new URL(request.url()).pathname.startsWith('/v1/'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const headers = await (await asked).allHeaders()
    const { items: members } = await (
      await page.request.get(origin + '/v1/members?limit=100', { headers })
    ).json()
    const people = members.map((member) => member.id)
    await back()
    await leave()
    const stage = (...approverIds) => ({
      mode: approverIds.length > 1 ? 'parallel' : 'sequential',
      approverIds,
    })
    const [first, second, third] = people
    await answer(
      {
        approval: withRules(({ enabledModes }) => ({
          enabledModes: [...new Set([...enabledModes, 'amountRoute'])],
          amountRoutes: [
            { minKrw: 0, maxExclusiveKrw: 1_000_000, stages: [stage(first)] },
            { minKrw: 1_000_000, maxExclusiveKrw: null, stages: [stage(first), stage(second)] },
          ],
        })),
      },
      '결재 설정',
    )
    await page.getByLabel('상한 미만 (원)').fill('2000000')
    const last = page.locator('.mg-pick-stack').last()
    const named = (id) => members.find((member) => member.id === id).displayName
    await last.getByRole('button', { name: new RegExp(`^${named(second)}.* 빼기$`) }).click()
    await choosePeople(peopleField(last, '결재자'), named(third))
    await open()
    await expect(dialog.getByText('금액별 결재선 · 기존 100만 원 이상', { exact: true })).toBeVisible()
    await inspect('policy-review-amount')
    await back()
    await leave()
    // 모바일에서 기존 값이 가장 길어지는 경우다. 구분점까지 그으면 줄표처럼 보인다.
    await answer({
      work: (setup) => {
        const { rules } = single(setup)
        return { rules: { ...rules, workdays: [1, 2, 3, 4, 5, 6, 7] } }
      },
    })
    for (const name of ['토요일', '일요일']) await box(name).click()
    await click('휴가')
    await page.locator('.biz-list button').last().click()
    await click('종류 삭제', dialog)
    await open()
    const days = await dialog.locator('.biz-diff-old s').allInnerTexts()
    assert.ok(days.includes('토') && days.includes('일'), '빠진 요일의 취소선')
    await inspect('policy-review-long')
    await back()
    await leave()
    await answer(
      { approval: withRules(() => ({ leaveDefaultStages: [stage(first, second, third), stage(first)] })) },
      '결재 설정',
    )
    await page.locator('.mg-pick-lines > li').first().getByRole('button', { name: /빼기$/ }).click()
    await open()
    const struck = await dialog.locator('.biz-diff-old s').allInnerTexts()
    assert.match(struck.at(-1), /^1\. .+ \(병렬 합의\)$/, '없어진 단계는 번호부터 취소선')
    assert.deepEqual(
      [...days, ...struck].filter((value) => value.includes('·')),
      [],
      '구분점에는 취소선을 긋지 않는다',
    )
    await inspect('policy-review-stages')
    await back()
    await leave()
    // 두 팀의 정책을 고치는 동안 다른 관리자가 먼저 발행했다.
    await answer({
      work: (setup) => {
        const { rules } = single(setup)
        if (!published) return { rules }
        const schedules = rules.schedules.map((s) => ({ ...s, flexStartTo: '11:00' }))
        return { version: setup.version + 1, rules: { ...rules, schedules } }
      },
    })
    await click(/^근무·휴가 적용 대상/)
    const teamList = page.locator('.ma-scope-list')
    for (const name of ['디자인팀', '제품팀'])
      await teamList.getByRole('checkbox', { name, exact: true }).click()
    await inspect('rules-scope')
    await page.keyboard.press('Escape')
    await expect(teamList).toHaveCount(0)
    await box('금요일').uncheck()
    await open()
    await expect(dialog.getByRole('heading', { name: /^근무 시간 · .+, .+/ })).toBeVisible()
    await click('정책 발행', dialog)
    await expect(btn('재발행', dialog)).toBeEnabled()
    await expect(dialog.getByText(/^다른 관리자가 먼저 정책을 변경했어요/)).toBeVisible()
    await expect(dialog.getByText('2개 변경', { exact: true })).toBeVisible()
    await inspect('policy-review-conflict')
    await back()
    await leave()
    const none = () => ({ rules: null })
    await answer({ work: none, leave: none, approval: none })
    await expect(page.getByText('정책을 발행해야 구성원이 출퇴근을 기록할 수 있어요.')).toBeVisible()
    // The usual office week is already filled in.
    await expect(page.getByLabel('휴게 1 종료', { exact: true })).toHaveValue('13:00')
    await box('토요일').click()
    await open()
    await expect(dialog.getByText('첫 발행', { exact: true })).toBeVisible()
    await expect(dialog.locator('.biz-same')).toHaveCount(0)
    await inspect('policy-review-first')
    await back()
    await leave()
    await page.unrouteAll({ behavior: 'wait' })
    await click('결재 설정')
  }
  // 영역 캡처: 화면 덮기 → 영역 고르기 → 도구 막대·세부 줄이 화면 안 → 키보드 → 작성창 칩
  async function checkCapture() {
    const editor = page.getByRole('dialog', { name: '영역 캡처' })
    const inside = async (locator, label) => {
      const box = await locator.boundingBox()
      const view = page.viewportSize()
      assert.ok(
        box &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= view.width &&
          box.y + box.height <= view.height,
        `${label} · ${view.width}px 화면 밖으로 나갑니다`,
      )
    }
    // 그린 표시를 포함한 편집 화면 일부의 화소. 영역을 옮겨도 표시가 제자리에 있는지 비교한다.
    const pixels = (r) =>
      editor.locator('canvas').evaluate((canvas, r) => {
        const k = canvas.width / canvas.getBoundingClientRect().width
        const data = canvas.getContext('2d').getImageData(r.x * k, r.y * k, r.w * k, r.h * k).data
        let sum = 0
        for (let n = 0; n < data.length; n += 4)
          sum = (sum * 31 + data[n] + data[n + 1] * 7 + data[n + 2] * 13) % 1e9
        return sum
      }, r)
    // 아래쪽 14px에 명암 차이가 있는 첫 자리. 모자이크를 위로 24px 옮기면 드러나는 부분이라 옮긴 것도 구별된다.
    const inked = (places) =>
      editor.locator('canvas').evaluate((canvas, places) => {
        const k = canvas.width / canvas.getBoundingClientRect().width
        return places.find((r) => {
          const data = canvas
            .getContext('2d')
            .getImageData(r.x * k, (r.y + r.h - 14) * k, r.w * k, 14 * k).data
          let low = 255
          let high = 0
          for (let n = 0; n < data.length; n += 4) {
            low = Math.min(low, data[n + 1])
            high = Math.max(high, data[n + 1])
          }
          return high - low > 40
        })
      }, places)
    const drag = async (from, to) => {
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(...to, { steps: 4 })
      await page.mouse.up()
    }
    // 멈추지 않고 손을 뗀다. 이동과 떼기를 화면이 다시 그려질 틈 없이 보낸다.
    const flick = async (from, to) => {
      await page.mouse.move(...from)
      await page.mouse.down()
      await editor.evaluate((node, [clientX, clientY]) => {
        for (const type of ['pointermove', 'pointerup'])
          node.dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', clientX, clientY }),
          )
      }, to)
      await page.mouse.up()
    }
    // 처음 캡처할 때도 화면에 쓰인 조각만 받는다(전체는 120여 조각). 버튼에 다가가며 미리 받는 것까지 센다.
    const first = []
    const onFirst = (request) => request.url().includes('.woff2') && first.push(request.url())
    page.on('request', onFirst)
    // 옵션 이름이 버튼 안에서 꺾이거나 색상 칸이 눌리지 않는다.
    const roomy = async (scope, name) => {
      const fits = await btn(name, scope).evaluate((node) => {
        const swatch = node.querySelector('.mc-color')
        return (
          node.scrollHeight <= node.clientHeight &&
          node.scrollWidth <= node.clientWidth &&
          (!swatch || swatch.offsetWidth === 18)
        )
      })
      assert.ok(fits, `${name} · ${page.viewportSize().width}px에서 버튼 안에 들어가지 않습니다`)
    }
    // 옵션 상자의 양 끝이 [모자이크·도형·텍스트·펜] 묶음과 맞는다.
    const aligned = async (bar, box) => {
      const group = await bar.locator('> div').nth(1).boundingBox()
      const options = await box.boundingBox()
      const near = (a, b) => Math.abs(a - b) < 1
      assert.ok(
        near(group.x, options.x) && near(group.width, options.width),
        `옵션 상자 양 끝이 도구 묶음과 다릅니다 · ${page.viewportSize().width}px`,
      )
    }
    // 좁은 휴대폰에서도 도구 막대와 옵션 상자, 펼친 색상이 화면 안에 들어온다.
    for (const w of [360, 320]) {
      await width(w)
      const view = page.viewportSize()
      await click('영역 캡처')
      await expect(editor).toBeVisible()
      if (w === 360) {
        page.off('request', onFirst)
        assert.ok(first.length < 40, `처음 캡처에서 글꼴 ${first.length}조각을 받았습니다`)
      }
      await drag([12, Math.round(view.height * 0.15)], [view.width - 12, Math.round(view.height * 0.45)])
      const bar = editor.getByRole('toolbar', { name: '캡처 편집' })
      await inside(bar, '캡처 도구 막대')
      await click('도형', bar)
      const box = editor.getByRole('group', { name: '도구 설정' })
      await inside(box, '옵션 상자')
      for (const name of ['모자이크', '텍스트', '펜', '도형']) {
        await click(name, bar)
        await aligned(bar, box)
      }
      await click('색상: 빨강', box)
      await inside(box.locator('.mc-list'), '색상 목록')
      // Esc는 펼친 목록부터 닫는다.
      await page.keyboard.press('Escape')
      await expect(box.locator('.mc-list')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
    }
    for (const w of [1440, 390]) {
      await width(w)
      const view = page.viewportSize()
      // 키보드로 열면 메시지 목록을 골라 둔 채 영역에 초점을 두고, 화살표로 옮기고 Shift+화살표로 크기를 바꾼다.
      await btn('영역 캡처').focus()
      await page.keyboard.press('Enter')
      await expect(editor).toBeVisible()
      const area = editor.getByRole('application', { name: /^\d+ × \d+$/ })
      await expect(area).toBeFocused()
      await expect(editor.locator('.mc-hint')).toHaveCount(0)
      const first = await area.boundingBox()
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Shift+ArrowLeft')
      const moved = await area.boundingBox()
      assert.equal(Math.round(first.y - moved.y), 10)
      assert.equal(Math.round(first.width - moved.width), 10)
      await page.keyboard.press('Tab')
      await expect(btn('실행 취소 (Ctrl+Z)', editor)).toBeFocused()
      // 키보드로 연 뒤 마우스로 새로 골라도 바로 누른 Ctrl+Z가 듣는다.
      await area.focus()
      const prior = await area.boundingBox()
      assert.ok(prior.y > 45 || prior.x > 90, '영역 밖에 새로 고를 자리가 없습니다')
      await drag([20, 10], [80, 40])
      await expect(editor).toBeFocused()
      await page.keyboard.press('Control+z')
      assert.deepEqual(await area.boundingBox(), prior, '새로 고른 영역이 취소되지 않았습니다')
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
      await expect(btn('영역 캡처')).toBeFocused()
      await click('영역 캡처')
      await expect(editor).toBeVisible()
      await expect(editor).toBeFocused()
      // 조작 안내는 화면에 띄우지 않는다.
      await expect(editor.locator('.mc-hint')).toHaveCount(0)
      // 위쪽에서 시작해 화면 너비 거의 전체를 고른다. 도구 막대는 영역 아래에 붙는다.
      const from = [12, Math.round(view.height * 0.15)]
      const to = [view.width - 12, Math.round(view.height * 0.45)]
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(...to, { steps: 4 })
      await page.mouse.up()
      await expect(editor.locator('.mc-size')).toHaveText(/^\d+ × \d+$/)
      assert.equal(
        await editor.locator('.mc-size').evaluate((node) => getComputedStyle(node).fontSize),
        large ? '13px' : '12px',
      )
      const bar = editor.getByRole('toolbar', { name: '캡처 편집' })
      await inside(bar, '캡처 도구 막대')
      assert.deepEqual(
        await bar
          .getByRole('button')
          .evaluateAll((items) => items.map((item) => item.getAttribute('aria-label'))),
        [
          '실행 취소 (Ctrl+Z)',
          '다시 실행 (Ctrl+Shift+Z)',
          '모자이크',
          '도형',
          '텍스트',
          '펜',
          '취소 (Esc)',
          '저장',
          '확인 (Enter)',
        ],
      )
      // 그린 표시가 없으면 실행 취소는 처음 고른 영역에서 멈춘다.
      await expect(btn('실행 취소 (Ctrl+Z)', bar)).toBeDisabled()
      // 도구를 고르기 전에는 영역을 바꿀 수 있어 '영역 다시 고르기'를 띄우지 않는다.
      await expect(btn('영역 다시 고르기', editor)).toHaveCount(0)
      await page.keyboard.press('Control+z')
      await expect(editor.locator('.mc-sel')).toBeVisible()
      await expect(bar).toBeVisible()
      // 키보드로 끝까지 눌러도 초점은 그 버튼에 남아, 한 번 더 누른 Enter가 확인으로 이어지지 않는다.
      await editor.locator('.mc-sel').focus()
      await page.keyboard.press('Shift+ArrowLeft')
      for (const name of ['실행 취소 (Ctrl+Z)', '다시 실행 (Ctrl+Shift+Z)']) {
        await btn(name, bar).focus()
        for (let n = 0; n < 3; n++) await page.keyboard.press('Enter')
        await expect(btn(name, bar)).toBeDisabled()
        await expect(btn(name, bar)).toBeFocused()
        await expect(btn('확인 (Enter)', bar)).toBeEnabled()
      }
      await page.keyboard.press('Control+z')
      // 누른 버튼이 비활성이 되어도 초점은 편집 창에 남아 단축키가 듣는다.
      await editor.locator('.mc-sel').focus()
      await page.keyboard.press('Shift+ArrowLeft')
      await click('실행 취소 (Ctrl+Z)', bar)
      await expect(btn('실행 취소 (Ctrl+Z)', bar)).toBeDisabled()
      await expect(editor).toBeFocused()
      await page.keyboard.press('Control+Shift+z')
      await expect(btn('실행 취소 (Ctrl+Z)', bar)).toBeEnabled()
      await page.keyboard.press('Control+z')
      await click('도형', bar)
      await expect(btn('도형', bar)).toHaveAttribute('aria-pressed', 'true')
      // 도구를 고르면 영역을 고정한다. 손잡이가 사라지고 화살표로도 움직이지 않는다.
      await expect(editor.locator('.mc-handle')).toHaveCount(0)
      await inside(btn('영역 다시 고르기', editor), '영역 다시 고르기')
      const fixed = await editor.locator('.mc-sel').boundingBox()
      await editor.locator('.mc-sel').focus()
      await page.keyboard.press('ArrowUp')
      assert.deepEqual(
        await editor.locator('.mc-sel').boundingBox(),
        fixed,
        '도구를 고른 뒤 영역이 움직였습니다',
      )
      const row = editor.getByRole('group', { name: '도구 설정' })
      const list = row.locator('.mc-list')
      const labels = (scope) =>
        scope.getByRole('button').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')))
      await inside(row, '옵션 상자')
      await aligned(bar, row)
      assert.deepEqual(await labels(row), [
        '사각형',
        '선',
        '화살표',
        '원',
        '가늘게',
        '보통',
        '굵게',
        '색상: 빨강',
      ])
      await click('색상: 빨강', row)
      assert.deepEqual(await labels(list), ['빨강', '검정', '흰색'])
      await inside(list, '색상 목록')
      await click('검정', list)
      await expect(list).toHaveCount(0)
      await click('색상: 검정', row)
      await click('빨강', list)
      await click('텍스트', bar)
      await roomy(row, '글자 크기: 보통')
      await roomy(row, '색상: 빨강')
      await aligned(bar, row)
      await click('글자 크기: 보통', row)
      assert.deepEqual(await labels(list), ['작게', '보통', '크게'])
      await inside(list, '글자 크기 목록')
      await click('보통', list)
      // 입력 중 Esc는 펼친 목록만 닫고 글자를 남긴다.
      const words = editor.getByLabel('캡처에 넣을 텍스트')
      const place = { x: from[0] + 40, y: from[1] + 40, w: 80, h: 40 }
      const empty = await pixels(place)
      await page.mouse.click(from[0] + 60, from[1] + 60)
      await words.fill('확인')
      await click('글자 크기: 보통', row)
      await expect(words).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(list).toHaveCount(0)
      await expect(words).toHaveValue('확인')
      await page.keyboard.press('Escape')
      await expect(words).toHaveCount(0)
      assert.equal(await pixels(place), empty, '취소한 글자가 남았습니다')
      // Enter로 넣은 글자는 한 번만 남아 실행 취소 한 번으로 사라진다.
      await page.mouse.click(from[0] + 60, from[1] + 60)
      await words.fill('확인')
      await page.keyboard.press('Enter')
      await expect(words).toHaveCount(0)
      assert.notEqual(await pixels(place), empty, '글자가 들어가지 않았습니다')
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(place), empty, '글자가 두 번 들어갔습니다')
      // 다른 곳을 눌러 입력을 끝내도 바로 Ctrl+Z로 취소한다.
      await page.mouse.click(from[0] + 60, from[1] + 60)
      await words.fill('확인')
      await page.mouse.click(from[0] + 60, from[1] + 120)
      await expect(words).toHaveCount(0)
      assert.notEqual(await pixels(place), empty, '다른 곳을 누르면 글자가 들어가야 합니다')
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(place), empty, '다른 곳을 눌러 끝낸 글자가 Ctrl+Z로 취소되지 않습니다')
      // 옵션 상자로 초점을 옮긴 뒤 다른 곳을 눌러도 입력이 끝난다.
      await page.mouse.click(from[0] + 60, from[1] + 60)
      await words.fill('확인')
      await page.keyboard.press('Shift+Tab')
      await expect(words).not.toBeFocused()
      await page.mouse.click(from[0] + 60, from[1] + 120)
      await expect(words).toHaveCount(0)
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(place), empty, '글자가 한 번만 들어가야 합니다')
      // 옵션 상자로 초점을 옮긴 채 [영역 다시 고르기]를 눌러도 입력하던 글자를 실행 취소로 되살린다.
      await page.mouse.click(from[0] + 60, from[1] + 60)
      await words.fill('확인')
      await page.keyboard.press('Shift+Tab')
      await expect(words).not.toBeFocused()
      await click('영역 다시 고르기', editor)
      await expect(words).toHaveCount(0)
      assert.equal(await pixels(place), empty)
      await page.keyboard.press('Control+z')
      assert.notEqual(await pixels(place), empty, '다시 고르기 전에 입력하던 글자가 돌아오지 않습니다')
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(place), empty, '되살린 글자가 두 번 들어갔습니다')
      await click('모자이크', bar)
      await expect(btn('흐림', row)).toHaveAttribute('aria-pressed', 'true')
      await roomy(row, '흐림')
      await roomy(row, '모자이크')
      await aligned(bar, row)
      await click('모자이크', bar)
      await expect(btn('모자이크', bar)).toHaveAttribute('aria-pressed', 'false')
      await expect(row).toHaveCount(0)
      // 그린 표시 없이 도구를 끄면 다시 영역을 바꿀 수 있다.
      await expect(editor.locator('.mc-handle')).toHaveCount(8)
      await expect(btn('영역 다시 고르기', editor)).toHaveCount(0)
      const before = await editor.locator('.mc-sel').boundingBox()
      // 한 가지 색뿐인 자리는 가려도 그림이 그대로다. 가운데부터 아래로 내려가며 글자가 걸친 자리를 고른다.
      const spot = await inked(
        [0, 10, 20, 30, 40, 50, 60].map((down) => ({
          x: Math.round(before.x + before.width / 2 - 80),
          y: Math.round(before.y + before.height / 2) + down,
          w: 160,
          h: 40,
        })),
      )
      assert.ok(spot, `모자이크로 가려 볼 글자가 ${w}px 화면의 영역 안에 없습니다`)
      const plain = await pixels(spot)
      await click('모자이크', bar)
      // 끄는 동안에는 가릴 영역의 테두리만 보이고, 손을 떼면 가리며 테두리는 사라진다.
      const guide = editor.locator('.mc-guide')
      await page.mouse.move(spot.x - 10, spot.y - 10)
      await page.mouse.down()
      await page.mouse.move(spot.x + spot.w + 10, spot.y + spot.h + 10, { steps: 4 })
      const outline = await guide.boundingBox()
      assert.deepEqual([outline.x, outline.y, outline.width, outline.height].map(Math.round), [
        spot.x - 10,
        spot.y - 10,
        spot.w + 20,
        spot.h + 20,
      ])
      assert.equal(await pixels(spot), plain, '끄는 동안 테두리만 보여야 합니다')
      // 끄는 중 누른 Enter는 확인으로 이어지지 않는다. 그리던 모자이크가 빠진 이미지가 올라가면 안 된다.
      await page.keyboard.press('Enter')
      await expect(editor.locator('.mc-hint')).toHaveCount(0)
      await expect(btn('확인 (Enter)', bar)).toBeEnabled()
      await page.mouse.up()
      await expect(guide).toHaveCount(0)
      const covered = await pixels(spot)
      assert.notEqual(covered, plain, '모자이크가 그려지지 않았습니다')
      // 멈추지 않고 손을 떼도 마지막 위치까지 가린다.
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(spot), plain)
      await flick([spot.x - 10, spot.y - 10], [spot.x + spot.w + 10, spot.y + spot.h + 10])
      assert.equal(await pixels(spot), covered, '빠르게 떼면 모자이크가 덜 가려집니다')
      await click('모자이크', bar)
      // 표시가 있으면 도구를 꺼도 영역은 고정된 채다. 테두리를 끌어도 영역이 움직이지 않는다.
      await expect(editor.locator('.mc-handle')).toHaveCount(0)
      await page.mouse.move(before.x + before.width / 4, before.y + 1)
      await page.mouse.down()
      await page.mouse.move(before.x + before.width / 4, before.y + 41, { steps: 3 })
      await page.mouse.up()
      assert.deepEqual(
        await editor.locator('.mc-sel').boundingBox(),
        before,
        '표시를 그린 뒤 영역이 움직였습니다',
      )
      assert.equal(await pixels(spot), covered, '영역 밖을 끌었는데 모자이크가 바뀌었습니다')
      // '영역 다시 고르기'는 표시를 지우고 영역을 풀며, 실행 취소 한 번으로 표시와 고정이 돌아온다.
      await click('영역 다시 고르기', editor)
      await expect(editor).toBeFocused()
      assert.equal(await pixels(spot), plain, '영역 다시 고르기가 표시를 지우지 않았습니다')
      await expect(editor.locator('.mc-handle')).toHaveCount(8)
      await page.mouse.move(before.x + before.width / 4, before.y + 1)
      await page.mouse.down()
      await page.mouse.move(before.x + before.width / 4, before.y + 41, { steps: 3 })
      await page.mouse.up()
      assert.equal(Math.round((await editor.locator('.mc-sel').boundingBox()).y - before.y), 40)
      await page.keyboard.press('Control+z')
      assert.equal(Math.round((await editor.locator('.mc-sel').boundingBox()).y), Math.round(before.y))
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(spot), covered, '실행 취소로 모자이크가 돌아오지 않습니다')
      await expect(editor.locator('.mc-handle')).toHaveCount(0)
      // 초점이 있던 [영역 다시 고르기]가 실행 취소로 사라져도 초점은 편집 창 안에 남는다.
      await btn('영역 다시 고르기', editor).focus()
      await page.keyboard.press('Control+z')
      await expect(editor.locator('.mc-sel')).toBeFocused()
      await page.keyboard.press('Control+y')
      assert.equal(await pixels(spot), covered)
      const sel = await editor.locator('.mc-sel').boundingBox()
      // 선·화살표·원을 그리고 실행 취소하면 원래대로 돌아온다.
      const blank = { x: Math.round(sel.x + 20), y: Math.round(sel.y + 20), w: 60, h: 40 }
      const unmarked = await pixels(blank)
      const drawn = new Set([unmarked])
      await click('도형', bar)
      for (const shape of ['사각형', '선', '화살표', '원']) {
        await click(shape, row)
        await drag([blank.x + 6, blank.y + 6], [blank.x + 54, blank.y + 34])
        drawn.add(await pixels(blank))
        await page.keyboard.press('Control+z')
        assert.equal(await pixels(blank), unmarked)
      }
      assert.equal(drawn.size, 5, '모양마다 다른 그림이 그려져야 합니다')
      // 그린 표시는 도구를 끄지 않고 잡아서 옮기고, 손잡이로 크기와 각도를 바꾼다. 한 번에 하나씩 취소된다.
      const middle = async (node) => {
        const box = await node.boundingBox()
        return [box.x + box.width / 2, box.y + box.height / 2]
      }
      const grips = editor.locator('[data-grip]')
      const grab = (name) => editor.locator(`[data-grip="${name}"]`)
      const step = async (from, by, name) => {
        const was = await pixels(wide)
        await drag(from, [from[0] + by[0], from[1] + by[1]])
        assert.notEqual(await pixels(wide), was, name + ': 그림이 바뀌지 않았습니다')
      }
      const wide = { x: blank.x - 4, y: blank.y - 4, w: 130, h: 70 }
      const clean = await pixels(wide)
      await click('사각형', row)
      await drag([blank.x + 6, blank.y + 6], [blank.x + 54, blank.y + 34])
      const first1 = await pixels(wide)
      await expect(grips).toHaveCount(0)
      await page.mouse.click(blank.x + 30, blank.y + 6)
      await expect(grips).toHaveCount(5)
      assert.equal(await pixels(wide), first1, '누르기만 하면 그림이 그대로여야 합니다')
      await drag([blank.x + 30, blank.y + 6], [blank.x + 32, blank.y + 6])
      assert.equal(await pixels(wide), first1, '누르다 조금 떨린 것은 옮기기가 아닙니다')
      // 돌리다 제자리로 돌아오면 그림도 실행 취소 기록도 그대로다.
      const knob = await middle(grab('turn'))
      await page.mouse.move(...knob)
      await page.mouse.down()
      await page.mouse.move(knob[0] + 30, knob[1] + 12, { steps: 3 })
      await page.mouse.move(...knob, { steps: 3 })
      await page.mouse.up()
      assert.equal(await pixels(wide), first1)
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(wide), clean, '제자리로 돌린 것이 실행 취소 기록에 남았습니다')
      await page.keyboard.press('Control+Shift+z')
      // 270도에서 조금 끌었다 제자리로 돌아와도 실행 취소 기록이 늘지 않는다.
      await page.mouse.click(blank.x + 30, blank.y + 6)
      const core = [blank.x + 30, blank.y + 20]
      await drag(await middle(grab('turn')), [core[0] - 40, core[1]])
      const west = await middle(grab('turn'))
      assert.ok(west[0] < core[0] - 30 && Math.abs(west[1] - core[1]) <= 1, '270도로 맞춰지지 않았습니다')
      for (const by of [1, -1]) {
        await page.mouse.move(west[0], west[1] + by)
        await page.mouse.down()
        await page.mouse.move(west[0], west[1] - 12 * by, { steps: 3 })
        await page.mouse.move(west[0], west[1] - by, { steps: 3 })
        await page.mouse.up()
      }
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(wide), first1, '270도에서 제자리로 돌린 것이 실행 취소 기록에 남았습니다')
      await page.mouse.click(blank.x + 30, blank.y + 6)
      await step([blank.x + 30, blank.y + 6], [20, 8], '옮기기')
      const held = editor.locator('.mc-held')
      const start = await held.boundingBox()
      await step(await middle(grab('se')), [12, 6], '크기 조절')
      const grown = await held.boundingBox()
      assert.deepEqual([grown.x, grown.y].map(Math.round), [start.x, start.y].map(Math.round))
      assert.equal(Math.round(grown.width - start.width), 12)
      const pinned = await middle(grab('nw'))
      await step(await middle(grab('turn')), [30, 12], '회전')
      assert.notDeepEqual((await middle(grab('nw'))).map(Math.round), pinned.map(Math.round))
      for (let n = 0; n < 3; n++) await page.keyboard.press('Control+z')
      assert.equal(await pixels(wide), first1, '옮기기·크기·회전을 하나씩 취소하지 못했습니다')
      await expect(grips).toHaveCount(0)
      await page.keyboard.press('Control+z')
      // 화살표는 양 끝의 점만 두고, 영역 밖으로는 옮겨지지 않는다.
      await click('화살표', row)
      await drag([blank.x + 6, blank.y + 6], [blank.x + 54, blank.y + 34])
      await page.mouse.click(blank.x + 30, blank.y + 20)
      await expect(grips).toHaveCount(2)
      await step(await middle(grab('to')), [30, 0], '끝점')
      await drag([blank.x + 30, blank.y + 14], [blank.x - 200, blank.y - 200])
      const tip = await middle(grab('from'))
      assert.ok(tip[0] >= sel.x && tip[1] >= sel.y, '표시가 캡처 영역을 벗어났습니다')
      for (let n = 0; n < 3; n++) await page.keyboard.press('Control+z')
      assert.equal(await pixels(wide), clean, '화살표를 고친 뒤 되돌리지 못했습니다')
      // 펜은 그린 표시 위에서도 잡지 않고 이어 그린다.
      const cursor = () => editor.evaluate((node) => getComputedStyle(node).cursor)
      await click('펜', bar)
      await drag([blank.x + 6, blank.y + 20], [blank.x + 54, blank.y + 20])
      const stroke = await pixels(wide)
      await page.mouse.move(blank.x + 30, blank.y + 20)
      await expect(editor).not.toHaveAttribute('data-grab', /.*/)
      await step([blank.x + 30, blank.y + 20], [0, 20], '펜으로 이어 그리기')
      await expect(grips).toHaveCount(0)
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(wide), stroke, '펜으로 이어 그리다 먼저 그린 선이 바뀌었습니다')
      // 텍스트 도구에서도 표시 위에서는 잡는 손 모양, 벗어나면 글자 커서를 보여 준다.
      await click('텍스트', bar)
      await page.mouse.move(blank.x + 30, blank.y + 20)
      await expect.poll(cursor).toBe('grab')
      await page.mouse.move(blank.x + 30, blank.y + 50)
      await expect.poll(cursor).toBe('text')
      // 돌린 곧은 펜 선의 한쪽 끝을 끌어도 반대쪽 끝은 제자리에 있다.
      await click('도형', bar)
      await page.mouse.click(blank.x + 30, blank.y + 20)
      await step(await middle(grab('turn')), [30, 12], '펜 회전')
      const still = await middle(grab('ne'))
      await step(await middle(grab('sw')), [-14, 0], '펜 크기 조절')
      for (const [n, value] of (await middle(grab('ne'))).entries())
        assert.ok(Math.abs(value - still[n]) <= 1, '펜 선의 반대쪽 끝이 밀렸습니다')
      for (let n = 0; n < 3; n++) await page.keyboard.press('Control+z')
      assert.equal(await pixels(wide), clean)
      // 손잡이가 안쪽을 다 덮는 작은 표시도 안쪽을 끌면 크기가 아니라 자리가 바뀐다.
      await click('모자이크', bar)
      await drag([blank.x + 10, blank.y + 10], [blank.x + 34, blank.y + 30])
      await page.mouse.click(blank.x + 22, blank.y + 20)
      const small = await held.boundingBox()
      await drag([blank.x + 22, blank.y + 20], [blank.x + 42, blank.y + 30])
      const slid = await held.boundingBox()
      assert.deepEqual(
        [slid.x - small.x, slid.y - small.y, slid.width - small.width].map(Math.round),
        [20, 10, 0],
        '작은 표시를 옮기지 못했습니다',
      )
      await page.keyboard.press('Control+z')
      await page.keyboard.press('Control+z')
      await click('도형', bar)
      // 낮은 표시도 모서리 점과 그 바깥쪽을 끌면 자리가 아니라 크기가 바뀐다.
      await click('모자이크', bar)
      for (const out of [0, 3]) {
        await drag([blank.x + 10, blank.y + 20], [blank.x + 110, blank.y + 30])
        await page.mouse.click(blank.x + 60, blank.y + 25)
        const [cx, cy] = await middle(grab('nw'))
        await drag([cx - out, cy - out], [cx - out - 10, cy - out - 10])
        assert.deepEqual(
          await held.evaluate((node) => [node.offsetWidth, node.offsetHeight]),
          [110, 20],
          '낮은 표시의 크기를 바꾸지 못했습니다',
        )
        for (let n = 0; n < 2; n++) await page.keyboard.press('Control+z')
      }
      await click('도형', bar)
      // 모자이크도 옮길 수 있고, 옮긴 자리를 새로 가린다.
      const middleOf = [spot.x + spot.w / 2, spot.y + spot.h / 2]
      await drag(middleOf, [middleOf[0], middleOf[1] - 24])
      await expect(grips).toHaveCount(5)
      assert.notEqual(await pixels(spot), covered, '모자이크가 옮겨지지 않았습니다')
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(spot), covered)
      // 끄는 중 누른 Enter는 확인으로 이어지지 않는다. 옮긴 자리가 가려지지 않은 이미지가 올라가면 안 된다.
      await page.mouse.move(...middleOf)
      await page.mouse.down()
      await page.mouse.move(middleOf[0], middleOf[1] - 12, { steps: 3 })
      await page.keyboard.press('Enter')
      await page.keyboard.press('Control+z')
      await expect(editor.locator('.mc-hint')).toHaveCount(0)
      await expect(btn('확인 (Enter)', bar)).toBeEnabled()
      await page.mouse.move(middleOf[0], middleOf[1] - 24, { steps: 3 })
      await page.mouse.up()
      assert.notEqual(await pixels(spot), covered, '끄는 중 누른 키로 옮기기가 멈췄습니다')
      await page.keyboard.press('Control+z')
      assert.equal(await pixels(spot), covered)
      // 돌려서 영역 밖으로 나간 모서리를 조금 끌어도 안으로 당겨져 가림이 줄지 않는다.
      const sized = () => held.evaluate((node) => [node.offsetWidth, node.offsetHeight])
      await click('모자이크', bar)
      const slim = [sel.x + 4, sel.y + 60, 30, 80]
      await drag([slim[0], slim[1]], [slim[0] + slim[2], slim[1] + slim[3]])
      await page.mouse.click(slim[0] + 15, slim[1] + 40)
      const [kx, ky] = await middle(grab('turn'))
      const reach = slim[1] + 40 - ky
      await drag([kx, ky], [kx + reach * Math.SQRT1_2, ky + reach * (1 - Math.SQRT1_2)])
      const out = await middle(grab('sw'))
      assert.ok(out[0] < sel.x - 10, '모서리가 영역 밖으로 나가지 않았습니다')
      const turned = await sized()
      await drag(out, [out[0] + 4, out[1]])
      for (const [n, value] of (await sized()).entries())
        assert.ok(Math.abs(value - turned[n]) <= 5, '영역 밖 모서리를 끌자 가린 자리가 크게 줄었습니다')
      for (let n = 0; n < 3; n++) await page.keyboard.press('Control+z')
      // 얇은 밑줄은 가로로만 늘어나고, 글자는 영역 끝에서 멈춘다.
      await click('펜', bar)
      await drag([blank.x + 6, blank.y + 20], [blank.x + 50, blank.y + 20])
      await click('도형', bar)
      await page.mouse.click(blank.x + 28, blank.y + 20)
      const thin = await sized()
      const tail = await middle(grab('se'))
      await drag(tail, [tail[0] + 16, tail[1]])
      assert.deepEqual(await sized(), [thin[0] + 16, thin[1]], '얇은 밑줄의 높이가 바뀌었습니다')
      for (let n = 0; n < 2; n++) await page.keyboard.press('Control+z')
      await click('텍스트', bar)
      const word = [sel.x + sel.width - 70, sel.y + 40]
      await page.mouse.click(...word)
      await words.fill('확인')
      await page.keyboard.press('Enter')
      await page.mouse.click(word[0] + 14, word[1] + 10)
      const foot = await middle(grab('se'))
      await drag(foot, [foot[0], foot[1] + 200])
      const wideText = await held.boundingBox()
      assert.ok(wideText.x + wideText.width <= sel.x + sel.width + 1, '글자가 영역을 넘어 커졌습니다')
      assert.ok(wideText.width > 30, '글자 크기가 바뀌지 않았습니다')
      for (let n = 0; n < 2; n++) await page.keyboard.press('Control+z')
      assert.equal(await pixels(spot), covered)
      await click('도형', bar)
      await click('도형', bar)
      if (w === 1440) {
        // 저장 위치를 고를 수 없는 환경에서는 PNG를 바로 내려받는다.
        await page.evaluate(() => Object.assign(window, { showSaveFilePicker: undefined }))
        const [saved] = await Promise.all([page.waitForEvent('download'), click('저장', editor)])
        assert.match(saved.suggestedFilename(), /\.png$/)
        await expect(editor).toContainText('PNG로 저장했어요.')
        // 올리지 못하면 편집 창과 그린 표시를 그대로 두고 다시 시도한다.
        const fail = (route) =>
          route.request().method() === 'POST' ? route.fulfill({ status: 503, body: '{}' }) : route.fallback()
        await page.route('**/v1/attachments', fail)
        await page.keyboard.press('Enter')
        await expect(editor.getByRole('alert')).toHaveText('올리지 못했어요. ✓를 눌러 다시 시도해 주세요.')
        await expect(editor).toBeVisible()
        assert.equal(await pixels(spot), covered, '올리지 못했을 때 그린 표시가 사라졌습니다')
        await page.unroute('**/v1/attachments', fail)
        await page.keyboard.press('Enter')
        await expect(editor).toHaveCount(0)
        const chip = page.locator('.msw-capture-chip')
        await expect(chip).toContainText('캡처 이미지')
        // 서버 보안 정책(img-src)에 막히지 않고 축소 이미지가 실제로 그려져야 한다.
        await expect
          .poll(() => chip.locator('img').evaluate((img) => img.complete && img.naturalWidth))
          .toBeGreaterThan(0)
        await expect(btn('영역 캡처')).toBeFocused()
        await click('캡처 이미지 첨부 제거', chip)
        await expect(chip).toHaveCount(0)
      } else {
        await page.keyboard.press('Escape')
        await expect(editor).toHaveCount(0)
        await expect(btn('영역 캡처')).toBeFocused()
      }
      // 화면 끝에서 돌린 모자이크·흐림에도 원문이 비치지 않는다. 화면 왼쪽 끝에 줄무늬를 두고 확인한다.
      const mid = Math.round(view.height / 2)
      await page.evaluate((top) => {
        const strip = document.createElement('div')
        strip.id = 'capture-strip'
        strip.style.cssText = `position:fixed;left:0;top:${top}px;width:30px;height:200px;z-index:50;pointer-events:none;background:repeating-linear-gradient(#000 0 3px,#fff 3px 6px)`
        document.body.append(strip)
      }, mid - 100)
      await click('영역 캡처')
      await expect(editor).toBeVisible()
      await drag(
        [Math.round(view.width * 0.9), Math.round(view.height * 0.8)],
        [0, Math.round(view.height * 0.2)],
      )
      const stripes = () =>
        editor.locator('canvas').evaluate((canvas, y) => {
          const k = canvas.width / canvas.getBoundingClientRect().width
          const { data, width, height } = canvas.getContext('2d').getImageData(0, y * k, 8 * k, 24 * k)
          let most = 0
          for (let n = width * 4; n < width * height * 4; n += 4)
            most = Math.max(most, Math.abs(data[n] - data[n - width * 4]))
          return most
        }, mid - 12)
      assert.ok((await stripes()) > 150, '줄무늬가 캡처되지 않았습니다')
      await click('모자이크', bar)
      // 화면 왼쪽 끝에 붙은 작은 표시도 회전 손잡이가 안쪽을 덮지 않아 다시 옮길 수 있다.
      await drag([26, mid + 10], [0, mid - 10])
      await page.mouse.click(13, mid)
      const tight = await editor.locator('.mc-held').boundingBox()
      await drag([13, mid], [53, mid])
      const shiftedBox = await editor.locator('.mc-held').boundingBox()
      assert.deepEqual([shiftedBox.x - tight.x, shiftedBox.width].map(Math.round), [
        40,
        Math.round(tight.width),
      ])
      for (let n = 0; n < 2; n++) await page.keyboard.press('Control+z')
      // 마지막에 고른 방식을 기억하므로 기본값인 흐림으로 끝낸다.
      for (const mode of ['모자이크', '흐림']) {
        await click(mode, editor.getByRole('group', { name: '도구 설정' }))
        await drag([90, mid + 50], [0, mid - 50])
        await page.mouse.click(45, mid)
        const knob = await middle(grab('turn'))
        await drag(knob, [knob[0] + 40, knob[1] + 16])
        assert.ok((await stripes()) < 40, mode + ': 돌린 표시 가장자리로 원문이 비칩니다')
        await page.keyboard.press('Control+z')
        await page.keyboard.press('Control+z')
      }
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
      await page.evaluate(() => document.querySelector('#capture-strip')?.remove())
      // 처음 영역을 고르다 바로 손을 떼도 마지막 위치까지 고른다.
      await click('영역 캡처')
      await expect(editor).toBeVisible()
      await flick([1, 1], [view.width - 1, view.height - 1])
      const full = await editor.locator('.mc-sel').boundingBox()
      assert.deepEqual(
        [full.width, full.height].map(Math.round),
        [view.width - 2, view.height - 2],
        '빠르게 떼면 영역이 덜 골라집니다',
      )
      // 위아래에 자리가 없는 긴 표시는 회전 손잡이를 왼쪽, 왼쪽도 없으면 오른쪽에 둔다.
      await click('모자이크', bar)
      for (const left of [250, 4]) {
        await drag([left, 38], [left + 60, view.height - 10])
        await page.mouse.click(left + 30, mid)
        const [kx, ky] = await middle(grab('turn'))
        assert.equal(Math.round(kx), left === 4 ? 90 : 224, '회전 손잡이가 빈 옆자리에 있지 않습니다')
        assert.ok(Math.abs(ky - (view.height + 28) / 2) <= 1)
        await page.keyboard.press('Control+z')
      }
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
      // 도구 막대가 영역 위로 올라가면 위쪽 끝 표시의 회전 손잡이는 막대를 피해 아래에 둔다.
      await click('영역 캡처')
      await expect(editor).toBeVisible()
      await drag([20, 260], [view.width - 20, view.height - 20])
      await click('모자이크', bar)
      await drag([view.width - 120, 266], [view.width - 60, 326])
      await page.mouse.click(view.width - 90, 296)
      const dodged = await middle(grab('turn'))
      assert.deepEqual(dodged.map(Math.round), [view.width - 90, 352], '회전 손잡이가 도구 막대에 가려집니다')
      const flat = await editor.locator('.mc-held').getAttribute('style')
      await drag(dodged, [dodged[0] + 40, dodged[1] - 10])
      assert.notEqual(
        await editor.locator('.mc-held').getAttribute('style'),
        flat,
        '표시가 돌아가지 않습니다',
      )
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
    }
  }
  // 한 번만 실패시킨다.
  const breakCapture = () =>
    page.evaluate(() => {
      const serialize = XMLSerializer.prototype.serializeToString
      XMLSerializer.prototype.serializeToString = () => {
        XMLSerializer.prototype.serializeToString = serialize
        throw new Error('capture test')
      }
    })
  // 대화방을 다시 열면 준비 실패 문구가 사라지고, 메시지를 불러오기 전에는 작성창과 함께 캡처도 잠긴다.
  // 다시 열면 읽음 위치가 바뀌므로 대화방을 이미 다시 연 뒤의 순서에서 확인한다.
  async function checkCaptureReentry() {
    await width(1440)
    const draft = page.getByLabel('메시지 보내기')
    const failure = page.locator('.msw-capture-error')
    await breakCapture()
    await click('영역 캡처')
    await expect(failure).toBeVisible()
    const opened = Promise.withResolvers()
    const history = /\/v1\/rooms\/launch\/messages(\?|$)/
    const hold = async (route) => {
      if (route.request().method() === 'GET') await opened.promise
      await route.fallback()
    }
    await page.route(history, hold)
    try {
      await width(390)
      await click('대화 목록')
      await click(/신규 서비스 출시 준비/)
      await expect(failure).toHaveCount(0)
      await expect(draft).toBeDisabled()
      await expect(btn('영역 캡처')).toBeDisabled()
    } finally {
      opened.resolve()
      await page.unroute(history, hold)
    }
    await expect(btn('영역 캡처')).toBeEnabled()
    await width(1440)
  }
  // 화면 준비 중에는 캡처 아이콘 자리에 진행 표시, 준비 실패 문구는 다시 시도·입력 때 지운다.
  async function checkCaptureStates() {
    await width(1440)
    const editor = page.getByRole('dialog', { name: '영역 캡처' })
    const draft = page.getByLabel('메시지 보내기')
    const failure = page.locator('.msw-capture-error')
    // 화면을 그림으로 옮기는 마지막 단계(이미지 해독)를 붙잡아 준비 중 상태를 본다.
    await page.evaluate(() => {
      const decode = HTMLImageElement.prototype.decode
      const gate = new Promise((resolve) => {
        window.__openCapture = () => {
          HTMLImageElement.prototype.decode = decode
          resolve()
        }
      })
      HTMLImageElement.prototype.decode = function () {
        return gate.then(() => decode.call(this))
      }
    })
    await click('영역 캡처')
    const busy = btn('화면 준비 중')
    await expect(busy).toBeDisabled()
    await expect(busy).toHaveAttribute('aria-busy', 'true')
    await expect(busy.locator('.msw-capture-spinner')).toBeVisible()
    await expect(busy.locator('svg')).toHaveCount(0)
    await page.evaluate(() => window.__openCapture())
    await expect(editor).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    // 편집 창이 보이기 전에 초점을 옮겨야 뜨자마자 누른 Esc가 사라지지 않는다.
    // 늦게 옮겨도 대부분은 티가 나지 않으므로, 화면을 처음 그리는 순간에 이미 옮겼는지 확인한다.
    for (const size of [390, 1440]) {
      await width(size)
      await page.evaluate(() => {
        const getContext = HTMLCanvasElement.prototype.getContext
        window.__captureFocused = undefined
        HTMLCanvasElement.prototype.getContext = function (...args) {
          const dialog = this.closest('[role="dialog"]')
          if (dialog) {
            HTMLCanvasElement.prototype.getContext = getContext
            window.__captureFocused = dialog.contains(document.activeElement)
          }
          return getContext.apply(this, args)
        }
      })
      await click('영역 캡처')
      await expect(editor).toBeVisible()
      assert.equal(
        await page.evaluate(() => window.__captureFocused),
        true,
        `${size}px: 캡처 편집 창을 그릴 때 초점이 창 밖에 있습니다`,
      )
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
    }
    // 캡처할 때마다 한글 글꼴 120여 조각을 모두 받으면 느려진다. 화면에 쓰인 조각만 받고 다시 쓴다.
    const fonts = []
    const onFont = (request) => request.url().includes('.woff2') && fonts.push(request.url())
    page.on('request', onFont)
    await click('영역 캡처')
    await expect(editor).toBeVisible()
    page.off('request', onFont)
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    assert.deepEqual(fonts, [], '이미 받은 글꼴을 캡처할 때 다시 받았습니다')
    await breakCapture()
    await click('영역 캡처')
    await expect(failure).toHaveText('화면을 준비하지 못했어요. 다시 시도해 주세요.')
    await draft.pressSequentially('네')
    await expect(failure).toHaveCount(0)
    await draft.fill('')
    await breakCapture()
    await click('영역 캡처')
    await expect(failure).toBeVisible()
    await click('영역 캡처')
    await expect(editor).toBeVisible()
    await expect(failure).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
  }
  try {
    if (sampleNotifications) await simulatePush(page)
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
      await click('비밀번호 찾기')
      await expect(page.getByLabel('아이디', { exact: true })).toHaveAccessibleDescription('')
      await click('로그인으로 돌아가기')
      await expect(page.getByLabel('아이디', { exact: true })).toBeFocused()
    }
    await expect(page.getByText('시범 환경', { exact: false })).toHaveCount(0)
    const loginId = page.locator('[name=email]')
    await expect(loginId).toHaveAttribute('type', 'text')
    await loginId.fill(owner && !large ? alias : address(alias))
    await page.locator('[name=password]').fill(keys[alias])
    await click('로그인')
    if (owner) {
      // Each run starts with no app, so the whole registration is shown once.
      await page.locator('.mx-qr').waitFor()
      await inspect('operator-enroll')
      await click('설정 키 직접 입력')
      const digits = page.getByLabel('인증 앱의 6자리 숫자')
      const secret = (await page.locator('.mx-setup-key code').innerText()).replace(/\s/g, '')
      await digits.fill(appCode(secret))
      await click('등록')
      await page.locator('.mx-codes').waitFor()
      await inspect('operator-codes')
      await click('저장했어요')
    }
    await btn(owner ? '고객사 등록' : '오늘 일정 전체 보기').waitFor()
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
      await expect(dialog.locator('[name=password]')).toBeVisible()
      await expect(dialog.locator('[name=reason]')).toHaveCount(0)
      await inspect('review')
      await click('이전', dialog)
      await expect(dialog.locator('[name=slug]')).toHaveValue('moa')
      await page.keyboard.press('Escape')
      await click('나가기')
      await expect(dialog).toHaveCount(0)
      await companyDetails()
      await item('events', '운영 기록')
      await page.locator('.ma-log-row').first().click()
      await expect(dialog).toHaveAccessibleName('운영 기록 상세')
      await item('event-log', undefined, true)
      await click(/내 프로필/)
      await item('ops-settings', '개인 설정', true)
    } else {
      await expect(page.locator('.home-columns')).toBeVisible()
      await item('today')
      await homeLayout({ page, origin, inspect })
      if (!visual) await menuOrderLayout({ page, origin, inspect })
      if (!visual) await missedShiftsLayout({ page, origin, inspect })
      if (!visual) await overtimeLayout({ page, origin, inspect })
      if (!visual) await autoClockOutLayout({ page, origin, inspect })
      await item('start', '대화')
      await item('new-room', '새 대화', true)
      // One checklist decides the kind; a second person opens the optional room name.
      await click('새 대화')
      await dialog.first().waitFor()
      const people = dialog.getByRole('checkbox')
      await people.nth(0).check()
      await expect(btn('1:1 대화 시작', dialog)).toBeEnabled()
      await expect(dialog.getByLabel('대화방 이름')).toHaveCount(0)
      await people.nth(1).check()
      await expect(btn('그룹 대화 시작', dialog)).toBeEnabled()
      await inspect('new-room-group')
      await page.keyboard.press('Escape')
      await click('나가기')
      await expect(dialog).toHaveCount(0)
      // Room menu: right click or Shift+F10 on PC, a bottom sheet on phones.
      const roomRow = btn(/신규 서비스 출시 준비/)
      const roomMenu = page.getByRole('menu')
      await roomRow.click({ button: 'right' })
      await expect(roomMenu.getByRole('menuitem', { name: '상단 고정' })).toBeInViewport()
      await expect(roomMenu.getByRole('menuitemradio', { name: '모든 메시지' })).toHaveAttribute(
        'aria-checked',
        'true',
      )
      await expect(roomMenu.getByRole('menuitem', { name: '대화방 나가기' })).toBeInViewport()
      await page.keyboard.press('Escape')
      await expect(roomMenu).toHaveCount(0)
      // The closed menu hands focus back on a timer; a menu opened before that loses it.
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)))
      await roomRow.focus()
      await page.keyboard.press('Shift+F10')
      // Keyboard users move with the arrows; the menu first focuses its first item.
      const renameItem = roomMenu.getByRole('menuitem', { name: '대화방 이름 변경' })
      await expect(roomMenu.getByRole('menuitem', { name: '상단 고정' })).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(renameItem).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(dialog).toHaveAccessibleName('대화방 이름 변경')
      await expect(dialog.getByLabel('대화방 이름')).toHaveValue('신규 서비스 출시 준비')
      await inspect('room-rename')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await roomRow.click({ button: 'right' })
      const leaveItem = roomMenu.getByRole('menuitem', { name: '대화방 나가기' })
      await expect(leaveItem).toBeInViewport()
      await leaveItem.click()
      await expect(dialog).toHaveAccessibleName('대화방을 나갈까요?')
      await expect(btn('나가기', dialog)).toBeVisible()
      await inspect('room-leave')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await width(390)
      // With nothing unread, the wide screen has already opened the last conversation.
      if (await btn('대화 목록').isVisible()) await click('대화 목록')
      await roomRow.click({ button: 'right' })
      const sheet = page.locator('.msw-room-sheet')
      await expect(sheet.getByRole('heading', { name: '신규 서비스 출시 준비' })).toBeVisible()
      for (const name of ['상단 고정', '대화방 이름 변경', '알림 끄기', '대화방 나가기'])
        await expect(btn(name, sheet)).toBeInViewport()
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        '대화방 시트가 가로로 넘치면 안 됩니다',
      )
      await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
      await width(1440)
      await item('chat', /신규 서비스 출시 준비/)
      await checkCapture()
      await checkCaptureStates()
      // Participants and invitation share one dialog, without a notice box.
      // Focus follows each step because the button just pressed disappears.
      await click(/^참여자 \d+명$/)
      await expect(dialog).toHaveAccessibleName('대화 참여자')
      await inspect('chat-people')
      await click('참여자 초대', dialog)
      await expect(dialog).toHaveAccessibleName('참여자 초대')
      await expect(dialog.getByRole('searchbox', { name: '이름 검색' })).toBeFocused()
      await expect(dialog.locator('.mg-notice')).toHaveCount(0)
      await expect(btn('초대', dialog)).toBeDisabled()
      await inspect('chat-invite')
      await click('뒤로', dialog)
      await expect(dialog).toHaveAccessibleName('대화 참여자')
      await expect(btn('참여자 초대', dialog)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      const history = page.locator('.msw-history')
      const latest = page.locator('.msw-latest')
      const distance = () => history.evaluate((box) => box.scrollHeight - box.clientHeight - box.scrollTop)
      await width(390)
      if (await latest.isVisible()) await latest.click()
      await expect.poll(distance).toBeLessThanOrEqual(1)
      await width(320)
      await expect.poll(distance).toBeLessThanOrEqual(1)
      await expect(latest).toBeHidden()
      // 최신 메시지는 맨 아래에서 24px 이내면 숨고, 넘으면 보인다. 목록 위에 떠서
      // 보이고 숨는 동안 목록 높이가 그대로여야 맨 아래 근처에서 버튼이 남지 않는다.
      const gap = (value) =>
        history.evaluate((box, value) => {
          box.scrollTop = box.scrollHeight - box.clientHeight - value
        }, value)
      const listHeight = () => history.evaluate((box) => box.clientHeight)
      for (const w of [1440, 390]) {
        await width(w)
        const room = await history.evaluate((box) => box.scrollHeight - box.clientHeight)
        if (w === 1440 && room < 60) continue
        assert.ok(room >= 60, `${w}px 대화 목록이 스크롤되지 않아 최신 메시지 판정을 확인할 수 없습니다`)
        const height = await listHeight()
        await gap(24)
        await nextPaint()
        await page.waitForTimeout(100)
        assert.equal(await latest.isVisible(), false, `${w}px 맨 아래 24px 이내인데 최신 메시지가 보입니다`)
        await gap(40)
        await expect(latest).toBeVisible()
        assert.equal(await listHeight(), height, `${w}px 최신 메시지가 목록 높이를 바꿉니다`)
        await gap(10)
        await expect(latest).toBeHidden()
        assert.equal(await listHeight(), height, `${w}px 최신 메시지가 목록 높이를 바꿉니다`)
        await gap(0)
        await expect.poll(distance).toBeLessThanOrEqual(1)
      }
      // 크기가 바뀌면 읽던 위치를 지키고, 그 위치에서 24px 기준으로 버튼을 다시 판정한다.
      await gap(40)
      await expect(latest).toBeVisible()
      await width(1440)
      await nextPaint()
      if ((await distance()) > 24) await expect(latest).toBeVisible()
      else await expect(latest).toBeHidden()
      await width(390)
      await history.evaluate((box) => {
        box.scrollTop = 0
      })
      await latest.click()
      await expect(latest).toBeHidden()
      await expect.poll(distance).toBeLessThanOrEqual(1)
      await width(320)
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
      const keyword = page.getByLabel('구성원·대화방·메시지 검색')
      await keyword.fill('확인 메일')
      const hit = page
        .getByRole('region', { name: '검색 결과', exact: true })
        .getByRole('button')
        .filter({ hasText: '확인 메일' })
        .first()
      await hit.waitFor()
      await inspect('message-search')
      await width(390)
      await hit.click()
      const source = page.locator('[data-source=true]').filter({ hasText: '확인 메일' })
      await expect(source).toBeFocused()
      await click('이 대화에서 검색')
      const find = page.getByRole('complementary', { name: '이 대화에서 검색' })
      const findText = find.getByLabel('이 대화에서 검색')
      await findText.fill('찾을 수 없는 낱말')
      await expect(find.getByText('검색 결과가 없어요.')).toBeVisible()
      await inspect('chat-find-empty')
      await findText.fill('확인 메일')
      await find.getByRole('button').filter({ hasText: '확인 메일' }).first().waitFor()
      await inspect('chat-find')
      // The panel must not squeeze the composer beside it.
      await width(1440)
      await expect(btn('메시지 전송')).toBeInViewport({ ratio: 1 })
      await width(390)
      await click('검색 닫기', find)
      await click('메시지 메뉴', source)
      await page.getByRole('menuitem', { name: '답장' }).click()
      await btn('답장 취소').waitFor()
      await inspect('message-reply')
      const chatDraft = page.getByLabel('메시지 보내기')
      for (const w of [1440, 390]) {
        await width(w)
        const normal = await chatDraft.evaluate((field) => field.clientHeight)
        await chatDraft.fill('첫 줄\n다음 줄\n세 번째 줄\n네 번째 줄')
        await expect(chatDraft).toBeInViewport()
        assert.ok(
          await chatDraft.evaluate((field, emptyHeight) => {
            return field.clientHeight > emptyHeight * 2 && field.scrollHeight - field.clientHeight <= 1
          }, normal),
          '네 줄 초안이 입력창 안에 모두 보여야 합니다',
        )
        await expect(btn('메시지 전송')).toBeInViewport()
        await chatDraft.fill('')
      }
      await width(1440)
      await click('답장 취소')
      await expect(btn('답장 취소')).toBeHidden()
      // Let the composer reclaim focus before clearing the search field.
      await expect(page.getByLabel('메시지 보내기')).toBeFocused()
      // Typing @ in a group lists this room's participants, @모두 first, above the composer.
      const composer = page.getByLabel('메시지 보내기')
      // 그룹 대화 작성창은 목록이 닫혀 있어도 콤보 상자로 읽힌다.
      await expect(page.getByRole('combobox', { name: '메시지 보내기' })).toHaveAttribute(
        'aria-expanded',
        'false',
      )
      await expect(composer).toHaveAttribute('aria-haspopup', 'listbox')
      await composer.pressSequentially('확인 부탁해요 @')
      const mentionList = page.getByRole('listbox', { name: '멘션할 참여자' })
      await expect(composer).toHaveAttribute('aria-expanded', 'true')
      await expect(composer).toHaveAttribute('aria-controls', await mentionList.getAttribute('id'))
      await expect(mentionList.getByRole('option').first()).toContainText('모두')
      await expect(mentionList.getByRole('option').first()).toContainText(/이 대화방 참여자 \d+명에게 알려요/)
      await inspect('mention-pick', false)
      await composer.focus()
      await composer.press('ArrowDown')
      await composer.press('Enter')
      await expect(mentionList).toHaveCount(0)
      await expect(composer).toHaveValue(/^확인 부탁해요 @\S+ $/)
      await expect(composer).toHaveAttribute('aria-expanded', 'false')
      await expect(composer).not.toHaveAttribute('aria-activedescendant', /./)
      // 고른 뒤 목록이 닫혀도 넣은 이름은 화면 읽기로만 알린다.
      const mentionSaid = page.locator('.msw-mention-host > .msw-sr')
      await expect(mentionSaid).toHaveText(/^@\S+ 넣음/)
      await composer.pressSequentially('@')
      await expect(mentionList.getByRole('option').first()).toContainText('모두')
      await composer.press('Enter')
      await expect(composer).toHaveValue(/^확인 부탁해요 @\S+ @모두 $/)
      await expect(mentionSaid).toHaveText(/^@모두 넣음, 참여자 \d+명에게 알려요$/)
      await composer.fill('')
      // Editing reuses the composer: the original text, a labelled save button and Esc to cancel.
      const own = page.getByRole('article', { name: '내 메시지' }).filter({ hasText: '메일 제목도' })
      const toolPositions = new Map()
      for (const w of [1440, 390]) {
        await width(w)
        const attach = await page.locator('.msw-attach .mg-file-picker').boundingBox()
        const emoji = await btn('이모지').boundingBox()
        assert.ok(attach && emoji, '첨부와 이모지 버튼이 보여야 합니다')
        toolPositions.set(w, { attach: attach.x, emoji: emoji.x })
      }
      await width(1440)
      await click('메시지 메뉴', own)
      await page.getByRole('menuitem', { name: '메시지 수정' }).click()
      const editField = page.getByLabel('수정할 내용')
      await expect(editField).toBeFocused()
      await expect(editField).toHaveValue(/메일 제목도/)
      await inspect('message-edit')
      for (const w of [1440, 390]) {
        await width(w)
        const attachment = btn('파일 첨부')
        await expect(attachment).toBeDisabled()
        await expect(attachment).toBeInViewport()
        const attach = await attachment.boundingBox()
        const emoji = await btn('이모지').boundingBox()
        const before = toolPositions.get(w)
        assert.ok(attach && emoji && before)
        assert.ok(
          Math.abs(attach.x - before.attach) <= 1 && Math.abs(emoji.x - before.emoji) <= 1,
          '편집하면서 첨부와 이모지 버튼의 가로 위치가 바뀌면 안 됩니다',
        )
        await expect(page.locator('.msw-answer span')).toHaveCSS('white-space', 'nowrap')
        await editField.fill('')
        await expect(btn('저장')).toBeDisabled()
        await expect(page.getByText(/지우려면 메시지 삭제를 이용해요/)).toBeInViewport()
        await editField.fill('메일 제목은 서비스 이름으로 시작하게 바꾸고 오늘 오후에 공유할게요.')
        await expect(btn('저장')).toBeInViewport()
        await expect(btn('수정 취소')).toBeInViewport()
      }
      await width(1440)
      await editField.press('Escape')
      await expect(chatDraft).toBeFocused()
      await expect(own).toContainText('제가 메일 제목도')
      await keyword.clear()
      await expect(keyword).toHaveValue('')
      await expect(page.getByRole('group', { name: '대화 읽음 상태' })).toBeVisible()
      // Fail only the outgoing POST. The fixture must not persist a real message.
      const pending = Promise.withResolvers()
      await page.route(
        origin + '/v1/rooms/*/messages',
        async (route) => {
          await pending.promise
          await route.abort('internetdisconnected')
        },
        { times: 1 },
      )
      const longText = '제안서의 각 항목을 검토한 후 의견을 전달해 주세요. '.repeat(32)
      await chatDraft.fill(longText)
      await click('메시지 전송')
      try {
        await expect(page.locator('.msw-sending')).toBeInViewport()
        await expect(page.locator('.msw-outgoing')).toContainText(longText.trim())
      } finally {
        pending.resolve()
      }
      // The failed message stays where it was written. Its icon menu resends or deletes it.
      const failed = page.locator('.msw-outgoing[data-state="failed"]')
      const failMenu = btn('전송 실패, 메뉴 열기')
      const items = page.getByRole('menuitem')
      for (const w of [1440, 390, 320]) {
        await width(w)
        await expect(failed).toContainText(longText.trim())
        await expect(failed.getByRole('alert')).toBeVisible()
        await failMenu.scrollIntoViewIfNeeded()
        await expect(failMenu).toBeInViewport({ ratio: 0.99 })
        await expect(btn('메시지 전송')).toBeInViewport({ ratio: 0.99 })
        await expect(chatDraft).toBeInViewport({ ratio: 0.99 })
        await failMenu.click()
        await expect(items).toHaveText(['다시 보내기', '삭제'])
        for (const item of await items.all()) await expect(item).toBeInViewport({ ratio: 0.99 })
        await page.keyboard.press('Escape')
        await expect(failMenu).toBeFocused()
      }
      await failMenu.click()
      await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
      await expect(page.locator('.msw-outgoing')).toHaveCount(0)
      await expect(chatDraft).toBeFocused()
      // A rejected message can always be edited. Anything already in the composer is kept until confirmed.
      await page.route(
        origin + '/v1/rooms/*/messages',
        (route) =>
          route.fulfill({
            status: 422,
            contentType: 'application/problem+json',
            json: { status: 422, code: 'VALIDATION_FAILED', title: '보낼 수 없어요.' },
          }),
        { times: 1 },
      )
      await chatDraft.fill('거절된 메시지')
      await click('메시지 전송')
      await expect(failed).toContainText('거절된 메시지')
      await chatDraft.fill('새로 쓰던 글')
      const editFailed = async () => {
        await failMenu.click()
        await expect(items).toHaveText(['수정', '삭제'])
        await page.getByRole('menuitem', { name: '수정', exact: true }).click()
        await expect(dialog).toHaveAccessibleName('쓰던 내용을 변경할까요?')
      }
      await editFailed()
      await click('취소', dialog)
      await expect(dialog).toHaveCount(0)
      await expect(failMenu).toBeFocused()
      await expect(chatDraft).toHaveValue('새로 쓰던 글')
      await editFailed()
      await click('변경', dialog)
      await expect(page.locator('.msw-outgoing')).toHaveCount(0)
      await expect(chatDraft).toHaveValue('거절된 메시지')
      await expect(chatDraft).toBeFocused()
      await chatDraft.fill('')
      // One ⋯ per message. The confirmed order, with edit and delete only on my own message.
      const thread = page.locator('.msw-thread')
      for (const name of ['답장', '업무 만들기'])
        await expect(thread.getByRole('button', { name, exact: true })).toHaveCount(0)
      const menuItems = page.getByRole('menuitem')
      await click('메시지 메뉴', source)
      await expect(menuItems).toHaveText(['답장', '전달', '공지로 등록', '업무 만들기'])
      await page.keyboard.press('Escape')
      await click('메시지 메뉴', own)
      await expect(menuItems).toHaveText([
        '답장',
        '전달',
        '공지로 등록',
        '업무 만들기',
        '메시지 수정',
        '메시지 삭제',
      ])
      for (const w of [1440, 390]) {
        await width(w)
        await expect(page.getByRole('menuitem', { name: '메시지 삭제' })).toBeInViewport()
      }
      await page.keyboard.press('Escape')
      if (!visual) {
        await width(1440)
        await click('메시지 메뉴', source)
        await page.getByRole('menuitem', { name: '업무 만들기' }).click()
        await inspect('from-chat')
        await click('상세 설정', dialog)
        await item('from-chat-more', undefined, true)
        await width(390)
      }
      // The menu clicks above leave the list where each menu opened, and a wider
      // window keeps that reading position. Return with 최신 메시지 from the top so
      // the conversation behind the forward dialog is the latest message in every run.
      await history.evaluate((box) => {
        box.scrollTop = 0
      })
      await latest.click()
      await expect(latest).toBeHidden()
      await expect.poll(distance).toBeLessThanOrEqual(1)
      await width(1440)
      // Forwarding: empty search, multi-select count and a failed send that keeps the choice.
      await click('메시지 메뉴', source)
      await page.getByRole('menuitem', { name: '전달' }).click()
      await dialog.waitFor()
      await expect(dialog.getByText(/의 메시지$/)).toBeVisible()
      await expect(btn('전달', dialog)).toBeDisabled()
      const forwardSearch = dialog.getByRole('searchbox', { name: '대화방·이름 검색' })
      await expect(forwardSearch).toBeFocused()
      await forwardSearch.fill('찾을 수 없는 이름')
      await expect(dialog.getByText('검색 결과가 없어요.')).toBeVisible()
      await forwardSearch.clear()
      const picks = dialog.getByRole('checkbox')
      await picks.nth(0).check()
      await picks.nth(1).check()
      await expect(btn('2곳에 전달', dialog)).toBeEnabled()
      await inspect('message-forward')
      let release
      const held = new Promise((resolve) => {
        release = resolve
      })
      await page.route(
        origin + '/v1/rooms/*/messages/*/forwards',
        async (route) => {
          await held
          await route.abort('internetdisconnected')
        },
        {
          times: 1,
        },
      )
      await click('2곳에 전달', dialog)
      // Nobody can be added to or taken off a message that is already being sent.
      await expect(picks.nth(0)).toBeDisabled()
      await expect(forwardSearch).toBeDisabled()
      release()
      await expect(dialog.getByRole('alert')).toBeVisible()
      await expect(picks.nth(0)).toBeChecked()
      await expect(btn('2곳에 전달', dialog)).toBeEnabled()
      await click('취소', dialog)
      await expect(dialog).toHaveCount(0)
      // Up to 20 rooms: the rest are dimmed and one line says so. Extra rooms come from a stubbed list.
      const manyRooms = async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        const response = await route.fetch()
        const json = await response.json()
        const list = Array.isArray(json) ? json : json.items
        const base = list.find((item) => item.kind === 'group')
        for (let n = 1; n <= 21; n++)
          list.push({ ...base, id: `forward-limit-${n}`, name: `전달 한도 ${n}`, unreadCount: 0 })
        await route.fulfill({ response, json })
      }
      const roomList = (url) => url.pathname === '/v1/rooms'
      await page.route(roomList, manyRooms)
      await page.reload()
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      await click('메시지 메뉴', own)
      await page.getByRole('menuitem', { name: '전달' }).click()
      await dialog.waitFor()
      const roomPicks = dialog.getByRole('checkbox', { name: /대화방$/ })
      const roomLimit = dialog.getByText('대화방은 20곳까지 고를 수 있어요.')
      await expect(roomLimit).toHaveCount(0)
      for (let n = 0; n < 20; n++) await roomPicks.nth(n).check()
      await expect(roomLimit).toBeVisible()
      await expect(roomPicks.nth(20)).toBeDisabled()
      await expect(btn('20곳에 전달', dialog)).toBeEnabled()
      await roomPicks.nth(0).uncheck()
      await expect(roomLimit).toHaveCount(0)
      await expect(roomPicks.nth(20)).toBeEnabled()
      await click('취소', dialog)
      await page.unrouteAll({ behavior: 'wait' })
      await page.reload()
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      await expect(chatDraft).toBeVisible()
      // Room notice: one line under the header, unfolded in place, and the room information
      // with an empty past list and failures that keep the dialog. Stubs keep the sample data.
      const noticeBody = [
        '[홈페이지 공개 안내]',
        '12/21(월) 오전 10시 공개 예정이에요. 신청 완료 문구 최종본은 금요일까지 확정해 주세요.',
        ...Array.from(
          { length: 24 },
          (_, n) => `${n + 1}. 확인 메일 제목과 본문, 안내 문구를 한 번 더 점검해 주세요.`,
        ),
      ].join('\n')
      let noticeRoom
      const withNotice = async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        const response = await route.fetch()
        const json = await response.json()
        const room = (Array.isArray(json) ? json : json.items).find(
          (item) => item.name === '신규 서비스 출시 준비',
        )
        noticeRoom = room.id
        room.notice = {
          id: 'layout-notice',
          roomId: room.id,
          body: noticeBody,
          authorId: room.memberIds[0],
          postedAt: '2026-12-14T02:50:00.000Z',
          version: 1,
          current: true,
        }
        await route.fulfill({ response, json })
      }
      const noticeList = (url) => /^\/v1\/rooms\/[^/]+\/notices$/.test(url.pathname)
      // Past notices: none at first, then 21 where the second page fails once.
      let pastNotices = 0
      let pageFailures = 0
      const pastNotice = (n) => ({
        id: `layout-past-${n}`,
        roomId: noticeRoom,
        body: `${n + 1}번째 지난 공지예요. 확인 메일 제목과 본문을 한 번 더 점검해 주세요.`,
        authorId: 'x',
        postedAt: new Date(Date.parse('2026-12-01T01:00:00.000Z') - n * 3600000).toISOString(),
        endedAt: '2026-12-14T02:00:00.000Z',
        version: 1,
        current: false,
      })
      const listNotices = (route) => {
        if (route.request().method() !== 'GET') return route.abort('internetdisconnected')
        const later = new URL(route.request().url()).searchParams.has('cursor')
        if (later && pageFailures-- > 0) return route.abort('internetdisconnected')
        const items = Array.from({ length: pastNotices }, (_, n) => pastNotice(n))
        return route.fulfill({
          json: {
            current: {
              id: 'layout-notice',
              roomId: noticeRoom,
              body: noticeBody,
              authorId: 'x',
              postedAt: '2026-12-14T02:50:00.000Z',
              version: 1,
              current: true,
            },
            pastCount: pastNotices,
            items: later ? items.slice(20) : items.slice(0, 20),
            nextCursor: !later && pastNotices > 20 ? 'layout-next' : null,
          },
        })
      }
      await page.route(roomList, withNotice)
      await page.route(noticeList, listNotices)
      await page.reload()
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      const noticeBar = page.getByRole('region', { name: '공지' })
      const noticeLine = noticeBar.locator('.msw-room-notice-line')
      for (const w of [1440, 390]) {
        await width(w)
        await expect(noticeBar).toBeVisible()
        const folded = await noticeLine.evaluate((el) => el.getBoundingClientRect().height)
        expect(folded).toBeLessThan(60)
        await click('공지 펼치기', noticeBar)
        await expect(btn('공지 접기', noticeBar)).toHaveAttribute('aria-expanded', 'true')
        const unfolded = await noticeBar.evaluate((el) => el.getBoundingClientRect().height)
        expect(unfolded).toBeGreaterThan(folded)
        expect(unfolded).toBeLessThanOrEqual(page.viewportSize().height * 0.4 + 30)
        await expect(chatDraft).toBeInViewport()
        await click('공지 접기', noticeBar)
        await expect(btn('공지 펼치기', noticeBar)).toBeVisible()
      }
      await width(1440)
      await noticeLine.click()
      await expect(dialog).toHaveAccessibleName('대화방 정보')
      await expect(dialog.getByText('현재 공지')).toBeVisible()
      await inspect('room-info')
      // Taking it down fails: the dialog and the notice stay with a message.
      await click('내리기', dialog)
      await expect(dialog.getByRole('alert')).toBeVisible()
      // The dialog hides the rest of the page from assistive technology; the line is still there.
      await expect(page.locator('.msw-room-notice')).toHaveCount(1)
      await click(/^지난 공지/, dialog)
      await expect(dialog).toHaveAccessibleName('지난 공지')
      await expect(dialog.getByText('지난 공지가 없어요.')).toBeVisible()
      // Reaching the end loads the next page by itself. A failure keeps the list and
      // waits for 다시 시도, which then brings the last notice.
      pastNotices = 21
      pageFailures = 1
      await page.keyboard.press('Escape')
      await noticeLine.click()
      await click(/^지난 공지/, dialog)
      const pastItems = dialog.locator('.msw-room-notice-past li')
      await expect(pastItems).toHaveCount(20)
      await dialog.locator('.msw-list-end').scrollIntoViewIfNeeded()
      await expect(dialog.getByRole('alert')).toHaveText('불러오지 못했어요.')
      await expect(pastItems).toHaveCount(20)
      await expect(btn('더 보기', dialog)).toHaveCount(0)
      await inspect('notice-past-error', false)
      await width(1440)
      await click('다시 시도', dialog)
      await expect(pastItems).toHaveCount(21)
      await expect(dialog.locator('.msw-list-end')).toHaveCount(0)
      await expect(dialog.getByText('지난 공지 1개를 더 불러왔어요.')).toBeAttached()
      await click('대화방 정보', dialog)
      await click('새 공지 작성', dialog)
      await expect(dialog).toHaveAccessibleName('공지 작성')
      await expect(btn('등록', dialog)).toBeDisabled()
      await dialog.getByLabel('공지 내용').fill('긴 공지 '.repeat(200).slice(0, 1000))
      await expect(dialog.getByText('1,000 / 1,000')).toBeVisible()
      await inspect('notice-write', false)
      // A failed post keeps the text for another try.
      await click('등록', dialog)
      await expect(dialog.getByRole('alert')).toBeVisible()
      await expect(dialog.getByLabel('공지 내용')).not.toHaveValue('')
      await click('취소', dialog)
      await expect(dialog).toHaveAccessibleName('대화방 정보')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      // The header button opens the same room information; on a phone it fills the screen.
      await width(390)
      await click('대화방 정보')
      await expect(dialog).toHaveAccessibleName('대화방 정보')
      const sheetWidth = await dialog.evaluate((el) => el.getBoundingClientRect().width)
      expect(sheetWidth).toBeGreaterThanOrEqual(389)
      await page.keyboard.press('Escape')
      await width(1440)
      await page.unrouteAll({ behavior: 'wait' })
      await page.reload()
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      await expect(chatDraft).toBeVisible()
      await expect(page.getByRole('region', { name: '공지' })).toHaveCount(0)
      // A colleague calls everyone with @모두: the line is tinted, the room shows @ and the
      // bell says so. Stubbed responses keep the sample data and later screens unchanged.
      const callAll = async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        const path = new URL(route.request().url()).pathname
        if (path === '/v1/notifications') {
          const item = {
            id: 'mention-sample',
            kind: 'message',
            targetId: 'm5',
            createdAt: visual ? visualInstant : new Date().toISOString(),
            read: false,
            category: 'group',
            roomId: 'launch',
            seq: 5,
            subject: '신규 서비스 출시 준비 · 이윤서',
            mention: true,
          }
          return route.fulfill({
            json: { items: [item], nextCursor: null, unreadCount: 1, kindUnreadCount: 1 },
          })
        }
        const response = await route.fetch()
        const json = await response.json()
        for (const row of Array.isArray(json) ? json : json.items) {
          if (path === '/v1/rooms' && row.name === '신규 서비스 출시 준비') row.mentioned = true
          if (row.body?.startsWith('모바일에서 체험 신청부터'))
            Object.assign(row, { body: '@모두 ' + row.body, mentionAll: true })
          // Everything before the call is a day older, so the tinted line also carries the date.
          else if (path.endsWith('/messages') && row.seq < 5)
            row.createdAt = new Date(Date.parse(row.createdAt) - 86400000).toISOString()
        }
        await route.fulfill({ response, json })
      }
      const mentionRoutes = (url) =>
        ['/v1/rooms', '/v1/notifications'].includes(url.pathname) ||
        /^\/v1\/rooms\/[^/]+\/messages$/.test(url.pathname)
      await page.route(mentionRoutes, callAll)
      await page.reload()
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      await expect(page.locator('[data-mentioned]')).toContainText('@모두 모바일에서 체험 신청부터')
      await expect(page.locator('[data-mentioned] .msw-day')).toBeVisible()
      await expect(page.getByRole('img', { name: '나를 멘션한 메시지' }).first()).toBeVisible()
      await inspect('mention-shown')
      await btn('알림').click()
      await expect(panel.getByText('회원님을 멘션했어요')).toBeVisible()
      await page.keyboard.press('Escape')
      await page.unrouteAll({ behavior: 'wait' })
      await page.reload()
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      await expect(chatDraft).toBeVisible()
      // 참여자 10명 이상인 방에서만 @모두를 보내기 전에 묻는다. 가상 참여자로 인원을 맞추고,
      // 실제 메시지가 남지 않도록 전송은 가로채 저장된 것처럼 돌려준다.
      let crowd = 10
      const sent = []
      const crowdRoutes = (url) => ['/v1/rooms', '/v1/members'].includes(url.pathname)
      let crowdError
      const fillRoom = async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        // 새로 고침으로 취소된 요청은 이미 처리된 것으로 본다.
        const response = await route.fetch().catch(() => undefined)
        if (!response) return
        const json = await response.json()
        const rows = Array.isArray(json) ? json : json.items
        if (new URL(route.request().url()).pathname === '/v1/members') {
          for (let n = 1; n <= 12; n++)
            rows.push({
              ...rows[0],
              id: `crowd-${n}`,
              displayName: `가상 참여자 ${n}`,
              workEmail: `crowd${n}@example.test`,
            })
        } else {
          const row = rows.find((room) => room.id === 'launch')
          const extra = crowd - row.memberIds.length
          if (extra <= 0) crowdError = '가상 참여자를 더할 자리가 있어야 합니다'
          row.memberIds = [...row.memberIds, ...Array.from({ length: extra }, (_, n) => `crowd-${n + 1}`)]
        }
        await route.fulfill({ response, json }).catch(() => undefined)
      }
      const keep = async (route) => {
        if (route.request().method() !== 'POST') return route.fallback()
        const message = route.request().postDataJSON()
        sent.push(message.body)
        await route.fulfill({
          json: {
            id: `crowd-message-${sent.length}`,
            clientMessageId: message.clientMessageId,
            roomId: 'launch',
            seq: 900 + sent.length,
            senderId: 'crowd-1',
            createdAt: new Date().toISOString(),
            deleted: false,
            body: message.body,
          },
        })
      }
      const outgoing = origin + '/v1/rooms/launch/messages'
      const enterCrowd = async (total) => {
        crowd = total
        await page.reload()
        if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
        await click('대화')
        await click(/신규 서비스 출시 준비/)
        await expect(btn(`참여자 ${total}명`)).toBeVisible()
        assert.equal(crowdError, undefined)
      }
      await page.route(crowdRoutes, fillRoom)
      await page.route(outgoing, keep)
      try {
        await enterCrowd(10)
        const callAllText = '@모두 내일 10시 전체 회의 있어요'
        await chatDraft.fill(callAllText)
        await click('메시지 전송')
        const askAll = page.getByRole('dialog', { name: /^\d+명 모두에게 알릴까요\?$/ })
        await expect(askAll).toBeVisible()
        await expect(askAll).toHaveAccessibleDescription('이 대화방 참여자 전원에게 알림이 가요.')
        await inspect('mention-all-confirm', false)
        await click('취소', askAll)
        await expect(askAll).toHaveCount(0)
        await expect(chatDraft).toHaveValue(callAllText)
        await expect(chatDraft).toBeFocused()
        assert.deepEqual(sent, [])
        await click('메시지 전송')
        await click('보내기', askAll)
        await expect(askAll).toHaveCount(0)
        await expect(chatDraft).toHaveValue('')
        await expect.poll(() => sent.length).toBe(1)
        await expect(page.locator('.msw-sending')).toHaveCount(0)
        // 단어 중간의 @모두는 부르지 않으므로 묻지 않는다.
        await chatDraft.fill('메일은 team@모두.test로 보내요')
        await click('메시지 전송')
        await expect.poll(() => sent.length).toBe(2)
        await expect(askAll).toHaveCount(0)
        await expect(page.locator('.msw-sending')).toHaveCount(0)
        await enterCrowd(9)
        await chatDraft.fill('@모두 자료 올렸어요')
        await click('메시지 전송')
        await expect.poll(() => sent.length).toBe(3)
        await expect(askAll).toHaveCount(0)
        await expect(page.locator('.msw-sending')).toHaveCount(0)
      } finally {
        await page.unroute(crowdRoutes, fillRoom)
        await page.unroute(outgoing, keep)
      }
      await page.reload()
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await click('대화')
      await click(/신규 서비스 출시 준비/)
      await expect(chatDraft).toBeVisible()
      await checkCaptureReentry()
      await width(1440)
      await item('unread', '안 읽음')
      await item('board', '업무')
      if (!visual) {
        // The label for a long overdue task has to fit beside the date and the assignee.
        const allTasks = '**/v1/teams/*/tasks?*'
        await page.route(allTasks, async (route) => {
          const response = await route.fetch()
          const list = await response.json()
          const items = list.items.map((task) => ({ ...task, startOn: null, dueOn: '2026-01-05' }))
          await route.fulfill({ response, json: { ...list, items } })
        })
        await click('대화')
        await click('업무')
        await expect(page.getByText(/^\d{3,}일 지남$/).first()).toBeVisible()
        await inspect('board-late')
        await page.unrouteAll({ behavior: 'wait' })
        await click('대화')
        await click('업무')
        await expect(page.getByText(/^\d{3,}일 지남$/)).toHaveCount(0)
        // Tasks left off the board, a card without a project and with a long title, and the list they are in.
        const title = '하반기 고객 만족도 조사 결과를 부서별로 정리하고 개선안을 다음 분기 계획에 반영하기'
        await page.route(allTasks, async (route) => {
          const response = await route.fetch()
          const list = await response.json()
          const [first, ...rest] = list.items
          const items = [
            { ...first, title, projectId: null },
            ...rest,
            {
              ...first,
              id: 'long-done',
              title,
              projectId: null,
              status: 'done',
              doneAt: '2026-11-02T01:00:00Z',
            },
          ]
          await route.fulfill({ response, json: { ...list, items, older: true } })
        })
        await click('대화')
        await click('업무')
        await expect(btn('완료 업무 모두 보기')).toBeVisible()
        await inspect('board-older')
        await click('완료 업무 모두 보기')
        await expect(page.getByRole('list', { name: '업무 목록' })).toBeVisible()
        await inspect('all-tasks-done')
        await pickFilter(page, '상태 필터', '모든 상태')
        await inspect('all-tasks')
        // The filters of a phone are in a window of their own, which a wide screen never shows.
        for (const w of [390, 320]) {
          await width(w)
          await click('필터')
          await expect(dialog).toHaveAccessibleName('필터')
          const box = await dialog.boundingBox()
          assert.ok(box.x >= 0 && box.x + box.width <= w, '필터 창 폭 ' + w)
          for (const one of await dialog.getByRole('button').all())
            await expect(one).toBeInViewport({ ratio: 0.99 })
          await page.keyboard.press('Escape')
          await expect(dialog).toHaveCount(0)
        }
        await width(1440)
        await page.unrouteAll({ behavior: 'wait' })
        await click('보드')
        await click('대화')
        await click('업무')
        await expect(btn('완료 업무 모두 보기')).toHaveCount(0)
      }
      for (const [w, tall] of [
        [1440, false],
        [1440, true],
        [390, true],
      ]) {
        await width(w)
        // Coming back to the board reads its tasks again, and it is drawn only after that.
        await expect(page.locator('.msw-board')).toBeVisible()
        // Room under a toast adds scroll distance only; the columns must not shrink and jump.
        const [plain, raised] = await page.evaluate((tall) => {
          const root = document.documentElement
          const board = document.querySelector('.msw-board')
          const measure = () => ({
            columns: [...board.children].map((el) => {
              const { top, height } = el.getBoundingClientRect()
              return [Math.round(top), Math.round(height)]
            }),
            board: board.clientHeight,
            scroll: board.scrollHeight,
          })
          if (tall) board.firstElementChild.style.minHeight = board.clientHeight + 300 + 'px'
          const before = measure()
          root.dataset.toast = ''
          root.style.setProperty('--toast-space', '88px')
          const after = measure()
          delete root.dataset.toast
          root.style.removeProperty('--toast-space')
          board.firstElementChild.style.minHeight = ''
          return [before, after]
        }, tall)
        assert.deepEqual(raised.columns, plain.columns, '토스트가 업무 칸의 크기를 바꿉니다')
        assert.equal(raised.board, plain.board)
        assert.ok(raised.scroll >= plain.scroll + 70, '토스트 아래로 가려진 업무를 볼 수 없습니다')
      }
      await width(390)
      await click('업무 검색')
      const taskSearch = page.getByLabel('업무 제목 또는 설명 검색')
      await expect(taskSearch).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(taskSearch).toBeHidden()
      await width(1440)
      await item('task', '새 업무', true)
      if (!visual) {
        await click('새 업무')
        await click('상세 설정', dialog)
        await item('task-more')
        await dialog.getByLabel('시작일').fill('2027-01-04')
        await fieldsHold({
          page,
          root: dialog,
          label: '새 업무',
          resize: width,
          provoke: async () => {
            await dialog.getByLabel('마감일').fill('')
            await click('만들기', dialog)
            await expect(dialog.getByLabel('마감일')).toHaveAttribute('aria-invalid', 'true')
          },
        })
        await page.keyboard.press('Escape')
        await click('나가기')
        await expect(dialog).toHaveCount(0)
      }
      await item('project', '새 프로젝트', true)
      await item('detail', /자주 묻는 질문/, true)
      await item('calendar', '캘린더')
      await page.setViewportSize({ width: 375, height: 667 })
      await page.locator('.msw-grid [data-faded="false"] .msw-pick-day').nth(3).click()
      await expect(page.locator('.msw-agenda > :nth-child(2)')).toBeInViewport({ ratio: 0.99 })
      await click('오늘')
      await width(1440)
      await item('event', '새 일정', true)
      if (sampleNotifications) {
        await clearMails(origin)
        await item('mail-empty', '메일')
        await expect(page.getByText('받은 메일이 없어요')).toBeVisible()
        await seedMails(origin, visual ? visualInstant : new Date().toISOString())
        await click('홈')
        await item('mail', '메일')
        await page.locator('.msw-mail-row').first().click()
        await page.locator('.msw-mail-read').waitFor()
        await inspect('mail-read')
        await page.locator('.msw-mail-people').getByRole('button').click()
        await inspect('mail-read-people')
        await click('안 읽음으로 표시')
        for (const n of [1, 3])
          await page.locator('.msw-mail-list').getByRole('checkbox').nth(n).press('Space')
        await inspect('mail-select')
        await click('선택 취소')
        await page.getByRole('searchbox', { name: '메일 검색' }).fill('시안')
        await expect(page.locator('.msw-mail-list > li')).toHaveCount(3)
        await inspect('mail-search')
        await page.goBack()
        await page.getByRole('navigation', { name: '메일함' }).getByRole('button', { name: '휴지통' }).click()
        await expect(page.getByText('주말 할인 소식')).toBeVisible()
        await inspect('mail-trash')
        await item('mail-trash-confirm', '비우기', true)
        await width(390)
        await click('휴지통, 메일함 선택')
        await page.getByRole('menu').waitFor()
        await inspect('mail-folders')
        await page.keyboard.press('Escape')
        await width(1440)
        await page
          .getByRole('navigation', { name: '메일함' })
          .getByRole('button', { name: '보낸 메일' })
          .click()
        await page.locator('.msw-mail-row').filter({ hasText: '소식지 인쇄' }).click()
        await page.getByRole('button', { name: '주소 고쳐 재전송' }).waitFor()
        await inspect('mail-failed')
        await item('mail-write', '메일 쓰기')
        await page.getByLabel('받는 사람', { exact: true }).fill('이윤서')
        await page.keyboard.press('Enter')
        await click('참조 · 숨은 참조')
        await page.getByLabel('숨은 참조', { exact: true }).fill('박')
        await page.getByRole('option').first().waitFor()
        await inspect('mail-write-people')
        await page.getByLabel('숨은 참조', { exact: true }).fill('')
        await page.getByLabel('참조', { exact: true }).fill('확인할 주소')
        await page.getByLabel('제목', { exact: true }).fill('소식지 인쇄 견적')
        await page.getByLabel('내용', { exact: true }).fill('견적서를 보냅니다.')
        await page.locator('.msw-mail-attach input[type=file]').setInputFiles([
          { name: '설치도구.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') },
          { name: '견적서.txt', mimeType: 'text/plain', buffer: Buffer.from('견적') },
        ])
        await page.getByText('실행 파일은 첨부할 수 없어요').waitFor()
        await page.getByText(/저장됨$/).waitFor()
        await click('견적서.txt 제거')
        await expect(page.getByRole('button', { name: '견적서.txt 제거' })).toHaveCount(0)
        await inspect('mail-write-files')
        await page.locator('.msw-mail-send').getByRole('button', { name: '삭제', exact: true }).click()
        await page.getByText('메일을 삭제했어요').waitFor()
        await click('알림 닫기')
      }
      await item('company-calendar', '일정')
      await expect(page.getByRole('checkbox', { name: '외근·미팅' })).toBeChecked()
      if (!visual) {
        // The month with 설날 is the fullest: four days off in a row over a weekend.
        const heading = page.locator('.msw-month h2')
        while (!/2027년 2월/.test(await heading.textContent())) await click('다음 달')
        await expect(
          page.locator('section[aria-label="2027-02-07"]').getByText('설날', { exact: true }),
        ).toBeVisible()
        await inspect('company-calendar-holidays')
        await click('오늘')
      }
      await click('새 일정')
      await expect(dialog.getByRole('checkbox', { name: '제품팀' })).toBeVisible()
      // The form card ends where the title row ends, so the close button does not stick out.
      for (const w of [1024, 1440, 1920]) {
        await width(w)
        const card = await dialog.locator('.msw-event-card').boundingBox()
        const close = await dialog.getByRole('button', { name: '닫기', exact: true }).boundingBox()
        const gap = Math.abs(card.x + card.width - close.x - close.width)
        assert.ok(gap <= 1, 'schedule form right edge at ' + w)
      }
      await width(1440)
      if (!visual) {
        await peopleField(dialog, '참석자').click()
        await inspect('company-event-people')
        await page.keyboard.press('Escape')
        await expect(peopleList(dialog, '참석자')).toHaveCount(0)
        await choosePeople(peopleField(dialog, '참석자'), '박솔')
        await dialog.getByRole('checkbox', { name: '제품팀' }).check()
        await expect(dialog.getByText('박솔님은 공개 대상이 아니어서 이 일정을 볼 수 없어요.')).toBeVisible()
        await inspect('company-event-unseen')
        await page.keyboard.press('Escape')
        await click('나가기')
        await expect(dialog).toHaveCount(0)
        await click('새 일정')
      }
      await item('company-event', null, true)
      await width(390)
      await click('새 일정')
      await click('공개 대상 변경', dialog)
      await expect(page.getByRole('dialog', { name: '일정 공개 대상' })).toBeVisible()
      await inspect('company-audience')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await width(390)
      await click(/^캘린더 선택/)
      await dialog.first().waitFor()
      await inspect('company-calendar-filter')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await width(1440)
      await item('drive-empty', '드라이브')
      await page.locator('main.drive input[type=file]').setInputFiles(
        ['출시 준비 회의록.pdf', '체험 신청 현황.xlsx', '설치도구.exe'].map((name) => ({
          name,
          mimeType: 'application/octet-stream',
          buffer: Buffer.alloc(90000, 'a'),
        })),
      )
      await expect(page.getByText('파일 1개 실패')).toBeVisible()
      await inspect('drive-upload')
      await click('닫기', page.getByRole('region', { name: '올리기' }))
      await click('새 폴더')
      await dialog.getByLabel('폴더 이름').fill(large ? '2027 제품 계획과 월별 진행 자료' : '2027 제품 계획')
      await click('만들기', dialog)
      await expect(dialog).toHaveCount(0)
      await inspect('drive')
      await click('카드')
      await inspect('drive-cards')
      await click('목록')
      await click('출시 준비 회의록.pdf 메뉴')
      await page.getByRole('menuitem', { name: '이동' }).click()
      await inspect('drive-move')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await click('공유 폴더', page.getByRole('navigation', { name: '드라이브' }))
      await click('공유 폴더 만들기')
      await dialog.getByLabel('폴더 이름').fill('디자인 자료')
      await choosePeople(peopleField(dialog, '함께 쓰는 사람'), '박솔')
      await inspect('drive-share')
      await click('만들기', dialog)
      await expect(dialog).toHaveCount(0)
      await expect(btn(/^함께 쓰는 사람 2명/)).toBeVisible()
      await inspect('drive-shared-folder')
      await click('공유 폴더', page.getByRole('navigation', { name: '드라이브' }))
      await inspect('drive-shared')
      await item('contacts', '주소록')
      await width(390)
      await page.locator('.msw-org-fold').click()
      await inspect('contacts-teams')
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
      await click(/^내 상태 (변경|설정)$/, dialog)
      await dialog.getByRole('heading', { name: '내 상태' }).waitFor()
      await expect(dialog.getByRole('radio', { name: /바쁨/ })).toBeVisible()
      await expect(dialog.getByRole('radio')).toHaveCount(3)
      for (const w of [390, 1440]) {
        await width(w)
        const starts = await dialog
          .locator('.msw-status-list b')
          .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x))
        assert.equal(starts.length, 3)
        assert.ok(Math.max(...starts) - Math.min(...starts) <= 1, 'status names at ' + w)
      }
      await item('my-status', null, true)
      await click('결재')
      const emptyQueue = page.getByText('문서가 없어요', { exact: true })
      if (sampleNotifications) await expect(emptyQueue).toBeVisible()
      // Nobody has asked the sample member for an approval, so two boxes are left out.
      await expect(page.getByRole('group', { name: '결재함' }).getByRole('button')).toHaveText([
        '내 기안',
        '참조',
      ])
      await inspect('approvals-member')
      // The rest looks at the boxes of an approver. The answer changes for this screen only.
      const boxes = origin + '/v1/approvals?*box=inbox*'
      await page.route(boxes, async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), approver: true } })
      })
      await page.reload()
      await click('결재')
      if (sampleNotifications) await expect(emptyQueue).toBeVisible()
      await inspect('approvals')
      // Keep the unread fixture local to the inbox. Other screens also cover the empty badge.
      if (sampleNotifications)
        await seedNotifications(origin, visual ? visualInstant : new Date().toISOString())
      const bell = btn('알림')
      await bell.click()
      await expect(panel).toBeVisible()
      if (sampleNotifications) {
        await expect(panel.locator('.msw-notification')).toHaveCount(3)
        await expect(bell).toHaveAttribute('aria-description', '안 읽음 3건')
      }
      await inspect('inbox')
      if (sampleNotifications) {
        // A next page that fails keeps the rows and offers a retry at the end of the list.
        const pages = (url) => url.pathname === '/v1/notifications' && url.searchParams.get('limit') === '30'
        const failNext = async (route) => {
          if (new URL(route.request().url()).searchParams.has('cursor'))
            return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
          const response = await route.fetch()
          await route.fulfill({ response, json: { ...(await response.json()), nextCursor: 'next' } })
        }
        await page.route(pages, failNext)
        await click('알림 닫기', panel)
        await bell.click()
        await expect(panel.getByRole('alert')).toHaveText('불러오지 못했어요.')
        await expect(panel.locator('.msw-notification')).toHaveCount(3)
        await inspect('inbox-more-error')
        await page.unroute(pages, failNext)
        await click('알림 닫기', panel)
        await bell.click()
        await expect(panel.locator('.msw-list-end')).toHaveCount(0)
        await expect(panel.locator('.msw-notification')).toHaveCount(3)
        const rows = panel.locator('.msw-notification')
        const ids = () => rows.evaluateAll((items) => items.map((item) => item.dataset.notice))
        const initial = await ids()
        const first = rows.first()
        await expect(first).toContainText('자주 묻는 질문 업데이트')
        await expect(first).toHaveAccessibleDescription('안 읽음')
        const emphasis = () =>
          first.evaluate((item) => {
            const dot = getComputedStyle(item.querySelector('.mg-tile'), '::after')
            const title = getComputedStyle(item.querySelector('strong'))
            return {
              dot: dot.content !== 'none' && parseFloat(dot.width) > 0,
              weight: Number(title.fontWeight),
              color: title.color,
              opacity: getComputedStyle(item.closest('.msw-notice-row')).opacity,
            }
          })
        const before = await emphasis()
        assert.equal(before.dot, true)
        await click('안 읽음 3', panel)
        await inspect('inbox-unread')
        const envelope = panel.getByRole('button', { name: /자주 묻는 질문 업데이트.*읽음 처리/ })
        // A failed read must leave the same entry and counters available for retry.
        await page.route(
          `${origin}/v1/notifications/${initial[0]}/read`,
          (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
          { times: 1 },
        )
        await envelope.press('Enter')
        await expect(panel.getByRole('alert')).toBeVisible()
        assert.deepEqual(await ids(), initial)
        await expect(bell).toHaveAttribute('aria-description', '안 읽음 3건')
        await expect(btn('안 읽음 3', panel)).toHaveAttribute('aria-pressed', 'true')
        // Hold the list refresh to verify the successful PUT updates both counts immediately.
        const hold = Promise.withResolvers()
        let refreshing = false
        const delay = async (route) => {
          refreshing = true
          await hold.promise
          // A realtime revision can cancel an older GET while the refresh is held.
          await route.fallback()
        }
        const list = origin + '/v1/notifications?limit=30&unread=true'
        await page.route(list, delay)
        try {
          await envelope.press('Enter')
          await expect.poll(() => refreshing).toBe(true)
          await expect(rows).toHaveCount(2)
          assert.deepEqual(await ids(), initial.slice(1))
          await expect(bell).toHaveAttribute('aria-description', '안 읽음 2건')
          await expect(btn('안 읽음 2', panel)).toBeFocused()
          await expect(panel.getByRole('alert')).toHaveCount(0)
        } finally {
          hold.resolve()
          await page.unroute(list, delay)
        }
        await expect(emptyQueue).toBeVisible()
        await expect(dialog).toHaveCount(0)
        await expect(page.locator('.mg-toast')).toHaveCount(0, { timeout: 7000 })
        await inspect('inbox-unread-read')
        await click('전체', panel)
        await expect(rows).toHaveCount(3)
        assert.deepEqual(await ids(), initial)
        await expect(first).toHaveAccessibleDescription('읽음')
        await expect(envelope).toHaveCount(0)
        const after = await emphasis()
        assert.equal(after.dot, false)
        assert.equal(after.opacity, '1')
        assert.ok(after.weight < before.weight)
        assert.notEqual(after.color, before.color)
        await inspect('inbox-read')
        await click('안 읽음 2', panel)
        await expect(rows).toHaveCount(2)
        await panel.getByLabel('알림 종류').selectOption('approval')
        await expect(panel.locator('.msw-notification')).toHaveCount(0)
        await click('전체 알림 보기', panel)
        await expect(panel.locator('.msw-notification')).toHaveCount(3)
        await click('모두 읽음', panel)
        await expect(btn('모두 읽음', panel)).toBeDisabled()
        await expect(bell).not.toHaveAttribute('aria-description', /.+/)
        const read = page.locator('.mg-toast', { hasText: '알림을 모두 읽음 처리했어요.' })
        await btn('알림 닫기', read).click()
        await expect(read).toHaveCount(0)
        await expect(panel).toBeVisible()
      }
      await click('알림 닫기', panel)
      await expect(bell).toBeFocused()
      await expect(btn('결재')).toHaveAttribute('aria-current', 'page')
      // New documents start with the form picker, then the writing step.
      await click('새 기안')
      await dialog.first().waitFor()
      await inspect('compose')
      await click('다음', dialog)
      await dialog.getByLabel('문서 제목').waitFor()
      await inspect('compose-write')
      if (!visual) {
        // The approval route. The sample has two people to choose, so one step gives way to a parallel one.
        await dialog.getByLabel('문서 제목').fill(routeDraft)
        await dialog.getByLabel('본문').fill('사람 고르기 배치를 확인합니다.')
        await click('다음', dialog)
        // The list floats: the field under it stays where it was.
        const route = peopleField(dialog, '결재자')
        const below = peopleField(dialog, '참조자')
        const before = await below.boundingBox()
        await route.click()
        await expect(peopleList(dialog, '결재자')).toBeVisible()
        assert.deepEqual(await below.boundingBox(), before, '목록이 아래 칸을 밀었습니다')
        await inspect('compose-route-people')
        await choosePeople(route, '이윤서', '박솔')
        await inspect('compose-route')
        await click('다음', dialog)
        await expect(dialog.locator('[aria-current=step]')).toHaveText('4요청')
        await inspect('compose-review')
        await click('이전', dialog)
        await expect(dialog.locator('[aria-current=step]')).toHaveText('3결재선')
        await click('이윤서 빼기', dialog)
        // The one who is left shows in the field, without a line of its own.
        await expect(route).toHaveText('박솔')
        await expect(dialog.locator('.mg-pick-lines')).toHaveCount(0)
        await route.click()
        const choices = peopleList(dialog, '결재자')
        await choices.getByRole('checkbox', { name: /^박솔/ }).uncheck()
        await click('병렬 합의 추가', choices)
        await choosePeople(peopleField(dialog, '1단계 합의자'), '이윤서', '박솔')
        await inspect('compose-route-parallel')
        await peopleField(dialog, '참조자').click()
        await inspect('compose-route-reference')
        await page.keyboard.press('Escape')
        await expect(peopleList(dialog, '참조자')).toHaveCount(0)
      }
      await page.keyboard.press('Escape')
      // The approvers chosen above are not saved, so closing asks first.
      if (!visual) await click('나가기', page.getByRole('dialog', { name: '저장하지 않고 나갈까요?' }))
      await expect(dialog).toHaveCount(0)
      for (const [key, n] of [
        ['sent', '내 기안'],
        ['history', '처리 내역'],
        ['reference', '참조'],
      ])
        await item(key, n)
      await click('위임 관리')
      // Nothing is delegated yet, so the form opens instead of an empty list.
      await expect(dialog).toHaveAccessibleName('위임 등록')
      await inspect('delegate')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      if (!visual) {
        await click('위임 관리')
        await peopleField(dialog, '대결자').click()
        await inspect('delegate-people')
        await page.keyboard.press('Escape')
        await fillWhen(dialog, '위임 종료', '2026-12-31T18:00')
        await fieldsHold({
          page,
          root: dialog,
          label: '위임 등록',
          resize: width,
          provoke: async () => {
            await dialog.getByLabel('위임 시작 날짜').fill('')
            await dialog.locator('button[type=submit]').click()
            await expect(dialog.getByLabel('위임 시작 날짜')).toHaveAttribute('aria-invalid', 'true')
          },
        })
        await page.keyboard.press('Escape')
        await click('나가기')
        await expect(dialog).toHaveCount(0)
        // Shown to the screen only, so the next run still starts with nothing delegated.
        const grants = origin + '/v1/me/delegations*'
        await page.route(grants, async (route) => {
          const headers = route.request().headers()
          const people = await (await route.fetch({ url: origin + '/v1/members', headers })).json()
          const [first, second] = people.items
          const at = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString()
          const grant = { version: 1, etag: '"1"', scope: 'all', fromTime: at(-1), toTime: at(24) }
          const items = [
            { ...grant, id: 'shown-1', grantorId: first.id, delegateId: second.id, revoked: false },
            { ...grant, id: 'shown-2', grantorId: second.id, delegateId: first.id, revoked: true },
          ]
          await route.fulfill({ json: { items, nextCursor: null } })
        })
        await page.reload()
        await click('결재')
        await click('위임 관리')
        await expect(dialog.locator('.biz-list > div')).toHaveCount(2)
        await inspect('delegation')
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await page.unroute(grants)
        // Enough documents to scroll. They are shown to the screen only.
        const queue = origin + '/v1/approvals?*box=inbox*'
        await page.route(queue, async (route) => {
          const headers = route.request().headers()
          const people = await (await route.fetch({ url: origin + '/v1/members', headers })).json()
          const items = Array.from({ length: 14 }, (_, n) => ({
            id: 'shown-' + n,
            version: 1,
            etag: '"1"',
            kind: 'general',
            title: n
              ? `디자인 자료 구입 요청 ${n}`
              : '연말 워크숍 진행 요청과 외부 장소 대관 비용 사전 승인 요청',
            body: '',
            amountKrw: 86000 + n,
            state: 'pending',
            submittedAt: '2026-12-29T01:24:00.000Z',
            authorId: 'shown-author',
            referenceIds: [],
            steps: people.items.map(({ id }, i) => ({
              id: `shown-${n}-${i}`,
              order: 1,
              mode: 'parallel',
              approverId: id,
              state: 'active',
            })),
          }))
          await route.fulfill({ json: { items, nextCursor: null, approver: true } })
        })
        await page.reload()
        await click('결재')
        await expect(page.locator('.biz-list > button')).toHaveCount(14)
        await inspect('approvals-waiting')
        const head = page.locator('.biz-search')
        const field = page.getByRole('searchbox', { name: '제목 또는 작성자 검색' })
        const places = async () => {
          const [a, b] = [
            await field.boundingBox(),
            await page.locator('.biz-list > *').first().boundingBox(),
          ]
          return [a.x, a.y, a.width, b.y].map(Math.round)
        }
        const still = {}
        for (const w of [390, 1440]) {
          await width(w)
          still[w] = await places()
        }
        await click('일괄 처리')
        await inspect('approvals-picking')
        const slips = await page.locator('.biz-tick').evaluateAll((all) =>
          all.map((row) => {
            const middle = (el) => (el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2
            return Math.abs(middle(row.querySelector('input')) - middle(row.querySelector('button > *')))
          }),
        )
        assert.ok(Math.max(...slips) <= 1, `체크박스와 문서 아이콘의 높이가 다릅니다 ${slips}`)
        for (const name of [/^연말 워크숍/, /요청 1 선택$/])
          await page.getByRole('checkbox', { name }).check()
        await expect(page.getByRole('heading', { name: '2건 선택' })).toBeVisible()
        await inspect('approvals-picked')
        for (const w of [390, 1440]) {
          await width(w)
          // Neither the search nor the list moves when the answers appear. A long title may still wrap.
          assert.ok(
            (await places()).every((value, i) => Math.abs(value - still[w][i]) <= 1),
            `일괄 처리 버튼이 나타나며 화면이 움직입니다 ${w} ${still[w]} → ${await places()}`,
          )
          await page.locator('.biz-tick').last().scrollIntoViewIfNeeded()
          await expect(btn('승인', head)).toBeInViewport({ ratio: 0.99 })
          await page.locator('.biz-tick').first().scrollIntoViewIfNeeded()
        }
        await click('승인', head)
        await expect(dialog).toHaveAccessibleName('2건을 승인할까요?')
        await inspect('approvals-confirm')
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await click('반려', head)
        await click('반려', dialog)
        await expect(dialog.getByText('반려 사유를 입력해 주세요.')).toBeVisible()
        await inspect('approvals-reject')
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await page.unroute(queue)
        await page.reload()
      }
      await item('attendance', '근태')
      await click('내 휴가')
      const leaveTabs = page.getByRole('group', { name: '휴가 신청 분류' })
      await expect(leaveTabs).toBeVisible()
      await inspect('leave')
      for (const name of ['진행 중', '완료', '전체']) {
        await click(name, leaveTabs)
        await expect(btn(name, leaveTabs)).toHaveAttribute('aria-pressed', 'true')
      }
      await item('request', '휴가 신청', true)
      if (!visual) {
        const policies = origin + '/v1/me/policies'
        await page.route(policies, async (route) => {
          const response = await route.fetch()
          const json = await response.json()
          for (const type of json.leave.leaveTypes) if (!type.usesBalance) type.evidence = 'required'
          await route.fulfill({ response, json }).catch(() => {})
        })
        // The balance of a real account runs out at the end of the year, so the amounts are fixed here.
        const balances = /\/v1\/me\/leave-balances(\?.*)?$/
        await page.route(balances, async (route) => {
          const response = await route.fetch()
          const json = await response.json()
          for (const row of json.items) row.remainingMinutes = 15 * row.dailyMinutes
          await route.fulfill({ response, json }).catch(() => {})
        })
        const preview = origin + '/v1/me/leave-preview'
        await page.route(preview, (route) => {
          const { unit } = route.request().postDataJSON()
          const minutesToDebit = { day: 480, halfDay: 240, quarterDay: 120, hour: 60 }[unit]
          const remainingAfter = 15 * 480 - minutesToDebit
          const period = { fromDate: '2027-01-01', untilDate: '2028-01-01' }
          return route.fulfill({
            json: {
              workPolicyVersion: 1,
              leavePolicyVersion: 1,
              workdays: 1,
              scheduledMinutes: minutesToDebit,
              minutesToDebit,
              remainingAfter,
              balances: [{ ...period, minutesToDebit, remainingAfter }],
            },
          })
        })
        const refreshed = page.waitForResponse(policies)
        await page.evaluate(() => window.dispatchEvent(new Event('mingle:business')))
        await refreshed
        await click('휴가 신청')
        const form = leaveForm(dialog)
        const soon = new Date(Date.now() + 14 * 86400000)
        while (soon.getUTCDay() !== 2) soon.setUTCDate(soon.getUTCDate() + 1)
        const day = soon.toISOString().slice(0, 10)
        await dialog.locator('#biz-leave-start').fill(day)
        await expect(dialog.locator('.mx-facts dd')).toHaveText(['1일', '14일'])
        await inspect('request-day')
        await form.type.click()
        await inspect('request-types')
        await page.keyboard.press('Escape')
        for (const [unit, name, amounts] of [
          ['반차', 'request-half', ['4시간', '14일 4시간']],
          ['반반차', 'request-quarter', ['2시간', '14일 6시간']],
          ['시간', 'request-hour', []],
        ]) {
          await form.unit(unit).click()
          await expect(dialog.locator('.mx-facts dd')).toHaveText(amounts)
          await inspect(name)
        }
        await form.unit('하루').click()
        await form.type.click()
        await page.locator('.mg-pick-box').getByRole('radio').last().click()
        await dialog.locator('input[type=file]').setInputFiles({
          name: '진료확인서.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('synthetic'),
        })
        await expect(dialog.getByText('진료확인서.txt')).toBeVisible()
        await inspect('request-evidence')
        await page.unrouteAll({ behavior: 'wait' })
        const last = dialog.locator('#biz-leave-end')
        // The first day fills the last one, so clearing it leaves a single wrong field.
        await dialog.locator('#biz-leave-start').fill('2026-12-28')
        await last.fill('')
        await fieldsHold({
          page,
          root: dialog,
          label: '휴가 신청',
          resize: width,
          provoke: async () => {
            await dialog.locator('button[type=submit]').click()
            await expect(last).toHaveAttribute('aria-invalid', 'true')
          },
        })
        await page.keyboard.press('Escape')
        await click('나가기')
        await expect(dialog).toHaveCount(0)
      }
      await click('내 근무')
      await press(page, origin + '/v1/me/shifts', '출근하기')
      await inspect('attendance-blocked')
      const shiftNow = origin + '/v1/me/shifts/current'
      await page.route(shiftNow, async (route) => {
        const response = await route.fetch()
        const now = await response.json()
        const active = {
          id: 'sample',
          memberId: 'sample',
          version: 1,
          etag: '"v1"',
          mode: 'fixed',
          location: 'office',
          workPolicyVersion: 1,
          startedAt: new Date(Date.parse(now.serverTime) - 3 * 3_600_000).toISOString(),
          endedAt: null,
        }
        // A refresh still in flight when the route is removed is answered by the server instead.
        await route.fulfill({ response, json: { ...now, active } }).catch(() => {})
      })
      await click('내 휴가')
      await click('내 근무')
      await press(page, origin + '/v1/me/shifts/sample/end', '퇴근하기')
      await inspect('on-duty-blocked')
      await page.unroute(shiftNow)
      await click(/내 프로필/)
      await expect(dialog).toHaveAccessibleName('내 프로필')
      await inspect('profile-empty')
      // The photo is removed again so that later screens and the image baselines stay unchanged.
      await dialog.locator('input[type=file]').setInputFiles({
        name: 'photo.png',
        mimeType: 'image/png',
        buffer: logoFixture,
      })
      await expect(dialog).toHaveAccessibleName('사진 등록')
      await inspect('photo-check')
      await click('저장', dialog)
      await expect(dialog.locator('.msw-photo img')).toBeVisible()
      await inspect('profile-me')
      await click(/^연락처 (변경|등록)$/, dialog)
      await inspect('profile-phone')
      await click('취소', dialog)
      await click(/^프로필 사진 변경/, dialog)
      await inspect('photo-change')
      await click('기본 이미지 사용', dialog)
      await inspect('photo-default')
      await click('저장', dialog)
      await expect(btn(/^프로필 사진 등록/, dialog)).toBeVisible()
      await page.keyboard.press('Escape')
      await width(390)
      await click('더보기')
      await inspect('more')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await width(1440)
      await click(/내 프로필/)
      const recovery = origin + '/v1/auth/recovery-email'
      await page.route(recovery, (route) => route.fulfill({ json: { expiresIn: 600 } }))
      await click('계정 보안', dialog)
      await expect(dialog.getByRole('heading', { name: '계정 보안' })).toBeVisible()
      await inspect('account')
      await click(/^복구 이메일/, dialog)
      await dialog.locator('[name=recoveryEmail]').fill('haneul@example.com')
      await dialog.locator('[name=current]').fill('sample-password')
      await inspect('recovery-email')
      await click('확인 메일 전송', dialog)
      await dialog.locator('[name=code]').fill('482913')
      await inspect('recovery-code')
      await click('취소', dialog)
      await page.unroute(recovery)
      await click(/^비밀번호 변경/, dialog)
      await expect(dialog).toHaveAccessibleName('비밀번호 변경')
      await item('password', undefined, true)
      await click('개인 설정')
      await dialog.waitFor()
      await inspect('settings')
      await click('메뉴', dialog)
      await inspect('settings-menu')
      await click('대화와 업무', dialog)
      await inspect('settings-work')
      await click('알림', dialog)
      const push = dialog.getByRole('switch', { name: '이 기기 푸시 알림' })
      if (sampleNotifications) {
        await expect(push).toHaveAttribute('aria-checked', 'false')
        await expect(dialog.getByRole('switch')).toHaveCount(1)
        await expect(dialog.getByRole('combobox')).toHaveCount(0)
        await expect(btn(/종류별 푸시 설정/, dialog)).toHaveCount(0)
      }
      await inspect('alerts')
      if (sampleNotifications) {
        await push.click()
        await expect(dialog.getByLabel('메시지 미리보기')).toHaveValue('hidden')
        await inspect('alerts-on')
        await click(/종류별 푸시 설정/, dialog)
        const types = dialog.locator('#mn-types')
        await expect(types.getByRole('switch')).toHaveCount(10)
        for (const [name, on] of [
          ['1:1 대화', true],
          ['그룹 대화', false],
          ['메일', true],
          ['내 업무 배정', true],
          ['팀 업무 변경', false],
          ['결재 요청', true],
          ['결재 결과', false],
          ['근태', true],
          ['일정 변경', false],
          ['업무 마감 전날', false],
        ]) {
          await expect(types.getByRole('switch', { name, exact: true })).toHaveAttribute(
            'aria-checked',
            String(on),
          )
        }
        await expect(dialog.getByRole('combobox')).toHaveCount(1)
        await inspect('alerts-types')
        await click(/종류별 푸시 설정/, dialog)
        await dialog.getByRole('switch', { name: '방해 금지' }).click()
        await expect(dialog.getByLabel('시작 시간')).toHaveValue('22:00')
        await expect(dialog.getByLabel('종료 시간')).toHaveValue('08:00')
        await inspect('alerts-quiet')
      }
      await click('취소', dialog)
      await expect(dialog).toHaveCount(0)
      await page.goto(origin + '/admin')
      await btn('계정 발급').waitFor()
      await item('home')
      await item('hr', '인사 관리')
      await item('register', '정보 등록', true)
      await item('contracts', '계약 문서')
      await item('ledger', '휴가 원장')
      await item('worklog', '근무 조회')
      if (!visual) await item('worklog-days', '날짜별')
      await item('correction', '근태 정정')
      if (!visual) await futureChange()
      await click('관리 홈')
      await item('members-suspended', /^이용 정지/)
      await item('members', '조직 관리')
      await item('org', '조직')
      await page
        .locator('.ma-tree')
        .getByRole('button', { name: /제품팀/ })
        .click()
      await item('team-edit', '조직 편집', true)
      await item('org-order', '순서 변경')
      await click('취소')
      await click('전체 구성원')
      // The list above was opened from 이용 정지 and is empty. This one has people in it.
      if (!visual) await inspect('members-rows')
      await item('permissions', '권한')
      await item('catalog', '직책·직급·유형')
      await item('catalog-edit', '목록 변경', true)
      await item('groups', '그룹')
      await item('group-edit', '구성원 편집', true)
      await click('새 그룹')
      await peopleField(dialog, '구성원').click()
      for (const w of [390, 1440]) {
        await width(w)
        const starts = await page
          .locator('.mg-pick-menu .mg-check-name')
          .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x))
        assert.ok(starts.length > 1)
        assert.ok(Math.max(...starts) - Math.min(...starts) <= 1, 'group members at ' + w)
      }
      await page.keyboard.press('Escape')
      await expect(peopleList(dialog, '구성원')).toHaveCount(0)
      await item('group-create', null, true)
      await item('group-delete', '삭제', true)
      await click('전체 구성원')
      await width(1440)
      await click('계정 발급')
      const fieldEdges = () =>
        dialog.locator('.ma-assignment').evaluateAll((rows) =>
          rows.map((row) => {
            const role = row.querySelectorAll('select')[1].getBoundingClientRect()
            return row.parentElement.getBoundingClientRect().right - role.right
          }),
        )
      const nameEdge = await dialog
        .locator('.ma-membership')
        .evaluate(
          (el) =>
            parseFloat(getComputedStyle(el).paddingRight) + parseFloat(getComputedStyle(el).borderRightWidth),
        )
      const [single] = await fieldEdges()
      assert.ok(Math.abs(single - nameEdge) <= 1, 'single team row fills the form')
      await item('issue', null, true)
      await width(1440)
      await click('계정 발급')
      await dialog.locator('#mx-primary-team').selectOption({ index: 1 })
      await click('겸직 조직 추가', dialog)
      const [first, second] = await fieldEdges()
      assert.ok(Math.abs(first - second) <= 1, 'team rows share columns')
      assert.ok(first - nameEdge >= 36, 'secondary team keeps its remove button')
      await page.keyboard.press('Escape')
      await click('나가기')
      await expect(dialog).toHaveCount(0)
      for (const [key, n] of [
        ['manage', /sol@sand/],
        ['team', '새 조직'],
        ['import', '일괄 발급'],
      ])
        await item(key, n, true)
      await click(/sol@sand/)
      await click(/^소속·역할/, dialog)
      await inspect('roles')
      await click('다음', dialog)
      await expect(dialog).toHaveAccessibleName('소속·역할 관리')
      await expect(dialog.locator('[aria-current=step]')).toHaveText('2변경 확인')
      await inspect('roles-review')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await item('theme', '회사 설정')
      await item('company-name', '회사 이름 변경')
      await page.keyboard.press('Escape')
      await expect(btn('회사 이름 변경')).toBeFocused()
      await item('domain', '도메인 연결', true)
      const look = page.locator('.ma-card', { hasText: '테마·시간대' })
      await click('포레스트', look)
      await inspect('edit-theme')
      await click('취소', look)
      await expect(btn('저장', look)).toHaveCount(0)
      if (!visual) {
        // One year is filled, with a long name and a closure of several days that repeats.
        // The screen asks for the current year without naming it.
        const thisYear = seoulDay().slice(0, 4)
        const filled = String(Math.max(2027, Number(thisYear)))
        const calendar = (url) =>
          url.pathname === '/v1/admin/holidays' && (url.searchParams.get('year') ?? thisYear) === filled
        await page.route(calendar, async (route) => {
          const response = await route.fetch()
          const json = await response.json()
          const entry = (name, from, through, yearly) => ({
            from,
            through,
            closure: { id: from, version: 1, etag: '"v1"', name, startsOn: from, endsOn: through, yearly },
          })
          json.closures = [
            entry('창립기념일', `${filled}-06-11`, `${filled}-06-11`, true),
            entry(
              '전사 여름 휴무와 사옥 정기 점검 '.repeat(2).trim(),
              `${filled}-07-26`,
              `${filled}-07-30`,
              false,
            ),
          ]
          await route.fulfill({ response, json })
        })
        await click('휴일')
        await expect(btn('휴무일 추가')).toBeVisible()
        while ((await page.locator('.ma-holidays h2').textContent()) !== `${filled}년`) await click('다음 해')
        await expect(btn('창립기념일 수정')).toBeVisible()
        await inspect('holidays')
        await click('휴무일 추가')
        await inspect('closure-add')
        await fieldsHold({
          page,
          root: dialog,
          label: '휴무일 추가',
          widths: [1440, 390],
          resize: width,
          provoke: async () => {
            await click('추가', dialog)
            await expect(dialog.getByLabel('이름')).toHaveAttribute('aria-invalid', 'true')
          },
        })
        await inspect('closure-errors')
        await click('취소', dialog)
        await expect(dialog).toHaveCount(0)
        await item('closure-edit', '창립기념일 수정', true)
        await page.unrouteAll({ behavior: 'wait' })
      }
      await item('rules', '근태 설정')
      if (!visual) {
        // The target comes before the rules it decides, and its field stays as narrow as its names.
        await width(1440)
        const target = await page.locator('.ma-scope-field').boundingBox()
        assert.ok(target.width <= 360, `적용 대상 폭 ${target.width}`)
        assert.ok(target.y < (await page.locator('.ma-policy-editor').boundingBox()).y, '적용 대상 위치')
      }
      await item('leave-policy', '휴가')
      const network = origin + '/v1/admin/attendance-network'
      const limits = (enabled) =>
        page.route(network, async (route) => {
          const response = await route.fetch()
          const networks = [
            { name: '본사', address: '203.0.113.10', current: false },
            { name: '부산 지점', address: '198.51.100.0/28', current: false },
          ]
          await route
            .fulfill({ response, json: { ...(await response.json()), enabled, networks } })
            .catch(() => {})
        })
      await limits(false)
      await item('attendance-check-off', '출퇴근 제한')
      await page.getByRole('switch', { name: 'IP 출퇴근 제한' }).click()
      await inspect('attendance-check-confirm')
      await click('취소', dialog)
      await page.unroute(network)
      await limits(true)
      await click('휴가')
      await item('attendance-check', '출퇴근 제한')
      await item('attendance-check-add', 'IP 추가', true)
      await page.getByRole('button').filter({ hasText: '203.0.113.10' }).click()
      await inspect('attendance-check-edit')
      await click('취소', dialog)
      await page.unroute(network)
      await item('approval-policy', '결재 설정')
      await policyReview()
      await item('approval-forms', '결재 양식')
      await expect(page.getByText('지출결의서', { exact: true })).toBeVisible()
      await inspect('approval-forms-list')
      await approvalFormEditor({ page, inspect, width, large, origin, keys })
      await formOwnerLayout({ page, inspect, click, origin })
      await item('changes', '보안')
      // A single screen has no tab to choose.
      await expect(page.getByRole('group', { name: '보안 메뉴', exact: true })).toHaveCount(0)
      if (!visual) {
        await click('근태 설정')
        for (const tab of ['근무 시간', '휴가']) {
          await click(tab)
          // A leave type is edited in its own dialog and checked when it is applied.
          const own = tab === '휴가'
          if (own) await page.locator('.biz-list button').first().click()
          const root = own ? dialog : page.locator('main')
          const area = own ? dialog : page.locator('.ma-policy-editor')
          const field = own
            ? area.locator('.biz-columns .mx-units').first().locator('input').first()
            : area.locator('.biz-columns input').first()
          // Days and hours make one length, so it is only empty once both are.
          const emptied = own
            ? await area.locator('.biz-columns .mx-units').first().locator('input').all()
            : [field]
          for (const part of emptied) await part.fill('')
          await fieldsHold({
            page,
            root,
            label: tab,
            widths: [1440, 430, 390],
            resize: width,
            provoke: async () => {
              await click(own ? '적용' : '변경 검토', root)
              await expect(field).toHaveAttribute('aria-invalid', 'true')
            },
          })
          if (own) {
            await click('취소', dialog)
            await click('나가기')
            await expect(dialog).toHaveCount(0)
          } else await click('변경 취소')
        }
        // A set logo must keep the brand row and the card stable at every width.
        // Removed again so later screens and the image baselines stay unchanged.
        await click('회사 설정')
        const card = page.locator('.ma-card', { hasText: '회사 정보' })
        await card.locator('input[type=file]').setInputFiles({
          name: 'logo.png',
          mimeType: 'image/png',
          buffer: logoFixture,
        })
        await expect(dialog).toHaveAccessibleName('회사 로고 맞추기')
        await inspect('logo-check')
        await click('등록', dialog)
        await expect(card.getByRole('img', { name: /로고$/ })).toBeVisible()
        await inspect('theme-logo')
        await click('로고 변경', card)
        await expect(dialog).toHaveAccessibleName('회사 로고 변경')
        await inspect('logo-change')
        await click('기본 로고 사용', dialog)
        await click('저장', dialog)
        await expect(btn('로고 등록', card)).toBeVisible()
        // A long record wraps beside its copy button. The company itself stays without a domain.
        const overview = '**/v1/admin/overview'
        await page.route(overview, async (route) => {
          const response = await route.fetch()
          const txtValue = 'mingle-verification=' + 'A1b2C3d4'.repeat(5)
          await route.fulfill({
            response,
            json: { ...(await response.json()), customDomain: 'example.org', txtValue },
          })
        })
        await click('관리 홈')
        await click('회사 설정')
        await expect(card).toContainText('인증 대기')
        await inspect('domain-waiting')
        await item('domain-record', '이어서 연결', true)
        await page.unrouteAll({ behavior: 'wait' })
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
      await click('새 일정')
      await click('공개 대상 변경', dialog)
      const chooser = page.getByRole('dialog', { name: '일정 공개 대상' })
      for (const name of ['경영지원본부', '고객성공팀', '구매팀', '법무팀'])
        await chooser.getByRole('checkbox', { name, exact: true }).check()
      await expect(chooser.locator('.msw-audience-note strong')).toHaveText('경영지원본부 전체 외 3개')
      await inspect('audience-summary')
      await click('전체 보기', chooser)
      await expect(btn('접기', chooser)).toHaveAttribute('aria-expanded', 'true')
      await inspect('audience-expanded')
      await width(390)
      await click('적용', chooser)
      await expect(dialog.locator('.msw-public-summary strong')).toHaveText('경영지원본부 전체 외 3개')
      await inspect('audience-applied')
      // The box under the form is for phones; wide screens summarize beside the form.
      await width(390)
      await click('전체 보기', dialog.locator('.msw-public-summary'))
      await inspect('audience-applied-expanded')
      await page.keyboard.press('Escape')
      await click('나가기')
      await page.unrouteAll({ behavior: 'wait' })
      // Candidates, chips, a long name and a refused invitation. Two fictional
      // colleagues exist only in the directory response, so the server rejects
      // them and nothing is stored. Last in the run, so other screens keep their data.
      const reopen = async () => {
        await width(1440)
        await page.goto(origin + '/app')
        await click('대화')
        await click(/신규 서비스 출시 준비/)
        await expect(page.locator('.msw-top h1')).toHaveText('신규 서비스 출시 준비')
      }
      const directoryList = origin + '/v1/members?limit=100'
      await page.route(directoryList, async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const [sample] = body.items
        body.items.push(
          {
            ...sample,
            id: 'visual-invitee-long',
            displayName: '남궁하늘빛나래솔다온누리',
            title: '사용자경험연구팀 수석 디자이너',
          },
          { ...sample, id: 'visual-invitee', displayName: '정다은', title: '디자이너' },
        )
        await route.fulfill({ response, json: body })
      })
      await reopen()
      await click(/^참여자 \d+명$/)
      await click('참여자 초대', dialog)
      await dialog.getByRole('checkbox', { name: /^남궁하늘빛나래솔다온누리/ }).check()
      await expect(peopleField(dialog, '초대할 동료')).toHaveText('남궁하늘빛나래솔다온누리')
      await click('1명 초대', dialog)
      await expect(dialog.getByRole('alert')).toBeVisible()
      await expect(dialog).toHaveAccessibleName('참여자 초대')
      await inspect('chat-invite-error')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      // An open chat rereads the directory every minute, so a read may be under way here: wait for it.
      await page.unrouteAll({ behavior: 'wait' })
      // A newcomer sees the invitation notice first, with no separate join line.
      // A later reply quoting an earlier message shows its preview and a toast
      // instead of jumping; a deleted source keeps the lock. Shape only the response.
      const thread = /\/v1\/rooms\/[^/]+\/messages\?afterSeq=/
      const earlier = '체험 신청 안내 문구 초안 올려요. 첫 문단만 봐 주세요.'
      await page.route(thread, async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const [head] = body.items
        if (head && !head.deleted) {
          body.items[0] = {
            id: head.id,
            seq: head.seq,
            senderId: head.senderId,
            createdAt: head.createdAt,
            deleted: false,
            body: '이윤서님이 김하늘님을 초대했어요',
            system: { kind: 'invite', actorId: head.senderId, memberIds: [head.senderId] },
          }
          const others = body.items.filter((m) => !m.deleted && !m.system && m.senderId !== head.senderId)
          const quote = { seq: 1, senderId: head.senderId, excerpt: earlier, attachmentCount: 1 }
          if (others.length) Object.assign(others.at(-1), { replyTo: quote, replyBeforeJoin: true })
          if (others.length > 1) Object.assign(others[0], { replyTo: null, replyBeforeJoin: true })
        }
        await route.fulfill({ response, json: body })
      })
      await reopen()
      await expect(page.locator('.msw-system').first()).toHaveText('이윤서님이 김하늘님을 초대했어요')
      const preview = page.locator('button.msw-quote', { hasText: earlier })
      await expect(preview).toContainText('첨부 1개')
      await inspect('chat-joined')
      await preview.click()
      const notice = page.locator('.mg-toast')
      await expect(notice).toHaveText('참여 이전 메시지라 이동할 수 없어요.')
      const [toastBox, composerBox] = await Promise.all([
        notice.boundingBox(),
        page.locator('.msw-conversation footer').boundingBox(),
      ])
      assert.ok(toastBox.y + toastBox.height <= composerBox.y, '토스트가 작성창을 가립니다')
      await expect(preview).toBeVisible()
      await page.unrouteAll({ behavior: 'wait' })
      // A direct room's menu hides it at once and offers 되돌리기. The room and its
      // hidden state exist only in these responses, so the stored list stays as is.
      const roomList = origin + '/v1/rooms?*'
      const stubId = 'visual-direct'
      let stubHidden = false
      await page.route(roomList, async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const [{ memberIds }] = body.items
        const direct = {
          id: stubId,
          kind: 'direct',
          version: 1,
          messageVersion: 0,
          name: '박솔',
          named: false,
          nameVersion: 0,
          pinned: false,
          alerts: 'all',
          memberIds: memberIds.slice(0, 2),
          lastSeq: 0,
          readSeq: 0,
          unreadCount: 0,
          mentioned: false,
          ...(stubHidden ? { hidden: true } : {}),
        }
        await route.fulfill({ response, json: { ...body, items: [...body.items, direct] } })
      })
      const hiding = origin + `/v1/rooms/${stubId}/hidden`
      await page.route(hiding, async (route) => {
        stubHidden = route.request().postDataJSON().hidden
        await route.fulfill({ status: 204, headers: { 'Cache-Control': 'no-store' } })
      })
      await reopen()
      const directRow = btn(/^박솔/)
      const hidToast = page.locator('.mg-toast')
      for (const w of [1440, 390]) {
        await width(w)
        if (w === 390) await click('대화 목록')
        await directRow.click({ button: 'right' })
        const hideItem =
          w === 390
            ? btn('대화 숨기기', page.locator('.msw-room-sheet'))
            : page.getByRole('menu').getByRole('menuitem', { name: '대화 숨기기' })
        await expect(hideItem).toBeInViewport()
        await expect(page.getByRole('menuitem', { name: '대화방 나가기' })).toHaveCount(0)
        await hideItem.click()
        await expect(dialog).toHaveCount(0)
        await expect(hidToast).toHaveText('대화를 숨겼어요.되돌리기')
        await expect(directRow).toHaveCount(0)
        await expect(hidToast).toBeInViewport()
        // PC keeps the open room and shows the toast above the composer; phones above the menu.
        const below = w === 390 ? page.locator('.mg-navigation') : page.locator('.msw-conversation footer')
        const [toastBox, belowBox] = await Promise.all([hidToast.boundingBox(), below.boundingBox()])
        assert.ok(toastBox.y + toastBox.height <= belowBox.y, '숨김 토스트가 아래 버튼을 가립니다')
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        if (w === 1440) await expect(page.locator('.msw-top h1')).toHaveText('신규 서비스 출시 준비')
        await click('되돌리기', hidToast)
        await expect(hidToast).toHaveCount(0)
        await expect(directRow).toBeVisible()
      }
      await width(1440)
      await page.unrouteAll({ behavior: 'wait' })
      await updateNotice(context)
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
    await click(/내 프로필/)
    await click('로그아웃')
    await click('로그아웃', dialog)
    await btn('로그인').waitFor()
    if (!owner) {
      await page.goto(origin + '/admin')
      await expect(loginId).toHaveValue('')
      await expect(loginId).toHaveAccessibleDescription('@sand.mingle.test')
      if (visual) await page.evaluate(() => Promise.all(Array.from(document.fonts, (face) => face.load())))
      await inspect('login-return')
      await click('비밀번호 찾기')
      await expect(loginId).toHaveAccessibleDescription('@sand.mingle.test')
      await loginId.fill(address('jin'))
      await expect(loginId).toHaveAccessibleDescription('')
      await loginId.fill('yun')
      const delivery = origin + '/v1/auth/password-links/request'
      await page.route(delivery, (route) => route.fulfill({ json: { expiresIn: 1800 } }))
      const checkCard = async () => {
        for (const w of [1440, 390, 320]) {
          await width(w)
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          await expect(btn('로그인으로 돌아가기')).toBeVisible()
        }
      }
      await checkCard()
      await click('링크 보내기')
      await expect(page.getByRole('heading', { name: '메일을 확인해 주세요' })).toBeVisible()
      await expect(btn(/^다시 보내기/)).toBeDisabled()
      await checkCard()
      await page.unroute(delivery)
      await click('로그인으로 돌아가기')
      await expect(loginId).toBeFocused()
      await click('다른 계정으로 로그인')
      await expect(loginId).toBeFocused()
      await expect(loginId).toHaveAccessibleDescription('')
      await loginId.fill(address('yun'))
      await page.locator('[name=password]').fill(keys.yun)
      await click('로그인')
      await btn('돌아가기').waitFor()
      await inspect('no-access')
      if (large && instance === 'test')
        await approvalFormLayout(page, origin, keys, (id) => inspect(id, false), large)
    }
  } finally {
    await context.close()
  }
}
try {
  for (const profile of profiles) {
    const large = profile === 'dark-large'
    // The run before may have registered the operator's app, and each one shows the registration.
    if (instance === 'test') {
      await forgetOperator(origin)
      // It also left the approval it was writing, while the next one starts with an empty list.
      await fixture(origin, (db) =>
        db.query("DELETE FROM approvals WHERE tenant_id='sand' AND state='draft' AND title=$1", [routeDraft]),
      )
    }
    await Promise.all([review(true, large), review(false, large)])
  }
  for (const profile of profiles) {
    const screens = new Set(data.filter((entry) => entry.profile === profile).map((entry) => entry.id))
    assert.ok(
      screens.size >= (instance === 'test' ? 70 : 64),
      `${profile}: only ${screens.size} screen states checked`,
    )
  }
  if (base) writeFileSync(`${base}/report.json`, JSON.stringify({ data, problems }, null, 2))
  for (const [profile, screen, width, ...result] of problems)
    console.error('UI regression:', profile, screen, width, JSON.stringify(result))
  assert.equal(problems.length, 0, 'See UI regression details above')
  console.log('PASS', data.length, 'viewport checks,', data.length / 5, 'desktop/mobile accessibility scans')
} finally {
  await browser.close()
}
