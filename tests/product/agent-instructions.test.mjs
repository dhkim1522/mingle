import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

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
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md$/m)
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
  for (const file of ['AGENTS.md', 'CLAUDE.md', '.agents/skills/mingle-ui/SKILL.md']) {
    assert.ok(
      read(file).includes('기존·변경 비교 시안 표시 → 사용자 확정 → 화면설계서 반영 → 제품 구현'),
      file,
    )
  }
  assert.ok(read('.github/pull_request_template.md').includes('기존·변경 비교 시안'))
})

test('UI 작업 지침과 화면설계서가 같은 디자인 시스템을 사용한다', () => {
  const spec = 'docs/design/design-system.md'
  const viewer = 'docs/design/mingle-v1/index.html'
  for (const file of ['AGENTS.md', 'CLAUDE.md', '.agents/skills/mingle-ui/SKILL.md']) {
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

test('기능·디자인·PR 작업은 통합 설계서의 같은 원본을 참조한다', () => {
  const rules = resolve(root, 'docs/working-agreements.md')
  const viewer = resolve(root, 'docs/design/mingle-v1/index.html')
  for (const file of [
    'AGENTS.md',
    'CLAUDE.md',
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
