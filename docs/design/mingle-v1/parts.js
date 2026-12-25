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
  `${label} <span class="tag lilac" style="margin-block:-4px;margin-inline-start:2px;vertical-align:top">${count}명</span>`
const filterSelect = (value) => div('input select filter-select', div('fieldval', value) + i('chevron-down', 16))
const date = (label, v) => inp(label, v, 'date')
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
// File-upload fields reuse this block in the screen specifications.
function fileAttachment(name) {
  const picker = div(
    'file-attachment-block',
    i('paperclip', 17) + div('file-attachment-copy', b('파일 첨부') +
      '<small class="file-attachment-pc">파일을 끌어 놓거나 눌러서 선택해 주세요.</small>' +
      '<small class="file-attachment-mobile">눌러서 파일을 선택해 주세요.</small>'),
  )
  const row = name
    ? div('file-attachment-row', i('file-text', 16) + b(name) + small('1 KB') + i('x', 16))
    : ''
  return div('file-attachment', picker + small('PDF · JPG · PNG · TXT · 파일당 최대 5MB') + row)
}

// 사람 고르기. 제품의 PeopleField·RouteEditor와 같은 구조로, 사람을 고르는 모든 칸이 함께 쓴다.
const pickStyle = `<style>
.pk-box{border:1px solid #e3e6f1;border-radius:14px;padding:12px;background:#fff}
.pk-box .search{width:100%;margin:0 0 6px}
.pk-head{color:var(--muted);font-size:12px;font-weight:600;margin:8px 8px 2px}
.pk-row{display:flex;align-items:center;gap:10px;min-height:42px;padding:0 4px 0 8px}
.pk-row>svg{flex:none;color:var(--muted)}
.pk-name{flex:1;min-width:0}
.pk-name span{color:var(--muted);font-size:13px;font-weight:400}
.pk-row>small{color:var(--muted)}
.pk-tag{flex:none;padding:2px 8px;border-radius:7px;background:#f7f8fc;color:var(--muted);font-size:12px}
.pk-mark{flex:none;width:17px;height:17px;border:1px solid #68718c;border-radius:5px;margin-right:2px}
.pk-mark.one{border-radius:50%}
.pk-mark.on{display:grid;place-items:center;background:var(--violet);border-color:var(--violet);color:#fff}
.pk-step{flex:none;display:grid;place-items:center;width:22px;height:22px;border-radius:7px;background:var(--violet);color:#fff;font-size:12px;font-weight:700}
.pk-lines{border-radius:14px;background:#f7f8fc;padding:4px 6px}
.pk-lines .pk-row{min-height:46px;gap:8px;padding:0 6px}
.pk-lines .pk-row>.iconbtn{flex:none}
</style>`
const pickName = (name, detail) => `<span class="pk-name"><b>${name}</b>${detail ? ` <span>${detail}</span>` : ''}</span>`
// mark: 숫자면 결재 순서, 'on'이면 선택, 그 밖에는 빈 칸. one은 한 명만 고르는 칸.
const pickPerson = (name, detail, mark, team = '', depth = 1, one = false) =>
  `<div class="pk-row" style="padding-left:${8 + depth * 22}px">${pickName(name, detail)}${team ? `<span class="pk-tag">${team}</span>` : ''}${
    typeof mark === 'number'
      ? `<span class="pk-step">${mark}</span>`
      : `<span class="pk-mark${one ? ' one' : ''}${mark === 'on' ? ' on' : ''}">${mark === 'on' && !one ? i('check', 13) : ''}</span>`
  }</div>`
const pickGroup = (name, count, open = true, depth = 0) =>
  `<div class="pk-row" style="padding-left:${8 + depth * 22}px">${i(open ? 'chevron-down' : 'chevron-right', 16)}<span class="pk-name" style="font-weight:500">${name}</span><small>${count}명</small></div>`
const pickHead = (name) => div('pk-head', name)
const pickList = (...rows) => pickStyle + div('pk-box', search('이름·팀 검색') + rows.join(''))
const routeLines = (...people) =>
  pickStyle +
  div(
    'pk-lines',
    people
      .map(([name, detail], j) => div('pk-row', `<span class="pk-step">${j + 1}</span>` + pickName(name, detail) + ic('arrow-up') + ic('arrow-down') + ic('x')))
      .join(''),
  )

