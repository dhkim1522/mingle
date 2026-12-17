// 구성원 상태: 색 점은 항상 상태 이름과 함께 표시한다. 색은 상태 태그의 글자색을 쓴다.
const presence = {
  working: ['근무 중', '#08745f', '출근하면 근무 중, 퇴근하면 퇴근으로 바뀌어요'],
  meeting: ['회의 중', '#255fbc', '회사 캘린더 미팅 시간에 자동으로 바뀌어요'],
  leave: ['휴가', '#a45214', '승인된 휴가 기간에 자동으로 바뀌어요'],
  busy: ['바쁨', '#b02c60', '알림을 줄이고 싶을 때'],
  away: ['자리 비움', '#566080', '잠시 자리를 비울 때'],
}
const sdot = (key) =>
  `<span style="display:inline-block;flex:none;width:10px;height:10px;border-radius:50%;margin-right:8px;vertical-align:1px;background:${presence[key][1]}"></span>`
const status = (key, extra = '') => `<span style="white-space:nowrap">${sdot(key)}${presence[key][0]}${extra}</span>`
const contactStatus = { 김하늘: 'meeting', 이윤서: 'leave', 박솔: 'working' }
function pendingMessage(expanded) {
  const text = '신청 완료 화면에서 확인 메일을 보낸 주소를 보여주면 좋겠어요. 메일이 오지 않았을 때 다시 받을 수 있는 방법도 함께 안내해 주세요. 모바일에서는 안내 문구가 길어져도 신청 내역을 확인하는 버튼이 바로 보여야 해요. 확인 메일 제목에는 서비스 이름을 먼저 적고 신청 날짜도 넣어 주세요.'
  const toggle = go(expanded ? 'send-error' : 'send-error-full',
    (expanded ? '접기' : '전체 보기') + i(expanded ? 'chevron-up' : 'chevron-down', 16), 'btn ghost')
  const style = expanded
    ? 'max-height:7.75em;overflow:auto;border-left:2px solid #d6dbee;padding-left:10px'
    : 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden'
  return `<div class="card" style="display:grid;gap:7px;margin:0 clamp(12px, 2vw, 28px) 10px;padding:10px 12px">
    ${between(`<strong class="flex" style="color:#b7304c">${i('triangle-alert',17)}전송 대기 중</strong>`, toggle)}
    <div style="color:#484f70;line-height:1.55;${style}">${text}</div>
    <small>연결되면 전송 여부를 확인하고 다시 시도해요.</small>
    <div class="flex" style="justify-content:flex-end;gap:8px">${btn('전송 대기에서 제거','chat','','ghost')}${btn('다시 보내기','message-sending','refresh-cw','pink')}</div>
  </div>`
}

