import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect } from '@playwright/test'
import { localDirectory } from './managed-login.mjs'

/** The landing page's inquiry form, from a visitor without an account to the mail that arrives. */
export async function inquiryTest(browser, origin) {
  const post = (body, headers) =>
    fetch(origin + '/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }).then((response) => response.status)
  assert.equal(await post({}, {}), 403)
  assert.equal(await post({}, { Origin: 'https://other.example' }), 403)
  assert.equal(await post({}, { Origin: origin }), 422)
  const page = await browser.newPage({ locale: 'ko-KR' })
  try {
    await page.goto(origin + '/')
    await page.getByLabel('회사명').fill('푸른물류')
    await page.getByLabel('담당자 이름').fill('한도윤')
    await page.getByLabel('업무 이메일').fill('doyun@pureun.example')
    await page.getByLabel('예상 사용 인원').selectOption('21~50명')
    await page.getByRole('button', { name: '문의 보내기' }).click()
    await expect(page.getByRole('heading', { name: '문의를 보냈어요' })).toBeVisible()
  } finally {
    await page.close()
  }
  const box = resolve(localDirectory('test'), 'mail')
  const mails = readdirSync(box).filter((name) => /^inquiry-.*\.html$/.test(name))
  assert.equal(mails.length, 1)
  assert.match(readFileSync(resolve(box, mails[0]), 'utf8'), /푸른물류에서 도입 문의가 왔어요/)
}
