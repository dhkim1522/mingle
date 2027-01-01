import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import '../../docs/design/mingle-v1/design-system.js'

// One name per role, job and screen (docs/design/design-system.md#역할과-업무-이름). The words to avoid are read
// from the same table people read, so a new name is added in one place: design-system.js.
const { roles, work } = globalThis.designSystem.names

// Words that are also correct somewhere else. Each is checked only in the form that is always wrong.
const inContext = {
  // '플랫폼 운영자' is right. A company may also call a profile '운영자'.
  운영자: /(?<!플랫폼 )운영자(?= 비밀번호|에게)/,
  // A job title a company chose stays, e.g. '디자인팀 · 팀장' or a list of titles.
  팀장: /(?:소속|상위|하위|담당|해당) 팀장|팀장(?=[이가은는을를에의]| (?:미지정|없음|지정|표시|권한))/,
}
export const avoided = [...roles, ...work].flatMap(([name, , words]) =>
  words.map((word) => [word, name, inContext[word] ?? new RegExp(word)]),
)

// The three permissions listed together, and the public landing page, whose wording is decided separately.
const kept = ['인사·근태·휴가', '캘린더부터 전자결재와 근태까지']

// Work is shared with a team, so '소속 팀' and '대상 팀' are right there. Screens that manage people and policies
// deal with divisions as well, so they say '조직'.
const managed =
  /(?:apps\/web\/src\/product\/(?:admin|bulk-accounts|business-|policy-|staff|platform|org-scope|issued-accounts)[^/]*|docs\/design\/mingle-v1\/admin[^/]*)$/
const unit = /(?:소속|대상|담당|같은 이름의) 팀(?!장|원)|팀별/

export function wrongNames(source, file = '') {
  const text = kept.reduce((s, phrase) => s.replaceAll(phrase, ''), source)
  return text
    .split('\n')
    .flatMap((line, i) =>
      /^\s*(?:\/\/|\*|\/\*)/.test(line)
        ? []
        : [...avoided, ...(managed.test(file) ? [['팀', '조직', unit]] : [])]
            .filter(([, , pattern]) => pattern.test(line))
            .map(([word, name]) => `${i + 1}행 ‘${word}’ → ‘${name}’`),
    )
}

// The product, shared UI and the source of the design book. History, research and public pages are not included.
const files = execFileSync('git', [
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
  'apps/web/src',
  'apps/server/src',
  'packages/ui/src',
  'docs/design/mingle-v1/*.js',
  'docs/architecture/openapi.yaml',
  'docs/product/*.md',
])
  .toString()
  .split('\n')
  .filter((f) => /\.(?:tsx?|js|yaml|md)$/.test(f))
  // Generated text, the table itself, and titles copied from the first review book.
  .filter((f) => !/(?:handbook-data|design-system)\.js$|packages\/ui\/src\/coverage\.ts$/.test(f))

test('역할과 업무를 정해진 이름으로만 부른다', () => {
  const problems = files.flatMap((f) => wrongNames(readFileSync(f, 'utf8'), f).map((p) => `${f} ${p}`))
  assert.deepEqual(
    problems,
    [],
    '이름을 바꾸세요. docs/design/design-system.md#역할과-업무-이름\n' + problems.join('\n'),
  )
})

test('같은 말이라도 뜻이 다른 곳은 막지 않는다', () => {
  for (const text of [
    '플랫폼 운영자 비밀번호',
    '디자인팀 · 팀장',
    '관리자 및 인사·근태·휴가 담당 권한',
    '팀 업무',
    '소속 팀 없음',
  ])
    assert.deepEqual(wrongNames(text), [], text)
  for (const text of ['회사 관리자에게 문의', '운영자 비밀번호', '소속 팀장', '근태·휴가', '겸직 팀 추가'])
    assert.equal(wrongNames(text).length, 1, text)
  const admin = 'apps/web/src/product/admin.tsx'
  for (const text of ['대상 팀이 겹쳐요', '같은 이름의 팀은', '팀별 정책']) {
    assert.deepEqual(wrongNames(text), [], text)
    assert.equal(wrongNames(text, admin).length, 1, text)
  }
  assert.deepEqual(wrongNames('팀 업무 변경', admin), [])
})

test('화면에 버전 번호를 보이지 않는다', () => {
  // docs/design/design-system.md: only the app update notice speaks of a version.
  const shown = /버전|\bv\$?\{[^}]*version|['"> ]v['"] ?\+/i
  const found = (source) =>
    source
      .split('\n')
      .filter((line) => !/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(line) && !line.includes('새 버전이 있어요'))
      .filter((line) => shown.test(line))
  assert.equal(found('<Badge>정책 v{policy.version}</Badge>').length, 1)
  assert.equal(found("title + ' · v' + row.version").length, 1)
  assert.equal(found("item.version ? 'v' + item.version : '—'").length, 1)
  assert.deepEqual(
    files
      .filter((f) => f.startsWith('apps/web/src/'))
      .flatMap((f) => found(readFileSync(f, 'utf8')).map((line) => `${f}: ${line.trim()}`)),
    [],
  )
})

test('시각을 24시간제로 적는다', () => {
  // docs/design/design-system.md: 16:48, never 오후 4:48. Names such as 오전 반차 stay.
  const wrong = (source) =>
    [
      ...(source.match(/오[전후] \d{1,2}:\d{2}(?! ~)/g) ?? []),
      // Without an hour cycle the browser writes 오전 and 오후 for Korean.
      ...(source.match(/\{[^{}]*(?:hour: '(?:numeric|2-digit)|timeStyle)[^{}]*\}/g) ?? []).filter(
        (options) => !options.includes("hourCycle: 'h23'"),
      ),
    ].map((found) => found.replace(/\s+/g, ' '))
  assert.equal(wrong('오후 4:48').length, 1)
  assert.equal(wrong("at.toLocaleString('ko-KR', { hour: 'numeric', minute: '2-digit' })").length, 1)
  assert.deepEqual(wrong("[['오전 09:00 ~ 14:00'], '오전 반차']"), [])
  assert.deepEqual(
    files
      // The first review screens are kept as they were.
      .filter((f) => /\.(?:tsx?|js)$/.test(f) && !f.startsWith('apps/web/src/previews/'))
      .flatMap((f) => wrong(readFileSync(f, 'utf8')).map((found) => `${f}: ${found}`)),
    [],
  )
})
