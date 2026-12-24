import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changes,
  conflictMessage,
  credited,
  editorOf,
  markText,
  merge,
  mergedMessage,
  part,
} from '../../apps/web/src/product/edit-merge.ts'

const base = {
  title: '견적',
  note: '',
  start: '1일',
  due: '3일',
  zone: 'Seoul',
  people: ['a', 'b'],
  open: ['t1'],
}
const parts = [
  part('title', '제목', (item) => item.title),
  part('note', '설명', (item) => item.note || '없음'),
  {
    keys: ['start', 'due'],
    carries: ['zone'],
    fields: [
      { id: 'start', label: '시작일', text: (item) => item.start },
      { id: 'due', label: '마감일', text: (item) => item.due },
    ],
  },
  part('people', '참석자', (item) => item.people.join(',')),
  { ...part('open', '공개 대상', (item) => item.open.join(',')), confirm: true },
]
const run = (mine, latest, options) =>
  merge(parts, { base, mine: { ...base, ...mine }, latest: { ...base, ...latest }, ...options })
const marked = (result) => result.marks.map(({ id, text }) => [id, text])
const member = {
  version: 2,
  etag: '2',
  updatedBy: { kind: 'member', membershipId: 'm', displayName: '이윤서' },
}

test('sends only what changed, and a linked group whole', () => {
  assert.deepEqual(changes(parts, base, { ...base, people: ['b', 'a'], note: undefined }), {})
  assert.deepEqual(changes(parts, base, { ...base, title: '새 견적' }), { title: '새 견적' })
  assert.deepEqual(changes(parts, base, { ...base, due: '9일' }), { start: '1일', due: '9일', zone: 'Seoul' })
})

test('fits together edits of different fields', () => {
  const result = run({ title: '새 견적' }, { due: '9일', people: ['a'] })
  assert.deepEqual(result.marks, [])
  assert.deepEqual(result.values, { ...base, title: '새 견적', due: '9일', people: ['a'] })
  // The same edit twice is not a conflict.
  assert.deepEqual(run({ due: '9일' }, { due: '9일' }).marks, [])
})

test('keeps my value and marks the overlapping one', () => {
  const result = run({ title: '내 제목', note: '메모' }, { title: '상대 제목' })
  assert.deepEqual(marked(result), [['title', '상대 제목']])
  assert.equal(result.values.title, '내 제목')
  assert.equal(result.values.note, '메모')
  assert.deepEqual(marked(run({ title: 'ㄱ', note: 'ㄴ' }, { title: 'ㄷ', note: 'ㄹ' })), [
    ['title', 'ㄷ'],
    ['note', 'ㄹ'],
  ])
})

test('never mixes the two halves of a linked group', () => {
  // I moved the due date and they moved the start: both dates are mine, both differences are shown.
  const result = run({ due: '9일' }, { start: '2일' })
  assert.deepEqual([result.values.start, result.values.due], ['1일', '9일'])
  assert.deepEqual(marked(result), [
    ['start', '2일'],
    ['due', '3일'],
  ])
  // An overlap no control can show is still marked.
  const hidden = [{ ...parts[2], fields: parts[2].fields.map((f) => ({ ...f, differs: () => false })) }]
  const quiet = merge(hidden, { base, mine: { ...base, due: '9일' }, latest: { ...base, due: '8일' } })
  assert.deepEqual(marked(quiet), [['due', '8일']])
})

test('asks before saving into an audience someone else changed', () => {
  const theirs = run({ title: '새 견적' }, { open: ['t2'] })
  assert.deepEqual(theirs.marks, [{ id: 'open', label: '공개 대상', text: 't1', previous: true }])
  assert.deepEqual(theirs.values.open, ['t2'])
  const both = run({ open: ['t3'] }, { open: ['t2'] })
  assert.deepEqual(both.marks, [{ id: 'open', label: '공개 대상', text: 't2', previous: false }])
  assert.deepEqual(both.values.open, ['t3'])
  // Choosing the same audience is an answer already.
  assert.deepEqual(run({ open: ['t2'] }, { open: ['t2'] }).marks, [])
})

