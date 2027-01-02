import assert from 'node:assert/strict'
import test from 'node:test'
import { ciNote, ciTime, limitMinutes } from '../../scripts/ci-time.mjs'

const at = (minute) => new Date(Date.UTC(2027, 0, 1) + minute * 60000).toISOString()
const job = (name, created, started, completed, conclusion = 'success') => ({
  name,
  conclusion,
  created_at: at(created),
  started_at: at(started),
  completed_at: at(completed),
})
const full = [job('scope', 0, 0, 0.2), job('product (first)', 0.2, 0.3, 11.3)]
const run = (spent, jobs = full, run_attempt = 1) => ({ spent, jobs, run_attempt })
const times = (count, ...args) => Array.from({ length: count }, () => run(...args))

function github(runs) {
  return (path) => {
    const id = path.match(/runs\/(\d+)\/jobs/)?.[1]
    if (id) return { jobs: runs[id].jobs }
    return {
      workflow_runs: runs.map(({ spent, run_attempt }, id) => ({
        id,
        run_attempt,
        created_at: at(0),
        updated_at: at(spent),
      })),
    }
  }
}

test('a few slow runs do not count as slow', () => {
  assert.deepEqual(ciTime(github([...times(4, 40), ...times(6, 12)])), { slow: false, total: 12 })
})

test('reruns and runs without product checks are left out, even when a busy runner made them long', () => {
  const short = [job('scope', 0, 5, 5.2), job('product (first)', 5.2, 6, 6.5)]
  const others = [...times(6, 7, short), ...times(6, 300, full, 2)]
  assert.equal(ciTime(github([...others, ...times(9, 30)])), null)
  assert.match(ciNote(null), /부족/)
  assert.equal(ciTime(github([...others, ...times(10, 30)])).total, 30)
})

test('a slow result names the wait of a later job and the longest jobs', () => {
  const spent = limitMinutes + 3
  // The first job starts at once. Only the one after it waits for a runner.
  const jobs = [
    job('scope', 0, 0, 0.2),
    job('product (first)', 0.2, 5.2, 16.2),
    job('design', 0, 0, 0, 'skipped'),
  ]
  const time = ciTime(github(times(10, spent, jobs)))
  assert.deepEqual(time, {
    slow: true,
    total: spent,
    wait: 5,
    jobs: [
      ['product (first)', 11],
      ['scope', 0.2],
    ],
  })
  assert.match(ciNote(time), /러너 대기 5분, 오래 걸린 작업 product \(first\) 11분/)
})
