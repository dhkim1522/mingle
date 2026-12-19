import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { coverage } from '../packages/ui/src/coverage.ts'
import { optimizePng } from './png-optimize.mjs'

const folder = 'docs/design/phase-one'
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 956 }, deviceScaleFactor: 0.65 })
  for (const item of coverage.filter((s) => s.status === 'preview')) {
    await page.goto('http://127.0.0.1:49830/#preview/' + item.id)
    const zona = page.locator('.preview-zone')
    await zona.waitFor()
    await page.evaluate(() => document.fonts.ready)
    const png = await zona.screenshot({ animations: 'disabled' })
    writeFileSync(folder + '/' + item.id + '.png', await optimizePng(png))
  }
} finally {
  await browser.close()
}
