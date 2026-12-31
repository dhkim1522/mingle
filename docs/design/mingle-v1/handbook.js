// Read the same palette, type scale, and control dimensions as the design guide.
const handbookStyle = document.documentElement.style
for (const [id, [, value]] of Object.entries(designSystem.colors)) {
  handbookStyle.setProperty('--handbook-' + id, value)
}
for (const role of ['page', 'heading', 'section']) {
  const [, , pc, mobile] = designSystem.type[role]
  handbookStyle.setProperty('--' + role + '-pc', pc + 'px')
  handbookStyle.setProperty('--' + role + '-mobile', mobile + 'px')
}
for (const [device, height] of Object.entries(designSystem.geometry.buttonMinHeight)) {
  handbookStyle.setProperty('--control-' + device, height + 'px')
}

// Document routes have their own namespace. #rules, for example, is an existing screen.
const handbookGroups = [
  ['clipboard-check', '제품과 정책', ['docs/prd', 'docs/policies', 'docs/accounts', 'docs/ia']],
  ['monitor', '화면설계서', ['gallery', 'docs/spec', 'docs/flow', 'docs/interface']],
  ['palette', '디자인 시스템', ['guide', 'guide/components', 'guide/states']],
  [
    'network',
    '시스템 설계',
    ['docs/system', 'docs/api', 'docs/access', 'docs/storage', 'docs/model', 'docs/sequence'],
  ],
  ['circle-check', '검증과 배포', ['docs/quality', 'docs/accept', 'docs/performance', 'docs/recovery']],
  ['book-open', '작업 지침', ['docs/rules', 'docs/development']],
]
// The tab says only what the group title does not.
const tabNames = {
  gallery: '화면 모아보기',
  'docs/prd': '요구사항',
  'docs/accounts': '계정과 로그인',
  'docs/interface': 'API 대조표',
  'docs/system': '구성',
  'docs/api': 'API',
  'docs/access': '권한',
  'docs/storage': '저장',
  'docs/model': '관계도',
  'docs/sequence': '처리 순서',
  'docs/quality': '화면 검증',
  'docs/recovery': '동시 접속과 복구',
}
const groupFor = new Map()
const shortcuts = {
  gallery: '화면 모아보기',
  guide: '디자인 가이드',
  'guide/components': '공통 컴포넌트',
  'guide/states': '상태와 문구',
}
for (const group of handbookGroups) {
  for (const id of group[2]) groupFor.set(id, group)
}
const relatedDocs = {
  'docs/prd': ['docs/ia', 'docs/performance'],
  'docs/accounts': ['login', 'login-return', 'docs/access'],
  'docs/policies': ['docs/access', 'docs/accept'],
  'docs/spec': ['gallery', 'guide', 'docs/interface'],
  'docs/system': [
    'docs/access',
    'docs/storage',
    'docs/model',
    'docs/sequence',
  ],
  'docs/api': ['docs/interface', 'docs/access', 'docs/sequence'],
  'docs/accept': ['docs/recovery', 'docs/performance'],
}
const loginReferences = [
  ['docs/accounts', '계정 정책'],
  ['guide/components', '입력·버튼'],
  ['docs/api', 'API 계약'],
  ['docs/performance', '응답 시간'],
]
function docTitle(route) {
  return shortcuts[route] || pages[route]?.name || handbookDocs[route.slice(5)].title
}
function relatedLinks(route) {
  const items = ['login', 'login-return'].includes(route) ? loginReferences : []
  if (!items.length) return ''
  return '관련 기준' + items.map(([id, name]) => `<a href="#${id}">${name}</a>`).join('')
}
// Related documents close the page. Links written in the source come after the fixed ones, once each.
function furtherReading(route, doc) {
  const fixed =
    route === 'docs/rules'
      ? [
          ['login', '로그인'],
          ['docs/accounts', '계정 정책'],
          ['docs/performance', '응답 시간'],
        ]
      : (relatedDocs[route] || []).map((id) => [id, docTitle(id)])
  const links = new Map(fixed.map(([id, name]) => ['#' + id, name]))
  for (const [href, name] of doc.links) if (!links.has(href) && href !== '#' + route) links.set(href, name)
  if (!links.size) return ''
  return `<nav class="further" aria-label="관련 문서"><h2>관련 문서</h2>${[...links]
    .map(([href, name]) =>
      href.startsWith('#')
        ? `<a href="${href}">${name}</a>`
        : `<a href="${href}" target="_blank" rel="noopener noreferrer">${name}${sym('arrow-up-right', 14)}</a>`,
    )
    .join('')}</nav>`
}
function contents(doc) {
  const items = [...doc.content.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
  if (items.length < 3) return ''
  return `<details class="toc" open><summary>목차${sym('chevron-down', 16)}</summary><nav aria-label="목차">${items
    .map(([, id, name]) => `<a href="#${id}">${name.replace(/<[^>]+>/g, '')}</a>`)
    .join('')}</nav></details>`
}
function documentNav(route, query) {
  const links = query
    ? [...groupFor.entries()]
        .filter(([id, [, name]]) =>
          (name + docTitle(id) + id).replaceAll(' ', '').toLowerCase().includes(query),
        )
        .map(([id, [icon]]) => [icon, docTitle(id), id])
    : [['home', '전체 문서', 'hub'], ...handbookGroups.map(([icon, title, items]) => [icon, title, items[0]])]
  if (!links.length) return ''
  const active = !query && groupFor.has(route) ? groupFor.get(route)[2][0] : route
  return (
    '<div class="docnav">' +
    links
      .map(
        ([icon, title, id]) =>
          `<a class="jump" href="#${id}" ${active === id ? 'aria-current="page"' : ''}>${sym(icon, 17)}${title}</a>`,
      )
      .join('') +
    '</div>'
  )
}
// Documents of one group are tabs, as in the product. The guide has tabs of its own for its chapters.
function documentTabs(route) {
  const group = groupFor.get(route)
  if (!group || route === 'guide') return ''
  return group[2]
    .map(
      (id) =>
        `<a href="#${id}" ${id === route ? 'aria-current="page"' : ''}>${tabNames[id] || docTitle(id)}</a>`,
    )
    .join('')
}
function overview() {
  const counts = {
    gallery: catalog.length + '개',
    guide: Object.keys(designSystem.chapters).length + '개 장',
  }
  const cards = handbookGroups
    .map(
      ([icon, title, items]) =>
        `<section class="hb-card"><h3><span>${sym(icon, 18)}</span>${title}</h3>${items
          .map(
            (id) =>
              `<a href="#${id}">${docTitle(id)}${counts[id] ? '<em>' + counts[id] + '</em>' : ''}${sym('chevron-right', 15)}</a>`,
          )
          .join('')}</section>`,
    )
    .join('')
  return `<div class="ds-intro"><div>
    <h2>새 기능과 디자인 변경</h2>
    <p>업무 정책과 권한을 확인하고, 확정한 화면을 기준으로 구현과 검증을 진행해요.</p>
    <div class="ds-files"><a href="#docs/rules">작업 지침 보기${sym('arrow-right', 15)}</a><a href="#login">로그인 예시${sym('arrow-up-right', 15)}</a></div>
    </div><img src="assets/mingle-kit.svg" alt=""></div>
    <h2 class="hb-group">분야별 문서</h2><div class="hb-cards">${cards}</div>`
}
function handbook(route) {
  const doc = handbookDocs[route.slice(5)]
  const body = doc
    ? `<div class="reading">${contents(doc)}<article class="article">${doc.content}${furtherReading(route, doc)}</article></div>`
    : overview()
  return '<div class="guidepage hub">' + body + '</div>'
}
