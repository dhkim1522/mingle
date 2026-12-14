import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const repo = 'dhkim1522/Mingle'
const policy = JSON.parse(readFileSync(new URL('../.github/main-checks.json', import.meta.url)))
const required = policy.rules.find((rule) => rule.type === 'required_status_checks').parameters
  .required_status_checks
const workflows = { design: 'design-system', product: 'product', visual: 'product' }
function api(path, ...args) {
  return JSON.parse(execFileSync('gh', ['api', 'repos/' + repo + '/' + path, ...args], { encoding: 'utf8' }))
}

export function check(args, api) {
  const merge = args.includes('--merge')
  const mode = merge ? '--merge' : '--check'
  const [number, ...extra] = args.filter((arg) => arg !== mode)
  assert.ok(
    args.length === (args.includes(mode) ? 2 : 1) && extra.length === 0,
    'node scripts/merge-checked.mjs <PR 번호> [--check | --merge]',
  )
  assert.match(number ?? '', /^[1-9]\d*$/, 'PR 번호를 입력하세요.')
  assert.deepEqual(
    required.map((rule) => rule.context).sort(),
    Object.keys(workflows).sort(),
    '필수 검사 목록을 확인하세요.',
  )
  const path = 'pulls/' + number
  const pr = api(path)
  assert.ok(
    pr.state === 'open' && !pr.draft && pr.base.ref === 'main' && pr.head.repo?.full_name === repo,
    '열려 있는 Mingle main 대상 PR만 지원합니다.',
  )
  const sha = pr.head.sha
  const checks = api('commits/' + sha + '/check-runs?filter=latest&per_page=100')
  assert.equal(checks.total_count, checks.check_runs.length, '검사 목록이 불완전합니다.')
  const runs = new Map()
  const jobsToVerify = []
  for (const { context, integration_id } of required) {
    const jobs = checks.check_runs.filter((c) => c.name === context && c.app?.id === integration_id)
    assert.equal(jobs.length, 1, context + ' 검사 결과가 없거나 중복됐습니다.')
    const [job] = jobs
    assert.ok(
      job.status === 'completed' && job.conclusion === 'success',
      context + ' 미통과 · ' + (job.status === 'completed' ? job.conclusion : job.status),
    )
    jobsToVerify.push([context, job])
  }
  for (const [context, job] of jobsToVerify) {
    const id = job.details_url.match(/\/actions\/runs\/(\d+)\/job\//)?.[1]
    assert.ok(id, 'Actions 실행을 확인할 수 없습니다.')
    if (!runs.has(id)) runs.set(id, api('actions/runs/' + id))
    const run = runs.get(id)
    assert.ok(
      run.head_sha === sha &&
        run.event === 'pull_request' &&
        run.pull_requests.some((p) => p.number === Number(number)) &&
        run.path === '.github/workflows/' + workflows[context] + '.yml' &&
        run.conclusion === 'success',
      context + ' 워크플로 또는 PR 커밋이 일치하지 않습니다.',
    )
  }
  assert.ok(
    checks.check_runs.every(
      (c) => c.status === 'completed' && ['success', 'neutral', 'skipped'].includes(c.conclusion),
    ),
    '다른 검사에 실패했거나 대기 중입니다.',
  )
  const base = api('branches/main').commit.sha
  assert.equal(
    api('compare/' + base + '...' + sha + '?per_page=1').behind_by,
    0,
    '최신 main을 먼저 반영하세요.',
  )
  const latest = api(path)
  assert.ok(
    latest.head.sha === sha &&
      latest.head.repo?.full_name === repo &&
      latest.base.ref === 'main' &&
      latest.base.sha === base &&
      latest.state === 'open' &&
      !latest.draft &&
      latest.mergeable &&
      latest.mergeable_state === 'clean',
    'PR 변경 또는 병합 제한이 있습니다.',
  )
  console.log('PASS', required.map((c) => c.context).join(' · '), sha)
  if (!merge) return
  const result = api(path + '/merge', '--method', 'PUT', '-f', 'sha=' + sha, '-f', 'merge_method=squash')
  assert.ok(result.merged, '병합하지 못했습니다.')
  console.log('Merged', result.sha)
}

if (import.meta.main) {
  try {
    check(process.argv.slice(2), api)
  } catch (err) {
    console.error('병합 중단 ·', err.message)
    process.exitCode = 1
  }
}
