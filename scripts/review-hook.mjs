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
  const text = dropHeredocs(String(command).replaceAll('\r\n', '\n'))
  let found = null
  // A shell started with -c (bash -c 'git push') runs its quoted argument as commands.
  for (const [, quoted] of text.matchAll(
    /(?:^|[;&|(\n])\s*(?:(?:sudo|env|command|time|[A-Za-z_]\w*=\S*)\s+)*(?:\S*[\\/])?(?:ba|z)?sh(?:\.exe)?(?:\s+--?[A-Za-z][\w-]*)*?\s+-[A-Za-z]*c[A-Za-z]*\s+("(?:\\.|[^"\\])*"|'[^']*')/g,
  )) {
    const inner = reviewTrigger(quoted.slice(1, -1))
    if (inner === 'share') return 'share'
    found ??= inner
  }
  for (const part of text.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, 'x').split(/&&|\|\||[;|\n()]/)) {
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
// A public repository lets anyone comment: count only reviews from people with repository access.
const trusted = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

function reviewOf(comment) {
  const body = String(comment.body ?? '')
  if (!body.startsWith(marker) || !trusted.has(comment.authorAssociation)) return null
  return /커밋 ([0-9a-f]{7,40})/.exec(body)?.[1] ?? null
}

// Short SHA of the most recent review, or null when the PR has not been reviewed.
export function lastReview(comments) {
  return comments.map(reviewOf).filter(Boolean).at(-1) ?? null
}

// True when a review comment already covers this exact commit.
export function reviewed(comments, sha) {
  return comments.some((c) => {
    const reviewedSha = reviewOf(c)
    return reviewedSha && sha.startsWith(reviewedSha)
  })
}

export function reviewNote(pr, last) {
  const head = pr.headRefOid.slice(0, 7)
  const scope = last
    ? '마지막으로 리뷰한 커밋 ' +
      last +
      ' 이후 바뀐 부분과 이전 지적의 반영 여부만 재리뷰하세요. 재리뷰를 두 번 했는데도 보완 필요면 멈추고 작업자에게 알리세요.'
    : '첫 리뷰이므로 PR 전체 변경을 리뷰하세요.'
  return (
    'PR #' +
    pr.number +
    '의 최신 커밋 ' +
    head +
    '이 아직 리뷰되지 않았습니다. 작업자가 요청하지 않아도 .agents/skills/mingle-review/SKILL.md 절차대로 ' +
    'mingle-reviewer 서브에이전트(다른 도구는 새 세션)에 브랜치·PR 번호·확정 범위만 전달해 리뷰를 실행하세요. ' +
    scope +
    ' 돌아온 지적은 번호마다 반영·반영 안 함·작업자에게 질문으로 처리한 뒤 리뷰 코멘트에 답글을 다세요.'
  )
}

function runner(cwd) {
  return (cmd, args, input) =>
    execFileSync(cmd, args, {
      cwd,
      input,
      encoding: 'utf8',
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
      timeout: 20000,
      maxBuffer: 64 * 1024 * 1024,
      shell: process.platform === 'win32',
    }).trim()
}

// Same PR changes (for example only main was merged in): the review still holds.
function samePatch(run, before, after) {
  const id = (sha) =>
    run(
      'git',
      ['patch-id', '--stable'],
      run('git', ['diff', run('git', ['merge-base', 'origin/main', sha]), sha]),
    )
  try {
    return id(before) === id(after)
  } catch {
    return false
  }
}

function openPull(run) {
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
  const run = runner(input.cwd || process.cwd())
  let pr
  try {
    pr = openPull(run)
  } catch {
    return // No PR for this branch or GitHub is unreachable: nothing to review.
  }
  const comments = pr?.comments ?? []
  if (!pr || reviewed(comments, pr.headRefOid)) return
  const last = lastReview(comments)
  if (last && samePatch(run, last, pr.headRefOid)) return
  console.log(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: reviewNote(pr, last) },
    }),
  )
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]) &&
  process.argv[2] === 'hook'
)
  hook()
