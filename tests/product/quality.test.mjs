import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  checkMigrations,
  checkHistory,
  checkQA,
  scope,
  checkApi,
  openOverlaps,
} from '../../scripts/quality-rules.mjs'
import { changedScreens, checkUIEvidence } from '../../scripts/ui-evidence.mjs'
import { developmentPort, acquireTestLock } from '../../scripts/local-runtime.mjs'
import { lastReview, marker, reviewed, reviewNote, reviewTrigger } from '../../scripts/review-hook.mjs'

test('SQL 중복·누락·기존 변경·시범판 이전 누락을 차단한다', () => {
  const files = Array.from({ length: 9 }, (_, i) => '00' + (i + 1) + '-schema.sql')
  const plan = { '008': [files[7]], '009': [files[8]] }
  const check = (names, plans = plan) =>
    checkMigrations(names, files.slice(0, -1), plans, { '008': [files[7]] })
  check(files)
  for (const names of [
    [...files, '009-another.sql'],
    files.slice(1),
    [...files, '011-gap.sql'],
    [...files, '010-unplanned.sql'],
    files.with(0, '001-other.sql'),
  ])
    assert.throws(() => check(names))
  assert.throws(() => check(files, { '009': files.slice(7) }))
})
test('열린 PR과 같은 SQL 번호, 설계서 이력, 같은 파일을 찾는다', () => {
  const mine = [
    'apps/server/sql/026-room-preferences.sql',
    'apps/web/src/product/workspace-chat.tsx',
    'docs/working-agreements.md',
  ]
  const pulls = [
    {
      number: 48,
      title: '초대',
      files: ['apps/server/sql/026-chat-invite.sql', 'docs/working-agreements.md'],
    },
    {
      number: 60,
      title: '공지',
      files: ['apps/server/sql/027-notice.sql', 'apps/web/src/product/workspace-chat.tsx'],
    },
    { number: 50, title: '캡처', files: ['apps/web/src/product/capture.tsx'] },
  ]
  assert.deepEqual(openOverlaps(mine, pulls), [
    {
      number: 48,
      title: '초대',
      sql: ['026'],
      same: ['026'],
      history: true,
      shared: ['docs/working-agreements.md'],
    },
    {
      number: 60,
      title: '공지',
      sql: ['027'],
      same: [],
      history: false,
      shared: ['apps/web/src/product/workspace-chat.tsx'],
    },
  ])
  // Without new SQL of our own, other PRs' SQL is not reported.
  assert.deepEqual(openOverlaps(['apps/web/src/product/capture.tsx'], pulls.slice(0, 1)), [])
})
test('설계 이력 보존과 버전 증분, PR 연결을 함께 확인한다', () => {
  const history = (...versions) =>
    '## 설계서 확정 이력\n' +
    versions
      .map((v) => '| v' + v + ' | 2026-12-16 | 기준 | [#1](https://github.com/dhkim1522/mingle/pull/1) |')
      .join('\n')
  const base = history('1.0')
  checkHistory(base, history('2.0', '1.1', '1.0'))
  for (const invalid of [
    history('1.0', '1.0'),
    history('1.2', '1.0'),
    base.replace('기준', '수정'),
    history('1.1', '1.0').replace('#1', '#2'),
  ])
    assert.throws(() => checkHistory(base, invalid))
})
test('기존 API 경로 삭제와 필수 요청 속성 추가를 탐지한다', () => {
  const api = (required) => ({
    paths: {
      '/x': {
        post: {
          operationId: 'write',
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } },
          },
        },
      },
    },
    components: { schemas: { Input: { required } } },
  })
  checkApi(api(['x']), api([]))
  const changed = api([])
  changed.paths['/x'].post.parameters = [{ in: 'query', name: 'team', required: true }]
  assert.throws(() => checkApi(api([]), changed), /필수 매개변수/)
  const nested = (keys) => {
    const doc = api([])
    doc.components.schemas.Input.properties = { child: { required: keys } }
    return doc
  }
  assert.throws(() => checkApi(nested([]), nested(['field'])), /필수 필드/)
  assert.throws(() => checkApi(api([]), api(['new'])))
  assert.throws(() => checkApi(api([]), { paths: {} }))
})
test('복합 변경에는 관련 절차를 합치고 연결되지 않은 검사만으로 통과하지 않는다', () => {
  const paths = ['apps/web/src/product/board-drag.ts', 'apps/server/sql/013-test.sql']
  const result = scope(paths)
  for (const name of ['ui', 'feature', 'backend', 'security', 'db', 'qa'])
    assert.ok(result.skills.includes('mingle-' + name))
  assert.ok(result.tasks.includes('test:functional') && result.tasks.includes('test:rendering'))
  assert.ok(!scope(['README.md']).tasks.includes('test:functional'))
  const mockup = 'docs/design/draft-mockups-expansion.html'
  assert.deepEqual(scope([mockup, 'docs/handoff.md']).tasks, ['typecheck', 'lint'])
  for (const path of [
    'docs/design/mingle-v1/work.js',
    'docs/design/review.html',
    'apps/web/src/product/main.tsx',
  ])
    assert.ok(scope([mockup, path]).tasks.includes('test:layout'), path)
  const file = 'tests/product/business.mjs'
  assert.throws(() => checkQA([...paths, file], new Set()))
  assert.throws(() => checkQA([...paths, file], new Set([file])), /화면 동작/)
  assert.throws(() => checkQA(['tests/product/tenant.mjs'], new Set()), /실행되지/)
  assert.throws(() => checkQA(['tests/product/orphan.test.mjs'], new Set()))
  checkQA([...paths, file, 'tests/product/layout.mjs'], new Set([file, 'tests/product/layout.mjs']))
})
test('화면 동작과 초기 진입, 실제 설계 변경 ID와 검증 결과를 대조한다', () => {
  const record = [
    '- 화면 ID: home',
    '- 기존·변경 비교 시안: 2026-12-15 홈 시안 1440px·390px',
    '- 확정 구분: 사전 확정',
    '- 사용자 확정 범위: 순서',
    '- 구현 후 검증: 두 화면 순서 확인',
  ].join('\n')
  const changes = changedScreens([], 'home|이전', 'home|변경')
  for (const path of ['board-drag.ts', 'entry.ts', 'main.tsx']) {
    const check = (body) => checkUIEvidence(['apps/web/src/product/' + path], body, changes)
    check(record)
    for (const value of [
      null,
      record.replace('home', 'unknown'),
      record.replace('home', 'members'),
      record.replace('두 화면 순서 확인', '대기'),
      record.replace('2026-12-15 홈 시안', ''),
    ])
      assert.throws(() => check(value))
  }
  checkUIEvidence(['sites/landing/view.js'], record.replace('home', 'sites/landing'))
  assert.throws(() => checkUIEvidence(['sites/landing/view.js'], record))
})
test('개발 포트 범위와 동시 검사 잠금을 검증한다', async () => {
  assert.equal(developmentPort({}), 49840)
  assert.equal(developmentPort({ MINGLE_DEV_PORT: '51965' }), 51965)
  for (const value of ['49850', '65535', '49901', 'xxx'])
    assert.throws(() => developmentPort({ MINGLE_DEV_PORT: value }))
  const lock = await acquireTestLock(0)
  try {
    await assert.rejects(acquireTestLock(lock.address().port), /다른 제품 검사/)
  } finally {
    lock.close()
  }
})
test('공통 절차에서 안내한 검사 명령을 실제로 실행할 수 있다', () => {
  const scripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts
  for (const name of ['agent', 'scope', 'db', 'api', 'policy', 'qa', 'integration'])
    assert.equal(scripts[name + ':check'], 'node scripts/quality.mjs ' + name)
  for (const name of [
    'backend',
    'db',
    'infra',
    'security',
    'integration',
    'qa',
    'start',
    'pr',
    'feature',
    'ui',
  ]) {
    const source = readFileSync('.agents/skills/mingle-' + name + '/SKILL.md', 'utf8')
    for (const [, command] of source.matchAll(/pnpm run ([a-z:-]+)/g)) assert.ok(scripts[command], command)
  }
})

