import { deployStagingDatabase } from './db-release.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { api, checkActions, checkApproval, checkPullRequestEvidence, owner, repo } from './merge-checked.mjs'
import { checkDirectPaths } from './push-main.mjs'

// The owner may push small changes to main without a PR. push-main.mjs has already run the checks.
function releaseDirect({ after }, request) {
  // Start from the last released commit, so a push that was refused cannot ride along with the next one.
  const released = request(
    'actions/workflows/release.yml/runs?branch=main&event=push&status=success&per_page=5',
  ).workflow_runs.find((run) => run.head_sha !== after)
  assert.ok(released, '마지막으로 배포한 main을 확인할 수 없습니다.')
  const { status, files } = request(
    'compare/' + released.head_sha + '...' + after,
    '--jq',
    '{status,files:(.files|map({filename,previous_filename}))}',
  )
  assert.equal(status, 'ahead', '직접 푸시한 커밋이 마지막 배포에서 이어지지 않습니다.')
  // GitHub lists at most 300 files.
  assert.ok(files.length < 300, '변경 파일이 너무 많습니다. PR로 올려 주세요.')
  checkDirectPaths(files.flatMap((file) => [file.filename, file.previous_filename].filter(Boolean)))
  assert.equal(request('branches/main').commit.sha, after, '이미 더 최신 main 버전이 있습니다.')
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
  const matches = request('commits/' + after + '/pulls').filter(
    (pr) => pr.base.ref === 'main' && pr.merged_at && pr.merge_commit_sha === after,
  )
  // GitHub commits a merge as web-flow, so a merged PR whose link is not ready yet is not a direct push.
  if (!matches.length && request('commits/' + after).committer?.login === owner) {
    releaseDirect(event, request)
    return null
  }
  assert.equal(matches.length, 1, '이 커밋과 일치하는 병합 PR을 찾을 수 없습니다.')
  const pr = request('pulls/' + matches[0].number)
  assert.ok(
    pr.merged &&
      pr.merged_by?.login === owner &&
      pr.merge_commit_sha === after &&
      pr.base.ref === 'main' &&
      pr.base.repo.full_name === repo &&
      pr.base.sha === before &&
      pr.head.repo?.full_name === repo &&
      pr.number === matches[0].number,
    '병합 대상, 저장소 또는 병합자가 일치하지 않습니다.',
  )
  const commit = request('git/commits/' + after)
  const head = request('git/commits/' + pr.head.sha)
  assert.ok(
    commit.parents[0]?.sha === before && commit.tree.sha === head.tree.sha,
    '병합 결과가 검사한 PR의 파일과 다릅니다.',
  )
  checkActions(pr, request, true)
  checkApproval(pr, request, true)
  checkPullRequestEvidence(pr, request)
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
