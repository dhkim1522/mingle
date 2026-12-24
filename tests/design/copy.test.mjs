import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isNote, notesIn } from '../../scripts/copy-rules.mjs'

// Screens carry no explanatory copy by default (docs/working-agreements.md#설명-문구). copy-list.json fixes what
// is on screen today. A new sentence needs an entry under `added` with what a user would get wrong without it.
// `existing` may only shrink: lower the number below by the lines you removed.
const existingLines = 265

const list = JSON.parse(readFileSync('tests/design/copy-list.json', 'utf8'))
const files = execFileSync('git', [
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
  'apps/web/src/product/*.tsx',
  'packages/ui/src/*.tsx',
])
  .toString()
  .split('\n')
  .filter((f) => f && !/\.(?:test|stories)\.tsx$/.test(f))

test('제품 화면에 이유 없는 새 설명 문구가 없다', () => {
  const problems = []
  for (const file of new Set([...files, ...Object.keys(list.existing), ...Object.keys(list.added)])) {
    const notes = files.includes(file) ? notesIn(readFileSync(file, 'utf8'), file) : []
    const existing = list.existing[file] ?? []
    const added = list.added[file] ?? {}
    for (const note of notes)
      if (!existing.includes(note) && !((added[note] ?? '').trim().length >= 10))
        problems.push(
          `${file}: 새 설명 문구 “${note}”. 지울 수 없으면 copy-list.json의 added에 지웠을 때 사용자가 무엇을 잘못하는지 적으세요.`,
        )
    for (const note of [...existing, ...Object.keys(added)])
      if (!notes.includes(note))
        problems.push(`${file}: 없어진 문구 “${note}”를 copy-list.json에서 지우세요.`)
  }
  assert.deepEqual(problems, [])
})

test('기존 문구 목록은 줄이기만 한다', () => {
  assert.equal(Object.values(list.existing).flat().length, existingLines)
})

test('설명 문장과 입력 규칙만 설명 문구로 본다', () => {
  for (const text of [
    '회사 이름으로 추천한 코드예요.',
    '상위 조직을 고르면 하위 조직도 포함돼요.',
    '영문 소문자로 시작하는 3~32자',
    '8자 이상 입력',
    '본인의 팀은 직접 변경할 수 없어요.',
  ])
    assert.equal(isNote(text), true, text)
  for (const text of [
    '회사 코드',
    '확인 필요',
    '김하늘 · 디자인팀',
    '차감',
    '09:00~18:00 근무',
    '팀마다 다른 값',
    '등록된 팀이 없어요.',
  ])
    assert.equal(isNote(text), false, text)
})

test('화면에 나오는 문구를 찾고 버튼·오류·빈 상태는 뺀다', () => {
  const source = `const View = ({ n, bad }) => <div aria-label="여기를 눌러 주세요">
    <small>{n}명에게 <b>바로</b> 보내요</small>
    <Field hint={bad ? '영문으로 시작해요.' : \`\${n}자까지 쓸 수 있어요.\`} />
    <p>{bad && '저장하면 바뀌어요.'}</p>
    <Button>지금 저장할까요?</Button>
    <FieldError id="x">숫자로 입력해 주세요.</FieldError>
    <Notice tone="danger">저장하지 못했어요.</Notice>
    <p role="alert">다시 시도해 주세요.</p>
    <EmptyState title="아직 업무가 없어요." />
  </div>`
  assert.deepEqual(notesIn(source).sort(), [
    '…명에게 바로 보내요',
    '…자까지 쓸 수 있어요.',
    '영문으로 시작해요.',
    '저장하면 바뀌어요.',
  ])
})
