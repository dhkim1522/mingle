// Run against the seeded development server only. Captures are opt-in and stay outside the repository.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { address } from './managed-login.mjs'

const origin = 'http://127.0.0.1:49840'
const base = process.env.MINGLE_LAYOUT_DIR
if (base) mkdirSync(base, { recursive: true })
const keys = JSON.parse(readFileSync('apps/server/.local/dev/accounts.json', 'utf8'))
const data = []
const problems = []
const tabPositions = new Map()
const browser = await chromium.launch()
async function review(owner) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    locale: 'ko-KR',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => problems.push(e.name))
  const alias = owner ? 'owner' : 'min'
  const dialog = page.getByRole('dialog')
  const btn = (name, root = page) => root.getByRole('button', { name, exact: true }).first()
  const click = (name, root) => btn(name, root).click()
  const wait = (ms) => page.waitForTimeout(ms)
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: w < 380 ? 700 : w < 800 ? 844 : w < 1300 ? 768 : 900 })
    await page.evaluate(() => document.fonts.ready)
    await wait(75)
  }
  async function inspect(id) {
    await wait(165)
    for (const w of [1440, 1024, 820, 390, 320]) {
      await width(w)
      if (w === 1440) {
        const rules = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        for (const v of rules.violations) problems.push([id, v.id, v.nodes[0].target])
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
      const group = ['rules', 'leave-policy', 'approval-policy'].includes(id)
        ? '정책 종류'
        : ['hr', 'contracts', 'ledger'].includes(id)
          ? '구성원별 인사 메뉴'
          : undefined
      if (group) {
        const box = await page.getByRole('group', { name: group, exact: true }).boundingBox()
        assert.ok(box, group)
        const key = group + '-' + w
        const position = [box.x, box.y, box.height].map(Math.round)
        const initial = tabPositions.get(key)
        if (!initial) tabPositions.set(key, position)
        else if (position.some((value, i) => Math.abs(value - initial[i]) > 1))
          problems.push([id, w, 'tab movement', initial, position])
      }
      data.push({ id, w, ...result })

      if (result.over || result.clipped.length || result.escaped.length || result.tiny.length)
        problems.push([id, w, result])
      if (base && [1440, 390, 320].includes(w))
        await page.screenshot({ path: `${base}/${id}-${w}.png`, animations: 'disabled' })
    }
    await width(1440)
    console.log('checked', id)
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
    await page.goto(origin + (owner ? '/platform' : '/login'))
    await btn('로그인').waitFor()
    assert.equal(new URL(page.url()).origin, origin)
    await inspect(owner ? 'platform-login' : 'login')
    await page.locator('[name=email]').fill(address(alias))
    await page.locator('[name=password]').fill(keys[alias])
    await click('로그인')
    await btn(owner ? '운영 종료' : '새 대화').waitFor()
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light')
    if (owner) {
      await item('ops')
      await item('create-company', '고객사 등록', true)
      await item('events', '운영 기록')
      await item('ops-settings', '개인 설정', true)
    } else {
      await item('start')
      await item('new-room', '새 대화', true)
      await item('chat', /신규 서비스 출시 준비/)
      await width(390)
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
      await keyword.fill('')
      await item('unread', '안 읽음')
      await item('board', '업무')
      await item('task', '새 업무', true)
      await item('project', '새 프로젝트', true)
      await item('detail', /자주 묻는 질문/, true)
      await item('calendar', '캘린더')
      await item('event', '새 일정', true)
      await item('contacts', '주소록')
      await item('profile', /이윤서/, true)
      await item('inbox', '알림')
      await item('approvals', '결재')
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
      await item('leave', '휴가')
      await item('request', '휴가 신청', true)
      await item('account', '내 계정', true)
      await click('개인 설정')
      await dialog.waitFor()
      await inspect('settings')
      await click('대화와 업무', dialog)
      await inspect('settings-work')
      await click('취소', dialog)
      await expect(dialog).toHaveCount(0)
      await click('고객사 관리')
      await btn('계정 발급').waitFor()
      await item('home')
      await item('members', '조직·계정')
      for (const [key, n] of [
        ['roles', '역할 관리'],
        ['manage', '계정 관리'],
        ['team', '팀 만들기'],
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
      await item('hr', '인사 관리')
      await item('register', '인사 기록 등록', true)
      await item('contracts', '계약 문서')
      await item('ledger', '휴가 원장')
      await item('correction', '근태 정정')
    }

    const out = owner ? '운영 종료' : '로그아웃'
    await click(out)
    await click(out, dialog)
    await btn('로그인').waitFor()
  } finally {
    await context.close()
  }
}
try {
  await Promise.all([review(true), review(false)])
  if (base) writeFileSync(`${base}/report.json`, JSON.stringify({ data, problems }, null, 2))
  assert.deepEqual(problems, [])
  console.log('PASS', data.length, 'viewport checks,', data.length / 5, 'desktop accessibility scans')
} finally {
  await browser.close()
}
