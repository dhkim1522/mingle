// 구성원 상태: 상태 이름은 프로필과 내 상태에만 쓴다. 색 점은 ‘내 상태’ 창에서 이름과 함께만 쓴다.
const presence = {
  working: ['근무 중', '#08745f', '출근하면 근무 중, 퇴근하면 퇴근으로 바뀌어요'],
  meeting: ['회의 중', '#255fbc', '일정의 미팅 시간에 자동으로 바뀌어요'],
  leave: ['휴가', '#a45214', '승인된 휴가 기간에 자동으로 바뀌어요'],
  busy: ['바쁨', '#b02c60', '알림을 줄이고 싶을 때'],
  away: ['자리 비움', '#566080', '잠시 자리를 비울 때'],
}
const sdot = (key) =>
  `<span style="display:inline-block;flex:none;width:10px;height:10px;border-radius:50%;margin-right:8px;vertical-align:1px;background:${presence[key][1]}"></span>`
const status = (key, extra = '') => `<span style="white-space:nowrap">${presence[key][0]}${extra}</span>`
const dotStatus = (key, extra = '') => `<span style="white-space:nowrap">${sdot(key)}${presence[key][0]}${extra}</span>`
const contactStatus = { 김하늘: 'meeting', 이윤서: 'leave', 박솔: 'working' }
// 대화의 아바타에는 근무 중일 때만 초록 점을 붙인다. 회의 중이거나 바쁨이어도 근무 중이면 붙는다.
const face = (name, c = 'lilac') =>
  `<div class="avatar ${c}" style="position:relative">${name.slice(-2)}${
    ['working', 'meeting', 'busy'].includes(contactStatus[name])
      ? `<span role="img" aria-label="근무 중" style="position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:50%;background:#0b8f70;box-shadow:0 0 0 2px #fff"></span>`
      : ''
  }</div>`
// 보내지 못한 메시지는 쓴 자리의 내 말풍선에 남긴다. 실패한 말풍선 옆 아이콘이 메뉴를 열고,
// 뒤에 쓴 메시지는 흐린 말풍선과 시계 아이콘으로 차례를 기다린다.
function pendingBubbles(menu) {
  const own = (text, style, foot, extra = '') =>
    `<div class="bubble own"><div class="msg"><div class="msgbody" style="${style}">${text}</div>${foot}</div>${extra}</div>`
  const options = menu
    ? `<div style="position:absolute;top:calc(100% + 4px);left:0;z-index:3;min-width:158px;padding:5px;background:#fff;border:1px solid var(--stroke);border-radius:12px;box-shadow:0 12px 30px rgba(39,45,80,.14);color:var(--ink)">${menuItem('message-sending', 'refresh-cw', '다시 보내기')}<div style="color:var(--red)">${menuItem('chat', 'trash-2', '삭제')}</div></div>`
    : ''
  const trigger = `<div class="msgacts" style="position:relative">${go(menu ? 'send-error' : 'send-error-menu', i('circle-alert', 20), 'iconbtn')}${options}</div>`.replace(
    'class="iconbtn"',
    `class="iconbtn" aria-label="전송 실패, 메뉴 열기" style="color:var(--red);border-radius:50%${menu ? ';background:#ffebf3' : ''}"`,
  )
  return (
    own(
      '네, 검토한 뒤 오후에 공유드릴게요.',
      'background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px #b02c60',
      '<small style="color:#b02c60">연결되면 전송 여부를 확인하고 다시 시도해요.</small>',
      trigger,
    ) +
    own(
      '수정본은 오후에 올릴게요.',
      'background:#efedff;color:#5742bd',
      `<small role="img" aria-label="전송 대기 중" style="display:flex;color:var(--muted)">${i('clock-3', 15)}</small>`,
    )
  )
}

const ROOM_MENU_CSS = `.shell.messenger{ position: relative;} .roommenu{ position: absolute; top: 262px; left: 232px; z-index: 3; width: 206px; padding: 6px; border: 1px solid var(--stroke); border-radius: 14px; background: #fff; box-shadow: 0 14px 40px #2221472e;} .roommenu hr, .roomsheet hr{ border: 0; border-top: 1px solid var(--stroke); margin: 5px 4px;} .roommenu > small, .roomsheet > small{ display: block; padding: 6px 10px 2px; font-size: 12px; color: var(--muted);} .roommenu-item{ padding: 9px 10px; border-radius: 9px; font-size: 14px; color: var(--ink);} .roommenu-item .flex{ gap: 10px;} .roommenu-item.checked{ color: #5742bd; font-weight: 700;} .roommenu-item.leave{ color: var(--red);} .roomsheet-shade{ position: absolute; inset: 0; z-index: 3; background: #292c5038;} .roomsheet{ position: absolute; inset: auto 0 0; padding: 8px 14px 22px; border-radius: 22px 22px 0 0; background: #fff;} .roomsheet > .flex{ gap: 10px; padding: 8px 6px 10px; font-size: 16px;} .roomsheet .roommenu-item{ padding: 13px 10px; font-size: 15px;} .roomsheet .grab{ width: 36px; height: 4px; margin: 2px auto 8px; border-radius: 2px; background: #d6dbee;} .sysline{ justify-self: center; padding: 5px 12px; border-radius: 999px; background: #f1f2f8; color: #5b6283; font-size: 12px;}`
// 1:1 대화방 메뉴 위치와 숨김 토스트(공통 완료 토스트의 정적 표현). 이 두 화면에서만 쓴다.
const DIRECT_HIDE_CSS = `.roommenu.dmmenu{ top: 392px; left: 250px;} .hidtoast{ position: absolute; z-index: 3; display: flex; align-items: center; gap: 10px; height: 50px; padding: 0 10px 0 14px; border-radius: 12px; border: 1px solid #afe3d0; background: #dff6ee; color: #08745f; font-size: 14px; font-weight: 550; box-shadow: 0 14px 40px #2221472b;} .hidtoast b{ display: block; padding: 5px 9px; border-radius: 8px; background: #ffffffb3; font-size: 13.5px; font-weight: 750;} .hidrow{ display: flex; align-items: center; gap: 10px; width: 100%; height: 100%;} .hidrow > span{ flex: 1;} .hidtoast.at-pc{ left: 760px; top: 690px;} .hidtoast.at-phone{ left: 20px; right: 20px; top: 630px;}`

// 멘션 목록·강조·알림도 대화 화면 몇 곳에서만 쓰므로 여기서 정의한다.
const MENTION_CSS = `.shell.messenger{ position: relative;} .composer{ position: relative;} .mentionlist{ position: absolute; left: 8px; bottom: calc(100% + 8px); z-index: 3; width: min(320px, calc(100% - 16px)); padding: 6px; border: 1px solid var(--stroke); border-radius: 14px; background: #fff; box-shadow: 0 14px 40px #2221472e;} .mentionlist > small{ display: block; padding: 6px 10px 4px; font-size: 12px; font-weight: 650; color: var(--muted);} .mentionlist .opt{ gap: 10px; min-height: 48px; padding: 6px 10px; border-radius: 9px;} .mentionlist .opt.sel{ background: #ece9ff;} .mentionlist .opt b{ display: block; font-size: 14px;} .mentionlist .opt small{ display: block; font-size: 12px; color: var(--muted);} .mentionall{ display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 50%; background: var(--violet); color: #fff; font-weight: 700;} .mention{ padding: 0 3px; border-radius: 5px; background: #ece9ff; color: #4736a1;} .bubble.own .mention{ background: #ffffff33; color: inherit;} .bubble.mentioned{ margin: -6px -8px; padding: 6px 8px; border-radius: 12px; background: #f2f0ff; box-shadow: inset 3px 0 0 var(--violet);} .bubble.mentioned .mention{ background: #fff;} .roomat{ display: inline-grid; place-items: center; width: 20px; height: 20px; margin-left: 6px; border-radius: 50%; background: var(--violet); color: #fff; font-size: 12px; font-weight: 700; vertical-align: middle;} .mentionalert{ position: absolute; top: 20px; right: 24px; z-index: 3; width: 360px; gap: 12px; padding: 14px 16px; border-radius: 16px; background: #fff; box-shadow: 0 12px 32px #292c5030; align-items: flex-start;} .mentionalert .copy{ display: grid; gap: 3px; min-width: 0;} .mentionalert .copy span{ overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13px;} @media (max-width: 700px){ .mentionalert{ left: 10px; right: 10px; top: 10px; width: auto;}}`
// 대화방 안 검색 패널은 이 화면에서만 쓴다. PC는 대화 오른쪽에, 모바일은 대화를 덮어 보여 준다.
// 목록 위 검색 결과: 맞은 글자를 강조하고 둘째 줄 오른쪽에 건수를 둔다.
const SEARCH_CSS = `.rooms .search .typed{ flex: 1; color: var(--ink);} .rooms .search .clear{ display: flex;} .rooms mark{ border-radius: 3px; background: #ece9ff; color: #4736a1; font-weight: 700;} .rooms .room > .flex{ width: 100%; min-width: 0;} .rooms .room .copy{ flex: 1; min-width: 0;} .rooms .room .copy small{ min-width: 0;} .rooms .hitline{ display: flex; gap: 6px;} .rooms .hitline > span:first-child{ flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;} .rooms .hitline > span:last-child{ flex: none;}`
const FIND_CSS = `.talk{ display: grid; grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr) 320px;} .talk > .chatheader{ grid-column: 1 / -1;} .talk > .messages, .talk > .composer{ grid-column: 1;} .findpane{ grid-area: 2 / 2 / 4 / 3; display: grid; align-content: start; gap: 14px; padding: 18px; border-left: 1px solid var(--stroke);} .findbar{ display: flex; align-items: center; gap: 6px;} .findbar > .search{ flex: 1; min-width: 0; color: var(--ink);} .findpane .result{ display: grid; gap: 4px; font-size: 14px; line-height: 1.6;} .findpane .result small{ font-size: 12px;} .findpane mark{ border-radius: 3px; background: #ece9ff; color: #4736a1; font-weight: 700;} .findhits{ display: grid; gap: 6px;} .chatheader .iconbtn.finding{ background: #ece9ff; color: #5742bd;} @media (max-width: 700px){ .talk{ grid-template-columns: minmax(0, 1fr);} .talk > .messages, .talk > .composer{ display: none;} .findpane{ grid-column: 1; padding: 12px 16px; border-left: 0;}}`
icons['forward'] = '<path d="m15 17 5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>'
icons['list-plus'] =
  '<path d="M16 5H3"/><path d="M11 12H3"/><path d="M16 19H3"/><path d="M18 9v6"/><path d="M21 12h-6"/>'
