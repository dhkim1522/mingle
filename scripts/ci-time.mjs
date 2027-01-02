// Runs after every merge (merge-checked.mjs). Asks for a proposal only when the required checks have become slow.
// One slow run is often a busy runner, so the limit applies to the middle of the last nine.
// An odd number has one middle.
export const limitMinutes = 15
const sample = 9
// Without product changes every job ends in seconds and says nothing about the speed.
const fullMinutes = 3

const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000
const middle = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const round = (value) => Math.round(value * 10) / 10

export function ciTime(api) {
  const recent = api('actions/workflows/product.yml/runs?event=pull_request&status=success&per_page=50')
  const runs = []
  for (const run of recent.workflow_runs) {
    if (runs.length === sample) break
    // A rerun would also count the hours before someone started it again.
    if (run.run_attempt !== 1) continue
    const jobs = api('actions/runs/' + run.id + '/jobs?per_page=100')
      .jobs.filter((job) => job.conclusion === 'success')
      .map((job) => ({
        name: job.name,
        // From when the job could start, so waiting for an earlier job is not waiting for a runner.
        wait: minutes(job.created_at, job.started_at),
        spent: minutes(job.started_at, job.completed_at),
      }))
    // Judged by the work, not the whole run: a busy runner makes a short run long.
    if (jobs.some((job) => job.spent >= fullMinutes))
      runs.push({ total: minutes(run.created_at, run.updated_at), jobs })
  }
  if (runs.length < sample) return null
  const total = middle(runs.map((run) => run.total))
  if (total <= limitMinutes) return { slow: false, total: round(total) }

  const spent = Map.groupBy(
    runs.flatMap((run) => run.jobs),
    (job) => job.name,
  )
  return {
    slow: true,
    total: round(total),
    wait: round(middle(runs.map((run) => Math.max(...run.jobs.map((job) => job.wait))))),
    jobs: [...spent]
      .map(([name, jobs]) => [name, round(middle(jobs.map((job) => job.spent)))])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3),
  }
}

export function ciNote(time) {
  if (!time) return 'CI 시간 · 비교할 실행이 부족합니다.'
  if (!time.slow) return 'CI 시간 · 보통 ' + time.total + '분 (기준 ' + limitMinutes + '분)'
  return (
    'CI가 느려졌습니다 · 최근 ' +
    sample +
    '번의 보통 시간이 ' +
    time.total +
    '분으로 기준 ' +
    limitMinutes +
    '분을 넘었습니다. 가장 오래 기다린 작업의 러너 대기 ' +
    time.wait +
    '분, 오래 걸린 작업 ' +
    time.jobs.map(([name, spent]) => name + ' ' + spent + '분').join(', ') +
    '. .agents/skills/mingle-infra/SKILL.md의 ‘CI가 느려졌을 때’를 따라 사용자에게 개선안을 제안하세요.'
  )
}

if (import.meta.main) {
  const { api } = await import('./merge-checked.mjs')
  console.log(ciNote(ciTime(api)))
}
