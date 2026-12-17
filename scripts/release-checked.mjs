import { checkDatabaseReceipt } from './db-release.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { api, checkActions, checkApproval, checkPullRequestEvidence, owner, repo } from './merge-checked.mjs'

export function release(event, request) {
  const { before, after } = event
  assert.ok(
    event.repository.full_name === repo &&
      event.ref === 'refs/heads/main' &&
      event.sender.login === owner &&
      !event.forced &&
      !event.deleted &&
      !event.created,
    '소유자가 병합한 main 변경만 배포합니다.',
  )
  const matches = request('commits/' + after + '/pulls').filter(
    (pr) => pr.base.ref === 'main' && pr.merged_at && pr.merge_commit_sha === after,
  )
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
      const count = checkDatabaseReceipt(process.env.MINGLE_DB_RECEIPT)
      console.log('PASS DB 적용 기록 일치', count)
      console.log('PASS PR #' + number, event.after, 'Render 배포 조건 충족')
      break
    } catch (error) {
      if (attempt === 3 || !error.message.includes('병합 PR을 찾을 수 없습니다')) throw error
      await wait(5000)
    }
  }
}