test('PR 공유와 열린 PR 갱신 명령만 독립 리뷰 대상으로 판별한다', () => {
  for (const command of [
    'gh pr create --title x --body y',
    'git push -u origin feat/x && gh pr create --fill',
    'gh pr ready 60',
    'gh -R dhkim1522/mingle pr create --fill',
    'GH_PROMPT_DISABLED=1 gh pr new --fill',
    '(gh pr create --fill)',
    'sh -lc "gh pr create --fill"',
    'gh pr create --title x --body "use -d flag"',
  ])
    assert.equal(reviewTrigger(command), 'share', command)
  for (const command of [
    'git push',
    'git push -u origin feat/x',
    'git -C ../mingle push origin HEAD',
    '& git.exe push',
    'env GH_TOKEN=x /usr/bin/git push',
    "cat > note.md <<'EOF'\nok\nEOF\ngit push",
    'pnpm run test:guards && git push',
    'git push -u origin feat/x && gh pr create --draft --fill',
    "bash -c 'git push'",
    'cd x && /bin/zsh -c "pnpm run lint && git push"',
    "sudo bash -c 'git push'",
    "env A=1 bash --login -c 'git push'",
  ])
    assert.equal(reviewTrigger(command), 'push', command)
  for (const command of [
    'gh pr create --draft --fill',
    'gh pr create -d',
    'gh pr ready 60 --undo',
    'gh pr view 60',
    'git push --dry-run',
    'git push origin --delete feat/x',
    'git pull',
    'echo gh pr create',
    'echo git push',
    'git commit -m "a\ngh pr create later\ngit push"',
    "cat > review.md <<'EOF'\n발견: (gh pr create 차단; git push\nEOF",
    'git commit -F - <<EOF\r\n제목\r\ngit push 전 확인\r\nEOF',
    'cat <<<"gh pr create"',
    "bash -c 'git push --dry-run'",
    'git commit -m "fix: bash -c \'git push\' 처리"',
    "echo 'bash -c git push'",
  ])
    assert.equal(reviewTrigger(command), null, command)
})

