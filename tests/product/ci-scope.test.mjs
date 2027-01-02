import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import test from 'node:test'
import { isDocumentationOnly, scope } from '../../scripts/ci-scope.mjs'

const diff = (path, status = 'M', before = '100644', after = '100644') =>
  `:${before} ${after} 9876543 abcdef0 ${status}\0${path}\0`

test('only regular changes to documentation, agent guidance and its tools qualify', () => {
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
    'apps/server/README.md',
    'apps/AGENTS.md',
    'docs/design/confirmed-mockups.html',
    'docs/design/draft-mockups-expansion.html',
    'scripts/review-hook.mjs',
    'tests/product/guards.test.mjs',
  ])
    assert.equal(isDocumentationOnly(diff(path)), true, path)
  for (const path of [
    'docs/design/mingle-v1/handbook-data.js',
    'docs/design/mingle-v1/screens/login-390.png',
    'docs/design/review.html',
    'docs/design/mingle-v1/draft-mockups-expansion.html',
    'docs/architecture/openapi.yaml',
    'apps/web/src/notes.md',
    'apps/web/product-public/notes.md',
    'sites/landing/notes.md',
    'apps/web/src/product.tsx',
    '.github/workflows/product.yml',
    '.github/main-checks.json',
    '.agents/skills/mingle-review/notes.mjs',
    '.claude/hooks/run.sh',
    'scripts/ci-scope.mjs',
    'scripts/copy-rules.mjs',
    'scripts/mockup-check.mjs',
    'scripts/merge-checked.mjs',
    'scripts/db-release.mjs',
    'docs/guide.md\napps/server/src/index.ts',
  ]) {
    assert.equal(isDocumentationOnly(diff('README.md') + diff(path)), false, path)
  }
})

test('an empty diff, rename, mode change or incomplete record requires full checks', () => {
  for (const record of [
    '',
    diff('docs/guide.md', 'D', '120000', '000000'),
    diff('docs/guide.md', 'M', '100644', '100755'),
    diff('docs/guide.md', 'A', '000000', '120000'),
    diff('docs/guide.md', 'R100') + 'docs/new.md\0',
    diff('docs/guide.md').slice(0, -1),
  ]) {
    assert.equal(isDocumentationOnly(record), false, record)
    assert.equal(scope(record).product, true, record)
  }
})

test('changes that cannot affect the product skip its checks, and the design guide keeps its own', () => {
  const removed = (path) => diff(path, 'D', '100644', '000000')
  // Pull requests #171 and #172.
  const handbook =
    [
      'AGENTS.md',
      'apps/desktop/README.md',
      'docs/architecture/delivery.md',
      'docs/design/contract-map.md',
      'docs/design/coverage.md',
      'docs/design/mingle-v1/handbook-data.js',
      'docs/design/mingle-v1/handbook.js',
      'docs/design/screen-spec.md',
      'docs/product/pilot.md',
      'docs/product/policies.md',
      'docs/product/prd.md',
      'docs/research/topics/accounts.md',
      'docs/review.md',
      'infra/pilot.md',
      'scripts/handbook.mjs',
      'sites/README.md',
    ]
      .map((path) => diff(path))
      .join('') +
    removed('docs/backlog.md') +
    removed('docs/roadmap.md')
  const tools =
    diff('.agents/skills/mingle-todo/SKILL.md') +
    diff('scripts/todo.mjs', 'A', '000000') +
    diff('scripts/progress.mjs', 'A', '000000') +
    diff('tests/product/agent-instructions.test.mjs')
  const skipped = { product: false, performance: false, image: false, ui: false }
  assert.deepEqual(scope(handbook), { docsOnly: false, ...skipped })
  assert.deepEqual(scope(tools), { docsOnly: true, ...skipped })
  assert.deepEqual(scope(removed('docs/backlog.md')), { docsOnly: true, ...skipped })
  for (const path of ['apps/web/src/product.tsx', 'scripts/local-runtime.mjs', 'tests/product/check.mjs'])
    for (const list of [handbook, tools])
      for (const extra of [diff(path), removed(path)]) {
        assert.equal(scope(list + extra).product, true, path)
        assert.equal(scope(list + extra).docsOnly, false, path)
      }
})

