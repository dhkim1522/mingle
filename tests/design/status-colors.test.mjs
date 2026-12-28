import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { statusNames } from '../../apps/web/src/product/status-tones.ts'
import '../../docs/design/mingle-v1/design-system.js'

// One colour per status (docs/design/design-system.md#상태별-색-조합). The product takes it from
// status-tones.ts. The design book draws its own labels, so they are compared with the same table.
const guide =
  'docs/design/design-system.md#상태별-색-조합을 보고 색을 고치거나, 새 상태면 표와 status-tones.ts에 넣으세요'
const bookTones = { rose: 'pink', warning: 'peach', blue: 'blue', success: 'mint', neutral: 'gray' }
const toneOf = new Map(Object.entries(statusNames).flatMap(([tone, names]) => names.map((n) => [n, tone])))
const nameOf = (text) => text.replace(/^\d+일 지남$/, 'N일 지남').replace(/^\+\d+시간.*$/, '+N시간')

// Labels that are not a status. Their colour tells kinds apart, so it is chosen where they are used.
const kinds = {
  product: {
    '역할과 소속': ['나', '겸직', '그룹장', '최고관리자', '새 참여자'],
    '일정 종류': ['업무', '일정', '부재', '외근·미팅', '회사 행사', '팀 일정', '회사 휴무일'],
    '볼 수만 있음': ['읽기 전용', '보기만', '참조'],
    '양식의 필수 항목': ['필수'],
    '개수와 양': [
      '{left}',
      '{data.people}명',
      "{names.length + (rooms ? '곳' : '명')}",
      "{compared ? `${compared.changed.length}개 변경` : '첫 발행'}",
      '하루 {minutes(amount)} · 휴게 제외',
      "{entry.minutes > 0 ? '+' : ''} {leaveAmount(entry.minutes, target.dailyMinutes)}",
    ],
    '정책 번호와 결재 방식': [
      '정책 v{policy.version}',
      '정책 v{item.policyVersion}',
      "{inherited ? '회사 기본' : '최신 발행'} v{current.version} ·{' '} {dayLabel(current.effectiveFrom, true)}부터",
      '{index + 1} · {modeLabels[stage.mode]}',
      '{modeLabels[stage.mode]}',
      '{defaultLabel}',
      "{target.leaveTypeName ?? '이전 정책 휴가'}",
    ],
  },
  book: {
    '역할과 소속': ['나', '겸직', '그룹장', '최고관리자'],
    '일정 종류': ['업무', '일정', '부재', '외근·미팅', '회사 행사', '팀 일정', '회사 휴무일'],
    '볼 수만 있음': ['보기만', '참조'],
    '양식의 필수 항목': ['필수'],
    '개수와 양': ['15일 남음', '하루 8시간 · 휴게 제외'],
    '결재선을 정한 방식': ['양식 기본 결재선', '조직장 자동 지정'],
    '프로젝트 이름': ['홈페이지 개편'],
  },
}
// Icons whose colour depends on something other than a status.
const icons = {
  '파일과 업무 종류': ["task.status === 'done' ? 'mint' : 'lilac'"],
  '정정했거나 근무 중인 날': ["!row.missed && (!until || row.correctionId) ? 'mint' : 'gray'"],
  '알림 종류와 읽음': ["item.read ? 'gray' : tones[item.kind]"],
  '양식 순서와 사용': [
    "form.active ? formTone(index) : 'gray'",
    "form ? 'mint' : undefined",
    'formTone(index)',
  ],
  '정책과 휴가 종류': [
    "id === 'work' ? 'blue' : id === 'leave' ? 'mint' : 'peach'",
    "type.usesBalance ? 'mint' : 'gray'",
  ],
  '그룹 순서': ['tones[index % tones.length]'],
  '문서의 상태. 참조는 구분': ["status ? statusTile(status) : 'blue'"],
  '일정 종류': ["event.kind === 'company' ? 'mint' : 'blue'"],
  '받은 색을 그대로 넘김': ['tone'],
}
const listed = (groups) => new Set(Object.values(groups).flat())
const one = (text) => text.replace(/\s+/g, ' ').trim()
const count = /^\{[^{}'"`]*(?:length|[cC]ount)[^{}'"`]*\}(?:[건명개곳]|개 변경)?$/

export function productProblems(source) {
  const problems = []
  for (const [, content] of source.matchAll(/<Badge\b(?:[^>]|=>)*>([\s\S]*?)<\/Badge>/g)) {
    const text = one(content)
    if (!count.test(text) && !listed(kinds.product).has(text))
      problems.push(`<Badge>${text}</Badge> · 상태면 StatusBadge를 쓰고, 구분이면 이 검사의 kinds에 넣으세요`)
  }
  for (const [, tone] of source.matchAll(/<(?:IconTile|WorkRow)\b[^<>]*?\btone=\{([^}]*)\}/g))
    if (!/^statusTile\((?:[^()]|\([^()]*\))*\)$/.test(one(tone)) && !listed(icons).has(one(tone)))
      problems.push(`tone={${one(tone)}} · 상태면 statusTile을 쓰고, 구분이면 이 검사의 icons에 넣으세요`)
  for (const [name, tone] of pairs(source))
    problems.push(`‘${name}’에 ${tone} · status-tones.ts에서 가져오세요`)
  return problems
}
/** A status name written next to a colour, as ['근무 중', 'success'] or { label: '근무 중', tone: 'success' }. */
function pairs(source) {
  const tuples = [...source.matchAll(/'([^'\n]+)',\s*'([a-z]+)'/g)].map(([, name, tone]) => [name, tone])
  const objects = [...source.matchAll(/\{[^{}]*\}/g)].flatMap(([body]) => {
    const tone = body.match(/\btone: '([a-z]+)'/)?.[1]
    return tone ? [...body.matchAll(/'([^'\n]+)'/g)].map(([, name]) => [name, tone]) : []
  })
  const colours = new Set(['accent', 'danger', 'lilac', ...Object.keys(tiles)])
  return [...tuples, ...objects].filter(([name, tone]) => toneOf.has(name) && colours.has(tone))
}
const tiles = {
  rose: 'rose',
  warning: 'warning',
  peach: 'warning',
  blue: 'blue',
  success: 'success',
  mint: 'success',
  neutral: 'neutral',
  gray: 'neutral',
}

export function bookProblems(html) {
  const problems = []
  const check = (name, tone) => {
    const right = bookTones[toneOf.get(name)]
    if (right !== tone) problems.push(`‘${name}’ ${tone} → ${right}`)
  }
  for (const [, classes, text] of html.matchAll(/<span class="tag ([^"]*)"[^>]*>([^<]*)<\/span>/g)) {
    const name = nameOf(text)
    if (toneOf.has(name)) check(name, classes.split(' ').at(-1))
    else if (!/^\d+(?:[건명개곳]|개 변경)?$/.test(name) && !listed(kinds.book).has(name))
      problems.push(`‘${name}’ · 표에 없는 상태`)
  }
  // The board marks a column by the colour of its count, and a metric by its icon.
  for (const [, name, tone] of html.matchAll(/<b>([^<]*)<\/b><span class="tag (\w+)">\d+</g))
    if (toneOf.has(name)) check(name, tone)
  for (const [metric] of html.matchAll(/class="ico \w+">(?:(?!class="ico ).)*?class="metricLabel">[^<]*/gs)) {
    const name = metric.slice(metric.lastIndexOf('>') + 1)
    if (toneOf.has(name)) check(name, metric.match(/ico (\w+)/)[1])
  }
  return problems
}

const read = (file) => readFileSync(file, 'utf8')
const files = (...globs) =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...globs])
    .toString()
    .split('\n')
    .filter(Boolean)

test('제품 화면은 상태 색을 직접 고르지 않는다', () => {
  const problems = files('apps/web/src/product/*.tsx', 'apps/web/src/product/*.ts')
    .filter((file) => !file.endsWith('/status-tones.ts'))
    // StatusBadge itself is the one Badge that takes a status colour.
    .flatMap((file) =>
      productProblems(read(file).replace('<Badge tone={statusTone(name)}>{children}</Badge>', '')).map(
        (p) => `${file} ${p}`,
      ),
    )
  assert.deepEqual(problems, [], guide + '\n' + problems.join('\n'))
  // The board colours its columns by the tone of the status, not by the column.
  assert.doesNotMatch(read('apps/web/src/product/board.css'), /\[data-column=/)
})

test('공통 컴포넌트에 적힌 상태 색이 표와 같다', () => {
  for (const file of files('packages/ui/src/patterns/*.tsx'))
    for (const [name, tone] of pairs(read(file)))
      assert.equal(tiles[tone], toneOf.get(name), `${file} ‘${name}’`)
})

test('화면설계서의 상태 색이 표와 같다', () => {
  const dir = 'docs/design/mingle-v1/'
  const scripts = [...read(dir + 'frames.html').matchAll(/<script src="([^"]+)"/g)].map(([, src]) =>
    read(dir + src),
  )
  const screens = vm.runInNewContext(
    scripts.join('\n') +
      `\nObject.fromEntries(catalog.map(({ id }) => {
        current = id
        // Takes its markup from the chat screen through the DOM and changes only the room name.
        if (id === 'confirmed-room') return [id, '']
        return [id, forms(id) || adminFlow(id) || memberFlow(id) || admin(id) || work(id) || people(id) || drive(id)]
      }))`,
    { innerWidth: 1440, window: { matchMedia: () => ({ matches: false }) } },
  )
  const problems = Object.entries(screens).flatMap(([id, html]) =>
    [...new Set(bookProblems(html))].map((p) => `${id} ${p}`),
  )
  assert.deepEqual(problems, [], guide + '\n' + problems.join('\n'))
})

test('디자인 시스템의 상태 표와 코드의 짝이 같다', () => {
  const { statuses } = globalThis.designSystem
  assert.equal(toneOf.size, Object.values(statusNames).flat().length, '같은 상태가 두 색에 있습니다')
  assert.deepEqual(
    Object.fromEntries(Object.entries(statuses).map(([tone, names]) => [tone, names.split(', ')])),
    Object.fromEntries(Object.entries(statusNames).map(([tone, names]) => [bookTones[tone], [...names]])),
    guide,
  )
})

test('틀린 색은 막고 구분용 색은 막지 않는다', () => {
  for (const wrong of [
    '<Badge tone="danger">반려</Badge>',
    '<Badge>결재 대기</Badge>',
    '<Badge tone={tones[state]}>{labels[state]}</Badge>',
    "<IconTile icon={X} tone={state === 'approved' ? 'mint' : 'lilac'} />",
    "const states = [{ id: 'suspended', label: '이용 정지', icon: LockKeyhole, tone: 'gray' }]",
    "const state = ['출근 전', 'accent']",
  ])
    assert.equal(productProblems(wrong).length, 1, wrong)
  for (const right of [
    '<Badge tone="neutral">{list.length}건</Badge>',
    '<Badge>최고관리자</Badge>',
    '<StatusBadge name="반려" />',
    '<IconTile icon={X} tone={statusTile(leaveStatus(item))} />',
    '<IconTile icon={X} tone="blue" />',
  ])
    assert.deepEqual(productProblems(right), [], right)
  for (const wrong of [
    '<span class="tag lilac">결재 대기</span>',
    '<span class="tag peach">3일 지남</span>',
    '<span class="tag mint">새 상태</span>',
    '<b>진행 중</b><span class="tag lilac">2</span>',
    '<div class="ico gray"><svg></svg></div><div class="metricLabel">이용 정지</div>',
  ])
    assert.equal(bookProblems(wrong).length, 1, wrong)
  assert.deepEqual(bookProblems('<span class="tag peach">결재 대기</span><span class="tag">3건</span>'), [])
})