const draftSteps = ['양식 선택', '문서 작성', '결재선 확인']
const footer = (to, label = '저장', target, back = '취소', danger = false) =>
  div(
    'actions',
    btn(back, to, back === '이전' ? 'arrow-left' : '', 'soft') +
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
  two(stack(b('테마 색상'), palette(idx)), sel('시간대', idx ? '도쿄 (UTC+09:00)' : '서울 (UTC+09:00)'))
const opNav = [
  ['ops', '고객사 목록', 'building-2'],
  ['events', '운영 기록', 'logs'],
]
const adNav = [
  ['home', '관리 홈', 'layout-dashboard'],
  ['members', '조직·계정', 'users-round'],
  ['domain', '회사 도메인', 'globe-2'],
  ['theme', '테마·시간대', 'palette'],
  ['rules', '정책 설정', 'sliders-horizontal'],
  ['changes', '변경 이력', 'list-checks'],
]
const workNav = [
  ['start', '대화', 'messages-square'],
  ['board', '업무', 'columns-3'],
  ['company-calendar', '일정', 'calendar-days'],
  ['inbox', '알림', 'bell'],
  ['contacts', '주소록', 'contact-round'],
  ['approvals', '결재', 'clipboard-check'],
  ['attendance', '근태·휴가', 'clock-3'],
  ['hr', '인사 관리', 'briefcase-business'],
  ['home', '관리자', 'building-2'],
]
function shell(active, content, type = 'work', extra = '') {
  const ops = type === 'ops',
    desk = type === 'work',
    nav = ops ? opNav : desk ? workNav : adNav,
    settings = ops ? 'ops-settings' : 'settings'
  const accessing = ops && ['company', 'company-edit', 'status', 'recover', 'data'].includes(current)
  const hasFeed = desk && ['inbox', 'inbox-read', 'inbox-unread', 'inbox-unread-read'].includes(current)
  const count = hasFeed && current.endsWith('-read') ? 2 : 3
  const badge = hasFeed ? div('feed-badge', count) : ''
  const item = ([id, text, key]) =>
    go(
      id,
      i(key, desk ? 22 : 20) + text + (id === 'inbox' ? badge : ''),
      'navitem ' + ((accessing ? current === id : hasFeed ? id === 'inbox' : (active === id || (active === 'company-calendar' && id === 'workmenu'))) ? 'active' : ''),
    )
  const accountMenu = ops ? 'operatormenu' : 'managermenu'
  const side = div(
    'side',
    go(accessing ? null : ops ? 'ops' : desk ? 'start' : 'home', desk ? mark + div('brand-name', logo) : logo, 'brand') +
      (desk
        ? ''
        : div('orglabel', ops ? '플랫폼 운영' : flex(box('building-2'), copy('모래상자', '관리자 시스템')))) +
      div(
        'navgroup',
        accessing
          ? item(['company', '고객사 상세', 'building-2']) + item(['data', '회사 자료', 'files'])
          : nav.map(item).join(''),
      ) +
      div(
        'bottom',
        (desk ? item([settings, '설정', 'settings-2']) : '') +
          go(
            desk ? 'account' : accessing ? null : accountMenu,
            desk
              ? av()
              : person(ops ? '김민준' : '김하늘', ops ? '플랫폼 운영자' : '최고관리자') +
                  (accessing ? '' : i('chevron-up', 17)),
            'me',
          ),
      ),
  )
  const secondary = !desk && !ops && ['domain', 'theme', 'changes'].includes(active)
  const top = div(
    'mobiletop',
    flex(mark, b(ops ? '플랫폼 운영' : desk ? '모래상자' : '모래상자 관리')) +
      (accessing
        ? tag('회사 자료 열람 중', 'peach')
        : flex(
            desk ? go(hasFeed ? 'approvals' : 'inbox', i('bell') + badge, 'iconbtn' + (hasFeed ? ' active' : '')) : go(accountMenu, av(ops ? '김민준' : '김하늘'), 'mobile-account'),
            desk ? '' : go(ops ? 'opsmenu' : 'adminmenu', i('menu'), secondary ? 'iconbtn active' : 'iconbtn'),
          )),
  )
  const bottom = div(
    'mobilebottom',
    (desk
      ? [...nav.filter(([id]) => id !== 'inbox' && id !== 'company-calendar').slice(0, 4), ['workmenu', '더보기', 'menu']]
      : ops
        ? [...nav, ['ops-settings', '개인 설정', 'settings-2']]
        : [...nav.slice(0, 2), ['rules', '정책 설정', 'sliders-horizontal'], ['settings', '개인 설정', 'settings-2']]
    )
      .map(item)
      .join(''),
  )
  return div('shell ' + type + ' ' + extra, side + top + (hasFeed ? notificationPanel(count) : '') + div('body', content) + (accessing ? '' : bottom))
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
