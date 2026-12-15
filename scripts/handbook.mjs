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
  infra: ['시범판 인프라 v2', 'docs/architecture/delivery.md'],
  quality: ['화면 검증 절차', 'docs/design/web/visual-checks.md'],
  accept: ['인수 시험', 'tests/acceptance/README.md'],
  pilot: ['시범 운영 기준', 'docs/product/pilot.md'],
  rules: ['새 기능과 디자인 변경', 'docs/working-agreements.md'],
  development: ['개발 표준', 'docs/architecture/engineering.md'],
  plan: ['로드맵', 'docs/roadmap.md'],
  access: ['권한과 고객사 격리', 'docs/architecture/access.md'],
  storage: ['데이터 저장과 복원', 'docs/architecture/storage.md'],
  interface: ['화면과 API 대조표', 'docs/design/contract-map.md'],
  model: ['데이터 관계도', 'docs/architecture/domain-model.md'],
  sequence: ['핵심 처리 순서', 'docs/architecture/sequences.md'],
  provision: ['회사 계정 발급과 복구', 'docs/architecture/provisioning.md'],
  migration: ['네이버웍스 이관 검토안', 'docs/architecture/migration.md'],
  ia: ['정보 구조', 'docs/product/ia.md'],
  tasks: ['작업 분할표', 'docs/backlog.md'],
  recovery: ['동시 접속과 복구 시험', 'tests/acceptance/recovery.md'],
  review: ['초기 결정과 검토 이력', 'docs/review.md'],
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
  const tokens = md.parse(read(path), {})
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
    if (anchor) assert(compiled[id].headings.has(anchor), source + ' → ' + href)
    return '#docs/' + id + (anchor ? '/' + anchor : '')
  }
  return posix.relative(viewer, path) + (anchor ? '#' + anchor : '')
}
md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
  const t = tokens[i]
  const url = destination(t.attrGet('href'), env.path)
  t.attrSet('href', url)
  if (!url.startsWith('#')) {
    t.attrSet('target', '_blank')
    t.attrSet('rel', 'noopener noreferrer')
  }
  return self.renderToken(tokens, i, opts)
}
const image = md.renderer.rules.image
md.renderer.rules.image = (tokens, i, opts, env, self) => {
  const t = tokens[i]
  const src = destination(t.attrGet('src'), env.path)
  assert(!src.includes(':') && !src.startsWith('//'), 'Only local images are allowed')
  t.attrSet('src', src)
  return image(tokens, i, opts, env, self)
}
const fence = md.renderer.rules.fence
md.renderer.rules.fence = (tokens, i, opts, env, self) => {
  const t = tokens[i]
  if (t.info.trim() !== 'mermaid') return fence(tokens, i, opts, env, self)
  // Use an isolated image, without third-party fonts, code or requests at viewing time.
  const svg = renderMermaidSVG(t.content, { font: 'sans-serif', fg: '#222540', accent: '#5742BD' }).replace(
    /@import[^\n]+/g,
    '',
  )
  const label = tokens.slice(0, i).findLast((token) => token.type === 'heading_open')
  const heading = label
    ? tokens[tokens.indexOf(label) + 1].children.map((c) => c.content).join('')
    : env.title
  return (
    '<div class="diagram"><img alt="' +
    md.utils.escapeHtml(heading) +
    '" src="data:image/svg+xml;base64,' +
    Buffer.from(svg).toString('base64') +
    '"></div>\n'
  )
}
md.renderer.rules.table_open = () => '<div class="mdtbl"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'

const docs = {}
for (const [id, { title, path, tokens }] of Object.entries(compiled)) {
  const content = md.renderer.render(tokens, md.options, { title, path })
  docs[id] = { title, path, content }
}
// The performance page is an excerpt, so both entry points always show the same thresholds.
const section = docs.prd.content.split('<h2 id="docs/prd/웹-응답-시간">웹 응답 시간</h2>')[1]
assert(section, '제품 요구사항의 웹 응답 시간 절을 확인하세요.')
docs.performance = { title: '웹 응답 시간', path: sources.prd[1], content: section.split('<h2 ')[0] }
const out = viewer + '/handbook-data.js'
const data =
  '// Generated by pnpm run handbook:write. Edit the source documents.\nwindow.handbookDocs = ' +
  JSON.stringify(docs, null, 2) +
  '\n'
if (mode === '--write') writeFileSync(root + '/' + out, data)
else assert(read(out) === data, '통합 설계서 원본이 바뀌었습니다. pnpm run handbook:write 로 동기화하세요.')
console.log('통합 설계서 · ' + byFile.size + '개 문서 · ' + mode)
