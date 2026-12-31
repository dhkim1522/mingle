import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const handbook = pathToFileURL(resolve('docs/design/mingle-v1/index.html')).href

for (const width of [1440, 390]) {
  test(`통합 설계서 · 문서와 로그인 관련 기준을 오프라인에서 탐색한다 · ${width}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('external request')
    })
    page.on('requestfailed', (r) => {
      if (r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(r.url().slice(0, 110))
    })
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    await page.goto(handbook)
    const title = page.locator('h1')
    await expect(title).toHaveText('밍글 통합 설계서')
    await expect(page.locator('.hb-card')).toHaveCount(6)
    await page.locator('main a[href="#docs/rules"]').first().click()
    await expect(title).toHaveText('작업 지침')
    const tab = page.locator('#tabs [aria-current]')
    await expect(tab).toHaveText('새 기능과 디자인 변경')
    await expect(page.locator('.article h2').first()).toHaveText('제1원칙 · 가볍고 간결한 인터페이스')
    // The body starts where the title does and links stay inside their sentence.
    const layout = await page.evaluate(() => ({
      title: document.querySelector('h1')?.getBoundingClientRect().left,
      body: document.querySelector('.article')?.getBoundingClientRect().left,
      broken: [...document.querySelectorAll('.article :is(p, li, td) a')].filter(
        (a) => getComputedStyle(a).display !== 'inline',
      ).length,
    }))
    expect(layout.body).toBe(layout.title)
    expect(layout.broken).toBe(0)
    if (width === 390) await page.locator('.toc summary').click()
    await page.locator('.toc a').last().click()
    await expect(page.locator('.article > h2').last()).toBeInViewport()
    await page.locator('.further a[href="#login"]').click()
    await expect(title).toHaveText('로그인')
    await expect(page.locator('#tabs')).toBeHidden()
    await page.locator('#refs a[href="#docs/performance"]').click()
    await expect(tab).toHaveText('웹 응답 시간')
    await expect(page.locator('.article')).toContainText('2,000ms')
    await page.goBack()
    await expect(title).toHaveText('로그인')
    if (width === 390) await page.locator('#menu').click()
    await page.locator('#search').fill('로그인')
    await expect(page.locator('#tree a[href="#docs/accounts"]')).toBeVisible()
    await page.locator('#tree a[href="#login-return"]').click()
    await expect(title).toHaveText('다시 로그인')
    await page.goto(handbook + '#docs/system')
    await expect(page.locator('#tabs a')).toHaveCount(6)
    await expect(page.locator('.diagram img')).toHaveCount(2)
    await page.locator('.diagram button').first().click()
    await expect(page.locator('#zoom img')).toBeVisible()
    await page.locator('#zc').click()
    await page.locator('#tabs').getByRole('link', { name: '관계도' }).click()
    await expect(title).toHaveText('시스템 설계')
    await expect(tab).toHaveText('관계도')
    await page.goto(handbook + '#rules')
    await expect(page.locator('#view .canvas')).toBeVisible()
    await page.locator('#hub').click()
    await expect(title).toHaveText('밍글 통합 설계서')

    // Traverse from real links so a source without a route cannot quietly disappear.
    const problems = await page.evaluate(async () => {
      const issues: string[] = []
      const routes = new Set(['hub'])
      const fragments = new Set<string>()
      const headings = new Set<string>()
      const collect = () => {
        for (const link of document.querySelectorAll<HTMLAnchorElement>('main a[href^="#docs/"]')) {
          const hash = decodeURIComponent(link.hash.slice(1))
          routes.add(hash.split('/').slice(0, 2).join('/'))
          if (hash.split('/').length > 2) fragments.add(hash)
        }
        for (const h of document.querySelectorAll('.article [id]')) headings.add(h.id)
        if (document.documentElement.scrollWidth > innerWidth) issues.push(location.hash + ' overflow')
      }
      for (const id of routes) {
        if (location.hash !== '#' + id) {
          const changed = new Promise<void>((done) =>
            window.addEventListener('hashchange', () => done(), { once: true }),
          )
          location.hash = id
          await changed
        }
        if (id !== 'hub' && !document.querySelector('.article :is(p, table)')) issues.push(id + ' missing')
        await Promise.all(
          [...document.querySelectorAll<HTMLImageElement>('main img')].map((img) => img.decode()),
        )
        collect()
      }
      for (const id of fragments) if (!headings.has(id)) issues.push(id + ' heading')
      return { issues, routes: [...routes] }
    })
    expect(problems.issues).toEqual([])
    const sources = await page.evaluate(() => Object.keys(Reflect.get(window, 'handbookDocs')))
    expect(problems.routes.sort()).toEqual(['hub', ...sources.map((id) => 'docs/' + id)].sort())
    expect(errors).toEqual([])
  })
}

for (const width of [1440, 390]) {
  test(`디자인 시스템 · 체크 목록의 접기와 일부 선택 · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto(handbook + '#guide/components')
    const guide = page.locator('mingle-controls')
    await guide.getByRole('button', { name: '탭과 선택' }).click()
    const sample = guide.locator('[data-kind=checklist]')
    const parent = sample.getByRole('checkbox', { name: '제품본부' })
    const child = sample.getByRole('checkbox', { name: '개발팀' })
    const toggle = sample.getByRole('button', { name: '제품본부 하위 조직' })
    await expect(parent).toHaveJSProperty('indeterminate', true)
    await toggle.press('Enter')
    await expect(child).toBeHidden()
    await expect(parent).toHaveJSProperty('indeterminate', true)
    await parent.press('Space')
    await toggle.click()
    await expect(child).toBeChecked()
    await guide.getByRole('button', { name: '다크', exact: true }).click()
    await sample.getByText('개발팀', { exact: true }).click()
    await expect(parent).toHaveJSProperty('indeterminate', true)
    await expect(sample.locator('.mg-check-dot')).toBeVisible()
    await expect(sample.locator('.mg-check-item')).toHaveCount(5)
    expect(await sample.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  })
}