test('marks every change of theirs when a form never merges by itself', () => {
  const every = { every: true }
  const other = run({ title: '새 견적' }, { note: '상대 메모' }, every)
  assert.deepEqual(other.marks, [{ id: 'note', label: '설명', text: '없음', previous: true }])
  assert.deepEqual([other.values.title, other.values.note], ['새 견적', '상대 메모'])
  const mixed = run({ title: 'ㄱ' }, { title: 'ㄴ', note: '상대 메모' }, every)
  assert.deepEqual(
    mixed.marks.map(({ id, text, previous }) => [id, text, previous]),
    [
      ['title', 'ㄴ', false],
      ['note', '없음', true],
    ],
  )
  // The same value still came from someone else, so show what it replaced.
  assert.deepEqual(run({ title: 'ㄱ' }, { title: 'ㄱ' }, every).marks, [
    { id: 'title', label: '제목', text: '견적', previous: true },
  ])
  // Of a linked group only the controls that changed. Nothing changed, nothing to look at.
  assert.deepEqual(marked(run({}, { due: '9일' }, every)), [['due', '3일']])
  assert.deepEqual(run({ title: 'ㄱ' }, {}, every).marks, [])
})

test('marks every unsaved edit of mine once the item is locked', () => {
  assert.deepEqual(marked(run({ title: '새 견적' }, { open: ['t2'] }, { locked: true })), [['title', '견적']])
  assert.deepEqual(run({}, { title: '취소됨' }, { locked: true }).marks, [])
})

test('words name the person only when the server knows', () => {
  const [mark] = run({ due: '9일' }, { due: '8일' }).marks
  const [title] = run({ title: 'ㄱ' }, { title: 'ㄴ' }).marks
  const [open] = run({}, { open: ['t2'] }).marks
  const owner = { version: 2, etag: '2', updatedBy: { kind: 'owner', displayName: '플랫폼 운영자' } }
  assert.deepEqual([member, owner, { etag: '2' }].map(editorOf), [
    '이윤서님이',
    '플랫폼 운영자가',
    '다른 사람이',
  ])
  assert.equal(conflictMessage([mark], member), '이윤서님이 먼저 수정했어요. 마감일을 확인해 주세요.')
  assert.equal(conflictMessage([title], { etag: '2' }), '다른 사람이 먼저 수정했어요. 제목을 확인해 주세요.')
  assert.equal(
    conflictMessage([mark, title], member),
    '이윤서님이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.',
  )
  assert.equal(
    conflictMessage([open], member),
    '이윤서님이 공개 대상을 수정했어요. 확인한 뒤 다시 저장해 주세요.',
  )
  assert.equal(markText(mark, member), '이윤서님이 저장한 값 · 8일')
  assert.equal(markText(mark, { etag: '2' }), '먼저 저장된 값 · 8일')
  assert.equal(markText(open, member), '바꾸기 전 값 · t1')
  assert.equal(mergedMessage(member), '이윤서님이 바꾼 내용과 합쳐 저장했어요.')
})

test('credits a person only for the single save since the version I saw', () => {
  const [mark] = run({ due: '9일' }, { due: '8일' }).marks
  const [open] = run({}, { open: ['t2'] }).marks
  assert.equal(credited({ version: 1, etag: '1' }, member), member)
  const latest = credited({ version: 1, etag: '1' }, { ...member, version: 3 })
  assert.equal(latest.version, 3)
  assert.equal(conflictMessage([mark], latest), '다른 사람이 먼저 수정했어요. 마감일을 확인해 주세요.')
  assert.equal(
    conflictMessage([open], latest),
    '다른 사람이 공개 대상을 수정했어요. 확인한 뒤 다시 저장해 주세요.',
  )
  assert.equal(markText(mark, latest), '먼저 저장된 값 · 8일')
  assert.equal(mergedMessage(latest), '다른 사람이 바꾼 내용과 합쳐 저장했어요.')
})