// 대화방 공지. 공지 줄과 대화방 정보는 이 화면들에서만 쓰므로 여기서 스타일을 정의한다.
const NOTICE_CSS = `.nbar{ display: flex; align-items: stretch; background: #f5f3ff; border-bottom: 1px solid #e6e2fa; color: var(--ink); font-size: 14px; line-height: 1.5;} .nbar .nline{ display: flex; gap: 10px; flex: 1; min-width: 0; padding: 11px 0 11px 16px; cursor: pointer;} .nbar .nline > svg{ flex: none; color: var(--deep); margin-top: 2px;} .nbar .nt{ flex: 1; min-width: 0;} .nbar b{ color: var(--deep); font-size: 13px; margin-right: 8px;} .nbar .one{ display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;} .nbar .full{ display: block; max-height: 40vh; overflow: auto;} .nbar .nchev{ width: 48px; min-height: 44px; align-self: flex-start; color: var(--muted);} .nlab{ margin: 2px 0 -12px; font-size: 12px; font-weight: 650; color: var(--muted);} .ncard{ padding: 16px; border: 1px solid var(--stroke); border-radius: 16px; background: #fff;} .ncard p{ margin: 0; font-size: 15px; line-height: 1.6;} .ncard p.empty{ color: var(--muted);} .ncard > small, .nrow small{ display: block; margin-top: 8px; color: var(--muted); font-size: 12px;} .ncard .acts{ display: flex; gap: 8px; margin-top: 14px;} .ncard .acts .btn{ min-height: 36px; padding: 0 13px; font-size: 14px;} .ncard .acts .rm{ color: var(--red);} .nlist .listrow{ padding-block: 12px;} .nrow{ padding: 14px 2px; border-bottom: 1px solid var(--stroke);} .nrow:last-child{ border-bottom: 0;} .nrow p{ margin: 0; font-size: 14px; line-height: 1.55;} .nrow small{ margin-top: 6px;} .input.ntext{ min-height: 150px; border-color: var(--violet); box-shadow: 0 0 0 3px #e9e5ff; line-height: 1.6;} .ncount{ margin-top: -12px; text-align: right; color: var(--muted); font-size: 12px;} @media (max-width: 700px){ .shade:has(> .nsheet){ padding: 0; place-items: stretch;} .modal.nsheet{ width: 100%; min-height: 100vh; border-radius: 0; box-shadow: none;} .nsheet .cap{ min-height: 60px; padding: 14px 16px; background: #fff; border-bottom: 1px solid var(--stroke);} .nsheet .cap > .iconbtn{ top: 10px;} .nsheet .inside{ padding: 16px;}}`
const noticeStyle = `<style>${NOTICE_CSS}</style>`
// 지난 공지 끝의 이어 받기 실패 줄. 이 화면에서만 쓴다.
const NOTICE_MORE_CSS = `.nmore{ display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 10px; min-height: 40px; margin-top: 6px; color: var(--muted); font-size: 12px;} .nmore .err{ color: var(--red);} .nmore .btn.sm{ min-height: 32px; padding: 0 12px; font-size: 13px;}`
const noticeLines = [
  '[홈페이지 공개 안내]',
  '12/21(월) 오전 10시 공개 예정이에요.',
  '신청 완료 문구 최종본은 금요일까지 확정해 주세요.',
  '확인 메일 제목은 서비스 이름으로 시작해요.',
]
// 공지 줄: 본문을 누르면 대화방 정보, 오른쪽 버튼은 그 자리에서 펼치기·접기만 한다.
function noticeBar(text, open = false) {
  const lines = Array.isArray(text) ? text : [text]
  const body = open
    ? `<b>공지</b><span class="full">${lines.join('<br>')}</span>`
    : `<span class="one"><b>공지</b>${lines.join(' ')}</span>`
  return div(
    'nbar',
    go('room-info', i('megaphone', 18) + div('nt', body), 'nline') +
      `<div class="iconbtn nchev" data-to="${open ? 'room-notice' : 'notice-open'}" role="button" aria-label="${open ? '공지 접기' : '공지 펼치기'}">${i(open ? 'chevron-up' : 'chevron-down', 20)}</div>`,
  )
}
function roomInfo(empty) {
  const current = empty
    ? div('ncard', '<p class="empty">등록된 공지가 없어요.</p>')
    : div(
        'ncard',
        `<p>${noticeLines.join('<br>')}</p>` +
          small('김하늘 · 12월 14일 11:50') +
          div('acts', btn('수정', 'notice-edit', 'pencil') + btn('내리기', 'notice-removed', '', 'rm')),
      )
  return (
    noticeStyle +
    div('nlab', '현재 공지') +
    current +
    div(
      'nlist',
      go('notice-write', flex(box('plus'), b('새 공지 작성')), 'listrow invite-open') +
        go('notice-past', flex(box('history'), b('지난 공지')) + flex(small('3'), i('chevron-right', 18)), 'listrow'),
    )
  )
}
const pastNotices = [
  ['12월 10일 09:30', '이윤서', '12/14(월) 오전 10시 새 홈페이지 점검 회의<br>자료는 전날까지 올려 주세요.'],
  ['12월 3일 14:10', '박솔', '시안 검토는 이 대화방에서 진행해요. 의견은 답장으로 남겨 주세요.'],
  ['11월 26일 11:00', '김하늘', '출시 TF 주간 회의는 매주 월요일 오전 10시예요.'],
]
const morePastNotices = [
  ['11월 19일 16:20', '이윤서', '배포 일정이 바뀌면 이 대화방에서 먼저 알릴게요.'],
  ['11월 12일 09:05', '박솔', '테스트 계정은 개발팀에 요청해 주세요.'],
]
const noticeText = (value, count) =>
  noticeStyle +
  div('field', div('input area ntext' + (value ? '' : ' hint'), div('fieldval', value || '공지 내용'))) +
  div('ncount', `${count} / 1,000`)
// Message menu and forwarding. Inline styles keep the shared sheets unchanged.
const forwardText = '모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?'
const menuItem = (to, icon, label) =>
  `<div ${to ? `data-to="${to}"` : ''} style="display:flex;gap:10px;align-items:center;min-height:44px;padding:8px 12px;border-radius:8px;font-size:14px;font-weight:550;white-space:nowrap">${i(icon, 18)}${label}</div>`
const messageMenu = `<div class="msgacts" style="position:relative"><div class="iconbtn" style="background:#ece9ff;color:#5742bd">${i('ellipsis', 19)}</div><div style="position:absolute;top:calc(100% + 4px);right:0;z-index:3;min-width:158px;padding:5px;background:#fff;border:1px solid var(--stroke);border-radius:12px;box-shadow:0 12px 30px rgba(39,45,80,.14);color:var(--ink)">${menuItem('message-reply', 'reply', '답장')}${menuItem('message-forward', 'forward', '전달')}${menuItem('notice-posted', 'megaphone', '공지로 등록')}${menuItem('from-chat', 'list-plus', '업무 만들기')}</div></div>`
const forwardedLabel = `<span style="display:flex;align-items:center;gap:5px;font-size:12px;font-weight:600;opacity:.85;margin-bottom:4px">${i('forward', 14)}전달된 메시지</span>`
function forwardTargets() {
  return stack(
    `<div style="display:grid;gap:3px;padding:12px 14px;border-radius:14px;background:#f7f8fc;font-size:14px"><small style="font-size:12px;font-weight:650;color:var(--muted)">이윤서의 메시지</small><span>${forwardText}</span></div>`,
    pickField(
      '전달할 곳 <span class="tag lilac" style="margin-block:-4px;margin-inline-start:2px;vertical-align:top">2곳</span>',
      '디자인 리뷰, 박솔',
      pickList(
        pickRow('디자인 리뷰', '대화방', true) + pickRow('제품팀 주간 회의', '대화방') + pickPeople(['박솔']),
        false,
        '대화방·이름 검색',
      ),
    ),
  )
}

