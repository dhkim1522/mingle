// Run from the repository root with Node. No browser, dependencies or network access required.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import './design-system.js'

const d = globalThis.designSystem
const local = (path) => new URL(path, import.meta.url)
const read = (path) => readFileSync(local(path), 'utf8').replaceAll('\r\n', '\n')
const mode = process.argv[2]
assert.ok(['--write', '--check', '--portable'].includes(mode), 'Use --write, --check or --portable')
const portable = mode === '--portable'
const prefix = portable ? '' : 'mingle-v1/'
const catalog = read('catalog.js')
const pages = new Map([...catalog.matchAll(/^([a-z0-9-]+)\|([^|\n]+)\|/gm)].map(([, id, name]) => [id, name]))
const screen = (id) => {
  assert.ok(pages.has(id), 'Missing screen ' + id)
  return `[${pages.get(id)}](${prefix}index.html#${id})`
}
const icons = read('assets/icons.js')
for (const [id] of [...d.icons.sizes, ...d.icons.map])
  assert.ok(icons.includes('"' + id + '":'), 'Missing icon ' + id)
for (const id of pages.keys()) {
  for (const w of [d.devices.pc, d.devices.mobile])
    assert.ok(existsSync(local(`screens/${id}-${w}.png`)), `Missing PNG ${id} ${w}`)
}
const cols = (data, fn) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, fn(v)]))
const pair = ([role, pc, mobile, usage]) => ({ role, pc, mobile, usage })
const tokens = {
  version: d.version,
  mode: 'light',
  unit: 'px',
  devices: d.devices,
  font: d.font,
  geometry: d.geometry,
  typography: cols(d.type, ([role, , pc, mobile, weight, lineHeight, letterSpacing]) => ({
    role,
    pc,
    mobile,
    weight,
    lineHeight,
    letterSpacing: letterSpacing === '상속' ? 'inherit' : letterSpacing,
  })),
  typeExceptions: d.exceptions.map(pair),
  colors: cols(d.colors, ([, value]) => value),
  themes: cols(d.themes, ([, value]) => value),
  states: cols(d.tones, ([, , text, background, usage]) => ({ text, background, usage })),
  spacing: cols(d.spacing, pair),
  radii: cols(d.radii, pair),
  layout: d.layouts.map(pair),
  shadows: cols(d.shadows, ([, value]) => value),
  controlStates: d.controlStates,
  components: Object.fromEntries(d.components.map(({ id, rows }) => [id, rows.map(pair)])),
  icons: {
    ...d.icons,
    sizes: d.icons.sizes.map(([name, role, px, usage]) => ({ name, role, px, usage })),
    map: Object.fromEntries(d.icons.map),
    containers: d.icons.containers.map(pair),
  },
}

const md = []
const add = (...lines) => md.push(...lines)
function title(id) {
  const [, name, description] = d.chapters[id]
  add('## ' + name, description)
}
const refs = (ids) => ids.map(screen).join(' · ')
function table(headers, rows) {
  const format = (row) => '| ' + row.join(' | ') + ' |'
  add([format(headers), format(headers.map(() => '---')), ...rows.map(format)].join('\n'))
}
const dims = (rows, heading = '구성 요소') => table([heading, 'PC', '모바일', '적용 기준'], rows)
add(
  '# 밍글 디자인 시스템 ' + d.version,
  `[디자인 가이드](${prefix}index.html#guide) · [전체 화면](${prefix}index.html#gallery) · [디자인 토큰](${prefix}tokens.json) · [화면 목록](${prefix}screens.csv)`,
  d.scope + ' ' + d.principle,
  d.scopeNote,
)
if (!portable)
  add(
    '## 적용 순서',
    '1. 이 문서에서 공통값과 해당 화면의 예외를 찾습니다. [화면 목록](mingle-v1/screens.csv)에서 ID를 확인하고 같은 역할의 PC·모바일 한 쌍을 기준으로 삼습니다. 예를 들어 소속·역할 관리는 [PC](mingle-v1/screens/roles-1440.png)와 [모바일](mingle-v1/screens/roles-390.png)입니다.\n2. 새 화면은 유사한 업무 흐름의 컴포넌트를 재사용합니다. 다른 화면의 예외를 공통값으로 확대하지 않습니다. 기능, 권한과 데이터 범위는 [화면 명세](screen-spec.md)와 [제품 요구사항](../product/prd.md)을 따릅니다.\n3. 제품 반영 시 [공통 UI](../../packages/ui/src), [토큰](../../packages/design-tokens/src), [테마](../../packages/themes/src), [아이콘](../../packages/icons/src)을 먼저 확인합니다. 아직 v1과 다른 값은 적용 범위를 명시하고 공통 계층에서 해결합니다. 화면별 임시 스타일과 임의의 새 팔레트는 만들지 않습니다.',
  )
