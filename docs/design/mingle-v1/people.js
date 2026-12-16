function entry(id) {
  if (id === 'landing') {
    const nav = div(
      'landingnav',
      logo +
        flex(
          div('pc', b('서비스 미리보기　　 자주 묻는 질문')),
          btn('도입 문의하기', null, 'arrow-up-right'),
        ),
    )
    const lead = div(
      'lead',
      kit +
        '<h1>대화에서 시작해<br>함께 끝내는 <span>우리 팀의 일</span></h1>' +
        muted('메신저와 업무, 캘린더부터 전자결재와 근태까지 한곳에서.') +
        main('서비스 미리보기', 'board', 'arrow-right'),
    )
    const preview = div(
      'workspace-preview',
      go('board', '<img src="screens/board-1440.png" alt="제품팀의 업무 보드">', 'board-shot') +
        go(
          'chat',
          flex(
            av('이윤서', 'blue'),
            div(
              'copy',
              flex(b('이윤서'), small('오전 11:57')) + '모바일 체험 신청도 한 번 더 확인해 볼까요?',
            ),
          ),
          'float-message pc',
        ) +
        go(
          'approvals',
          flex(
            box('circle-check', 'mint', 21),
            div('copy', flex(b('휴가 신청서'), '<strong>승인 완료</strong>') + small('12월 23일 · 연차 1일')),
          ),
          'float-approved',
        ),
    )
    const example = div(
      'peek',
      card(
        title('messages-square', '신규 서비스 출시 준비'),
        person('이윤서', '오전 11:57', 'blue'),
        div('msgbody', '모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?'),
        btn('업무 만들기', 'from-chat', 'square-check', 'link'),
      ) +
        div('bridge', box('arrow-right')) +
        card(
          title('columns-3', '제품팀 업무', 'mint'),
          between(tag('홈페이지 개편'), tag('할 일', 'gray')),
          '<h3>모바일 체험 신청 흐름 점검</h3>',
          between(flex(i('calendar-days'), '12월 16일'), av('이윤서', 'blue')),
        ),
    )
    return div(
      'landing',
      nav +
        lead +
        preview +
        '<h2 class="example-title">대화 속 할 일을 업무로 연결해요</h2>' +
        example +
        div(
          'faq',
          '<h2>자주 묻는 질문</h2>' +
            shortcut(
              'user-round',
              '어떻게 로그인하나요?',
              '회사에서 발급한 아이디와 임시 비밀번호로 시작해요.',
              'login',
            ) +
            shortcut(
              'smartphone',
              '모바일에서도 사용할 수 있나요?',
              '모바일 웹에서 대화와 업무, 출퇴근을 이용할 수 있어요.',
              'start',
              'mint',
            ) +
            muted('도입 문의는 준비 중이에요.'),
        ),
    )
  }
  if (id === 'loading') return div('entry', div('center', mark + muted('밍글을 준비하고 있어요')))
  const returning = id === 'login-return',
    login = id === 'login' || returning,
    first = id === 'first-login',
    expired = id === 'expired'
  const form = login
    ? stack(
        returning
          ? inp('아이디', '아이디 입력', 'hint', '', '@sand.mingle.test')
          : inp('아이디', '예) yun@sand.mingle.test', 'hint'),
        inp('비밀번호', '비밀번호 입력', 'pass hint'),
        main('로그인', 'start'),
        tick('아이디 기억하기', false),
      )
    : first
      ? stack(
          steps('임시 로그인', '새 비밀번호', true),
          note('yun@sand.mingle.test', 'lilac', 'user-round'),
          password('새 비밀번호'),
          password('새 비밀번호 확인'),
          main('설정하고 시작하기', 'start'),
        )
      : stack(
          muted(expired ? '계속하려면 다시 로그인해 주세요.' : '관리 권한이 있는 구성원만 들어올 수 있어요.'),
          main(
            i('arrow-right', 17) + (expired ? '다시 로그인' : '그룹웨어로 돌아가기'),
            expired ? 'login-return' : 'start',
          ),
        )
  return div(
    'entry',
    div(
      'entrycard',
      div(
        'center',
        logo +
          (login
            ? kit
            : box(expired ? 'clock-3' : first ? 'key-round' : 'shield-check', first ? 'mint' : 'peach', 22)) +
          '<h2>' +
          (expired
            ? '로그인 시간이 지났어요'
            : id === 'no-access'
              ? '관리 권한이 필요해요'
              : login ? '로그인' : pages[id].name) +
          '</h2>',
      ) +
        form +
        (returning ? btn('다른 계정으로 로그인', 'login', 'arrow-left', 'link') : ''),
    ),
  )
}
function preferences(id) {
  const ops = id === 'ops-settings',
    workTab = id === 'settings-work',
    alerts = id === 'alerts',
    pass = id === 'password'
  const base = ops ? companies() : attendance('leave'),
    back = ops ? 'ops' : 'leave'
  if (id === 'account')
    return modal(
      base,
      back,
      '내 계정',
      stack(
        person('김하늘', 'min@sand.mingle.test'),
        facts([
          ['회사', '모래상자'],
          ['다른 기기 로그인', '2개'],
        ]),
        div(
          '',
          shortcut('key-round', '비밀번호 변경', '모든 기기에서 다시 로그인해야 해요.', 'password') +
            shortcut('monitor', '다른 기기 로그아웃', '현재 기기의 로그인만 유지해요.', null, 'blue'),
        ),
      ),
      footer(back, '개인 설정', 'settings', '닫기'),
    )
  if (pass)
    return modal(
      base,
      'account',
      '비밀번호 변경',
      stack(
        note('변경하면 현재 기기를 포함한 모든 기기에서 로그아웃돼요.', 'peach'),
        password(),
        password('새 비밀번호'),
        password('새 비밀번호 확인'),
      ),
      footer('account', '변경 후 로그아웃', 'login-return'),
    )
  const modes = div(
    'modes',
    ['라이트', '다크', '기기 설정']
      .map((x, j) =>
        div(
          'mode m' + j,
          div('mini', div('minirail', '') + div('minilines', '')) +
            flex(i(['sun', 'moon', 'monitor'][j], 16), x),
        ),
      )
      .join(''),
  )
  const display = stack(
    b('화면 모드'),
    modes,
    b('개인 강조색'),
    palette(),
    togg('본문 글자 크게', '대화와 업무 본문을 크게 표시해요.'),
    togg('화면 효과 줄이기', '전환할 때 움직임을 줄여요.'),
  )
  const workForm = stack(
    block('messages-square', '대화', togg('Ctrl 또는 ⌘ + Enter로 전송', 'Enter만 누르면 줄을 바꿔요.', true)),
    block(
      'columns-3',
      '업무',
      sel('업무 시작 화면', '보드') + togg('업무 카드 간격 좁게', '한 번에 더 많은 카드를 볼 수 있어요.'),
      'mint',
    ),
  )
  if (alerts) return notificationSettings(id)
  return modal(
    base,
    back,
    '개인 설정',
    stack(
      ops
        ? ''
        : tabs(
            [
              ['settings', '화면'],
              ['settings-work', '대화와 업무'],
              ['alerts', '알림'],
            ],
            id,
          ),
      workTab ? workForm : display,
      small('이 설정은 내 계정에만 적용돼요.'),
    ),
    footer(back),
  )
}
const approvalTabs = [
  ['approvals', '결재 대기'],
  ['sent', '내 기안'],
  ['draft', '임시 저장'],
  ['history', '처리 내역'],
  ['reference', '참조·열람'],
  ['delegation', '위임 관리'],
]
function approvals(id = 'approvals') {
  const proxy = id === 'delegation'
  const data = {
    approvals: [
      ['휴가 신청 · 연차 1일', '이윤서 · 제품팀', '결재 대기', 'lilac', 'document'],
      ['디자인 자료 구입 요청', '박솔 · 디자인팀', '결재 대기', 'lilac'],
    ],
    sent: [
      ['연말 워크숍 진행 요청', '김하늘 · 1단계 검토 중', '진행 중', 'blue'],
      ['신규 입사자 장비 신청', '김하늘 · 처리 완료', '승인', 'mint'],
    ],
    draft: [
      ['휴가 신청 · 연차 1일', '김하늘 · 나만 볼 수 있음', '작성 중', 'gray', 'request'],
      ['연말 워크숍 진행 요청', '김하늘 · 나만 볼 수 있음', '작성 중', 'gray', 'compose'],
    ],
    history: [
      ['휴가 신청 · 연차 1일', '이윤서 · 제품팀', '승인', 'mint'],
      ['기획 자료 인쇄 요청', '이윤서 · 제품팀', '반려', 'pink'],
    ],
    reference: [['분기별 운영 보고서', '이윤서 · 열람 전용', '참조', 'blue']],
    delegation: [['박솔 · 디자인팀', '2026. 12. 21. ~ 12. 23.', '위임 예정', 'peach']],
  }
  const rows = data[id]
    .map(([t, d, status, c, to], j) =>
      shortcut(
        proxy ? 'user-round-check' : 'file-text',
        t,
        d,
        to,
        c,
        flex(div('pc', small('12월 ' + (14 - j) + '일')), tag(status, c)),
      ),
    )
    .join('')
  return desk(
    'approvals',
    header('전자결재', main('새 기안', 'compose-pick', 'plus')) +
      tabs(approvalTabs, id) +
      card(
        row(
          flex(b(pages[id].name), tag(data[id].length + '건')),
          proxy ? btn('위임 등록', 'delegate', 'user-round-plus') : search('제목 또는 기안자 검색'),
        ),
        div('', rows),
      ),
  )
}
function attendance(id = 'attendance') {
  const leave = id === 'leave',
    on = id === 'on-duty'
  const timeBox = card(
    row(title('clock-3', '오늘의 근무'), tag(on ? '근무 중' : '출근 전', on ? 'mint' : 'lilac')),
    div(
      'clockface ' + (on ? 'mint' : 'lilac'),
      b('12월 15일 화요일') +
        '<h1>' +
        (on ? '12:00:00' : '08:52:00') +
        '</h1>' +
        div('', on ? '09:00 출근 · 3시간 경과' : '서울 (UTC+09:00)'),
    ),
    two(sel('근무 형태', '고정 출퇴근'), sel('근무 장소', '사무실')),
    note('09:00 ~ 18:00 · 휴게 12:00 ~ 13:00', 'gray', 'calendar-days'),
    main(on ? '퇴근 기록하기' : '출근 기록하기', on ? 'attendance' : 'on-duty', on ? 'log-out' : 'log-in'),
  )
  const records = card(
    between(b('근무 기록'), flex(ic('chevron-left'), '2026년 12월', ic('chevron-right'))),
    div(
      '',
      [14, 11, 10, 9]
        .map((d, j) =>
          shortcut(
            'clock-3',
            '12월 ' + d + '일 ' + ['월', '금', '목', '수'][j] + '요일',
            '09:0' + j + ' ~ 18:0' + j,
            j ? null : 'correct-request',
            j ? 'gray' : 'mint',
            tag('8시간', 'gray'),
          ),
        )
        .join(''),
    ),
    small('근무 기록을 선택하면 정정을 요청할 수 있어요.'),
  )
  const balance = card(
    title('calendar-check', '휴가 잔여량', 'mint'),
    two(
      div('balance lilac', b('연차') + '<h2>120시간</h2>' + div('', '부여 120시간 · 사용 0시간')),
      div('balance mint', b('보상 휴가') + '<h2>0분</h2>' + div('', '부여 0분 · 사용 0분')),
    ),
    small('2026년 1월 1일 ~ 12월 31일 · 1일 8시간 기준'),
  )
  const leavePanel = stack(
    balance,
    card(
      row(
        b('신청 내역'),
        tabs(
          [
            ['leave', '전체'],
            [null, '진행 중'],
            [null, '완료'],
          ],
          'leave',
        ),
      ),
      div(
        'center',
        box('calendar-days') + b('신청한 휴가가 없어요') + btn('휴가 신청', 'request', 'plus', 'link'),
      ),
    ),
  )
  return desk(
    'attendance',
    header('근태·휴가', leave ? main('휴가 신청', 'request', 'plus') : '') +
      tabs(
        [
          ['attendance', '내 근태', 'clock-3'],
          ['leave', '내 휴가', 'calendar-days'],
        ],
        leave ? 'leave' : 'attendance',
      ) +
      (leave ? leavePanel : two(timeBox, records)),
  )
}
function hr(id) {
  const list = card(
    title('users-round', '구성원'),
    search('이름 또는 팀 검색'),
    div(
      '',
      userRows
        .slice(0, 3)
        .map(([n, d, c], j) => div('result ' + (!j ? 'picked' : ''), person(n, d, c)))
        .join(''),
    ),
  )
  const tabsHr = tabs(
    [
      ['hr', '인사 정보'],
      ['contracts', '계약 문서'],
      ['ledger', '휴가 원장'],
    ],
    id,
  )
  const mainHr =
    id === 'hr'
      ? stack(
          row(b('재직 정보'), btn('인사 기록 등록', 'register', 'plus')),
          facts([
            ['입사일', '2025. 03. 04.'],
            ['고용 형태', '정규직'],
            ['소속 팀', '제품팀'],
            ['직책', '대표'],
            ['근무지', '서울 본사'],
          ]),
          note('인사 담당자만 열람할 수 있는 정보예요.', 'peach', 'lock-keyhole'),
        )
      : id === 'contracts'
        ? stack(
            note('계약 문서를 열람하거나 내려받으면 기록이 남아요.', 'peach', 'shield-check'),
            shortcut(
              'file-text',
              '근로계약서',
              '2025. 03. 04. ~ 기간 제한 없음',
              null,
              'blue',
              tag('계약 중', 'mint'),
            ),
            btn('계약 기록 등록', null, 'plus'),
          )
        : stack(
            sel('휴가 종류와 사용 기간', '연차 · 2026-01-01 – 12-31'),
            div('balance lilac', b('남은 연차') + '<h2>120시간</h2>'),
            facts([
              ['부여', '120시간'],
              ['사용', '0시간'],
              ['조정', '0시간'],
              ['이월', '0시간'],
            ]),
            note('휴가 원장 조정 시 사유와 처리자를 함께 기록해요.'),
          )
  const corrections = card(
    row(b('정정 요청 1건'), flex(filterSelect('검토 대기'), ic('refresh-cw'))),
    person('이윤서', '제품팀 · 12월 14일 월요일', 'blue'),
    two(
      div('panel', copy('기존 기록', '09:00 ~ 18:00')),
      div('panel mint', copy('정정 요청', '09:00 ~ 18:30')),
    ),
    inp('신청 사유', '고객사 회의 종료 시간이 연장되었어요.'),
    inp('처리 의견', '처리 사유 입력', 'hint'),
    flex(btn('반려', 'correction'), main('승인', 'hr')),
  )
  return desk(
    'hr',
    header(
      id === 'correction' ? '근태 정정' : '인사 관리',
      flex(
        btn(
          id === 'correction' ? '인사 정보' : '근태 정정',
          id === 'correction' ? 'hr' : 'correction',
          'clock-3',
        ),
        btn('새로고침', id, 'refresh-cw'),
      ),
    ) +
      (id === 'correction'
        ? corrections
        : div('split hrgrid', list + card(person('김하늘', '제품팀 · 대표'), tabsHr, mainHr))),
  )
}
function people(id) {
  if (['landing', 'login', 'login-return', 'first-login', 'expired', 'no-access', 'loading'].includes(id)) return entry(id)
  if (id.startsWith('alerts-')) return notificationSettings(id)
  if (['ops-settings', 'settings', 'settings-work', 'alerts', 'password', 'account'].includes(id))
    return preferences(id)
  if (approvalTabs.some(([k]) => k === id)) return approvals(id)
  if (['attendance', 'on-duty', 'leave'].includes(id)) return attendance(id)
  if (['hr', 'contracts', 'ledger', 'correction'].includes(id)) return hr(id)
  switch (id) {
    case 'compose':
      return modal(
        approvals(),
        'approvals',
        '새 기안',
        stack(
          between(flex(box('file-text', 'lilac', 15), b('일반 기안')), btn('양식 바꾸기', 'compose-pick', 'refresh-cw', 'link')),
          inp('문서 제목', '연말 워크숍 진행 요청'),
          inp('금액 (선택)', '450,000원'),
          inp('내용', '팀 워크숍을 위한 공간 대관비와 준비물 구입비를 요청합니다.', 'area'),
          small('결재를 요청하기 전까지 나만 볼 수 있어요.'),
        ),
        footer('draft', '결재선 확인', 'route', '임시 저장'),
        flow(draftSteps, 1),
      )
    case 'route':
      return modal(
        approvals(),
        'compose',
        '결재선 확인',
        stack(
          div('panel', copy('연말 워크숍 진행 요청', '김하늘 · 450,000원')),
          title('workflow', '순차 결재'),
          person('박솔', '디자인팀 · 결재자', 'pink'),
          sel('참조자', '이윤서 · 제품팀'),
          note('제출하면 결재자와 참조자가 문서를 열람할 수 있어요.'),
        ),
        footer('compose', '결재 요청', 'sent', '이전'),
        flow(draftSteps, 2),
      )
    case 'document':
      return modal(
        approvals(),
        'approvals',
        '휴가 신청 · 연차 1일',
        stack(
          person('이윤서', '제품팀 · 12월 14일 기안', 'blue'),
          div(
            'panel',
            facts([
              ['기간', '2026. 12. 22. (화)'],
              ['차감 예정', '8시간'],
              ['결재선', '이윤서 → 김하늘'],
            ]),
          ),
          note('승인하면 팀 캘린더에 이름과 부재 기간만 표시돼요.', 'mint'),
          inp('처리 의견', '반려할 경우 사유를 남겨 주세요.', 'area hint'),
        ),
        footer('history', '승인', 'history', '반려'),
      )
    case 'delegate':
      return modal(
        approvals('delegation'),
        'delegation',
        '위임 등록',
        stack(
          sel('대리 결재자', '박솔 · 디자인팀'),
          two(date('시작일', '2026. 12. 21.'), date('종료일', '2026. 12. 23.')),
          inp('사유', '연차 사용', 'area'),
          note('위임 기간에 대리 결재자가 처리한 기록이 남아요.', 'peach'),
        ),
        footer('delegation', '위임 등록'),
      )
    case 'request':
      return modal(
        attendance('leave'),
        'leave',
        '휴가 신청',
        stack(
          two(sel('휴가 종류', '연차 · 잔여 120시간'), sel('신청 단위', '하루')),
          sel('기준 근무표', '고정 출퇴근 · 09:00 ~ 18:00'),
          two(date('시작일', '2026. 12. 22.'), date('마지막 날', '2026. 12. 22.')),
          inp('신청 사유 (선택)', '개인 일정'),
          div(
            'panel',
            facts([
              ['휴게 시간 제외', '8시간'],
              ['예상 차감', '8시간'],
              ['승인 후 잔여량', '112시간'],
            ]),
          ),
          note('최종 승인 후에 잔여량이 변경돼요.', 'mint'),
        ),
        footer('leave', '결재 초안 만들기', 'draft'),
      )
    case 'register':
      return modal(
        hr('hr'),
        'hr',
        '인사 기록 등록',
        stack(
          person('김하늘', '제품팀 · 대표'),
          two(date('적용 시작일', '2025. 03. 04.'), sel('고용 형태', '정규직')),
          two(inp('직책', '대표'), inp('근무지', '서울 본사')),
          inp('등록 사유', '최초 인사 기록 등록', 'area'),
          note('변경 내역에 등록 사유와 처리자가 기록돼요.', 'peach'),
        ),
        footer('hr', '기록 등록'),
      )
    case 'correct-request':
      return modal(
        attendance(),
        'attendance',
        '근태 정정 요청',
        stack(
          div('panel', copy('12월 14일 월요일', '기존 기록 · 09:00 ~ 18:00')),
          two(inp('출근 시각', '09:00'), inp('퇴근 시각', '18:30')),
          inp('정정 사유', '회의 종료 시간 연장', 'area'),
          note('인사 담당자가 승인한 후 기록이 변경돼요.'),
        ),
        footer('attendance', '정정 요청'),
      )
  }
}

