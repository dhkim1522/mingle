import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderMermaidSVG } from 'beautiful-mermaid'
import MarkdownIt from 'markdown-it'

// Only these reviewed, internal sources are bundled. file:// viewers cannot fetch Markdown.
const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const viewer = 'docs/design/mingle-v1'
const read = (path) => readFileSync(root + '/' + path, 'utf8').replaceAll('\r\n', '\n')
const mode = process.argv[2]
assert(['--write', '--check'].includes(mode))
const sources = {
  prd: ['제품 요구사항', 'docs/product/prd.md'],
  policies: ['업무 정책', 'docs/product/policies.md'],
  accounts: ['회사 계정과 로그인', 'docs/product/managed-accounts.md'],
  spec: ['화면 명세', 'docs/design/screen-spec.md'],
  flow: ['사용자 흐름', 'docs/product/user-flow.md'],
  system: ['시스템 구성과 데이터', 'docs/architecture/system-design.md'],
  api: ['API 계약과 권한', 'docs/architecture/api.md'],
  quality: ['화면 검증 절차', 'docs/design/web/visual-checks.md'],
  accept: ['인수 시험', 'tests/acceptance/README.md'],
  rules: ['새 기능과 디자인 변경', 'docs/working-agreements.md'],
  development: ['개발 표준', 'docs/architecture/engineering.md'],
  access: ['권한과 고객사 격리', 'docs/architecture/access.md'],
  storage: ['데이터 저장과 복원', 'docs/architecture/storage.md'],
  interface: ['화면과 API 대조표', 'docs/design/contract-map.md'],
  model: ['데이터 관계도', 'docs/architecture/domain-model.md'],
  sequence: ['핵심 처리 순서', 'docs/architecture/sequences.md'],
  ia: ['정보 구조', 'docs/product/ia.md'],
  recovery: ['동시 접속과 복구 시험', 'tests/acceptance/recovery.md'],
}
// Procedures and records of this repository stay in the source and out of the handbook.
const omitted = {
  quality: ['PR 전에 Linux 촬영 받기', '차이가 검출되면', '로컬에서 재현하기', '병합 절차'],
  rules: ['설계서 확정 이력'],
}
function without(tokens, titles, path) {
  const left = new Set(titles)
  let skip = false
  const kept = tokens.filter((t, i) => {
    if (t.type === 'heading_open' && t.tag === 'h2') skip = left.delete(tokens[i + 1].content)
    return !skip
  })
  assert(!left.size, path + ' · ' + [...left])
  return kept
}
const byFile = new Map(Object.entries(sources).map(([id, [, path]]) => [path, id]))
const md = new MarkdownIt({ html: false })
const compiled = {}
const slug = (title) =>
  title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\- ]/gu, '')
    .replaceAll(' ', '-')
for (const [id, [title, path]] of Object.entries(sources)) {
  const tokens = without(md.parse(read(path), {}), omitted[id], path)
  assert.equal(tokens[0].tag, 'h1', path)
  const headings = new Set()
  for (const [i, t] of tokens.entries()) {
    if (t.type !== 'heading_open' || t.tag === 'h1') continue
    const base = slug(tokens[i + 1].children.map((child) => child.content).join(''))
    let key = base
    for (let j = 1; headings.has(key); j++) key = base + '-' + j
    headings.add(key)
    t.attrSet('id', 'docs/' + id + '/' + key)
  }
  compiled[id] = { title, path, headings, tokens: tokens.slice(3) }
}

