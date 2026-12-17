import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { compareScreens, tolerance } from './visual-compare.mjs'
import { writeGallery } from './visual-report.mjs'

const root = 'test-results/visual'
const current = root + '/current'
const baseline =
  process.platform === 'linux' && process.arch === 'x64'
    ? 'tests/visual/linux-x64'
    : `tests/visual/local-${process.platform}-${process.arch}`

rmSync(root, { recursive: true, force: true })
mkdirSync(current, { recursive: true })
const layout = spawnSync(process.execPath, ['tests/product/check.mjs', '--layout'], {
  stdio: 'inherit',
  env: { ...process.env, MINGLE_VISUAL: '1', MINGLE_LAYOUT_DIR: current },
})

const { count, changes } = compareScreens(baseline, current, root)
if (changes.length) writeGallery(root, changes)
const header = `## 화면 비교 · 촬영 ${count}장 · 확인 필요 ${changes.length}건`
const report = [
  header,
  '',
  ...(changes.length ? ['아티팩트 압축을 풀고 index.html에서 변경 내용을 확인하세요.', ''] : []),
  `기준 폴더 \`${baseline}\` · 이미지당 허용 차이 ${tolerance}px`,
  '',
  ...changes.map(([name, reason]) => `- \`${name}\` · ${reason}`),
  '',
].join('\n')
writeFileSync(root + '/comparison.md', report)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report)
if (layout.status !== 0) throw layout.error ?? Error('Layout or accessibility checks failed')
if (changes.length || count < 426) {
  console.error(report)
  throw Error('Review current, expected and diff images in ' + root + ' before accepting changes')
}
console.log('PASS', count, 'visual snapshots')
