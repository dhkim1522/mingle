import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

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

test('화면 변경은 비교 시안을 보여 주고 사용자가 확정한 뒤 설계서와 제품에 순서대로 반영한다', () => {
  assert.match(read('AGENTS.md'), /기존·변경 비교 시안 표시 → 사용자 확정 → 화면설계서 반영 → 제품 구현/)
  for (const name of ['mingle-ui', 'mingle-feature', 'mingle-pr']) {
    assert.match(read('.agents/skills/' + name + '/SKILL.md'), /AGENTS\.md#ui-변경-사전-확정/)
  }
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

test('UI 작업 지침과 화면설계서가 같은 디자인 시스템을 사용한다', () => {
  const spec = 'docs/design/design-system.md'
  const viewer = 'docs/design/mingle-v1/index.html'
  for (const file of ['AGENTS.md', '.agents/skills/mingle-ui/SKILL.md']) {
    const links = localLinks(file)
    assert.ok(links.includes(resolve(root, spec)), file)
    assert.ok(links.includes(resolve(root, viewer)), file)
    assert.ok(links.includes(resolve(root, 'docs/design/mingle-v1/README.md')), file)
    assert.ok(read(file).includes('UI·UX 변경과 화면설계서를 항상 같은 PR에서 갱신한다.'), file)
  }
  localLinks(spec)
  localLinks('docs/design/mingle-v1/README.md')
  assert.match(read(viewer), /src="design-system\.js"/)
  execFileSync(process.execPath, ['docs/design/mingle-v1/export-guide.mjs', '--check'], { cwd: root })
})

test('첫 실행과 제품 검사 안내는 Docker 없는 기본 경로와 기존 Docker 선택 방법을 구분한다', () => {
  const start = read('.agents/skills/mingle-start/SKILL.md')
  assert.match(read('AGENTS.md'), /Docker 없이/)
  assert.match(read('README.md'), /Docker 없이/)
  for (const file of ['README.md', 'apps/server/README.md', '.agents/skills/mingle-start/SKILL.md']) {
    assert.ok(read(file).includes('apps/server/.local/native/dev/accounts.md'), file)
  }
  assert.match(start, /Docker 없이/)
  assert.match(start, /MINGLE_DB=docker/)
  for (const file of ['docs/design/web/visual-checks.md', 'docs/design/web/visual-consistency.md']) {
    assert.match(read(file), /Docker 없이/)
    assert.match(read(file), /MINGLE_DB=docker/)
  }
})

test('병렬 PR은 SQL 번호와 설계서 버전을 예약하지 않고 열린 PR 겹침을 확인한다', () => {
  assert.match(read('AGENTS.md'), /SQL 번호와 설계서 확정 버전은 미리 예약하지 않는다/)
  assert.match(read('AGENTS.md'), /병렬 PR로 나누지 않고 한 PR이나 앞 PR 위에 쌓은 PR/)
  assert.match(read('.agents/skills/mingle-db/SKILL.md'), /번호를 건너뛰어 예약하지 않는다/)
  assert.match(read('.agents/skills/mingle-integration/SKILL.md'), /열린 PR과의 겹침 경고/)
  assert.match(read('docs/quality.md'), /열린 PR을 조회해 같은 SQL 번호, 설계서 확정 이력, 같은 파일을 경고/)
})

test('기능·디자인·PR 작업은 통합 설계서의 같은 원본을 참조한다', () => {
  const rules = resolve(root, 'docs/working-agreements.md')
  const viewer = resolve(root, 'docs/design/mingle-v1/index.html')
  for (const file of [
    'AGENTS.md',
    '.agents/skills/mingle-feature/SKILL.md',
    '.agents/skills/mingle-ui/SKILL.md',
    '.agents/skills/mingle-pr/SKILL.md',
  ]) {
    const links = localLinks(file)
    assert.ok(links.includes(rules) && links.includes(viewer), file)
  }
  localLinks('docs/working-agreements.md')
  assert.match(read('.github/pull_request_template.md'), /docs\/working-agreements\.md/)
})

test('PR 생성·푸시 직후 자동 리뷰를 두 도구의 공통 절차와 Claude Code 훅에서 함께 안내한다', () => {
  const review = resolve(root, '.agents/skills/mingle-review/SKILL.md')
  for (const file of ['AGENTS.md', '.agents/skills/mingle-pr/SKILL.md', '.claude/agents/mingle-reviewer.md'])
    assert.ok(localLinks(file).includes(review), file)
  const source = read('.agents/skills/mingle-review/SKILL.md')
  for (const section of ['## 작업 에이전트', '## 리뷰어'])
    assert.ok(source.includes('\n' + section + '\n'), section)
  assert.match(source, /<!-- mingle-review -->/)
  // Owner sessions merge without asking once the review passes; other accounts wait for approval.
  for (const file of [
    'AGENTS.md',
    '.agents/skills/mingle-pr/SKILL.md',
    '.agents/skills/mingle-review/SKILL.md',
  ])
    assert.match(read(file), /소유자[^\n]*묻지 않고[^\n]*병합/, file)
  const settings = JSON.parse(read('.claude/settings.json')).hooks
  assert.equal(settings.PreToolUse, undefined, '리뷰 훅은 명령을 막지 않는다')
  assert.ok(
    settings.PostToolUse.some((h) =>
      h.hooks.some((x) => x.command.includes('scripts/review-hook.mjs') && x.command.endsWith(' hook')),
    ),
  )
  assert.doesNotMatch(read('.claude/agents/mingle-reviewer.md'), /^tools:.*\b(Edit|Write|NotebookEdit)\b/m)
  assert.match(read('.github/CODEOWNERS'), /^\* @dhkim1522$/m)
  // Admins may skip only the owner-approval ruleset; required checks stay enforced for everyone.
  const checks = JSON.parse(read('.github/main-checks.json'))
  const approval = JSON.parse(read('.github/main-approval.json'))
  assert.deepEqual(checks.bypass_actors, [])
  assert.deepEqual(approval.bypass_actors, [
    { actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' },
  ])
  assert.deepEqual(
    approval.rules.map((r) => r.type),
    ['pull_request'],
  )
  assert.equal(approval.rules[0].parameters.required_approving_review_count, 1)
  assert.equal(approval.rules[0].parameters.require_code_owner_review, true)
})