// Preserve links into a specific section, including links between different Markdown files.
function destination(href, source) {
  if (/^https?:\/\//.test(href)) return href
  const [file, anchor] = decodeURIComponent(href).split('#')
  const path = file ? posix.join(posix.dirname(source), file) : source
  assert(!path.startsWith('../') && !path.startsWith('/'), source + ' → ' + href)
  assert(existsSync(root + '/' + path), source + ' → ' + href)
  if (path === viewer + '/index.html') return '#' + (anchor || 'hub')
  if (path === 'docs/design/design-system.md') return '#guide'
  const id = byFile.get(path)
  if (id) {
    if (anchor && omitted[id]?.some((title) => slug(title) === anchor)) return null
    if (anchor) assert(compiled[id].headings.has(anchor), source + ' → ' + href)
    return '#docs/' + id + (anchor ? '/' + anchor : '')
  }
  return null
}
// Readers may not have the repository, so a link to one of its files or pages is shown as plain text.
const reachable = (href, source) =>
  href.startsWith('https://github.com/dhkim1522/') ? null : destination(href, source)
md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
  const t = tokens[i]
  const url = reachable(t.attrGet('href'), env.path)
  env.plain = !url
  if (!url) return ''
  t.attrSet('href', url)
  if (!url.startsWith('#')) {
    t.attrSet('target', '_blank')
    t.attrSet('rel', 'noopener noreferrer')
  }
  return self.renderToken(tokens, i, opts)
}
md.renderer.rules.link_close = (_tokens, _i, _opts, env) => (env.plain ? '' : '</a>')
const image = md.renderer.rules.image
md.renderer.rules.image = (tokens, i, opts, env, self) => {
  const t = tokens[i]
  const src = posix.relative(viewer, posix.join(posix.dirname(env.path), t.attrGet('src')))
  assert(!src.includes(':') && !src.startsWith('//'), 'Only local images are allowed')
  t.attrSet('src', src)
  return image(tokens, i, opts, env, self)
}
// Entity diagrams come out too wide to read, with an empty box under every name. The same relations are
// drawn as a flowchart with the counts written on the lines.
const counts = {
  '||': '1',
  '|o': '0..1',
  'o|': '0..1',
  '}o': '0..N',
  'o{': '0..N',
  '}|': '1..N',
  '|{': '1..N',
}
function relations(source) {
  const [type, ...lines] = source.trim().split('\n')
  if (type !== 'erDiagram') return source
  const edges = lines
    .filter((line) => line.trim())
    .map((line) => {
      const [, from, left, right, to, verb] = line.match(/^\s*(\w+) (\S\S)--(\S\S) (\w+) : (\w+)$/) ?? []
      assert(counts[left] && counts[right], line)
      return `  ${from} -->|${verb.replaceAll('_', ' ')}<br/>${counts[left]} : ${counts[right]}| ${to}`
    })
  return ['flowchart LR', ...edges].join('\n')
}
const fence = md.renderer.rules.fence
md.renderer.rules.fence = (tokens, i, opts, env, self) => {
  const t = tokens[i]
  if (t.info.trim() !== 'mermaid') return fence(tokens, i, opts, env, self)
  // Use an isolated image, without third-party fonts, code or requests at viewing time.
  const svg = renderMermaidSVG(relations(t.content), {
    font: 'sans-serif',
    fg: '#222540',
    accent: '#5742BD',
    transparent: true,
    padding: 8,
    nodeSpacing: 18,
    layerSpacing: 40,
  }).replace(/@import[^\n]+/g, '')
  const label = tokens.slice(0, i).findLast((token) => token.type === 'heading_open')
  const heading = label
    ? tokens[tokens.indexOf(label) + 1].children.map((c) => c.content).join('')
    : env.title
  return (
    '<div class="diagram"><button type="button" title="크게 보기"><img alt="' +
    md.utils.escapeHtml(heading) +
    '" src="data:image/svg+xml;base64,' +
    Buffer.from(svg).toString('base64') +
    '"></button></div>\n'
  )
}
md.renderer.rules.table_open = () => '<div class="mdtbl"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'

// A paragraph of nothing but links is navigation. It becomes the list of related documents.
function related(tokens) {
  const links = []
  const rest = []
  for (let i = 0; i < tokens.length; i++) {
    const inline = tokens[i + 1]
    if (tokens[i].type === 'paragraph_open' && tokens[i].level === 0 && inline.type === 'inline') {
      let depth = 0
      let outside = ''
      const found = []
      for (const t of inline.children) {
        if (t.type === 'link_open') {
          depth++
          found.push([t.attrGet('href'), ''])
        } else if (t.type === 'link_close') depth--
        else if (depth) found.at(-1)[1] += t.content
        else outside += t.content
      }
      if (found.length && !/[\p{L}\p{N}]/u.test(outside)) {
        links.push(...found)
        i += 2
        continue
      }
    }
    rest.push(tokens[i])
  }
  return { links, rest }
}
// On a phone each row becomes a block, so every cell carries the name of its column.
function labelCells(tokens) {
  let names = []
  let column = 0
  for (const [i, t] of tokens.entries()) {
    if (t.type === 'thead_open') names = []
    if (t.type === 'tr_open') column = 0
    if (t.type === 'th_open') names.push(tokens[i + 1].children.map((c) => c.content).join(''))
    if (t.type === 'td_open') t.attrSet('data-label', names[column++] ?? '')
  }
}

const docs = {}
for (const [id, { title, path, tokens }] of Object.entries(compiled)) {
  const { links, rest } = related(tokens)
  labelCells(rest)
  const content = md.renderer.render(rest, md.options, { title, path })
  docs[id] = {
    title,
    path,
    content,
    links: links.map(([href, name]) => [reachable(href, path), name]).filter(([href]) => href),
  }
}
// The performance page is an excerpt, so both entry points always show the same thresholds.
const section = docs.prd.content.split('<h2 id="docs/prd/웹-응답-시간">웹 응답 시간</h2>')[1]
assert(section, '제품 요구사항의 웹 응답 시간 절을 확인하세요.')
docs.performance = {
  title: '웹 응답 시간',
  path: sources.prd[1],
  content: section.split('<h2 ')[0],
  links: [],
}
const out = viewer + '/handbook-data.js'
const data =
  '// Generated by pnpm run handbook:write. Edit the source documents.\nwindow.handbookDocs = ' +
  JSON.stringify(docs, null, 2) +
  '\n'
if (mode === '--write') writeFileSync(root + '/' + out, data)
else assert(read(out) === data, '통합 설계서 원본이 바뀌었습니다. pnpm run handbook:write 로 동기화하세요.')
console.log('통합 설계서 · ' + byFile.size + '개 문서 · ' + mode)
