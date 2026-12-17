import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// A review is valid only for the exact commit it read. Records stay in the
// local Git directory, so they are never committed or shared by accident.
const fields = ['검토자', '판정', '검사', '발견']
const sql = /^apps\/server\/sql\/\d{3}-[^/]+\.sql$/

// Heredoc bodies (cat > file <<'EOF' ... EOF) are data such as review notes or commit messages.
function dropHeredocs(text) {
  const kept = []
  let end = null
  for (const line of text.split('\n')) {
    if (end !== null) {
      if (line.trim() === end) end = null
      continue
    }
    kept.push(line)
    end = /(?<!<)<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/.exec(line)?.[2] ?? null
  }
  return kept.join('\n')
}

// 'share' when a command opens a PR for review, 'push' when it pushes commits
// that may update one. Quoted text such as a PR body or commit message is not a command.
export function reviewTrigger(command) {
  let found = null
  for (const part of dropHeredocs(String(command).replaceAll('\r\n', '\n'))
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, 'x')
    .split(/&&|\|\||[;|\n()]/)) {
    const words = part.trim().split(/\s+/)
    while (/^([A-Za-z_][A-Za-z0-9_]*=|&$|env$|command$|time$|sudo$)/.test(words[0] ?? '')) words.shift()
    const tool = words
      .shift()
      ?.split(/[\\/]/)
      .pop()
      .replace(/\.exe$/i, '')
    if (tool === 'git') {
      while (/^(-C|-c)$/.test(words[0] ?? '')) words.splice(0, 2)
      while (words[0]?.startsWith('-')) words.shift()
      if (words[0] === 'push' && !words.some((w) => ['--dry-run', '-n', '--delete', '-d'].includes(w)))
        found ??= 'push'
      continue
    }
    if (tool !== 'gh') continue
    while (/^(-R|--repo)$/.test(words[0] ?? '')) words.splice(0, 2)
    if (words[0]?.startsWith('--repo=')) words.shift()
    if (words[0] !== 'pr') continue
    if (words[1] === 'ready' && !words.includes('--undo')) return 'share'
    if (['create', 'new'].includes(words[1]) && !words.some((w) => w === '--draft' || w === '-d'))
      return 'share'
  }
  return found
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

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const quality = (name) =>
  execFileSync(process.execPath, [fileURLToPath(new URL('./quality.mjs', import.meta.url)), name], {
    stdio: 'inherit',
  })

// A push needs a review only when it updates a PR that is already open for review.
function openForReview() {
  try {
    const pr = JSON.parse(
      execFileSync(
        'gh',
        [
          'pr',
          'view',
          git('branch', '--show-current'),
          '--repo',
          'dhkim1522/mingle',
          '--json',
          'state,isDraft',
        ],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 20000,
          shell: process.platform === 'win32',
        },
      ),
    )
    return pr.state === 'OPEN' && !pr.isDraft
  } catch {
    // No PR for this branch, or GitHub is unreachable: the push is not blocked.
    console.warn('검토 중인 PR 없음 또는 GitHub 확인 실패 · 이 푸시는 독립 리뷰 기록을 확인하지 않았습니다.')
    return false
  }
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
  if (git('status', '--porcelain', '--untracked-files=no'))
    console.warn('커밋하지 않은 변경은 공유되지 않습니다. 검토한 커밋만 확인합니다.')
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
  // scope also warns about SQL numbers and files that open PRs share (see integration:check).
  quality('scope')
  if (paths.some((p) => sql.test(p) || p === 'infra/upgrades.json')) quality('db')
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
  const trigger = command && reviewTrigger(command)
  if (!trigger || (trigger === 'push' && !openForReview())) return
  try {
    check()
  } catch (e) {
    const kind = trigger === 'push' ? '검토 중인 PR 브랜치 푸시' : 'PR 생성·검토 가능 전환'
    console.error(kind + ' 명령으로 판별해 독립 리뷰를 확인했습니다 · ' + (e.message || e))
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
