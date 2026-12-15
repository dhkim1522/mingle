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
  ['clipboard-check', '제품과 정책', ['docs/prd', 'docs/policies', 'docs/accounts'], ['ia', 'provision']],
  ['monitor', '화면설계서', ['gallery', 'docs/spec', 'docs/flow'], ['interface']],
  ['palette', '디자인 시스템', ['guide', 'guide/components', 'guide/states'], []],
  [
    'network',
    '시스템 설계',
    ['docs/system', 'docs/api', 'docs/infra'],
    ['access', 'storage', 'model', 'sequence', 'migration'],
  ],
  ['circle-check', '검증과 배포', ['docs/quality', 'docs/accept', 'docs/pilot'], ['performance', 'recovery']],
  ['book-open', '작업 지침', ['docs/rules', 'docs/development', 'docs/plan'], ['tasks', 'review']],
]
const groupFor = new Map()
const shortcuts = {
  gallery: '화면 모아보기',
  guide: '디자인 가이드',
  'guide/components': '공통 컴포넌트',
  'guide/states': '상태와 문구',
}
for (const group of handbookGroups) {
  const [, , primary, more] = group
  for (const id of [...primary, ...more.map((id) => 'docs/' + id)]) groupFor.set(id, group)
}
const relatedDocs = {
  'docs/prd': ['docs/ia', 'docs/performance', 'docs/tasks'],
  'docs/accounts': ['login', 'login-return', 'docs/provision', 'docs/access'],
  'docs/policies': ['docs/access', 'docs/provision', 'docs/accept'],
  'docs/spec': ['gallery', 'guide', 'docs/interface'],
  'docs/system': [
    'docs/access',
    'docs/storage',
    'docs/infra',
    'docs/model',
    'docs/sequence',
    'docs/migration',
  ],
  'docs/api': ['docs/interface', 'docs/access', 'docs/sequence'],
  'docs/infra': ['docs/performance', 'docs/system'],
  'docs/accept': ['docs/recovery', 'docs/performance'],
  'docs/plan': ['docs/tasks', 'docs/review'],
}
const loginReferences = [
  ['docs/accounts', '계정 정책'],
  ['guide/components', '입력·버튼'],
  ['docs/api', 'API 계약'],
  ['docs/performance', '응답 시간'],
  ['docs/infra', '인프라 v2'],
]
function docTitle(route) {
  return shortcuts[route] || pages[route]?.name || handbookDocs[route.slice(5)].title
}
function relatedLinks(route) {
  const items =
    route === 'docs/rules'
      ? [
          ['login', '로그인'],
          ['docs/accounts', '계정 정책'],
          ['docs/performance', '응답 시간'],
        ]
      : ['login', 'login-return'].includes(route)
        ? loginReferences
        : relatedDocs[route]?.map((id) => [id, docTitle(id)])
  if (!items) return ''
  return (
    '관련 기준' +
    items.map(([id, name]) => `<a href="#${id}">${name}${sym('arrow-up-right', 14)}</a>`).join('')
  )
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
function overview() {
  const counts = {
    gallery: catalog.length + '개',
    guide: Object.keys(designSystem.chapters).length + '개 장',
    'docs/infra': '검토 중',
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
    ? `<article class="article">${doc.content}<p class="source">원본 문서　${doc.path}</p></article>`
    : overview()
  return '<div class="guidepage hub">' + body + '</div>'
}