function chats(id) {
  const first = id === 'start',
    searchMode = id === 'message-search',
    unread = id === 'unread',
    dm = id === 'direct',
    reply = id === 'message-reply',
    expanded = id === 'send-error-full',
    error = id === 'send-error' || expanded,
    sending = id === 'message-sending',
    edit = id === 'message-edit',
    edited = id === 'message-edited',
    refreshError = id === 'room-refresh-error',
    capturing = id === 'capture',
    captured = id === 'capture-attached'
  const room = (personName, info, time, key, badge, c) =>
    go(
      key,
      flex(
        personName === '신규 서비스 출시 준비' ? box('hash') : av(personName, c),
        div('copy', between(b(personName), small(time)) + between(small(info), badge ? tag(badge) : '')),
      ),
      'room ' + (key && dm === (key === 'direct') && !first && !unread ? 'picked' : ''),
    )
  const list = div(
    'rooms',
    between(`<h2>대화</h2>`, ic('square-pen', 'new-room')) +
      search(searchMode ? '확인 메일' : '대화방·메시지 검색', 'message-search') +
      (searchMode
        ? stack(
            between(b('메시지 2건'), ic('x', 'chat')),
            go(
              'chat',
              copy('신규 서비스 출시 준비', '체험 신청하신 분들이 확인 메일을 어디서 찾는지…'),
              'result picked',
            ),
            go('direct', copy('이윤서', '확인 메일 문구 정리했어요.'), 'result'),
          )
        : stack(
            tabs(
              [
                ['start', '전체'],
                ['unread', '안 읽음'],
              ],
              unread ? 'unread' : 'start',
            ),
            small('그룹 대화'),
            room(
              '신규 서비스 출시 준비',
              '모바일에서 체험 신청부터…',
              '11:57',
              'chat',
              first || unread ? '3' : '',
            ),
            !unread
              ? small('1:1 대화') +
                  room('이윤서', '확인 메일 문구 정리했어요.', '11:06', 'direct', '', 'blue') +
                  room('박솔', '시안 한번 확인 부탁드려요.', '어제', null, '', 'pink')
              : '',
          )) +
      main('새 대화', 'new-room', 'plus'),
  )
  const bubble = (n, time, text, extra = '', highlight = false) => {
    const me = !n
    return div(
      'bubble ' + (me ? 'own' : '') + (highlight === true ? ' hit' : ''),
      (me ? '' : av(n, n === '이윤서' ? 'blue' : 'pink')) +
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
  const action = div('msgacts', ic('reply', 'message-reply') + ic('square-check', 'from-chat'))
  const talk = div(
    'talk',
    div(
      'chatheader',
      flex(
        div('phone', ic('arrow-left', 'start')),
        dm ? av('이윤서', 'blue') : box('hash'),
        dm ? copy('이윤서', status('leave')) : '<h3>신규 서비스 출시 준비</h3>',
      ) +
        flex(
          div('pc', dm ? '제품팀' : '참여자 3명'),
          ic('search', 'message-search'),
          ic('users-round', 'contacts'),
          div('phone', ic('ellipsis', 'workmenu')),
        ),
    ) +
      (refreshError
        ? `<div class="note peach between" style="margin: 8px 12px 0; padding-block: 8px">${flex(i('triangle-alert', 17), '대화 목록을 갱신하지 못했어요.')}${btn('다시 시도', 'chat')}</div>`
        : '') +
      div(
        'messages',
        div('dateline', '2026년 12월 14일 월요일') +
          (dm
            ? bubble(
                '이윤서',
                '오전 11:06',
                '확인 메일 문구 정리했어요. 아직 보완할 부분이 있을까요?',
                action,
              ) + bubble('', '오전 11:12', '고마워요. 신청 직후에 보이는 문구도 함께 맞춰볼게요.')
            : bubble(
                '',
                '오전 11:32',
                '다음 주부터 새 홈페이지를 공개하려고 해요. 첫 방문에서 어떤 점이 헷갈렸는지 같이 정리해 볼까요?',
              ) +
              bubble(
                '이윤서',
                '오전 11:36',
                '체험 신청하신 분들이 확인 메일을 어디서 찾는지 많이 물어봤어요.',
                action,
                searchMode,
              ) +
              bubble(
                '박솔',
                '오전 11:42',
                '신청 완료 화면에 받은편지함을 확인해 달라는 문구를 넣어 볼게요.',
              ) +
              bubble(
                '',
                edited ? '오전 11:49 · 수정됨' : '오전 11:49',
                edited ? editedText : originalText,
                '',
                edit && 'editing',
              ) +
              div('dateline fresh', '여기부터 새 메시지') +
              bubble(
                '이윤서',
                '오전 11:57',
                '모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?',
                action,
              )) +
          (sending
            ? bubble('', `<span class="flex" style="gap:5px;color:#5742bd">${i('clock-3', 16)}전송 중…</span>`, '네, 검토한 뒤 오후에 공유드릴게요.')
            : ''),
      ) +
      (error ? pendingMessage(expanded) : '') +
      (reply ? go(null, i('arrow-down', 16) + '최신 메시지', 'btn latest') : '') +
      (captured ? captureChip() : '') +
      div(
        'composer',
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
              : muted('메시지 보내기')) +
          between(
            flex(
              edit
                ? `<button class="iconbtn" type="button" aria-label="파일 첨부" disabled style="opacity:.52">${i('paperclip')}</button>`
                : ic('paperclip'),
              ic('smile'),
              edit && !scheduleMobile() ? small('Esc 키로 취소') : '',
              edit ? '' : ic('scan', 'capture'),
            ),
            edit ? main('저장', 'message-edited', 'check') : main('', id === 'chat' ? 'message-sending' : 'chat', 'send-horizontal'),
          ),
      ),
  )
  const welcome = div(
    'welcome',
    kit +
      `<h2>${unread ? '읽지 않은 대화가 있어요' : '누구와 대화할까요?'}</h2>` +
      (unread
        ? main('새 메시지 읽기', 'chat', 'messages-square')
        : stack(
            flex(
              go('direct', person('이윤서', '제품팀', 'blue'), 'panel'),
              go('contacts', person('박솔', '디자인팀', 'pink'), 'panel'),
            ),
            main('동료 찾아보기', 'contacts', 'search'),
          )),
  )
  return desk(
    'start',
    list + (first || unread ? welcome : talk) + (capturing ? captureLayer() : ''),
    'messenger ' + (first || unread || searchMode ? 'showlist' : 'showroom'),
  )
}
const tasks = [
  ['모바일 체험 신청 흐름 점검', '이윤서', '16', 'blue', 0],
  ['자주 묻는 질문 업데이트', '김하늘', '17', 'lilac', 0],
  ['확인 메일 제목 수정', '김하늘', '15', 'lilac', 1],
  ['체험 고객 의견 정리', '이윤서', '14', 'blue', 2],
]
function boards(id = 'board') {
  const cal = id === 'calendar',
    empty = id === 'empty-board'
  const side = div(
    'teams',
    `<h2>업무</h2>` +
      small('내 팀') +
      go('board', between(flex(i('users-round'), '제품팀'), tag('4')), 'treerow selected') +
      go('empty-board', flex(i('users-round'), '디자인팀'), 'treerow') +
      small('프로젝트') +
      go('board', flex(i('folder-closed'), '홈페이지 개편'), 'treerow') +
      btn('새 프로젝트', 'project', 'plus', 'link'),
  )
  const deck = div(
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
              tag(items.length, ['gray', 'lilac', 'mint'][j]),
            ),
            ic('plus', 'task'),
          ) +
            items
              .map(([t, n, d, c]) =>
                go(
                  d === '17' ? 'detail' : null,
                  between(tag('홈페이지 개편', j === 2 ? 'mint' : 'lilac'), i('ellipsis', 17)) +
                    `<h4>${t}</h4>` +
                    between(flex(i('calendar-days', 15), small(`12월 ${d}일`)), av(n, c)),
                  'taskcard',
                ),
              )
              .join('') +
            btn('업무 추가', 'task', 'plus', 'ghost'),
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
          ['calendar', '캘린더', 'calendar-days'],
        ],
        cal ? 'calendar' : 'board',
      ),
      div('phone', ic('search')),
      flex(div('pc', search('업무 검색')), filterSelect('모든 담당자')),
    ) +
    (cal
      ? calendar()
      : empty
        ? div(
            'welcome',
            box('columns-3') +
              `<h2>아직 등록된 업무가 없어요</h2>` +
              muted('디자인팀의 첫 업무를 만들어 보세요.') +
              main('업무 만들기', 'task', 'plus'),
          )
        : deck)
  return desk(
    'board',
    side +
      div(
        'workarea',
        div(
          'phone',
          row(btn('팀·프로젝트', 'teammenu', 'folder'), btn('새 프로젝트', 'project', 'plus', 'link')),
        ) + body,
      ),
    'boardview',
  )
}
function calendar() {
  const events = {
    2: ['기획 회의', 'blue'],
    8: ['구성 검토', 'blue'],
    14: ['고객 의견 정리', 'mint'],
    15: ['메일 제목 수정', 'lilac'],
    16: ['신청 흐름 점검', 'lilac'],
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
// 영역 캡처 · 편집 화면은 실제 제품처럼 화면 전체를 덮는다. 사각형 도구와 색·굵기 줄을 펼친 상태다.
function captureLayer() {
  const tool = (key, label, on) =>
    `<div class="captool${on ? ' capon' : ''}" title="${label}">${i(key, 20)}</div>`
  const dot = (c, on) => `<div class="capdot${on ? ' capon' : ''}"><i style="background:${c}"></i></div>`
  const handle = (x, y) => `<i class="caphandle" style="left:${x}%;top:${y}%"></i>`
  return `<style>
.caplayer{position:fixed;inset:0;z-index:30;cursor:crosshair}
.capsel{position:absolute;left:47%;top:30%;width:40%;height:31%;border:2px solid #5742bd;box-shadow:0 0 0 9999px rgb(20 22 40/42%)}
.capsize{position:absolute;left:-2px;top:-30px;padding:3px 8px;border-radius:6px;background:#292c50;color:#fff;font-size:12px;white-space:nowrap}
.capsize span{opacity:.8}
.capsize b{font-weight:400}
.capphone{display:none}
.caphandle{position:absolute;width:11px;height:11px;margin:-6.5px 0 0 -6.5px;border:2px solid #5742bd;border-radius:3px;background:#fff}
.capblur{position:absolute;left:4%;top:12%;width:30%;height:22%;border-radius:2px;background:linear-gradient(90deg,#d9dbe8,#eceef6 40%,#d3d6e6);filter:blur(1px)}
.caprect{position:absolute;left:3%;top:44%;width:80%;height:38%;border:4px solid #d94763;border-radius:2px}
.captext{position:absolute;left:58%;top:16%;color:#d94763;font-size:20px;font-weight:700}
.capbar{position:absolute;right:13%;top:calc(61% + 10px);display:flex;gap:8px}
.capbar>div,.capsub{display:flex;align-items:center;background:#fff;border:1px solid #dfe2ee;border-radius:12px;padding:3px;box-shadow:0 8px 24px rgb(20 22 40/22%)}
.captool,.capdot,.capwidth{width:36px;height:36px;border-radius:9px;display:grid;place-items:center;color:#484f70}
.captool.capon,.capwidth.capon{background:#efedff;color:#5742bd}
.captool.off{color:#c3c8d8}
.captool.ok{color:#6451ce}
.capsub{position:absolute;right:13%;top:calc(61% + 62px);gap:2px;padding:3px 6px}
.capdot i{width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 1px rgb(34 37 64/20%)}
.capdot.capon i{box-shadow:0 0 0 2px #fff,0 0 0 4px #6451ce}
.capwidth i{width:18px;border-radius:4px;background:currentColor}
.capsep{width:1px;height:22px;margin:0 4px;background:#e3e6f1}
@media (max-width:600px){
.cappc{display:none}
.capphone{display:inline}
.capsel{left:4%;top:24%;width:92%;height:26%}
.capbar{right:4%;top:calc(50% + 10px);gap:6px}
.capsub{right:4%;top:calc(50% + 58px)}
.captool,.capdot,.capwidth{width:32px;height:32px}
.caphandle{width:15px;height:15px;margin:-8.5px 0 0 -8.5px}
.captext{font-size:15px;left:52%}
}
</style><div class="caplayer">
  <div class="capsel">
    <div class="capblur"></div><div class="caprect"></div><div class="captext">이 문구 확인</div>
    <div class="capsize"><b class="cappc">576 × 279</b><b class="capphone">358 × 220</b><span> · 테두리를 끌면 이동</span></div>
    ${handle(0, 0)}${handle(50, 0)}${handle(100, 0)}${handle(100, 50)}${handle(100, 100)}${handle(50, 100)}${handle(0, 100)}${handle(0, 50)}
  </div>
  <div class="capbar">
    <div>${tool('undo-2', '실행 취소 (Ctrl+Z)')}<div class="captool off" title="다시 실행 (Ctrl+Shift+Z)">${i('redo-2', 20)}</div></div>
    <div>${tool('mosaic', '모자이크')}${tool('square', '사각형', true)}${tool('type', '텍스트')}${tool('pencil', '펜')}</div>
    <div>${go('chat', i('x', 20), 'captool')}${tool('download', '저장')}${go('capture-attached', i('check', 20), 'captool ok')}</div>
  </div>
  <div class="capsub">
    ${['#D94763', '#F08A24', '#F5C400', '#1E9E6A', '#2F6FEB', '#222540', '#FFFFFF'].map((c, n) => dot(c, !n)).join('')}
    <span class="capsep"></span>
    ${[2, 4, 7].map((h, n) => `<div class="capwidth${n === 1 ? ' capon' : ''}"><i style="height:${h}px"></i></div>`).join('')}
  </div>
</div>`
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
    div('schedule-note', small('선택한 일정만 내 달력에 표시돼요.')),
  )
}

function companyCalendar(updated = false, folded = false) {
  const calendarTone = { 부재: 'peach', 외근·미팅: 'blue', '회사 행사': 'mint', 팀: 'lilac' }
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
    25: [['성탄절 휴무', '회사 행사']],
    29: [['정다은 부재', '부재']],
    31: [['종무식', '회사 행사']],
  }
  const today = [
    ['calendar-days', '주간 전체 회의', '외근·미팅 · 10:00–11:00 · 3층 회의실', 'blue', 'company-event'],
    ['clock-3', absence, updated ? '오후 2시–6시' : '12월 15일 하루 종일', 'peach', null],
  ]
  const cal = div(
    'calendar card stack',
    row(
      div('monthbar', ic('chevron-left'), '<h3>2026년 12월</h3>', ic('chevron-right'), btn('오늘')),
      flex(tag('부재', 'peach'), tag('외근·미팅', 'blue'), tag('회사 행사', 'mint'), tag('팀 일정')),
    ) +
      div(
        'phone',
        between(btn('캘린더 선택 · 4', 'company-calendar-filter', 'list-filter'), small('서울 시간')),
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
              'cell ' + (n < 1 || n > 31 ? 'out' : '') + (n === 15 ? ' today' : ''),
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
      '회사 캘린더',
      main('일정 등록', updated ? 'audience-summary' : scheduleMobile() ? 'company-audience' : 'company-event', 'plus'),
    ) + div('split', div('pc', card(title('list-filter', '캘린더'), calendarFilters(folded))), cal),
  )
}

