import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { progress } from '../../scripts/progress.mjs'
import { todo } from '../../scripts/todo.mjs'
import { checkUIEvidence, fields } from '../../scripts/ui-evidence.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (path) => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n')
const skillNames = (dir) =>
  readdirSync(resolve(root, dir), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('mingle-'))
    .map((entry) => entry.name)
    .sort()

function localLinks(file) {
  const targets = []
  for (const [, path] of read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    if (path.includes('://')) continue
    const target = resolve(root, dirname(file), path)
    assert.ok(existsSync(target), file + ' → ' + path)
    targets.push(target)
  }
  return targets
}

test('처음 참여하는 사람이 안내 문서에서 프로젝트 파일을 열 수 있다', () => {
  const links = localLinks('README.md')
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'apps/server/README.md']) {
    assert.ok(links.includes(resolve(root, file)), file)
  }
})

test('Claude Code와 Codex가 같은 루트 정책과 작업 절차를 참조한다', () => {
  const entryPoint = read('CLAUDE.md')
  assert.ok(entryPoint.startsWith('@AGENTS.md\n'))
  assert.deepEqual(localLinks('CLAUDE.md'), [resolve(root, 'AGENTS.md')])
  assert.doesNotMatch(entryPoint, /^## /m)
  const links = localLinks('AGENTS.md')
  const names = skillNames('.agents/skills')
  assert.ok(names.length > 0)
  assert.deepEqual(skillNames('.claude/skills'), names)
  for (const name of names) {
    const source = '.agents/skills/' + name + '/SKILL.md'
    const entry = '.claude/skills/' + name + '/SKILL.md'
    const header = read(source).split('\n---\n')[0]
    assert.ok(header.includes('name: ' + name + '\n'))
    assert.match(header, /^description: \S.+$/m)
    assert.ok(read(entry).startsWith(header + '\n---\n'), entry)
    assert.ok(links.includes(resolve(root, source)), source)
    assert.ok(localLinks(entry).includes(resolve(root, source)), entry)
    localLinks(source)
  }
})

test('공통 지침의 절을 가리키는 링크는 실제 제목과 일치한다', () => {
  // GitHub heading anchors: lower case, punctuation removed, each space becomes a hyphen.
  const slug = (heading) =>
    heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/ /g, '-')
  const anchors = new Set([...read('AGENTS.md').matchAll(/^#{1,6} (.+)$/gm)].map(([, h]) => slug(h)))
  const files = execFileSync('git', ['ls-files', '*.md'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
  const missing = files.flatMap((file) =>
    [...read(file).matchAll(/AGENTS\.md#([^)\s]+)\)/g)]
      .map(([, anchor]) => decodeURIComponent(anchor))
      .filter((anchor) => !anchors.has(anchor))
      .map((anchor) => file + ' → #' + anchor),
  )
  assert.deepEqual(missing, [])
})

test('화면 변경 PR은 기능별 비교 시안과 결정, 구현 후 검증을 구분한다', () => {
  const template = read('.github/pull_request_template.md')
  const paths = ['apps/web/src/product/admin.tsx']
  const record = [
    '- 화면 ID: home',
    '- 기존·변경 비교 시안: 12월 15일 홈 A안 1440px·390px',
    '- 확정 구분: 사전 확정',
    '- 사용자 확정 범위: 홈 카드 순서',
    '- 구현 후 검증: 두 크기에서 순서 일치',
  ].join('\n')
  for (const field of fields) {
    assert.ok(template.includes('- ' + field + ':'))
    assert.throws(() => checkUIEvidence(paths, record.replace('- ' + field + ':', '')))
  }
  checkUIEvidence(['AGENTS.md'], null)
  checkUIEvidence(paths, record + '\n' + record.replace('home', 'members'))
  checkUIEvidence(paths, record.replace('사전 확정', '사후 확인'))
  checkUIEvidence(paths, record.replace('사전 확정', '사후 재확정'))
  for (const body of [
    null,
    template,
    '<!--' + record + '-->',
    record + '\n' + template,
    record.replace('사전 확정', '추천안 동의'),
    record.replace('390px', ''),
    '- [x] 구현 후 비교했습니다.',
  ]) {
    assert.throws(() => checkUIEvidence(paths, body))
  }
  for (const path of ['packages/ui/src/button.tsx', 'sites/main/index.html']) {
    assert.throws(() => checkUIEvidence([path], null))
  }
})

test('리뷰 훅은 막지 않고, 시안 훅은 검사 전 전달을 막고, 리뷰어는 코드를 고치지 못하며, main 규칙은 소유자만 우회한다', () => {
  const settings = JSON.parse(read('.claude/settings.json')).hooks
  assert.equal(settings.PreToolUse, undefined, '리뷰 훅은 명령을 막지 않는다')
  assert.ok(
    settings.PostToolUse.some((h) =>
      h.hooks.some((x) => x.command.includes('scripts/review-hook.mjs') && x.command.endsWith(' hook')),
    ),
  )
  assert.ok(settings.Stop.some((h) => h.hooks.some((x) => x.command.includes('scripts/mockup-check.mjs'))))
  assert.doesNotMatch(read('.claude/agents/mingle-reviewer.md'), /^tools:.*\b(Edit|Write|NotebookEdit)\b/m)
  assert.match(read('.github/CODEOWNERS'), /^\* @dhkim1522$/m)
  // The owner is the only admin: they may merge and push to main, but nobody may rewrite or delete it.
  const rules = (name) => JSON.parse(read('.github/main-' + name + '.json'))
  const [history, checks, ownerOnly] = ['history', 'checks', 'owner'].map(rules)
  assert.deepEqual(history.bypass_actors, [])
  assert.deepEqual(
    history.rules.map((r) => r.type),
    ['deletion', 'non_fast_forward'],
  )
  for (const { bypass_actors } of [checks, ownerOnly])
    assert.deepEqual(bypass_actors, [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }])
  // Without this rule a collaborator could merge a PR once the checks pass.
  assert.equal(ownerOnly.enforcement, 'active')
  assert.deepEqual(ownerOnly.conditions.ref_name, { include: ['refs/heads/main'], exclude: [] })
  assert.deepEqual(ownerOnly.rules, [{ type: 'update' }])
})

test('할 일은 기다리는 이슈가 많은 순서로 짧게 안내한다', () => {
  const issue = (number, title, milestone, body, login = 'dhkim1522') => ({
    number,
    title,
    body,
    url: 'https://example.com/' + number,
    milestone: milestone && { title: milestone },
    assignees: login ? [{ login }] : [],
  })
  const pr = (number, login, body, extra) => ({
    number,
    title: 'PR',
    url: 'https://example.com/' + number,
    author: { login },
    body,
    mergeStateStatus: 'CLEAN',
    reviewDecision: '',
    statusCheckRollup: ['design', 'product', 'visual', 'rendering'].map((name) => ({
      name,
      conclusion: 'SUCCESS',
    })),
    ...extra,
  })
  const data = {
    login: 'dhkim1522',
    today: '2026-12-22',
    milestones: [
      { title: '베타', due_on: '2027-01-15T08:00:00Z' },
      { title: 'MVP', due_on: '2026-12-31T08:00:00Z' },
      { title: '확장', due_on: null },
    ],
    issues: [
      issue(1, '디자인', 'MVP', '- [x] 끝난 일\r\n- [ ] 문구 통일\r\n'),
      issue(2, '도메인', 'MVP', '- [ ] 이름 결정'),
      issue(3, '서버', '베타', '- [ ] 구축 (검색은 #6에서)\n\n선행: #2'),
      issue(4, '메일', '베타', '- [ ] 승인 신청 (12월 안에 시작)\n\n선행: #2, #3'),
      issue(5, '앱', 'MVP', '- [ ] 설치\n\n선행: #2'),
      issue(6, '검색', '확장', '- [ ] 검색'),
      issue(7, '외부 제안', null, '선행: #1', null),
      issue(8, '담당 없음', 'MVP', '', null),
    ],
    prs: [pr(20, 'someone', '', { mergeStateStatus: 'BEHIND' }), pr(21, 'someone', '', { isDraft: true })],
    merged: [pr(19, 'dhkim1522', '- 관련 이슈: #1 · 이번에 끝낸 할 일: 문구 통일')],
  }
  const text = todo(data)
  assert.match(text, /^\*\*MVP\*\* · 2026-12-31 마감\(9일 남음\) · 내 이슈 3개\n/)
  const order = [...text.matchAll(/^\d\. \[#(\d+)/gm)].map(([, id]) => Number(id))
  assert.deepEqual(order, [2, 1, 4, 5])
  assert.match(text, /#2 도메인\].*이름 결정 \(뒤에 3개 대기\)/)
  assert.match(text, /#5 앱\].*#2 완료 후 시작/)
  assert.match(text, /\*\*승인·병합할 PR\*\*\n- \[#20 PR\]\(\S+\): main 반영 필요\n/)
  assert.doesNotMatch(text, /#21|외부 제안/)
  assert.match(text, /담당자 없음: \[#8/)
  assert.match(text, /체크가 빠진 일: #1 ‘문구 통일’\(PR #19\)/)

  const ready = pr(23, 'someone')
  assert.match(
    todo({ ...data, prs: [data.prs[0], ready] }),
    /PR\*\*\n- \[#23 PR\]\(\S+\): 병합 가능\n- \[#20/,
  )
  // Collaborators cannot merge, so their finished PR waits for the owner.
  assert.match(
    todo({
      ...data,
      login: 'someone',
      issues: [issue(1, '일', 'MVP', '- [ ] 일', 'someone')],
      prs: [ready],
    }),
    /\*\*내 PR\*\*\n- \[#23 PR\]\(\S+\): 소유자 병합 대기/,
  )
  const past = todo({ ...data, today: '2027-01-20' })
  assert.match(past, /2027-01-15 마감\(5일 지남\) · 내 이슈 5개/)

  // Work in progress comes first, and a failed check is named.
  const failed = pr(22, 'dhkim1522', '- 관련 이슈: #1 · 이번에 끝낸 할 일: 없음', {
    statusCheckRollup: [{ name: 'design', conclusion: 'FAILURE' }],
  })
  const busy = todo({ ...data, prs: [failed] })
  assert.match(busy, /\n1\. \[#1 /)
  assert.match(busy, /\*\*내 PR\*\*\n- \[#22 PR\]\(\S+\): 검사 실패/)
})

test('진행 현황은 현재 마일스톤, PR, 이 저장소의 작업 세션만 표로 보여 준다', () => {
  const issue = (number, title, milestone, body, state = 'OPEN') => ({
    number,
    title,
    body,
    state,
    url: 'https://example.com/' + number,
    milestone: milestone && { title: milestone },
    assignees: [{ login: 'dhkim1522' }],
  })
  const data = {
    today: '2026-12-22',
    current: 'me',
    milestones: [
      { title: '확장', due_on: null },
      { title: '베타', due_on: '2027-01-15T08:00:00Z' },
      { title: 'MVP', due_on: '2026-12-31T08:00:00Z' },
      { title: '준비', due_on: '2026-12-20T08:00:00Z' },
    ],
    issues: [
      issue(1, '시작 전', 'MVP', '- [ ] 첫 일\n- [ ] 둘째 일'),
      issue(
        2,
        '진행 중',
        'MVP',
        '- [x] 끝난 일\r\n- [ ] [설치 파일](https://example.com/a) 확인\r\n  - [ ] 하위\r\n',
      ),
      issue(3, 'PR 있음', 'MVP', '- [ ] 일 | 하나'),
      issue(4, '닫힘', 'MVP', '- [ ] 체크 없이 닫은 일', 'CLOSED'),
      issue(5, '늦은 일', '준비', '- [ ] 일'),
      issue(6, '다음 일', '베타', '- [x] 일'),
      issue(7, '외부 제안', null, '- [ ] 일'),
    ],
    prs: [
      {
        number: 20,
        title: '작업',
        url: 'https://example.com/20',
        author: { login: 'someone' },
        body: '- 관련 이슈: #3 · 이번에 끝낸 할 일: #1과 무관',
        isDraft: true,
        mergeStateStatus: 'DIRTY',
        statusCheckRollup: [],
        headRefName: 'feat/a',
      },
    ],
    sessions: [
      { sessionId: 'me', cwd: '/work/app', name: '여기', status: 'busy' },
      { sessionId: 'b', cwd: '/work/app/apps', name: '기다림', status: 'waiting' },
      { sessionId: 'c', cwd: '/work/app-other', name: '다른 저장소', status: 'busy' },
    ],
    worktrees: [
      { path: '/work/app', branch: 'feat/a', status: 'UU a.md\n M b.md\n' },
      { path: '/work/b', branch: undefined, status: '' },
    ],
  }
  const text = progress(data)
  assert.match(
    text,
    /^## MVP · 12월 31일 마감\(9일 남음\)\n\n`███░{7}` \*\*33%\*\* · 할 일 2\/6 · 이슈 1\/4 완료\n/,
  )
  const order = [...text.split('## 열린 PR')[0].matchAll(/^\| \[#(\d+)/gm)].map(([, id]) => Number(id))
  assert.deepEqual(order, [2, 3, 1])
  assert.match(text, /\| 1\/2 \| 설치 파일 확인 \|/)
  assert.match(text, /\| 0\/1 \| 일 \\\| 하나 · PR #20 \|/)
  assert.match(text, /\| 0\/2 \| 첫 일 외 1개 \|/)
  assert.match(text, /\| someone \| 초안, 충돌 해결 필요 \|/)
  assert.match(text, /\| 여기 \(지금 대화\) \| 작업 중 \|\n\| 기다림 \| \*\*확인 기다림\*\* \|/)
  assert.match(text, /\| feat\/a \| 2개 \(\*\*충돌 1개\*\*\) \| #20 \|\n\| 브랜치 없음 \| 없음 \| 없음 \|/)
  assert.match(
    text,
    /\| 준비 \| 12월 20일 \(\*\*2일 지남\*\*\) \| 0\/1 \| 0\/1 \|\n\| 베타 \| 1월 15일 \| 0\/1 \| 1\/1 \|/,
  )
  assert.doesNotMatch(text, /외부 제안|다른 저장소|확장/)
  assert.match(progress({ ...data, sessions: undefined }), /작업 세션은 확인하지 못했습니다/)
})
