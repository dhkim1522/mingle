import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { freshCompany } from './fresh-company.mjs'
import { publish, workRules } from './home.mjs'
import { loginPage, returnToTab } from './managed-login.mjs'

const zone = 'Asia/Seoul'
const seoulDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: zone })
const menu = (page, name) => page.getByRole('button', { name, exact: true }).first()

/** Keeps the answers of these addresses waiting, or answers in the server's place. */
async function hold(page, pattern) {
  let open
  let reply
  let waiting = 0
  const gate = new Promise((done) => {
    open = done
  })
  const handler = async (route) => {
    waiting++
    await gate
    await (reply ? route.fulfill(reply) : route.continue()).catch(() => {})
  }
  await page.route(pattern, handler)
  return {
    waiting: () => waiting,
    async release(instead) {
      reply = instead
      open()
      await page.unroute(pattern, handler)
    },
  }
}

// Home is asked for together with the names. What changes until the names are here must not be missing from it.
async function changedMeanwhile(browser, origin, member, team) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  page.setDefaultTimeout(10_000)
  try {
    const names = await hold(page, /\/v1\/members(\?|$)/)
    const early = page.waitForResponse((response) => response.url().endsWith('/v1/me/home'))
    const live = new Promise((done) =>
      page.on('websocket', (socket) =>
        socket.on('framereceived', ({ payload }) => {
          if (String(payload).includes('"ready"')) done()
        }),
      ),
    )
    await loginPage(page, origin, { [member.email]: member.password }, member.email)
    await early
    await live
    // From another device of theirs.
    await member.post(`/teams/${team.id}/tasks`, {
      title: '방금 만든 업무',
      assigneeId: member.id,
      dueOn: seoulDay(),
    })
    // Long enough for the page to hear of it, and short of the time an early answer is good for.
    await page.waitForTimeout(800)
    await names.release()
    await expect(page.getByText('방금 만든 업무').first()).toBeVisible({ timeout: 3000 })
  } finally {
    await page.close()
  }
}

