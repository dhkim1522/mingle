import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

// CI checks the PR merge tree against its base. An explanatory catalog change
// covers interactions which do not alter the screenshot, e.g. browser Back.
const base = process.env.MINGLE_SCREEN_BASE
if (base) {
  assert.match(base, /^[0-9a-f]{40}$/)
  const paths = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'], {
    encoding: 'utf8',
  }).split('\0')
  const ui = paths.filter((path) =>
    /^(apps\/web\/(product\.html|src\/product\/.*\.(css|tsx))|packages\/(ui|themes|icons|assets|design-tokens)\/src\/.*\.(css|tsx?|svg|woff2?|png|json))$/.test(
      path,
    ),
  )
  const synced = paths.some((path) =>
    /^docs\/design\/mingle-v1\/(catalog\.js|screens\/[a-z0-9-]+-(390|1440)\.png)$/.test(path),
  )
  assert.ok(
    !ui.length || synced,
    'UI 변경과 함께 v1의 해당 화면이나 동작 설명을 갱신하세요. docs/design/mingle-v1/README.md#동기화\n' +
      ui.join('\n'),
  )
}

const root = new URL('../docs/design/mingle-v1/', import.meta.url)
const file = (name) => new URL(name, root)
const [mode, ...selected] = process.argv.slice(2)
const write = mode === '--write'
assert.ok(
  write || mode === '--check' || mode === '--pixels',
  'design-screens.mjs --write [id ...] | --check | --pixels',
)
execFileSync(process.execPath, [fileURLToPath(file('export-guide.mjs')), write ? '--write' : '--check'], {
  stdio: 'inherit',
})

function sync(name, value) {
  if (write) writeFileSync(file(name), value)
  else
    assert.ok(
      readFileSync(file(name), 'utf8').replaceAll('\r\n', '\n') === value,
      name + ' · 설계 원본과 다릅니다. pnpm run screens:write로 갱신하세요.',
    )
}

// The viewer uses the full page height, not the viewport height, to position its links.
const measure = async (id) => {
  paint(id)
  await Promise.all(Array.from(document.images, (img) => img.decode()))
  await document.fonts.ready
  const root = document.documentElement
  const targets = []
  for (const element of document.querySelectorAll('[data-to]')) {
    const to = element.dataset.to
    const { x, y, width, height } = element.getBoundingClientRect()
    if (to === id || !width || !height || element.closest('.behind')) continue
    targets.push([to, ...[x, y, width, height].map(Math.round)])
  }
  return [root.scrollHeight, targets, root.scrollWidth]
}

const browser = await chromium.launch({ executablePath: process.env.MINGLE_DESIGN_BROWSER })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1, locale: 'ko-KR' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(file('frames.html').href)
  const screens = await page.evaluate(() => catalog)
  const ids = new Set(screens.map((s) => s.id))
  assert.equal(ids.size, screens.length)
  for (const id of selected) assert.ok(write && ids.has(id), id)
  // The landing page embeds the generated desktop board, so render it last.
  const order = [...ids].filter((id) => id !== 'landing').concat('landing')
  if (selected.includes('board')) selected.push('landing')
  const rows = [['화면 번호', '영역', '화면 이름', '설계 의도', 'PC', '모바일']]
  const links = {}
  let count = 0
  for (const { id, group, no, name, why } of screens) {
    assert.match(id, /^[a-z][a-z0-9-]*$/)
    assert.ok(name && why && group && no, id)
    rows.push([no, group, name, why, `screens/${id}-1440.png`, `screens/${id}-390.png`])
    links[id] = {}
  }
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    for (const id of order) {
      const name = `screens/${id}-${width}.png`
      const [fullHeight, targets, fullWidth] = await page.evaluate(measure, id)
      assert.equal(fullWidth, width, name + ' · 가로 넘침')
      links[id][width] = [fullHeight, targets]
      const capture = write && (!selected.length || selected.includes(id))
      if (capture || mode === '--pixels') {
        const png = await page.screenshot({ fullPage: true, animations: 'disabled' })
        if (capture) writeFileSync(file(name), png)
        else assert.ok(png.equals(readFileSync(file(name))), name + ' · 이미지가 다릅니다')
      }
      const stored = readFileSync(file(name))
      assert.equal(stored.toString('ascii', 1, 4), 'PNG', name)
      assert.equal(stored.readUInt32BE(16), width, name)
      assert.equal(stored.readUInt32BE(20), fullHeight, name)
      count++
    }
  }
  if (mode === '--check') {
    // Fractional font metrics can round to adjacent CSS pixels across platforms.
    // Check the ordered destinations and compare every edge, not the JS source.
    const original = JSON.parse(readFileSync(file('links.js'), 'utf8').replace(/^const links=/, ''))
    assert.deepEqual(Object.keys(original), [...ids])
    const differences = []
    let rounding = 0
    for (const [id, variants] of Object.entries(links)) {
      assert.deepEqual(Object.keys(original[id]), Object.keys(variants), id)
      for (const [width, [height, targets]] of Object.entries(variants)) {
        const [savedHeight, saved] = original[id][width]
        assert.equal(height, savedHeight, id + '-' + width)
        assert.deepEqual(
          targets.map((t) => t[0]),
          saved.map((t) => t[0]),
          id + '-' + width,
        )
        for (const [idx, target] of targets.entries()) {
          const coords = saved[idx]
          assert.ok(coords.length === 5 && coords.slice(1).every(Number.isInteger), id)
          const delta = Math.max(...target.slice(1).map((n, j) => Math.abs(n - coords[j + 1])))
          if (delta > 1) differences.push([id, width, target, coords])
          else if (delta) rounding++
        }
      }
    }
    console.log('1px rounding:', rounding, 'larger differences:', differences.length)
    assert.deepEqual(
      differences.slice(0, 10),
      [],
      '클릭 영역이 다릅니다. ' + JSON.stringify(differences.slice(0, 10)),
    )
  } else sync('links.js', 'const links=' + JSON.stringify(links) + '\n')
  sync(
    'screens.csv',
    '\uFEFF' +
      rows.map((row) => row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(',')).join('\n') +
      '\n',
  )
  await page.goto(file('index.html').href)
  const menus = await page.evaluate(() => Object.keys(sheets))
  for (const [id, variants] of Object.entries(links)) {
    for (const [, targets] of Object.values(variants)) {
      for (const [target] of targets)
        assert.ok(ids.has(target) || menus.includes(target), id + ' → ' + target)
    }
  }
  assert.deepEqual(errors, [])
  console.log(`v1 · ${count} PNG · screens.csv · links.js · ${mode}`)
} finally {
  await browser.close()
}
