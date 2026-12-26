import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gh, link, list, prState, repo, run, seoulToday } from './todo.mjs'

const day = (date) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`
const left = (due, today) => {
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 864e5)
  return days < 0 ? `${-days}일 지남` : days ? `${days}일 남음` : '오늘'
}
const cell = (text) => text.replaceAll('|', '\\|')
const row = (...cells) => `| ${cells.join(' | ')} |`
const table = (head, rows) => [row(...head), row(...head.map(() => '---')), ...rows]
const short = (text) => {
  const plain = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s*\([^()]*\)$/, '')
  return plain.length > 40 ? plain.slice(0, 39).trimEnd() + '…' : plain
}

// Nested items only detail their parent, so they are not counted.
function tasks(issue) {
  const all = [...(issue.body ?? '').matchAll(/^[-*] \[([ xX])\] (.+?)\s*$/gm)]
  const rest =
    issue.state === 'CLOSED' ? [] : all.filter(([, mark]) => mark === ' ').map(([, , text]) => text)
  return { total: all.length, done: all.length - rest.length, rest }
}

function sum(issues) {
  const counts = issues.map(tasks)
  return {
    closed: issues.filter((i) => i.state === 'CLOSED').length,
    done: counts.reduce((n, c) => n + c.done, 0),
    total: counts.reduce((n, c) => n + c.total, 0),
  }
}

const states = {
  busy: '작업 중',
  shell: '작업 중',
  working: '작업 중',
  waiting: '**확인 기다림**',
  blocked: '**확인 기다림**',
  idle: '쉬는 중',
}

// `git status --porcelain` marks unmerged files with U, or with the same letter on both sides.
function changes(status) {
  const lines = status.split('\n').filter(Boolean)
  const conflicts = lines.filter((line) => /^(?:U.|.U|AA|DD)/.test(line)).length
  if (!lines.length) return '없음'
  return `${lines.length}개${conflicts ? ` (**충돌 ${conflicts}개**)` : ''}`
}

export function progress({ milestones, issues, prs, sessions, worktrees, current: self, today }) {
  const dated = milestones
    .map((m) => ({ title: m.title, due: m.due_on?.slice(0, 10) }))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
  const current = dated.find((m) => m.due >= today) ?? dated.findLast((m) => m.due)
  if (!current) return '마감일이 있는 마일스톤이 없습니다.'
  const inside = (title) => issues.filter((i) => i.milestone?.title === title)
  const linked = (id) =>
    prs.filter((pr) =>
      ((pr.body ?? '').match(/^- 관련 이슈:.*$/m)?.[0] ?? '')
        .split('·')[0]
        .match(/#\d+/g)
        ?.includes('#' + id),
    )

  const now = inside(current.title)
  const all = sum(now)
  const percent = all.total ? Math.floor((all.done / all.total) * 100) : 0
  const bar = '█'.repeat(Math.floor(percent / 10)).padEnd(10, '░')
  const out = [
    `## ${current.title} · ${day(current.due)} 마감(${left(current.due, today)})`,
    '',
    `\`${bar}\` **${percent}%** · 할 일 ${all.done}/${all.total} · 이슈 ${all.closed}/${now.length} 완료`,
  ]

  // Work already under way first, then untouched issues.
  const open = now
    .filter((i) => i.state === 'OPEN')
    .map((issue) => ({ issue, ...tasks(issue), prs: linked(issue.number) }))
    .sort(
      (a, b) =>
        Number(b.done > 0 || b.prs.length > 0) - Number(a.done > 0 || a.prs.length > 0) ||
        b.done / (b.total || 1) - a.done / (a.total || 1) ||
        a.issue.number - b.issue.number,
    )
  if (open.length)
    out.push(
      '',
      ...table(
        ['이슈', '담당', '진행', '남은 일'],
        open.map(({ issue, total, done, rest, prs }) =>
          row(
            cell(link(issue)),
            issue.assignees.map((a) => a.login).join(', ') || '없음',
            `${done}/${total}`,
            cell(
              (rest.length ? short(rest[0]) : '완료 기준 확인') +
                (rest.length > 1 ? ` 외 ${rest.length - 1}개` : '') +
                (prs.length ? ` · PR ${prs.map((pr) => '#' + pr.number).join(', ')}` : ''),
            ),
          ),
        ),
      ),
    )

  out.push('', '## 열린 PR', '')
  if (prs.length)
    out.push(
      ...table(
        ['PR', '작성', '상태'],
        [...prs]
          .sort((a, b) => a.number - b.number)
          .map((pr) => {
            const state = prState(pr, true)[1] || '병합 가능'
            const draft = pr.isDraft && state !== '초안' ? '초안, ' : ''
            return row(cell(link(pr)), pr.author.login, draft + state)
          }),
      ),
    )
  else out.push('없음')

  out.push('', '## 이 PC의 작업', '')
  const under = (path) => worktrees.some((tree) => (resolve(path) + sep).startsWith(resolve(tree.path) + sep))
  const here = sessions?.filter((s) => under(s.cwd))
  if (!here) out.push('작업 세션은 확인하지 못했습니다.')
  else if (!here.length) out.push('열린 작업 세션이 없습니다.')
  else
    out.push(
      ...table(
        ['세션', '상태'],
        here.map((s) => {
          const state = s.status ?? s.state
          return s.sessionId === self
            ? row(cell(s.name || '이름 없음') + ' (지금 대화)', '작업 중')
            : row(cell(s.name || '이름 없음'), states[state] ?? state ?? '알 수 없음')
        }),
      ),
    )
  out.push(
    '',
    ...table(
      ['브랜치', '커밋 전 변경', 'PR'],
      worktrees.map((tree) => {
        const pr = prs.find((p) => p.headRefName === tree.branch)
        return row(
          cell(tree.branch || '브랜치 없음'),
          tree.status === undefined ? '확인 못 함' : changes(tree.status),
          pr ? '#' + pr.number : '없음',
        )
      }),
    ),
  )

  const others = dated
    .filter((m) => m !== current)
    .map((m) => ({ ...m, issues: inside(m.title) }))
    .filter((m) => m.issues.some((i) => i.state === 'OPEN'))
  if (others.length)
    out.push(
      '',
      '## 다른 마일스톤',
      '',
      ...table(
        ['마일스톤', '마감', '이슈', '할 일'],
        others.map((m) => {
          const { closed, done, total } = sum(m.issues)
          const due = m.due ? `${day(m.due)}${m.due < today ? ` (**${left(m.due, today)}**)` : ''}` : '미정'
          return row(cell(m.title), due, `${closed}/${m.issues.length}`, `${done}/${total}`)
        }),
      ),
    )
  return out.join('\n')
}