function chats(id) {
  // 안 읽은 대화가 없으면 PC는 마지막에 열었던 대화를 보여 준다. start-empty는 대화방이 하나도 없는 첫 사용이다.
  const first = id === 'start',
    empty = id === 'start-empty',
    searchMode = id === 'message-search',
    // 돋보기는 열어 둔 대화만 찾는다. 모든 대화를 찾는 message-search는 목록의 검색 칸이 연다.
    // 목록에서 여러 건이 맞은 대화방을 누르면 같은 검색어로 chat-find가 이어진다.
    finding = id === 'chat-find',
    unread = id === 'unread',
    // 1:1 대화 메뉴는 이름 변경·멘션 없이 맨 아래가 ‘대화 숨기기’다. 숨기면 열린 대화는 그대로 두고 목록에서만 뺀다.
    directMenu = id === 'direct-menu',
    hid = id === 'room-hidden',
    dm = id === 'direct' || directMenu || hid,
    reply = id === 'message-reply',
    failMenu = id === 'send-error-menu',
    error = id === 'send-error' || failMenu,
    sending = id === 'message-sending',
    edit = id === 'message-edit',
    edited = id === 'message-edited',
    refreshError = id === 'room-refresh-error',
    capturing = id === 'capture',
    // 보낸 이미지는 첨부 파일 대신 그림으로 보인다. 여러 장은 한 묶음이다.
    pictured = id === 'chat-image',
    captured = id === 'capture-attached',
    // 화면을 준비하는 동안 캡처 아이콘 자리에 진행 표시를 둔다.
    preparing = id === 'capture-preparing',
    menu = id === 'room-menu',
    pinned = id === 'room-pinned',
    renamed = id === 'room-renamed',
    picking = id === 'mention-pick',
    // 참여자 10명 이상인 방에서 @모두가 든 메시지를 보내기 직전.
    callingAll = id === 'mention-all-confirm',
    called = id === 'mention-shown',
    menuOpen = id === 'message-menu',
    forwarded = id === 'message-forwarded',
    joined = id === 'chat-joined',
    // 공지 줄은 공지가 있는 대화방에만 보인다. 등록 직후에는 메시지 본문으로 바뀐다.
    posted = id === 'notice-posted',
    noticeOpen = id === 'notice-open',
    noticed = id === 'room-notice' || noticeOpen || posted,
    removedNotice = id === 'notice-removed',
    // The inviter lands in the new group made from the direct room with 이윤서.
    fromDirect = id === 'direct-invited'
  // A group made from a direct room has no name, so each person sees the others.
  const newGroup = '이윤서, 정다은'
  const mention = (name) => `<strong class="mention">@${name}</strong>`
  const groupName = renamed ? '출시 TF' : '신규 서비스 출시 준비'
  // 고정 핀과 알림 끔 표시는 시각 자리 앞에 작은 아이콘으로 둔다.
  const mark = (icon, label) =>
    `<span role="img" aria-label="${label}" style="display:inline-flex;color:#8a90ad;margin-right:3px;vertical-align:-2px">${i(icon, 14)}</span>`
  // 안 읽은 방만 이름을 굵게 한다. 알림을 끈 방의 숫자는 옅은 회색이고 메뉴 숫자에 넣지 않는다.
  const room = (personName, info, time, key, badge, c, extra = '', after = '', muted = false) =>
    go(
      key,
      flex(
        personName === groupName ? box('hash') : face(personName, c),
        div('copy', between(b(personName), small(extra + time + after)) + between(small(info), badge ? div('menu-count' + (muted ? ' quiet' : ''), badge) : '')),
      ),
      'room ' + (badge && !muted ? 'fresh ' : '') + (key && dm === (key === 'direct') && !unread && !menu && !pinned && !fromDirect ? 'picked' : ''),
    )
  const roomItem = (icon, text, to, extra = '') =>
    go(
      to,
      flex(i(icon, 17), `<span style="flex:1">${text}</span>`, extra),
      'roommenu-item' + (icon === 'log-out' ? ' leave' : '') + (extra ? ' checked' : ''),
    )
  const directMenuBody =
    roomItem('pin', '상단 고정', null) +
    '<hr>' +
    small('이 대화방 알림') +
    roomItem('bell', '모든 메시지', null, i('check', 16)) +
    roomItem('bell-off', '알림 끄기', null) +
    '<hr>' +
    roomItem('eye-off', '대화 숨기기', 'room-hidden')
  const menuBody =
    roomItem('pin', '상단 고정', 'room-pinned') +
    roomItem('pencil', '대화방 이름 변경', 'room-rename') +
    '<hr>' +
    small('이 대화방 알림') +
    roomItem('bell', '모든 메시지', null, i('check', 16)) +
    roomItem('at-sign', '멘션된 메시지만', null) +
    roomItem('bell-off', '알림 끄기', null) +
    '<hr>' +
    roomItem('log-out', '대화방 나가기', 'room-leave')
  // 대화방 메뉴와 시스템 안내는 이 화면들에서만 쓰므로 공통 스타일시트 대신 여기서 정의한다.
  const roomStyle = `<style>${ROOM_MENU_CSS}</style>`
  // @모두는 나를 뺀 참여자 수를 알려 준다. 1:1 대화에서는 목록을 띄우지 않는다.
  const option = (icon, name, detail, on = false) =>
    div('opt flex' + (on ? ' sel' : ''), icon + div('', b(name) + small(detail)))
  const mentionList = picking
    ? div(
        'mentionlist',
        small('이 대화방 참여자') +
          option('<span class="mentionall">@</span>', '모두', '이 대화방 참여자 2명에게 알려요', true) +
          option(face('박솔', 'pink'), '박솔', '디자인팀 · 디자이너') +
          option(face('이윤서', 'blue'), '이윤서', '제품팀 · 기획자'),
      )
    : ''
  const mentionAlert = called
    ? div(
        'mentionalert flex',
        av('이윤서', 'blue') +
          div(
            'copy',
            b('이윤서님이 회원님을 멘션했어요') +
              small(groupName) +
              '<span>@김하늘 모바일에서 체험 신청부터 메일 확인까지…</span>',
          ),
      )
    : ''
  // 공통 완료 토스트: 옅은 초록 바탕, 체크, 되돌리기와 닫기.
  const hidToast = div(
    'hidrow',
    i('circle-check', 18) + '<span>대화를 숨겼어요.</span>' + go('direct', b('되돌리기')) + i('x', 16),
  )
  const roomMenu = (picking || called ? `<style>${MENTION_CSS}</style>` : '') + mentionAlert + (menu || pinned || renamed || directMenu || hid ? roomStyle : '') + (directMenu || hid ? `<style>${DIRECT_HIDE_CSS}</style>` : '') + (menu
    ? div('pc roommenu', menuBody) +
      div('phone roomsheet-shade', div('roomsheet', div('grab', '') + flex(box('hash'), b(groupName)) + menuBody))
    : directMenu
    ? div('pc roommenu dmmenu', directMenuBody) +
      div('phone roomsheet-shade', div('roomsheet', div('grab', '') + flex(av('이윤서', 'blue'), b('이윤서')) + directMenuBody))
    : hid
    ? div('pc hidtoast at-pc', hidToast) + div('phone hidtoast at-phone', hidToast)
    : '')
  const keyword = searchMode ? '박솔' : finding ? '메일' : ''
  const strong = (text) => text.replace(keyword, `<mark>${keyword}</mark>`)
  const found = (to, icon, title, line, time = '', count = 0, picked = false) =>
    go(
      to,
      flex(
        icon,
        div(
          'copy',
          between(b(strong(title)), small(time)) +
            small(count ? `<span class="hitline"><span>${strong(line)}</span><span>${count}건</span></span>` : line),
        ),
      ),
      'room' + (picked ? ' picked' : ''),
    )
  const welcome = () => div(
    'welcome',
    kit +
      `<h2>${unread ? '안 읽은 대화가 있어요' : '대화를 시작해 볼까요?'}</h2>` +
      (unread
        ? main('새 메시지 읽기', 'chat', 'messages-square')
        : main('새 대화', 'new-room', 'plus')),
  )
  const list = div(
    'rooms',
    between(`<h2>대화</h2>`, ic('square-pen', 'new-room')) +
      (keyword
        ? `<style>${SEARCH_CSS}</style>` +
          div('search', i('search', 17) + `<span class="typed">${keyword}</span>` + go('start', i('x', 16), 'clear'))
        : search('구성원·대화방·메시지 검색', 'message-search')) +
      (searchMode
        ? stack(
            small('구성원'),
            found('direct', face('박솔', 'pink'), '박솔', '디자인팀 · 디자이너'),
            small('대화방'),
            found('chat', box('hash'), groupName, '첫 화면은 박솔님 시안으로 진행해요.', '11:57', 1),
            found('direct', face('이윤서', 'blue'), '이윤서', '박솔님께 문구도 전달했어요.', '11:06', 1),
            found('chat', box('hash'), '박솔, 이윤서', '회의실은 3층으로 잡았어요.', '어제'),
          )
        : finding
        ? stack(
            small('대화방'),
            found('chat', box('hash'), '메일 문구 정리', '메일 첫 줄을 짧게 줄였어요.', mark('pin', '고정됨') + '12월 10일', 1),
            found('chat-find', box('hash'), groupName, '…신청부터 메일 확인까지 한 번 더', '11:57', 3, true),
            found('direct', face('이윤서', 'blue'), '이윤서', '확인 메일 문구 정리했어요.', '11:06', 1),
          )
        : stack(
            tabs(
              [
                ['start', '전체'],
                ['unread', '안 읽음' + (unreadMenus[id]?.start ? ' ' + unreadMenus[id].start : '')],
              ],
              unread ? 'unread' : 'start',
            ),
            empty ? div('phone', welcome()) : '',
            empty ? '' : small(pinned ? '고정' : '그룹 대화'),
            (fromDirect
              ? go(
                  'direct-invited',
                  flex(
                    box('hash'),
                    div(
                      'copy',
                      between(b(newGroup), small('방금')) + small('김하늘님이 정다은님을 초대했어요'),
                    ),
                  ),
                  'room picked',
                )
              : '') +
            (empty ? '' : room(
              groupName,
              renamed ? '하늘님이 대화방 이름을 변경했어요' : '모바일에서 체험 신청부터…',
              renamed ? '12:03' : '11:57',
              'chat',
              unread || menu || pinned || directMenu || hid ? '3' : '',
              undefined,
              pinned ? mark('pin', '고정됨') : '',
              called ? '<span class="roomat" role="img" aria-label="나를 멘션한 메시지">@</span>' : '',
            )),
            !unread && !empty
              ? small('1:1 대화') +
                  (hid ? '' : room('이윤서', '확인 메일 문구 정리했어요.', '11:06', 'direct', '', 'blue')) +
                  room('박솔', '시안 한번 확인 부탁드려요.', '어제', null, pinned ? '1' : '', 'pink', pinned ? mark('bell-off', '알림 꺼짐') : '', '', pinned)
              : '',
          )),
  )
  const bubble = (n, time, text, extra = '', highlight = false) => {
    const me = !n
    return div(
      'bubble ' + (me ? 'own' : '') + (highlight === true ? ' hit' : '') + (highlight === 'mention' ? ' mentioned' : ''),
      (me ? '' : face(n, n === '이윤서' ? 'blue' : 'pink')) +
        div(
          'msg',
          (me ? '' : b(n)) +
            (highlight === 'editing'
              ? `<div class="msgbody" style="box-shadow:0 0 0 2px #fff,0 0 0 4px var(--violet)">${text}</div>`
              : div('msgbody', text)) +
            small(time),
        ) +
        extra,
    )
  }
  const originalText = '좋아요. 제가 메일 제목도 서비스 이름으로 시작하게 바꿀게요.'
  const editedText = '좋아요. 메일 제목은 서비스 이름으로 시작하게 바꾸고 오늘 오후에 공유할게요.'
  const action = div('msgacts', ic('ellipsis', 'message-menu'))
  const hit = (who, time, text) =>
    go('chat', flex(face(who, who === '이윤서' ? 'blue' : 'lilac'), div('', small(`${who} · 12월 14일 ${time}`) + `<span>${text.replace('메일', '<mark>메일</mark>')}</span>`)), 'result')
  const findPane = finding
    ? `<style>${FIND_CSS}</style>` +
      div(
        'findpane',
        div('findbar', search('메일', null) + ic('x', 'chat')) +
          b('메시지 3건') +
          div(
            'findhits',
            hit('이윤서', '11:57', forwardText) +
              hit('김하늘', '11:49', originalText) +
              hit('이윤서', '11:36', '체험 신청하신 분들이 확인 메일을 어디서 찾는지 많이 물어봤어요.'),
          ),
      )
    : ''
  const talk = div(
    'talk',
    div(
      'chatheader',
      flex(
        div('phone', ic('arrow-left', 'start')),
        dm ? go('profile', face('이윤서', 'blue') + '<h3>이윤서</h3>', 'flex') : box('hash'),
        dm ? '' : `<h3>${fromDirect ? newGroup : groupName}</h3>`,
      ) +
        flex(
          div('pc', dm ? '제품팀' : joined ? '참여자 4명' : callingAll ? '참여자 48명' : '참여자 3명'),
          finding ? go('chat', i('search', 19), 'iconbtn finding') : ic('search', 'chat-find'),
          ic('users-round', dm ? 'direct-people' : 'chat-people'),
          ic('info', 'room-info'),
          div('phone', ic('ellipsis', 'workmenu')),
        ),
    ) +
      (noticed ? noticeStyle + noticeBar(posted ? forwardText : noticeLines, noticeOpen) : '') +
      (refreshError
        ? `<div class="note peach between" style="margin: 8px 12px 0; padding-block: 8px">${flex(i('triangle-alert', 17), '대화 목록을 갱신하지 못했어요.')}${btn('다시 시도', 'chat')}</div>`
        : '') +
      div(
        'messages',
        div('dateline', '2026년 12월 14일 월요일') +
          (joined
            ? div('syspill', '이윤서님이 김하늘님을 초대했어요') +
              bubble(
                '이윤서',
                '11:57',
                // A quote of a message from before joining: preview only, no jump.
                `<div class="lockedquote" style="cursor:pointer;display:block;width:0;min-width:100%;overflow:hidden"><span style="display:block;min-width:0"><b style="display:block;font-size:13px">박솔</b><span style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">체험 신청 안내 문구 초안 올려요. 첫 문단만 봐 주세요.</span></span></div>` +
                  '이 문구로 정리하면 될 것 같아요. 김하늘님도 확인 부탁드려요.',
                action,
              ) +
              bubble('', '12:03', '네, 지금부터 함께 볼게요.')
            : fromDirect
            ? div('syspill', '김하늘님이 정다은님을 초대했어요')
            : dm
            ? bubble(
                '이윤서',
                '11:06',
                '확인 메일 문구 정리했어요. 아직 보완할 부분이 있을까요?',
                action,
              ) + bubble('', '11:12', '고마워요. 신청 직후에 보이는 문구도 함께 맞춰볼게요.')
            : bubble(
                '',
                '11:32',
                '다음 주부터 새 홈페이지를 공개하려고 해요. 첫 방문에서 어떤 점이 헷갈렸는지 같이 정리해 볼까요?',
              ) +
              bubble(
                '이윤서',
                '11:36',
                '체험 신청하신 분들이 확인 메일을 어디서 찾는지 많이 물어봤어요.',
                action,
              ) +
              bubble(
                '박솔',
                '11:42',
                '신청 완료 화면에 받은편지함을 확인해 달라는 문구를 넣어 볼게요.',
              ) +
              bubble(
                '',
                edited ? '11:49 · 수정됨' : '11:49',
                edited ? editedText : called ? mention('박솔') + ' ' + originalText : originalText,
                '',
                edit && 'editing',
              ) +
              (first ? '' : div('dateline fresh', '여기부터 새 메시지')) +
              bubble(
                '이윤서',
                '11:57',
                (called ? mention('김하늘') + ' ' : '') + forwardText,
                menuOpen ? messageMenu : action,
                called && 'mention',
              ) +
              (pictured ? sentImages(action) : '') +
              (forwarded ? bubble('', '12:30', forwardedLabel + forwardText) : '')) +
          (sending
            ? `<div class="bubble own"><div class="msg"><div class="msgbody" style="background:#efedff;color:#5742bd">네, 검토한 뒤 오후에 공유드릴게요.</div><small role="img" aria-label="전송 중" style="display:flex;color:var(--muted)">${i('clock-3', 15)}</small></div></div>`
            : '') +
          (error ? pendingBubbles(failMenu) : '') +
          (renamed ? div('sysline', '하늘님이 대화방 이름을 ‘출시 TF’(으)로 변경했어요') : '') +
          (posted ? div('syspill', '김하늘님이 공지를 등록했어요') : '') +
          (removedNotice ? div('syspill', '김하늘님이 공지를 내렸어요') : ''),
      ) +
      // 최신 메시지 floats over the bottom of the list, so showing it never resizes the list.
      (reply
        ? `<div style="position:relative;height:0"><div class="btn latest" style="position:absolute;bottom:14px;left:50%;transform:translateX(-50%);z-index:1;margin:0;box-shadow:0 24px 75px #22214724">${i('arrow-down', 16)}최신 메시지</div></div>`
        : '') +
      (captured ? captureChip() : '') +
      div(
        'composer',
        mentionList +
        (reply
          ? div(
              'quoted',
              between(copy('이윤서에게 답장', '모바일에서 체험 신청부터 메일 확인까지…'), ic('x', 'chat')),
            )
          : edit
            ? div(
                'quoted',
                between(
                  `<div class="copy" style="flex:1;min-width:0"><b>메시지 수정</b><small style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${originalText}</small></div>`,
                  ic('x', 'chat'),
                ),
              )
            : '') +
          (edit
            ? div('', editedText)
            : reply
            ? div(
                '',
                '첫 방문 흐름은 제가 확인할게요.<br>신청 완료 화면의 문구도 함께 볼게요.<br>모바일은 글자 크기를 키운 상태로 볼게요.<br>내일 오전에 정리해서 공유할게요.',
              )
            : refreshError
              ? div('', '화면 흐름은 제가 확인할게요.')
              : picking
                ? div('', '내일 시안 확인 부탁해요 @')
                : callingAll
                  ? div('', '@모두 내일 10시 전체 회의 있어요')
                  : muted('메시지 보내기')) +
          between(
            flex(
              edit
                ? `<button class="iconbtn" type="button" aria-label="파일 첨부" disabled style="opacity:.52">${i('paperclip')}</button>`
                : ic('paperclip'),
              ic('smile'),
              edit && !scheduleMobile() ? small('Esc 키로 취소') : '',
              edit
                ? ''
                : preparing
                  ? `<div class="iconbtn" role="img" aria-label="화면 준비 중"><span style="display:block;width:16px;height:16px;border:2px solid var(--violet);border-right-color:transparent;border-radius:50%"></span></div>`
                  : ic('scan', 'capture'),
            ),
            edit ? main('저장', 'message-edited', 'check') : main('', id === 'chat' ? 'message-sending' : captured ? 'chat-image' : 'chat', 'send-horizontal'),
          ),
      ) +
      findPane,
  )
  return desk(
    'start',
    UNREAD_CSS + `<style>.room b{font-weight:500}.room.fresh b{font-weight:700}</style>` + list + (empty || unread ? welcome() : talk) + roomMenu + (capturing ? captureLayer() : ''),
    'messenger ' + (first || empty || unread || searchMode || menu || pinned || directMenu || hid ? 'showlist' : 'showroom'),
  )
}
const tasks = [
  ['모바일 체험 신청 흐름 점검', '이윤서', '12', 'blue', 0],
  ['자주 묻는 질문 업데이트', '김하늘', '17', 'lilac', 0],
  ['확인 메일 제목 수정', '김하늘', '15', 'lilac', 1],
  ['체험 고객 의견 정리', '이윤서', '14', 'blue', 2],
]
// 오늘은 12월 15일이다. 앞의 넷은 보드에도 있고, 나머지는 완료한 지 14일이 지나 목록에만 있다. 값: [업무, 담당자, 색, 상태, 마감일, 완료일]
const taskRows = [
  ['모바일 체험 신청 흐름 점검', '이윤서', 'blue', 0, '2026년 12월 12일'],
  ['확인 메일 제목 수정', '김하늘', 'lilac', 1, '2026년 12월 15일'],
  ['자주 묻는 질문 업데이트', '김하늘', 'lilac', 0, '2026년 12월 17일'],
  ['체험 고객 의견 정리', '이윤서', 'blue', 2, '2026년 12월 14일', '2026년 12월 14일'],
  ['가을 소개 페이지 문구 정리', '이윤서', 'blue', 2, '2026년 11월 27일', '2026년 11월 26일'],
  ['고객 설문 결과 정리', '김하늘', 'lilac', 2, '2026년 11월 20일', '2026년 11월 20일'],
  ['제품 소개서 2판 인쇄', '이윤서', 'blue', 2, '2026년 11월 13일', '2026년 11월 12일'],
]
const TASK_LIST_CSS = `.trow{display:grid;grid-template-columns:minmax(0,1fr) 130px 84px 104px 104px;align-items:center;gap:12px;min-height:53px;padding-inline:12px;border-top:1px solid var(--stroke);width:100%;text-align:left}.trow>b{font-size:15px}.trow>small{font-size:13px;color:var(--muted)}.trow.thead{min-height:43px;border:0;color:var(--muted);font-size:12px}.trow .who{display:flex;align-items:center;gap:8px;font-size:13px}.trow .tag{justify-self:start}.trow .avatar{width:30px;height:30px;font-size:11px}@media(max-width:700px){.trow.thead{display:none}.trow{grid-template-columns:auto minmax(0,1fr) auto;gap:2px 10px;padding:9px 2px 11px}.trow>b{grid-column:1/3;font-size:14px;padding-block:4px}.trow .who{grid-area:1/3/3/4}.trow .who span{display:none}.trow .tag,.trow>small{grid-row:2}.trow.isdone>small:nth-of-type(1),.trow:not(.isdone)>small:nth-of-type(2){display:none}.trow.thead + .trow{border-top:0}.filter-sheet{position:fixed;inset:0;z-index:5;padding:10px}.filter-sheet .tag{min-height:40px;padding-inline:14px;border-radius:999px;font-size:14px}.filter-sheet .input{width:100%}}.filter-at{position:relative}.filter-menu{position:absolute;z-index:4;top:calc(100% + 4px);right:0;width:168px;padding:5px;border:1px solid var(--stroke);border-radius:12px;background:#fff;box-shadow:0 12px 34px #22214724}.filter-menu>*{min-height:40px;padding:6px 8px;font-size:14px}`
// 상태를 고르는 두 모양. PC는 드롭다운 아래의 메뉴, 모바일은 조건을 모은 창이다.
const taskStatuses = [['할 일', 'gray'], ['진행 중', 'blue'], ['완료', 'mint']]
const statusMenu = div(
  'filter-menu',
  between('모든 상태', i('check', 16)) +
    taskStatuses.map(([name, color]) => go(name === '완료' ? 'task-list-done' : null, tag(name, color), 'flex')).join(''),
)
const taskFilterSheet = div(
  'phone',
  div(
    'shade filter-sheet',
    div(
      'modal',
      div('cap', '<h2>필터</h2>' + ic('x', 'task-list')) +
        div(
          'inside stack',
          div('field', '<strong>상태</strong>' + flex(...taskStatuses.map(([name, color]) => go(name === '완료' ? 'task-list-done' : null, name, 'tag ' + color)))) +
            sel('담당자', '모든 담당자'),
        ),
    ),
  ),
)
function taskTable(id) {
  const rows = taskRows.filter((row) => id !== 'task-list-done' || row[3] === 2)
  return (
    `<style>${TASK_LIST_CSS}</style>` +
    div(
      '',
      div('trow thead', ['업무', '담당자', '상태', '마감일', '완료일'].map((name) => `<span>${name}</span>`).join('')) +
        rows
          .map(([name, who, color, state, due, done]) =>
            go(
              name === '자주 묻는 질문 업데이트' ? 'detail' : null,
              b(name) +
                div('who', av(who, color) + `<span>${who}</span>`) +
                tag(['할 일', '진행 중', '완료'][state], ['gray', 'blue', 'mint'][state]) +
                small(due) +
                small(done ?? ''),
              'trow' + (state === 2 ? ' isdone' : ''),
            ),
          )
          .join(''),
    )
  )
}
function boards(id = 'board') {
  const cal = id === 'calendar',
    empty = id === 'empty-board',
    list = ['task-list', 'task-list-done', 'task-filter'].includes(id),
    done = id === 'task-list-done',
    choosing = id === 'task-filter'
  const side = div(
    'teams',
    `<h2>업무</h2>` +
      small('내 팀') +
      go('board', between(flex(i('users-round'), '제품팀'), tag('7')), 'treerow selected') +
      go('empty-board', flex(i('users-round'), '디자인팀'), 'treerow') +
      small('프로젝트') +
      go('board', flex(i('folder-closed'), '홈페이지 개편'), 'treerow') +
      btn('새 프로젝트', 'project', 'plus', 'link'),
  )
  const deck = `<style>.lane.lane1{background:color-mix(in srgb,#e7f0ff 74%,#fff)}.lane.lane1>.between>.flex{color:#255fbc}.lane .taskcard{gap:10px}.lane .taskcard>.between:last-child{margin-top:0}.lane .taskcard h4{margin:0;padding-block:3px;color:var(--ink)}.lane .taskcard>.between:first-child{align-items:flex-start}.lane .taskcard>.between:first-child>svg{margin-top:6px}</style>` + div(
    'columns',
    ['할 일', '진행 중', '완료']
      .map((st, j) => {
        const items = tasks.filter((t) => t[4] === j)
        return div(
          'lane lane' + j,
          between(
            flex(
              i(['circle-dashed', 'circle-dot', 'circle-check'][j], 18),
              b(st),
              tag(items.length, ['gray', 'blue', 'mint'][j]),
            ),
            ic('plus', 'task'),
          ) +
            items
              .map(([t, n, d, c]) =>
                go(
                  d === '17' ? 'detail' : null,
                  between(`<h4>${t}</h4>`, i('ellipsis', 17)) +
                    (c ? div('', tag('홈페이지 개편', 'gray')) : '') +
                    between(
                      // 오늘은 12월 15일이다. 끝내지 않은 지난 업무에만 홈과 같은 라벨을 붙인다.
                      flex(i('calendar-days', 15), small(`2026년 12월 ${d}일`), j < 2 && d < 15 ? tag(15 - d + '일 지남', 'pink') : ''),
                      av(n, c),
                    ),
                  'taskcard',
                ),
              )
              .join('') +
            (j === 2 ? btn('완료 업무 모두 보기', 'task-list-done') : ''),
        )
      })
      .join(''),
  )
  const body =
    header(empty ? '디자인팀' : '제품팀', main(cal ? '새 일정' : '새 업무', cal ? 'event' : 'task', 'plus')) +
    row(
      tabs(
        [
          ['board', '보드', 'columns-3'],
          ['task-list', '목록', 'list'],
          ['calendar', '캘린더', 'calendar-days'],
        ],
        cal ? 'calendar' : list ? 'task-list' : 'board',
      ),
      div('phone', flex(ic('search'), filterIcon(list ? 'task-filter' : null, done))),
      div(
        'pc',
        flex(
          search('업무 검색'),
          list
            ? div('filter-at', go('task-filter', filterSelect(done ? tag('완료', 'mint') : '모든 상태')), choosing ? statusMenu : '')
            : '',
          filterSelect('모든 담당자'),
        ),
      ),
    ) +
    (done ? filterChips(['완료', 'mint', 'task-list']) : '') +
    (cal
      ? calendar()
      : list
        ? taskTable(id)
      : empty
        ? div(
            'welcome',
            box('columns-3') +
              `<h2>업무가 없어요</h2>` +
              muted('디자인팀의 첫 업무를 만들어 보세요.'),
          )
        : deck)
  return desk(
    'board',
    side +
      div(
        'workarea',
        `<style>@media(max-width:700px){.boardview .workarea .tabs svg{display:none}}</style>` +
        div(
          'phone',
          row(btn('팀·프로젝트', 'teammenu', 'folder'), btn('새 프로젝트', 'project', 'plus', 'link')),
        ) +
          body + (choosing ? taskFilterSheet : ''),
      ),
    'boardview',
  )
}
function calendar() {
  const events = {
    2: ['기획 회의', 'blue'],
    8: ['구성 검토', 'blue'],
    12: ['신청 흐름 점검', 'lilac'],
    14: ['고객 의견 정리', 'mint'],
    15: ['메일 제목 수정', 'lilac'],
    17: ['FAQ 업데이트', 'lilac'],
    18: ['출시 회의', 'blue'],
    22: ['이윤서 부재', 'peach'],
    23: ['신청 결과 검토', 'blue'],
  }
  return div(
    'calendar card stack',
    row(
      div('monthbar', ic('chevron-left'), '<h3>2026년 12월</h3>', ic('chevron-right'), btn('오늘')),
      flex(tag('업무'), tag('일정', 'blue'), tag('부재', 'peach')),
    ) +
      div(
        'calgrid',
        Array.from('일월화수목금토')
          .map((x) => div('day', x))
          .join('') +
          Array.from({ length: 35 }, (_, j) => {
            const n = j - 1,
              v = events[n],
              num = n < 1 ? 30 + n : n > 31 ? n - 31 : n
            return div(
              'cell ' + (n < 1 || n > 31 ? 'out' : '') + (n === 15 ? ' today' : ''),
              `<b>${num}</b>` +
                (v ? go(n === 17 ? 'detail' : null, v[0], 'eventtag ' + v[1]) : '') +
                (n === 15 ? go('event-detail', '팀 정기 회의', 'eventtag blue') : ''),
            )
          }).join(''),
      ) +
      div(
        'phone',
        stack(
          b('12월 15일 화요일'),
          shortcut('square-check', '확인 메일 제목 수정', '마감 · 김하늘', null),
          shortcut('calendar-days', '팀 정기 회의', '14:00 ~ 15:00', 'event-detail', 'blue'),
        ),
      ),
  )
}
// 영역 캡처 · 편집 화면은 실제 제품처럼 화면 전체를 덮는다. 화살표를 고르고 옵션 상자의 색상을 펼친 상태다. 도구를 골라 영역이 고정돼 손잡이가 없다.
function captureLayer() {
  const tool = (key, label, on, tint) =>
    `<div class="captool${on ? ' capon' : ''}" title="${label}">${i(key, 20)}${tint ? '<i class="captint"></i>' : ''}</div>`
  const dot = (c, on) => `<div class="capdot${on ? ' capon' : ''}"><i style="background:${c}"></i></div>`
  return `<style>
.caplayer{position:fixed;inset:0;z-index:1000;cursor:crosshair}
.capsel{position:absolute;left:47%;top:30%;width:40%;height:31%;border:2px solid #5742bd;box-shadow:0 0 0 9999px rgb(20 22 40/42%)}
.capsize{position:absolute;left:-2px;top:-30px;padding:3px 8px;border-radius:6px;background:#292c50;color:#fff;font-size:12px;white-space:nowrap}
.capsize b{font-weight:400}
.capagain{position:absolute;left:78px;top:-40px;display:flex;align-items:center;height:32px;box-sizing:border-box;padding:0 12px;border:1px solid #dfe2ee;border-radius:8px;background:#fff;color:#484f70;font-size:13px;font-weight:650;white-space:nowrap}
.capphone{display:none}
.capblur{position:absolute;left:4%;top:12%;width:30%;height:22%;border-radius:2px;background:linear-gradient(90deg,#d9dbe8,#eceef6 40%,#d3d6e6);filter:blur(1px)}
.caprect{position:absolute;left:3%;top:44%;width:80%;height:38%;border:4px solid #d94763;border-radius:2px}
.capgrip{position:absolute;width:12px;height:12px;margin:-6px;border:2px solid #5742bd;border-radius:50%;background:#fff}
.capturn{left:50%;top:-28px;width:24px;height:24px;margin:-12px;border-width:1.5px;display:grid;place-items:center;color:#5742bd}
.caparrow{position:absolute;left:36%;top:14%;width:20%;height:18%;overflow:visible;fill:none;stroke:#d94763;stroke-width:4;stroke-linecap:round;stroke-linejoin:round}
.captext{position:absolute;left:58%;top:16%;color:#d94763;font-size:20px;font-weight:700}
.capbar{position:absolute;right:13%;top:calc(61% + 10px);display:flex;gap:8px}
.capbar>div,.capsub{display:flex;align-items:center;background:#fff;border:1px solid #dfe2ee;border-radius:12px;padding:3px;box-shadow:0 8px 24px rgb(20 22 40/22%)}
.captool,.capdot,.capwidth{width:36px;height:36px;border-radius:9px;display:grid;place-items:center;color:#484f70}
.captool{position:relative}
.captint{position:absolute;right:4px;bottom:4px;width:8px;height:8px;border-radius:50%;background:#d94763;box-shadow:0 0 0 1.5px #fff}
.captool.capon,.capwidth.capon{background:#efedff;color:#5742bd}
.captool.off{color:#c3c8d8}
.captool.ok{color:#6451ce}
.capbar>div{position:relative}
.capbar .capsub{position:absolute;left:-1px;right:-1px;top:calc(100% + 6px);flex-direction:column;align-items:stretch}
.caprow{display:grid;grid-template-columns:repeat(4,1fr)}
.caprow+.caprow{border-top:1px solid #eceef5;margin-top:3px;padding-top:3px}
.capcolor{display:flex;align-items:center;justify-content:center;gap:1px;height:100%;border-radius:9px;background:#efedff;color:#5742bd}
.capcolor i{width:18px;height:18px;border-radius:5px;background:#d94763}
.cappop{position:absolute;right:-1px;top:calc(100% + 6px);display:flex;gap:2px;padding:3px;border:1px solid #dfe2ee;border-radius:12px;background:#fff;box-shadow:0 8px 24px rgb(20 22 40/22%)}
.capdot.white i{box-shadow:inset 0 0 0 1.5px #717a95}
.capdot i{width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 1px rgb(34 37 64/20%)}
.capdot.capon i{box-shadow:0 0 0 2px #fff,0 0 0 4px #6451ce}
.capwidth i{border-radius:50%;background:currentColor}
@media (max-width:600px){
.cappc{display:none}
.capphone{display:inline}
.capsel{left:4%;top:24%;width:92%;height:26%}
.capbar{right:4%;top:calc(50% + 10px);gap:6px}
.captool,.capdot,.capwidth{width:32px;height:32px}
.captext{font-size:15px;left:52%}
}
</style><div class="caplayer">
  <div class="capsel">
    <div class="capblur"></div><div class="caprect">${[[0, 0], [100, 0], [100, 100], [0, 100]].map(([x, y]) => `<i class="capgrip" style="left:${x}%;top:${y}%"></i>`).join('')}<i class="capgrip capturn" title="회전">${i('rotate-cw', 14)}</i></div><svg class="caparrow" viewBox="0 0 100 60" aria-hidden="true"><path d="M96 4 6 54M23 54H6l9-15"/></svg><div class="captext">이 문구 확인</div>
    <div class="capsize"><b class="cappc">576 × 279</b><b class="capphone">358 × 220</b></div>
    <div class="capagain">영역 다시 고르기</div>
  </div>
  <div class="capbar">
    <div>${tool('undo-2', '실행 취소 (Ctrl+Z)')}<div class="captool off" title="다시 실행 (Ctrl+Shift+Z)">${i('redo-2', 20)}</div></div>
    <div>${tool('mosaic', '모자이크')}${tool('arrow-up-right', '도형', true, true)}${tool('type', '텍스트', false, true)}${tool('pencil', '펜', false, true)}
  <div class="capsub">
    <div class="caprow">${tool('square', '사각형')}${tool('slash', '선')}${tool('arrow-up-right', '화살표', true)}${tool('circle', '원')}</div>
    <div class="caprow">
      ${[4, 8, 12].map((s, n) => `<div class="capwidth${n === 1 ? ' capon' : ''}"><i style="width:${s}px;height:${s}px"></i></div>`).join('')}
      <div class="capcolor"><i></i>${i('chevron-down', 11)}</div>
    </div>
    <div class="cappop">${dot('#D94763', true)}${dot('#222540')}${dot('#FFFFFF').replace('capdot', 'capdot white')}</div>
  </div>
    </div>
    <div>${go('chat', i('x', 20), 'captool')}${tool('download', '저장')}${go('capture-attached', i('check', 20), 'captool ok')}</div>
  </div>
</div>`
}
// 대화 속 이미지 · 예시 그림 세 장. crop은 묶음 칸을 채우고, 아니면 전체를 보여 준다.
const samples = {
  home: [1200, 750, '<rect width="1200" height="750" fill="#fff0dd"/><rect width="1200" height="90" fill="#fff"/><rect x="60" y="32" width="190" height="26" rx="8" fill="#a45214"/><rect x="70" y="220" width="400" height="50" rx="10" fill="#222540"/><rect x="70" y="295" width="310" height="50" rx="10" fill="#222540"/><rect x="70" y="430" width="230" height="66" rx="12" fill="#a45214"/><rect x="640" y="170" width="490" height="430" rx="24" fill="#fff"/><path d="M690 260h390M690 350h390M690 440h390M690 530h250" stroke="#e3e6f1" stroke-width="34" stroke-linecap="round"/>'],
  form: [600, 900, '<rect width="600" height="900" fill="#f7f8fc"/><circle cx="300" cy="270" r="84" fill="#dff6ee"/><path d="M260 272l30 30 54-60" fill="none" stroke="#08745f" stroke-width="15" stroke-linecap="round"/><rect x="130" y="410" width="340" height="38" rx="10" fill="#222540"/><rect x="60" y="560" width="480" height="82" rx="16" fill="#08745f"/><rect x="60" y="668" width="480" height="82" rx="16" fill="#e3e6f1"/>'],
  mail: [1000, 700, '<rect width="1000" height="700" fill="#fff"/><rect width="260" height="700" fill="#e7f0ff"/><rect x="25" y="100" width="210" height="56" rx="12" fill="#255fbc"/><rect x="310" y="62" width="480" height="38" rx="10" fill="#222540"/><path d="M325 220h560M325 270h430" stroke="#d3d6e6" stroke-width="22" stroke-linecap="round"/><rect x="310" y="330" width="240" height="70" rx="14" fill="#255fbc"/>'],
}
const sample = (key, name, crop) => {
  const [w, h, art] = samples[key]
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid ${crop ? 'slice' : 'meet'}" role="img" aria-label="${name}" style="display:block;width:100%;height:100%">${art}</svg>`
}
function sentImages(action) {
  const width = scheduleMobile() ? 240 : 320
  const tile = (key, name, style) => `<div data-to="image-view" style="overflow:hidden;${style}">${sample(key, name, true)}</div>`
  return (
    div(
      'bubble',
      av('이윤서', 'blue') +
        div(
          'msg',
          b('이윤서') +
            div('msgbody', '메일 화면도 같이 봐 주세요.') +
            `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;width:${width}px;border-radius:4px 18px 18px;overflow:hidden;box-shadow:0 0 0 1px #e3e6f1">${tile('mail', '확인 메일.png', 'grid-column:1/-1;aspect-ratio:2/1')}${tile('home', '첫 화면.png', 'aspect-ratio:1')}${tile('form', '신청 완료 화면.png', 'aspect-ratio:1')}</div>` +
            small('11:58'),
        ) +
        action,
    ) +
    div(
      'bubble own',
      div(
        'msg',
        `<div data-to="image-view" style="width:${width}px;aspect-ratio:8/5;border-radius:18px 4px 18px 18px;overflow:hidden;box-shadow:0 0 0 1px #e3e6f1">${sample('home', '캡처 이미지', true)}</div>` +
          small('12:03'),
      ),
    )
  )
}
function imageViewer(base) {
  const tool = (icon, name, to) =>
    `<div class="iconbtn" ${to ? `data-to="${to}"` : ''} role="img" aria-label="${name}" style="color:#f3f3fc;flex:none">${i(icon, 20)}</div>`
  return div(
    'scene',
    div('behind', base) +
      `<div style="position:absolute;inset:0;display:flex;flex-direction:column;background:#151624;color:#f3f3fc">
    <div class="flex" style="gap:6px;padding:14px 18px;flex-wrap:nowrap"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">확인 메일.png</b><span>1 / 3</span>${tool('download', '내려받기')}${tool('x', '닫기', 'chat-image')}</div>
    <div class="flex" style="flex:1;min-height:0;gap:4px;padding:0 8px 24px;flex-wrap:nowrap">${tool('chevron-left', '이전 이미지')}<div style="flex:1;min-width:0;height:100%">${sample('mail', '확인 메일.png')}</div>${tool('chevron-right', '다음 이미지')}</div>
  </div>`,
  )
}
// 작성창 첨부 칩 · 캡처는 축소 이미지와 ‘캡처 이미지’로 표시하고 X로 뺀다.
function captureChip() {
  return `<div class="flex" style="gap:8px;align-self:start;width:max-content;margin:0 clamp(12px, 2vw, 28px) 10px;padding:4px;border:1px solid #e3e6f1;border-radius:12px;background:#fafbfd">
    <div style="position:relative;width:96px;height:46px;border:1px solid #e3e6f1;border-radius:8px;background:#fff;overflow:hidden">
      <i style="position:absolute;left:8px;top:9px;width:34px;height:8px;border-radius:4px;background:#d3d6e6"></i>
      <i style="position:absolute;left:8px;top:24px;width:70px;height:13px;border:2px solid #d94763;border-radius:2px"></i>
    </div>
    <b style="font-size:13px;font-weight:600">캡처 이미지</b>${ic('x', 'chat')}
  </div>`
}
const scheduleMobile = () => window.matchMedia('(max-width: 700px)').matches