// Home and the calendar open again with what they showed last while the new answer is on its way, and what
// they kept never outlives the sign-in, the company or the rights it was read with.
export async function reopen(origin, keys, browser) {
  const operator = api(origin, 'platform')
  await operator.login('owner', keys.owner)
  const admin = await freshCompany(origin, operator, keys.owner, '다시 열기')
  const outsider = await freshCompany(origin, operator, keys.owner, '옆 회사')
  const team = await admin.post('/admin/teams', { name: '제품팀' })
  const member = await admin.colleague('ga', '가람', [team.id])
  await publish(admin, 'work', workRules)
  const mark = '비밀 출시 준비'
  const task = await member.post(`/teams/${team.id}/tasks`, {
    title: mark + ' 업무',
    assigneeId: member.id,
    dueOn: seoulDay(),
  })
  const at = (hour) => new Date(`${seoulDay()}T${hour}:00:00+09:00`).toISOString()
  await admin.post('/company/events', {
    kind: 'company',
    title: mark + ' 행사',
    startsAt: at('10'),
    endsAt: at('11'),
    timeZone: zone,
    attendeeIds: [],
    audienceTeamIds: [team.id],
  })

  await changedMeanwhile(browser, origin, member, team)

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  page.setDefaultTimeout(10_000)
  const signIn = (user) => loginPage(page, origin, { [user.email]: user.password }, user.email)
  const secret = page.getByText(mark)
  const work = page.getByText(mark + ' 업무').first()
  const event = page.getByText(mark + ' 행사').first()
  const clock = page.getByRole('button', { name: '출근하기', exact: true })
  // Every moment counts, so the page itself notes whether the words were ever there.
  const watch = () =>
    page.evaluate((mark) => {
      window.leaked = false
      const look = () => {
        if (document.body.innerText.includes(mark)) window.leaked = true
      }
      look()
      window.watching?.disconnect()
      window.watching = new MutationObserver(look)
      window.watching.observe(document.body, { childList: true, subtree: true, characterData: true })
    }, mark)
  const leaked = () => page.evaluate(() => window.leaked)
  try {
    await signIn(member)
    await expect(work).toBeVisible()
    await expect(clock).toBeEnabled()

    // The calendar is read once, then shown again at once.
    await menu(page, '일정').click()
    await expect(event).toBeVisible()
    await menu(page, '홈').click()
    await expect(work).toBeVisible()
    const month = await hold(page, '**/v1/company/calendar?*')
    await menu(page, '일정').click()
    await expect(event).toBeVisible()
    await expect.poll(month.waiting).toBeGreaterThan(0)
    await month.release()

    // So is home. Nothing can be recorded against the kept clock until the server has answered.
    const home = await hold(page, '**/v1/me/home')
    const shift = await hold(page, '**/v1/me/shifts/current')
    await menu(page, '홈').click()
    await expect(work).toBeVisible()
    await expect(clock).toBeDisabled()
    await expect.poll(home.waiting).toBeGreaterThan(0)
    await home.release()
    await shift.release()
    await expect(clock).toBeEnabled()

    // The new answer takes the place of the old one.
    await menu(page, '일정').click()
    await expect(event).toBeVisible()
    await member.patch(`/tasks/${task.id}`, { title: mark + ' 바뀐 업무' }, task.etag)
    await menu(page, '홈').click()
    await expect(page.getByText(mark + ' 바뀐 업무').first()).toBeVisible()
    await expect(work).toHaveCount(0)

    // A lost connection leaves what was there. A refusal takes it away, also from the next visit.
    await menu(page, '일정').click()
    await expect(event).toBeVisible()
    const lost = await hold(page, '**/v1/me/home')
    await lost.release({ status: 503, json: { code: 'UNAVAILABLE' } })
    await menu(page, '홈').click()
    await expect(secret.first()).toBeVisible()
    await menu(page, '일정').click()
    const refuse = (route) => route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } })
    await page.route('**/v1/me/home', refuse)
    await menu(page, '홈').click()
    await expect(page.getByText('이 작업에 필요한 권한이 없어요.').first()).toBeVisible()
    await expect(secret).toHaveCount(0)
    await page.unroute('**/v1/me/home', refuse)
    await menu(page, '일정').click()
    await expect(event).toBeVisible()
    const again = await hold(page, '**/v1/me/home')
    await menu(page, '홈').click()
    await expect.poll(again.waiting).toBeGreaterThan(0)
    await expect(secret).toHaveCount(0)
    await again.release()
    await expect(secret.first()).toBeVisible()

    // Nothing of it is written to the browser.
    const stored = await page.evaluate(async () =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }, await indexedDB.databases()]),
    )
    assert.ok(!stored.includes(mark), 'home and calendar stay out of the browser storage')

    // Another company signs in on the same page, without a reload, while every answer is slow.
    const swap = async (user) => {
      const answers = await hold(page, /\/v1\/(?:me\/home|me\/shifts\/current|company\/calendar)/)
      await page.evaluate(() => {
        window.samePage = true
      })
      return async () => {
        await page.locator('input[name=email]').waitFor()
        await watch()
        await page.locator('input[name=email]').fill(user.email)
        await page.locator('input[name=password]').fill(user.password)
        await page.getByRole('button', { name: '로그인', exact: true }).click()
        await menu(page, '일정').click()
        await expect.poll(answers.waiting).toBeGreaterThan(1)
        await menu(page, '홈').click()
        await page.waitForTimeout(300)
        assert.equal(await page.evaluate(() => window.samePage), true, 'the page was not reloaded')
        assert.equal(await leaked(), false, 'nothing of the last sign-in is shown')
        await answers.release()
      }
    }
    const other = await swap(outsider)
    await page.getByRole('button', { name: /내 프로필/ }).click()
    await page.getByRole('button', { name: '로그아웃', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '로그아웃', exact: true }).click()
    await other()
    await page.waitForLoadState('networkidle')
    assert.equal(await leaked(), false, 'another company never sees it')
  } finally {
    await page.close()
  }

  // A change of rights ends the sign-in. What was kept before it is gone as well.
  const second = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' })
  second.setDefaultTimeout(10_000)
  try {
    await loginPage(second, origin, { [member.email]: member.password }, member.email)
    await expect(second.getByText(mark).first()).toBeVisible()
    const answers = await hold(second, '**/v1/me/home')
    const row = await admin.get('/admin/members/' + member.id)
    await admin.patch(
      '/admin/members/' + member.id,
      { roles: { admin: false, hrAll: false, hrTeamIds: [], leadTeamIds: [team.id] } },
      row.etag,
    )
    // The open screen hears who ended the sign-in, and says so until the person goes on.
    await expect(second.getByRole('heading', { name: '관리자가 내 정보를 변경했어요' })).toBeVisible()
    await returnToTab(second)
    await second.getByRole('button', { name: '다시 로그인' }).waitFor()
    await expect(second.getByText(mark)).toHaveCount(0)
    await answers.release()
  } finally {
    await second.close()
  }
}
