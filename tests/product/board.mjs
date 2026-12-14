import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'
import { api } from './access.mjs'

const button = (root, name) => root.getByRole('button', { name, exact: true })

export async function board(browser, origin, keys) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const project = '보드 ' + randomUUID().slice(0, 8)
  const [a, b, c] = ['접수', '검토', '발행'].map((text) => project + ' ' + text)
  const dialog = page.getByRole('dialog')
  const side = page.getByRole('complementary')
  const column = (status) => page.locator(`[data-column="${status}"]`)
  const card = (title) => page.locator('[data-card]').filter({ has: button(page, title) })
  const order = (status, titles) => expect(column(status).locator('.mg-task-title')).toHaveText(titles)
  const saved = () => expect(card(a)).not.toHaveAttribute('aria-busy', 'true')
  const open = async () => {
    await button(page, '업무').click()
    await side.getByRole('button', { name: /제품팀/ }).click()
  }
  async function drag(fraction) {
    const from = await button(page, a).boundingBox()
    const to = await card(b).boundingBox()
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height * fraction, { steps: 8 })
    await page.mouse.up()
    await expect(dialog).toHaveCount(0)
  }
  try {
    await loginPage(page, origin, keys, 'min')
    await open()
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'light')
    await expect(page.getByLabel('프로젝트 필터')).toBeHidden()
    await button(page, '캘린더').click()
    await button(page, '다음 달').click()
    const month = page.locator('.msw-month h2')
    const selected = await month.innerText()
    const otherTeam = side.getByRole('button', { name: /디자인팀/ })
    await expect(otherTeam).toHaveAttribute('aria-pressed', 'false')
    await otherTeam.click()
    await expect(otherTeam).toHaveAttribute('aria-pressed', 'true')
    await expect(month).toHaveText(selected)
    await side.getByRole('button', { name: /제품팀/ }).click()
    await expect(month).toHaveText(selected)
    await button(page, '보드').click()
    await button(side, '새 프로젝트').click()
    await dialog.getByLabel('프로젝트 이름').fill(project)
    await button(dialog, '프로젝트 만들기').click()
    await expect(button(side, project)).toHaveAttribute('aria-pressed', 'true')
    await button(page, '캘린더').click()
    const term = page.getByLabel('업무 제목 또는 설명 검색')
    const assignee = page.getByLabel('담당자 필터')
    await term.fill(project)
    await assignee.selectOption({ index: 1 })
    const chosen = await assignee.inputValue()
    await button(page, '대화').click()
    await button(page, '업무').click()
    await expect(month).toHaveText(selected)
    await expect(term).toHaveValue(project)
    await expect(assignee).toHaveValue(chosen)
    await expect(button(side, project)).toHaveAttribute('aria-pressed', 'true')
    await side.getByRole('button', { name: /디자인팀/ }).click()
    await expect(term).toHaveValue('')
    await expect(assignee).toHaveValue('')
    await side.getByRole('button', { name: /제품팀/ }).click()
    await expect(term).toHaveValue(project)
    await expect(assignee).toHaveValue(chosen)
    await button(page, '필터 초기화').click()
    await button(page, '보드').click()
    await button(side, project).click()
    for (const [name, status, title] of [
      ['할 일', 'todo', a],
      ['진행 중', 'doing', b],
      ['완료', 'done', c],
    ]) {
      await button(column(status), name + '에 업무 추가').click()
      await expect(dialog.locator('select[name=status]')).toHaveValue(status)
      await expect(dialog.locator('select[name=project] option:checked')).toHaveText(project)
      await dialog.getByLabel('업무 제목').fill(title)
      await button(dialog, '업무 만들기').click()
      await order(status, [title])
    }
    await drag(0.25)
    await order('doing', [a, b])
    await saved()
    await drag(0.75)
    await order('doing', [b, a])
    await saved()
    await page.reload()
    await open()
    await button(side, project).click()
    await order('doing', [b, a])

    const id = await card(a).getAttribute('data-card')
    await page.getByLabel(a + ' 상태 변경').selectOption('done')
    await order('done', [c, a])
    await saved()
    // Hold the first save until a second gesture has updated the same card.
    const gate = Promise.withResolvers()
    await page.route(
      origin + '/v1/tasks/' + id,
      async (route) => {
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await button(page, a).press('Alt+ArrowLeft')
      await order('doing', [b, a])
      await button(page, a).press('Alt+ArrowLeft')
      await order('todo', [a])
      await expect(card(a)).toHaveAttribute('aria-busy', 'true')
      await button(page, a).click()
      await expect(dialog).toHaveCount(0)
    } finally {
      gate.resolve()
    }
    await expect(dialog.locator('select[name=status]')).toHaveValue('todo')
    await dialog.getByLabel('설명').fill('이동 직후 저장')
    await button(dialog, '변경 저장').click()
    await expect(dialog).toHaveCount(0)
    await saved()
    await expect(page.locator('.msw-move-error')).toHaveCount(0)
    const member = api(origin)
    await member.login('yun', keys.yun, 'sand')
    const path = '/tasks/' + id
    const task = await member.get(path)
    assert.equal(task.status, 'todo')
    assert.equal(task.description, '이동 직후 저장')
    assert.equal(task.version, 7)
    await member.patch(path, { status: 'done' }, task.etag, 403)
    await member.request('DELETE', '/auth/sessions/current', undefined, 204)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.msw-board')).toBeVisible()
    await expect(page.getByLabel('프로젝트 필터')).toBeVisible()
    assert.ok(
      await page.locator('.msw-board').evaluate((el) => {
        const lanes = [...el.querySelectorAll('[data-column]')].map((lane) => lane.getBoundingClientRect())
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          el.scrollWidth > el.clientWidth &&
          lanes.length === 3 &&
          lanes.every((r, i) => !i || r.left >= lanes[i - 1].right)
        )
      }),
    )
    await button(page, '캘린더').click()
    const today = page.locator('.msw-pick-day[aria-current=date]')
    if (!(await today.count())) await button(page, '오늘').click()
    const other = page
      .locator('.msw-grid section[data-faded=false] .msw-pick-day:not([aria-current])')
      .first()
    await other.click()
    await expect(other).toHaveAttribute('aria-pressed', 'true')
    const fill = (el) => getComputedStyle(el).backgroundColor
    assert.notEqual(await today.evaluate(fill), await other.evaluate(fill))
  } finally {
    await context.close()
  }
}
