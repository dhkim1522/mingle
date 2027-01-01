import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { catalogPath, changedScreens, checkUIEvidence } from './ui-evidence.mjs'

export const owner = 'dhkim1522'

// Database, sign-in and permission changes, the apps, the image and these checks themselves go through a PR
// even for the owner.
const sensitive = [
  /^\.github\//,
  /^apps\/(?:desktop|mobile)\/(?!.*\.md$)/,
  /^apps\/server\/sql\//,
  /^apps\/server\/src\/(?:business-documents|commands|core|directory|drive-share|event-audience|files|groups|invite|mail-clean|main|managed|otp|platform|push-preview|realtime|recovery-email|throttle)\.ts$/,
  /^apps\/server\/src\/[^/]*(?:access|auth|credential|login|password|permission|scope|session)[^/]*$/,
  /^infra\/(?:[^/]+\.sql|deploy\.mjs|pilot\.mjs|upgrades\.json)$/,
  /^scripts\/(?:ci-scope\.mjs|db-[^/]+|git\/.+|merge-checked\.mjs|push-[^/]+|quality(?:-rules)?\.mjs|release-checked\.mjs|staging-db\/.+|ui-evidence\.mjs)$/,
  // What the image is built from. Only a PR builds it.
  /^(?:\.dockerignore|\.node-version|Dockerfile|pnpm-lock\.yaml|pnpm-workspace\.yaml|render\.yaml)$/,
]

export const sensitivePaths = (paths) =>
  paths.filter((path) => sensitive.some((pattern) => pattern.test(path)))

export function checkDirectPaths(paths) {
  const found = sensitivePaths(paths)
  assert.ok(!found.length, '이 파일은 PR로 올려 주세요 · ' + found.join(', '))
}

// GitHub rules enforce who may push; this decides whether the commits may skip a PR.
export function checkPush(local, remote, { git, login }) {
  assert.ok(!/^0+$/.test(local) && !/^0+$/.test(remote), 'main은 삭제하거나 새로 만들 수 없습니다.')
  assert.equal(login(), owner, 'main에는 소유자만 직접 푸시합니다. 작업 브랜치에서 PR을 열어 주세요.')
  assert.equal(git('rev-parse', 'origin/main'), remote, 'git fetch origin main 후 최신 main을 반영하세요.')
  assert.equal(
    git('merge-base', remote, local),
    remote,
    '최신 main을 반영하세요. 강제 푸시는 할 수 없습니다.',
  )
  assert.notEqual(local, remote, '푸시할 커밋이 없습니다.')
  assert.equal(git('rev-parse', 'HEAD'), local, '푸시할 커밋을 체크아웃한 상태에서 푸시하세요.')
  assert.equal(git('status', '--porcelain'), '', '커밋하지 않은 변경을 정리한 뒤 푸시하세요.')
  const paths = git('diff', '--name-only', '--no-renames', '-z', remote, local).split('\0').filter(Boolean)
  checkDirectPaths(paths)
  const catalog = (sha) => git('show', sha + ':' + catalogPath)
  const screens = changedScreens(paths, catalog(remote), catalog(local))
  checkUIEvidence(paths, git('log', '--format=%B', remote + '..' + local), screens)
}

// The checks take minutes and GitHub drops an idle push connection, so they run before the push.
// The hook only confirms that these exact commits passed.
export function pushMain({ git, login, verify, record, push }) {
  git('fetch', 'origin', 'main')
  const [local, remote] = [git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main')]
  checkPush(local, remote, { git, login })
  verify(remote)
  assert.equal(git('rev-parse', 'HEAD'), local, '검사하는 동안 커밋이 바뀌었습니다. 다시 실행하세요.')
  assert.equal(
    git('status', '--porcelain'),
    '',
    '검사하는 동안 파일이 바뀌었습니다. 확인하고 다시 실행하세요.',
  )
  record(local + ' ' + remote)
  push(local)
}

export function checkHook(local, remote, { recorded, ...tools }) {
  checkPush(local, remote, tools)
  assert.equal(recorded(), local + ' ' + remote, '검사 기록이 없습니다. pnpm run push:main으로 푸시하세요.')
}

if (import.meta.main) {
  // Git sets GIT_DIR and similar for hooks; tests that create their own repositories must not inherit them.
  // Half of the product checks, as CI runs them, is no proof for a push.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'MINGLE_PRODUCT_PART'),
  )
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, { env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim()
  const show = (cmd, args, extra) => execFileSync(cmd, args, { env: { ...env, ...extra }, stdio: 'inherit' })
  const git = (...args) => run('git', ...args)
  const login = () => run('gh', 'api', 'user', '--jq', '.login')
  try {
    const file = git('rev-parse', '--path-format=absolute', '--git-path', 'mingle-main-verified')
    const [local, remote] = process.argv.slice(2)
    if (local) {
      const recorded = () => (existsSync(file) ? readFileSync(file, 'utf8') : '')
      checkHook(local, remote ?? '0', { git, login, recorded })
    } else {
      show(process.execPath, ['scripts/push-guard.mjs', 'install'])
      pushMain({
        git,
        login,
        verify: (base) =>
          show(process.execPath, ['scripts/quality.mjs', 'verify'], { MINGLE_SCREEN_BASE: base }),
        record: (value) => writeFileSync(file, value),
        push: (sha) => show('git', ['push', 'origin', sha + ':refs/heads/main']),
      })
    }
  } catch (error) {
    console.error('Mingle ·', error.message)
    process.exitCode = 1
  }
}
