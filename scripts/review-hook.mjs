import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Claude Code PostToolUse hook (runs only after a successful command). It never blocks:
// after a PR is opened or updated it tells the agent to run the review in
// .agents/skills/mingle-review/SKILL.md.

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

export const marker = '<!-- mingle-review -->'

// True when a review comment already covers this exact commit.
export function reviewed(comments, sha) {
  return comments.some((c) => {
    const body = String(c.body ?? '')
    return body.startsWith(marker) && new RegExp('커밋 ' + sha.slice(0, 7)).test(body)
  })
}

export function reviewNote(pr) {
  return (
    'PR #' +
    pr.number +
    '의 최신 커밋 ' +
    pr.headRefOid.slice(0, 7) +
    '이 아직 리뷰되지 않았습니다. 작업자가 요청하지 않아도 .agents/skills/mingle-review/SKILL.md 절차대로 ' +
    'mingle-reviewer 서브에이전트(다른 도구는 새 세션)에 브랜치·PR 번호·확정 범위만 전달해 리뷰를 실행하고, ' +
    '돌아온 지적을 번호마다 반영·반영 안 함·작업자에게 질문으로 처리한 뒤 리뷰 코멘트에 답글을 다세요.'
  )
}

function openPull(cwd) {
  const run = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20000,
      shell: process.platform === 'win32',
    }).trim()
  const branch = run('git', ['branch', '--show-current'])
  const pr = JSON.parse(
    run('gh', [
      'pr',
      'view',
      branch,
      '--repo',
      'dhkim1522/mingle',
      '--json',
      'number,state,isDraft,headRefOid,comments',
    ]),
  )
  if (pr.state !== 'OPEN' || pr.isDraft) return null
  // GitHub may still report the previous head right after a push: judge the local commit.
  return { ...pr, headRefOid: run('git', ['rev-parse', 'HEAD']) }
}

function hook() {
  let input
  try {
    input = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    return
  }
  if (!reviewTrigger(input.tool_input?.command ?? '')) return
  let pr
  try {
    pr = openPull(input.cwd || process.cwd())
  } catch {
    return // No PR for this branch or GitHub is unreachable: nothing to review.
  }
  if (!pr || reviewed(pr.comments ?? [], pr.headRefOid)) return
  console.log(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: reviewNote(pr) },
    }),
  )
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]) &&
  process.argv[2] === 'hook'
)
  hook()
