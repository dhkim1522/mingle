import { execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const repo = 'dhkim1522/mingle'
const required = ['design', 'product', 'visual', 'rendering']
const link = ({ number, title, url }) => `[#${number} ${title}](${url})`
const openTasks = (body) => [...(body ?? '').matchAll(/^\s*[-*] \[ \] (.+?)\s*$/gm)].map(([, text]) => text)
const refs = (text) => [...text.matchAll(/#(\d+)/g)].map(([, id]) => Number(id))
const before = (body) => refs((body ?? '').match(/^선행:.*$/m)?.[0] ?? '')

// Only explicit deadlines count: "12월 안에" or "2026-12-28까지".
function deadline(text, today) {
  const [, date] = text.match(/(\d{4}-\d{2}-\d{2})까지/) ?? []
  if (date) return date
  const [, month] = text.match(/(\d{1,2})월 안에/) ?? []
  if (!month) return
  // A month more than half a year behind belongs to next year, and the reverse.
  const gap = Number(month) - Number(today.slice(5, 7))
  const year = Number(today.slice(0, 4)) + (gap < -6 ? 1 : gap > 6 ? -1 : 0)
  return new Date(Date.UTC(year, Number(month), 0)).toISOString().slice(0, 10)
}

function prState(pr) {
  const latest = new Map()
  for (const check of pr.statusCheckRollup ?? []) {
    const old = latest.get(check.name)
    if (!old || (check.startedAt ?? '') >= (old.startedAt ?? '')) latest.set(check.name, check)
  }
  const results = required.map((name) => latest.get(name)?.conclusion || 'PENDING')
  if (pr.mergeStateStatus === 'DIRTY') return [0, '충돌 해결 필요']
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return [0, '변경 요청 반영 필요']
  if (results.some((r) => !['SUCCESS', 'PENDING', 'CANCELLED'].includes(r))) return [0, '검사 실패']
  if (results.includes('CANCELLED')) return [0, '검사 다시 실행 필요']
  if (pr.isDraft) return [2, '초안']
  const waiting = [
    pr.mergeStateStatus === 'BEHIND' && 'main 반영 필요',
    results.includes('PENDING') && '검사 중',
    pr.reviewDecision !== 'APPROVED' && '승인 대기',
  ].filter(Boolean)
  if (pr.reviewDecision === 'APPROVED') return [1, ['승인됨', ...waiting].join(', ')]
  return [3, waiting.join(', ')]
}

export function todo({ login, milestones, issues, prs, merged, today }) {
  const dated = milestones
    .filter((m) => m.due_on)
    .map((m) => ({ title: m.title, due: m.due_on.slice(0, 10) }))
  dated.sort((a, b) => a.due.localeCompare(b.due))
  const current = dated.find((m) => m.due >= today) ?? dated.at(-1)
  if (!current) return '마감일이 있는 마일스톤이 없습니다.'
  const due = new Map(dated.map((m) => [m.title, m.due]))
  const open = new Map(issues.map((i) => [i.number, i]))

  // Issues without a milestone can come from anyone, so they never change the order.
  const waiters = new Map()
  const end = (id) => due.get(open.get(id)?.milestone?.title) ?? '9999'
  for (const issue of issues.filter((i) => i.milestone)) {
    // A task may also name later follow-up work, which is not a prerequisite.
    const named = openTasks(issue.body)
      .flatMap(refs)
      .filter((id) => end(id) <= end(issue.number) && end(id) < '9999')
    for (const id of new Set([...before(issue.body), ...named]))
      if (id !== issue.number) waiters.set(id, [...(waiters.get(id) ?? []), issue.number])
  }
  const blocked = (issue) => before(issue.body).filter((id) => open.has(id))
  // Issues waiting on a waiting issue count too: the domain holds up everything after the server.
  const chain = (id) => {
    const seen = new Set([id])
    for (const from of seen) for (const next of waiters.get(from) ?? []) seen.add(next)
    return seen.size - 1
  }

  const own = prs.filter((pr) => pr.author.login === login)
  const relation = (pr) => (pr.body ?? '').match(/^- 관련 이슈:.*$/m)?.[0] ?? ''
  const active = new Map()
  for (const pr of own)
    for (const id of refs(relation(pr).split('·')[0]))
      active.set(id, Math.min(active.get(id) ?? 9, prState(pr)[0]))

  const rows = []
  for (const issue of issues) {
    const end = due.get(issue.milestone?.title)
    if (!end || !issue.assignees.some((a) => a.login === login)) continue
    const tasks = openTasks(issue.body)
    const soon = tasks
      .map((text) => ({ text, date: deadline(text, today) }))
      .filter((t) => t.date && t.date <= current.due)
      .sort((a, b) => a.date.localeCompare(b.date))[0]
    const wait = blocked(issue)
    const count = chain(issue.number)
    const group =
      end < today ? 0 : active.has(issue.number) ? 1 : end === current.due ? (count ? 2 : 3) : soon ? 4 : 9
    if (group === 9) continue
    const late = wait.length > 0 && !soon
    rows.push({ issue, tasks, soon, wait, count, group, late, end })
  }
  rows.sort(
    (a, b) =>
      a.late - b.late ||
      a.group - b.group ||
      (active.get(a.issue.number) ?? 9) - (active.get(b.issue.number) ?? 9) ||
      (a.soon?.date ?? '9').localeCompare(b.soon?.date ?? '9') ||
      b.count - a.count ||
      a.issue.number - b.issue.number,
  )

  const left = Math.round((Date.parse(current.due) - Date.parse(today)) / 864e5)
  const mine = rows.filter((r) => r.end <= current.due).length
  const out = [
    `**${current.title}** · ${current.due} 마감(${left < 0 ? `${-left}일 지남` : `${left}일 남음`}) · 내 이슈 ${mine}개`,
  ]
  if (rows.length) out.push('')
  for (const [i, row] of rows.slice(0, 5).entries()) {
    const notes = [
      row.end < today && '마감 지남',
      row.group === 4 && `${row.issue.milestone.title}이지만 미리 시작`,
      row.late && `${row.wait.map((id) => '#' + id).join(', ')} 완료 후 시작`,
      !row.late && row.count > 0 && `뒤에 ${row.count}개 대기`,
    ].filter(Boolean)
    const next = row.soon?.text ?? row.tasks[0] ?? '완료 기준 확인'
    out.push(`${i + 1}. ${link(row.issue)}: ${next}${notes.length ? ` (${notes.join(', ')})` : ''}`)
  }
  if (rows.length > 5)
    out.push(
      '',
      `그다음: ${rows
        .slice(5)
        .map((r) => `[#${r.issue.number}](${r.issue.url})`)
        .join(', ')}`,
    )

  const line = (pr) => `- ${link(pr)}: ${prState(pr)[1] || '병합 가능'}`
  const byState = (a, b) => prState(a)[0] - prState(b)[0] || a.number - b.number
  if (own.length) out.push('', '**내 PR**', ...own.sort(byState).map(line))
  // The repository owner approves and merges collaborators' pull requests.
  const review = prs.filter((pr) => pr.author.login !== login && !pr.isDraft)
  if (login === repo.split('/')[0] && review.length)
    out.push(
      '',
      '**승인·병합할 PR**',
      ...review.sort(byState).map((pr) => line(pr).replace(/(, |: )승인 대기$/, '')),
    )

  const orphan = issues.filter((i) => i.milestone?.title === current.title && !i.assignees.length)
  if (orphan.length) out.push('', `담당자 없음: ${orphan.map(link).join(', ')}`)
  const missed = new Set()
  for (const pr of merged.filter((p) => p.author.login === login)) {
    const [head, done = ''] = relation(pr).split('이번에 끝낸 할 일:')
    if (/^\s*없음/.test(done)) continue
    for (const id of refs(head))
      for (const text of openTasks(open.get(id)?.body))
        if (done.includes(text)) missed.add(`#${id} ‘${text}’(PR #${pr.number})`)
  }
  if (missed.size) out.push('', `이슈에 체크가 빠진 일: ${[...missed].join(', ')}`)
  return out.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = promisify(execFile)
  const gh = async (...args) =>
    JSON.parse((await run('gh', args, { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 })).stdout)
  const list = (kind, state, limit, fields) =>
    gh(kind, 'list', '--repo', repo, '--state', state, '--limit', String(limit), '--json', fields)
  try {
    const [user, milestones, issues, prs, merged] = await Promise.all([
      gh('api', process.argv[2] ? 'users/' + encodeURIComponent(process.argv[2]) : 'user'),
      gh('api', `repos/${repo}/milestones?per_page=100`),
      list('issue', 'open', 200, 'number,title,milestone,assignees,body,url'),
      list(
        'pr',
        'open',
        50,
        'number,title,author,body,isDraft,reviewDecision,mergeStateStatus,statusCheckRollup,url',
      ),
      list('pr', 'merged', 30, 'number,author,body'),
    ])
    const today = new Date().toLocaleDateString('sv-SE', {
      timeZone: 'Asia/Seoul',
    })
    console.log(todo({ login: user.login, milestones, issues, prs, merged, today }))
  } catch (error) {
    console.error('할 일을 조회하지 못했습니다. ' + (error.stderr || error.message).trim())
    process.exitCode = 1
  }
}
