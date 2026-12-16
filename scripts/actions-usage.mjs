import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { api } from './merge-checked.mjs'

const dayMs = 86400000
const kst = 9 * 3600000
export function previousDay(now = Date.now()) {
  return new Date(now + kst - dayMs).toISOString().slice(0, 10)
}

function pages(request, path, field) {
  const items = []
  for (let page = 1; ; page++) {
    const response = request(path + '&per_page=100&page=' + page)
    const batch = response[field]
    assert.ok(Number.isSafeInteger(response.total_count) && Array.isArray(batch))
    if (field === 'workflow_runs') assert.ok(response.total_count <= 1000, '일일 실행 조회 한도 1,000건 초과')
    items.push(...batch)
    if (items.length === response.total_count) {
      assert.equal(new Set(items.map((item) => item.id)).size, items.length, '조회 중 실행 목록 변경')
      return items
    }
    assert.ok(batch.length && items.length < response.total_count, '실행 목록이 불완전합니다.')
  }
}

export function usage(day, request) {
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/)
  const start = Date.parse(day + 'T00:00:00+09:00')
  assert.ok(Number.isFinite(start) && previousDay(start + dayMs) === day, '날짜를 확인하세요.')
  const stamp = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const period = stamp(start) + '..' + stamp(start + dayMs - 1000)
  const runs = pages(request, 'actions/runs?created=' + period, 'workflow_runs')
  const rows = new Map()
  let pending = 0
  for (const run of runs) {
    if (run.conclusion === 'skipped') continue
    const jobs = pages(request, 'actions/runs/' + run.id + '/jobs?filter=all', 'jobs')
    for (const job of jobs) {
      if (job.conclusion === 'skipped') continue
      if (job.status !== 'completed') {
        pending++
        continue
      }
      if (!job.steps?.length) continue
      const seconds = (Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000
      assert.ok(Number.isFinite(seconds) && seconds >= 0, '러너 실행 시각 확인 필요')
      const key = run.path
        .split('/')
        .at(-1)
        .replace(/[^a-zA-Z0-9._-]/g, '_')
      if (!rows.has(key)) rows.set(key, { count: 0, minutes: 0, retries: 0, cancelled: 0 })
      const row = rows.get(key)
      const minutes = Math.ceil(seconds / 60)
      row.count++
      row.minutes += minutes
      if (job.run_attempt > 1) row.retries += minutes
      if (job.conclusion === 'cancelled') row.cancelled += minutes
    }
  }
  const total = [...rows.values()].reduce((sum, row) => sum + row.minutes, 0)
  const report = [
    '## 밍글 Actions 사용량 · ' + day + ' (한국 시간)',
    '',
    '**작업별 올림 합계 ' +
      total +
      '분** · 워크플로 실행 ' +
      runs.length +
      '건 · 진행 또는 대기 중인 작업 ' +
      pending +
      '건',
    '',
    '| 워크플로 | 실행한 작업 | 합계(분) | 재실행(분) | 취소(분) |',
    '| --- | ---: | ---: | ---: | ---: |',
  ]
  for (const [name, row] of [...rows].sort((a, b) => b[1].minutes - a[1].minutes)) {
    report.push('| ' + [name, row.count, row.minutes, row.retries, row.cancelled].join(' | ') + ' |')
  }
  report.push(
    '',
    '워크플로 생성일 기준으로 조회 시점까지 종료된 작업을 합산했습니다. 재실행과 취소는 합계에 포함됩니다. 공개 저장소의 표준 러너 사용량이며 실제 청구액은 별도입니다.',
  )
  return report.join('\n') + '\n'
}

if (import.meta.main) {
  const report = usage(process.argv[2] || previousDay(), api)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report)
  console.log(report)
}
