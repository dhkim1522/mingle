let current
const i = (key, size = 19) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${
    icons[key] ||
    (() => {
      throw Error('Icon ' + key)
    })()
  }</svg>`
const div = (c, ...v) => `<div class="${c}">${v.join('')}</div>`
const flex = (...x) => div('flex', x.join(''))
const between = (a, b) => div('between', a + b)
const stack = (...x) => div('stack', x.join(''))
const two = (...x) => div('two', x.join(''))
const card = (...x) => div('card stack', x.join(''))
const row = (...x) => div('row', x.join(''))
const small = (x) => `<small>${x}</small>`
const b = (x) => `<b>${x}</b>`
const muted = (x) => div('muted', x)
const copy = (a, z) => div('copy', b(a) + (z ? small(z) : ''))
const tag = (x, c = 'lilac') => `<span class="tag ${c}">${x}</span>`
const box = (icon, c = 'lilac', n = 19) => div('ico ' + c, i(icon, n))
const av = (name = '김하늘', c = 'lilac') => div('avatar ' + c, name.slice(-2))
const person = (name, team, c = 'lilac') => flex(av(name, c), copy(name, team))
const go = (to, txt, c = '') => `<div class="${c}" ${to ? `data-to="${to}"` : ''}>${txt}</div>`
const btn = (txt, to, icon = '', c = '') => {
  const symbol = icon ? i(icon, 17) : ''
  const after = ['arrow-right', 'arrow-up-right', 'arrow-down'].includes(icon)
  return go(to, after ? txt + symbol : symbol + txt, 'btn ' + c)
}
const main = (txt, to, icon) => btn(txt, to, icon, 'primary')
const orgRoot = (selected, to) =>
  div('treerow orgroot' + (selected ? ' selected' : ''),
    div('iconbtn', i('chevron-down', 18)),
    go(to, between(flex(i('building-2', 18), '모래상자'), '3명'), 'orgname'))
const ic = (key, to) => go(to, i(key, 19), 'iconbtn')
// 보이는 값을 고치는 연필. 옆 글자에 맞춘 16이고 누르는 영역은 다른 아이콘 버튼과 같다.
const pen = (to) =>
  `<div class="iconbtn" style="margin:-10px -10px -10px 0" ${to ? `data-to="${to}"` : ''}>${i('pencil', 16)}</div>`
const title = (key, txt, c = 'lilac') => `<h3>${box(key, c, 17)}${txt}</h3>`
const header = (txt, actions = '', desc = '') =>
  div('pagehead', `<div><h1>${txt}</h1>${desc ? muted(desc) : ''}</div>` + actions)
const block = (key, name, body, c = 'lilac') => div('block stack', title(key, name, c) + body)
const note = (txt, c = 'lilac', icon = 'info') => div('note ' + c, i(icon, 17) + div('', txt))
const search = (txt, to) => go(to, i('search', 17) + txt, 'search')
const inp = (label, v = '', kind = '', hint = '', suffix = '') =>
  div(
    'field ' + (kind === 'error' ? 'bad' : ''),
    `<strong>${label}</strong>` +
      div(
        'input ' + kind,
        div('fieldval', v) +
          (suffix ? small(suffix) : '') +
          (kind === 'select'
            ? i('chevron-down', 16)
            : kind === 'date'
              ? i('calendar-days', 17)
              : kind.split(' ').includes('pass')
                ? i('eye-off', 17)
                : ''),
      ) +
      // An error sits right under the field and above its help line: pass [error, help].
      (Array.isArray(hint) ? small(hint[0] + `<span style="display:block;margin-top:2px;color:var(--muted)">${hint[1]}</span>`) : hint ? small(hint) : ''),
  )
const sel = (label, v) => inp(label, v, 'select')
// The label of a field that takes several people, with how many are chosen.
const counted = (label, count) =>
  `${label} <span class="tag lilac" style="margin-block:-4px;margin-inline-start:2px;vertical-align:top">${typeof count === 'number' ? count + '명' : count}</span>`
// 목록의 필터. PC는 드롭다운, 모바일은 검색 옆 아이콘 하나이고 고른 조건은 목록 위의 filterChips에 남는다.
const FILTER_CSS = `<style>.filter-on{background:#efedff;color:var(--deep)}.filter-chip{min-height:32px;padding:4px 8px 4px 12px;border-radius:999px;font-size:13px}.input.filter-select:has(.tag){padding-inline-start:8px}</style>`
const filterIcon = (to, on) => FILTER_CSS + `<div class="phone">${go(to, i('list-filter', 19), 'iconbtn' + (on ? ' filter-on' : ''))}</div>`
const filterChips = (...chips) =>
  div('phone', flex(...chips.map(([name, color, to]) => go(to, name + i('x', 15), 'tag filter-chip ' + color))))
const filterSelect = (value) => div('input select filter-select', div('fieldval', value) + i('chevron-down', 16))
const date = (label, v) => inp(label, v, 'date')
// 시작과 종료를 나란히 두고 각각 날짜와 시각을 따로 고른다. 휴대폰에서는 위아래로 놓는다. 값: [이름, 날짜, 시각]
const whenPair = (...sides) =>
  `<style>.when{display:grid;grid-template-columns:1fr 1fr;gap:18px}.when .field>div{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:8px}.when .input{padding-inline:11px;gap:6px}.when .fieldval{white-space:nowrap}@media(max-width:700px){.when{grid-template-columns:1fr;gap:14px}.when .field>div{grid-template-columns:1fr 1fr}}</style>` +
  div(
    'when',
    sides
      .map(([label, day, time]) =>
        div(
          'field',
          `<strong>${label}</strong>` +
            div(
              '',
              div('input date', div('fieldval', day) + i('calendar-days', 17)) +
                div('input select', div('fieldval', time) + i('chevron-down', 16)),
            ),
        ),
      )
      .join(''),
  )
const password = (txt = '현재 비밀번호') => inp(txt, '••••••••••', 'pass')
const tick = (t, on = true) => flex(div('tick ' + (on ? 'on' : ''), on ? i('check', 13) : ''), t)
const checks = (items, n = items.length) => div('chips', items.map((x, j) => tick(x, j < n)).join(''))
const togg = (label, hint, on = false) => between(copy(label, hint), div('switch ' + (on ? 'on' : ''), ''))
const tabs = (arr, active) =>
  div(
    'tabs',
    arr
      .map(([key, label, icon]) =>
        go(key, (icon ? i(icon, 16) : '') + label, key === active ? 'selected' : ''),
      )
      .join(''),
  )
// 칸 너비를 똑같이 나눠 채우는 한 줄 선택. 제품의 ChoiceTabs와 같다.
// arr: [이름, 이동할 화면]
const segment = (label, arr, active) =>
  div(
    'field',
    `<strong>${label}</strong><style>.segment .tabs{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;width:100%;box-sizing:border-box;margin:0}.segment .tabs>div{justify-content:center;white-space:nowrap}</style>` +
      div(
        'segment',
        div('tabs', arr.map(([name, to]) => go(to, name, name === active ? 'selected' : '')).join('')),
      ),
  )
const facts = (pairs) => div('facts', pairs.map(([q, a]) => between(muted(q), b(a))).join(''))
const metric = (label, value, icon, c, to) =>
  go(
    to,
    between(box(icon, c), i('chevron-right', 16)) + div('metricLabel', label) + `<h2>${value}</h2>`,
    'metric',
  )
const line = (a, z, to) => go(to, a + flex(z, to ? i('chevron-right', 16) : ''), 'listrow')
const shortcut = (key, label, desc, to, c = 'lilac', end = '') =>
  line(flex(box(key, c), copy(label, desc)), end, to)
const kit = `<img class="kit" alt="" src="assets/mingle-kit.svg">`
const logo = `<img class="logo" alt="Mingle" src="assets/wordmark.svg">`
const mark = `<img class="mark" alt="Mingle" src="assets/mark.svg">`
// 가상 회사의 로고. box는 정사각 틀이 담는 자리다.
const drop = '<path fill="#f0a23a" d="M30 62C22 40 36 24 54 24c18 0 28 13 26 30-2 17-14 24-28 24-10 0-19-6-22-16Z"/>'
const squareLogo = `<rect width="106" height="106" fill="#14594a"/><g transform="translate(0 2)">${drop}</g>`
const companyIcon = `<svg class="mark" role="img" aria-label="모래상자 로고" viewBox="0 0 106 106">${squareLogo}</svg>`
const steps = (a = '정보 입력', z = '등록 확인', next = false) =>
  div(
    'steps',
    `<em>${next ? i('check', 14) : '1'}</em>${a}<hr><em class="${next ? '' : 'wait'}">2</em><span class="${next ? '' : 'dim'}">${z}</span>`,
  )
// Steps with more than two stages. Earlier stages show a check, later ones stay dim.
const flow = (names, at) =>
  div(
    'steps',
    names
      .map((name, j) => {
        const mark = `<em class="${j > at ? 'wait' : ''}">${j < at ? i('check', 14) : j + 1}</em>`
        return mark + (j > at ? `<span class="dim">${name}</span>` : name)
      })
      .join('<hr>'),
  )
// The size, or why the file was refused, follows the name. Only the button stays at the end.
const fileName = (name, note) => `<b style="flex:0 1 auto">${name}</b><small style="flex:1 0 auto">${note}</small>`
// File-upload fields reuse this block in the screen specifications.
const filePicker = () =>
  `<div class="file-attachment-block" style="justify-content:flex-start">${
    i('paperclip', 17) + div('file-attachment-copy', b('파일 첨부') +
      '<small class="file-attachment-pc">파일을 끌어 놓거나 눌러서 선택해 주세요.</small>' +
      '<small class="file-attachment-mobile">눌러서 파일을 선택해 주세요.</small>')
  }</div>`
function fileAttachment(name, refused) {
  const row = name
    ? div('file-attachment-row', i('file-text', 16) + fileName(name, '1KB') + i('x', 16))
    : ''
  // 첨부할 수 없는 파일은 크기 자리에 이유를 적는다.
  const blocked = refused
    ? div('file-attachment-row', i('file-text', 16) + fileName(...refused) + i('x', 16))
    : ''
  return div('file-attachment', filePicker() + small('파일당 최대 20MB') + row + blocked)
}

// 사람 고르기. 제품의 PeopleField·PeopleMenu·RouteEditor와 같은 구조로, 사람을 고르는 모든 칸이 함께 쓴다.
const pickStyle = `<style>
.pk-field{display:grid;gap:6px;position:relative}
.pk-field>.field .input>svg{transform:rotate(180deg)}
.pk-box{border:1px solid #e3e6f1;border-radius:14px;padding:8px;background:#fff}
.pk-float{position:absolute;z-index:3;top:calc(100% + 6px);left:0;right:0;box-shadow:0 14px 40px #2221472e}
.pk-box .search{width:100%;margin:0 0 6px}
.pk-row{display:flex;align-items:center;gap:10px;min-height:44px;padding:0 10px;font-size:14px}
.pk-row>b{flex:1;min-width:0}
.pk-tag{flex:none;padding:2px 8px;border-radius:7px;background:#f7f8fc;color:var(--muted);font-size:12px}
.pk-mark{flex:none;display:grid;place-items:center;width:22px;height:22px;color:var(--violet)}
.pk-step{flex:none;display:grid;place-items:center;width:22px;height:22px;border-radius:7px;background:var(--violet);color:#fff;font-size:12px;font-weight:700}
.pk-lines{border-radius:14px;background:#f7f8fc;padding:4px 6px}
.pk-lines .pk-row{min-height:46px;gap:8px;padding:0 6px}
.pk-lines .pk-row>b{flex:none}
.pk-lines .pk-tag{background:#fff;margin-right:auto}
</style>`
const teamOf = (name) => userRows.find(([one]) => one === name)[1].split(' · ')[0]
// mark: 숫자면 결재 순서, true면 선택.
const pickRow = (name, tag, mark, to) =>
  go(
    to,
    b(name) +
      (tag ? `<span class="pk-tag">${tag}</span>` : '') +
      `<span class="pk-mark">${mark === true ? i('check', 18) : mark ? `<span class="pk-step">${mark}</span>` : ''}</span>`,
    'pk-row',
  )
// 나 → 같은 팀 → 나머지 이름순. 나는 고를 수 있는 곳에만 넣는다.
const pickPeople = (chosen = [], { me = false, order = false, to } = {}) =>
  ['김하늘', '이윤서', '최은호', '박솔', '정다은']
    .slice(me ? 0 : 1)
    .map((name) => {
      const at = chosen.indexOf(name)
      return pickRow(name + (name === '김하늘' ? ' (나)' : ''), teamOf(name), at >= 0 && (order ? at + 1 : true), to)
    })
    .join('')
const pickList = (rows, float = false, label = '이름 검색') =>
  div('pk-box' + (float ? ' pk-float' : ''), search(label) + rows)
// 펼친 칸. float이면 목록이 아래 칸 위에 겹쳐 뜨고, 아니면 창 안에 자리를 차지한다.
const pickField = (label, value, list) => pickStyle + div('pk-field', sel(label, value) + list)
// 목록이 열린 시각 칸. 휴대폰은 기기의 시각 선택기가 열리므로 목록을 그리지 않는다.
const timeField = (label, value, near, to) => {
  const at = Number(near.slice(0, 2)) * 2 + (near.endsWith('30') ? 1 : 0)
  const rows = Array.from({ length: 6 }, (_, k) => at - 2 + k).map((n) => {
    const time = `${String(Math.floor(n / 2)).padStart(2, '0')}:${n % 2 ? '30' : '00'}`
    return go(to, time, 'tm-row' + (time === near ? ' tm-near' : ''))
  })
  return (
    pickStyle +
    `<style>
.tm-field{position:relative}
.tm-field .input{border-color:var(--violet);outline:3px solid #efedff}
.tm-list{padding:6px}
.tm-row{min-height:40px;padding:0 12px;border-radius:10px;display:flex;align-items:center;font-size:14px;font-weight:500}
.tm-near{background:#efedff;color:#5742bd;font-weight:600}
@media(max-width:700px){.tm-list{display:none}}
</style>` +
    div('tm-field', sel(label, value) + div('pk-box pk-float tm-list', rows.join('')))
  )
}
const placeholder = (text) => `<span style="color:#68718c">${text}</span>`
const routeLines = (...names) =>
  pickStyle +
  div(
    'pk-lines',
    names
      .map((name, j) =>
        div(
          'pk-row',
          `<span class="pk-step">${j + 1}</span>${b(name)}<span class="pk-tag">${teamOf(name)}</span>` +
            ic('arrow-up') + ic('arrow-down') + ic('x'),
        ),
      )
      .join(''),
  )

const draftSteps = ['양식', '작성', '결재선', '요청']
const footer = (to, label = '저장', target, back = '취소', danger = false) =>
  div(
    'actions',
    btn(back, to, '', 'soft') +
      btn(label, target || to, '', danger ? 'danger' : 'primary'),
  )
function modal(base, close, name, body, actions = '', sub = '', art = false, extra = '') {
  return div(
    'scene',
    div('behind', base) +
      div(
        'shade',
        div(
          'modal ' + extra,
          div(
            'cap ' + (art ? 'art' : ''),
            (sub.includes('modalback') ? sub : '') +
              `<h2>${name}</h2>` +
              (sub.includes('modalback') ? '' : sub) +
              (art ? kit : '') +
              ic('x', close),
          ) +
            div('inside stack', body) +
            actions,
        ),
      ),
  )
}
function palette(active = 0) {
  const cols = ['#6451ce', '#067765', '#255fbc', '#b04e3d']
  return div(
    'palette',
    cols
      .map(
        (color, j) =>
          `<div style="--sw:${color}" class="dot ${active === j ? 'chosen' : ''}">${active === j ? i('check', 18) : ''}</div>`,
      )
      .join('') + small(['라일락', '포레스트', '오션', '테라코타'][active]),
  )
}
const themeFields = (idx = 0) =>
  two(stack(b('테마 색상'), palette(idx)), sel('시간대', idx ? 'Asia/Tokyo' : 'Asia/Seoul'))
const opNav = [
  ['ops', '고객사 목록', 'building-2'],
  ['events', '운영 기록', 'logs'],
]
// While a company's records are open there is nowhere else to go but out.
const accessNav = [['data', '고객사 상세', 'shield-check']]
const adNav = [
  ['home', '관리 홈', 'layout-dashboard'],
  ['theme', '회사 설정', 'palette'],
  ['members', '조직 관리', 'users-round'],
  // 인사 권한을 받은 사람에게만 보인다. 인사 담당자에게는 이 메뉴 하나만 보인다.
  ['hr', '인사 관리', 'briefcase-business'],
  ['rules', '근태 설정', 'clock-3'],
  ['approval-policy', '결재 설정', 'clipboard-check'],
  ['changes', '보안', 'shield-check'],
]
// 메일은 메일 화면에서만 함께 보인다. 다른 업무 화면의 그림은 드라이브 메뉴와 함께 Linux에서 다시 만든다.
const mailNav = ['mail', '메일', 'mail']
const workNav = [
  ['today', '홈', 'home'],
  ['start', '대화', 'messages-square'],
  ['board', '업무', 'columns-3'],
  ['company-calendar', '일정', 'calendar-days'],
  ['drive', '드라이브', 'hard-drive'],
  ['contacts', '주소록', 'contact-round'],
  ['approvals', '결재', 'clipboard-check'],
  ['attendance', '근태', 'clock-3'],
]
// 메뉴 순서를 바꾼 사람의 예시. 구분선이 없고, 휴대폰은 위 세 개만 하단에 남는다.
const movedMenus = {
  pc: ['today', 'start', 'approvals', 'board', 'company-calendar', 'mail', 'drive', 'contacts', 'attendance'],
  phone: ['today', 'board', 'company-calendar', 'approvals'],
}
const inOrder = (ids) => ids.map((id) => [...workNav, mailNav].find(([key]) => key === id))
// 매일 쓰는 메뉴와 신청·기록 메뉴 사이의 선.
const RAIL_CSS = `<style>.rail-line{width:44px;height:1px;margin:7px auto;background:var(--stroke)}</style>`
// 안 읽은 수는 대화와 메일 메뉴에 숫자로, 휴대폰의 더보기에는 점으로 둔다. 안 읽은 것이 있는 화면에서만 보인다.
const unreadMenus = {
  ...Object.fromEntries(['unread', 'room-menu', 'room-pinned', 'direct-menu', 'room-hidden', 'inbox', 'inbox-read', 'inbox-unread', 'inbox-unread-read', 'inbox-more-error'].map((id) => [id, { start: 3 }])),
  mail: { mail: 4 },
  more: { mail: 4 },
  'today-menu': { start: 3, mail: 4 },
}
const UNREAD_CSS = `<style>.navitem:has(.menu-count,.menu-dot){position:relative}.menu-count{min-width:19px;padding:0 4px;box-sizing:border-box;line-height:19px;font-size:12px;font-weight:700;border-radius:12px;text-align:center;white-space:nowrap;background:var(--violet);color:white}.navitem .menu-count{position:absolute;top:2px;left:calc(50% + 8px);box-shadow:0 0 0 2px white}.menu-count.quiet{background:#dcdfe8;color:#484f70}.menu-dot{position:absolute;top:8px;right:14px;width:8px;height:8px;border-radius:50%;background:var(--violet);box-shadow:0 0 0 2px white}@media(max-width:700px){.navitem .menu-count{top:0;left:calc(50% + 7px)}}</style>`
function unreadMark(id, menus) {
  const counts = unreadMenus[current]
  if (!counts) return ''
  if (id === 'workmenu')
    return Object.keys(counts).some((key) => !menus.includes(key)) ? UNREAD_CSS + '<div class="menu-dot"></div>' : ''
  return counts[id] ? UNREAD_CSS + div('menu-count', counts[id]) : ''
}
function shell(active, content, type = 'work', extra = '') {
  const ops = type === 'ops',
    desk = type === 'work',
    moved = desk && current === 'today-menu',
    accessing = ops && ['data', 'data-edit'].includes(current),
    nav = accessing ? accessNav : ops ? opNav : moved ? inOrder(movedMenus.pc) : desk ? (active === 'mail' ? workNav.toSpliced(2, 0, mailNav) : workNav) : adNav
  const hasFeed = desk && ['inbox', 'inbox-read', 'inbox-unread', 'inbox-unread-read', 'inbox-more-error'].includes(current)
  const count = hasFeed && current.endsWith('-read') ? 2 : 3
  const badge = hasFeed ? div('feed-badge', count) : ''
  const phoneMenus = desk ? (moved ? inOrder(movedMenus.phone) : nav).filter(([id]) => moved || !['mail', 'company-calendar', 'drive', 'contacts'].includes(id)).slice(0, 4) : []
  const item = ([id, text, key]) =>
    go(
      id,
      i(key, desk ? 22 : 20) + text + (desk ? unreadMark(id, phoneMenus.map(([key]) => key)) : ''),
      'navitem ' + ((accessing || (!hasFeed && (active === id || (['mail', 'company-calendar', 'drive', 'contacts', 'attendance'].includes(active) && id === 'workmenu')))) ? 'active' : ''),
    )
  const accountMenu = ops ? 'operatormenu' : 'managermenu'
  const side = div(
    'side',
    go(accessing ? null : ops ? 'ops' : desk ? 'today' : 'home', ops ? logo : mark + (desk ? '<strong>모래상자</strong>' : copy('모래상자', '관리자 시스템')), ops ? 'brand' : 'brand company') +
      (ops ? div('orglabel', '플랫폼 운영') : '') +
      div(
        'navgroup',
        nav.map((x) => (desk && !moved && x[0] === 'approvals' ? div('rail-line') : '') + item(x)).join(''),
      ) +
      div(
        'bottom',
        (desk ? RAIL_CSS + go(hasFeed ? 'approvals' : 'inbox', i('bell', 22) + '알림' + badge, 'navitem' + (hasFeed ? ' active' : '')) + item(['settings', '설정', 'settings']) : '') +
          go(
            desk ? 'profilemenu' : accountMenu,
            desk
              ? av()
              : (ops ? flex(av('운영'), copy('플랫폼 운영자')) : person('김하늘', '최고관리자')) +
                  i('chevron-up', 17),
            'me',
          ),
      ),
  )
  const secondary = !desk && !ops && ['theme', 'hr', 'changes'].includes(active)
  const top = div(
    'mobiletop',
    (ops
      ? flex(mark, b('플랫폼 운영'))
      : div('flex company', mark + (desk ? b('모래상자') : copy('모래상자', '관리자 시스템')))) +
      flex(
        desk ? go(hasFeed ? 'approvals' : 'inbox', i('bell') + badge, 'iconbtn' + (hasFeed ? ' active' : '')) : go(accountMenu, av(ops ? '운영' : '김하늘'), 'mobile-account'),
        desk ? '' : go(ops ? 'opsmenu' : 'adminmenu', i('menu'), secondary ? 'iconbtn active' : 'iconbtn'),
      ),
  )
  const bottom = div(
    'mobilebottom',
    (desk
      ? [...phoneMenus, ['workmenu', '더보기', 'menu']]
      : accessing
        ? nav
        : ops
          ? [...nav, ['ops-settings', '개인 설정', 'settings']]
          : [...nav.filter(([id]) => !['theme', 'hr', 'changes'].includes(id)), ['settings', '개인 설정', 'settings']]
    )
      .map(item)
      .join(''),
  )
  return div('shell ' + type + ' ' + extra, side + top + (hasFeed ? notificationPanel(count) : '') + div('body', content) + bottom)
}
const opsPage = (x, id = 'ops') => shell(id, x, 'ops')
const adm = (x, id = 'home') => shell(id, x, 'admin')
const desk = (nav, x, extra = '') => shell(nav, x, 'work', extra)
const userRows = [
  ['김하늘', '제품팀 · 대표', 'lilac'],
  ['이윤서', '제품팀 · 기획자', 'blue'],
  ['박솔', '디자인팀 · 디자이너', 'pink'],
  ['정다은', '디자인팀 · 팀장', 'mint'],
  ['최은호', '제품팀 · 개발자', 'peach'],
]
const hero = (k, t, desc, actions = '') =>
  div('hero', div('herotext', small(k) + `<h2>${t}</h2>` + muted(desc) + actions) + kit)
