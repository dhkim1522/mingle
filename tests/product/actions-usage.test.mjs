import assert from 'node:assert/strict'
import test from 'node:test'
import { previousDay, usage } from '../../scripts/actions-usage.mjs'

const runs = 'actions/runs?created=2026-12-14T15:00:00Z..2026-12-15T14:59:59Z&per_page=100&page='
const jobs = 'actions/runs/1/jobs?filter=all&per_page=100&page='
const one = { id: 1, path: '.github/workflows/product.yml', conclusion: 'success' }
const job = {
  id: 10,
  steps: [{}],
  status: 'completed',
  conclusion: 'success',
  started_at: '2026-12-15T09:00:00Z',
  completed_at: '2026-12-15T09:01:01Z',
  run_attempt: 1,
}

test('한국 시간 자정과 월 경계를 지키며 유효한 날짜만 요청한다', () => {
  assert.equal(previousDay(Date.parse('2026-12-31T14:59:59Z')), '2026-12-30')
  assert.equal(previousDay(Date.parse('2026-12-31T15:00:00Z')), '2026-12-31')
  for (const day of ['2026-02-30', '2026-12-15&branch=main']) {
    assert.throws(() => usage(day, () => assert.fail('unexpected request')), /날짜|match/)
  }
})

test('전체 페이지를 읽고 작업별로 올림하며 재실행과 취소 시간은 한 번만 더한다', () => {
  const data = {
    [runs + 1]: { total_count: 2, workflow_runs: [one] },
    [runs + 2]: { total_count: 2, workflow_runs: [{ id: 2, conclusion: 'skipped' }] },
    [jobs + 1]: { total_count: 6, jobs: [job, { ...job, id: 11, conclusion: 'failure' }] },
    [jobs + 2]: {
      total_count: 6,
      jobs: [
        { ...job, id: 12, run_attempt: 2, conclusion: 'cancelled', completed_at: '2026-12-15T09:00:05Z' },
        { ...job, id: 13, status: 'in_progress', conclusion: null },
        { ...job, id: 14, conclusion: 'skipped' },
        { ...job, id: 15, steps: [], conclusion: 'failure' },
      ],
    },
  }
  const report = usage('2026-12-15', (path) => data[path])
  assert.match(report, /합계 5분/)
  assert.match(report, /진행 또는 대기 중인 작업 1건/)
  assert.ok(report.includes('| product.yml | 3 | 5 | 1 | 1 |'))
})

test('일일 조회 제한과 목록 누락을 0분으로 처리하지 않는다', () => {
  for (const total_count of [1001, 1]) {
    assert.throws(() => usage('2026-12-15', () => ({ total_count, workflow_runs: [] })), /한도|불완전/)
  }
  assert.match(
    usage('2026-12-15', () => ({ total_count: 0, workflow_runs: [] })),
    /합계 0분/,
  )
})
