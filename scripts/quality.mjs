import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, relative } from 'node:path'
import { checkApi, checkHistory, checkMigrations, checkQA, openOverlaps, scope } from './quality-rules.mjs'

const read = (p) => readFileSync(p, 'utf8').replaceAll('\r\n', '\n')
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trimEnd()
const split = (s) => s.split('\0').filter(Boolean)
function run(...args) {
  execFileSync(process.execPath, args, { stdio: 'inherit' })
}
function task(name) {
  execFileSync('pnpm', ['run', name], { stdio: 'inherit', shell: process.platform === 'win32' })
}
const command = process.argv[2]
const ciBase = process.env.MINGLE_QUALITY_BASE
if (ciBase) assert.match(ciBase, /^[a-f0-9]{40}$/)
const main = ciBase || git('rev-parse', '--verify', 'origin/main')
const base = ciBase || git('merge-base', main, 'HEAD')
const head = git('rev-parse', 'HEAD')
const branch = git('branch', '--show-current') || 'detached'
const diff = (...args) => split(git('diff', '--no-renames', '--name-only', '-z', base, ...args, '--'))
const paths = [
  ...new Set([
    ...diff(),
    ...split(git('diff', '--cached', '--no-renames', '--name-only', '-z', base, '--')),
    ...split(git('ls-files', '--others', '--exclude-standard', '-z')),
  ]),
]
const upstream = diff(main)
const previous = (p) => git('show', base + ':' + p).replaceAll('\r\n', '\n')
const handoff = git('rev-parse', '--git-path', 'mingle-handoff.md')
const { skills, tasks } = scope(paths)