// 등록할 일정의 공개 범위는 왼쪽 조직도에서 선택한다. 일부 선택은 가로선으로 구분한다.
const audienceNames = [
  '경영지원본부 전체', '고객성공팀', '구매팀', '기획팀', '디자인팀', '마케팅팀', '법무팀',
  '영업1팀', '영업2팀', '운영팀', '정보보호팀', '품질관리팀',
]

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
    div('schedule-note', summary, small('상위 조직을 고르면 하위 조직도 포함돼요.')),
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
      footer(null, '선택 적용', many ? 'audience-applied' : 'company-event', '초기화'),
      '',
      false,
      'narrow',
    )

  const heading = member ? '외근·미팅 등록' : '일정 등록'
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
    between(tick('하루 종일', company), small('서울 시간')),
    many
      ? two(date('날짜', '2026. 12. 16.'), div('schedule-times', inp('시작 시간', '09:00'), inp('끝 시간', '10:00')))
      : company
        ? two(date('시작 날짜', '2026. 12. 24.'), date('끝 날짜', '2026. 12. 24.'))
        : two(date('날짜', '2026. 12. 22.'), sel('시간', '10:00 ~ 11:00')),
    inp('장소', many ? '' : company ? '본사 라운지' : '3층 회의실'),
    many ? div('input', flex(i('chevron-right', 15), '참석자 · 선택')) : sel('참석자', '김하늘, 이윤서 외 3명'),
    div(
      'panel',
      between(
        b('공개 대상'),
        mobile ? btn('변경', many ? 'audience-summary' : member || company ? null : 'company-audience', '', 'soft') : '',
      ),
      summary,
      small('등록하면 선택한 조직의 구성원이 이 일정을 볼 수 있어요.'),
    ),
  )
  if (mobile)
    return modal(
      companyCalendar(),
      'company-calendar',
      heading,
      form,
      footer('company-calendar', many ? '등록' : '일정 등록'),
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
        div('card schedule-form', form),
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
  if (['start', 'chat', 'message-search', 'message-reply', 'unread', 'direct', 'message-sending', 'send-error', 'send-error-full', 'room-refresh-error', 'message-edit', 'message-edited', 'capture', 'capture-attached'].includes(id))
    return chats(id)
  if (['board', 'empty-board', 'calendar'].includes(id)) return boards(id)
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
                    flex(small(status(contactStatus[n])), i('message-circle', 18)),
                    n === '이윤서' ? 'profile' : null,
                  ),
                )
                .join(''),
            ),
          ),
        ),
    )
  switch (id) {
    case 'new-room':
      return modal(
        chats('start'),
        'start',
        '새 대화',
        stack(
          tabs(
            [
              ['new-room', '1:1 대화'],
              [null, '그룹 대화'],
            ],
            'new-room',
          ),
          search('이름 또는 팀 검색'),
          div(
            '',
            userRows
              .slice(1, 3)
              .map(([n, t, c], j) => line(person(n, t, c), i(j ? 'circle' : 'circle-check', 20)))
              .join(''),
          ),
        ),
        footer('start', '대화 시작', 'direct'),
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
          note('평소에는 근태 기록과 회사 캘린더를 보고 자동으로 바뀌어요. 필요할 때만 직접 골라요.', 'mint', 'sparkles'),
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
          inp('상태 메시지', '오후 3시까지 외근', '', '선택 · 동료가 주소록과 대화에서 봐요'),
          sel('직접 고른 상태 유지', '1시간 뒤 자동으로 돌아가기'),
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
      return approvals()
    case 'task':
    case 'detail':
    case 'from-chat': {
      const src = id === 'from-chat',
        detail = id === 'detail',
        back = src ? 'chat' : 'board'
      return modal(
        src ? chats('chat') : boards(),
        back,
        pages[id].name,
        div(
          'stack task-fields',
          src
            ? sel('공개할 팀', '제품팀')
            : detail
              ? go('chat', note('연결된 대화 · 신규 서비스 출시 준비', 'lilac', 'messages-square'))
              : '',
          note(
            '제품팀 구성원 2명에게 공개돼요.' + (src ? ' 대화 원문과 첨부 파일은 복사하지 않아요.' : ''),
            'mint',
            'users-round',
          ),
          inp('업무 제목', detail ? '자주 묻는 질문 업데이트' : '모바일 체험 신청 흐름 점검'),
          inp(
            '설명',
            detail
              ? '확인 메일과 받은편지함 안내 문구를 추가해요.'
              : '안드로이드와 iOS에서 신청 절차를 확인해요.',
            'area',
          ),
          div('two task-pair', sel('상태', '할 일'), sel('담당자', detail ? '김하늘' : '이윤서')),
          sel('프로젝트', '홈페이지 개편'),
          two(date('시작일', '2026. 12. 15.'), date('마감일', detail ? '2026. 12. 17.' : '2026. 12. 16.')),
        ),
        footer(
          back,
          src ? '팀에 공유하고 만들기' : detail ? '변경 저장' : '업무 만들기',
          src ? 'chat' : 'board',
        ),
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
          note('제품팀 구성원에게 공개돼요.'),
        ),
        footer('board', '프로젝트 만들기'),
      )
    case 'event':
    case 'event-detail': {
      const read = id === 'event-detail'
      return modal(
        boards('calendar'),
        'calendar',
        pages[id].name,
        stack(
          note('제품팀 · 서울 (UTC+09:00)', 'blue', 'calendar-days'),
          read
            ? stack(
                `<h2>팀 정기 회의</h2>`,
                facts([
                  ['날짜', '2026년 12월 15일 화요일'],
                  ['시간', '14:00 ~ 15:00'],
                  ['소속 팀', '제품팀'],
                ]),
              )
            : stack(
                inp('일정 제목', '팀 정기 회의'),
                date('시작', '2026. 12. 15.　14:00'),
                date('종료', '2026. 12. 15.　15:00'),
              ),
        ),
        footer(
          'calendar',
          read ? '일정 수정' : '일정 등록',
          read ? 'event' : 'calendar',
          read ? '닫기' : '취소',
        ),
      )
    }
  }
}