function checkRow(name, symbol, state, level = '', to = null, expand = null, folded = false) {
  return div(
    'schedule-row ' + level,
    level === 'branch' ? ic(folded ? 'chevron-right' : 'chevron-down', expand) : '',
    symbol,
    go(to, name, 'org-label'),
    go(to, state === true ? i('check', 13) : '',
      'tick' + (state ? ' checked' : '') + (state === 'mixed' ? ' mixed' : '')),
  )
}

function orgRow(name, level, state, to, expand, folded) {
  return checkRow(name, i(level === 'child' ? 'users-round' : 'building-2', 17), state, level, to, expand, folded)
}

function calendarFilters(folded = false) {
  const dot = (color) => `<span class="schedule-dot" style="--spot:${color}"></span>`
  const open = scheduleMobile() ? 'company-calendar-filter' : 'company-calendar'
  return div(
    'stack schedule-list',
    div(
      '',
      small('공용 캘린더'),
      checkRow('부재', dot('#e08a2e'), true),
      checkRow('외근·미팅', dot('#2f6fd6'), true),
      checkRow('회사 행사', dot('#1f9d74'), true),
    ),
    div(
      '',
      small('조직 캘린더'),
      orgRow('제품본부', 'branch', 'mixed', null, folded ? open : 'calendar-folded', folded),
      folded ? '' : orgRow('디자인팀', 'child', true) + orgRow('개발팀', 'child', false),
    ),
    div('', small('구성원'), checkRow('내 일정만', i('user-round', 17), false)),
  )
}

