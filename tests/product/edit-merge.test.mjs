import assert from 'node:assert/strict'
import test from 'node:test'
import { changes, each, merge } from '../../apps/web/src/product/edit-merge.ts'

const base = {
  title: '견적',
  note: '',
  start: '1일',
  due: '3일',
  zone: 'Seoul',
  people: ['a', 'b'],
  open: ['t1'],
}
const parts = [...each('title', 'note', 'people', 'open'), { keys: ['start', 'due'], carries: ['zone'] }]
const run = (mine, latest) =>
  merge(parts, { base, mine: { ...base, ...mine }, latest: { ...base, ...latest } })

test('sends only what changed, and a linked group whole', () => {
  assert.deepEqual(changes(parts, base, { ...base, people: ['b', 'a'], note: undefined }), {})
  assert.deepEqual(changes(parts, base, { ...base, title: '새 견적' }), { title: '새 견적' })
  assert.deepEqual(changes(parts, base, { ...base, due: '9일' }), { start: '1일', due: '9일', zone: 'Seoul' })
})

test('fits together edits of different fields', () => {
  const merged = run({ title: '새 견적' }, { due: '9일', people: ['a'] })
  assert.deepEqual(merged, { ...base, title: '새 견적', due: '9일', people: ['a'] })
})

test('keeps my value where both changed the same one', () => {
  const merged = run({ title: '내 제목' }, { title: '상대 제목', note: '상대 메모' })
  assert.deepEqual([merged.title, merged.note], ['내 제목', '상대 메모'])
})

test('never mixes the two halves of a linked group', () => {
  const merged = run({ due: '9일' }, { start: '2일', zone: 'Tokyo' })
  assert.deepEqual([merged.start, merged.due, merged.zone], ['1일', '9일', 'Seoul'])
})

test('never puts back an audience I did not change', () => {
  const merged = run({ title: '새 견적' }, { open: ['t2'] })
  assert.deepEqual(merged.open, ['t2'])
  assert.deepEqual(changes(parts, { ...base, open: ['t2'] }, merged), { title: '새 견적' })
  assert.deepEqual(run({ open: ['t3'] }, { open: ['t2'] }).open, ['t3'])
})
