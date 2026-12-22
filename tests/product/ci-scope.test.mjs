import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import test from 'node:test'
import { isDocumentationOnly, scope } from '../../scripts/ci-scope.mjs'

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

test('latency budgets and the pilot image run only for changes that can affect them', () => {
  assert.deepEqual(scope(undefined), { docsOnly: false, performance: true, image: true, ui: true })
  assert.deepEqual(scope(diff('README.md')), {
    docsOnly: true,
    performance: false,
    image: false,
    ui: false,
  })
  assert.deepEqual(
    scope(diff('tests/product/layout.mjs') + diff('docs/design/mingle-v1/screens/a-390.png')),
    {
      docsOnly: false,
      performance: false,
      image: false,
      ui: true,
    },
  )
  assert.deepEqual(scope(diff('apps/web/src/product/main.tsx')), {
    docsOnly: false,
    performance: true,
    image: false,
    ui: true,
  })
  for (const path of ['tests/product/schedule-performance.mjs', '.node-version'])
    assert.equal(scope(diff(path)).performance, true, path)
  for (const path of ['Dockerfile', 'pnpm-lock.yaml', 'apps/server/package.json', 'sites/landing/index.html'])
    assert.equal(scope(diff(path)).image, true, path)
})

test('the dark mode, large text layout profile runs only for changes that can alter the screens', () => {
  for (const path of [
    'apps/web/src/product/workspace.tsx',
    'packages/ui/src/ui.css',
    'packages/design-tokens/src/index.ts',
    'pnpm-lock.yaml',
    'apps/server/sample.sql',
    'apps/server/src/main.ts',
    'apps/server/sql/030_example.sql',
    'apps/server/tsconfig.json',
    'packages/contracts/src/api.d.ts',
    'sites/landing/index.html',
    'tests/product/approval-forms.mjs',
    'tests/product/approval-editor.mjs',
    'tests/product/form-owner.mjs',
    'tests/product/visual-fixture.mjs',
    '.github/workflows/product.yml',
  ])
    assert.equal(scope(diff(path)).ui, true, path)
  for (const path of [
    'tests/product/workspace.mjs',
    'scripts/merge-checked.mjs',
    'infra/probe/index.mjs',
    'docs/design/mingle-v1/screens/a-390.png',
  ])
    assert.equal(scope(diff(path)).ui, false, path)
})

test('every module the layout run imports counts as a screen change', () => {
  const seen = new Set()
  const visit = (file) => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    for (const [, child] of readFileSync(file, 'utf8').matchAll(
      /(?:from\s+|import\s*\(\s*)['"](\.\.?\/[^'"]+)['"]/g,
    ))
      visit(relative('.', resolve(dirname(file), child)).replaceAll('\\', '/'))
  }
  visit('tests/product/layout.mjs')
  assert.ok(seen.size > 5)
  for (const file of seen) assert.equal(scope(diff(file)).ui, true, file)
})