function companyCalendar(updated = false, folded = false) {
  const calendarTone = { 휴일: 'schedule-off', 부재: 'peach', 외근·미팅: 'blue', '회사 행사': 'mint', 팀: 'lilac' }
  const absence = updated ? '정다은 부재' : '박솔 부재'
  const events = {
    3: [['송년회 장소 답사', '회사 행사']],
    8: [['10:00 주간 전체 회의', '외근·미팅']],
    9: [['14:00 제품팀 출시 회의', '팀']],
    10: [['이윤서 부재', '부재']],
    11: [['이윤서 부재', '부재']],
    15: [
      ['10:00 주간 전체 회의', '외근·미팅'],
      [absence, '부재'],
    ],
    16: [['16:00 제품팀 회고', '팀']],
    17: [['13:00 최은호 외근', '외근·미팅']],
    22: [['10:00 주간 전체 회의', '외근·미팅']],
    24: [['송년회', '회사 행사']],
    25: [['성탄절', '휴일']],
    29: [['정다은 부재', '부재']],
    31: [['종무식', '회사 행사']],
  }
  const today = [
    ['calendar-days', '주간 전체 회의', '외근·미팅 · 10:00 ~ 11:00 · 3층 회의실', 'blue', 'company-event'],
    ['clock-3', absence, updated ? '14:00 ~ 18:00' : '12월 15일 하루 종일', 'peach', null],
  ]
  const cal = div(
    'calendar card stack',
    '<style>.cell.holiday:not(.today) b{color:#b7304c}.schedule-off{color:#b7304c;background:#ffebf3}@media(max-width:700px){.schedule-off{background:currentColor}}</style>' +
    row(
      div('monthbar', ic('chevron-left'), '<h3>2026년 12월</h3>', ic('chevron-right'), btn('오늘')),
      flex(tag('부재', 'peach'), tag('외근·미팅', 'blue'), tag('회사 행사', 'mint'), tag('팀 일정')),
    ) +
      div(
        'phone',
        btn('캘린더 선택 · 4', 'company-calendar-filter', 'list-filter'),
      ) +
      div(
        'calgrid',
        Array.from('일월화수목금토')
          .map((x) => div('day', x))
          .join('') +
          Array.from({ length: 35 }, (_, j) => {
            const n = j - 1,
              list = events[n] || [],
              num = n < 1 ? 30 + n : n > 31 ? n - 31 : n
            return div(
              'cell ' + (n < 1 || n > 31 ? 'out' : '') + (n === 15 ? ' today' : '') + (list.some(([, k]) => k === '휴일') ? ' holiday' : ''),
              `<b>${num}</b>` +
                list
                  .map(([t, k]) =>
                    go(
                      n === 22 ? 'company-event' : n === 24 ? 'company-holiday' : null,
                      t,
                      'eventtag ' + calendarTone[k],
                    ),
                  )
                  .join(''),
            )
          }).join(''),
      ) +
      div(
        'phone',
        stack(b('12월 15일 화요일'), ...today.map(([k, t, d, c, to]) => shortcut(k, t, d, to, c))),
      ),
  )
  return desk(
    'company-calendar',
    header(
      '일정',
      main('새 일정', updated ? 'audience-summary' : 'company-event', 'plus'),
    ) + div('split', div('pc', card(title('list-filter', '캘린더'), calendarFilters(folded))), cal),
  )
}

// 등록할 일정의 공개 범위는 왼쪽 조직도에서 선택한다. 일부 선택은 가로선으로 구분한다.
const audienceNames = [
  '경영지원본부 전체', '고객성공팀', '구매팀', '기획팀', '디자인팀', '마케팅팀', '법무팀',
  '영업1팀', '영업2팀', '운영팀', '정보보호팀', '품질관리팀',
]

