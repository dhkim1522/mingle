import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { expect } from '@playwright/test'
import { fixture, loginPage } from './managed-login.mjs'
import { chooseOne, fillWhen, peopleField, whenField } from './people.mjs'

function button(parent, name) {
  return parent.getByRole('button', { name, exact: true })
}

export async function workspace(browser, origin, keys) {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()])
  const errors = []
  try {
    async function signIn(context, alias) {
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.name))
      await loginPage(page, origin, keys, alias)
      await expect(page).toHaveURL(/\/app$/)
      await button(page, '대화').click()
      await expect(
        page.locator('.msw-rooms .msw-between').getByRole('button', { name: '새 대화' }),
      ).toBeVisible()
      return page
    }
    const [lead, member] = await Promise.all([signIn(contexts[0], 'min'), signIn(contexts[1], 'yun')])
    const suffix = randomUUID().slice(0, 8)
    const message = `둘만의 대화 ${suffix}`
    const title = `일정 검토 ${suffix}`
    const meeting = `주간 회의 ${suffix}`
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
    const dialog = member.getByRole('dialog')
    await button(lead, '주소록').click()
    const contact = lead.getByRole('button', { name: /이윤서/ })
    await contact.click()
    await lead.keyboard.press('Escape')
    await expect(contact).toBeFocused()
    await contact.click()
    // A failure is told in the profile, which stays for another try.
    await lead.route('**/v1/rooms', (route) =>
      route.request().method() === 'POST' ? route.abort() : route.continue(),
    )
    const talk = button(lead.getByRole('dialog'), '1:1 대화')
    const known = await lead.evaluate(async () => {
      const { membershipId } = await (await fetch('/v1/auth/session')).json()
      const headers = { 'X-Membership-Id': membershipId }
      const [rooms, people] = await Promise.all(
        ['rooms', 'members?limit=100'].map(async (path) => (await fetch('/v1/' + path, { headers })).json()),
      )
      const person = people.items.find(({ displayName }) => displayName === '이윤서')
      return rooms.items.some(({ kind, memberIds }) => kind === 'direct' && memberIds.includes(person.id))
    })
    if (!known) {
      await talk.click()
      await expect(lead.getByRole('dialog').getByRole('alert')).toBeVisible()
    }
    await lead.unroute('**/v1/rooms')
    // It goes straight to the conversation, without asking for the same person again.
    await talk.click()
    await expect(lead.getByRole('dialog')).toHaveCount(0)
    await expect(lead.getByRole('heading', { name: '이윤서' })).toBeVisible()
    // Both users are in the room before sending. The second page must
    // receive the message without a navigation, reload or local mutation.
    await member
      .getByRole('complementary')
      .getByRole('button', { name: /김하늘/ })
      .click()
    await expect(member.getByLabel('메시지 보내기')).toBeEnabled()
    await lead.getByLabel('메시지 보내기').fill(message)
    const desktop = lead.context().waitForEvent('page')
    await button(lead, '개인 설정').click()
    await button(lead.getByRole('dialog'), '관리자 시스템').click()
    const admin = await desktop
    await expect(button(admin, '조직 관리')).toBeVisible()
    await admin.close()
    await lead.keyboard.press('Escape')
    await expect(lead.getByLabel('메시지 보내기')).toHaveValue(message)
    await button(lead, '메시지 전송').click()
    const received = member.getByRole('article').filter({ hasText: message })
    await expect(received).toHaveCount(1, { timeout: 10000 })
    const messageMenu = button(received, '메시지 메뉴')
    const bubble = received.locator('.mg-bubble-body')
    const position = await bubble.boundingBox()
    await messageMenu.click()
    await expect(member.getByRole('menuitem', { name: '메시지 삭제' })).toHaveCount(0)
    await expect(member.getByRole('menuitem', { name: '메시지 수정' })).toHaveCount(0)
    expect(await bubble.boundingBox()).toEqual(position)
    await member.getByRole('menuitem', { name: '업무 만들기' }).click()
    // The first line of the message is already the title, and leaving it as it is loses nothing.
    await expect(dialog.getByLabel('업무 제목')).toHaveValue(message)
    await member.keyboard.press('Escape')
    await expect(messageMenu).toBeFocused()
    await messageMenu.click()
    await member.getByRole('menuitem', { name: '업무 만들기' }).click()
    // Only what most tasks need is asked first. The rest waits behind one button, also for the keyboard.
    const more = button(dialog, '상세 설정')
    const details = dialog.locator('#msw-task-more')
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(details).toBeHidden()
    await expect(dialog.getByLabel('마감일')).toBeVisible()
    await more.focus()
    await member.keyboard.press('Enter')
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(more).toBeFocused()
    await member.keyboard.press('Tab')
    await expect(dialog.getByLabel('설명')).toBeFocused()
    await expect(dialog.getByLabel('설명')).toHaveValue('')
    for (const id of ['project', 'status', 'start']) await expect(details.locator('#msw-' + id)).toBeVisible()
    // With one team there is nothing to pick. The note still names it.
    await expect(dialog.getByLabel('공개할 팀')).toHaveCount(0)
    await expect(dialog.getByText(/^제품팀 구성원 \d+명에게 공개$/)).toBeVisible()
    await dialog.getByLabel('업무 제목').fill(title)
    await chooseOne(dialog, '담당자', '김하늘')
    // The due date follows the start only while it would come before it.
    await dialog.getByLabel('시작일').fill(today)
    await expect(dialog.getByLabel('마감일')).toHaveValue(today)
    // A problem caused by a folded field opens it again, and it stays open once solved.
    await more.click()
    await expect(details).toBeHidden()
    await dialog.getByLabel('마감일').fill('')
    await button(dialog, '팀에 공유').click()
    await expect(dialog.locator('.mg-field-error')).toHaveText('시작일을 정했다면 마감일도 선택해 주세요.')
    await expect(dialog.getByLabel('마감일')).toBeFocused()
    await expect(details.locator('#msw-start')).toBeVisible()
    await dialog.getByLabel('마감일').fill(today)
    await expect(dialog.locator('.mg-field-error')).toHaveCount(0)
    await expect(details).toBeVisible()
    // What was typed survives folding, the question before leaving, and is saved with the task.
    await dialog.getByLabel('설명').fill(`접어 둔 설명 ${suffix}`)
    await more.click()
    await expect(details).toBeHidden()
    await member.keyboard.press('Escape')
    await button(member, '계속 작성').click()
    await expect(dialog.getByLabel('업무 제목')).toHaveValue(title)
    await expect(details).toBeHidden()
    await button(dialog, '팀에 공유').click()
    await button(member, '업무 보기').click()
    await expect(button(dialog, '원문 열기')).toBeVisible()
    // An existing task shows every field at once.
    await expect(button(dialog, '상세 설정')).toHaveCount(0)
    await expect(dialog.getByLabel('설명')).toHaveValue(`접어 둔 설명 ${suffix}`)
    await expect(dialog.getByLabel('시작일')).toHaveValue(today)
    await button(dialog, '닫기').click()
    // Open the same task from the confirmation, then find it by keyword on the board.
    await button(member, '캘린더에서 보기').click()
    await expect(button(member, `업무 · ${title}`)).toBeVisible()
    await button(member, '보드').click()
    const keyword = member.getByLabel('업무 제목 또는 설명 검색')
    await keyword.fill('검색 결과 없음 ' + suffix)
    await member.locator('.msw-teams button[aria-pressed=true]').first().click()
    await expect(keyword).toHaveValue('검색 결과 없음 ' + suffix)
    await expect(member.getByText('검색 결과가 없어요')).toBeVisible()
    await button(member, '필터 초기화').click()
    await expect(keyword).toHaveValue('')
    await expect(button(member, '새 프로젝트')).toHaveCount(0)
    await button(member, title).click()
    await dialog.getByLabel('설명').fill(`수정본 ${suffix}`)
    await member.locator('.mg-overlay').click({ position: { x: 10, y: 200 } })
    await button(member, '계속 작성').click()
    await expect(dialog.getByLabel('설명')).toHaveValue(`수정본 ${suffix}`)
    // Opening a notification must reauthorize and land on its team + item.
    await button(lead, '알림').click()
    await lead.getByLabel('알림 종류').selectOption('task')
    await lead.locator('.msw-notification').filter({ hasText: title }).click()
    await expect(lead.getByRole('dialog').getByLabel('업무 제목')).toHaveValue(title)
    await button(lead.getByRole('dialog'), '닫기').click()
    await expect(lead.getByRole('region', { name: '알림 목록' })).toHaveCount(0)
    await lead
      .getByRole('complementary')
      .getByRole('button', { name: /제품팀/ })
      .click()
    await button(lead, '새 프로젝트').click()
    const project = lead.getByLabel('프로젝트 이름')
    await project.fill(title)
    await lead.keyboard.press('Escape')
    await button(lead, '계속 작성').click()
    await expect(project).toHaveValue(title)
    await button(lead.getByRole('dialog'), '닫기').click()
    await button(lead, '나가기').click()
    await expect(lead.getByRole('dialog')).toHaveCount(0)
    // The board moves the card before the server answers, so wait for the saved change itself.
    const moved = lead.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.url().includes('/v1/tasks/'),
    )
    await lead.getByLabel(`${title} 상태 변경`).selectOption('doing')
    assert.equal((await moved).status(), 200)
    await expect(button(lead.getByRole('region', { name: '진행 중' }), title)).toBeVisible()
    // A second editor with a stale ETag keeps the concurrent status change and saves its own field.
    await button(dialog, '저장').click()
    await expect(member.getByText('업무를 저장했어요.', { exact: true })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(member.getByLabel(`${title} 상태 변경`)).toHaveValue('doing')
    await button(member, '캘린더').click()
    await expect(button(member, `업무 · ${title}`)).toBeVisible()
    await button(member, '새 일정').click()
    await dialog.getByLabel('일정 제목').fill(meeting)
    // Moving the start keeps the length, so the end goes along with it.
    const read = async (title) =>
      (await Promise.all(whenField(dialog, title).map((field) => field.inputValue()))).join('T')
    const [starts, ends] = [await read('시작'), await read('종료')]
    const shifted = (value, hours) =>
      new Date(Date.parse(value + 'Z') + hours * 3_600_000).toISOString().slice(0, 16)
    for (const hours of [24, 15, 0]) {
      await fillWhen(dialog, '시작', shifted(starts, hours))
      await dialog.getByLabel('일정 제목').click()
      await expect.poll(() => read('종료')).toBe(shifted(ends, hours))
    }
    // An end before the start is said once its time is left, and only what is missing is marked on save.
    const [lastDay, lastTime] = whenField(dialog, '종료')
    await fillWhen(dialog, '종료', shifted(starts, -24))
    await dialog.getByLabel('일정 제목').click()
    await expect(dialog.getByText('종료 시간은 시작 시간보다 늦게 선택해 주세요.')).toBeVisible()
    await fillWhen(dialog, '종료', ends)
    await lastTime.fill('')
    await button(dialog, '등록').click()
    await expect(dialog.getByText('종료 시간을 선택해 주세요.')).toBeVisible()
    await expect(lastTime).toHaveAttribute('aria-invalid', 'true')
    await expect(lastTime).toBeFocused()
    await expect(lastDay).not.toHaveAttribute('aria-invalid', 'true')
    await lastTime.fill(ends.slice(11))
    await lastDay.fill('')
    await button(dialog, '등록').click()
    await expect(dialog.getByText('종료 날짜를 선택해 주세요.')).toBeVisible()
    await expect(lastDay).toBeFocused()
    await lastDay.fill(ends.slice(0, 10))
    await button(dialog, '등록').click()
    await expect(member.getByRole('button', { name: new RegExp(`일정 · .*${meeting}`) })).toBeVisible()
    await button(member, '보드').click()
    await expect(button(member, title)).toBeVisible()
    await expect(button(member, meeting)).toHaveCount(0)
    await button(lead, '알림').click()
    await lead.getByLabel('알림 종류').selectOption('calendar')
    await lead.locator('.msw-notification').filter({ hasText: meeting }).click()
    await expect(lead.getByRole('dialog').getByLabel('일정 제목')).toHaveValue(meeting)
    await button(lead.getByRole('dialog'), '닫기').click()
    await expect(lead.getByRole('region', { name: '알림 목록' })).toHaveCount(0)
    await button(member, title).click()
    await expect(dialog.getByLabel('설명')).toHaveValue(`수정본 ${suffix}`)
    await button(dialog, '원문 열기').click()
    await expect(received).toBeVisible()
    // A chat draft is private to its room, even across area changes.
    const draft = `작성 중 ${suffix}`
    await member.getByLabel('메시지 보내기').fill(draft)
    await button(member, '알림').click()
    await member.getByLabel('알림 종류').selectOption('message')
    await member.keyboard.press('Escape')
    await expect(button(member, '알림')).toBeFocused()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue(draft)
    await button(member, '알림').click()
    await member.getByLabel('알림 종류').selectOption('message')
    await member.getByRole('button', { name: /김하늘.*새 메시지/ }).click()
    await expect(member.locator('[data-source=true]').filter({ hasText: message })).toBeVisible()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue(draft)
    // A search hit jumps to the original. Reply selection and cancellation preserve text.
    await member.setViewportSize({ width: 390, height: 844 })
    await button(member, '대화 목록').click()
    const search = member.getByLabel('구성원·대화방·메시지 검색')
    await search.fill(message)
    const hits = member.getByRole('region', { name: '검색 결과', exact: true })
    await hits.getByRole('button').filter({ hasText: message }).click()
    const selected = member.locator('[data-source=true]').filter({ hasText: message })
    await expect(selected).toBeFocused()
    const compose = member.getByLabel('메시지 보내기')
    const beginReply = async () => {
      await button(selected, '메시지 메뉴').click()
      await member.getByRole('menuitem', { name: '답장' }).click()
      await expect(compose).toBeFocused()
      await expect(compose).toHaveValue(draft)
    }
    await beginReply()
    await button(member, '답장 취소').click()
    await expect(compose).toHaveValue(draft)
    await beginReply()
    const response = '원문 답장 ' + suffix
    await compose.fill(response)
    await button(member, '메시지 전송').click()
    const answer = member.getByRole('article').filter({ hasText: response })
    const quote = answer.getByRole('button', { name: /원문으로 이동/ })
    await expect(quote).toContainText(message)
    await quote.click()
    await expect(selected).toBeFocused()
    await expect(answer).toBeVisible()
    expect(await member.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await member.setViewportSize({ width: 1280, height: 800 })
    await compose.fill(draft)
    await expect(hits.getByRole('button').filter({ hasText: message })).toHaveCount(1)
    // The header search looks in this conversation only, beside it on a PC and over it on a phone.
    await search.fill('')
    const magnifier = button(member, '이 대화에서 검색')
    const find = member.getByRole('complementary', { name: '이 대화에서 검색' })
    const findField = find.getByLabel('이 대화에서 검색')
    const found = find.getByRole('button').filter({ hasText: message }).last()
    const scopedSearch = member.waitForRequest((request) => request.url().includes('/messages/search'))
    await magnifier.click()
    await expect(findField).toBeFocused()
    await findField.fill(message)
    expect((await scopedSearch).postDataJSON().roomId).toBeTruthy()
    await found.click()
    await expect(selected).toBeFocused()
    await expect(findField).toHaveValue(message)
    await expect(found).toHaveAttribute('aria-current', 'location')
    await findField.press('Escape')
    await expect(find).toHaveCount(0)
    await expect(magnifier).toBeFocused()
    await expect(compose).toHaveValue(draft)
    await member.setViewportSize({ width: 390, height: 844 })
    await magnifier.click()
    await expect(findField).toHaveValue('')
    await findField.fill(message)
    await expect(compose).toBeHidden()
    await found.click()
    await expect(find).toHaveCount(0)
    await expect(selected).toBeFocused()
    await expect(compose).toHaveValue(draft)
    // Leaving the conversation closes the search.
    await magnifier.click()
    await expect(findField).toHaveValue(message)
    await button(member, '대화 목록').click()
    await expect(find).toHaveCount(0)
    await member.locator('.msw-room-list').getByTitle('김하늘').click()
    await expect(compose).toHaveValue(draft)
    await expect(find).toHaveCount(0)
    // Beside the list the results still cover the messages, so every way in closes them.
    await member.setViewportSize({ width: 1024, height: 800 })
    await magnifier.click()
    await expect(compose).toBeHidden()
    await member.locator('.msw-room-list').getByTitle('김하늘').click()
    await expect(find).toHaveCount(0)
    await expect(compose).toHaveValue(draft)
    await search.fill(message)
    for (const open of [
      () => hits.getByRole('button').filter({ hasText: message }).click(),
      async () => {
        await button(member, '알림').click()
        await member.getByLabel('알림 종류').selectOption('message')
        await member.getByRole('button', { name: /김하늘.*새 메시지/ }).click()
      },
    ]) {
      await magnifier.click()
      await expect(findField).toBeFocused()
      await open()
      await expect(find).toHaveCount(0)
      await expect(selected).toBeFocused()
      await expect(compose).toHaveValue(draft)
    }
    await member.setViewportSize({ width: 1280, height: 800 })
    await expect(hits.getByRole('button').filter({ hasText: message })).toHaveCount(1)
    // Several matches open that conversation's own search with the same words, and the list stays.
    await search.fill(suffix)
    const roomLine = hits.getByRole('button').filter({ hasText: '김하늘' })
    await expect(roomLine).toContainText(/[2-9]건/)
    await expect(hits.getByText('구성원')).toHaveCount(0)
    for (const width of [1280, 390]) {
      await member.setViewportSize({ width, height: 844 })
      if (width === 390) await button(member, '대화 목록').click()
      await roomLine.click()
      await expect(findField).toHaveValue(suffix)
      await expect(find.getByRole('button').filter({ hasText: message })).toHaveCount(1)
      await expect(find.locator('[aria-current]')).toHaveCount(0)
      await button(find, '검색 닫기').click()
      await expect(compose).toHaveValue(draft)
    }
    await member.setViewportSize({ width: 1280, height: 800 })
    // A colleague's name opens the direct conversation, whether or not there is one yet.
    await search.fill('박솔')
    const person = hits
      .getByRole('button')
      .filter({ has: member.getByText('박솔', { exact: true }) })
      .first()
    await expect(person.locator('mark')).toHaveText('박솔')
    await expect(hits.getByRole('heading', { name: '구성원' })).toBeVisible()
    await expect(member.getByRole('group', { name: '대화 읽음 상태' })).toHaveCount(0)
    // A failure can be closed. A late answer never replaces the conversation opened meanwhile.
    const make = (url) => url.pathname === '/v1/rooms'
    const notMade = member.locator('.msw-rooms').getByRole('alert')
    await member.route(make, (route) =>
      route.request().method() === 'POST' ? route.abort('connectionreset') : route.fallback(),
    )
    await person.click()
    await expect(notMade).toBeVisible()
    await button(notMade, '안내 닫기').click()
    await expect(notMade).toHaveCount(0)
    await person.click()
    await expect(notMade).toBeVisible()
    await member.unroute(make)
    const held = Promise.withResolvers()
    await member.route(make, (route) =>
      route.request().method() === 'POST' ? held.resolve(route) : route.fallback(),
    )
    await person.click()
    const late = await held.promise
    await expect(notMade).toHaveCount(0)
    await search.fill(message)
    await roomLine.click()
    await expect(selected).toBeFocused()
    const answered = member.waitForResponse(
      (response) => make(new URL(response.url())) && response.status() === 201,
    )
    await late.fulfill({ status: 201, json: { id: 'late' } })
    await answered
    await member.evaluate(() => new Promise((done) => setTimeout(done, 200)))
    await expect(member.getByRole('heading', { name: '김하늘' })).toBeVisible()
    await expect(compose).toHaveValue(draft)
    await member.unroute(make)
    await search.fill('박솔')
    await person.click()
    await expect(member.getByRole('heading', { name: '박솔' })).toBeVisible()
    await expect(search).toHaveValue('박솔')
    await search.fill('김하늘')
    await hits.getByRole('button').filter({ hasText: '김하늘' }).first().click()
    await expect(compose).toHaveValue(draft)
    await expect(hits.getByRole('button').filter({ hasText: '김하늘' })).toHaveCount(1)
    await button(member, '검색 지우기').click()
    await expect(search).toBeFocused()
    await expect(search).toHaveValue('')
    await expect(hits).toHaveCount(0)
    await search.fill(message)
    // Deleting the chat message must revoke search hits, previews and task links.
    await button(lead, '대화').click()
    const original = lead.getByRole('article', { name: '내 메시지' }).filter({ hasText: message })
    // Edit: cancel keeps the text, empty text cannot be saved, a save reaches the other member.
    const editCompose = lead.getByLabel('메시지 보내기')
    const secondMessage = `검토 시간 ${suffix}`
    await editCompose.fill(secondMessage)
    await button(lead, '메시지 전송').click()
    const secondBubble = lead.getByRole('article', { name: '내 메시지' }).filter({ hasText: secondMessage })
    await expect(secondBubble).toBeVisible()
    const unsentDraft = '보내지 않은 초안 ' + suffix
    await editCompose.fill(unsentDraft)
    const beginEdit = async () => {
      await button(original, '메시지 메뉴').click()
      await lead.getByRole('menuitem', { name: '메시지 수정' }).click()
      await expect(lead.getByLabel('수정할 내용')).toBeFocused()
      await expect(lead.getByLabel('수정할 내용')).toHaveValue(message)
      await expect(lead.locator('[data-editing=true]')).toContainText(message)
    }
    // On a slow device the next frame can come before React swaps the input. Run frames at once to get that order.
    await lead.evaluate(() => {
      window.nextFrame = window.requestAnimationFrame
      window.requestAnimationFrame = (run) => {
        queueMicrotask(() => run(performance.now()))
        return 0
      }
    })
    await beginEdit()
    await lead.keyboard.press('Escape')
    await expect(editCompose).toBeFocused()
    await lead.evaluate(() => {
      window.requestAnimationFrame = window.nextFrame
    })
    await expect(editCompose).toHaveValue(unsentDraft)
    await expect(original).not.toContainText('수정됨')
    // A deleted message between two others of the same day does not start the day again.
    await editCompose.fill(`가운데 ${suffix}`)
    await button(lead, '메시지 전송').click()
    const middle = lead.getByRole('article', { name: '내 메시지' }).filter({ hasText: `가운데 ${suffix}` })
    await expect(middle).toBeVisible()
    await editCompose.fill(`마지막 ${suffix}`)
    await button(lead, '메시지 전송').click()
    await expect(
      lead.getByRole('article', { name: '내 메시지' }).filter({ hasText: `마지막 ${suffix}` }),
    ).toBeVisible()
    const days = await lead.locator('.msw-day').count()
    const removed = lead.getByText('삭제된 메시지예요.')
    const removedBefore = await removed.count()
    await button(middle, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '메시지 삭제' }).click()
    await button(lead.getByRole('dialog'), '삭제').click()
    await expect(middle).toHaveCount(0)
    await expect(removed).toHaveCount(removedBefore + 1)
    await expect(lead.locator('.msw-day')).toHaveCount(days)
    await editCompose.fill(unsentDraft)
    // Leaving the screen or replying gives the composer back. The unfinished edit returns with the next edit.
    const halfDone = message + ' 고치는 중'
    await beginEdit()
    await lead.getByLabel('수정할 내용').fill(halfDone)
    await button(lead, '홈').click()
    await button(lead, '대화').click()
    await expect(editCompose).toHaveValue(unsentDraft)
    const resumeEdit = async () => {
      await button(original, '메시지 메뉴').click()
      await lead.getByRole('menuitem', { name: '메시지 수정' }).click()
      await expect(lead.getByLabel('수정할 내용')).toHaveValue(halfDone)
    }
    await resumeEdit()
    await button(secondBubble, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '답장' }).click()
    await expect(lead.getByLabel('수정할 내용')).toHaveCount(0)
    await expect(editCompose).toBeFocused()
    await expect(editCompose).toHaveValue(unsentDraft)
    await button(lead, '답장 취소').click()
    await resumeEdit()
    await button(lead, '수정 취소').click()
    await beginEdit()
    await lead.getByLabel('수정할 내용').fill('')
    await expect(button(lead, '저장')).toBeDisabled()
    const revised = message + ' 수정본'
    const editField = lead.getByLabel('수정할 내용')
    const edits = (url) => /\/v1\/rooms\/[^/]+\/messages\/[^/]+$/.test(url.pathname)
    const savedBeforeDisconnect = Promise.withResolvers()
    await lead.route(
      edits,
      async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback()
        const stored = await route.fetch()
        savedBeforeDisconnect.resolve({
          status: stored.status(),
          key: route.request().headers()['idempotency-key'],
        })
        await route.abort('connectionreset')
      },
      { times: 1 },
    )
    await editField.fill(revised)
    await button(lead, '저장').click()
    const savedEdit = await savedBeforeDisconnect.promise
    expect(savedEdit.status).toBe(200)
    expect(savedEdit.key).toBeTruthy()
    await expect(lead.getByRole('alert').filter({ hasText: '요청을 완료하지 못했어요.' })).toBeVisible()
    await expect(editField).toHaveValue(revised)
    const retry = lead.waitForRequest(
      (request) => request.method() === 'PATCH' && edits(new URL(request.url())),
    )
    await button(lead, '저장').click()
    expect((await retry).headers()['idempotency-key']).toBe(savedEdit.key)
    await expect(original).toContainText(revised)
    await expect(original).toContainText('수정됨')
    await expect(editCompose).toHaveValue(unsentDraft)
    // The member's reply quotes the same text, so pick the original bubble only.
    const receivedOriginal = received.filter({ hasNot: member.locator('.msw-quote') })
    await expect(receivedOriginal).toContainText(revised, { timeout: 10000 })
    await expect(receivedOriginal).toContainText('수정됨')

    // Keep the second editor usable while the previous save response is held.
    await button(original, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '메시지 수정' }).click()
    const nextRevision = `${revised} 다시 수정`
    await editField.fill(nextRevision)
    const pendingResponse = Promise.withResolvers()
    const releaseResponse = Promise.withResolvers()
    await lead.route(
      edits,
      async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback()
        const response = await route.fetch()
        pendingResponse.resolve(response.status())
        await releaseResponse.promise
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    try {
      await button(lead, '저장').click()
      expect(await pendingResponse.promise).toBe(200)
      await button(secondBubble, '메시지 메뉴').click()
      await lead.getByRole('menuitem', { name: '메시지 수정' }).click()
      const secondRevision = `${secondMessage} 오후 3시`
      await editField.fill(secondRevision)
      const previousSave = lead.waitForResponse(
        (response) => response.request().method() === 'PATCH' && edits(new URL(response.url())),
      )
      releaseResponse.resolve()
      await (await previousSave).finished()
      await expect(original).toContainText(nextRevision)
      await expect(editField).toHaveValue(secondRevision)
      await expect(editField).toBeFocused()
      await button(lead, '저장').click()
      await expect(secondBubble).toContainText(secondRevision)
      await expect(editCompose).toHaveValue(unsentDraft)
    } finally {
      releaseResponse.resolve()
    }

    // Delete shares the edit window. When it closes while the dialog is open, the server
    // refuses, the dialog closes and the reason shows above the composer.
    await button(secondBubble, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '메시지 삭제' }).click()
    await fixture(origin, (db) =>
      db.query(
        "UPDATE messages SET created_at=clock_timestamp()-interval '24 hours 1 second' WHERE body LIKE $1",
        [`${secondMessage}%`],
      ),
    )
    await button(lead.getByRole('dialog'), '삭제').click()
    await expect(lead.getByRole('dialog')).toHaveCount(0)
    await expect(lead.getByText(/보낸 지 24시간이 지나 삭제할 수 없어요/)).toBeVisible()
    await expect(secondBubble).toContainText(secondMessage)
    await button(lead, '안내 닫기').click()
    // Loaded again, the expired message offers neither edit nor delete.
    const later = await lead.context().newPage()
    later.on('pageerror', (error) => errors.push(error.name))
    await later.goto(origin + '/app')
    await button(later, '대화').click()
    await later
      .getByRole('complementary')
      .getByRole('button', { name: /이윤서/ })
      .first()
      .click()
    const expiredBubble = later.getByRole('article', { name: '내 메시지' }).filter({ hasText: secondMessage })
    await button(expiredBubble, '메시지 메뉴').click()
    await expect(later.getByRole('menuitem', { name: '답장' })).toBeVisible()
    await expect(later.getByRole('menuitem', { name: '메시지 수정' })).toHaveCount(0)
    await expect(later.getByRole('menuitem', { name: '메시지 삭제' })).toHaveCount(0)
    await later.close()

    await editCompose.fill('')
    await button(original, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '메시지 삭제' }).click()
    await expect(button(lead.getByRole('dialog'), '삭제')).toBeVisible()
    await lead.keyboard.press('Escape')
    await expect(button(original, '메시지 메뉴')).toBeFocused()
    await button(original, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '메시지 삭제' }).click()
    await button(lead.getByRole('dialog'), '삭제').click()
    await expect(received).toHaveCount(0)
    await expect(answer.getByText('원문을 볼 수 없어요.')).toBeVisible()
    await expect(quote).toHaveCount(0)
    await expect(hits.getByText('검색 결과가 없어요.')).toBeVisible()
    await search.fill('')
    await expect(compose).toHaveValue(draft)
    await button(member, '업무').click()
    await button(member, title).click()
    await expect(dialog.getByLabel('설명')).toHaveValue(`수정본 ${suffix}`)
    await expect(button(dialog, '원문 열기')).toHaveCount(0)
    await button(dialog, '닫기').click()
    await lead.setViewportSize({ width: 390, height: 844 })
    await lead.getByLabel('메시지 보내기').fill(draft)
    await button(lead, '더보기').click()
    const mobile = lead.context().waitForEvent('page')
    await button(lead.getByRole('dialog'), '관리자 시스템').click()
    const adminWeb = await mobile
    await expect(adminWeb).toHaveURL(origin + '/admin')
    await expect(adminWeb.getByRole('heading', { name: '관리 홈' })).toBeVisible()
    await adminWeb.close()
    await expect(button(lead, '더보기')).toBeFocused()
    await expect(lead.getByLabel('메시지 보내기')).toHaveValue(draft)
    await lead.getByLabel('메시지 보내기').fill('')
    await button(lead, '더보기').click()
    await expect(button(lead.getByRole('dialog'), '회사 전환')).toHaveCount(0)
    // Signing out is in my profile, one step away.
    await expect(button(lead.getByRole('dialog'), '로그아웃')).toHaveCount(0)
    await lead.locator('.msw-mine').click()
    await expect(button(lead.getByRole('dialog', { name: '내 프로필' }), '로그아웃')).toBeVisible()
    await lead.keyboard.press('Escape')
    await button(lead, '대화 목록').click()
    await lead.locator('.msw-rooms .msw-between').getByRole('button', { name: '새 대화' }).click()
    const group = lead.getByRole('dialog')
    // One list decides the kind: nobody, one person (1:1) or several (group).
    const chosen = peopleField(group, '대화 상대')
    await expect(group.getByRole('radio')).toHaveCount(0)
    await expect(button(group, '대화 시작')).toBeDisabled()
    await expect(chosen).toHaveText('대화 상대를 선택해 주세요')
    await group.getByRole('checkbox', { name: /이윤서/ }).check()
    await expect(chosen).toHaveText('이윤서')
    await expect(button(group, '1:1 대화 시작')).toBeEnabled()
    await expect(group.getByLabel('대화방 이름')).toHaveCount(0)
    await group.getByRole('checkbox', { name: /박솔/ }).check()
    await expect(chosen).toHaveText('이윤서, 박솔')
    const nameField = group.getByLabel('대화방 이름')
    await expect(nameField).toHaveAttribute('placeholder', /박솔/)
    const groupName = `업무 조율 ${suffix}`
    await nameField.fill(groupName)
    await lead.keyboard.press('Escape')
    await button(lead, '계속 작성').click()
    await expect(nameField).toHaveValue(groupName)
    await expect(group.getByRole('checkbox', { name: /이윤서/ })).toBeChecked()
    await button(group, '그룹 대화 시작').click()
    await expect(lead.getByRole('heading', { name: groupName })).toBeVisible()
    await expect(button(lead, '참여자 3명')).toBeVisible()
    await button(member, '대화').click()
    await expect(button(member, groupName)).toBeVisible()
    await button(member, groupName).click()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue('')

    // A failed refresh must leave the mounted conversation, history and focused draft in place.
    const leadDraft = lead.getByLabel('메시지 보내기')
    const longDraft = ['첫 줄', '다음 줄', '세 번째 줄', '네 번째 줄'].join('\n')
    const initialHeight = await leadDraft.evaluate((field) => field.clientHeight)
    await leadDraft.fill(longDraft)
    expect(await leadDraft.evaluate((field) => field.clientHeight)).toBeGreaterThan(initialHeight * 2)
    const brokenRefresh = '갱신 실패 복구 ' + suffix
    const roomsUrl = origin + '/v1/rooms?*'
    await lead.route(roomsUrl, (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }), {
      times: 1,
    })
    await member.getByLabel('메시지 보내기').fill(brokenRefresh)
    await button(member, '메시지 전송').click()
    await expect(lead.getByText('대화 목록을 갱신하지 못했어요.')).toBeVisible()
    await expect(lead.getByRole('heading', { name: groupName })).toBeVisible()
    await expect(leadDraft).toHaveValue(longDraft)
    await expect(leadDraft).toBeFocused()
    const retryRooms = Promise.withResolvers()
    await lead.route(
      roomsUrl,
      async (route) => {
        await retryRooms.promise
        await route.continue()
      },
      { times: 1 },
    )
    await button(lead, '다시 시도').click()
    try {
      await expect(button(lead, '불러오는 중…')).toBeDisabled()
    } finally {
      retryRooms.resolve()
    }
    await expect(lead.getByRole('article').filter({ hasText: brokenRefresh })).toHaveCount(1)
    await expect(lead.locator('.msw-sr[role=status]')).toContainText('이윤서님의 새 메시지가 도착했어요.')
    await expect(lead.getByText('대화 목록을 갱신하지 못했어요.')).toHaveCount(0)
    await expect(leadDraft).toHaveValue(longDraft)
    await leadDraft.fill('')

    // A read in the other view changes the room revision without invalidating its message history.
    const previousSequence = await lead.locator('.msw-history [data-seq]').last().getAttribute('data-seq')
    const delta = lead.waitForResponse((response) => {
      const path = new URL(response.url())
      return response.request().method() === 'GET' && /\/rooms\/[^/]+\/messages$/.test(path.pathname)
    })
    const incremental = '이어서 수신 ' + suffix
    await member.getByLabel('메시지 보내기').fill(incremental)
    await button(member, '메시지 전송').click()
    const tail = await delta
    expect(new URL(tail.url()).searchParams.get('afterSeq')).toBe(previousSequence)
    expect((await tail.json()).items.map((message) => message.body)).toEqual([incremental])
    await expect(lead.getByRole('article').filter({ hasText: incremental })).toHaveCount(1)

    // An authorization error must discard the visible snapshot even after a successful refresh.
    await lead.route(roomsUrl, (route) => route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } }), {
      times: 1,
    })
    await member.getByLabel('메시지 보내기').fill('접근 재확인 ' + suffix)
    await button(member, '메시지 전송').click()
    await expect(leadDraft).toHaveCount(0)
    await expect(lead.getByRole('article').filter({ hasText: incremental })).toHaveCount(0)
    await button(lead, '다시 시도').click()
    await expect(lead.getByRole('heading', { name: groupName })).toBeVisible()

    await lead.route(origin + '/v1/attachments/*', (route) => route.abort('connectionreset'), { times: 1 })
    const attachment = `그룹자료-${suffix}.txt`
    await member.getByLabel('파일 첨부', { exact: true }).setInputFiles({
      name: attachment,
      mimeType: 'text/plain',
      buffer: Buffer.from('그룹 대화용 가상 자료'),
    })
    await expect(button(member, attachment + ' 제거')).toBeVisible()
    await button(member, '메시지 전송').click()
    await expect(lead.getByText('첨부파일 1을 불러오지 못했어요.')).toBeVisible()
    await button(lead, '다시 시도').click()
    await expect(lead.getByText(attachment, { exact: true })).toBeVisible()
    await expect(lead.getByRole('article').filter({ hasText: attachment })).toHaveCount(1)
    await expect(lead.locator('.msw-history').getByText('첨부파일 1개')).toHaveCount(0)
    // Lose the acknowledgement after the server has committed. No
    // duplicate or stale error should survive the ID-based check.
    const endpoint = origin + '/v1/rooms/*/messages'
    const composer = member.getByLabel('메시지 보내기')
    const send = async (text) => {
      await composer.fill(text)
      // Typing right after a send must reach the draft. A render during the
      // input event used to restore the old empty value before onChange.
      await expect(composer).toHaveValue(text)
      await button(member, '메시지 전송').click()
    }
    const ack = '응답 유실 ' + suffix
    // On failure, print this page's message requests in order with the draft and outbox state.
    const trail = []
    const began = performance.now()
    const note = (event, request, detail = '') => {
      const url = new URL(request.url())
      if (!url.pathname.endsWith('/messages')) return
      const query = [...url.searchParams.keys()].join('&')
      const at = `${Math.round(performance.now() - began)}ms`
      trail.push([at, event, request.method(), query && '?' + query, detail].filter(Boolean).join(' '))
    }
    const watch = {
      request: (request) => note('request', request),
      response: (response) => note('response', response.request(), response.status()),
      requestfailed: (request) => note('failed', request, request.failure()?.errorText),
    }
    for (const [event, listener] of Object.entries(watch)) member.on(event, listener)
    // Not `times: 1`: Playwright stops intercepting when the last route expires, and never
    // reports a request sent at that very moment. The ID check follows the failure that closely.
    let acknowledged = true
    const loseAck = async (route) => {
      if (!acknowledged) return route.fallback()
      acknowledged = false
      const result = await route.fetch()
      note('upstream', route.request(), result.status())
      // Abort first. A failed assertion must not leave the request hanging.
      await route.abort('connectionreset')
      expect(result.status()).toBe(201)
    }
    await member.route(endpoint, loseAck)
    const verified = member.waitForResponse((r) => r.url().includes('/messages?clientMessageId=') && r.ok())
    try {
      await send(ack)
      await verified
    } catch (error) {
      const draft = await composer.inputValue().catch(() => '?')
      const online = await member.evaluate(() => navigator.onLine).catch(() => '?')
      const outbox = await member
        .locator('.msw-outgoing')
        .allInnerTexts()
        .catch(() => [])
      console.error(
        [
          '응답 유실 단계 진단',
          ...trail,
          `작성창: ${JSON.stringify(draft)}`,
          `온라인: ${online}`,
          `전송 대기: ${outbox.length}건`,
        ]
          .concat(outbox.map((text) => text.replace(/\s+/g, ' ').slice(0, 120)))
          .join('\n'),
      )
      mkdirSync('test-results/product', { recursive: true })
      await member.screenshot({ path: 'test-results/product/ack-loss.png' }).catch(() => {})
      throw error
    } finally {
      await member.unroute(endpoint, loseAck)
      for (const [event, listener] of Object.entries(watch)) member.off(event, listener)
    }
    await expect(lead.getByRole('article').filter({ hasText: ack })).toHaveCount(1)
    await expect(member.locator('.msw-outgoing').filter({ hasText: ack })).toHaveCount(0)
    await expect(button(member, '전송 실패, 메뉴 열기')).toHaveCount(0)
    // The ID check can fail too. The history already shows the message, so it must not hold the next one.
    const lost = '확인 유실 ' + suffix
    const lookup = '**/messages?clientMessageId=*'
    let lookups = 0
    await member.route(lookup, async (route) => {
      lookups++
      await route.abort('connectionreset')
    })
    await member.route(
      endpoint,
      async (route) => {
        await route.fetch()
        await route.abort('connectionreset')
      },
      { times: 1 },
    )
    try {
      await send(lost)
      await expect.poll(() => lookups).toBeGreaterThan(0)
      await expect(member.locator('.msw-history [data-seq]').filter({ hasText: lost })).toHaveCount(1)
    } finally {
      await member.unroute(lookup)
    }
    const next = '확인 유실 다음 ' + suffix
    await send(next)
    await expect(lead.getByRole('article').filter({ hasText: next })).toHaveCount(1)
    await expect(member.locator('.msw-outgoing')).toHaveCount(0)
    await expect(lead.getByRole('article').filter({ hasText: lost })).toHaveCount(1)
    // A slow send must hold the next request in this room.
    const gate = Promise.withResolvers()
    const started = Promise.withResolvers()
    await member.route(
      endpoint,
      async (route) => {
        started.resolve()
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    const first = '첫째 ' + suffix
    const second = '둘째 ' + suffix
    try {
      await send(first)
      await started.promise
      await send(second)
      await expect(member.locator('.msw-outgoing').filter({ hasText: first })).toContainText('전송 중')
      await expect(member.locator('.msw-outgoing').filter({ hasText: first })).toBeVisible()
      await expect(member.locator('.msw-outgoing').filter({ hasText: second })).toContainText('전송 대기 중')
      await expect(lead.getByRole('article').filter({ hasText: second })).toHaveCount(0)
    } finally {
      gate.resolve()
    }
    const ordered = lead.getByRole('article').filter({ hasText: /첫째 |둘째 / })
    await expect(ordered).toHaveCount(2)
    await expect(ordered.first()).toContainText(first)
    await expect(ordered.last()).toContainText(second)
    await expect(member.locator('.msw-outgoing')).toHaveCount(0)
    await expect(member.getByRole('article').filter({ hasText: /첫째 |둘째 / })).toHaveCount(2)

    // The socket can deliver a committed message before the POST returns.
    const ackGate = Promise.withResolvers()
    const delayed = '응답 대기 ' + suffix
    await member.route(
      endpoint,
      async (route) => {
        const response = await route.fetch()
        await ackGate.promise
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    try {
      await send(delayed)
      await expect(member.locator('.msw-history [data-seq]').filter({ hasText: delayed })).toHaveCount(1)
      await expect(member.getByRole('article').filter({ hasText: delayed })).toHaveCount(1)
    } finally {
      ackGate.resolve()
    }
    const offline = '오프라인 ' + suffix
    // Drop only the send. Other in-flight subscriptions keep their WebSocket;
    // recovery must also work with no socket reconnect.
    await member.route(endpoint, (route) => route.abort('internetdisconnected'), { times: 1 })
    await send(offline)
    await expect(button(member, '전송 실패, 메뉴 열기')).toBeVisible()
    await member.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(lead.getByRole('article').filter({ hasText: offline })).toHaveCount(1, { timeout: 10000 })
    await expect(button(member, '전송 실패, 메뉴 열기')).toHaveCount(0)
    // Hold the receiver's list read while the sender gets multiple socket echoes.
    const blocked = Promise.withResolvers()
    const release = Promise.withResolvers()
    let attempts = 0
    const countRefresh = (request) => {
      if (new URL(request.url()).pathname === '/v1/rooms') attempts++
    }
    const burst = '연속 수신 ' + suffix
    const line = (i) => burst + ' ' + i + ' ' + '대화방에서 신청 내역과 처리 상태를 확인해 주세요. '.repeat(6)
    lead.on('request', countRefresh)
    await lead.route(
      roomsUrl,
      async (route) => {
        blocked.resolve()
        await release.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await send(line(1))
      await blocked.promise
      for (let i = 2; i <= 10; i++) await send(line(i))
      await expect(member.locator('.msw-history [data-seq]').filter({ hasText: burst })).toHaveCount(10)
      expect(attempts).toBe(1)
    } finally {
      release.resolve()
      lead.off('request', countRefresh)
    }
    const history = lead.locator('.msw-history')
    const burstRows = history.locator('[data-seq]').filter({ hasText: burst })
    await expect(burstRows).toHaveCount(10)
    // Reflow must not silently move the read cursor to the bottom.
    await lead.setViewportSize({ width: 390, height: 844 })
    const summary = lead.locator('.msw-room-list').getByTitle(groupName, { exact: true })
    const latest = button(lead, '최신 메시지')
    if (await latest.isVisible()) await latest.click()
    await expect(summary).not.toHaveAttribute('aria-description', /안 읽음/)
    const anchor = burstRows.nth(2)
    await anchor.evaluate((row) => {
      const box = row.parentElement
      box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 2
    })
    // Row heights are fractional and scrollTop is whole. Compare with the place before the resize, unrounded.
    const offset = () =>
      anchor.evaluate(
        (row) => row.getBoundingClientRect().top - row.parentElement.getBoundingClientRect().top,
      )
    const place = await offset()
    await expect(button(lead, '최신 메시지')).toBeVisible()
    await send(line(11))
    await expect(burstRows).toHaveCount(11)
    await expect(summary).toHaveAttribute('aria-description', '안 읽음 1건')
    await lead.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(offset).toBeCloseTo(place, 0)
    await expect(summary).toHaveAttribute('aria-description', '안 읽음 1건')
    await button(lead, '최신 메시지').click()
    await expect(summary).not.toHaveAttribute('aria-description', '안 읽음 1건')
    // New messages on the board update the room summary and inbox dot only.
    await lead.setViewportSize({ width: 1280, height: 800 })
    const bell = button(lead, '알림')
    const panel = lead.getByRole('region', { name: '알림 목록' })
    // PC opens the list over the work area without moving or blocking it.
    const content = lead.locator('.msw-content')
    const work = lead.locator('.msw-content > *').first()
    const before = await work.boundingBox()
    expect(before).not.toBeNull()
    await bell.click()
    expect(await work.boundingBox()).toEqual(before)
    await expect(content).not.toHaveAttribute('inert', /.*/)
    // Reopening keeps the kind chosen earlier, so return to every kind first.
    await expect(panel.getByLabel('알림 종류')).toHaveValue('calendar')
    await panel.getByLabel('알림 종류').selectOption('')
    await button(panel, '모두 읽음').click()
    await expect(button(panel, '모두 읽음')).toBeDisabled()
    await expect(bell).not.toHaveAttribute('aria-description', /.+/)
    // Reopening returns to the same scroll position.
    await lead.setViewportSize({ width: 1280, height: 420 })
    const top = await panel.evaluate(
      (list) =>
        new Promise((resolve) => {
          list.addEventListener('scroll', () => resolve(list.scrollTop), { once: true })
          list.scrollTop = list.scrollHeight
        }),
    )
    expect(top).toBeGreaterThan(0)
    await lead.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await bell.click()
    await expect.poll(() => panel.evaluate((list) => list.scrollTop)).toBe(top)
    await lead.setViewportSize({ width: 1280, height: 800 })
    // A press on the uncovered work area closes the list.
    const spot = await lead.evaluate(() => {
      for (let y = 120; y < innerHeight - 40; y += 20) {
        const hit = document.elementFromPoint(innerWidth - 120, y)
        if (hit && !hit.closest('button,a,input,textarea,select,label,[role],[tabindex],[contenteditable]'))
          return { x: innerWidth - 120, y }
      }
    })
    expect(spot).toBeTruthy()
    await lead.mouse.click(spot.x, spot.y)
    await expect(panel).toHaveCount(0)
    // Keyboard focus leaving the list closes it too, so focus never hides behind it.
    await bell.click()
    // Each opening loads the list again, so wait for it before picking the last control.
    await expect(panel.locator('.msw-notification').first()).toBeVisible()
    await panel.locator('button:not([disabled]), select').last().focus()
    await lead.keyboard.press('Tab')
    await expect(panel).toHaveCount(0)
    const ready = ['tasks', 'projects'].map((part) =>
      lead.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/' + part) && r.ok()),
    )
    await button(lead, '업무').click()
    await expect(panel).toHaveCount(0)
    await Promise.all(ready)
    const queries = []
    const track = (request) => {
      if (/\/(tasks|projects)$/.test(new URL(request.url()).pathname)) queries.push(request.method())
    }
    lead.on('request', track)
    for (const i of [1, 2, 3]) {
      const changed = lead.waitForResponse(origin + '/v1/rooms?*')
      await send('새 알림 ' + i + ' ' + suffix)
      await changed
    }
    await expect(bell).toHaveAttribute('aria-description', '안 읽음 3건')
    await bell.click()
    await panel.getByLabel('알림 종류').selectOption('message')
    await button(panel, '안 읽음 3').click()
    const notices = panel.locator('.msw-notification').filter({ hasText: groupName })
    await expect(notices).toHaveCount(3)
    await expect(bell).toHaveAttribute('aria-description', '안 읽음 3건')
    lead.off('request', track)
    expect(queries).toEqual([])
    await expect(
      notices
        .locator('small')
        .filter({ hasText: /\d+\/\d+$/ })
        .first(),
    ).toBeVisible()
    await panel
      .getByRole('button', { name: /알림만 읽음 처리/ })
      .first()
      .press('Enter')
    await expect(notices).toHaveCount(2)
    await expect(bell).toHaveAttribute('aria-description', '안 읽음 2건')
    await expect(button(panel, '안 읽음 2')).toBeFocused()
    await button(panel, '모두 읽음').click()
    await expect(panel).toContainText('안 읽은 대화 알림이 없어요')
    await expect(bell).not.toHaveAttribute('aria-description', /.+/)
    await button(panel, '전체 알림 보기').click()
    await notices.first().click()
    await expect(lead.getByRole('heading', { name: groupName })).toBeVisible()
    await member
      .getByRole('complementary')
      .getByRole('button', { name: /김하늘.*작성 중/ })
      .click()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue(draft)
    const unloading = member.waitForEvent('dialog').then(async (dialog) => {
      expect(dialog.type()).toBe('beforeunload')
      await dialog.accept()
    })
    await Promise.all([member.reload(), unloading])
    await member.getByRole('button', { name: '대화', exact: true }).click()
    await expect(member.getByRole('heading', { name: '김하늘' })).toBeVisible()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue('')
    expect(errors).toEqual([])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
}