test('저장소 접근 권한이 있는 사람의 같은 커밋 리뷰가 있으면 다시 안내하지 않는다', () => {
  const sha = 'abc1234' + 'f'.repeat(33)
  const review = (commit, authorAssociation = 'OWNER') => ({
    authorAssociation,
    body: marker + '\n독립 리뷰 · 커밋 ' + commit + ' · 판정: 통과',
  })
  assert.ok(reviewed([review('abc1234')], sha))
  assert.ok(reviewed([review('abc1234', 'COLLABORATOR')], sha))
  assert.ok(!reviewed([review('abc1234', 'NONE')], sha), '권한 없는 사람의 코멘트')
  assert.ok(
    !reviewed([{ authorAssociation: 'OWNER', body: '독립 리뷰 · 커밋 abc1234' }], sha),
    '표시 없는 일반 코멘트',
  )
  assert.ok(!reviewed([review('0000000')], sha), '이전 커밋 리뷰')
  assert.equal(lastReview([review('0000000'), review('1111111', 'NONE'), review('2222222')]), '2222222')
  assert.equal(lastReview([]), null)
  const first = reviewNote({ number: 64, headRefOid: sha })
  for (const part of ['PR #64', 'abc1234', 'mingle-review/SKILL.md', 'mingle-reviewer', 'PR 전체'])
    assert.ok(first.includes(part), part)
  const again = reviewNote({ number: 64, headRefOid: sha }, '2222222')
  for (const part of ['2222222 이후 바뀐 부분', '두 번']) assert.ok(again.includes(part), part)
})
