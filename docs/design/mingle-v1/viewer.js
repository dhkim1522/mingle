const $ = (s) => document.getElementById(s)
const sheets = {
  workmenu: ['더보기', 'profile-me', 'mail', 'company-calendar', 'drive', 'contacts', 'attendance', 'home', 'settings'],
  profilemenu: ['내 프로필', 'profile-me', 'account', 'login-return'],
  adminmenu: ['관리자 시스템', 'home', 'theme', 'members', 'hr', 'rules', 'approval-policy', 'changes', 'managermenu'],
  opsmenu: ['플랫폼 운영', 'ops', 'events', 'operatormenu'],
  operatormenu: ['플랫폼 운영자', 'ops-settings', 'login'],
  managermenu: ['김하늘 · 최고관리자', 'account', 'settings', 'start', 'login-return'],
  ...Object.fromEntries(
    Object.entries(recordMenus).map(([id, { row, ops }]) => [
      id,
      [ops ? '운영 기록 상세' : '변경 이력 상세', row[2]],
    ]),
  ),
  teammenu: ['팀·프로젝트', 'board', 'empty-board', 'project'],
}
const menuOptions = {
  login: ['log-out', '로그아웃'],
  'login-return': ['log-out', '로그아웃'],
  account: ['lock-keyhole', '계정 보안'],
  'profile-me': ['user-round', '내 프로필'],
  'my-status': ['circle-dot', '내 상태'],
  start: ['messages-square', '그룹웨어로 이동'],
  settings: ['settings', '개인 설정'],
  'ops-settings': ['settings', '개인 설정'],
  operatormenu: ['user-round', '계정 메뉴'],
  managermenu: ['user-round', '계정 메뉴'],
}
function eventBadge(status) {
  const [, , text, background] = designSystem.tones[eventTone(status)]
  return `<span class="ds-tag" style="color:${text};background:${background}">${status}</span>`
}
function recordBody({ row, ops }) {
  const [time, scope, action] = row
  const [, , , status, reason] = row
  const [, , , actor, field, oldValue, newValue] = row
  const data = ops
    ? [
        ['처리 일시', time + ' (Asia/Seoul)'],
        ['고객사', scope],
        ['처리자', '본인 · 플랫폼 운영자'],
        ['처리 결과', eventBadge(status)],
        ...(reason ? [['사유', reason]] : []),
      ]
    : [
        ['일시', time],
        ['구분', scope],
        ['작업자', actor],
        ['항목', field],
        ['변경 전', oldValue],
        ['변경 후', newValue],
      ]
  return (
    '<section class="record-detail"><h3>' +
    action +
    '</h3><dl>' +
    data.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') +
    '</dl></section>'
  )
}
function showMenu(id) {
  const [name, ...items] = sheets[id]
  $('jumpTitle').textContent = name
  $('destinations').innerHTML = recordMenus[id]
    ? recordBody(recordMenus[id])
    : items
        .map((x) => {
          const workOption =
            id === 'workmenu' &&
            {
              'my-status': ['circle-dot', '내 상태'],
              'company-calendar': ['calendar-days', '일정'],
              attendance: ['clock-3', '근태'],
              home: ['building-2', '관리자 시스템'],
            }[x]
          const adminOption =
            id === 'adminmenu' &&
            {
              theme: ['palette', '회사 설정'],
              hr: ['briefcase-business', '인사 관리'],
              rules: ['clock-3', '근태 설정'],
              'approval-policy': ['clipboard-check', '결재 설정'],
              changes: ['shield-check', '보안'],
            }[x]
          const [icon, label] = workOption || adminOption || menuOptions[x] || [pages[x].icon, pages[x].name]
          const title =
            id === 'teammenu'
              ? { board: '제품팀', 'empty-board': '디자인팀', project: '새 프로젝트' }[x]
              : label
          const selected = x === key ? ' aria-current="page"' : ''
          return `<a href="#${x}"${selected}>${sym(icon)} ${title}</a>`
        })
        .join('')
  if (!$('jumpMenu').open) $('jumpMenu').showModal()
}
$('closeMenu').onclick = () => $('jumpMenu').close()
const sym = (name, n = 17) =>
  `<svg width="${n}" height="${n}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8">${icons[name]}</svg>`
