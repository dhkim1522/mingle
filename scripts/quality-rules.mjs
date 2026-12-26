import assert from 'node:assert/strict'
import { mockups } from './ci-scope.mjs'
import { isProductUI, isSite } from './ui-evidence.mjs'

export function scope(paths) {
  const matches = (pattern) => paths.some((p) => pattern.test(p))
  const site = paths.some(isSite)
  const ui = paths.some(isProductUI) || site
  // Saved mockups are read by people only, so they need no design or screen checks.
  const design = paths.some(
    (p) =>
      !mockups.test(p) &&
      /^(docs\/design\/|packages\/(ui|icons|design-tokens|themes|assets)\/|apps\/(storybook|web\/src\/previews)\/|tests\/design\/|scripts\/(design-screens|png-optimize|tokens|handbook|ui-evidence)\.)/.test(
        p,
      ),
  )
  const db = matches(
    /^(apps\/server\/sql\/|infra\/(pilot\.mjs|upgrades\.json)|docs\/architecture\/(storage|migration)\.md)/,
  )
  const contract = matches(/^(docs\/architecture\/openapi\.yaml|packages\/contracts\/)/)
  const backend = db || contract || matches(/^apps\/server\//)
  const security =
    backend || matches(/(credentials|password|auth|permission|access|account|session|privacy)/i)
  const infra = matches(
    /^(infra\/|render\.yaml|Dockerfile|\.github\/workflows\/|scripts\/(local-runtime|product-dev)\.)/,
  )
  const runtime = matches(
    /^(apps\/(server|web)\/|packages\/|tests\/product\/|scripts\/(local-runtime|product-dev)\.|(pnpm-lock\.yaml|package\.json)$)/,
  )
  const skills = ['start', 'integration', 'qa', 'pr']
  if (backend || ui || runtime) skills.push('feature')
  if (backend) skills.push('backend')
  if (db) skills.push('db')
  if (ui || design) skills.push('ui')
  if (security) skills.push('security')
  if (infra) skills.push('infra')
  const tasks = ['typecheck', 'lint']
  if (design || ui) tasks.push('check')
  if (runtime || backend || ui) tasks.push('test:functional')
  if (ui || design || matches(/^tests\/product\/(layout|visual|rendering)/))
    // Screenshot comparison is off (docs/design/web/visual-checks.md), so the layout run is the check.
    tasks.push('test:rendering', 'test:layout')
  if (backend || infra || ui || matches(/performance/)) tasks.push('test:performance')
  if (infra) tasks.push('test:infra')
  return { skills: skills.map((s) => 'mingle-' + s), tasks }
}

export function checkMigrations(names, previous, plans, priorPlans) {
  const files = [...names].sort()
  for (const [i, name] of files.entries()) {
    assert.match(name, /^\d{3}-[a-z0-9-]+\.sql$/)
    assert.equal(Number(name.slice(0, 3)), i + 1, 'SQL 번호 중복 또는 누락 · ' + name)
  }
  assert.deepEqual(files.slice(0, previous.length), previous, '기존 SQL 삭제·이름 변경')
  for (const [key, group] of Object.entries(priorPlans))
    assert.deepEqual(plans[key], group, '기존 이전 계획 변경 · ' + key)
  const ordered = Object.keys(plans).sort()
  for (const v of ordered) {
    assert.match(v, /^\d{3}$/)
    assert.ok(
      Array.isArray(plans[v]) && plans[v].length && plans[v].at(-1).startsWith(v + '-'),
      '이전 목표 번호 · ' + v,
    )
  }
  // 001–007 form the original schema, 008 is the first supported upgrade.
  assert.deepEqual(
    ordered.flatMap((v) => plans[v]),
    files.slice(7),
    '시범판 이전 계획 누락 또는 순서 오류',
  )
}

// Open PRs are checked against main only, so a shared SQL number or common file only shows up after one merges.
export function openOverlaps(mine, pulls) {
  const sql = (p) => /^apps\/server\/sql\/(\d{3})-[^/]+\.sql$/.exec(p)?.[1]
  const own = new Set(mine.map(sql).filter(Boolean))
  return pulls
    .map(({ number, title, files }) => {
      const numbers = [...new Set(files.map(sql).filter(Boolean))].sort()
      const shared = files.filter((p) => mine.includes(p) && !sql(p))
      return {
        number,
        title,
        sql: own.size ? numbers : [],
        same: numbers.filter((n) => own.has(n)),
        history: shared.includes('docs/working-agreements.md'),
        shared,
      }
    })
    .filter((pr) => pr.sql.length || pr.shared.length)
}

export function checkHistory(before, after) {
  function rows(text) {
    const section = text.split(/^## 설계서 확정 이력\s*$/m)[1]?.split(/^## /m)[0] ?? ''
    return section
      .split('\n')
      .filter((row) => /^\|\s*v/.test(row))
      .reverse()
  }
  const prior = rows(before),
    current = rows(after)
  assert.ok(current.length, '설계서 확정 이력 누락')
  assert.deepEqual(current.slice(0, prior.length), prior, '기존 설계서 이력 변경')
  let major = 0,
    minor = 0
  for (const row of current) {
    const version =
      /^\| v(\d+)\.(\d+) \| \d{4}-\d\d-\d\d \| .+ \| \[#(\d+)\]\(https:\/\/github\.com\/dhkim1522\/mingle\/pull\/\3\) \|$/.exec(
        row,
      )
    assert.ok(version, '설계서 버전·확정일·PR 링크 확인')
    const [, a, b] = version.map(Number)
    assert.ok(
      (a === major && b === minor + 1) || (a === major + 1 && b === 0),
      '설계서 버전 중복 또는 순서 오류 · v' + a + '.' + b,
    )
    major = a
    minor = b
  }
}

export function checkApi(before, after) {
  function resolve(api, obj) {
    return obj?.$ref?.startsWith('#/')
      ? obj.$ref
          .slice(2)
          .split('/')
          .reduce((x, key) => x?.[key], api)
      : obj
  }
  function compare(oldValue, newValue, label, seen = new Map()) {
    const old = resolve(before, oldValue),
      current = resolve(after, newValue)
    if (!current || seen.get(old)?.has(current)) return
    if (!seen.has(old)) seen.set(old, new Set())
    seen.get(old).add(current)
    for (const key of current.required ?? [])
      assert.ok(old?.required?.includes(key), '요청 필수 필드 추가 · ' + label + '.' + key)
    for (const key of Object.keys(old?.properties ?? {})) {
      compare(old.properties[key], current.properties?.[key], label + '.' + key, seen)
    }
    if (old?.items) compare(old.items, current.items, label + '[]', seen)
  }
  function mandatory(api, path, method) {
    const item = api.paths[path]
    const params = [...(item.parameters ?? []), ...(item[method].parameters ?? [])].map((p) =>
      resolve(api, p),
    )
    return new Set(params.filter((p) => p?.required).map((p) => p.in + ':' + p.name))
  }
  for (const [path, methods] of Object.entries(before.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!op.operationId) continue
      const next = after.paths[path]?.[method]
      assert.equal(next?.operationId, op.operationId, 'API 경로·작업 ID 호환성 · ' + op.operationId)
      const old = resolve(before, op.requestBody),
        current = resolve(after, next.requestBody)
      compare(
        old?.content?.['application/json']?.schema,
        current?.content?.['application/json']?.schema,
        op.operationId,
      )
      if (current?.required) assert.ok(old?.required, '요청 본문 필수 변경 · ' + op.operationId)
      const required = mandatory(before, path, method)
      for (const key of mandatory(after, path, method))
        assert.ok(required.has(key), '필수 매개변수 추가 · ' + op.operationId + ' ' + key)
      for (const code of Object.keys(op.responses ?? {}).filter((c) => c.startsWith('2')))
        assert.ok(next.responses?.[code], '성공 응답 삭제 · ' + op.operationId)
    }
  }
}

export function checkQA(paths, registered, browserTests = new Set(['tests/product/layout.mjs'])) {
  const changed = (pattern) => paths.some((p) => pattern.test(p))
  const tests = paths.filter((p) => registered.has(p))
  const backend = changed(
    /^(apps\/server\/(src|sql)\/|docs\/architecture\/openapi\.yaml|packages\/contracts\/)/,
  )
  const ui = paths.some(isProductUI) || paths.some(isSite)
  const serverTests = tests.filter(
    (p) =>
      p.startsWith('tests/product/') &&
      !/(guards|agent-instructions|quality|visual|layout|rendering|dev-check|db-latency|check\.mjs)/.test(p),
  )
  if (backend) assert.ok(serverTests.length, '서버 변경의 실행 가능한 제품 회귀 검사가 필요합니다.')
  if (ui)
    assert.ok(
      tests.some((p) => browserTests.has(p) && (!backend || serverTests.some((other) => other !== p))),
      '화면 동작 회귀 검사를 별도로 연결하세요.',
    )
  for (const p of paths.filter((p) => /^tests\/product\/.*\.mjs$/.test(p)))
    assert.ok(registered.has(p), '실행되지 않는 테스트 · ' + p)
}