async function readWorktrees() {
  const text = (await run('git', ['worktree', 'list', '--porcelain'])).stdout
  const trees = text
    .split(/\r?\n\r?\n/)
    .filter((block) => block.trim() && !/^(?:bare|prunable)/m.test(block))
    .map((block) => ({
      path: block.match(/^worktree (.+)$/m)[1],
      branch: block.match(/^branch refs\/heads\/(.+)$/m)?.[1],
    }))
  return Promise.all(
    trees.map(async (tree) => {
      const status = await run('git', ['--no-optional-locks', '-C', tree.path, 'status', '--porcelain']).then(
        (r) => r.stdout,
        () => undefined,
      )
      return { ...tree, status }
    }),
  )
}

// Other tools may run this script, so a missing `claude` command only hides the session list.
const readSessions = () =>
  run('claude', ['agents', '--json'], { timeout: 20_000 }).then(
    (r) => JSON.parse(r.stdout),
    () => undefined,
  )

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [milestones, issues, prs, sessions, worktrees] = await Promise.all([
      gh('api', `repos/${repo}/milestones?state=all&per_page=100`),
      list('issue', 'all', 1000, 'number,title,state,milestone,assignees,body,url'),
      list(
        'pr',
        'open',
        50,
        'number,title,author,body,isDraft,reviewDecision,mergeStateStatus,statusCheckRollup,headRefName,url',
      ),
      readSessions(),
      readWorktrees(),
    ])
    const current = process.env.CLAUDE_CODE_SESSION_ID
    console.log(progress({ milestones, issues, prs, sessions, worktrees, current, today: seoulToday() }))
  } catch (error) {
    console.error('진행 현황을 조회하지 못했습니다. ' + (error.stderr || error.message).trim())
    process.exitCode = 1
  }
}
