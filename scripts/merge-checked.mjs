import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { owner } from './push-main.mjs'
import { catalogPath, changedScreens, checkUIEvidence, isProductUI } from './ui-evidence.mjs'

export { owner }
export const repo = 'dhkim1522/mingle'
const policy = JSON.parse(readFileSync(new URL('../.github/main-checks.json', import.meta.url)))
const required = policy.rules.find((rule) => rule.type === 'required_status_checks').parameters
  .required_status_checks
const rulesetFiles = ['main-history.json', 'main-checks.json', 'main-approval.json'].map((name) =>
  JSON.parse(readFileSync(new URL('../.github/' + name, import.meta.url))),
)
const workflows = { design: 'design-system', product: 'product', visual: 'product', rendering: 'product' }
export function api(path, ...args) {
  return JSON.parse(
    execFileSync('gh', ['api', path === 'user' ? 'user' : 'repos/' + repo + '/' + path, ...args], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }),
  )
}

// Paths where the live ruleset differs from its file. Fields GitHub adds on its own are ignored.
export function rulesetDrift(want, have, at = '') {
  if (Array.isArray(want)) {
    if (!Array.isArray(have) || have.length !== want.length) return [at]
    return want.flatMap((item, i) =>
      rulesetDrift(
        item,
        item?.type ? have.find((other) => other?.type === item.type) : have[i],
        at + '[' + (item?.type ?? i) + ']',
      ),
    )
  }
  if (want && typeof want === 'object') {
    if (!have || typeof have !== 'object') return [at]
    return Object.keys(want).flatMap((key) => rulesetDrift(want[key], have[key], at ? at + '.' + key : key))
  }
  return want === have ? [] : [at]
}

// The files under .github are the source of the main branch rules. Warn only: the rules stay enforced either way.
export function rulesetWarnings(api) {
  const list = api('rulesets?per_page=100')
  return rulesetFiles.flatMap((file) => {
    const found = list.find((ruleset) => ruleset.name === file.name)
    if (!found) return [file.name + ' 규칙이 GitHub에 없습니다.']
    const live = api('rulesets/' + found.id)
    // GitHub omits bypass_actors for accounts that cannot edit rules, such as collaborators.
    const { bypass_actors, ...visible } = file
    const drift = rulesetDrift(Object.hasOwn(live, 'bypass_actors') ? file : visible, live)
    return drift.length ? [file.name + ' 규칙이 파일과 다릅니다 · ' + drift.join(', ')] : []
  })
}

