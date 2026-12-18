import assert from 'node:assert/strict'
import test from 'node:test'
import { isDocumentationOnly } from '../../scripts/ci-scope.mjs'

const diff = (path, status = 'M', before = '100644', after = '100644') =>
  `:${before} ${after} 9876543 abcdef0 ${status}\0${path}\0`

test('only regular additions and edits to documentation and agent guidance qualify', () => {
  assert.equal(isDocumentationOnly(diff('README.md') + diff('docs/team/guide.md', 'A', '000000')), true)
  for (const path of [
    'AGENTS.md',
    'CLAUDE.md',
    '.agents/skills/mingle-review/SKILL.md',
    '.claude/skills/mingle-review/SKILL.md',
    '.claude/agents/mingle-reviewer.md',
    '.claude/settings.json',
    '.github/CODEOWNERS',
    '.github/pull_request_template.md',
  ])
    assert.equal(isDocumentationOnly(diff(path)), true, path)
  for (const path of [
    'docs/design/mingle-v1/handbook-data.js',
    'docs/design/mingle-v1/screens/login-390.png',
    'docs/architecture/openapi.yaml',
    'apps/server/README.md',
    'apps/web/src/product.tsx',
    '.github/workflows/product.yml',
    '.github/main-checks.json',
    '.agents/skills/mingle-review/notes.mjs',
    '.claude/hooks/run.sh',
    'scripts/review-hook.mjs',
    'apps/AGENTS.md',
    'docs/guide.md\napps/server/src/index.ts',
  ]) {
    assert.equal(isDocumentationOnly(diff('README.md') + diff(path)), false, path)
  }
})

test('an empty diff, deletion, rename, mode change or incomplete record requires full checks', () => {
  for (const record of [
    '',
    diff('docs/guide.md', 'D', '100644', '000000'),
    diff('docs/guide.md', 'M', '100644', '100755'),
    diff('docs/guide.md', 'A', '000000', '120000'),
    diff('docs/guide.md', 'R100') + 'docs/new.md\0',
    diff('docs/guide.md').slice(0, -1),
  ]) {
    assert.equal(isDocumentationOnly(record), false, record)
  }
})
