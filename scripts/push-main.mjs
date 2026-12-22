import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

export const owner = 'dhkim1522'

// Database, sign-in and permission changes go through a PR even when the owner makes them.
const sensitive =
  /^(?:apps\/server\/sql\/|infra\/upgrades\.json$|apps\/server\/src\/(?:core|event-audience|invite|managed|platform|throttle)\.ts$|apps\/server\/src\/[^/]*(?:access|auth|credential|login|password|permission|scope|session)[^/]*$)/

export function checkDirectPaths(paths) {
  const found = paths.filter((path) => sensitive.test(path))
  assert.ok(!found.length, 'DB나 로그인·권한 변경은 PR로 올려 주세요 · ' + found.join(', '))
}

// The pre-push hook calls this for refs/heads/main. GitHub rules enforce who may push; this runs the checks.
export function checkPush(local, remote, { git, login, verify }) {
  assert.ok(!/^0+$/.test(local) && !/^0+$/.test(remote), 'main은 삭제하거나 새로 만들 수 없습니다.')
  assert.equal(login(), owner, 'main에는 소유자만 직접 푸시합니다. 작업 브랜치에서 PR을 열어 주세요.')
  assert.equal(git('rev-parse', 'origin/main'), remote, 'git fetch origin main 후 최신 main을 반영하세요.')
  assert.equal(
    git('merge-base', remote, local),
    remote,
    '최신 main을 반영하세요. 강제 푸시는 할 수 없습니다.',
  )
  assert.equal(git('rev-parse', 'HEAD'), local, '푸시할 커밋을 체크아웃한 상태에서 푸시하세요.')
  assert.equal(git('status', '--porcelain'), '', '커밋하지 않은 변경을 정리한 뒤 푸시하세요.')
  checkDirectPaths(git('diff', '--name-only', '--no-renames', '-z', remote, local).split('\0'))
  verify(remote)
}

if (import.meta.main) {
  // Git sets GIT_DIR and similar for hooks; tests that create their own repositories must not inherit them.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  const run = (cmd, ...args) => execFileSync(cmd, args, { env, encoding: 'utf8' }).trim()
  try {
    checkPush(process.argv[2] ?? '0', process.argv[3] ?? '0', {
      git: (...args) => run('git', ...args),
      login: () => run('gh', 'api', 'user', '--jq', '.login'),
      verify: (base) =>
        execFileSync(process.execPath, ['scripts/quality.mjs', 'verify'], {
          env: { ...env, MINGLE_SCREEN_BASE: base },
          stdio: 'inherit',
        }),
    })
  } catch (error) {
    console.error('Mingle ·', error.message)
    process.exitCode = 1
  }
}