export function checkApproval(pr, request, merged = false) {
  assert.ok(pr.user?.login, 'PR 작성자를 확인할 수 없습니다.')
  if (pr.user.login === owner) return
  let decision
  for (let page = 1; ; page++) {
    const reviews = request('pulls/' + pr.number + '/reviews?per_page=100&page=' + page)
    for (const review of reviews) {
      if (
        review.user?.login !== owner ||
        !['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)
      )
        continue
      decision = review
    }
    if (reviews.length < 100) break
  }
  assert.ok(
    decision?.state === 'APPROVED' &&
      decision.commit_id === pr.head.sha &&
      (!merged || Date.parse(decision.submitted_at) <= Date.parse(pr.merged_at)),
    '최신 커밋에 대한 @' + owner + '의 GitHub 승인이 필요합니다.',
  )
}

export function checkActions(pr, api, merged = false) {
  const sha = pr.head.sha
  assert.deepEqual(
    required.map((rule) => rule.context).sort(),
    Object.keys(workflows).sort(),
    '필수 검사 목록을 확인하세요.',
  )
  const checks = api('commits/' + sha + '/check-runs?filter=latest&per_page=100')
  assert.equal(checks.total_count, checks.check_runs.length, '검사 목록이 불완전합니다.')
  const runs = new Map()
  const jobsToVerify = []
  for (const { context, integration_id } of required) {
    const jobs = checks.check_runs.filter((c) => c.name === context)
    assert.ok(jobs.length, context + ' 검사 결과가 없습니다.')
    // Reopening a PR can create another suite for the same SHA. Verify every result.
    for (const job of jobs) {
      assert.equal(job.app?.id, integration_id, context + ' 검사 결과의 출처가 다릅니다.')
      assert.ok(
        job.status === 'completed' &&
          job.conclusion === 'success' &&
          (!merged || Date.parse(job.completed_at) <= Date.parse(pr.merged_at)),
        context + ' 미통과 · ' + (job.status === 'completed' ? job.conclusion : job.status),
      )
      jobsToVerify.push([context, job])
    }
  }
  for (const [context, job] of jobsToVerify) {
    const id = job.details_url.match(/\/actions\/runs\/(\d+)\/job\//)?.[1]
    assert.ok(id, 'Actions 실행을 확인할 수 없습니다.')
    if (!runs.has(id)) runs.set(id, api('actions/runs/' + id))
    const run = runs.get(id)
    assert.ok(
      run.head_sha === sha &&
        run.event === 'pull_request' &&
        run.head_repository?.full_name === repo &&
        run.head_branch === pr.head.ref &&
        run.check_suite_id === job.check_suite?.id &&
        // GitHub clears the association after a squash merge. Bind the checks to the original head.
        (run.pull_requests.some((p) => p.number === pr.number) ||
          (merged &&
            run.pull_requests.length === 0 &&
            Date.parse(run.created_at) >= Date.parse(pr.created_at))) &&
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
}

export function checkPullRequestEvidence(pr, request) {
  assert.ok(Number.isSafeInteger(pr.changed_files) && pr.changed_files >= 0, 'PR 변경 파일 수를 확인하세요.')
  const files = []
  for (let page = 1; files.length < pr.changed_files; page++) {
    const batch = request(
      'pulls/' + pr.number + '/files?per_page=100&page=' + page,
      '--jq',
      'map({filename,previous_filename})',
    )
    assert.ok(batch.length, 'PR 변경 파일 목록이 불완전합니다.')
    files.push(...batch)
  }
  assert.equal(files.length, pr.changed_files, 'PR 변경 파일 수가 일치하지 않습니다.')
  const paths = files.flatMap((file) => [file.filename, file.previous_filename].filter(Boolean))
  const catalogAt = (sha) => {
    const { encoding, content } = request('contents/' + catalogPath + '?ref=' + sha)
    assert.equal(encoding, 'base64', '화면설계 원본을 확인할 수 없습니다.')
    return Buffer.from(content, 'base64').toString('utf8')
  }
  const changed = paths.some(isProductUI)
    ? changedScreens(paths, catalogAt(pr.base.sha), catalogAt(pr.head.sha))
    : undefined
  checkUIEvidence(paths, pr.body, changed)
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
  const path = 'pulls/' + number
  if (merge) assert.equal(api('user').login, owner, '저장소 소유자만 병합할 수 있습니다.')
  const pr = api(path)
  assert.ok(
    pr.number === Number(number) &&
      pr.state === 'open' &&
      !pr.draft &&
      pr.base.ref === 'main' &&
      pr.head.repo?.full_name === repo,
    '열려 있는 Mingle main 대상 PR만 지원합니다.',
  )
  const sha = pr.head.sha
  checkActions(pr, api)
  const base = api('branches/main').commit.sha
  assert.equal(
    api('compare/' + base + '...' + sha + '?per_page=1', '--jq', '{behind_by}').behind_by,
    0,
    '최신 main을 먼저 반영하세요.',
  )
  const latest = api(path)
  assert.ok(
    latest.number === pr.number &&
      latest.user?.login === pr.user?.login &&
      latest.head.ref === pr.head.ref &&
      latest.head.sha === sha &&
      latest.head.repo?.full_name === repo &&
      latest.base.ref === 'main' &&
      latest.base.sha === base &&
      latest.state === 'open' &&
      !latest.draft &&
      latest.mergeable &&
      // The owner cannot approve their own PR; GitHub reports it as blocked and the admin bypasses.
      (latest.mergeable_state === 'clean' ||
        (latest.user?.login === owner && latest.mergeable_state === 'blocked')),
    'PR 변경 또는 병합 제한이 있습니다.',
  )
  checkPullRequestEvidence(latest, api)
  checkApproval(latest, api)
  console.log('PASS', required.map((c) => c.context).join(' · '), sha)
  if (!merge) return
  const result = api(path + '/merge', '--method', 'PUT', '-f', 'sha=' + sha, '-f', 'merge_method=squash')
  assert.ok(result.merged, '병합하지 못했습니다.')
  console.log('Merged', result.sha)
  return result.sha
}

if (import.meta.main) {
  try {
    for (const warning of rulesetWarnings(api)) console.warn('확인 필요 ·', warning)
  } catch {
    console.warn('확인 필요 · GitHub 규칙을 조회하지 못했습니다.')
  }
  try {
    const merged = check(process.argv.slice(2), api)
    if (merged) {
      // Render waits for Actions to finish. Poll from the owner's CLI, never the release runner.
      try {
        assert.match(merged, /^[a-f0-9]{40}$/)
        execFileSync(
          process.execPath,
          ['infra/smoke.mjs', 'https://mingle-staging-probe.onrender.com', merged],
          { stdio: 'inherit' },
        )
      } catch {
        throw Error(
          '병합은 완료됐지만 배포를 확인하지 못했습니다. release 검사와 Render 배포 기록을 확인하세요.',
        )
      }
    }
  } catch (err) {
    console.error('처리 중단 ·', err.message)
    process.exitCode = 1
  }
}