function notificationPanel(count) {
  const onlyUnread = current.startsWith('inbox-unread')
  const allTab = count === 3 ? 'inbox' : 'inbox-read'
  const unreadTab = count === 3 ? 'inbox-unread' : 'inbox-unread-read'
  const rows = [
    ['clipboard-check','mint','휴가 신청 · 연차 1일','결재 요청 · 이윤서 · 11:57','document'],
    ['messages-square','lilac','신규 서비스 출시 준비','새 메시지 3개 · 11:54','chat'],
    ['square-check','blue','자주 묻는 질문 업데이트','내 업무 배정 · 11:51','detail'],
    ['calendar-days','blue','팀 정기 회의','일정 변경 · 09:40','event-detail'],
    ['clock-3','peach','근태 정정 요청','근태 정정 · 이윤서 · 09:06','correction'],
  ]
  return div('feed',
    between('<h1>알림</h1>', flex(btn('알림 설정','alerts','settings-2','link'),ic('x','approvals'))),
    between(tabs([[allTab,'전체'],[unreadTab,'안 읽음 '+count]],current),filterSelect('모든 종류')),
    div('feed-day',between(b('오늘'),btn('모두 읽음',null,'list-checks','link'))),
    rows.map(([icon,tone,title,description,to],j)=>{
      const unread = j<3 && j>=3-count
      if (onlyUnread && !unread) return ''
      return div('feed-row'+(unread?'':' seen'), go(to, box(icon,tone)+copy(title,description),'feed-target'),
        unread ? go(j===0?(onlyUnread?'inbox-unread-read':'inbox-read'):null,i('mail-open',18),'iconbtn') : '')
    }).join(''))
}
