import assert from 'node:assert/strict'
import test from 'node:test'
import { ciNote, ciTime, limitMinutes } from '../../scripts/ci-time.mjs'

const at = (minute) => new Date(Date.UTC(2027, 0, 1) + minute * 60000).toISOString()
const run = (id, spent, run_attempt = 1) => ({ id, run_attempt, created_at: at(0), updated_at: at(spent) })

function github(runs, jobs = []) {
  const calls = []
  const api = (path) => {
    calls.push(path)
    return path.includes('/jobs') ? { jobs } : { workflow_runs: runs }
  }
  return { api, calls }
}

test('a usual time within the limit takes one request, even after one slow run', () => {
  const { api, calls } = github([run(1, 40), run(2, 12), run(3, 12), run(4, 11), run(5, 12)])
  assert.deepEqual(ciTime(api), { slow: false, total: 12 })
  assert.equal(calls.length, 1)
})

test('runs without product checks and reruns are left out', () => {
  const few = [run(1, 0.2), run(2, 300, 2), run(3, 30), run(4, 30), run(5, 30), run(6, 30)]
  assert.equal(ciTime(github(few).api), null)
  assert.match(ciNote(null), /부족/)
  assert.equal(ciTime(github([...few, run(7, 30)]).api).slow, true)
})

test('a slow result names the wait and the longest jobs', () => {
  const spent = limitMinutes + 3
  const jobs = [
    { name: 'scope', conclusion: 'success', started_at: at(4), completed_at: at(4.2) },
    { name: 'product (first)', conclusion: 'success', started_at: at(5), completed_at: at(16) },
    { name: 'design', conclusion: 'skipped', started_at: at(0), completed_at: at(0) },
  ]
  const time = ciTime(
    github(
      [1, 2, 3, 4, 5].map((id) => run(id, spent)),
      jobs,
    ).api,
  )
  assert.deepEqual(time, {
    slow: true,
    total: spent,
    wait: 4,
    jobs: [
      ['product (first)', 11],
      ['scope', 0.2],
    ],
  })
  assert.match(ciNote(time), /시작 대기 4분, 오래 걸린 작업 product \(first\) 11분/)
})