document.querySelectorAll('[data-ico]').forEach((e) => e.insertAdjacentHTML('afterbegin', sym(e.dataset.ico)))
const mobile = matchMedia('(max-width:760px)')
const narrow = matchMedia('(max-width:1080px)')
let width = mobile.matches ? 390 : 1440
let key = 'ops',
  page = 'sheet',
  reveal = false
const closed = new Set()
const screenPath = (s) => `screens/${s.id}-${width}.png`
const query = () => $('search').value.trim().replaceAll(' ', '').toLowerCase()
function filtered() {
  const q = query()
  return catalog.filter((s) =>
    [s.group, s.name, s.id, s.no].some((x) => x.replaceAll(' ', '').toLowerCase().includes(q)),
  )
}
function side() {
  const list = filtered()
  const groups = [...new Set(list.map((s) => s.group))]
  const navigation = documentNav(page, query())
  const screens = groups
    .map((group) => {
      const rows = list.filter((s) => s.group === group)
      const open = !closed.has(group) || $('search').value !== ''
      return (
        `<button class="section" data-section="${group}" aria-expanded="${open}">${sym(rows[0].icon, 18)}${group}<span class="count">${rows.length}</span>${sym(open ? 'chevron-down' : 'chevron-right', 15)}</button>` +
        (open
          ? rows
              .map(
                (s) =>
                  `<a class="jump" href="#${s.id}" ${s.id === key && page === 'sheet' ? 'aria-current="page"' : ''}><span>${s.no}</span>${s.name}</a>`,
              )
              .join('')
          : '')
      )
    })
    .join('')
  $('tree').innerHTML = navigation + screens || '<p class="why">검색 결과가 없어요.</p>'
}
function menu(show) {
  document.body.classList.toggle('drawer', show && narrow.matches)
  if (!narrow.matches) document.body.classList.toggle('fold', !show)
  $('menu').setAttribute('aria-expanded', String(show))
}
function dismiss() {
  if (narrow.matches) menu(false)
}
function enlarge() {
  const s = pages[key]
  const dlg = $('zoom')
  $('zt').textContent = s.name + ' · ' + (width === 1440 ? 'PC' : '모바일')
  $('zoomBody').innerHTML = picture(s)
  $('zoomBody').style.setProperty('--w', width + 'px')
  $('zoomBody').classList.remove('original')
  $('za').textContent = '원본 크기'
  dlg.showModal()
  $('zoomBody').scrollTo(0, 0)
  $('za').hidden = $('zoomBody').clientWidth - 32 >= width
}
function enlargeDiagram(img) {
  $('zt').textContent = img.alt
  $('zoomBody').innerHTML = ''
  $('zoomBody').classList.remove('original')
  $('zoomBody').style.setProperty('--w', '100%')
  $('zoomBody').append(img.cloneNode())
  $('za').hidden = true
  $('zoom').showModal()
}
const personalPages = new Set(['settings', 'settings-menu', 'settings-work', 'alerts', 'alerts-on', 'alerts-types', 'alerts-quiet', 'alerts-blocked', 'account', 'recovery-email', 'recovery-code', 'password', 'ops-settings'])
let profileOrigin = null
function picture(s) {
  const [h, raw] = links[s.id][width]
  const targets =
    profileOrigin && personalPages.has(s.id)
      ? raw.map(([to, ...rect]) => [to === 'leave' || to === 'ops' ? profileOrigin : to, ...rect])
      : raw
  const over = targets
    .map(
      ([to, x, y, w, t]) =>
        `<a class="spot" href="#${to}" title="${destinationName(to)}" aria-label="${destinationName(to)} 열기" style="left:${(100 * x) / width}%;top:${(100 * y) / h}%;width:${(100 * w) / width}%;height:${(100 * t) / h}%"></a>`,
    )
    .join('')
  return `<div class="canvas"><img src="${screenPath(s)}" width="${width}" height="${h}" data-zoom alt="${s.name} · ${width === 1440 ? 'PC' : '모바일'}">${over}</div>`
}
function destinationName(id) {
  if (recordMenus[id]) return recordMenus[id].row[2] + ' 상세'
  return pages[id]?.name || sheets[id][0]
}
const pathways = {
  ops: ['create-company', 'company', 'events'],
  company: ['access', 'company-edit', 'recover', 'status'],
  'create-company': ['invalid', 'custom', 'review'],
  access: ['data', 'data-edit'],
  home: ['members', 'issue', 'rules'],
  members: ['members-expired', 'groups', 'catalog', 'org', 'permissions', 'roles', 'manage', 'issue', 'import'],
  org: ['org-order', 'team-edit', 'team'],
  'login-return': ['remembered', 'login', 'first-login', 'start', 'expired'],
  issued: ['invite', 'first', 'expired-invite'],
  ask: ['remembered', 'bad', 'reset-sent'],
  'reset-sent': ['ready', 'resent', 'email', 'expire'],
  reset: ['mismatch', 'done', 'expire'],
  invite: ['first', 'expired-invite'],
  'operator-otp': ['operator-recovery', 'login', 'ops'],
  'operator-enroll': ['operator-codes', 'login'],
  'operator-recovery': ['operator-enroll', 'login'],
  login: ['ask', 'login-return', 'first-login', 'operator-otp', 'operator-enroll', 'start', 'ops', 'expired', 'member-changed', 'loading', 'no-access'],
  chat: ['message-menu', 'chat-find', 'message-reply', 'message-edit', 'chat-people', 'message-forward', 'message-sending', 'send-error', 'mention-pick'],
  'chat-find': ['chat', 'message-search'],
  'chat-image': ['image-view', 'message-menu'],
  'message-menu': ['message-reply', 'message-forward', 'from-chat'],
  'message-forward': ['message-forwarded', 'chat'],
  'message-edit': ['message-edited', 'chat'],
  'mention-pick': ['mention-shown', 'mention-all-confirm'],
  'chat-people': ['chat-invite', 'chat'],
  'chat-invite': ['chat-people', 'chat-joined'],
  'chat-joined': ['chat-people', 'chat-find', 'message-reply'],
  'direct-people': ['direct-invite', 'direct'],
  'direct-invite': ['direct-people', 'direct-invited'],
  'direct-invited': ['chat-people', 'direct'],
  start: ['chat', 'new-room', 'direct', 'room-menu', 'direct-menu'],
  'direct-menu': ['room-hidden'],
  'room-hidden': ['direct', 'message-search'],
  'new-room': ['new-room-group', 'direct'],
  'room-menu': ['room-pinned', 'room-rename', 'room-leave'],
  'room-rename': ['room-renamed'],
  contacts: ['contacts-team', 'profile', 'profile-me', 'direct'],
  'profile-me': ['my-status', 'profile-phone', 'photo-change', 'profile-empty', 'account'],
  'profile-empty': ['photo-check'],
  'photo-change': ['photo-check', 'photo-default'],
  'company-calendar': ['company-calendar-filter', 'company-event', 'member-event', 'company-holiday', 'calendar-updated', 'holidays'],
  drive: ['drive-cards', 'drive-empty', 'drive-menu', 'drive-upload', 'drive-search', 'drive-move', 'drive-shared', 'drive-trash'],
  'drive-shared': ['drive-shared-folder', 'drive-share-new', 'drive-share-edit'],
  'company-event': ['company-audience', 'company-holiday'],
  'company-audience': ['company-event'],
  'my-status': ['status-busy', 'status-away', 'status-leave', 'status-off'],
  'contacts-group': ['group-room', 'group-error', 'group-changed', 'confirmed-room'],
  groups: ['group-edit', 'group-modify', 'group-delete'],
  roles: ['roles-single', 'single-check', 'roles-check'],
  issue: ['issue-check', 'issue-limited', 'limited-check', 'import', 'import-check'],
  catalog: ['catalog-edit', 'catalog-members', 'ranks', 'rank-edit', 'types', 'type-edit'],
  holidays: ['closure-add', 'closure-edit', 'company-calendar', 'changes'],
  theme: ['holidays', 'company-name', 'edit-theme', 'logo-change', 'logo-empty', 'logo-check', 'logo-work'],
  register: ['register-empty'],
  'register-empty': ['ranks', 'hr-empty'],
  contracts: ['contract-edit', 'hr'],
  'from-chat': ['from-chat-more', 'chat'],
  board: ['task', 'detail', 'task-list', 'task-filter', 'task-list-done', 'calendar', 'empty-board'],
  approvals: ['approvals-picking', 'approvals-picked', 'compose', 'document', 'sent', 'delegation'],
  'approvals-picked': ['approvals-confirm', 'approvals-reject', 'approvals-refused'],
  'attendance-check': ['attendance-check-off', 'attendance-check-add', 'attendance-check-edit', 'attendance-check-confirm', 'changes', 'attendance-blocked', 'on-duty-blocked'],
  'attendance-blocked': ['attendance-missed', 'attendance-waiting', 'correction-blocked'],
  'attendance-waiting': ['correction-blocked', 'attendance'],
  'on-duty': ['on-duty-blocked', 'correct-start', 'attendance-done'],
  attendance: ['on-duty', 'attendance-auto', 'attendance-absent', 'attendance-leave', 'attendance-blocked', 'attendance-missed', 'attendance-marks', 'correct-request', 'leave'],
  'attendance-auto': ['overtime-day', 'correct-auto', 'attendance-absent', 'attendance-leave', 'today-auto'],
  'attendance-absent': ['correct-missed', 'overtime-day'],
  'attendance-leave': ['overtime-day', 'today-leave'],
  'today-auto': ['attendance-auto', 'rules'],
  'attendance-late': ['overtime-request', 'attendance-late-waiting'],
  'attendance-late-waiting': ['today-overtime', 'attendance-marks'],
  'attendance-marks': ['overtime-past', 'overtime-waiting', 'overtime-again', 'attendance-late'],
  'today-overtime': ['overtime-review'],
  'correct-request': ['correct-time'],
  'attendance-missed': ['correct-missed', 'today-review'],
  'today-review': ['shift-review'],
  'today-gaps': ['shift-gaps'],
  'shift-gaps': ['shift-gap-end', 'shift-gap-start'],
  hr: ['hr-empty', 'register', 'ledger', 'worklog', 'correction'],
  worklog: ['worklog-days'],
  request: ['request-types', 'request-half', 'request-hour', 'request-evidence', 'leave-change', 'sent', 'document', 'calendar'],
  leave: ['leave-detail'],
  'leave-detail': ['leave-change'],
  'leave-change': ['leave-changing'],
  'leave-policy': ['leave-type', 'rules', 'publish'],
  account: ['recovery-email', 'password', 'settings'],
  'recovery-email': ['recovery-code', 'account'],
  mail: ['mail-read', 'mail-select', 'mail-search', 'mail-trash', 'mail-empty', 'mail-write'],
  'mail-read': ['mail', 'mail-write'],
  'mail-write': ['mail-write-people', 'mail-write-files', 'mail-sent'],
  'mail-write-people': ['mail-write'],
  'mail-write-files': ['mail-write'],
  'mail-sent': ['mail', 'mail-write', 'mail-failed'],
  'mail-failed': ['mail-write'],
  'mail-select': ['mail'],
  'mail-search': ['mail', 'mail-read'],
  'mail-trash': ['mail'],
  'mail-empty': ['mail'],
  inbox: ['inbox-read', 'inbox-unread', 'alerts', 'document'],
  'inbox-unread': ['inbox-unread-read', 'inbox'],
  'inbox-unread-read': ['inbox-read', 'inbox-unread'],
  alerts: ['alerts-on', 'alerts-types', 'alerts-quiet', 'alerts-blocked'],
  'settings-menu': ['today-menu', 'settings'],
  'today-menu': ['settings-menu', 'today'],
  settings: ['settings-menu', 'settings-work', 'alerts', 'account'],
  landing: ['board', 'login', 'chat'],
  loading: ['login'],
  'app-loading': ['app-offline', 'app-error', 'login', 'start'],
  'app-offline': ['app-error', 'login', 'start'],
  'app-error': ['app-offline', 'login', 'start'],
  'app-update': ['attendance', 'app-offline'],
  review: ['create-company', 'created'],
}
function notes(s) {
  const targets =
    pathways[s.id] ||
    [...new Set(links[s.id][width][1].map((x) => x[0]))].filter((x) => pages[x]?.group === s.group).slice(-5)
  return (
    `<div class="why"><strong>${sym('sparkles')}설계 의도</strong><div>${s.why}</div></div>` +
    (targets.length
      ? `<div class="related"><b>연결 화면</b>${targets.map((k) => `<a href="#${k}">${pages[k].name}${sym('arrow-right', 14)}</a>`).join('')}</div>`
      : '')
  )
}
function render(scroll = false) {
  const s = pages[key],
    gallery = page === 'gallery',
    help = page === 'guide',
    single = page === 'sheet',
    list = filtered()
  const idx = list.findIndex((x) => x.id === key)
  for (const el of $('device').querySelectorAll('[data-value]'))
    el.setAttribute('aria-pressed', String(Number(el.dataset.value) === width))
  $('gallery').setAttribute('aria-pressed', String(gallery))
  $('guide').setAttribute('aria-pressed', String(help))
  const reading = page === 'hub' || page.startsWith('docs/')
  $('hub').setAttribute('aria-pressed', String(reading))
  const title = single ? s.name : page === 'hub' ? '홈' : docTitle(page)
  $('heading').textContent = groupFor.get(page)?.[1] || title
  document.title = title + ' · 밍글 통합 설계서 v1'
  $('tabs').innerHTML = documentTabs(page)
  $('tabs').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  $('refs').innerHTML = relatedLinks(single ? key : page)
  $('crumb').textContent = reading
    ? 'Mingle  /  통합 설계서'
    : gallery
      ? `화면 ${list.length}개`
      : help
        ? 'Mingle  /  통합 설계서'
        : 'No. ' + s.no + '　/　' + s.group
  $('position').textContent = idx + 1 + ' / ' + list.length
  $('prev').disabled = idx <= 0
  $('next').disabled = idx >= list.length - 1
  $('position').parentElement.hidden = !single || idx < 0
  $('tools').hidden = help || reading
  $('hints').hidden = !single
  $('expand').hidden = !single
  $('dimensions').textContent = single ? `${width} × ${links[s.id][width][0]}` : ''
  $('hints').setAttribute('aria-pressed', String(reveal))
  document.body.classList.toggle('showlinks', reveal)
  const view = $('view')
  view.className = single ? (width === 390 ? 'screen mobile' : 'screen') : ''
  if (reading) {
    view.innerHTML = handbook(page)
    if (matchMedia('(max-width: 1240px)').matches) view.querySelector('.toc')?.removeAttribute('open')
    readingPlace()
  } else if (gallery) {
    view.innerHTML = list.length
      ? `<div class="gallery-grid ${width === 390 ? 'mobilegallery' : ''}">${list.map((x) => `<a href="#${x.id}"><div class="thumbs"><img loading="lazy" alt="" src="${screenPath(x)}"></div><div class="catalogbar"><span>${x.no}</span>${x.name}</div></a>`).join('')}</div>`
      : '검색 결과가 없어요.'
  } else if (help) {
    view.innerHTML = guide()
    setSample(view.firstElementChild.dataset.preview)
  } else view.innerHTML = picture(s)
  $('notes').innerHTML = single ? notes(s) : ''
  side()
  if (scroll) {
    const selected = $('tree').querySelector('[aria-current]')
    selected?.scrollIntoView({ block: 'nearest' })
    if (reading) {
      window.scrollTo(0, 0)
      const anchor = location.hash.slice(1)
      if (anchor.startsWith(page + '/')) {
        const heading = [...view.querySelectorAll('[id]')].find((el) => encodeURI(el.id) === anchor)
        heading?.scrollIntoView()
      }
    } else if (help) goToChapter()
    else window.scrollTo(0, 0)
  } else if (help) guideChapter()
}
function openHash() {
  const k = location.hash.slice(1) || 'hub'
  const chapter = k.startsWith('guide/') && Object.hasOwn(designSystem.chapters, k.slice(6))
  if (page === 'guide' && (chapter || k === 'guide')) {
    dismiss()
    goToChapter()
    return
  }
  if (k === 'hub' || k.startsWith('docs/')) {
    const id = k.split('/')[1]
    page = Object.hasOwn(handbookDocs, id) ? 'docs/' + id : 'hub'
    $('search').value = ''
  } else if (chapter) page = 'guide'
  else if (k === 'gallery' || k === 'guide') page = k
  else {
    page = 'sheet'
    key = pages[k] ? k : 'ops'
    if (!personalPages.has(key)) profileOrigin = null
    if (!filtered().some((s) => s.id === key)) {
      $('search').value = ''
    }
    closed.delete(pages[key].group)
  }
  dismiss()
  if ($('zoom').open) $('zoom').close()
  if ($('jumpMenu').open) $('jumpMenu').close()
  render(true)
}
function move(delta) {
  if (page !== 'sheet') return
  const list = filtered(),
    n = list.findIndex((x) => x.id === key)
  if (n >= 0 && list[n + delta]) location.hash = list[n + delta].id
}
$('device').onclick = (e) => {
  const button = e.target.closest('button')
  if (!button) return
  width = Number(button.dataset.value)
  render()
}
$('tree').onclick = (e) => {
  const section = e.target.closest('[data-section]')?.dataset.section
  if (section) {
    closed.has(section) ? closed.delete(section) : closed.add(section)
    side()
  }
}
document.addEventListener('click', (e) => {
  const anchor = e.target.closest('a[href^="#"]')
  if (anchor) {
    const id = anchor.getAttribute('href').slice(1)
    if (sheets[id]) {
      e.preventDefault()
      if ($('zoom').open) $('zoom').close()
      showMenu(id)
      return
    }
    if (personalPages.has(id) && !personalPages.has(key)) {
      profileOrigin = anchor.closest('#destinations, .canvas') ? key : null
    }
    if ($('jumpMenu').open) $('jumpMenu').close()
    if ($('zoom').open) $('zoom').close()
    dismiss()
  }
  if (e.target.closest('[data-zoom]')) {
    if ($('zoom').open) {
      if (!$('za').hidden) $('za').click()
    } else enlarge()
  }
})
$('menu').onclick = () => menu(getComputedStyle($('rail')).display === 'none')
$('veil').onclick = dismiss
$('hub').onclick = () => {
  $('search').value = ''
  if (location.hash === '#hub') openHash()
  else location.hash = 'hub'
}
$('gallery').onclick = () => {
  if (page !== 'gallery') $('search').value = ''
  location.hash = page === 'gallery' ? key : 'gallery'
}
$('guide').onclick = () => (location.hash = page === 'guide' ? key : 'guide')
$('prev').onclick = () => move(-1)
$('next').onclick = () => move(1)
$('search').oninput = () => {
  closed.clear()
  if (page === 'gallery') render()
  else side()
  $('tree').scrollTop = 0
}
$('search').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    const first = $('tree').querySelector('a.jump')
    if (!first) return
    location.hash = first.hash
    $('search').blur()
    dismiss()
  }
}
$('expand').onclick = enlarge
$('view').addEventListener('click', (e) => {
  const diagram = e.target.closest('.diagram button')
  if (diagram) enlargeDiagram(diagram.firstElementChild)
})
$('hints').onclick = () => {
  reveal = !reveal
  render()
}
$('zc').onclick = () => $('zoom').close()
$('za').onclick = () => {
  const z = $('zoomBody'),
    original = z.classList.toggle('original')
  $('za').textContent = original ? '화면 맞춤' : '원본 크기'
  z.scrollLeft = (z.scrollWidth - z.clientWidth) / 2
}
$('zoom').addEventListener('close', () => {
  $('zoomBody').innerHTML = ''
})
window.addEventListener('keydown', (e) => {
  if (e.target.matches('mingle-controls')) return
  if (e.ctrlKey || e.altKey || e.metaKey || $('zoom').open || $('jumpMenu').open) return
  if (e.key === 'Escape') {
    dismiss()
    return
  }
  if (e.target === $('search')) return
  if (e.key === '/') {
    e.preventDefault()
    menu(true)
    $('search').focus()
  }
  if (e.key === 'ArrowLeft') move(-1)
  if (e.key === 'ArrowRight') move(1)
})
// The contents follow the section being read.
function readingPlace() {
  const links = [...document.querySelectorAll('.toc nav a')]
  if (!links.length) return
  const last = scrollY + innerHeight >= document.documentElement.scrollHeight - 2
  const passed = links.filter(
    (a) => document.getElementById(a.getAttribute('href').slice(1)).getBoundingClientRect().top <= 120,
  )
  const current = last && scrollY > 0 ? links.at(-1) : passed.at(-1) || links[0]
  for (const a of links) {
    if (a === current) a.setAttribute('aria-current', 'location')
    else a.removeAttribute('aria-current')
  }
}
window.addEventListener('scroll', readingPlace, { passive: true })
window.addEventListener('hashchange', openHash)
mobile.addEventListener('change', () => {
  if (page !== 'guide') render()
})
narrow.addEventListener('change', () => menu(!narrow.matches))
menu(!narrow.matches)
openHash()