const QUICK_CSS = `<style>.quickpick{ display: grid; gap: 6px;} .quickpick .flex{ flex-wrap: wrap; gap: 8px;} .quickpick .btn{ justify-self: start; max-width: 100%; min-height: 36px; padding: 0 12px; font-size: 13px;}</style>`

// 제품의 공통 컴포넌트 UpdateInfo와 같은 모양. 상세의 맨 아래, 버튼 바로 위에 둔다.
const UPDATE_CSS = `<style>.updateinfo{ display: grid; gap: 4px; border-top: 1px solid var(--stroke); padding-top: 12px; color: var(--muted); font-size: 13px;} .updateinfo p{ margin: 0;}</style>`
const updateInfo = (creator, updated) =>
  div('updateinfo', UPDATE_CSS + `<p>최근 업데이트: ${updated}</p><p>생성자: ${creator}</p>`)

function audienceSummary(expanded, next) {
  const count = audienceNames.length
  return div(
    'schedule-summary',
    between(
      expanded ? '선택한 조직 ' + count + '개' : audienceNames[0] + ' 외 ' + (count - 1) + '개',
      go(next, (expanded ? '접기' : '전체 보기') + i(expanded ? 'chevron-up' : 'chevron-down', 14), 'schedule-show'),
    ),
    expanded ? div('schedule-names', audienceNames.join(' · ')) : '',
  )
}

function scheduleAudience(summary, full = false, toggle = null, folded = false, many = false, expanded = false) {
  const open = scheduleMobile() ? 'company-audience' : 'company-event'
  return div(
    'stack schedule-list',
    div(
      'quickpick',
      QUICK_CSS +
        small('빠른 선택') +
        flex(btn('내 팀 · 디자인팀', null, '', 'soft'), btn('최근 · 경영지원본부 전체', null, '', 'soft')),
    ),
    div(
      many ? 'schedule-many' + (expanded ? ' expanded' : '') : '',
      orgRow('경영지원본부', 'branch', true),
      orgRow('인사팀', 'child', true),
      orgRow('재무팀', 'child', true),
      many
        ? audienceNames.slice(1, 7).map((name) => checkRow(name, i('users-round', 17), true, 'leaf')).join('') +
          orgRow('연구소', 'leaf', false) +
          audienceNames.slice(7).map((name) => checkRow(name, i('users-round', 17), true, 'leaf')).join('')
        : orgRow('제품본부', 'branch', full || 'mixed', toggle, full ? null : folded ? open : 'audience-folded', folded) +
          (folded ? '' : orgRow('디자인팀', 'child', true) + orgRow('개발팀', 'child', full, toggle)) +
          orgRow('영업본부', 'leaf', false),
    ),
    div('schedule-note', summary),
  )
}

function scheduleRegistration(id) {
  const mobile = scheduleMobile()
  const company = id === 'company-holiday'
  const member = id === 'member-event'
  const full = !mobile && id === 'company-audience'
  const many = ['audience-summary', 'audience-expanded', 'audience-applied', 'audience-applied-expanded'].includes(id)
  const expanded = id === 'audience-expanded' || id === 'audience-applied-expanded'
  const applied = id === 'audience-applied' || id === 'audience-applied-expanded'
  const summary = many
    ? audienceSummary(
        expanded,
        applied
          ? expanded ? 'audience-applied' : 'audience-applied-expanded'
          : expanded ? 'audience-summary' : 'audience-expanded',
      )
    : div('schedule-summary', '경영지원본부 전체 · ' + (full ? '제품본부 전체' : '디자인팀'))
  const toggle = mobile || company || member ? null : full ? 'company-event' : 'company-audience'
  const audience = scheduleAudience(summary, full, toggle, id === 'audience-folded', many, expanded)
  if (mobile && (id === 'company-audience' || id === 'audience-folded' || (many && !applied)))
    return modal(
      companyCalendar(),
      'company-calendar',
      '일정 공개 대상',
      audience,
      footer(null, '선택 적용', 'audience-applied', '초기화'),
      '',
      false,
      'narrow',
    )

  const heading = '새 일정'
  const form = stack(
    member
      ? ''
      : tabs(
          [
            ['company-event', '외근·미팅'],
            ['company-holiday', '회사 행사'],
          ],
          company ? 'company-holiday' : 'company-event',
        ),
    inp('제목', many ? '' : company ? '송년회' : '주간 전체 회의'),
    tick('하루 종일', company),
    many
      ? two(date('날짜', '2026. 12. 16.'), div('schedule-times', sel('시작 시간', '09:00'), sel('종료 시간', '10:00')))
      : company
        ? two(date('시작 날짜', '2026. 12. 24.'), date('끝 날짜', '2026. 12. 24.'))
        : two(date('날짜', '2026. 12. 22.'), sel('시간', '10:00 ~ 11:00')),
    inp('장소 (선택)', many ? '' : company ? '본사 라운지' : '3층 회의실'),
    sel(...(many ? ['참석자 (선택)', '선택 안 함'] : [counted('참석자 (선택)', 2), member ? '박솔, 최은호' : '이윤서, 박솔'])),
    // 제품팀은 공개 대상에 없다. 참석자로 골라도 일정을 볼 수 없다고 알린다.
    member ? `<div style="margin-top:-8px">${small('최은호님은 공개 대상이 아니어서 이 일정을 볼 수 없어요.')}</div>` : '',
    // PC chooses and summarizes the audience in the left card, so only mobile repeats it here.
    mobile
      ? div(
          'panel',
          between(
            b('공개 대상'),
            pen(many ? 'audience-summary' : member || company ? null : 'company-audience'),
          ),
          // 모바일은 입력 화면부터 열고 공개 대상은 그 안에서 고른다.
          id === 'company-event' ? div('schedule-summary', '공개할 조직을 선택해 주세요.') : summary,
        )
      : '',
  )
  if (mobile)
    return modal(
      companyCalendar(),
      'company-calendar',
      heading,
      form,
      footer('company-calendar', '등록'),
      '',
      false,
      'narrow',
    )
  return desk(
    'company-calendar',
    header(heading, many ? flex(main('등록', 'company-calendar'), ic('x', 'company-calendar')) : main('등록', 'company-calendar')) +
      div(
        'split schedule-editor',
        card(title('network', '일정 공개 대상'), audience),
        div('card', form),
      ),
  )
}