test('latency budgets and the pilot image run only for changes that can affect them', () => {
  assert.deepEqual(scope(undefined), {
    docsOnly: false,
    product: true,
    performance: true,
    image: true,
    ui: true,
  })
  assert.deepEqual(scope(diff('README.md')), {
    docsOnly: true,
    product: false,
    performance: false,
    image: false,
    ui: false,
  })
  assert.deepEqual(
    scope(diff('tests/product/layout.mjs') + diff('docs/design/mingle-v1/screens/a-390.png')),
    {
      docsOnly: false,
      product: true,
      performance: false,
      image: false,
      ui: true,
    },
  )
  assert.deepEqual(scope(diff('apps/web/src/product/main.tsx')), {
    docsOnly: false,
    product: true,
    performance: true,
    image: false,
    ui: true,
  })
  for (const path of [
    'tests/product/schedule-performance.mjs',
    'tests/product/notice-performance.mjs',
    '.node-version',
  ])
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
    'tests/product/field-alignment.mjs',
    'tests/product/home.mjs',
    'tests/product/fresh-company.mjs',
    'tests/product/password-links.mjs',
    'tests/product/people.mjs',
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

function modules(...entries) {
  const seen = new Set()
  const visit = (file) => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    for (const [, child] of readFileSync(file, 'utf8').matchAll(
      /(?:from\s+|import\s*\(\s*)['"](\.\.?\/[^'"]+)['"]/g,
    ))
      visit(relative('.', resolve(dirname(file), child)).replaceAll('\\', '/'))
  }
  entries.forEach(visit)
  assert.ok(seen.size > 5)
  return seen
}

test('every module the layout run imports counts as a screen change', () => {
  const seen = modules('tests/product/layout.mjs')
  for (const file of seen) assert.equal(scope(diff(file)).ui, true, file)
})

test('every module the product checks import still requires them', () => {
  const entries = [
    'tests/product/check.mjs',
    'tests/product/dev-check.mjs',
    'tests/product/visual.mjs',
    'tests/product/visual.test.mjs',
    'tests/product/local-database.test.mjs',
    'tests/product/pilot.test.mjs',
    'tests/product/password-mail.test.mjs',
    'scripts/product-dev.mjs',
    'scripts/release-checked.mjs',
  ]
  for (const file of modules(...entries)) assert.equal(scope(diff(file)).product, true, file)
})

test('초안에서 건너뛴 실행이 검토를 연 PR의 검사를 취소하지 않는다', () => {
  // A push and opening the review at the same moment start two runs, and the later one cancels the earlier.
  // Runs that skip a draft need a group of their own. Ones that test a draft as well must share it, or the
  // same tests would run twice.
  const folder = new URL('../../.github/workflows/', import.meta.url)
  let skipping = 0
  for (const name of readdirSync(folder)) {
    const text = readFileSync(new URL(name, folder), 'utf8')
    const group = /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: .*pull_request/m.exec(text)?.[1]
    if (!group) continue
    // Jobs that need another one are skipped along with it.
    const first = text
      .split(/^jobs:\n/m)[1]
      .split(/^ {2}(?=[\w-]+:\n)/m)
      .filter((job) => /^[\w-]+:\n/.test(job) && !/^ {4}needs:/m.test(job))
    const own = group.includes('github.event.pull_request.draft')
    for (const job of first)
      assert.equal(
        /^ {4}if: .*!github\.event\.pull_request\.draft/m.test(job),
        own,
        `${name}: 초안을 건너뛰는 작업과 취소 그룹이 맞지 않습니다`,
      )
    if (own) skipping++
  }
  assert.ok(skipping)
})
