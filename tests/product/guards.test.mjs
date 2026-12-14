import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { check } from '../../scripts/merge-checked.mjs'

const installer = fileURLToPath(new URL('../../scripts/push-guard.mjs', import.meta.url))

function sandbox(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'mingle-guards-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
  const run = (cmd, ...args) => execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  const git = (...args) => run('git', ...args)
  git('init', '--initial-branch=topic')
  return {
    git,
    hook: join(cwd, '.git/hooks/pre-push'),
    guard: (action) => run(process.execPath, installer, action),
  }
}

test('브랜치 이름 대신 푸시 대상 main을 검사하고 혼합 푸시도 전부 차단한다', (t) => {
  const { git, guard } = sandbox(t)
  const commit = () =>
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '--allow-empty', '-m', 'test')
  git('init', '--bare', '--initial-branch=main', 'remote.git')
  git('remote', 'add', 'origin', './remote.git')
  commit()
  const before = git('rev-parse', 'HEAD')
  const main = 'HEAD:refs/heads/main'
  git('push', 'origin', main)
  guard('install')
  guard('install')
  commit()
  for (const refs of [[main], ['+' + main], [':refs/heads/main'], ['HEAD:refs/heads/other', main]]) {
    assert.throws(() => git('push', 'origin', ...refs), /main 직접 푸시/)
  }
  git('push', 'origin', 'HEAD:refs/heads/main-notes', 'HEAD:refs/tags/main')
  assert.equal(git('ls-remote', 'origin', 'refs/heads/main'), before + '\trefs/heads/main')
  assert.equal(git('ls-remote', 'origin', 'refs/heads/other'), '')
  guard('remove')
  git('push', 'origin', main)
})

test('이미 설치된 훅이나 별도로 지정된 훅 경로는 건드리지 않는다', (t) => {
  const { hook, guard, git } = sandbox(t)
  writeFileSync(hook, 'custom')
  for (const action of ['install', 'remove']) assert.throws(() => guard(action), /기존 pre-push/)
  assert.equal(readFileSync(hook, 'utf8'), 'custom')
  git('config', 'core.hooksPath', 'other-hooks')
  assert.throws(() => guard('install'), /기존 Git 훅 경로/)
})

function fixture() {
  const head = { sha: 'abc', repo: { full_name: 'dhkim1522/Mingle' } }
  const pr = {
    head,
    base: { ref: 'main', sha: 'base' },
    state: 'open',
    draft: false,
    mergeable: true,
    mergeable_state: 'clean',
  }
  const jobs = ['design', 'product', 'visual'].map((name, i) => ({
    name,
    app: { id: 15368 },
    status: 'completed',
    conclusion: 'success',
    details_url: 'https://github.com/dhkim1522/Mingle/actions/runs/' + (i === 0 ? 1 : 2) + '/job/' + i,
  }))
  const run = {
    head_sha: head.sha,
    event: 'pull_request',
    pull_requests: [{ number: 16 }],
    conclusion: 'success',
  }
  const responses = {
    'commits/abc/check-runs?filter=latest&per_page=100': { total_count: 3, check_runs: jobs },
    'actions/runs/1': { ...run, path: '.github/workflows/design-system.yml' },
    'actions/runs/2': { ...run, path: '.github/workflows/product.yml' },
    'branches/main': { commit: { sha: 'base' } },
    'compare/base...abc?per_page=1': { behind_by: 0 },
  }
  const latest = structuredClone(pr)
  const writes = []
  let reads = 0
  function api(path, ...args) {
    if (path === 'pulls/16') return reads++ === 0 ? pr : latest
    if (path === 'pulls/16/merge') {
      writes.push(args)
      return { merged: true, sha: 'merged' }
    }
    assert.ok(Object.hasOwn(responses, path), path)
    return responses[path]
  }
  return { api, writes, jobs, responses, latest }
}

test('조회는 읽기만 하고 병합 시에는 검증한 커밋을 지정한다', () => {
  const { api, writes } = fixture()
  check(['--check', '16'], api)
  assert.deepEqual(writes, [])
  check(['--merge', '16'], api)
  assert.deepEqual(writes, [['--method', 'PUT', '-f', 'sha=abc', '-f', 'merge_method=squash']])
})

test('조회와 병합 옵션이 충돌하거나 중복되면 GitHub를 호출하지 않는다', () => {
  const api = () => assert.fail('예상하지 않은 호출')
  for (const args of [['--check', '16', '--merge'], ['--merge', '16', '--merge'], ['16', '17'], []]) {
    assert.throws(() => check(args, api), /merge-checked.mjs/)
  }
})

test('검사 미통과, 실행 출처 불일치, 오래된 기준, 검사 후 커밋 변경 시 병합하지 않는다', () => {
  for (const [change, reason] of [
    [
      ({ jobs }) => {
        jobs[2].status = 'in_progress'
      },
      /visual 미통과/,
    ],
    [
      ({ jobs }) => {
        jobs[2].conclusion = 'skipped'
      },
      /visual 미통과/,
    ],
    [
      ({ jobs }) => {
        jobs[1].conclusion = 'failure'
      },
      /product 미통과/,
    ],
    [
      ({ jobs }) => {
        jobs[0].app.id = 1
      },
      /design 검사 결과/,
    ],
    [
      ({ responses }) => {
        responses['actions/runs/2'].event = 'workflow_dispatch'
      },
      /워크플로/,
    ],
    [
      ({ responses }) => {
        responses['compare/base...abc?per_page=1'].behind_by = 1
      },
      /최신 main/,
    ],
    [
      ({ latest }) => {
        latest.head.sha = 'new'
      },
      /PR 변경/,
    ],
    [
      ({ latest }) => {
        latest.base.ref = 'other'
      },
      /PR 변경/,
    ],
    [
      ({ latest }) => {
        latest.head.repo.full_name = 'other/Mingle'
      },
      /PR 변경/,
    ],
  ]) {
    const data = fixture()
    change(data)
    assert.throws(() => check(['16', '--merge'], data.api), reason)
    assert.deepEqual(data.writes, [])
  }
})
