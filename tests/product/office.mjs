import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { loginPage } from './managed-login.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const dialog = (page) => page.getByRole('dialog')

async function submitAndWithdraw(page, label) {
  const panel = dialog(page)
  await panel.getByLabel('1단계 결재자', { exact: true }).selectOption({ label: '김하늘' })
  await button(panel, '결재선 검토').click()
  await button(panel, '상신하기').click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('button').filter({ hasText: label }).filter({ hasText: '결재 중' }).click()
  await button(panel, '회수').click()
  await button(panel, '회수 확정').click()
  await expect(panel).toHaveCount(0)
  await page.getByRole('button').filter({ hasText: label }).filter({ hasText: '회수' }).click()
}

// A replacement must have a new ID, its own attachments and a fresh approval route.
async function rewrite(page) {
  const title = '재기안 확인 ' + randomUUID().slice(0, 8)
  const panel = dialog(page)
  await button(page, '결재').click()
  await button(page, '새 기안').click()
  await panel.getByLabel('문서 제목').fill(title)
  await panel.getByLabel('본문').fill('수정 전 문서')
  await page.keyboard.press('Escape')
  await button(page, '계속 작성').click()
  await expect(panel.getByLabel('본문')).toHaveValue('수정 전 문서')
  await panel.getByLabel('금액').fill('1500')
  await button(panel, '초안 저장').click()
  await submitAndWithdraw(page, title)
  await button(panel, '다시 기안').click()
  await expect(panel.getByLabel('문서 제목')).toHaveValue(title)
  await expect(panel.getByLabel('본문')).toHaveValue('수정 전 문서')
  await expect(panel.getByLabel('금액')).toHaveValue('1500')
  await panel.getByLabel('본문').fill('재기안한 문서')
  await button(panel, '초안 저장').click()
  await expect(panel.getByText('재기안한 문서', { exact: true })).toBeVisible()
  await expect(panel.getByLabel('1단계 결재자', { exact: true })).toHaveValue('')
  await button(panel, '닫기').click()
  await button(page, '내 기안').click()
  await page.getByRole('button').filter({ hasText: title }).click()
  await expect(panel.getByText('수정 전 문서', { exact: true })).toBeVisible()
  await button(panel, '닫기').click()
}

async function nightShift(page) {
  const day = new Date()
  day.setUTCDate(day.getUTCDate() + 60)
  while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1)
  const date = day.toISOString().slice(0, 10)
  day.setUTCDate(day.getUTCDate() + 1)
  const next = day.toISOString().slice(0, 10)
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, '근태·휴가').click()
  await button(page, '휴가').click()
  await button(page, '휴가 신청').click()
  const panel = dialog(page)
  await panel.getByLabel('휴가 종류').selectOption('personal')
  await panel.getByLabel('기준 근무표').selectOption('shiftNight')
  await panel.getByLabel('시작일', { exact: true }).fill(date)
  await expect(panel.getByLabel('마지막 날')).toHaveValue(date)
  await button(panel, '예상 시간 확인').click()
  await expect(panel.getByText('휴게 제외 신청 시간 · 7시간', { exact: true })).toBeVisible()
  await expect(panel.getByText('예상 차감 시간 · 0분', { exact: true })).toBeVisible()
  await button(panel, '입력 수정').click()
  await panel.getByLabel('신청 단위').selectOption('quarterDay')
  await panel.getByLabel('근무 시작일').fill(date)
  await panel.getByRole('button', { name: /4구간/ }).click()
  await expect(panel.getByLabel('시작 시각')).toHaveValue(next + 'T04:15')
  await expect(panel.getByLabel('종료 시각')).toHaveValue(next + 'T06:00')
  await button(panel, '예상 시간 확인').click()
  await expect(panel.getByText('휴게 제외 신청 시간 · 1시간 45분')).toBeVisible()
  await button(panel, '결재 초안 만들기').click()
  await submitAndWithdraw(page, next)
  await button(panel, '휴가 다시 신청').click()
  await expect(panel.getByLabel('신청 단위')).toHaveValue('quarterDay')
  await expect(panel.getByLabel('기준 근무표')).toHaveValue('shiftNight')
  await expect(panel.getByLabel('시작 시각')).toHaveValue(next + 'T04:15')
  await button(panel, '예상 시간 확인').click()
  await button(panel, '결재 초안 만들기').click()
  await expect(panel.getByLabel('1단계 결재자', { exact: true })).toHaveValue('')
}
export async function office(browser, origin, keys) {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await loginPage(page, origin, keys, 'yun')
    await rewrite(page)
    await nightShift(page)
  } finally {
    await context.close()
  }
}
