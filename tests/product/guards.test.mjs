import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { check, rulesetDrift, rulesetWarnings } from '../../scripts/merge-checked.mjs'
import { authorized, digest, endpoint } from '../../scripts/staging-db/plan.mjs'
import { checkDatabaseReceipt, deployStagingDatabase } from '../../scripts/db-release.mjs'
import { checkDirectPaths, checkHook, checkPush, pushMain } from '../../scripts/push-main.mjs'
import { release } from '../../scripts/release-checked.mjs'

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

test('브랜치 이름 대신 푸시 대상 main을 검사하고 검사하지 못하면 혼합 푸시도 전부 차단한다', (t) => {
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

test('예전 훅은 새 훅으로 바꾼다', (t) => {
  const { hook, guard } = sandbox(t)
  const source = readFileSync(new URL('../../scripts/git/pre-push', import.meta.url), 'utf8')
  const old = `#!/bin/sh
# Check the destination, including refspecs, forced updates and deletions.
while read -r local_ref local_sha remote_ref remote_sha
do
  if [ "$remote_ref" = refs/heads/main ]; then
    echo 'Mingle · main 직접 푸시를 중단했어요. 작업 브랜치에서 PR을 열어 주세요.' >&2
    echo '검사 확인은 pnpm run pr:check <PR 번호>, 병합은 pnpm run pr:merge <PR 번호>로 진행하세요.' >&2
    exit 1
  fi
done
exit 0
`
  writeFileSync(hook, old)
  guard('install')
  assert.equal(readFileSync(hook, 'utf8'), source)
})

test('소유자가 최신 main에서 이어진 깨끗한 커밋을 검사한 뒤에만 푸시한다', () => {
  function sandboxPush({ login = 'dhkim1522', files = 'README.md', after = {}, ...git } = {}) {
    const state = { 'rev-parse origin/main': 'old', 'merge-base old new': 'old', 'rev-parse HEAD': 'new' }
    Object.assign(state, { 'status --porcelain': '', 'log --format=%B old..new': '문서 수정' }, git)
    const calls = []
    const tools = {
      login: () => login,
      git: (...args) => (args[0] === 'diff' ? files + '\0' : (state[args.join(' ')] ?? '')),
      verify: (base) => calls.push('verify ' + base) && Object.assign(state, after),
      record: (value) => calls.push('record ' + value),
      push: (sha) => calls.push('push ' + sha),
    }
    return { calls, tools }
  }
  const ok = sandboxPush()
  pushMain(ok.tools)
  assert.deepEqual(ok.calls, ['verify old', 'record new old', 'push new'])
  checkHook('new', 'old', { ...ok.tools, recorded: () => 'new old' })
  for (const value of ['', 'other old', 'new older'])
    assert.throws(() => checkHook('new', 'old', { ...ok.tools, recorded: () => value }), /push:main/)
  for (const [change, reason] of [
    [{ login: 'contributor' }, /소유자만/],
    [{ 'merge-base old new': 'older' }, /강제 푸시/],
    [{ 'rev-parse origin/main': 'new', 'merge-base new new': 'new' }, /커밋이 없습니다/],
    [{ 'status --porcelain': '?? note.txt' }, /커밋하지 않은/],
    [{ files: 'README.md\0apps/server/sql/001-schema.sql' }, /PR로/],
    [{ files: 'apps/web/src/product/home.css' }, /화면 변경 기록/],
  ]) {
    const { calls, tools } = sandboxPush(change)
    assert.throws(() => pushMain(tools), reason)
    assert.deepEqual(calls, [])
  }
  for (const after of [{ 'rev-parse HEAD': 'other' }, { 'status --porcelain': ' M README.md' }]) {
    const { calls, tools } = sandboxPush({ after })
    assert.throws(() => pushMain(tools), /검사하는 동안/)
    assert.deepEqual(calls, ['verify old'])
  }
  for (const [local, remote, reason] of [
    ['0'.repeat(40), 'old', /삭제/],
    ['new', '0'.repeat(40), /새로 만들/],
    ['new', 'older', /최신 main/],
    ['other', 'old', /최신 main/],
  ])
    assert.throws(() => checkPush(local, remote, sandboxPush().tools), reason)
})

test('DB와 로그인·권한, 배포 검사 파일은 직접 반영하지 않는다', () => {
  const server = ['auth', 'commands', 'core', 'directory', 'event-audience', 'invite', 'login-timing', 'main']
  server.push('managed', 'password-links', 'password-mail', 'password', 'platform', 'realtime', 'scope')
  server.push('staff-scope', 'throttle', 'otp', 'recovery-email', 'drive-share', 'groups', 'files')
  server.push('push-preview', 'business-documents', 'mail-clean')
  const paths = server.map((name) => 'apps/server/src/' + name + '.ts')
  paths.push('infra/upgrades.json', 'infra/staging.sql', 'infra/pilot.mjs', '.github/main-checks.json')
  paths.push('scripts/staging-db/plan.mjs', 'scripts/db-release.mjs', 'scripts/release-checked.mjs')
  paths.push('scripts/merge-checked.mjs', 'scripts/push-main.mjs', 'scripts/push-guard.mjs')
  paths.push('scripts/ci-scope.mjs', 'scripts/quality.mjs', 'scripts/quality-rules.mjs')
  paths.push('scripts/ui-evidence.mjs', 'infra/deploy.mjs', 'render.yaml', 'Dockerfile', '.dockerignore')
  paths.push(
    '.node-version',
    'pnpm-workspace.yaml',
    'pnpm-lock.yaml',
    'apps/mobile/shell.mjs',
    'apps/desktop/smoke.mjs',
  )
  for (const path of [...paths, 'scripts/git/pre-push']) {
    assert.ok(existsSync(new URL('../../' + path, import.meta.url)), path)
    assert.throws(() => checkDirectPaths([path]), /PR로/, path)
  }
  checkDirectPaths([
    'AGENTS.md',
    'apps/web/src/product/home.css',
    'apps/server/src/notices.ts',
    'infra/pilot.md',
    'apps/mobile/README.md',
  ])
})

const owner = { login: 'dhkim1522' }
const repo = { full_name: 'dhkim1522/mingle' }
const event = { before: 'base', after: 'merged', repository: repo, sender: owner, ref: 'refs/heads/main' }
const releases = 'actions/workflows/release.yml/runs?branch=main&event=push&status=success&per_page=5'
function fixture(author = owner) {
  const head = { sha: 'abc', ref: 'fix/example', repo }
  const pr = {
    head,
    number: 16,
    changed_files: 1,
    user: author,
    created_at: '2026-12-14T00:00:00Z',
    base: { ref: 'main', sha: 'base', repo },
    state: 'open',
    draft: false,
    mergeable: true,
    mergeable_state: 'clean',
  }
  const jobs = ['design', 'product', 'visual', 'rendering'].map((name, i) => ({
    name,
    app: { id: 15368 },
    check_suite: { id: i === 0 ? 1 : 2 },
    completed_at: '2026-12-14T02:00:00Z',
    status: 'completed',
    conclusion: 'success',
    details_url: 'https://github.com/dhkim1522/mingle/actions/runs/' + (i === 0 ? 1 : 2) + '/job/' + i,
  }))
  const run = {
    head_sha: head.sha,
    head_repository: repo,
    head_branch: head.ref,
    created_at: '2026-12-14T01:00:00Z',
    event: 'pull_request',
    pull_requests: [{ number: 16 }],
    conclusion: 'success',
  }
  const responses = {
    'pulls/16/files?per_page=100&page=1': [{ filename: 'README.md' }],
    user: owner,
    'commits/abc/check-runs?filter=latest&per_page=100': { total_count: jobs.length, check_runs: jobs },
    'actions/runs/1': { ...run, check_suite_id: 1, path: '.github/workflows/design-system.yml' },
    'actions/runs/2': { ...run, check_suite_id: 2, path: '.github/workflows/product.yml' },
    'branches/main': { commit: { sha: 'base' } },
    'compare/base...abc?per_page=1': { behind_by: 0 },
    'contents/docs/design/mingle-v1/catalog.js?ref=base': {
      encoding: 'base64',
      content: Buffer.from('chat|그룹 대화|기존 설명').toString('base64'),
    },
    'contents/docs/design/mingle-v1/catalog.js?ref=abc': {
      encoding: 'base64',
      content: Buffer.from('chat|그룹 대화|변경 설명').toString('base64'),
    },
  }
  const latest = structuredClone(pr)
  const writes = []
  const comments = []
  let reads = 0
  function api(path, ...args) {
    if (path === 'pulls/16') return reads++ === 0 ? pr : latest
    if (path === 'pulls/16/merge') {
      writes.push(args)
      return { merged: true, sha: 'merged' }
    }
    if (path === 'issues/16/comments') return comments.push(args)
    assert.ok(Object.hasOwn(responses, path), path)
    return responses[path]
  }
  function merged() {
    reads = 0
    Object.assign(pr, {
      merged: true,
      state: 'closed',
      merged_by: owner,
      merge_commit_sha: 'merged',
      merged_at: '2026-12-14T03:00:00Z',
    })
    responses['actions/runs/1'].pull_requests = []
    responses['actions/runs/2'].pull_requests = []
    responses['branches/main'].commit.sha = 'merged'
    responses['commits/merged/pulls'] = [pr]
    responses[releases] = { workflow_runs: [{ head_sha: 'merged' }, { head_sha: 'base' }] }
    responses['git/commits/merged'] = { parents: [{ sha: 'base' }], tree: { sha: 'tree' } }
    responses['git/commits/abc'] = { tree: { sha: 'tree' } }
    return pr
  }
  return { api, writes, comments, jobs, responses, latest, merged }
}

test('조회는 읽기만 하고 병합 시에는 검증한 커밋을 지정한다', () => {
  const { api, writes } = fixture()
  check(['--check', '16'], api)
  assert.deepEqual(writes, [])
  check(['--merge', '16'], api)
  assert.deepEqual(writes, [['--method', 'PUT', '-f', 'sha=abc', '-f', 'merge_method=squash']])
})

test('소유자만 main을 바꾸는 규칙으로 막힌 상태는 관리자 권한으로 병합하고 다른 제한은 멈춘다', () => {
  for (const author of [owner, { login: 'contributor' }]) {
    const data = fixture(author)
    data.latest.mergeable_state = 'blocked'
    check(['--merge', '16', 'abc'], data.api)
    assert.equal(data.writes.length, 1)
    for (const state of ['dirty', 'behind', 'unstable', 'unknown']) {
      const other = fixture(author)
      other.latest.mergeable_state = state
      assert.throws(() => check(['--merge', '16', 'abc'], other.api), /병합 제한/)
      assert.deepEqual([other.writes, other.comments], [[], []])
    }
  }
})

test('조회와 병합 옵션이 충돌하거나 중복되면 GitHub를 호출하지 않는다', () => {
  const api = () => assert.fail('예상하지 않은 호출')
  for (const args of [
    ['--check', '16', '--merge'],
    ['--merge', '16', '--merge'],
    ['16', '17'],
    ['--merge', '16', 'abc', 'abc'],
    [],
  ]) {
    assert.throws(() => check(args, api), /merge-checked.mjs/)
  }
})

test('검사 미통과, 실행 출처 불일치, 오래된 기준, 검사 후 커밋 변경 시 병합하지 않는다', () => {
  for (const [change, reason] of [
    [
      ({ jobs }) => {
        jobs[3].conclusion = 'skipped'
      },
      /rendering 미통과/,
    ],
    [
      ({ jobs, responses }) => {
        jobs.pop()
        responses['commits/abc/check-runs?filter=latest&per_page=100'].total_count = jobs.length
      },
      /rendering 검사 결과/,
    ],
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
        latest.head.repo.full_name = 'other/mingle'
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

test('PR 재개로 중복된 필수 검사는 병합과 배포 모두 모든 결과와 출처를 확인한다', () => {
  function repeated() {
    const data = fixture()
    const { jobs, responses } = data
    const extra = {
      ...jobs[0],
      check_suite: { id: 3 },
      details_url: 'https://github.com/dhkim1522/mingle/actions/runs/3/job/5',
    }
    jobs.push(extra)
    responses['commits/abc/check-runs?filter=latest&per_page=100'].total_count = jobs.length
    const run = { ...responses['actions/runs/1'], check_suite_id: 3 }
    responses['actions/runs/3'] = run
    return { ...data, extra, run }
  }
  const ok = repeated()
  check(['--merge', '16'], ok.api)
  assert.equal(ok.writes.length, 1)
  ok.merged()
  assert.equal(release(event, ok.api), 16)
  for (const change of [
    ({ extra }) => {
      extra.conclusion = 'cancelled'
    },
    ({ extra }) => {
      extra.status = 'in_progress'
    },
    ({ jobs }) => {
      jobs[0].conclusion = 'failure'
    },
    ({ extra }) => {
      extra.conclusion = 'skipped'
    },
    ({ extra }) => {
      extra.app = { id: 1 }
    },
    ({ run }) => {
      run.head_sha = 'other'
    },
    ({ run }) => {
      run.pull_requests = [{ number: 15 }]
    },
    ({ run }) => {
      run.path = '.github/workflows/other.yml'
    },
    ({ run }) => {
      run.check_suite_id = 2
    },
    ({ run }) => {
      run.conclusion = 'failure'
    },
  ]) {
    const data = repeated()
    change(data)
    assert.throws(() => check(['--merge', '16'], data.api), /design/)
    assert.deepEqual(data.writes, [])
    data.merged()
    assert.throws(() => release(event, data.api), /design/)
  }
  const late = repeated()
  late.extra.completed_at = '2026-12-14T04:00:00Z'
  late.merged()
  assert.throws(() => release(event, late.api), /design 미통과/)
})

test('소유자만 병합한다. 다른 계정의 PR은 소유자가 승인한 커밋이 최신일 때만 병합하고 기록을 남긴다', () => {
  const contributor = { login: 'contributor' }
  for (const confirmed of [[], ['old'], ['ab']]) {
    const data = fixture(contributor)
    assert.throws(() => check(['--merge', '16', ...confirmed], data.api), /승인한 최신 커밋/)
    assert.deepEqual([data.writes, data.comments], [[], []])
  }
  const other = fixture(contributor)
  other.responses.user = contributor
  assert.throws(() => check(['--merge', '16', 'abc'], other.api), /소유자/)
  assert.deepEqual([other.writes, other.comments], [[], []])
  const valid = fixture(contributor)
  check(['--check', '16'], valid.api)
  assert.deepEqual([valid.writes, valid.comments], [[], []])
  const agreed = fixture(contributor)
  check(['--merge', '16', 'abc'], agreed.api)
  assert.equal(agreed.writes.length, 1)
  assert.match(agreed.comments[0].at(-1), /커밋 abc의 병합을 승인/)
  const own = fixture()
  assert.throws(() => check(['--merge', '16', 'old'], own.api), /승인한 최신 커밋/)
  assert.deepEqual([own.writes, own.comments], [[], []])
})

test('병합된 PR의 검사와 파일 내용, 병합자를 배포 전에 재검증한다', () => {
  for (const author of [owner, { login: 'contributor' }]) {
    const data = fixture(author)
    data.merged()
    assert.equal(release(event, data.api), 16)
    assert.equal(data.writes.length, 0)
  }
  for (const [change, reason] of [
    [
      ({ responses }) => {
        responses['commits/merged/pulls'] = []
        responses['commits/merged'] = { committer: { login: 'web-flow' } }
      },
      /병합 PR/,
    ],
    [
      ({ pr }) => {
        pr.merged_by = { login: 'contributor' }
      },
      /병합자/,
    ],
    [
      ({ responses }) => {
        responses['git/commits/abc'].tree.sha = 'other'
      },
      /파일/,
    ],
    [
      ({ responses }) => {
        responses['actions/runs/1'].head_branch = 'other'
      },
      /워크플로/,
    ],
    [
      ({ jobs }) => {
        jobs[2].conclusion = 'failure'
      },
      /visual 미통과/,
    ],
    [
      ({ jobs }) => {
        jobs[3].conclusion = 'failure'
      },
      /rendering 미통과/,
    ],
    [
      ({ jobs }) => {
        jobs[2].completed_at = '2026-12-14T04:00:00Z'
      },
      /visual 미통과/,
    ],
    [
      ({ responses }) => {
        responses['branches/main'].commit.sha = 'newer'
      },
      /최신 main/,
    ],
  ]) {
    const data = fixture()
    change({ ...data, pr: data.merged() })
    assert.throws(() => release(event, data.api), reason)
  }
  const data = fixture()
  data.merged()
  assert.throws(() => release({ ...event, forced: true }, data.api), /소유자/)
  assert.throws(() => release({ ...event, sender: { login: 'contributor' } }, data.api), /소유자/)
})

test('소유자가 직접 푸시한 커밋은 PR 없이 배포하고 DB·권한 변경과 뒤처진 커밋은 막는다', () => {
  function direct(change = () => {}) {
    const compare = { status: 'ahead', files: [{ filename: 'README.md' }] }
    const runs = { workflow_runs: [{ head_sha: 'merged' }, { head_sha: 'released' }] }
    const responses = {
      'commits/merged/pulls': [],
      'commits/merged': { committer: owner },
      [releases]: runs,
      'compare/released...merged': compare,
      'branches/main': { commit: { sha: 'merged' } },
    }
    change(compare, responses, runs)
    return (path) => responses[path] ?? assert.fail(path)
  }
  assert.equal(release(event, direct()), null)
  for (const [change, reason] of [
    [(c) => (c.status = 'diverged'), /이어지지/],
    [(c) => (c.files = Array(300).fill({ filename: 'README.md' })), /너무 많습니다/],
    [(c) => (c.files[0].filename = 'apps/server/sql/099-new.sql'), /PR로/],
    [(c) => (c.files[0].previous_filename = 'apps/server/src/auth.ts'), /PR로/],
    [(_, r) => (r['branches/main'].commit.sha = 'newer'), /최신 main/],
    [(_, r) => (r['commits/merged'].committer = null), /병합 PR/],
    [(_, r, runs) => runs.workflow_runs.pop(), /마지막으로 배포/],
  ]) {
    assert.throws(() => release(event, direct(change)), reason)
  }
  assert.throws(() => release({ ...event, sender: { login: 'contributor' } }, direct()), /소유자/)
})

test('배포하지 못한 main의 변경은 다음 PR과 함께 배포되지 않는다', () => {
  // `refused` was pushed to main and never released. Then the PR was merged on top of it.
  function waiting(files, change = () => {}) {
    const data = fixture()
    data.merged()
    const { responses } = data
    responses[releases].workflow_runs[1].head_sha = 'released'
    responses['compare/released...base'] = { status: 'ahead', total: 1, commits: ['refused'] }
    responses['commits/refused/pulls'] = []
    responses['commits/refused?per_page=100&page=1'] = files.map((filename) => ({ filename }))
    responses['compare/released...merged'] = {
      status: 'ahead',
      files: [...files, 'README.md'].map((filename) => ({ filename })),
    }
    change(responses)
    return data.api
  }
  const auth = 'apps/server/src/auth.ts'
  assert.equal(release(event, waiting(['apps/server/src/notices.ts'])), 16)
  assert.throws(() => release(event, waiting([auth])), /되돌린 뒤/)
  // The merged PR itself takes the change back.
  const back = (r) => {
    r['compare/released...merged'].files = [{ filename: 'README.md' }]
  }
  assert.equal(release(event, waiting([auth], back)), 16)
  // An earlier PR whose release failed has been checked. One that was merged without its checks has not.
  const earlier =
    (conclusion, tree = 'earlier') =>
    (r) => {
      const pr = { ...r['commits/merged/pulls'][0], number: 15, merge_commit_sha: 'refused' }
      pr.head = { ...pr.head, sha: 'def' }
      r['commits/refused/pulls'] = [pr]
      r['pulls/15'] = pr
      r['pulls/15/files?per_page=100&page=1'] = [{ filename: auth }]
      r['git/commits/refused'] = { parents: [{ sha: 'base' }], tree: { sha: 'earlier' } }
      r['git/commits/def'] = { tree: { sha: tree } }
      const { check_runs: jobs, total_count } = r['commits/abc/check-runs?filter=latest&per_page=100']
      r['commits/def/check-runs?filter=latest&per_page=100'] = {
        total_count,
        check_runs: jobs.map((job) => ({
          ...job,
          conclusion,
          details_url: job.details_url.replace(/runs\/(\d)/, 'runs/1$1'),
        })),
      }
      for (const id of [1, 2]) r['actions/runs/1' + id] = { ...r['actions/runs/' + id], head_sha: 'def' }
    }
  assert.equal(release(event, waiting([auth], earlier('success'))), 16)
  assert.throws(() => release(event, waiting([auth], earlier('failure'))), /되돌린 뒤/)
  assert.throws(() => release(event, waiting([auth], earlier('success', 'other'))), /되돌린 뒤/)
  const unreachable = (r) => {
    earlier('success')(r)
    Object.defineProperty(r, 'actions/runs/11', {
      get() {
        throw Error('GitHub does not answer')
      },
    })
  }
  assert.throws(() => release(event, waiting([auth], unreachable)), /does not answer/)
  // A commit of more files than fit on one page is read to its end.
  const many = (r) => {
    r['commits/refused?per_page=100&page=1'] = Array(100).fill({ filename: 'README.md' })
    r['commits/refused?per_page=100&page=2'] = [{ filename: auth }]
  }
  assert.throws(() => release(event, waiting([auth], many)), /되돌린 뒤/)
  for (const [change, reason] of [
    [(r) => (r['compare/released...base'].status = 'diverged'), /이어지지/],
    [(r) => (r['compare/released...base'].total = 251), /너무 많습니다/],
    [(r) => r[releases].workflow_runs.pop(), /마지막으로 배포/],
  ])
    assert.throws(() => release(event, waiting(['README.md'], change)), reason)
})

test('병합 직전에 이름 변경 전 경로까지 확인하고 화면 기록이 없으면 중단한다', () => {
  const { api, responses, latest, writes } = fixture()
  responses['pulls/16/files?per_page=100&page=1'][0].previous_filename = 'apps/web/src/product/home.css'
  latest.body = '- [x] 사전 확정'
  assert.throws(() => check(['--merge', '16'], api), /화면 변경 기록/)
  assert.deepEqual(writes, [])
})

test('초안에서 건너뛴 작업이나 사전 검사로 필수 검사 성공을 대신할 수 없다', () => {
  const data = fixture()
  const checks = data.responses['commits/abc/check-runs?filter=latest&per_page=100']
  const draft = { ...data.jobs[0], name: 'draft-design', conclusion: 'skipped' }
  checks.check_runs.unshift(draft, { ...draft, name: 'draft-preflight', conclusion: 'success' })
  checks.total_count = checks.check_runs.length
  check(['--check', '16'], data.api)
  data.jobs.find((job) => job.name === 'design').name = 'draft-design'
  assert.throws(() => check(['--merge', '16'], data.api), /design 검사 결과/)
  data.merged()
  assert.throws(() => release(event, data.api), /design 검사 결과/)
  assert.deepEqual(data.writes, [])
})

test('병합과 배포는 PR의 최신 본문을 실제 설계 변경과 대조한다', () => {
  const body = (id) =>
    [
      '- 화면 ID: ' + id,
      '- 기존·변경 비교 시안: 2026-12-14 첨부 1440px·390px',
      '- 확정 구분: 사전 확정',
      '- 사용자 확정 범위: 첨부 버튼 높이',
      '- 구현 후 검증: PC와 모바일 확인',
    ].join('\n')
  for (const [id, ok] of [
    ['chat', true],
    ['message-reply', false],
  ]) {
    const data = fixture()
    data.responses['pulls/16/files?per_page=100&page=1'][0].filename = 'apps/web/src/product/home.css'
    data.latest.body = body(id)
    const mergeCheck = () => check(['--check', '16'], data.api)
    if (ok) mergeCheck()
    else assert.throws(mergeCheck, /설계 화면과 PR의 화면 ID/)
    const pr = data.merged()
    pr.body = body(id)
    if (ok) assert.equal(release(event, data.api), 16)
    else assert.throws(() => release(event, data.api), /설계 화면과 PR의 화면 ID/)
  }
})

test('release rejects absent, old, advanced or altered database records', () => {
  const invalid = '0'.repeat(64)
  for (const value of [undefined, '', '23', 'abc:' + invalid]) {
    assert.throws(() => checkDatabaseReceipt(value), /DB 적용 기록/)
  }
  const count = readdirSync('apps/server/sql').filter((file) => file.endsWith('.sql')).length
  for (const version of [count - 1, count, count + 1]) {
    assert.throws(() => checkDatabaseReceipt(version + ':' + invalid), /SQL 이력 불일치/)
  }
})

test('only an owner push to the staging release workflow can migrate the exact revision', () => {
  const sha = 'a'.repeat(40)
  const claims = {
    sha,
    workflow_sha: sha,
    repository_id: '1494723389',
    repository_owner_id: '93244264',
    repository: 'dhkim1522/mingle',
    event_name: 'push',
    ref: 'refs/heads/main',
    actor_id: '93244264',
    workflow_ref: 'dhkim1522/mingle/.github/workflows/release.yml@refs/heads/main',
  }
  assert.ok(authorized(claims, sha))
  for (const field of [...Object.keys(claims), 'job_workflow_ref'])
    assert.equal(authorized({ ...claims, [field]: 'other' }, sha), false, field)
})

test('the release identity binds the whole payload and a DB rejection stops deployment', async () => {
  let audience
  const env = {
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.invalid/token?api-version=2',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request',
  }
  await assert.rejects(
    deployStagingDatabase('a'.repeat(40), env, async (url, opts) => {
      if (url instanceof URL) {
        audience = url.searchParams.get('audience')
        return Response.json({ value: 'short-lived' })
      }
      assert.equal(url, endpoint)
      assert.equal(opts.headers.authorization, 'Bearer short-lived')
      assert.equal(audience, endpoint + ':' + (await digest(opts.body)))
      return Response.json({ error: 'ledger_mismatch' }, { status: 409 })
    }),
    /ledger_mismatch/,
  )
})

test('GitHub 규칙이 규칙 파일과 다르면 경고하고 GitHub가 덧붙인 값은 무시한다', () => {
  const files = ['main-checks.json', 'main-owner.json', 'main-history.json'].map((name) =>
    JSON.parse(readFileSync(new URL('../../.github/' + name, import.meta.url))),
  )
  const live = files.map((file, id) => ({
    ...structuredClone(file),
    id,
    source: 'dhkim1522/mingle',
    rules: file.rules.map((rule) =>
      rule.type === 'pull_request'
        ? { ...rule, parameters: { ...rule.parameters, allowed_merge_methods: ['squash'] } }
        : rule,
    ),
  }))
  const api = (path) => (path.startsWith('rulesets?') ? live : live[Number(path.split('/')[1])])
  assert.deepEqual(rulesetWarnings(api), [])
  live[1].rules = []
  live[0].bypass_actors = []
  assert.deepEqual(
    rulesetWarnings(api).map((w) => w.split(' · ')[1]),
    ['bypass_actors', 'rules'],
  )
  // Collaborators cannot see bypass_actors; that alone is not drift.
  delete live[0].bypass_actors
  delete live[1].bypass_actors
  assert.deepEqual(
    rulesetWarnings(api).map((w) => w.split(' · ')[1]),
    ['rules'],
  )
  assert.match(rulesetWarnings(() => []).join('\n'), /Mingle owner merge 규칙이 GitHub에 없습니다/)
  assert.deepEqual(rulesetDrift({ a: [1, 2] }, { a: [1, 2], b: 3 }), [])
  assert.deepEqual(rulesetDrift({ a: [1, 2] }, { a: [2, 1] }), ['a[0]', 'a[1]'])
})

// These read well enough as the general sentence for their status, or only a broken client can cause them.
const generalText = new Set([
  'BAD_REQUEST',
  'INVALID_CURSOR',
  'INVALID_MOVE',
  'KEY_CONFLICT',
  'PRECONDITION_REQUIRED',
  'UNSUPPORTED_MEDIA',
  // No permission, changed by someone else, too large, or a server that cannot answer now.
  'FORBIDDEN',
  'VERSION_CONFLICT',
  'EVENT_CANCELLED',
  'NOT_DRAFT',
  'NO_BLOCKED_SHIFT',
  'FILE_SIZE',
  'CORRUPT_OBJECT',
  'DOWNLOAD_BUSY',
  'UPLOAD_BUSY',
  'INVALID_RESULT',
  'STORAGE',
  'UNAVAILABLE',
  // Only the landing page's inquiry form gets this, never the web app.
  'RATE_LIMITED',
])

test('서버가 보내는 오류 코드마다 화면 문구가 있고 서버가 보내지 않는 코드의 문구는 없다', () => {
  const code = /'([A-Z]{2,}(?:_[A-Z]+)*)'/g
  const sources = (path) => {
    const root = fileURLToPath(new URL('../../' + path, import.meta.url))
    return readdirSync(root, { recursive: true })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => readFileSync(join(root, name), 'utf8'))
      .join('\n')
  }
  const codes = (text) => [...text.matchAll(code)].map(([, name]) => name)
  const server = sources('apps/server/src')
  const web = sources('apps/web/src')
  const sent = new Set(
    [...server.matchAll(/\b(?:fail|ApiFailure|super)\(\s*\d{3},([^)]*)/g)].flatMap(([, call]) => codes(call)),
  )
  assert.ok(sent.size > 50, 'the server sources are no longer read correctly')
  const texts = [...web.matchAll(/(?:^\s+|\{ )([A-Z]{2,}(?:_[A-Z]+)+):\s/gm)].map(([, name]) => name)
  const shown = new Set([...texts, ...codes(web)])
  assert.deepEqual(
    [...sent].filter((name) => !shown.has(name) && !generalText.has(name)).sort(),
    [],
    '화면 문구가 없는 코드',
  )
  // SERVER_ERROR is what the web itself says when an answer has no code.
  const known = new Set([...codes(server), 'SERVER_ERROR'])
  assert.deepEqual(
    [...new Set(texts)].filter((name) => !known.has(name)),
    [],
    '서버가 보내지 않는 코드',
  )
  assert.deepEqual(
    [...generalText].filter((name) => !known.has(name) || shown.has(name)),
    [],
    '낡은 예외',
  )
})

test('새 SQL을 적용하지 않은 서버는 준비됐다고 답하지 않는다', () => {
  const folder = new URL('../../apps/server/sql/', import.meta.url)
  const server = readFileSync(new URL('../../apps/server/src/main.ts', import.meta.url), 'utf8')
  const ready = server.slice(server.indexOf("'/health/ready'"), server.indexOf('ready: true'))
  const added = /(?:ADD COLUMN|CREATE TABLE)(?: IF NOT EXISTS)? +(\w+)/gi
  // A file is applied as a whole, so one of its columns or tables is enough.
  for (const name of readdirSync(folder).filter((file) => file > '050')) {
    const names = [...readFileSync(new URL(name, folder), 'utf8').matchAll(added)].map((match) => match[1])
    assert.ok(
      !names.length || names.some((added) => new RegExp('\\b' + added + '\\b').test(ready)),
      `main.ts의 /health/ready에서 ${name}의 열이나 표를 확인하세요 · ${names.join(', ')}`,
    )
  }
})
