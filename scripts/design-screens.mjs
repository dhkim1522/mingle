import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { PNG } from 'pngjs'
import { optimizePng } from './png-optimize.mjs'
import { isProductUI } from './ui-evidence.mjs'

// CI checks the PR merge tree against its base. An explanatory catalog change
// covers interactions which do not alter the screenshot, e.g. browser Back.
const base = process.env.MINGLE_SCREEN_BASE
if (base) {
  assert.match(base, /^[0-9a-f]{40}$/)
  const paths = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'], {
    encoding: 'utf8',
  }).split('\0')
  const ui = paths.filter(isProductUI)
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
// CI renders on Linux. Elsewhere fonts wrap differently, so a full rebuild would
// also change screens the work never touched.
assert.ok(
  !write || selected.length || process.platform === 'linux' || process.env.MINGLE_DESIGN_ALL === '1',
  'Linux 밖에서는 바꾼 화면 ID만 다시 만드세요. 예: pnpm run screens:write task detail\n' +
    '스타일시트를 바꿔 전체가 필요하면 MINGLE_DESIGN_ALL=1로 실행하고 CI design 결과로 확인하세요.',
)
// For the same reason a screen may be a line taller or shorter elsewhere. Off
// Linux, screens that are not rewritten keep their Linux geometry for CI to verify.
const reference = process.platform === 'linux' || mode === '--pixels'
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

// Stored PNGs may be optimised, so compare decoded pixels rather than bytes.
function samePixels(a, b) {
  const [x, y] = [PNG.sync.read(a), PNG.sync.read(b)]
  return x.width === y.width && x.height === y.height && x.data.equals(y.data)
}

// The viewer uses the full page height, not the viewport height, to position its links.
const measure = async ({ id, placeholder }) => {
  const markup = paint(id)
  await Promise.all(Array.from(document.images, (img) => img.decode()))
  await document.fonts.ready
  const root = document.documentElement
  // Both login fields are empty in the reference, even if the hint class was omitted.
  const login = id === 'login' || id === 'login-return'
  const hints = document.querySelectorAll(login ? '.entrycard .input .fieldval' : '.input.hint .fieldval')
  if (login && hints.length !== 2) throw Error(id + ' · 아이디와 비밀번호 입력 예시가 필요합니다.')
  for (const hint of hints) {
    if (getComputedStyle(hint).color !== placeholder)
      throw Error(
        id + ' · ' + hint.closest('.field').querySelector('strong').textContent + ' 입력 예시 색상 오류',
      )
  }
  const targets = []
  for (const element of document.querySelectorAll('[data-to]')) {
    const to = element.dataset.to
    const { x, y, width, height } = element.getBoundingClientRect()
    if (to === id || !width || !height || element.closest('.behind')) continue
    targets.push([to, ...[x, y, width, height].map(Math.round)])
  }
  return [root.scrollHeight, targets, root.scrollWidth, markup]
}

