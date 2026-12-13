import { loginPage } from './managed-login.mjs'
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'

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
      await expect(button(page, '새 대화')).toBeVisible()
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
    await lead.getByRole('button', { name: /이윤서/ }).click()
    await button(lead.getByRole('dialog'), '1:1 대화').click()
    await button(lead, '대화 시작').click()
    await expect(lead.getByRole('heading', { name: '이윤서' })).toBeVisible()
    // Both users are in the room before sending. The second page must
    // receive the message without a navigation, reload or local mutation.
    await member
      .getByRole('complementary')
      .getByRole('button', { name: /김하늘/ })
      .click()
    await expect(member.getByLabel('메시지 보내기')).toBeEnabled()
    await lead.getByLabel('메시지 보내기').fill(message)
    await button(lead, '메시지 전송').click()
    const received = member.getByRole('article').filter({ hasText: message })
    await expect(received).toHaveCount(1, { timeout: 10000 })
    const messageMenu = button(received, '메시지 메뉴')
    const bubble = received.locator('.mg-bubble-body')
    const position = await bubble.boundingBox()
    await messageMenu.click()
    await expect(member.getByRole('menuitem', { name: '메시지 삭제' })).toHaveCount(0)
    expect(await bubble.boundingBox()).toEqual(position)
    await member.getByRole('menuitem', { name: '업무 만들기' }).click()
    await expect(dialog.getByLabel('업무 제목')).toHaveValue('')
    await expect(dialog.getByLabel('설명')).toHaveValue('')
    await dialog.getByLabel('공개할 팀').selectOption({ label: '제품팀' })
    await dialog.getByLabel('업무 제목').fill(title)
    await dialog.getByLabel('담당자').selectOption({ label: '김하늘' })
    await dialog.getByLabel('마감일').fill(today)
    await button(dialog, '팀에 공유하고 만들기').click()
    await button(member, '업무 보기').click()
    await expect(button(dialog, '원문 열기')).toBeVisible()
    await button(dialog, '닫기').click()
    // Open the same task from the confirmation, then find it by keyword on the board.
    await button(member, '캘린더에서 보기').click()
    await expect(button(member, `업무 · ${title}`)).toBeVisible()
    await button(member, '보드').click()
    const keyword = member.getByLabel('업무 제목 또는 설명 검색')
    await keyword.fill('검색 결과 없음 ' + suffix)
    await member.locator('.msw-teams button[aria-pressed=true]').first().click()
    await expect(keyword).toHaveValue('검색 결과 없음 ' + suffix)
    await expect(member.getByText('조건에 맞는 업무가 없어요')).toBeVisible()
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
    await lead.getByRole('button', { name: new RegExp(title) }).click()
    await expect(lead.getByRole('dialog').getByLabel('업무 제목')).toHaveValue(title)
    await button(lead.getByRole('dialog'), '닫기').click()
    await lead
      .getByRole('complementary')
      .getByRole('button', { name: /제품팀/ })
      .click()
    await expect(button(lead, '새 프로젝트')).toBeVisible()
    await lead.getByLabel(`${title} 상태 변경`).selectOption('doing')
    await expect(button(lead.getByRole('region', { name: '진행 중' }), title)).toBeVisible()
    // A second editor with a stale ETag must not revert a concurrent status change.
    await button(dialog, '변경 저장').click()
    await expect(dialog.getByText('다른 사람이 먼저 수정했어요')).toBeVisible()
    await button(dialog, '확인 후 다시 저장').click()
    await expect(dialog).toHaveCount(0)
    await expect(member.getByLabel(`${title} 상태 변경`)).toHaveValue('doing')
    await button(member, '캘린더').click()
    await expect(button(member, `업무 · ${title}`)).toBeVisible()
    await button(member, '새 일정').click()
    await dialog.getByLabel('일정 제목').fill(meeting)
    await button(dialog, '일정 등록').click()
    await expect(member.getByRole('button', { name: new RegExp(`일정 · .*${meeting}`) })).toBeVisible()
    await button(member, '보드').click()
    await expect(button(member, title)).toBeVisible()
    await expect(button(member, meeting)).toHaveCount(0)
    await button(lead, '알림').click()
    await lead.getByLabel('알림 종류').selectOption('calendar')
    await lead.getByRole('button', { name: new RegExp(meeting) }).click()
    await expect(lead.getByRole('dialog').getByLabel('일정 제목')).toHaveValue(meeting)
    await button(lead.getByRole('dialog'), '닫기').click()
    await button(member, title).click()
    await expect(dialog.getByLabel('설명')).toHaveValue(`수정본 ${suffix}`)
    await button(dialog, '원문 열기').click()
    await expect(received).toBeVisible()
    // A chat draft is private to its room, even across area changes.
    const draft = `작성 중 ${suffix}`
    await member.getByLabel('메시지 보내기').fill(draft)
    await button(member, '알림').click()
    await member.getByLabel('알림 종류').selectOption('message')
    await member.getByRole('button', { name: /김하늘.*새 메시지/ }).click()
    await expect(member.locator('[data-source=true]').filter({ hasText: message })).toBeVisible()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue(draft)
    // Deleting the chat message must revoke the link while retaining the team's draft.
    await button(lead, '대화').click()
    const original = lead.getByRole('article').filter({ hasText: message })
    await button(original, '메시지 메뉴').click()
    await lead.getByRole('menuitem', { name: '메시지 삭제' }).click()
    await button(lead.getByRole('dialog'), '삭제하기').click()
    await expect(received).toHaveCount(0)
    await button(member, '업무').click()
    await button(member, title).click()
    await expect(dialog.getByLabel('설명')).toHaveValue(`수정본 ${suffix}`)
    await expect(button(dialog, '원문 열기')).toHaveCount(0)
    await button(dialog, '닫기').click()
    await lead.setViewportSize({ width: 390, height: 844 })
    await button(lead, '더보기').click()
    await expect(button(lead.getByRole('dialog'), '회사 전환')).toHaveCount(0)
    await expect(button(lead.getByRole('dialog'), '로그아웃')).toBeVisible()
    await lead.keyboard.press('Escape')
    await button(lead, '대화 목록').click()
    await button(lead, '새 대화').click()
    const group = lead.getByRole('dialog')
    await button(group, '그룹 대화').click()
    const groupName = `업무 조율 ${suffix}`
    await group.getByLabel('대화방 이름').fill(groupName)
    await group.getByRole('checkbox', { name: /이윤서/ }).check()
    await expect(button(group, '대화 시작')).toBeDisabled()
    await group.getByRole('checkbox', { name: /박솔/ }).check()
    await button(group, '대화 시작').click()
    await expect(lead.getByRole('heading', { name: groupName })).toBeVisible()
    await expect(button(lead, '참여자 3명')).toBeVisible()
    await button(member, '대화').click()
    await expect(button(member, groupName)).toBeVisible()
    await button(member, groupName).click()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue('')
    const attachment = `그룹자료-${suffix}.txt`
    await member.getByLabel('파일 첨부', { exact: true }).setInputFiles({
      name: attachment,
      mimeType: 'text/plain',
      buffer: Buffer.from('그룹 대화용 가상 자료'),
    })
    await expect(button(member, attachment + ' 제거')).toBeVisible()
    await button(member, '메시지 전송').click()
    await expect(lead.getByText(attachment, { exact: true })).toBeVisible()
    await expect(lead.getByRole('article').filter({ hasText: '첨부파일 1개' })).toHaveCount(1)
    await member
      .getByRole('complementary')
      .getByRole('button', { name: /김하늘.*작성 중/ })
      .click()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue(draft)
    await member.reload()
    await expect(member.getByRole('heading', { name: '김하늘' })).toBeVisible()
    await expect(member.getByLabel('메시지 보내기')).toHaveValue('')
    expect(errors).toEqual([])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
}
