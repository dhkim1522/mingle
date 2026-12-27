import { expect } from '@playwright/test'
import { api } from './access.mjs'
import { loginPage } from './managed-login.mjs'

const button = (parent, name) => parent.getByRole('button', { name, exact: typeof name === 'string' })

// What a form fills in, tidies or refuses while someone types, before anything is sent to the server.
export async function lessInput(browser, origin, keys) {
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  try {
    await companyCode(page, origin, keys)
  } finally {
    await page.close()
  }
  const admin = await browser.newPage()
  admin.setDefaultTimeout(8000)
  try {
    await loginPage(admin, origin, keys, 'min', '/admin')
    await accountId(admin)
    await admin.goto(origin + '/admin')
    await balance(admin, origin, keys)
  } finally {
    await admin.close()
  }
}

async function companyCode(page, origin, keys) {
  await loginPage(page, origin, keys, 'owner', '/platform')
  await button(page, '고객사 등록').click()
  const dialog = page.getByRole('dialog')
  const name = dialog.locator('[name=name]')
  const code = dialog.locator('[name=slug]')
  const wrong = (text) => dialog.getByText(text, { exact: true })
  await name.fill('모아컴퍼니')
  const suggested = await code.inputValue()
  expect(suggested).toMatch(/^[a-z][a-z0-9-]{2,31}$/)
  // Capitals are turned into small letters. Letters that can never be used are reported at once.
  await code.fill('MOA')
  await expect(code).toHaveValue('moa')
  await code.fill('모아')
  await expect(wrong('영문 소문자·숫자·하이픈(-)만 쓸 수 있어요.')).toBeVisible()
  await expect(code).toHaveAttribute('aria-invalid', 'true')
  await code.fill('m'.repeat(33))
  await expect(wrong('32자까지 쓸 수 있어요.')).toBeVisible()
  await expect(code).toHaveValue('m'.repeat(33))
  await code.fill('moa')
  await expect(code).not.toHaveAttribute('aria-invalid', 'true')
  // Something unfinished is reported only after leaving the field, and goes away once it is right.
  await code.fill('mo')
  await expect(code).not.toHaveAttribute('aria-invalid', 'true')
  await name.focus()
  await expect(wrong('3자 이상 입력해 주세요.')).toBeVisible()
  await code.fill('moa')
  await expect(code).not.toHaveAttribute('aria-invalid', 'true')
  // A code written by hand is kept when the name changes afterwards.
  await name.fill('새이름')
  await expect(code).toHaveValue('moa')
  // Leaving a field to press a button does not put an error in the way.
  await code.fill('mo')
  await button(dialog, '취소').click()
  await button(page, '나가기').click()
  await expect(dialog).toHaveCount(0)
}

async function accountId(page) {
  await button(page, '조직 관리').click()
  await button(page, '계정 발급').click()
  const dialog = page.getByRole('dialog')
  const id = dialog.locator('[name=username]')
  await id.fill('jiwoo@sand.mingle.test')
  await expect(id).toHaveValue('jiwoo')
  await id.fill('ji woo!')
  await expect(id).toHaveAttribute('aria-invalid', 'true')
  await expect(dialog.getByText('영문·숫자와 _ - . 만 쓸 수 있어요.', { exact: true })).toBeVisible()
  await id.fill('jiwoo')
  await expect(id).not.toHaveAttribute('aria-invalid', 'true')
  await id.fill('jiwoo.')
  await expect(id).not.toHaveAttribute('aria-invalid', 'true')
  await dialog.locator('[name=displayName]').focus()
  await expect(dialog.getByText('마침표는 연달아 쓰거나 끝에 둘 수 없어요.', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '나가기').click()
  await expect(dialog).toHaveCount(0)
}

// Hours are written once, then taken away or added with a button instead of a minus sign.
async function balance(page, origin, keys) {
  const hr = api(origin)
  await hr.login('min', keys.min, 'sand')
  const person = (await hr.get('/members')).items.find((m) => m.displayName === '이윤서')
  const path = `/hr/records/${person.id}/leave-balances`
  await button(page, '인사 관리').click()
  await page.locator('.staff-person-list button').filter({ hasText: '이윤서' }).click()
  await button(page, '휴가 원장').click()
  const period = page.getByLabel('휴가 종류와 사용 기간')
  await expect(period).toBeVisible()
  const [leaveType, fromDate] = await period.evaluate((el) => {
    const row = el.selectedOptions[0].value
    return [row, row]
  })
  const find = async () =>
    (await hr.get(path)).items.find((b) => leaveType.includes(b.leaveType) && fromDate.includes(b.fromDate))
  const before = await find()
  const dialog = page.getByRole('dialog')
  const hours = dialog.getByLabel('정정할 시간 시간', { exact: true })
  const adjust = async (name) => {
    await button(page, '남은 휴가 정정').click()
    await expect(dialog.getByText('지금 남은 휴가', { exact: true })).toBeVisible()
    await button(dialog, name).click()
    await expect(dialog.getByText('정정할 시간을 입력해 주세요.')).toBeVisible()
    await expect(dialog.getByText('처리 사유를 입력해 주세요.')).toBeVisible()
    await hours.fill('2')
    await dialog.getByLabel('처리 사유').fill('검증')
  }
  await adjust('추가')
  // Enter never chooses between the two buttons.
  await hours.press('Enter')
  await expect(dialog).toBeVisible()
  expect((await find()).remainingMinutes).toBe(before.remainingMinutes)
  await button(dialog, '추가').click()
  await expect(dialog).toHaveCount(0)
  expect((await find()).remainingMinutes).toBe(before.remainingMinutes + 120)
  await adjust('차감')
  await hours.fill('90000')
  await button(dialog, '차감').click()
  await expect(dialog.getByText(/^남은 휴가 .+까지만 차감할 수 있어요\.$/)).toBeVisible()
  await hours.fill('2')
  await button(dialog, '차감').click()
  await expect(dialog).toHaveCount(0)
  expect((await find()).remainingMinutes).toBe(before.remainingMinutes)
}
