import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { isNote } from '../../scripts/copy-rules.mjs'
import { hookAnswer, problems, recordOf, sharedPages } from '../../scripts/mockup-check.mjs'

const side = (side, width, text = [], rest = {}) => ({ scene: '회사 등록', side, width, text, ...rest })
const pair = (before, after) =>
  ['1440', '390'].flatMap((w) => [side('before', w, before), side('after', w, after)])

test('기존 화면에 없던 설명 문구는 지우거나 이유를 적어야 한다', () => {
  const note = '회사 이름으로 추천한 코드예요.'
  const kept = '저장하면 다시 로그인해야 해요.'
  assert.deepEqual(problems({ sides: pair([kept], ['회사 코드', kept]) }, isNote), [])
  assert.match(problems({ sides: pair([kept], [kept, note]) }, isNote).join(), /새 설명 문구/)
  assert.match(problems({ sides: pair([], [note]), reasons: { [note]: '필요' } }, isNote).join(), /이유/)
  const reasons = { [note]: '지우면 이미 쓰는 코드로 잘못 알고 고칩니다' }
  assert.deepEqual(problems({ sides: pair([], [note]), reasons }, isNote), [])
})

test('PC·모바일의 기존·변경 화면이 모두 있어야 한다', () => {
  assert.match(problems({ sides: [] }, isNote).join(), /data-mockup/)
  assert.match(problems({ sides: pair([], []).slice(0, 2) }, isNote).join(), /기존 390px.*변경 390px/)
  assert.match(problems({ sides: pair([], []), unmarked: 1 }, isNote).join(), /큰 그림/)
  assert.match(problems({ sides: pair([], null) }, isNote).join(), /data-text/)
  const fresh = ['1440', '390'].map((w) => side('after', w, [], { fresh: true }))
  assert.deepEqual(problems({ sides: fresh }, isNote), [])
})

test('훅은 검사하지 않았거나 검사 뒤 바뀐 시안만 막는다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mingle-mockup-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'pick.html')
  const answer = (message) => hookAnswer({ last_assistant_message: message })
  const message = `시안입니다.\n\n\`${file}\``
  assert.equal(answer(message), null, '없는 파일')
  writeFileSync(file, '<p>시안</p>')
  assert.equal(answer(message).decision, 'block')
  assert.match(answer(message).reason, /mockup:check/)
  const sha256 = createHash('sha256').update('<p>시안</p>').digest('hex')
  writeFileSync(recordOf(file), JSON.stringify({ sha256 }))
  assert.equal(answer(message), null, '통과한 시안')
  writeFileSync(file, '<p>고친 시안</p>')
  assert.match(answer(message).reason, /바뀌었습니다/)
  assert.equal(hookAnswer({}), null)
  const run = (input) =>
    execFileSync(process.execPath, ['scripts/mockup-check.mjs', 'hook'], { input }).toString()
  assert.equal(JSON.parse(run(JSON.stringify({ last_assistant_message: message }))).decision, 'block')
  assert.equal(run('not json'), '')
})

test('저장소 파일과 웹 주소는 시안으로 보지 않는다', () => {
  assert.deepEqual(
    sharedPages(
      `https://example.com/a.html docs/design/x.html ${resolve('docs/design/mingle-v1/index.html')}`,
    ),
    [],
  )
  if (process.platform !== 'win32')
    assert.deepEqual(sharedPages('[시안](/tmp/a/b.html), file:///tmp/c.html 와 **/tmp/d.html**.'), [
      '/tmp/a/b.html',
      '/tmp/c.html',
      '/tmp/d.html',
    ])
  if (process.platform !== 'win32')
    assert.deepEqual(
      sharedPages('경로:/tmp/a.html `/tmp/내 시안/b.html` ~/c.html file:///tmp/%E0%A4%A.html'),
      ['/tmp/a.html', join(homedir(), 'c.html'), '/tmp/내 시안/b.html'],
    )
})
