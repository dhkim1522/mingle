// Runs after every merge (merge-checked.mjs). Silent unless the required checks have become slow.
// One slow run is often a busy runner, so the limit applies to the middle of the last five.
export const limitMinutes = 15
const sample = 5
// A run without product changes ends in seconds and says nothing about the speed.
const fullMinutes = 3

const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 60000
const middle = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const round = (value) => Math.round(value * 10) / 10

export function ciTime(api) {
  // A rerun would also count the hours before someone started it again.
  const runs = api('actions/workflows/product.yml/runs?event=pull_request&status=success&per_page=50')
    .workflow_runs.filter(
      (run) => run.run_attempt === 1 && minutes(run.created_at, run.updated_at) >= fullMinutes,
    )
    .slice(0, sample)
  if (runs.length < sample) return null
  const total = middle(runs.map((run) => minutes(run.created_at, run.updated_at)))
  if (total <= limitMinutes) return { slow: false, total: round(total) }

  const jobs = new Map()
  const waits = []
  for (const run of runs) {
    const done = api('actions/runs/' + run.id + '/jobs?per_page=100').jobs.filter(
      (job) => job.conclusion === 'success',
    )
    for (const job of done) {
      if (!jobs.has(job.name)) jobs.set(job.name, [])
      jobs.get(job.name).push(minutes(job.started_at, job.completed_at))
    }
    // The first job waits for a runner only, never for another job.
    waits.push(Math.min(...done.map((job) => minutes(run.created_at, job.started_at))))
  }
  return {
    slow: true,
    total: round(total),
    wait: round(middle(waits)),
    jobs: [...jobs]
      .map(([name, times]) => [name, round(middle(times))])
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
    '분을 넘었습니다. 시작 대기 ' +
    time.wait +
    '분, 오래 걸린 작업 ' +
    time.jobs.map(([name, spent]) => name + ' ' + spent + '분').join(', ') +
    '. .agents/skills/mingle-infra/SKILL.md의 ‘CI가 느려졌을 때’를 따라 사용자에게 개선안을 제안하세요.'
  )
}

if (import.meta.main) {
  // merge-checked.mjs imports this file, so awaiting it here would never finish.
  import('./merge-checked.mjs').then(({ api }) => console.log(ciNote(ciTime(api))))
}
