// 앱별 시험 결과를 체크리스트와 맞춰 판정표를 만들고 이슈 맨 위에 적는다.
// 사용법: node tests/devices/report.mjs <결과 폴더> [--issue 324]
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { coverage } from './coverage.mjs'

const { values, positionals } = parseArgs({ options: { issue: { type: 'string' } }, allowPositionals: true })
const root = resolve(import.meta.dirname, '../..')
const apps = { android: '안드로이드', iphone: '아이폰', windows: 'Windows', web: '웹' }
const where = {
  앱: ['android', 'iphone', 'windows'],
  폰: ['android', 'iphone'],
  윈: ['windows'],
  웹: ['web'],
}

/** Every item of the checklist, with the apps that have to pass it. */
function readChecklist() {
  const groups = []
  for (const line of readFileSync(join(import.meta.dirname, 'checklist.md'), 'utf8').split('\n')) {
    const heading = line.match(/^## (\d+\. .+)/)
    if (heading) groups.push({ title: heading[1], items: [] })
    const item = line.match(/^- \*\*([A-Z]\d\d)\*\* (앱|웹|폰|윈) · (?:⏱ )?(.+)/)
    if (item) groups.at(-1).items.push({ id: item[1], on: where[item[2]], text: item[3] })
  }
  return groups.filter(({ items }) => items.length)
}

/** What each app did with each item. One failure outweighs any number of passes. */
function readResults(folder) {
  const found = {}
  for (const name of readdirSync(folder, { recursive: true })) {
    if (!/(^|[\\/])result\.json$/.test(name)) continue
    for (const [app, cases] of Object.entries(JSON.parse(readFileSync(join(folder, name), 'utf8')).cases)) {
      found[app] ??= {}
      for (const [id, state] of Object.entries(cases)) if (found[app][id] !== '실패') found[app][id] = state
    }
  }
  return found
}

const groups = readChecklist()
const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8' })
const body = values.issue && gh('issue', 'view', values.issue, '--json', 'body', '--jq', '.body').trimEnd()
// GitHub runs Android and Windows, a Mac the iPhone. Each keeps what the other found last.
const last = JSON.parse(body?.match(/<!-- device-results (.+) -->/)?.[1] ?? '{}')
const results = { ...last, ...readResults(resolve(positionals[0])) }
const known = new Set(groups.flatMap(({ items }) => items.map(({ id }) => id)))
const unknown = Object.values(results).flatMap((cases) => Object.keys(cases).filter((id) => !known.has(id)))
if (unknown.length) throw Error(`체크리스트에 없는 항목: ${unknown.join(', ')}`)

// A check that no longer says this may have been taken away, and would then pass the item for nothing.
for (const [id, [file, words]] of Object.entries(coverage)) {
  const text = readFileSync(
    join(root, 'tests/product', /\.yml$/.test(file) ? file : file + '.mjs'),
    'utf8',
  ).replace(/\n\s*(\/\/|\*)?\s*/g, ' ')
  if (!known.has(id) || !text.includes(words)) throw Error(`${id}을(를) 확인하던 검사를 찾지 못함: ${file}`)
}

// An app's own result counts first. Without one, a rule that the product checks cover is settled there.
const state = ({ id, on }, app) =>
  on.includes(app)
    ? (results[app]?.[id] ?? ((coverage[id]?.[2] ?? on).includes(app) && coverage[id] ? '검사' : '미실행'))
    : undefined
const passed = (one) => one === '통과' || one === '검사'
const count = (items, app) => {
  const all = items.map((item) => state(item, app)).filter(Boolean)
  if (!all.length) return '-'
  const failed = all.filter((one) => one === '실패').length
  return `${all.filter(passed).length}/${all.length}${failed ? ` (실패 ${failed})` : ''}`
}
const done = (item) => item.on.every((app) => passed(state(item, app)))
const row = (title, items) =>
  `| ${title} | ${items.filter(done).length}/${items.length} | ${Object.keys(apps)
    .map((app) => count(items, app))
    .join(' | ')} |`
const everything = groups.flatMap(({ items }) => items)
const mark = { 통과: '✅', 검사: '☑️', 실패: '❌', 미실행: '⬜' }
const details = groups.map(({ title, items }) => {
  const lines = items.map((item) => {
    const states = item.on.map((app) => `${apps[app]} ${mark[state(item, app)]}`)
    return `- **${item.id}** ${item.text} · ${states.join(' ')}`
  })
  return `<details><summary>${title}</summary>\n\n${lines.join('\n')}\n\n</details>`
})
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env
const run = GITHUB_RUN_ID && `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
const time = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  hourCycle: 'h23',
  timeZone: 'Asia/Seoul',
}).format(new Date())
const report = [
  '## 진행 상황',
  '',
  `마지막 시험 ${time}${run ? ` · [실행 기록](${run})` : ''}. 숫자는 통과/전체다. ‘완료’는 필요한 앱에서 모두 통과한 항목이다.`,
  '',
  `| 구분 | 완료 | ${Object.values(apps).join(' | ')} |`,
  '|---|---|---|---|---|---|',
  ...groups.map(({ title, items }) => row(title, items)),
  row('**전체**', everything),
  '',
  `완료한 항목 가운데 ${everything.filter((item) => done(item) && item.on.every((app) => state(item, app) === '검사')).length}개는 제품 검사로만 확인했다.`,
  '',
  '항목별 결과: ✅ 앱에서 통과 ☑️ PR마다 도는 제품 검사로 확인 ❌ 실패 ⬜ 미실행',
  '',
  ...details,
].join('\n')

if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n')
if (!values.issue) console.log(report)
else {
  const [open, close] = ['<!-- device-report -->', '<!-- /device-report -->']
  const block = `${open}\n<!-- device-results ${JSON.stringify(results)} -->\n${report}\n${close}`
  const [from, until] = [body.indexOf(open), body.indexOf(close)]
  const next =
    from < 0
      ? body.replace(/\n\n/, () => `\n\n${block}\n\n`)
      : body.slice(0, from) + block + body.slice(until + close.length)
  const file = join(process.env.RUNNER_TEMP ?? tmpdir(), 'mingle-device-report.md')
  writeFileSync(file, next + '\n')
  gh('issue', 'edit', values.issue, '--body-file', file)
}