title('type')
add(
  '기본 글꼴은 ' +
    d.font.family.join(' → ') +
    ' 순서입니다. 가변 굵기 100–900을 사용합니다. 행간은 글자 크기의 배수이며 자간 상속은 본문 14px의 −0.025em(−0.35px)을 유지합니다. ' +
    d.font.wrapping,
)
table(['역할', '예시', 'PC', '모바일', '굵기', '행간', '자간'], Object.values(d.type))
add('### 화면별 글자 크기 예외')
dims(d.exceptions, '적용 위치')
title('color')
table(['용도', 'HEX'], Object.values(d.colors))
add('### 상태별 색 조합')
table(['색상', '예시', '글자', '바탕', '뜻'], Object.values(d.tones))
table(['색상', '상태'], Object.entries(d.statuses).map(([tone, names]) => [d.tones[tone][0], names]))
add('#### ' + d.statusOrder.title, d.statusOrder.body, d.statusOrder.items.map((item, i) => `${i + 1}. ${item}`).join('\n'))
add('#### ' + d.statusRules.title, d.statusRules.items.map((item) => '- ' + item).join('\n'))
add('### 테마와 개인 강조색', d.themesRule)
table(['이름', 'HEX'], Object.values(d.themes))
title('space')
add(
  `PC는 ${d.devices.pc}px, 모바일은 ${d.devices.mobile}px가 기준입니다. 시안은 ${d.devices.mobileMax}px 이하에서 모바일 배치를 사용합니다.`,
)
dims(Object.values(d.spacing), '간격')
add('### 모서리', d.radiiRule)
dims(Object.values(d.radii), '적용 대상')
add('### 화면 구조')
dims(d.layouts, '영역')
add('### 그림자')
table(['표면', '가로 · 세로 · 흐림 · 색상'], Object.values(d.shadows))
title('components')
add('### 상태 한눈에 보기', `[상태별 예시와 직접 사용](${prefix}index.html#guide/components)에서 라이트와 다크를 전환합니다. 아래 상태는 각 요소에 해당하는 경우에만 적용합니다.`)
table(['구성 요소', '상태', '동작 기준'], d.controlStates.rows.map(([, , name, states, rule]) => [
  name,
  states.map((key) => {
    assert.ok(d.controlStates.labels[key], 'Missing state ' + key)
    return d.controlStates.labels[key]
  }).join(' · '),
  rule,
]))
for (const { title: name, body, rows, screens } of d.components) {
  add('### ' + name, body)
  dims(rows)
  add(refs(screens))
}
title('icons')
add(
  'Lucide의 24 × 24 좌표계, 선 1.8, 둥근 끝과 모서리, 채우기 없음, 현재 글자색을 사용합니다. ' +
    d.icons.rules,
)
table(['아이콘', '용도', '크기', '적용 위치'], d.icons.sizes)
add('### 기능별 아이콘')
table(['Lucide 이름', '기능'], d.icons.map)
add(
  '### 브랜드 자산과 아이콘 영역',
  `[워드마크](${prefix}assets/wordmark.svg) · [심볼](${prefix}assets/mark.svg) · [일러스트](${prefix}assets/mingle-kit.svg)`,
)
dims(d.icons.containers)
title('patterns')
for (const [name, text, ids] of d.patterns) add('### ' + name, text, refs(ids))
title('states')
table(
  ['상태', '원칙', '사용 문구', '화면'],
  d.states.map(([name, rule, example, id]) => [name, rule, example, screen(id)]),
)
add('### 역할과 업무 이름')
const names = (rows) => rows.map(([name, meaning, avoid]) => [name, meaning, avoid.join(', ') || '-'])
table(['역할', '뜻', '쓰지 않는 말'], names(d.names.roles))
table(['업무와 화면', '뜻', '쓰지 않는 말'], names(d.names.work))
add('### 메뉴와 탭', d.names.rules.map((rule, i) => `${i + 1}. ${rule}`).join('\n'))
add('### 용어와 문장', d.copy, '### 키보드와 화면 전환', d.behavior)
if (!portable)
  add(
    '## 기준 관리',
    '이 문서는 v1 UI·UX의 적용 기준입니다. [공통 원본](mingle-v1/design-system.js)에서 HTML 가이드가 직접 값을 읽고, 같은 원본에서 이 문서와 JSON을 생성합니다. 기준 변경이 확정되면 원본과 해당 시안을 함께 갱신하고 저장소 루트에서 `node docs/design/mingle-v1/export-guide.mjs --write`를 실행합니다. `--check`는 파일을 바꾸지 않고 일치 여부를 확인합니다.',
    '제품의 화면·문구·상태·동작을 바꾸면 [화면설계서 동기화 절차](mingle-v1/README.md#동기화)에 따라 같은 PR에서 해당 v1 화면과 설계 의도를 갱신합니다. 공통 컴포넌트는 적용 화면 전체를 확인합니다.',
    '[Phase 1 작업 기록과 로컬 실행 안내](design-system-phase-one.md)는 당시 구현 자료입니다. 현행 화면의 스타일과 배치는 위 v1 기준을 따릅니다.',
  )
const document = md.join('\n\n') + '\n'
if (portable) process.stdout.write(document)
else {
  // Render specimens offline in a shadow root, using the actual product CSS.
  // Pseudo-classes remain live. data-pose also exposes them in the fixed comparison cells.
  const css = ['design-tokens/src/base.css', 'themes/src/themes.css', 'ui/src/ui.css']
    .map((path) => read('../../../packages/' + path))
    .join('\n')
    .replace(/^@import .*$/gm, '')
    .replaceAll(':root', '.example-ui')
    .replace(/:(hover|focus-visible|focus|active)\b/g, ':is(:$1,[data-pose="$1"])')
  const styles = '// Generated by export-guide.mjs from the shared UI and tokens.\n' +
    'const componentStyles = ' + JSON.stringify(css) + '\n'
  for (const [file, content] of [
    ['component-styles.js', styles],
    ['../design-system.md', document],
    ['tokens.json', JSON.stringify(tokens, null, 2) + '\n'],
  ]) {
    if (mode === '--write') writeFileSync(local(file), content)
    else
      assert.ok(read(file) === content, file + ' needs node docs/design/mingle-v1/export-guide.mjs --write')
  }
  console.log(`${d.version} · ${pages.size} screens · ${Object.keys(d.chapters).length} chapters · ${mode}`)
}
