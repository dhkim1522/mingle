import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { starterForms } from './approval-forms.mjs'
import { chooseOne, peopleField, peopleList } from './people.mjs'

const longName = '해외 전시회 참가와 협력사 방문을 함께 진행하는 부서의 출장비와 준비물 구매 통합 신청서'
const longLabel = '행사 준비 과정에서 새로 확인된 협력사별 요청 사항과 처리 의견'

// The full-screen editor: writing a new form, fixing problems, keeping an unsaved edit, the preview
// and the same work on a phone. Starts from the company's form list and leaves it open.
export async function approvalFormEditor({ page, inspect, width, large, origin, keys }) {
  const dialog = page.getByRole('dialog')
  const editor = page.locator('.bfe')
  const button = (name, scope = editor) =>
    scope.getByRole('button', { name, exact: typeof name === 'string' })
  const items = editor.locator('[data-form-item]')
  // Items are labelled buttons on a PC and cards with a title on a phone.
  const names = () =>
    items.evaluateAll((all) =>
      all.map((x) => {
        const main = x.querySelector('button')
        return main.ariaLabel?.split(' · ')[0] ?? main.querySelector('b').textContent
      }),
    )
  const rows = () =>
    editor
      .locator('.bfe-rows > .biz-form-row')
      .evaluateAll((all) => all.map((row) => row.querySelectorAll('[data-form-item]').length))
  const newForm = () => button('새 양식', page).click()
  const settings = editor.getByRole('complementary', { name: '설정' })
  const palette = editor.getByRole('complementary', { name: '항목 추가' })
  const name = editor.getByLabel('양식 이름')
  const jump = button('첫 번째로 이동')

  // A new form starts at its name. Saving it empty lists every problem at once.
  await newForm()
  await expect(name).toBeFocused()
  await expect(editor.getByText('임시 보관됨')).toHaveCount(0)
  await inspect('approval-form-new')
  await button('저장').click()
  await expect(editor.getByText('고칠 곳 2개를 빨간색으로 표시했어요.')).toBeVisible()
  await expect(jump).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(name).toBeFocused()
  await page.keyboard.type(large ? `${longName} 큰 글자`.slice(0, 60) : longName)
  await expect(editor.getByText('양식 이름을 입력해 주세요.')).toHaveCount(0)

  // Items are added after the chosen one, line up by themselves and move by pointer or button.
  await editor.locator('.bfe-empty').getByRole('button', { name: '날짜' }).click()
  await expect(items).toHaveCount(1)
  for (const kind of ['금액', '선택 목록', '구성원']) await button(kind, palette).click()
  assert.deepEqual(await names(), ['날짜', '금액', '선택 목록', '구성원'])
  assert.deepEqual(await rows(), [2, 2])
  await button('기간', palette).click()
  assert.deepEqual(await rows(), large ? [2, 2, 1] : [3, 2])
  for (const kind of [
    '부서',
    '숫자',
    '짧은 글',
    '긴 글',
    '여러 개 선택',
    '표',
    '첨부 파일',
    '안내 문구',
    '구분선',
  ])
    await button(kind, palette).click()
  await expect(items).toHaveCount(14)
  await expect(palette.getByRole('button', { name: /첨부 파일/ })).toBeDisabled()
  const drag = async (from, to) => {
    const box = await from.boundingBox()
    await page.mouse.move(box.x + 30, box.y + 12)
    await page.mouse.down()
    await page.mouse.move(box.x + 50, box.y + 24, { steps: 2 })
    const target = await to.boundingBox()
    await page.mouse.move(target.x + 8, target.y + 6, { steps: 4 })
    await page.waitForTimeout(50)
    await page.mouse.up()
  }
  await editor.locator('.bfe-canvas').evaluate((node) => node.scrollTo(0, 0))
  const third = items.nth(2)
  await drag(third, items.nth(0))
  assert.deepEqual((await names()).slice(0, 3), ['선택 목록', '날짜', '금액'])
  await button('아래로', settings).click()
  assert.deepEqual((await names()).slice(0, 3), ['날짜', '선택 목록', '금액'])
  await drag(button('숫자', palette), items.nth(0))
  assert.deepEqual((await names()).slice(0, 2), ['숫자', '날짜'])
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)

  // Leaving keeps the edit in this browser for this person. Nothing is overwritten before the choice.
  await newForm()
  await expect(editor.getByText('저장하지 않은 수정이 있어요.')).toBeVisible()
  await expect(button('저장')).toBeDisabled()
  await inspect('approval-form-draft')
  await button('이어 쓰기').click()
  await expect(items).toHaveCount(15)
  await expect(editor.getByText(/이 기기에 임시 보관됨 · /)).toBeVisible()
  const stored = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith('mingle.approvalForm.')),
  )
  assert.equal(stored.length, 1)
  assert.match(stored[0], /^mingle\.approvalForm\.sand\.[^.]+\.new$/)

  // Copy, delete and the settings of the chosen item, all with the keyboard.
  await items.nth(0).getByRole('button', { name: /^숫자/ }).focus()
  await page.keyboard.press('Enter')
  await expect(settings.getByRole('heading', { name: '숫자' })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(button('숫자 복사')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(
    items
      .nth(1)
      .getByRole('button', { name: /^숫자 복사본/ })
      .first(),
  ).toBeVisible()
  await button('숫자 복사본 삭제').click()
  await expect(settings.getByRole('heading', { name: '양식 설정' })).toBeVisible()

  // Every problem is marked in its place, and the first one is one press away.
  const choose = (label) =>
    editor
      .getByRole('button', { name: new RegExp(`^${label} · `) })
      .first()
      .click()
  await choose('짧은 글')
  await settings.getByLabel('항목 이름').fill('')
  await choose('선택 목록')
  await settings.getByLabel('선택지 2', { exact: true }).fill('')
  await button('저장').click()
  await expect(editor.getByText('고칠 곳 2개를 빨간색으로 표시했어요.')).toBeVisible()
  await inspect('approval-form-invalid')
  await jump.click()
  await expect(settings.getByLabel('선택지 2', { exact: true })).toBeFocused()
  await page.keyboard.type('둘째 선택지')
  await expect(editor.getByText('고칠 곳 1개를 빨간색으로 표시했어요.')).toBeVisible()
  await jump.click()
  await expect(settings.getByLabel('항목 이름')).toBeFocused()
  await page.keyboard.type(longLabel)
  await expect(jump).toHaveCount(0)
  await settings.getByLabel('필수 항목').check()
  await choose('표')
  await expect(settings.getByLabel('금액 열의 합계를 맨 아래에 보여 주기')).toBeChecked()
  await inspect('approval-form-item')

  // The preview takes input the way members will see it, and drops it on close.
  await button('미리 보기').click()
  await expect(dialog).toHaveAccessibleName(await name.inputValue().catch(() => /통합 신청서/))
  await button('필수 항목 확인', dialog).click()
  await expect(dialog.getByLabel('문서 제목')).toBeFocused()
  await expect(dialog.getByText(`${longLabel}`).last()).toBeVisible()
  const person = peopleField(dialog, '구성원')
  const list = peopleList(dialog, '구성원')
  // The writer starts in the one-person item. The department follows whoever is chosen there.
  await expect(person).not.toHaveText(/선택/)
  await expect(dialog.getByRole('combobox', { name: '부서' })).toHaveValue('')
  await person.click()
  const search = list.getByRole('searchbox')
  await search.fill('없는 사람 이름')
  await expect(list.getByText('검색 결과가 없어요.')).toBeVisible()
  await search.fill('')
  await inspect('approval-form-preview')
  // Escape folds the list and leaves the window open.
  await search.focus()
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(person).toBeFocused()
  await chooseOne(dialog, '구성원', '이윤서')
  await expect(person).toHaveText('이윤서')
  await expect(dialog.getByRole('textbox', { name: '부서' })).toHaveValue(/팀$/)
  await button('휴대폰 폭', dialog).click()
  assert.equal(Math.round((await dialog.boundingBox()).width), 406)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '새 양식', exact: true })).toBeVisible()

  // Saved forms leave no kept copy behind. This one stays hidden from new documents.
  await editor.locator('.bfe-fixed').click()
  await settings.getByRole('switch', { name: '새 기안에서 사용' }).click()
  await button('저장').click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByText(/양식을 만들었어요\.$/)).toBeVisible()
  await newForm()
  await expect(editor.getByText('저장하지 않은 수정이 있어요.')).toHaveCount(0)
  await expect(items).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The default forms were made before this editor. They open unchanged and save as they are.
  const open = (form) =>
    page
      .locator('.biz-list')
      .getByRole('button', { name: new RegExp(`^${form.replace(/[()]/g, '\\$&')}`) })
      .first()
      .click()
  for (const form of starterForms) {
    await open(form)
    await expect(name).toHaveValue(form)
    await expect(editor.getByText('모든 변경 저장됨')).toBeVisible()
    if (form === '지출결의서') await inspect('approval-form-edit')
    await button('저장').click()
    await expect(page.getByText(`${form} 양식을 저장했어요.`)).toBeVisible()
    await expect(editor).toHaveCount(0)
  }

  // Someone else saves the form first. Reopening it starts from their version, which can be saved again.
  await open('출장 신청서')
  const description = settings.getByLabel('양식 설명 (선택)')
  const original = await description.inputValue()
  const admin = api(origin)
  await admin.login('min', keys.min, 'sand')
  const theirs = async (text) => {
    const {
      id,
      etag,
      version: _,
      updatedAt: __,
      ...form
    } = (await admin.get('/admin/approval-forms')).items.find((f) => f.name === '출장 신청서')
    const input = { ...form, description: text }
    await admin.request('PUT', `/admin/approval-forms/${id}`, input, 200, { 'If-Match': etag })
  }
  await description.fill('내가 고친 설명')
  await theirs('먼저 저장한 설명')
  await button('저장').click()
  await expect(
    editor.getByText('다른 곳에서 이 양식을 먼저 변경했어요. 닫고 다시 열어 주세요.'),
  ).toBeVisible()
  // The edit that can no longer be saved is not kept, so reopening goes straight to their version.
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  // The list reloads on close. Until it shows their version, the form opens as before and closes again.
  await expect(async () => {
    await open('출장 신청서')
    await expect(button('버리기')).toHaveCount(0)
    const now = await description.inputValue()
    if (now !== '먼저 저장한 설명') {
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
    }
    expect(now).toBe('먼저 저장한 설명')
  }).toPass()

  // The same happens while an edit is only kept. Resuming could never be saved, so it is not offered.
  await description.fill('보관한 설명')
  await expect(editor.getByText(/이 기기에 임시 보관됨 · /)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  // Another tab may keep an edit of a newer version than this list shows. That edit can still be saved.
  const shift = (by) =>
    page.evaluate((by) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('mingle.approvalForm.'))
      const value = JSON.parse(localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ ...value, version: value.version + by }))
    }, by)
  for (const by of [1, -1]) {
    await shift(by)
    await open('출장 신청서')
    await expect(button('이어 쓰기')).toBeVisible()
    if (by > 0) {
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
    }
  }
  await theirs('그사이 저장한 설명')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  const stale = editor.getByText('보관한 수정을 이어서 할 수 없어요.')
  await expect(async () => {
    await open('출장 신청서')
    const seen = await stale.isVisible()
    if (!seen) {
      await page.keyboard.press('Escape')
      await expect(editor).toHaveCount(0)
    }
    expect(seen).toBe(true)
  }).toPass()
  await expect(editor.getByText(/에 보관한 뒤 다른 곳에서 이 양식을 먼저 변경했어요\.$/)).toBeVisible()
  await expect(button('이어 쓰기')).toHaveCount(0)
  await expect(button('저장')).toBeDisabled()
  await button('확인').click()
  await expect(stale).toHaveCount(0)
  await expect(description).toHaveValue('그사이 저장한 설명')

  // A form too large for the server says so, not the attachment limit.
  const forms = '**/v1/admin/approval-forms/**'
  const tooLarge = (request) =>
    request.request().method() === 'PUT'
      ? request.fulfill({ status: 413, contentType: 'application/json', body: '{"code":"BAD_REQUEST"}' })
      : request.fallback()
  await page.route(forms, tooLarge)
  await description.fill('큰 양식')
  await button('저장').click()
  await expect(
    editor.getByText('양식이 너무 커서 저장하지 못했어요. 입력 항목이나 선택지를 줄여 주세요.'),
  ).toBeVisible()
  await expect(editor.getByText('20MB 이하의 파일을 선택해 주세요.')).toHaveCount(0)
  await page.unroute(forms, tooLarge)
  await description.fill(original)
  await button('저장').click()
  await expect(editor).toHaveCount(0)

  // On a phone the same work happens in a list with the settings in a dialog.
  await width(390)
  await open('출장 신청서')
  const before = await names()
  const sheet = (title) => page.getByRole('dialog', { name: title, exact: true })
  await button(/^양식 설정/).click()
  await expect(sheet('양식 설정')).toBeVisible()
  await inspect('approval-form-settings')
  await width(390)
  const auto = sheet('양식 설정').getByRole('switch', { name: '조직장 자동 지정' })
  await expect(auto).not.toBeChecked()
  await auto.click()
  await expect(peopleField(dialog, '기본 결재자')).toHaveCount(0)
  await inspect('approval-form-lead')
  await width(390)
  await auto.click()
  await expect(peopleField(dialog, '기본 결재자')).toBeVisible()
  await button('완료', sheet('양식 설정')).click()
  await items.nth(1).getByRole('button').first().click()
  // At the top the button stays focusable, so keyboard focus does not fall out of the sheet.
  await button('위로', dialog).press('Enter')
  await expect(button('위로', dialog)).toHaveAttribute('aria-disabled', 'true')
  await expect(button('위로', dialog)).toBeFocused()
  await page.keyboard.press('Enter')
  await button('완료', dialog).click()
  assert.deepEqual((await names()).slice(0, 2), [before[1], before[0]])
  // Jumping to a problem opens its settings with the control in focus.
  await items.nth(0).getByRole('button').first().click()
  await dialog.getByLabel('항목 이름').fill('')
  await button('완료', dialog).click()
  await button('저장').click()
  await jump.click()
  await expect(dialog.getByLabel('항목 이름')).toBeFocused()
  await page.keyboard.type(before[1])
  await button('완료', dialog).click()
  await button('항목 추가').click()
  await expect(sheet('항목 추가')).toBeVisible()
  await inspect('approval-form-add')
  await width(390)
  await button('안내 문구', sheet('항목 추가')).click()
  await expect(sheet('안내 문구').getByLabel('안내 문구')).toHaveValue('작성 전에 확인해 주세요.')
  await button('이 항목 삭제', dialog).click()
  await expect(items).toHaveCount(before.length)
  const grip = await items.nth(1).locator('.bfe-grip').boundingBox()
  const top = await items.nth(0).boundingBox()
  await page.mouse.move(grip.x + 16, grip.y + 20)
  await page.mouse.down()
  await page.mouse.move(grip.x + 16, top.y + 10, { steps: 4 })
  await page.waitForTimeout(50)
  await page.mouse.up()
  assert.deepEqual(await names(), before)
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await width(1440)
}