function notificationSettings(id) {
  const on = id !== 'alerts'
  const types = id === 'alerts-types'
  const quiet = id === 'alerts-quiet'
  const line = (label, action, hint) => div('alert-line',between(copy(label,hint),action))
  const toggle = (enabled) => div('switch'+(enabled?' on':''),'')
  const categories = ['1:1 대화','그룹 대화','내 업무 배정','팀 업무 변경','결재 요청','결재 결과','근태·휴가','일정 변경','업무 마감 전날']
  const pushes = [true,false,true,false,true,false,true,false,false]
  const summary = go(on?'alerts':'alerts-on', i('bell',20)+copy('이 기기에서 푸시 받기',on?'':'켜면 알림 권한을 요청해요.')+toggle(on),'alert-push lilac')
  const details = on ? div('alert-options',
    line('메시지 미리보기',filterSelect('모두 숨김')),
    div('alert-sample',mark,copy('밍글','새 메시지가 도착했어요.'),small('지금')),
    between(flex(i('lock-keyhole',14),small('이름과 내용을 숨겨요.')),btn('테스트 알림',null,'','link')),
    line('알림음',toggle(true)),
    go(quiet?'alerts-on':'alerts-quiet',line('방해 금지',toggle(quiet),quiet?'푸시와 알림음을 멈춰요.':'')),
    quiet ? stack(b('시작 요일'),div('alert-week',[...'월화수목금토일'].map(day=>div('lilac',day)).join('')),
      two(inp('시작','22:00'),inp('종료','08:00')),small('서울 시간 기준으로 다음 날 08:00에 푸시를 다시 받아요.')):''):''
  return modal(approvals(),'leave','개인 설정',stack(
    tabs([['settings','화면'],['settings-work','대화와 업무'],['alerts','알림']],'alerts'),
    div('alert-form',summary,details,
      on ? go(types?'alerts-on':'alerts-types',line('종류별 푸시 설정',flex(small('기본값'),i(types?'chevron-up':'chevron-down',17)))) : '',
      types?categories.map((name,j)=>line(name,toggle(pushes[j]),j===8?'오전 9시':'')).join(''):'',
      between(small('이 기기에서만 적용돼요.'),btn('기본값','alerts','history','link')))),footer('leave'),'',false,'alert-dialog')
}