function work(id) {
  if (id === 'company-calendar' || id === 'calendar-updated')
    return companyCalendar(id === 'calendar-updated')
  if (id === 'calendar-folded' && !scheduleMobile()) return companyCalendar(false, true)
  if (id === 'company-calendar-filter' || id === 'calendar-folded')
    return modal(
      companyCalendar(),
      'company-calendar',
      '캘린더 선택',
      calendarFilters(id === 'calendar-folded'),
      footer(null, '적용', 'company-calendar', '모두 해제'),
      '',
      false,
      'narrow',
    )
  if (['company-event', 'company-audience', 'member-event', 'company-holiday', 'audience-folded', 'audience-summary', 'audience-expanded', 'audience-applied', 'audience-applied-expanded'].includes(id))
    return scheduleRegistration(id)
  if (['start', 'start-empty', 'chat', 'chat-find', 'message-search', 'message-reply', 'unread', 'direct', 'message-sending', 'send-error', 'send-error-menu', 'room-refresh-error', 'message-edit', 'message-edited', 'chat-joined', 'direct-invited', 'message-menu', 'message-forwarded', 'room-menu', 'direct-menu', 'room-hidden', 'room-pinned', 'room-renamed', 'mention-pick', 'mention-shown', 'capture', 'capture-attached', 'capture-preparing', 'chat-image', 'room-notice', 'notice-open', 'notice-posted', 'notice-removed'].includes(id))
    return chats(id)
  if (id.startsWith('mail')) return mails(id)
  if (id === 'image-view') return imageViewer(chats('chat-image'))
  if (['board', 'task-list', 'task-filter', 'task-list-done', 'empty-board', 'calendar'].includes(id)) return boards(id)
  const contacts = (group = false) =>
    desk(
      'contacts',
      header('주소록', search('이름 또는 팀 검색', 'profile')) +
        div(
          'split',
          card(
            title('network', '조직도'),
            div(
              'orgtree',
              orgRoot(!group, group ? 'contacts' : undefined) +
                div('treerow', '제품팀') +
                div('treerow', '디자인팀'),
            ),
            title('users-round', '그룹', 'mint'),
            div(
              'orgtree',
              go(group ? null : 'contacts-group', '신제품 TF', 'treerow' + (group ? ' selected' : '')) +
                div('treerow', '사내 동호회'),
            ),
          ),
          card(
            group
              ? row(b('신제품 TF'), flex(tag('3명'), main('그룹 대화', 'group-room', 'messages-square')))
              : row(b('전체 구성원'), tag('3명')),
            group ? muted('신제품 출시 준비 · 2027년 3월까지') : '',
            div(
              '',
              userRows
                .slice(0, 3)
                .map(([n, t, c]) =>
                  line(
                    person(n, t, c),
                    i('message-circle', 18),
                    n === '이윤서' ? 'profile' : null,
                  ),
                )
                .join(''),
            ),
          ),
        ),
    )
  switch (id) {
    case 'chat-people':
    case 'direct-people': {
      const direct = id === 'direct-people'
      return modal(
        chats(direct ? 'direct' : 'chat'),
        direct ? 'direct' : 'chat',
        '대화 참여자',
        div(
          '',
          go(direct ? 'direct-invite' : 'chat-invite', flex(box('user-round-plus'), b('참여자 초대')), 'listrow invite-open') +
            userRows
              .slice(0, direct ? 2 : 3)
              .map(([n, , c]) =>
                go(n === '김하늘' ? 'profile-me' : 'profile', flex(face(n, c), n, n === '김하늘' ? tag('나') : '') + i('chevron-right', 16), 'listrow'),
              )
              .join(''),
        ),
      )
    }
    case 'chat-invite':
    case 'direct-invite': {
      const direct = id === 'direct-invite'
      return modal(
        chats(direct ? 'direct' : 'chat'),
        direct ? 'direct' : 'chat',
        '참여자 초대',
        stack(
          pickField(
            counted('초대할 동료', 1),
            '정다은',
            pickList(pickRow('최은호', teamOf('최은호')) + pickRow('정다은', teamOf('정다은'), true)),
          ),
        ),
        direct ? footer('direct', '1명 초대', 'direct-invited') : footer('chat', '1명 초대', 'chat-people'),
        go(direct ? 'direct-people' : 'chat-people', i('arrow-left', 19), 'iconbtn modalback'),
      )
    }
    case 'room-info':
    case 'room-info-empty': {
      const empty = id === 'room-info-empty'
      // PC는 대화상자, 휴대폰은 전체 화면 시트로 연다.
      return modal(chats(empty ? 'chat' : 'room-notice'), empty ? 'chat' : 'room-notice', '대화방 정보', roomInfo(empty), '', '', false, 'nsheet')
    }
    case 'notice-past':
    case 'notice-past-error': {
      // 20개씩 받고 목록 끝에 닿으면 다음 20개를 이어 받는다. 실패했을 때만 끝에 다시 시도를 둔다.
      const failed = id === 'notice-past-error'
      const rows = failed ? [...pastNotices, ...morePastNotices] : pastNotices
      return modal(
        chats('room-notice'),
        'room-notice',
        '지난 공지',
        noticeStyle +
          div('', rows.map(([at, who, text]) => div('nrow', `<p>${text}</p>` + small(`${who} · ${at} 등록`))).join('')) +
          (failed
            ? `<style>${NOTICE_MORE_CSS}</style>` +
              div('nmore', `<span class="err">불러오지 못했어요.</span>` + go('notice-past', '다시 시도', 'btn sm'))
            : ''),
        '',
        go('room-info', i('arrow-left', 19), 'iconbtn modalback'),
        false,
        'nsheet',
      )
    }
    case 'notice-write':
      return modal(chats('chat'), 'room-info-empty', '공지 작성', noticeText('', 0), footer('room-info-empty', '등록', 'notice-posted'))
    case 'notice-edit': {
      const edited = noticeLines.map((line) => line.replace('금요일까지', '목요일까지'))
      return modal(chats('room-notice'), 'room-info', '공지 수정', noticeText(edited.join('<br>'), 92), footer('room-info', '저장', 'room-notice'))
    }
    case 'message-forward':
      return modal(chats('chat'), 'chat', '메시지 전달', forwardTargets(), footer('chat', '2곳에 전달', 'message-forwarded'))
    case 'new-room':
    case 'new-room-group': {
      // 탭 없이 고른 사람 수로 1:1 대화와 그룹 대화를 구분한다.
      const many = id === 'new-room-group'
      return modal(
        chats('start'),
        'start',
        '새 대화',
        stack(
          pickField(
            counted('대화 상대', many ? 2 : 1),
            many ? '박솔, 이윤서' : '이윤서',
            pickList(pickPeople(many ? ['박솔', '이윤서'] : ['이윤서'], { to: many ? null : 'new-room-group' })),
          ),
          many ? inp('대화방 이름 (선택)', placeholder('박솔, 이윤서')) : '',
        ),
        footer('start', many ? '그룹 대화 시작' : '1:1 대화 시작', many ? 'chat' : 'direct'),
      )
    }
    case 'mention-all-confirm':
      // 참여자 10명 이상인 방에서만 묻는다. N은 나를 뺀 인원이다.
      return modal(
        chats('mention-all-confirm'),
        'chat',
        '47명 모두에게 알릴까요?',
        muted('이 대화방 참여자 전원에게 알림이 가요.'),
        footer('chat', '보내기', 'message-sending'),
        '',
        false,
        'narrow',
      )
    case 'room-leave':
      return modal(
        chats('room-menu'),
        'room-menu',
        '대화방을 나갈까요?',
        muted('나가면 이 대화를 다시 볼 수 없고, 참여자에게 나갔다고 표시돼요.'),
        footer('room-menu', '나가기', 'start', '취소', true),
        '',
        false,
        'narrow',
      )
    case 'room-rename':
      return modal(
        chats('chat'),
        'room-menu',
        '대화방 이름 변경',
        // 비운 칸에는 참여자 이름으로 된 자동 이름을 흐리게 보여 준다.
        inp('대화방 이름', '<span style="color:#8a90ad">박솔, 이윤서</span>', '', '모든 참여자에게 보여요.'),
        footer('room-menu', '저장', 'room-renamed'),
        '',
        false,
        'narrow',
      )
    case 'contacts':
      return contacts()
    case 'contacts-group':
      return contacts(true)
    case 'group-room':
      return modal(
        contacts(true),
        'contacts-group',
        '새 대화',
        stack(
          tabs(
            [
              [null, '1:1 대화'],
              ['group-room', '그룹 대화'],
            ],
            'group-room',
          ),
          inp('대화방 이름', '신제품 TF'),
          search('이름 또는 팀 검색'),
          div(
            '',
            userRows
              .slice(1, 3)
              .map(([n, t, c]) => line(person(n, t, c), i('circle-check', 20)))
              .join(''),
          ),
          muted('2명 선택'),
        ),
        footer('contacts-group', '대화 시작', 'chat'),
      )
    case 'my-status':
      return modal(
        contacts(),
        'contacts',
        '내 상태',
        stack(
          note('평소에는 근태 기록과 일정을 보고 자동으로 바뀌어요. 필요할 때만 직접 골라요.', 'mint', 'sparkles'),
          div(
            '',
            Object.entries(presence)
              .map(([key, [name, , desc]]) =>
                line(
                  flex(sdot(key), copy(name, desc)),
                  key === 'working'
                    ? tag('지금', 'mint')
                    : key === 'busy' || key === 'away'
                      ? i('circle', 20)
                      : small('자동'),
                  null,
                ),
              )
              .join(''),
          ),
          inp('상태 메시지', '15:00까지 외근', '', '선택 · 동료가 주소록과 대화에서 봐요'),
          sel('직접 고른 상태 유지', '1시간'),
        ),
        footer('contacts', '적용', 'contacts'),
        '',
        false,
        'narrow',
      )
    case 'profile':
      return modal(
        contacts(),
        'contacts',
        '구성원 프로필',
        stack(
          div('center', av('이윤서', 'blue') + `<h2>이윤서</h2>` + muted('제품팀 · 기획자')),
          div(
            'panel',
            facts([
              ['상태', status('leave')],
              ['소속', '모래상자 · 제품팀'],
              ['아이디', 'yun@sand.mingle.test'],
            ]),
          ),
        ),
        footer('contacts', '1:1 대화', 'direct', '닫기'),
        '',
        false,
        'narrow',
      )
    case 'inbox':
    case 'inbox-unread':
    case 'inbox-unread-read':
    case 'inbox-read':
    case 'inbox-more-error':
      return approvals()
    case 'detail':
      return modal(
        boards(),
        'board',
        pages[id].name,
        div(
          'stack task-fields',
          go('chat', note('연결된 대화 · 신규 서비스 출시 준비', 'lilac', 'messages-square')),
          small('제품팀 구성원 2명에게 공개'),
          inp('업무 제목', '자주 묻는 질문 업데이트'),
          inp('설명', '확인 메일과 받은편지함 안내 문구를 추가해요.', 'area'),
          div('two task-pair', sel('상태', '할 일'), sel('담당자', '김하늘')),
          sel('프로젝트', '홈페이지 개편'),
          two(date('시작일 (선택)', '2026. 12. 15.'), date('마감일 (선택)', '2026. 12. 17.')),
          updateInfo('김하늘', '이윤서 (2026. 12. 14. 11:07)'),
        ),
        footer('board', '저장'),
      )
    case 'task':
    case 'from-chat':
    case 'from-chat-more': {
      const src = id !== 'task',
        more = id === 'from-chat-more',
        back = src ? 'chat' : 'board'
      return modal(
        src ? chats('chat') : boards(),
        back,
        '새 업무',
        div(
          'stack task-fields',
          inp('업무 제목', '모바일 체험 신청 흐름 점검'),
          div('two task-pair', sel('담당자', '이윤서'), date('마감일 (선택)', '2026. 12. 28.')),
          src ? sel('공개할 팀', '제품팀') : '',
          small('제품팀 구성원 2명에게 공개'),
          `<style>.more-fields .btn{ justify-self: center; color: #5742bd;}</style>`,
          div(
            'stack more-fields',
            btn('상세 설정', more ? 'from-chat' : src ? 'from-chat-more' : '', more ? 'chevron-up' : 'chevron-down', 'ghost'),
          ),
          more ? inp('설명', '안드로이드와 iOS에서 신청 절차를 확인해요.', 'area') : '',
          more ? sel('프로젝트', '홈페이지 개편') : '',
          more ? div('two task-pair', sel('상태', '할 일'), date('시작일', '2026. 12. 15.')) : '',
        ),
        footer(back, src ? '팀에 공유' : '만들기'),
      )
    }
    case 'project':
      return modal(
        boards(),
        'board',
        '새 프로젝트',
        stack(
          person('제품팀', '모래상자'),
          inp('프로젝트 이름', '홈페이지 개편'),
          small('제품팀 구성원 2명에게 공개'),
        ),
        footer('board', '만들기'),
      )
    case 'event':
    case 'event-detail': {
      const read = id === 'event-detail'
      return modal(
        boards('calendar'),
        'calendar',
        pages[id].name,
        stack(
          note('제품팀', 'blue', 'calendar-days'),
          read
            ? stack(
                `<h2>팀 정기 회의</h2>`,
                facts([
                  ['날짜', '2026년 12월 15일 화요일'],
                  ['시간', '14:00 ~ 15:00'],
                  ['소속 팀', '제품팀'],
                ]),
                updateInfo('김하늘', '이윤서 (2026. 12. 14. 11:07)'),
              )
            : stack(
                inp('일정 제목', '팀 정기 회의'),
                whenPair(['시작', '2026. 12. 15.', '14:00'], ['종료', '2026. 12. 15.', '15:00']),
              ),
        ),
        footer(
          'calendar',
          read ? '일정 수정' : '등록',
          read ? 'event' : 'calendar',
          read ? '닫기' : '취소',
        ),
      )
    }
  }
}

// PC에서는 알림 목록을 작업 화면 위에 겹쳐 열어 작업 화면의 배치를 바꾸지 않는다(v1.23).
const FEED_OVERLAY_CSS = `@media (min-width: 701px){ .work:has(> .feed){ position: relative; grid-template-columns: 95px minmax(0, 1fr);} .work > .feed{ position: absolute; z-index: 5; top: 0; bottom: 0; left: 95px; width: 360px; box-sizing: border-box; box-shadow: 6px 0 32px #22254019;}}`
function notificationPanel(count) {
  const onlyUnread = current.startsWith('inbox-unread')
  const failed = current === 'inbox-more-error'
  const allTab = count === 3 ? 'inbox' : 'inbox-read'
  const unreadTab = count === 3 ? 'inbox-unread' : 'inbox-unread-read'
  const rows = [
    ['clipboard-check','mint','노트북 구매 요청','결재 반려 · 이윤서 · 11:57','document'],
    ['messages-square','lilac','신규 서비스 출시 준비','새 메시지 3개 · 11:54','chat'],
    ['square-check','blue','자주 묻는 질문 업데이트','내 업무 배정 · 11:51','detail'],
    ['calendar-days','blue','팀 정기 회의','일정 변경 · 09:40','event-detail'],
    ['clock-3','peach','근태 정정 요청','이윤서 · 09:06','correction'],
  ]
  return `<style>${FEED_OVERLAY_CSS}.feed .feed-row:not(.seen) .ico::after{background:var(--violet)}</style>` + div('feed',
    between('<h1>알림</h1>', flex(btn('알림 설정','alerts','settings-2','link'),ic('x','approvals'))),
    between(tabs([[allTab,'전체'],[unreadTab,'안 읽음 '+count]],failed?'inbox':current),filterSelect('모든 종류')),
    div('feed-day',between(b('오늘'),btn('모두 읽음',null,'list-checks','link'))),
    rows.map(([icon,tone,title,description,to],j)=>{
      const unread = j<3 && j>=3-count
      if (onlyUnread && !unread) return ''
      return div('feed-row'+(unread?'':' seen'), go(to, box(icon,tone)+copy(title,description),'feed-target'),
        unread ? go(j===0?(onlyUnread?'inbox-unread-read':'inbox-read'):null,i('mail-open',18),'iconbtn') : '')
    }).join(''),
    // 30건씩 받고 목록 끝에 닿으면 다음 30건을 이어 받는다. 실패했을 때만 끝에 다시 시도를 둔다.
    failed ? `<style>${NOTICE_MORE_CSS}</style>` + div('nmore', `<span class="err">불러오지 못했어요.</span>` + go('inbox','다시 시도','btn sm')) : '')
}