const browser = await chromium.launch({ executablePath: process.env.MINGLE_DESIGN_BROWSER })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1, locale: 'ko-KR' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(file('frames.html').href)
  const screens = await page.evaluate(() => catalog)
  const { colors } = JSON.parse(readFileSync(file('tokens.json'), 'utf8'))
  const placeholder =
    'rgb(' +
    colors.placeholder
      .slice(1)
      .match(/../g)
      .map((hex) => parseInt(hex, 16))
      .join(', ') +
    ')'
  const ids = new Set(screens.map((s) => s.id))
  assert.equal(ids.size, screens.length)
  for (const id of selected) assert.ok(write && ids.has(id), id)
  // The landing page embeds the generated desktop board, so render it last.
  const order = [...ids].filter((id) => id !== 'landing').concat('landing')
  if (selected.includes('board')) selected.push('landing')
  const rows = [['화면 번호', '영역', '화면 이름', '설계 의도', 'PC', '모바일']]
  const links = {}
  // The viewer displays PNGs at the coordinates of their capture browser.
  // Keep their exact positions paired with the image and source across OSes.
  const rebuild = write && !selected.length
  const saved = rebuild ? {} : JSON.parse(readFileSync(file('links.js'), 'utf8').replace(/^const links=/, ''))
  const previous = rebuild ? {} : JSON.parse(readFileSync(file('screen-pairs.json'), 'utf8'))
  const pairs = {}
  const styles = createHash('sha256')
  for (const path of [
    'design.css',
    'layouts.css',
    'people.css',
    'schedule.css',
    'admin-flows.css',
    'member-flows.css',
    'assets/font.css',
  ]) {
    styles.update(readFileSync(file(path), 'utf8').replaceAll('\r\n', '\n'))
  }
  pairs.styles = styles.digest('hex')
  if (!rebuild)
    assert.equal(
      pairs.styles,
      previous.styles,
      '스타일 변경 후 전체를 갱신하세요. Linux 밖에서는 MINGLE_DESIGN_ALL=1 pnpm run screens:write 후 CI design 결과로 확인하세요.',
    )
  let count = 0
  for (const { id, group, no, name, why } of screens) {
    assert.match(id, /^[a-z][a-z0-9-]*$/)
    assert.ok(name && why && group && no, id)
    rows.push([no, group, name, why, `screens/${id}-1440.png`, `screens/${id}-390.png`])
    links[id] = {}
  }
  // Problems in screens that are not being written are reported together at
  // the end, so a selective write still updates every file for its own IDs.
  const problems = []
  const drift = []
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    for (const id of order) {
      const name = `screens/${id}-${width}.png`
      const capture = write && (!selected.length || selected.includes(id))
      try {
        const [fullHeight, targets, fullWidth, markup] = await page.evaluate(measure, { id, placeholder })
        assert.equal(fullWidth, width, name + ' · 가로 넘침')
        // Keep the browser's paint sequence identical for selective and full
        // exports. Skipping earlier paints changes antialiasing on later frames.
        if (write || mode === '--pixels') {
          const png = await page.screenshot({ fullPage: true, animations: 'disabled' })
          if (capture) writeFileSync(file(name), await optimizePng(png))
          if (mode === '--pixels')
            assert.ok(samePixels(png, readFileSync(file(name))), name + ' · 이미지가 다릅니다')
        }
        const stored = readFileSync(file(name))
        assert.equal(stored.toString('ascii', 1, 4), 'PNG', name)
        assert.equal(stored.readUInt32BE(16), width, name)
        const measured = [fullHeight, targets]
        const coordinates = capture ? measured : saved[id]?.[width]
        assert.ok(coordinates, name)
        const [savedHeight, spots] = coordinates
        assert.equal(stored.readUInt32BE(20), savedHeight, name)
        const fingerprint = createHash('sha256')
          .update(stored)
          .update(markup)
          .update(JSON.stringify(coordinates))
          .digest('hex')
        if (!capture)
          assert.equal(fingerprint, previous[name], name + ' · 원본·이미지·클릭 위치를 함께 갱신하세요.')
        pairs[name] = fingerprint
        links[id][width] = coordinates
        if (mode === '--pixels') assert.deepEqual(coordinates, measured, name)
        // The same links in the same order, whatever the font rendering.
        assert.deepEqual(
          spots.map(([to]) => to),
          targets.map(([to]) => to),
          name,
        )
        // Different text shaping can shift the render. Confirm each saved click
        // would still reach the same visible control.
        const misses = targets.filter(([, x, y, w, h], index) => {
          const [, left, top, sw, sh] = spots[index]
          const cx = left + sw / 2,
            cy = top + sh / 2
          return !(cx >= x && cx <= x + w && cy >= y && cy <= y + h)
        })
        if (savedHeight !== fullHeight || misses.length) {
          const detail = `${name} · 높이 ${savedHeight}px, 이 환경 ${fullHeight}px${misses.length ? ' · 클릭 위치 ' + misses.map(([to]) => '→ ' + to).join(', ') : ''}`
          assert.ok(!reference, detail)
          drift.push(detail)
        }
        count++
      } catch (error) {
        if (capture || !(error instanceof assert.AssertionError || /evaluate/.test(error.message)))
          throw error
        problems.push(error.message.split('\n')[0])
        // Keep the last generated record so the screen stays flagged as stale.
        if (previous[name]) pairs[name] = previous[name]
        if (saved[id]?.[width]) links[id][width] = saved[id][width]
      }
    }
  }
  const report = () =>
    assert.deepEqual(problems, [], '다시 만들어야 하는 화면이 있습니다.\n' + problems.join('\n'))
  if (!write) report()
  sync('links.js', 'const links=' + JSON.stringify(links) + '\n')
  sync('screen-pairs.json', JSON.stringify(pairs, null, 2) + '\n')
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
  if (drift.length)
    console.warn(
      `Linux 기준 화면과 글꼴 배치가 달라 ${drift.length}개 화면의 높이·클릭 위치 비교를 건너뛰었습니다. CI design이 Linux에서 검사합니다.\n` +
        drift.join('\n'),
    )
  report()
  console.log(`v1 · ${count} PNG · screens.csv · links.js · ${mode}`)
} finally {
  await browser.close()
}
