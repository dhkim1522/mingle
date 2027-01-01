import { deployStagingDatabase } from './db-release.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { api, checkActions, checkPullRequestEvidence, owner, repo } from './merge-checked.mjs'
import { checkDirectPaths, sensitivePaths } from './push-main.mjs'

const paths = (files) => files.flatMap((file) => [file.filename, file.previous_filename].filter(Boolean))
const listed = '(.files|map({filename,previous_filename}))'

/** The last commit that passed this check, so a push that was refused cannot ride along with the next release. */
function lastReleased(after, request) {
  const released = request(
    'actions/workflows/release.yml/runs?branch=main&event=push&status=success&per_page=5',
  ).workflow_runs.find((run) => run.head_sha !== after)
  assert.ok(released, '마지막으로 배포한 main을 확인할 수 없습니다.')
  return released.head_sha
}

function changedSince(released, after, request) {
  const { status, files } = request(
    'compare/' + released + '...' + after,
    '--jq',
    '{status,files:' + listed + '}',
  )
  assert.equal(status, 'ahead', '직접 푸시한 커밋이 마지막 배포에서 이어지지 않습니다.')
  // GitHub lists at most 300 files.
  assert.ok(files.length < 300, '변경 파일이 너무 많습니다. PR로 올려 주세요.')
  return paths(files)
}

// The owner may push small changes to main without a PR. push-main.mjs has already run the checks.
function releaseDirect({ after }, request) {
  checkDirectPaths(changedSince(lastReleased(after, request), after, request))
  assert.equal(request('branches/main').commit.sha, after, '이미 더 최신 main 버전이 있습니다.')
}

const mergedAs = (sha, request) =>
  request('commits/' + sha + '/pulls').filter(
    (pr) => pr.base.ref === 'main' && pr.merged_at && pr.merge_commit_sha === sha,
  )

/** The merged PR behind a commit on main, once its files and the required checks have been confirmed. */
function checkMerged(number, sha, request) {
  const pr = request('pulls/' + number)
  const commit = request('git/commits/' + sha)
  const before = commit.parents[0]?.sha
  assert.ok(
    pr.merged &&
      pr.merged_by?.login === owner &&
      pr.merge_commit_sha === sha &&
      pr.base.ref === 'main' &&
      pr.base.repo.full_name === repo &&
      pr.base.sha === before &&
      pr.head.repo?.full_name === repo &&
      pr.number === number,
    '병합 대상, 저장소 또는 병합자가 일치하지 않습니다.',
  )
  const head = request('git/commits/' + pr.head.sha)
  assert.equal(commit.tree.sha, head.tree.sha, '병합 결과가 검사한 PR의 파일과 다릅니다.')
  checkActions(pr, request, true)
  checkPullRequestEvidence(pr, request)
  return { number, before }
}

function passedAsPullRequest(sha, request) {
  const [found] = mergedAs(sha, request)
  if (!found) return false
  try {
    return !!checkMerged(found.number, sha, request)
  } catch (error) {
    // Anything else, such as GitHub not answering, says nothing about the PR.
    if (error instanceof assert.AssertionError) return false
    throw error
  }
}

function filesOf(sha, request) {
  const files = []
  for (let page = 1; ; page++) {
    const batch = request('commits/' + sha + '?per_page=100&page=' + page, '--jq', listed)
    files.push(...batch)
    if (batch.length < 100) return paths(files)
  }
}

// A merge releases everything before it as well. What was pushed without a PR, or merged without the checks, and
// never released may not hold the changes that need a PR, unless they have been taken back since.
function checkWaiting({ before, after }, request) {
  const released = lastReleased(after, request)
  if (released === before) return
  const { status, total, commits } = request(
    'compare/' + released + '...' + before,
    '--jq',
    '{status,total:.total_commits,commits:(.commits|map(.sha))}',
  )
  assert.equal(status, 'ahead', '병합 전 main이 마지막 배포에서 이어지지 않습니다.')
  assert.equal(commits.length, total, '배포하지 않은 커밋이 너무 많습니다.')
  const unchecked = commits
    .filter((sha) => !passedAsPullRequest(sha, request))
    .flatMap((sha) => filesOf(sha, request))
  if (!sensitivePaths(unchecked).length) return
  const changed = new Set(changedSince(released, after, request))
  const found = sensitivePaths(unchecked).filter((path) => changed.has(path))
  assert.ok(
    !found.length,
    '검사를 거치지 않은 변경이 main에 있습니다. 되돌린 뒤 PR로 다시 올려 주세요 · ' +
      [...new Set(found)].join(', '),
  )
}

// Returns the merged PR number, or null for a direct push.
export function release(event, request) {
  const { before, after } = event
  assert.ok(
    event.repository.full_name === repo &&
      event.ref === 'refs/heads/main' &&
      event.sender.login === owner &&
      !event.forced &&
      !event.deleted &&
      !event.created,
    '소유자가 반영한 main 변경만 배포합니다.',
  )
  const matches = mergedAs(after, request)
  // GitHub commits a merge as web-flow, so a merged PR whose link is not ready yet is not a direct push.
  if (!matches.length && request('commits/' + after).committer?.login === owner) {
    releaseDirect(event, request)
    return null
  }
  assert.equal(matches.length, 1, '이 커밋과 일치하는 병합 PR을 찾을 수 없습니다.')
  const pr = checkMerged(matches[0].number, after, request)
  assert.equal(pr.before, before, '병합 대상, 저장소 또는 병합자가 일치하지 않습니다.')
  checkWaiting(event, request)
  assert.equal(request('branches/main').commit.sha, after, '이미 더 최신 main 버전이 있습니다.')
  return pr.number
}

if (import.meta.main) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  assert.equal(process.env.GITHUB_EVENT_NAME, 'push')
  assert.equal(event.after, process.env.GITHUB_SHA)
  // The commit-to-PR association can appear a few seconds after the push.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const number = release(event, api)
      await deployStagingDatabase(event.after)
      console.log('PASS', number ? 'PR #' + number : 'main 직접 푸시', event.after, 'Render 배포 조건 충족')
      break
    } catch (error) {
      if (attempt === 3 || !error.message.includes('병합 PR을 찾을 수 없습니다')) throw error
      await wait(5000)
    }
  }
}