const MAIL_CSS = `<style>
.mailbox .body{display:grid;grid-template-columns:232px minmax(0,1fr);gap:0;padding:0;max-width:none;background:#fff}
.mail-side{display:flex;flex-direction:column;gap:16px;padding:23px 14px;border-right:1px solid var(--stroke);background:#fafbfe}.mail-side h2{padding:0 8px}.mail-side nav{display:grid;gap:2px}
.mail-folder{display:flex;align-items:center;gap:11px;min-height:42px;padding:0 12px;border-radius:12px;color:#59617b;font-weight:600}.mail-folder span{flex:1}.mail-folder em{font-style:normal;font-size:12px;font-weight:700;color:var(--deep)}.mail-folder.picked{background:#ece9ff;color:#4736a1}
.mail-pane{display:flex;flex-direction:column;min-width:0}
.mail-bar{display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:80px;padding:0 28px;border-bottom:1px solid var(--stroke)}.mail-bar h3{font-size:20px}.mail-bar .flex{gap:6px}.mail-bar .search{width:256px}.mail-bar .find{flex:1}.mail-bar .find .search{flex:1;max-width:520px;color:var(--ink)}.mail-bar .search>span{flex:1}
.mail-bar .soft{background:#f7f8fc;border-color:transparent;color:#59617b}.mail-bar .phone-only{display:none}
.mail-lines{padding:6px 16px}
.mail-line{display:grid;grid-template-columns:18px 150px minmax(0,1fr) auto;align-items:center;gap:14px;min-height:54px;padding:0 12px;border-radius:10px;color:#59617b}.mail-line+.mail-line{box-shadow:0 -1px #eceef5}.mail-line .sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mail-line .sub svg{display:inline-block;margin-left:7px;vertical-align:-3px;color:#7d859f}
.mail-line time,.mail-when{color:var(--muted);font-size:13px;white-space:nowrap}
.mail-line.new .who,.mail-line.new .sub{color:var(--ink);font-weight:700}.mail-line.new time{color:var(--deep);font-weight:600}.mail-line.new .who{position:relative}.mail-line.new .who:before{content:'';position:absolute;top:9px;left:-11px;width:6px;height:6px;border-radius:50%;background:var(--violet)}
.mail-line.picked{background:#f5f3ff}.mail-tick{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:1.5px solid #646d89;border-radius:5px;background:#fff;color:#fff}.picked .mail-tick{border-color:var(--violet);background:var(--violet)}
.mail-read{display:grid;gap:22px;align-content:start;padding:26px 36px 32px}.mail-read h2{font-size:22px}.mail-read .copy small{display:flex;align-items:center;gap:5px}.mail-letter{max-width:760px;font-size:15px;font-weight:450;line-height:1.8}.mail-letter p+p{margin-top:27px}
.mail-files{display:flex;flex-wrap:wrap;gap:10px}.mail-file{display:flex;align-items:center;gap:10px;min-height:54px;padding:7px 12px;border:1px solid var(--stroke);border-radius:12px;background:#fff}.mail-file .copy{flex:1;gap:1px}.mail-file b{font-size:14px;font-weight:600}.mail-file small{font-size:12px}
.mail-none{display:grid;flex:1;place-items:center;align-content:center;gap:12px;min-height:420px;color:var(--muted)}
.mail-new{justify-content:center;width:100%}.mail-fab{display:none}
.mail-form{padding:4px 28px 0}.mail-field{position:relative;display:grid;grid-template-columns:76px minmax(0,1fr) auto;align-items:center;gap:10px;min-height:54px;border-bottom:1px solid var(--stroke)}.mail-field>small{font-size:13px;font-weight:700}.mail-field em{color:var(--muted);font-size:13px;font-style:normal;font-weight:600}.mail-field.on-field{border-color:var(--violet)}
.mail-chips{display:flex;align-items:center;gap:6px}.mail-chip{display:inline-flex;align-items:center;gap:7px;min-height:30px;padding:0 9px;border-radius:9px;background:#f0edfa;font-size:13px;font-weight:600}
.mail-find{position:absolute;z-index:3;top:calc(100% - 4px);left:86px;width:360px;padding:7px;border:1px solid var(--stroke);border-radius:14px;background:#fff;box-shadow:0 14px 40px #2221472b}.mail-find>div{padding:8px 10px;border-radius:10px}.mail-find>.picked{background:#ece9ff}
.mail-body{padding:22px 28px}.mail-attach{display:grid;gap:10px;padding:14px 28px 0}.mail-file.refused{border-color:#c23b57}.mail-file.refused small{color:#b7304c}
.mail-send{display:flex;align-items:center;gap:8px;margin-top:auto;padding:14px 28px;border-top:1px solid var(--stroke)}.mail-send .btn{min-width:104px}.mail-send>small{margin-left:auto}
.mail-fail{display:flex;align-items:center;gap:10px;margin:14px 28px 0;padding:11px 14px;border-radius:13px;background:#ffebf0;color:#b7304c;font-size:13px;font-weight:500}.mail-fail>span{flex:1}.mail-fail>svg{flex:none}
.mail-toast{position:absolute;z-index:4;right:0;bottom:24px;left:0;display:flex;align-items:center;gap:10px;width:max-content;min-height:50px;margin:auto;padding:0 14px;border:1px solid #afe3d0;border-radius:12px;background:#dff6ee;color:#08745f;font-weight:550;box-shadow:0 14px 40px #2221472b}.mail-toast b{padding:5px 9px;border-radius:8px;background:#ffffffb3}
@media(max-width:700px){.mail-fab{position:absolute;z-index:3;right:16px;bottom:100px;display:block}.mail-form{padding:0 16px}.mail-field{grid-template-columns:62px minmax(0,1fr) auto}.mail-find{left:0;width:100%}.mail-body{padding:16px}.mail-attach{padding:14px 16px 0}.mail-send{padding:12px 16px}.mail-fail{flex-wrap:wrap;margin:12px 16px 0}.mail-fail>span{flex-basis:calc(100% - 28px)}.mail-fail .btn{margin-left:28px}.mail-toast{right:16px;bottom:88px;left:16px;width:auto}.mail-toast span{flex:1}
.mailbox .body{grid-template-columns:1fr;flex:1;align-content:start}.mail-side,.mail-bar .pc-only{display:none!important}.mail-bar{min-height:62px;padding:0 16px}.mail-bar h3{display:flex;align-items:center;gap:6px;font-size:18px}.mail-bar .phone-only{display:flex}.mail-lines{padding:4px 8px}
.mail-line{grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-content:center;min-height:66px;padding:11px 10px}.mail-line .mail-tick{display:none}.mail-line .who{grid-area:1/1}.mail-line time{grid-area:1/2;font-size:12px}.mail-line .sub{grid-area:2/1/3/3}
.picking .mail-line{grid-template-columns:18px minmax(0,1fr) auto}.picking .mail-tick{display:inline-flex;grid-area:1/1/3/2}.picking .who{grid-area:1/2}.picking time{grid-area:1/3}.picking .sub{grid-area:2/2/3/4}
.mail-read{gap:18px;padding:18px 16px 24px}.mail-read h2{font-size:19px}.mail-file{width:100%}.alone .mobiletop,.alone .mobilebottom{display:none!important}.mail-pane{min-height:100%}.mailbox.alone .body{align-content:stretch}}
</style>`
function mails(id) {
  const trash = id === 'mail-trash',
    none = id === 'mail-empty',
    picking = id === 'mail-select',
    failed = id === 'mail-failed',
    writing = id.startsWith('mail-write')
  const folder = (key, name, to, count = '', on = false) =>
    go(to, i(key, 18) + `<span>${name}</span>` + (count && !none ? `<em>${count}</em>` : ''), 'mail-folder' + (on ? ' picked' : ''))
  const side = div(
    'mail-side',
    '<h2>메일</h2>',
    btn('메일 쓰기', 'mail-write', 'pencil', 'primary mail-new'),
    '<nav>' +
      folder('inbox', '받은 메일', 'mail', '4', !trash && !failed && !writing) +
      folder('send', '보낸 메일', 'mail-failed', '', failed) +
      folder('file-pen', '임시 저장', null, '2') +
      folder('shield-alert', '스팸', null) +
      folder('trash-2', '휴지통', 'mail-trash', '', trash) +
      '</nav>',
  )
  const line = ([who, sub, time, unread, file], on = false) =>
    go(
      'mail-read',
      `<span class="mail-tick">${on ? i('check', 13) : ''}</span><span class="who">${who}</span><span class="sub">${sub}${file ? i('paperclip', 15) : ''}</span><time>${time}</time>`,
      'mail-line' + (unread ? ' new' : '') + (on ? ' picked' : ''),
    )
  const first = ['한빛디자인 오세진', '12월 시안 검수 결과 전달드립니다', '10:42', true, true]
  const asked = ['한빛디자인 오세진', 'Re: 시안 일정 조정 요청', '12월 22일']
  const list = [
    first,
    ['이윤서', '체험 신청 안내문 최종본이에요', '09:58', true],
    ['박솔', '연말 소식지 이미지 골라 주세요', '09:15', true, true],
    ['나루인쇄 고객센터', '견적서 요청이 접수되었습니다', '08:30', true],
    ['정다은', '디자인팀 새해 일정 공유', '어제'],
    ['푸른물류 배송팀', '12월 23일 출고 내역', '어제', false, true],
    ['최은호', 'Re: 홈페이지 점검 시간 확인', '12월 24일'],
    ['이윤서', '체험 신청 화면 문구 의견', '12월 23일'],
    asked,
    ['온새미 회계', '11월 세금계산서 발행 안내', '12월 21일', false, true],
  ]
  const lines = (rows, picked = []) => div('mail-lines', rows.map((x, j) => line(x, picked.includes(j))).join(''))
  const pc = (x) => div('pc-only', x)
  const phone = (x) => div('phone-only', x)
  const page = (bar, content, extra = '') =>
    MAIL_CSS + desk('mail', side + div('mail-pane', div('mail-bar', bar), content), 'mailbox ' + extra)
  const answers = (...x) => flex(btn('답장', 'mail-write', 'reply'), ...x, btn('전달', 'mail-write', 'forward'))
  if (writing) {
    const people = id === 'mail-write-people'
    const refused = id === 'mail-write-files'
    const chip = (name) => `<span class="mail-chip">${name}${i('x', 13)}</span>`
    const field = (label, value, more = '', c = '') => div('mail-field ' + c, small(label), value, more)
    const card = (key, name, size, c = '') => div('mail-file ' + c, i(key, 18), copy(name, size), i('x', 15))
    const found = div(
      'mail-find',
      go('mail-write', person('이윤서', '제품팀 · yun@sand.mingle.test', 'blue'), 'picked') +
        go('mail-write', person('이도현', '디자인팀 · dohyun@sand.mingle.test', 'mint')),
    )
    const to = div('mail-chips', chip('한빛디자인 오세진') + (people ? '<span>이</span>' : ''))
    return page(
      flex(ic('arrow-left', 'mail'), '<h3>메일 쓰기</h3>'),
      div(
        'mail-form',
        field('받는 사람', to, people ? found : go('mail-write-people', '<em>참조 · 숨은 참조</em>'), people ? 'on-field' : ''),
        people ? field('참조', '') + field('숨은 참조', '') : '',
        field('제목', people ? '' : b(refused ? '설치 파일 전달' : '시안 확인했습니다')),
      ) +
        div(
          'mail-attach',
          filePicker(),
          people
            ? ''
            : div(
                'mail-files',
                card('file-text', '의견 정리.pdf', '320KB'),
                refused ? card('file-text', '설치도구.exe', '실행 파일은 첨부할 수 없어요', 'refused') : '',
              ),
        ) +
        (people
          ? ''
          : div(
              'mail-body mail-letter',
              '<p>안녕하세요, 오세진 님.</p><p>보내주신 시안 잘 받았습니다. 첫 화면 문구는 이대로 진행하고, 신청 버튼은 조금 더 위로 올려 주세요.</p><p>김하늘 드림</p>',
            )) +
        div(
          'mail-send',
          btn('전송', 'mail-sent', 'send-horizontal', 'primary'),
          people ? '<small></small>' : small('14:10 저장됨'),
          ic('trash-2', 'mail'),
        ),
      'alone',
    )
  }
  if (failed)
    return page(
      flex(ic('arrow-left', 'mail'), pc(muted('보낸 메일'))) + flex(ic('mail', 'mail'), ic('folder-input'), ic('trash-2', 'mail')),
      div(
        'mail-fail',
        i('circle-alert', 17),
        '<span><b>sejin@hanbit.example</b> 주소를 찾을 수 없어 전달하지 못했어요.</span>',
        btn('주소 고쳐 재전송', 'mail-write'),
      ) +
        div(
          'mail-read',
          '<h2>시안 확인했습니다</h2>',
          between(person('김하늘', 'sejin@hanbit.example에게' + i('chevron-down', 14)), '<span class="mail-when">14:14</span>'),
          div(
            'mail-letter',
            '<p>안녕하세요, 오세진 님.</p><p>보내주신 시안 잘 받았습니다. 첫 화면 문구는 이대로 진행하고, 신청 버튼은 조금 더 위로 올려 주세요.</p><p>김하늘 드림</p>',
          ),
        ),
      'alone',
    )
  if (id === 'mail-read') {
    const file = (key, name, size) => div('mail-file', i(key, 18), copy(name, size), i('download', 17))
    return page(
      flex(ic('arrow-left', 'mail'), pc(muted('받은 메일'))) + flex(ic('mail', 'mail'), ic('folder-input'), ic('trash-2', 'mail')),
      div(
        'mail-read',
        '<h2>12월 시안 검수 결과 전달드립니다</h2>',
        between(person('한빛디자인 오세진', '김하늘, 이윤서에게' + i('chevron-down', 14), 'peach'), '<span class="mail-when">10:42</span>'),
        div(
          'mail-letter',
          '<p>안녕하세요, 김하늘 님.</p><p>12월 시안 검수를 마쳐 결과를 보내드립니다. 첫 화면 문구 두 곳과 신청 버튼 위치를 고쳤습니다.</p><p>첨부한 파일을 확인하시고 28일까지 의견 주시면 최종본에 반영하겠습니다.</p><p>감사합니다.<br>오세진 드림</p>',
        ),
        div('mail-files', file('file-text', '검수 결과.pdf', '1.2MB'), file('file-image', '첫 화면 시안.png', '840KB')),
        answers(btn('전체 답장', 'mail-write', 'reply-all')),
      ),
      'alone',
    )
  }
  if (picking) {
    const tool = (name, key, to) => btn(name, to, key, 'soft')
    return page(
      flex(ic('x', 'mail'), b('2개 선택')) +
        pc(flex(tool('읽음', 'mail-open', 'mail'), tool('이동', 'folder-input'), tool('삭제', 'trash-2', 'mail'))) +
        phone(flex(ic('mail-open', 'mail'), ic('folder-input'), ic('trash-2', 'mail'))),
      lines(list, [1, 3]),
      'picking',
    )
  }
  if (id === 'mail-search')
    return page(
      div('flex find', ic('arrow-left', 'mail') + div('search', i('search', 17) + '<span>시안</span>' + i('x', 16))) + pc(muted('3건')),
      lines([first, asked, ['김하늘', '시안 일정 조정 요청', '12월 21일', false, true]]),
      'alone',
    )
  const name = trash ? '휴지통' : '받은 메일'
  const bar =
    `<h3>${name}<span class="phone-only">${i('chevron-down', 18)}</span></h3>` +
    flex(
      pc(search('메일 검색', 'mail-search')),
      phone(ic('search', 'mail-search')),
      // 받은 메일만 안 읽음과 첨부 있음으로 거른다.
      trash ? btn('비우기', null, '', 'soft') : pc(filterSelect('모든 메일')) + phone(ic('list-filter')),
    )
  const write = div('mail-fab', btn('쓰기', 'mail-write', 'pencil', 'primary'))
  if (none) return page(bar, div('mail-none', box('inbox', 'lilac', 22) + b('받은 메일이 없어요')) + write)
  const sent =
    id === 'mail-sent'
      ? div('mail-toast', i('circle-check', 18), '<span>메일을 전송했어요.</span>', go('mail-write', '<b>전송 취소</b>'))
      : trash
        ? ''
        : write
  return page(
    bar,
    lines(trash ? [['오름마켓', '주말 할인 소식', '12월 20일'], ['최은호', '점검 시간 확인', '12월 18일']] : list) + sent,
  )
}
