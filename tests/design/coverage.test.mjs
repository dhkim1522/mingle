import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { layout, modes, typeScale } from '../../packages/design-tokens/src/index.ts'
import { themes } from '../../packages/themes/src/index.ts'
import { coverage } from '../../packages/ui/src/coverage.ts'

const source = readFileSync(new URL('../../docs/design/review.html', import.meta.url), 'utf8')
const previewIds = [1, 2, 3, 4, 7, 49, 55, 91, 92, 93, 94]
const componentNames = new Set([
  'Button',
  'IconButton',
  'Avatar',
  'Badge',
  'Input',
  'FilePicker',
  'Textarea',
  'Select',
  'Checkbox',
  'Switch',
  'Slider',
  'Modal',
  'MessageBubble',
  'Mention',
  'Composer',
  'TaskCard',
  'ScheduleItem',
  'UpdateInfo',
  'OrgTree',
  'ApprovalLine',
  'AttendanceCard',
  'DataTable',
  'SearchField',
  'EmptyState',
  'Skeleton',
  'Toast',
  'Tooltip',
  'Tabs',
  'Pagination',
  'Notice',
  'AppShell',
  'ManagementLayout',
  'Drawer',
  'ThemePicker',
])

test('화면 1~114를 원본 번호와 제목 그대로 한 번씩 오름차순으로 제공한다', () => {
  // The slide order follows the review flow. The numeric ID is the stable key.
  const titles = new Map()
  for (const [tag] of source.matchAll(/<div\b[^>]*\bclass="slide"[^>]*>/g)) {
    const id = Number(tag.match(/\sid="s(\d+)"/)?.[1])
    const label = tag.match(/\sdata-label="\s*(\d+)\s*\/\s*([^"]+)"/)
    assert.ok(label, `화면 ${id}의 제목이 없습니다`)
    assert.equal(id, Number(label[1]), `제목과 화면 번호가 다릅니다. ${label[0]}`)
    assert.ok(!titles.has(id), `검토본에 화면 ${id}가 중복되었습니다`)
    titles.set(id, label[2].trim())
  }

  assert.equal(titles.size, 114)
  assert.deepEqual(
    coverage.map(({ id }) => id),
    Array.from({ length: 114 }, (_, i) => i + 1),
  )
  for (const { id, title } of coverage) {
    assert.equal(title, titles.get(id), `화면 ${id}의 제목을 확인하세요`)
  }
})

test('원본 갤러리에서 각 화면에 지정한 분류를 유지한다', () => {
  // Read the JSON literal only. The prototype's scripts do not run in this test.
  const groups = source.match(/^const\s+groups\s*=\s*(\{.*?\})\s*;?$/m)
  assert.ok(groups, '검토본의 화면 분류를 찾을 수 없습니다')
  const byId = new Map()
  for (const [group, ids] of Object.entries(JSON.parse(groups[1]))) {
    for (const id of ids) {
      assert.ok(!byId.has(id), `원본의 여러 분류에 화면 ${id}가 들어 있습니다`)
      byId.set(id, group)
    }
  }
  assert.equal(byId.size, coverage.length)
  for (const { id, group } of coverage) {
    assert.equal(group, byId.get(id), `화면 ${id}의 분류가 다릅니다`)
  }
})

test('제공한 11개 화면만 프리뷰로 표시하고 나머지는 설계 연결로 구분한다', () => {
  for (const { id, status } of coverage) {
    assert.equal(status, previewIds.includes(id) ? 'preview' : 'mapped', `화면 ${id}`)
  }
})

test('모든 화면에 디자인 시스템 구성요소를 중복 없이 연결한다', () => {
  for (const { id, components } of coverage) {
    assert.ok(Array.isArray(components) && components.length > 0, `화면 ${id}의 연결 누락`)
    assert.equal(new Set(components).size, components.length, `화면 ${id}의 중복 연결`)
    for (const name of components) {
      assert.ok(componentNames.has(name), `화면 ${id}에 알 수 없는 구성요소 ${name}`)
    }
  }
})

test('대표 시안과 역할별 화면의 주요 구성요소가 유지된다', () => {
  const byId = new Map(coverage.map(({ id, components }) => [id, components]))
  const expect = (id, component) => {
    assert.ok(byId.get(id)?.includes(component), `화면 ${id}에 ${component} 연결 누락`)
  }
  expect(1, 'MessageBubble')
  expect(1, 'Composer')
  expect(2, 'Drawer')
  expect(3, 'TaskCard')
  expect(4, 'ScheduleItem')
  for (const id of [14, 88]) expect(id, 'UpdateInfo')
  expect(7, 'ApprovalLine')
  expect(9, 'OrgTree')
  for (const id of [49, 55, 108]) expect(id, 'ManagementLayout')
  for (const id of [50, 51, 52]) expect(id, 'Switch')
  for (const id of [91, 92, 93, 94]) expect(id, 'AttendanceCard')
  for (const id of [87, 111]) expect(id, 'TaskCard')
  assert.ok(!byId.get(87).includes('MessageBubble'), '대화 비참여자에게는 업무만 표시합니다')
})

test('제품에서 사용하는 글자 위계와 색상은 승인된 v1 기준을 따른다', () => {
  const guide = JSON.parse(
    readFileSync(new URL('../../docs/design/mingle-v1/tokens.json', import.meta.url), 'utf8'),
  )
  const roles = { heading: 'intro', item: 'group', row: 'name', meta: 'helper', tag: 'caption' }
  for (const id of [
    'page',
    'modal',
    'heading',
    'section',
    'item',
    'row',
    'body',
    'message',
    'label',
    'input',
    'meta',
    'tag',
    'action',
    'tab',
  ]) {
    const token = typeScale.find((t) => t.role === (roles[id] ?? id))
    const spec = guide.typography[id]
    assert.ok(token, id)
    assert.deepEqual(
      [token.size, token.mobile, token.weight, token.line],
      [spec.pc, spec.mobile, spec.weight, Number((spec.pc * spec.lineHeight).toFixed(3))],
      id,
    )
  }
  const aliases = {
    card: 'surface',
    stroke: 'line',
    fieldBorder: 'field-line',
    buttonBorder: 'button-line',
    secondary: 'button-ink',
    secondaryBg: 'soft',
    invalidBorder: 'error-line',
  }
  const palette = {
    ...modes.light,
    primary: themes.lilac.accent,
    link: themes.lilac.ink,
    selected: themes.lilac.soft,
  }
  for (const [name, hex] of Object.entries(guide.colors))
    assert.equal(palette[aliases[name] ?? name], hex, name)
  for (const [name, state] of Object.entries(guide.states)) {
    const key = name === 'pink' ? 'rose' : name
    assert.equal(palette[key], state.text)
    assert.equal(palette[key + '-bg'], state.background)
  }
  for (const [name, hex] of Object.entries(guide.themes)) assert.equal(themes[name].accent, hex)
  assert.equal(layout.nav, 95)
  assert.equal(layout.management, 240)
})
