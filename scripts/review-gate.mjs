import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// A review is valid only for the exact commit it read. Records stay in the
// local Git directory, so they are never committed or shared by accident.
const fields = ['검토자', '판정', '검사', '발견']
const sql = /^apps\/server\/sql\/(\d{3})-[a-z0-9-]+\.sql$/

export function needsReview(command) {
  // Quoted text such as a PR body or commit message is not a command.
  return String(command)
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, 'x')
    .split(/&&|\|\||[;|\n()]/)
    .some((part) => {
      const words = part.trim().split(/\s+/)
      while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0] ?? '')) words.shift()
      if (words.shift() !== 'gh') return false
      while (/^(-R|--repo)$/.test(words[0] ?? '')) words.splice(0, 2)
      if (words[0]?.startsWith('--repo=')) words.shift()
      if (words[0] !== 'pr') return false
      if (words[1] === 'ready') return !words.includes('--undo')
      return ['create', 'new'].includes(words[1]) && !words.some((w) => w === '--draft' || w === '-d')
    })
}

export function checkReview(text, head) {
  const lines = String(text).replaceAll('\r\n', '\n').split('\n')
  assert.ok(lines.includes('커밋 ' + head), '최신 커밋에 대한 검토 기록이 아닙니다.')
  for (const field of fields)
    assert.ok(
      lines.some((line) => line.startsWith(field + ': ') && line.length > field.length + 2),
      '검토 기록 항목 누락 · ' + field,
    )
  assert.ok(lines.includes('판정: 통과'), '독립 리뷰가 통과하지 않았습니다. 보완 후 다시 검토하세요.')
}

// Numbers that open PRs also add. Whichever merges later must renumber.
export function sqlConflicts(mine, others) {
  const numbers = new Set(mine.map((p) => sql.exec(p)?.[1]).filter(Boolean))
  return others.flatMap(({ number, files }) =>
    files
      .map((p) => sql.exec(p)?.[1])
      .filter((n) => n && numbers.has(n))
      .map((n) => ({ sql: n, pr: number })),
  )
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()

export function openSqlConflicts(paths) {
  const added = paths.filter((p) => sql.test(p))
  if (!added.length) return []
  let prs
  try {
    const branch = git('branch', '--show-current')
    prs = JSON.parse(
      execFileSync(
        'gh',
        ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,headRefName,files'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      ),
    )
      .filter((pr) => pr.headRefName !== branch)
      .map((pr) => ({ number: pr.number, files: pr.files.map((f) => f.path) }))
  } catch {
    console.warn('다른 PR의 SQL 번호 미확인 · GitHub 연결을 확인하세요.')
    return []
  }
  const conflicts = sqlConflicts(added, prs)
  for (const { sql: n, pr } of conflicts)
    console.warn(
      'SQL 번호 ' + n + '을 열린 PR #' + pr + '도 사용합니다. 병합 순서를 정하고 나중 PR의 번호를 바꾸세요.',
    )
  return conflicts
}

function record(head) {
  return git('rev-parse', '--path-format=absolute', '--git-path', 'mingle-review/' + head + '.md')
}

function clean() {
  assert.ok(
    !git('status', '--porcelain', '--untracked-files=no'),
    '커밋하지 않은 변경이 있습니다. 커밋한 뒤 검토하세요.',
  )
}

function check() {
  clean()
  const head = git('rev-parse', 'HEAD')
  const file = record(head)
  assert.ok(
    existsSync(file),
    '최신 커밋 ' +
      head.slice(0, 10) +
      '의 독립 리뷰 기록이 없습니다. .agents/skills/mingle-qa/SKILL.md#pr-전-독립-리뷰',
  )
  checkReview(readFileSync(file, 'utf8'), head)
  const base = git('merge-base', 'origin/main', 'HEAD')
  execFileSync('git', ['diff', '--check', base, 'HEAD'], { stdio: 'inherit' })
  const paths = git('diff', '--name-only', '--no-renames', base, 'HEAD').split('\n').filter(Boolean)
  openSqlConflicts(paths)
  if (paths.some((p) => sql.test(p) || p === 'infra/upgrades.json'))
    execFileSync(process.execPath, [fileURLToPath(new URL('./quality.mjs', import.meta.url)), 'db'], {
      stdio: 'inherit',
    })
  console.log('독립 리뷰 확인 · ' + head.slice(0, 10))
}

function save(source) {
  assert.ok(source && existsSync(source), 'review-gate.mjs record <검토 결과 파일>')
  clean()
  const head = git('rev-parse', 'HEAD')
  const text = '커밋 ' + head + '\n' + readFileSync(source, 'utf8').replaceAll('\r\n', '\n')
  for (const field of fields)
    assert.ok(new RegExp('^' + field + ': \\S', 'm').test(text), '검토 기록 항목 누락 · ' + field)
  const file = record(head)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text, { mode: 0o600 })
  console.log('검토 기록 · ' + head.slice(0, 10) + ' · ' + /^판정: (.+)$/m.exec(text)[1])
}

// Claude Code PreToolUse hook: exit 2 blocks the command and shows the reason.
function hook() {
  let command
  try {
    command = JSON.parse(readFileSync(0, 'utf8')).tool_input?.command
  } catch {
    return
  }
  if (!command || !needsReview(command)) return
  try {
    check()
  } catch (e) {
    console.error('PR 공유 전 독립 리뷰가 필요합니다 · ' + (e.message || e))
    process.exitCode = 2
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [command, arg] = process.argv.slice(2)
  try {
    if (command === 'hook') hook()
    else if (command === 'check') check()
    else if (command === 'record') save(arg)
    else throw Error('review-gate.mjs record <파일> | check | hook')
  } catch (e) {
    console.error('검사 중단 · ' + e.message)
    process.exitCode = 1
  }
}