function agent() {
  const guidelines = upstream.filter((p) =>
    /^(AGENTS\.md|CLAUDE\.md|docs\/quality\.md|\.agents\/skills\/|\.claude\/skills\/|\.github\/pull_request_template.md|scripts\/(quality|ui-evidence))/.test(
      p,
    ),
  )
  assert.ok(
    !guidelines.length,
    'main 지침이 바뀌었습니다. 원본을 대조하고 통합하세요. ' + guidelines.join(', '),
  )
  if (!ciBase && existsSync(handoff)) {
    const note = read(handoff).split('\n')
    for (const line of ['브랜치 ' + branch, '기준 main ' + main, '확인 커밋 ' + head]) {
      if (!note.includes(line)) console.warn('인수인계 갱신 필요 · ' + line)
    }
  }
  for (const name of skills) assert.ok(existsSync('.agents/skills/' + name + '/SKILL.md'), name)
}
function db() {
  const dir = 'apps/server/sql'
  const plans = 'infra/upgrades.json'
  const old = split(git('ls-tree', '-z', '--name-only', base + ':' + dir))
    .filter((n) => n.endsWith('.sql'))
    .sort()
  for (const name of old)
    assert.ok(!paths.includes(dir + '/' + name), '이미 반영한 SQL을 변경했습니다 · ' + name)
  checkMigrations(
    readdirSync(dir).filter((n) => n.endsWith('.sql')),
    old,
    JSON.parse(read(plans)),
    git('ls-tree', base, '--', plans) ? JSON.parse(previous(plans)) : {},
  )
}
function api() {
  const file = 'docs/architecture/openapi.yaml'
  const require = createRequire(import.meta.url)
  const { parse } = createRequire(new URL('../apps/server/package.json', import.meta.url))('yaml')
  checkApi(parse(previous(file)), parse(read(file)))
  const temp = mkdtempSync(join(tmpdir(), 'mingle-contract-'))
  try {
    const output = join(temp, 'api.d.ts')
    run(join(dirname(require.resolve('openapi-typescript/package.json')), 'bin/cli.js'), file, '-o', output)
    assert.ok(
      read(output) === read('packages/contracts/src/api.d.ts'),
      '계약 타입 불일치 · pnpm run contracts',
    )
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
function policy() {
  const file = 'docs/working-agreements.md'
  checkHistory(previous(file), read(file))
  run('scripts/handbook.mjs', '--check')
}
function qa() {
  const scripts = JSON.parse(read('package.json')).scripts
  const registered = new Set()
  function visit(file) {
    if (registered.has(file) || !file.startsWith('tests/') || !existsSync(file)) return
    registered.add(file)
    for (const [, child] of read(file).matchAll(/(?:from\s+|import\s*\(?\s*)['"](\.\.?\/[^'"]+\.mjs)['"]/g))
      visit(relative('.', resolve(dirname(file), child)).replaceAll('\\', '/'))
  }
  for (const name of [
    'test:guards',
    'test:functional',
    'test:rendering',
    'test:visual',
    'test:performance',
    'test:layout',
  ]) {
    for (const file of scripts[name].match(/tests\/product\/[\w.-]+\.mjs/g) ?? []) visit(file)
  }
  for (const [, path] of read('tests/product/check.mjs').matchAll(
    /['"](?:\.\/)?(tests\/product\/[\w.-]+\.mjs)['"]/g,
  ))
    visit(path)
  for (const p of readdirSync('tests/design')) if (p.endsWith('.spec.ts')) visit('tests/design/' + p)
  const existing = paths.filter((p) => existsSync(p) && p !== 'tests/product/dev-check.mjs')
  const browserTests = new Set(
    [...registered].filter(
      (p) => p.endsWith('.spec.ts') || /\.(?:getByRole|locator|newPage|goto)\(/.test(read(p)),
    ),
  )
  checkQA(
    [...existing, ...paths.filter((p) => !existsSync(p) && !p.startsWith('tests/'))],
    registered,
    browserTests,
  )
}
function plan() {
  console.log('기준', main.slice(0, 10), '· HEAD', head.slice(0, 10), '· 변경', paths.length, '개')
  console.log('절차', skills.join(' · '))
  console.log('검사', 'integration:check', ...tasks)
}
function pulls() {
  if (ciBase || !paths.length) return
  let list
  try {
    list = JSON.parse(
      execFileSync(
        'gh',
        [
          'pr',
          'list',
          '--repo',
          'dhkim1522/mingle',
          '--state',
          'open',
          '--limit',
          '100',
          '--json',
          'number,title,headRefName,headRefOid,files',
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 20000,
          shell: process.platform === 'win32',
        },
      ),
    )
  } catch {
    console.warn('열린 PR 겹침 미확인 · GitHub CLI 로그인 후 다시 실행하세요.')
    return
  }
  const others = list
    .filter((pr) => pr.headRefName !== branch && pr.headRefOid !== head)
    .map((pr) => ({ ...pr, files: pr.files.map((f) => f.path) }))
  for (const pr of others)
    if (pr.files.length >= 100) console.warn('#' + pr.number + ' 변경 파일 100개 이상 · 일부만 비교했습니다.')
  const found = openOverlaps(paths, others)
  if (!found.length) return console.log('열린 PR', others.length, '개와 겹침 없음')
  console.warn('열린 PR과 겹침 · 담당자와 병합 순서를 정하고 PR 본문에 선행 PR을 적으세요.')
  for (const pr of found) {
    console.warn('  #' + pr.number + ' ' + pr.title)
    if (pr.sql.length)
      console.warn(
        '    SQL ' +
          pr.sql.join(', ') +
          (pr.same.length ? ' · 같은 번호 ' + pr.same.join(', ') : '') +
          ' · 늦게 병합되는 쪽이 번호를 옮기고 마지막 SQL이 앞선 변경을 모두 포함하는지 확인',
      )
    if (pr.history) console.warn('    설계서 확정 이력 · 버전 번호가 겹칠 수 있음')
    if (pr.shared.length)
      console.warn(
        '    같은 파일 ' +
          pr.shared.length +
          '개 · ' +
          pr.shared.slice(0, 8).join(', ') +
          (pr.shared.length > 8 ? ' 외 ' + (pr.shared.length - 8) + '개' : ''),
      )
  }
}
function integration() {
  plan()
  pulls()
  agent()
  const overlap = upstream.filter(
    (p) =>
      paths.includes(p) ||
      (p.startsWith('apps/server/sql/') && paths.some((f) => f.startsWith('apps/server/sql/'))),
  )
  assert.ok(!overlap.length, 'main과 겹친 변경을 통합하세요 · ' + overlap.join(', '))
  db()
  api()
  policy()
  qa()
  task('test:guards')
}
function init() {
  const lines = [
    '# 작업 인수인계',
    '브랜치 ' + branch,
    '기준 main ' + main,
    '확인 커밋 ' + head,
    '',
    '## 작업과 PR',
    '## 확정 범위·근거·화면 ID와 미확정 사항',
    '## 담당 파일·공통 영향·API·SQL·의존 순서',
    '## 성공·실패·미실행과 이유·재현 경로',
    '## 잔여 위험과 복구 방법',
    '## 다음 작업과 검토자',
  ]
  if (!existsSync(handoff)) writeFileSync(handoff, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 })
  console.log('작업 폴더 전용 인수인계', handoff)
}
const commands = {
  agent() {
    agent()
    run('--test', 'tests/product/agent-instructions.test.mjs')
  },
  scope() {
    plan()
    pulls()
  },
  db,
  api,
  policy,
  qa,
  integration,
  handoff: init,
  verify() {
    integration()
    for (const name of tasks) task(name)
  },
}
try {
  assert.ok(Object.hasOwn(commands, command), '검사 이름을 확인하세요.')
  commands[command]()
  console.log('PASS', command)
} catch (e) {
  console.error('검사 중단 ·', e.message)
  process.exitCode = 1
}
