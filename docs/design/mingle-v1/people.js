function entry(id) {
  if (id === 'landing') {
    const nav = div(
      'landingnav',
      logo +
        flex(
          div('pc', b('서비스 미리보기　　 요금 안내　　 자주 묻는 질문')),
          '<b style="color:#6451ce">도입 문의하기</b>',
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
              flex(b('이윤서'), small('11:57')) + '모바일 체험 신청도 한 번 더 확인해 볼까요?',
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
        person('이윤서', '11:57', 'blue'),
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
          '<h2>요금 안내</h2>' +
            card(
              between(muted('1인당 월'), '<h2 style="color:#6451ce">4,900원</h2>'),
              between(b('사용 인원'), '40명'),
              between(b('예상 월 요금'), b('196,000원')),
              between(muted('최소 요금'), '월 79,000원'),
              between(muted('용량'), '1인당 10GB'),
            ),
        ) +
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
              'today',
              'mint',
            ),
        ) +
        div(
          'faq',
          '<h2>도입 문의하기</h2>' +
            card(
              inp('회사명'),
              inp('담당자 이름'),
              inp('업무 이메일', 'name@company.com', 'hint'),
              inp('연락처 (선택)', '010-0000-0000', 'hint'),
              sel('예상 사용 인원', '인원 선택'),
              inp('문의 내용 (선택)'),
              main('문의 보내기'),
            ),
        ),
    )
  }
  if (id === 'loading') return div('entry', div('center', mark + muted('밍글을 준비하고 있어요')))
  const returning = id === 'login-return',
    login = id === 'login' || returning,
    first = id === 'first-login',
    changed = id === 'member-changed',
    expired = id === 'expired' || changed
  const form = login
    ? stack(
        accountField(returning),
        inp('비밀번호', '비밀번호 입력', 'pass hint'),
        main('로그인', 'today'),
        between(tick('아이디 저장', false), btn('비밀번호 찾기', returning ? 'remembered' : 'ask', '', 'link')),
      )
    : first
      ? stack(
          steps('임시 로그인', '새 비밀번호', true),
          note('yun@sand.mingle.test', 'lilac', 'user-round'),
          password('새 비밀번호'),
          password('새 비밀번호 확인'),
          main('비밀번호 설정', 'today'),
        )
      : stack(
          muted(expired ? '계속하려면 다시 로그인해 주세요.' : '관리 권한이 있는 구성원만 들어올 수 있어요.'),
          main(
            expired ? i('arrow-right', 17) + '다시 로그인' : i('arrow-left', 17) + '돌아가기',
            expired ? 'login-return' : 'today',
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
            : box(changed ? 'user-round' : expired ? 'clock-3' : first ? 'key-round' : 'shield-check', first ? 'mint' : 'peach', 22)) +
          '<h2>' +
          (changed
            ? '관리자가 내 정보를 변경했어요'
            : expired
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
const preferenceTabs = [
  ['settings', '화면'],
  ['settings-menu', '메뉴'],
  ['settings-work', '대화와 업무'],
  ['alerts', '알림'],
]
// 관리자나 인사 담당자에게만 보인다. 휴대폰은 더보기에서 연다.
const adminLink = div('pc admin-link', btn('관리자 시스템', 'home', 'external-link', 'link')) +
  '<style>.cap:has(.admin-link){position:relative}.admin-link{position:absolute;right:62px;top:20px}.admin-link .btn{min-height:32px}</style>'
// PC는 왼쪽 메뉴, 휴대폰은 하단 메뉴의 순서만 보인다. 홈과 더보기는 자리가 고정이라 넣지 않는다.
function menuOrder() {
  const rows = (ids) =>
    div('orgsort', ids.map((id) => {
      const [, name, icon] = [...workNav, mailNav].find(([key]) => key === id)
      return div('', div('orggrip', i('grip-vertical', 17)) + i(icon, 18) + name)
    }).join(''))
  return `<style>${ORG_ORDER_CSS}.menusort{display:grid;gap:8px}.menusort>b{color:var(--deep)}</style>` +
    div('pc', rows(['start', 'approvals', 'board', 'company-calendar', 'mail', 'drive', 'contacts', 'attendance'])) +
    div('phone', div('menusort', b('하단 메뉴') + rows(['start', 'approvals', 'company-calendar']) +
      b('더보기') + rows(['board', 'mail', 'drive', 'contacts', 'attendance'])))
}
function preferences(id) {
  const ops = id === 'ops-settings',
    workTab = id === 'settings-work',
    menuTab = id === 'settings-menu',
    alerts = id === 'alerts',
    pass = id === 'password'
  const base = ops ? companies() : attendance('leave'),
    back = ops ? 'ops' : 'leave'
  if (id === 'account')
    return modal(
      base,
      back,
      '계정 보안',
      stack(
        withPhotos(person('김하늘', 'min@sand.mingle.test')),
        facts([
          ['회사', '모래상자'],
          ['다른 기기 로그인', '2개'],
        ]),
        div(
          '',
          shortcut('mail', '복구 이메일', '', 'recovery-email', 'peach', tag('등록 필요', 'peach')) +
            shortcut('key-round', '비밀번호 변경', '모든 기기에서 다시 로그인해야 해요.', 'password') +
            shortcut('monitor', '다른 기기 로그아웃', '', null, 'blue'),
        ),
      ),
      div('actions', btn('닫기', back, '', 'soft')),
    )
  if (id === 'recovery-email')
    return modal(
      base,
      'account',
      '복구 이메일',
      stack(inp('개인 이메일', 'haneul@example.com'), password()),
      footer('account', '확인 메일 전송', 'recovery-code'),
    )
  if (id === 'recovery-code')
    return modal(
      base,
      'account',
      '복구 이메일',
      stack(
        note('haneul@example.com', 'lilac', 'mail'),
        inp('메일로 받은 6자리 숫자', '482 913'),
        between(small('9분 41초 남음'), btn('재전송', 'recovery-code', '', 'link')),
      ),
      footer('account', '등록', 'account'),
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
    togg('본문 글자 크게', ops ? '' : '대화와 업무 본문을 크게 표시해요.'),
    togg('화면 효과 줄이기', '전환할 때 움직임을 줄여요.'),
  )
  const workForm = stack(
    // 단축키는 키보드를 쓰는 기기에서만 의미가 있어 휴대폰에서는 구역을 숨긴다.
    div(
      'pc',
      block('messages-square', '대화', togg('Ctrl 또는 ⌘ + Enter로 전송', '줄바꿈은 Enter', true)),
    ),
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
        : tabs(preferenceTabs, id),
      menuTab ? menuOrder() : workTab ? workForm : display,
      between(
        menuTab ? div('') : small(ops ? '이 브라우저의 플랫폼 운영 화면에만 적용돼요.' : '이 브라우저에서 내 계정에만 적용돼요.'),
        btn('기본값으로', null, 'history', 'link'),
      ),
    ),
    footer(back),
    ops ? '' : adminLink,
  )
}
// 결재자로 지정된 적이 없는 사람에게는 내 기안과 참조만 보여 준다.
const approvalTabs = [
  ['approvals', '결재 대기'],
  ['sent', '내 기안'],
  ['history', '처리 내역'],
  ['reference', '참조'],
]
const memberTabs = [
  ['sent-member', '내 기안'],
  ['reference-member', '참조'],
]
// 평소 목록에는 ‘일괄 처리’만 둔다. 누르면 체크박스가 나타나고 고른 뒤 ‘N건 선택’ 옆에서 처리한다.
const QUEUE_CSS = `.queue>.flex:first-child{margin-right:auto}
@media(max-width:700px){.queue{display:flex!important;flex-flow:row wrap!important;align-items:center;gap:8px}.queue>.search{order:9;width:100%}.queue .btn{padding-inline:15px}.queue.filtered>.flex:first-child{flex:0 0 100%}.queue.filtered>.search{flex:1;width:auto;min-width:0}.queue.filtered>.phone{order:10}}`
// 아이콘 모양은 문서 유형, 색은 상태다. 줄에는 작성자와 작성 날짜만 두고 금액·기간은 문서에서 본다.
function approvals(id = 'approvals', picked) {
  const picking = picked !== undefined
  const [key, only] = id.split('-')
  const mark = (on, some) => div('tick' + (on || some ? ' on' : ''), on ? i('check', 13) : some ? i('minus', 13) : '')
  const data = {
    approvals: [
      ['휴가 신청 · 연차 1일', '이윤서 · 12월 14일', '결재 대기', 'peach', 'parasol', 'document'],
      ['디자인 자료 구입 요청', '박솔 · 12월 13일', '결재 대기', 'peach', 'sheet'],
    ],
    // 작성 중인 문서를 맨 위에 모아 쓰다 만 기안을 바로 찾게 한다. 요청하기 전이라 날짜가 없다.
    sent: [
      ['휴가 신청 · 연차 1일', '', '작성 중', 'gray', 'parasol', 'request'],
      ['연말 워크숍 진행 요청', '', '작성 중', 'gray', 'file-text', 'compose'],
      ['신규 서비스 출시 일정 변경', '12월 12일', '결재 중', 'blue', 'file-text'],
      ['신규 입사자 장비 신청', '12월 11일', '승인 완료', 'mint', 'sheet'],
      ['부산 전시회 참관', '12월 10일', '반려', 'pink', 'briefcase-business'],
    ],
    history: [
      ['협력사 계약 검토 요청', '박솔 · 12월 13일', '결재 중', 'blue', 'file-text'],
      ['휴가 신청 · 연차 1일', '이윤서 · 12월 12일', '승인 완료', 'mint', 'parasol'],
      ['기획 자료 인쇄 요청', '이윤서 · 12월 11일', '반려', 'pink', 'sheet'],
      ['홍보 영상 외주 비용', '박솔 · 12월 10일', '회수', 'gray', 'sheet'],
    ],
    reference: [
      ['분기별 운영 보고서', '이윤서 · 12월 14일', '결재 중', 'blue', 'file-text'],
      ['신규 입사자 노트북 구입', '박솔 · 12월 11일', '승인 완료', 'mint', 'sheet'],
    ],
  }
  const waiting = key === 'approvals'
  const rows = data[key]
    .map(([t, d, status, c, icon, to], j) => {
      // 결재 대기는 모두 같은 상태라 라벨을 두지 않는다.
      const end = waiting ? '' : tag(status, c)
      if (!picking) return shortcut(icon, t, d, to, c, end)
      const pick = go(picked ? 'approvals-picking' : 'approvals-picked', mark(j < picked))
      return line(flex(pick, box(icon, c), copy(t, d)), end, to)
    })
    .join('')
  const name = approvalTabs.find(([k]) => k === key)[1]
  return desk(
    'approvals',
    header('결재', flex(btn('위임 관리', 'delegation', 'user-round-check'), main('새 기안', 'compose-pick', 'plus'))) +
      tabs(only ? memberTabs : approvalTabs, id) +
      card(
        div(
          'row queue' + (waiting ? '' : ' filtered'),
          picking
            ? flex(
                go(picked ? 'approvals-picking' : 'approvals-picked', mark(picked === data[key].length, picked)),
                b(picked ? picked + '건 선택' : '전체 선택'),
              )
            : flex(b(name), tag(data[key].length + '건')),
          picked ? flex(btn('반려', 'approvals-reject'), main('승인', 'approvals-confirm')) : '',
          picked ? '<span class="pc" style="flex:1"></span>' : '',
          search(key === 'sent' ? '제목 검색' : '제목 또는 작성자 검색'),
          waiting
            ? btn(picking ? '취소' : '일괄 처리', picking ? 'approvals' : 'approvals-picking')
            : div('pc', filterSelect('모든 상태')) + filterIcon(),
        ),
        div('', rows),
      ) +
      `<style>${QUEUE_CSS}</style>`,
  )
}
const togetherRow = (title, detail, end = ic('minus')) => between(copy(title, detail), end)
const together = (name, rows, body, actions) =>
  modal(approvals('approvals', 2), 'approvals-picked', name, stack(div('panel stack', rows), body), actions)
const togetherRows = (verb) =>
  togetherRow('휴가 신청 · 연차 1일', '이윤서 · 12월 22일 · 정다은님 대신 ' + verb) +
  togetherRow('디자인 자료 구입 요청', '박솔 · 86,000원')
const approvalsConfirm = () =>
  together('2건을 승인할까요?', togetherRows('승인'), '', footer('approvals-picked', '승인', 'approvals-refused'))
const approvalsReject = () =>
  together(
    '2건을 반려할까요?',
    togetherRows('반려'),
    inp('반려 사유', '1월 예산이 확정된 뒤 다시 올려 주세요.', 'area'),
    footer('approvals-picked', '반려', 'history', '취소', true),
  )
const approvalsRefused = () =>
  together(
    '1건을 승인하지 못했어요',
    togetherRow('디자인 자료 구입 요청', '박솔 · 86,000원', '') +
      '<small style="color:#b7304c">기안자가 문서를 회수했어요.</small>',
    '',
    div('actions single-action', main('확인', 'approvals')),
  )
const delegationList = () =>
  modal(
    approvals(),
    'approvals',
    '위임 관리',
    '<style>.grants>div{display:flex;align-items:center;gap:12px;padding:14px 0}.grants>div+div{border-top:1px solid var(--stroke)}.grants .copy{flex:1;min-width:0}.grants .nm{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}.grants .btn,.grants .tag{flex:none;white-space:nowrap}</style>' +
      div(
        'grants',
        [
          ['박솔', true, ['위임 중', 'mint'], '전체 문서', '12월 14일 09:00 ~ 12월 18일 18:00'],
          ['이윤서', true, ['위임 예정', 'gray'], '휴가', '12월 21일 09:00 ~ 12월 23일 09:00'],
          ['정다은', false, ['위임 중', 'mint'], '휴가 외 문서', '12월 15일 09:00 ~ 12월 16일 18:00'],
        ]
          .map(([name, own, state, scope, when]) =>
            div(
              '',
              box('user-round-check', state[1]) +
                div(
                  'copy',
                  `<span class="nm">${b(name)}${tag(...state)}</span>` +
                    small((own ? '내가 지정한 대결자' : '내게 위임한 결재자') + ' · ' + scope) +
                    small(when),
                ) +
                (own ? btn('철회', null, '', 'soft') : ''),
            ),
          )
          .join(''),
      ),
    div('actions', btn('닫기', 'approvals', '', 'soft') + main('위임 등록', 'delegate', 'user-round-plus')),
  )
const TODAY_CSS = `.home{gap:20px}.home .pagehead{margin:0}
.home .punch{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:44px}
.punch>.flex{gap:14px}.punch .ico{width:46px;height:46px}
.punch .copy>b{font-size:17px;display:flex;align-items:center;gap:8px;white-space:nowrap}
.punch>.btn{min-width:136px;min-height:46px}
.meter{display:grid;gap:8px}.meter>i{display:block;height:8px;border-radius:99px;background:#eceef5;overflow:hidden}
.meter em{display:block;height:100%;border-radius:99px;background:#6451ce}
.ends{display:flex;justify-content:space-between;align-items:baseline;font-variant-numeric:tabular-nums}.ends small{font-size:12px}.ends b{font-size:13px;font-weight:600}
.blocked{grid-column:1/-1;display:flex;align-items:center;gap:10px;min-height:46px;margin-top:-24px;padding:5px 6px 5px 15px;border-radius:14px;background:#fff0dd;color:#9d4d0f;font-size:14px;font-weight:600}
.blocked>svg{flex:none}.blocked>.btn{margin-left:auto;min-height:36px;padding:0 13px;border:0;color:#9d4d0f}
.wide{display:grid;grid-template-columns:1.65fr minmax(0,1fr);gap:20px}.wide>.card{align-content:start}
.wide:has(>.daycol){align-items:start}.daycol{display:grid;gap:inherit}.daycol>.card{align-content:start}
.wide .row{min-height:27px}.wide .row>.link{min-height:24px}
.listrow.past .copy b{font-weight:500;color:#68718c}
.daybar{width:4px;height:38px;border-radius:99px;background:#255fbc;flex:none}.past .daybar{background:#cdd2e0}
.nothing{display:grid;justify-items:center;align-content:center;gap:12px;min-height:190px;font-size:15px}.nothing b{font-weight:600}
@media(max-width:700px){.home,.wide{gap:14px}.wide{grid-template-columns:minmax(0,1fr)}.wide .row>.link{margin-right:-8px}
.home .punch{grid-template-columns:minmax(0,1fr) auto;gap:16px}.punch>.flex{gap:10px}.punch .ico{width:39px;height:39px}.punch .copy>b{font-size:16px}
.punch>.meter{grid-row:2;grid-column:1/-1}.blocked{margin-top:0}.punch>.btn{min-width:0}.nothing{min-height:132px}}`
const outsideNote = (leaving) =>
  div('blocked', i('wifi-off', 18) + `<span>허용 IP에서만 ${leaving ? '퇴근' : '출근'}할 수 있어요.</span>`)
function today(id) {
  const on = id === 'today-on' || id === 'today-on-blocked' || id === 'today-auto',
    empty = id === 'today-empty',
    late = id === 'today-missed',
    many = id === 'today-many',
    done = id === 'today-done',
    auto = id === 'today-auto',
    away = id === 'today-leave',
    blocked = id === 'today-blocked' || id === 'today-on-blocked',
    reviewing = id === 'today-review',
    extra = id === 'today-overtime',
    gaps = id === 'today-gaps'
  const all = btn('전체 보기', 'company-calendar', 'arrow-right', 'link')
  const head = (name, count, end = '') => row(flex(b(name), count ? tag(count + '건', 'gray') : ''), end)
  const work = (name, end) => line(flex(box('square-check', 'lilac'), copy(name, '업무 · 홈페이지 개편')), end, 'task')
  const paper = (name, about, end) => line(flex(box('clipboard-check', 'mint'), copy(name, '결재 · ' + about)), end, 'document')
  const event = (name, about, past) => {
    const item = line(flex(div('daybar'), copy(name, about)), '', 'company-event')
    return past ? item.replace('listrow', 'listrow past') : item
  }
  const nothing = (key, tone, text) => div('nothing', box(key, tone, 22) + b(text))
  const rows = [
    gaps ? line(flex(box('clock-3', 'peach'), copy('지난주 출퇴근 누락', '근태 · 12월 7일 ~ 13일')), '3명', 'shift-gaps') : '',
    late ? line(flex(box('clock-3', 'peach'), copy('어제 퇴근 시각 입력', '근태 · 12월 14일 09:00 출근')), '', 'correct-request') : '',
    work('체험 안내 문구 교정', tag('3일 지남', 'pink')),
    work('확인 메일 제목 수정', '오늘까지'),
    ...(many ? [work('신청 흐름 점검', '오늘까지'), work('체험 화면 캡처', '오늘까지')] : []),
    paper('디자인 자료 구입 요청', '박솔 · 320,000원', '2일 전 요청'),
    many ? '' : paper('휴가 신청 · 연차 1일', '이윤서 · 12월 22일', '어제 요청'),
    reviewing ? line(flex(box('clock-3', 'peach'), copy('근태 정정 요청', '근태 · 이윤서 · 12월 14일')), '오늘 요청', 'shift-review') : '',
    extra ? line(flex(box('clock-3', 'peach'), copy('연장근무 신청', '근태 · 이윤서 · 12월 14일')), '오늘 요청', 'overtime-review') : '',
  ]
  const bar = (width, from, text, to) =>
    div('meter', `<i><em style="width:${width}%"></em></i>` + div('ends', small(from) + b(text) + small(to)))
  const punch = div(
    'card punch',
    flex(
      box('clock-3', 'lilac', 22),
      div(
        'copy',
        b(
          (on ? '09:00 출근' : '오늘의 근무') +
            (away ? '' : tag(on ? '근무 중' : done ? '퇴근 완료' : '출근 전', on ? 'mint' : 'gray')),
        ),
      ),
    ) +
      (done
        ? bar(100, '08:58', '8시간 7분 근무', '18:05')
        : bar(on ? 33.3 : 0, '09:00', on ? '퇴근까지 6시간' : away ? '오늘은 휴가예요' : blocked ? '시작 시각 5분 지남' : '시작까지 8분', '18:00')) +
      (done || auto || away ? '' : on ? main('퇴근하기', 'today-done', 'log-out') : main('출근하기', 'today-on', 'log-in')) +
      (blocked ? outsideNote(on) : ''),
  )
  const todo = empty
    ? card(head('할 일'), nothing('square-check', 'lilac', '할 일이 없어요'))
    : card(head('할 일', many ? 12 : late || reviewing || extra || gaps ? 5 : 4), div('', rows.join('')), many ? btn('7건 더 보기', null, 'chevron-down') : '')
  const events = empty
    ? card(head('오늘 일정', 0, all), nothing('calendar-days', 'lilac', '오늘 일정이 없어요'))
    : card(
        head('오늘 일정', 2, all),
        div('', event('주간 전체 회의', '10:00 ~ 11:00 · 3층 회의실', on || done) + event('팀 정기 회의', '14:00 ~ 15:00 · 제품팀', done)),
      )
  const letter = (name, from, at) => line(copy(name, from), at, 'mail-read')
  const mails = card(
    head('새 메일', 7, btn('전체 보기', 'mail', 'arrow-right', 'link')),
    div('', letter('체험 신청 안내문 최종본', '서지안', '09:40') + letter('1월 행사 장소 후보', '박솔', '08:55') + letter('연말 휴무 안내', '한지우', '어제')),
  )
  const side = id === 'today' ? div('daycol', events + mails) : events
  return desk('today', div('stack home', header('홈', '', '12월 15일 화요일') + punch + div('wide', todo + side))) + `<style>${TODAY_CSS}</style>`
}
const extra = (time) => ` <b style="color:#a45214;font-size:inherit">+${time}</b>`
const overtimeForm = (day, times, until = '20:10', refused = '') =>
  stack(
    div('panel', copy(day, '근무 ' + times) + small('예정 09:00 ~ 18:00')),
    refused ? div('panel', copy('반려 사유', refused)) : '',
    two(sel('시작', '18:00'), sel('종료', until)),
    inp('사유', '배포 전 점검', 'area'),
    small('서지안 조직장이 승인하면 연장근무로 기록돼요.'),
  )
function attendance(id = 'attendance') {
  const changing = id === 'leave-changing',
    booked = changing || id === 'leave-booked',
    leave = booked || id === 'leave',
    on = id === 'on-duty' || id === 'on-duty-blocked',
    blocked = id === 'attendance-blocked' || id === 'on-duty-blocked',
    waiting = id === 'attendance-waiting',
    over = id === 'attendance-late' || id === 'attendance-late-waiting',
    done = id === 'attendance-done' || id === 'attendance-auto' || over,
    missed = id === 'attendance-missed',
    marks = id === 'attendance-marks',
    auto = id === 'attendance-auto',
    absent = id === 'attendance-absent',
    away = id === 'attendance-leave'
  const timeBox = card(
    row(title('clock-3', '오늘의 근무'), away ? '' : absent ? tag('출근 누락', 'peach') : tag(on ? '근무 중' : waiting ? '승인 대기' : done ? '퇴근 완료' : '출근 전', on ? 'mint' : waiting ? 'peach' : 'gray')),
    div(
      'clockface ' + (on ? 'mint' : 'lilac'),
      b('12월 15일 화요일') +
        '<h1>' +
        (on ? '12:00:00' : over ? '20:12:00' : done || absent ? '18:30:00' : '08:52:00') +
        '</h1>' +
        (on || waiting ? div('', on ? '09:00 출근 · 3시간 경과' : '08:52 출근 요청') : ''),
    ),
    done
      ? facts([
          ['출근', '12월 15일 08:58'],
          ['퇴근', over ? '12월 15일 20:10' : auto ? '12월 15일 18:00' : '12월 15일 18:05'],
          ...(id === 'attendance-late-waiting' ? [['연장근무', flex(`<span style="color:#9d4d0f">+2시간 10분</span>`, tag('승인 대기', 'peach'))]] : []),
        ])
      : note(away ? '오늘은 휴가예요' : '09:00 ~ 18:00 · 휴게 12:00 ~ 13:00', 'gray', 'calendar-days'),
    absent ? main('정정 요청', 'correct-missed') : '',
    auto || absent || away
      ? btn('연장근무 신청', 'overtime-day')
      : id === 'attendance-late'
      ? two(btn('연장근무 신청', 'overtime-request'), btn('추가 근무 기록', 'attendance'))
      : done
      ? btn('추가 근무 기록', 'attendance')
      : main(
          on || waiting ? '퇴근하기' : '출근하기',
          on ? 'attendance-done' : waiting ? null : 'on-duty',
          on || waiting ? 'log-out' : 'log-in',
        ),
    blocked ? '<style>.blocked{display:flex;align-items:center;gap:10px;min-height:46px;padding:5px 15px;border-radius:14px;background:#fff0dd;color:#9d4d0f;font-size:14px;font-weight:600}</style>' + outsideNote(on) : '',
  )
  const records = card(
    between(b('근무 기록'), flex(ic('chevron-left'), '2026년 12월', ic('chevron-right'))),
    div(
      '',
      (marks ? [14, 11, 10, 9, 8, 7] : auto || absent ? [15, 14, 12, 11, 10] : [14, 11, 10, 9])
        .map((d, j) =>
{
          if (marks) {
            const [badge, times, open] = [
              ['', '09:00 ~ 20:10', 'overtime-past'],
              [tag('승인 대기', 'peach'), '09:01 ~ 20:10' + extra('2시간 10분'), 'overtime-waiting'],
              [tag('반려', 'pink'), '09:02 ~ 19:32' + extra('1시간 30분'), 'overtime-again'],
              ['', '09:00 ~ 19:00' + extra('1시간'), 'correct-request'],
              [tag('조퇴', 'peach'), '09:01 ~ 16:20', 'correct-request'],
              ['', '09:03 ~ 14:00 · 오후 반차', 'correct-request'],
            ][j]
            return go(
              open,
              flex(box('clock-3', 'gray'), copy('12월 ' + d + '일 ' + '월금목수화월'[j] + '요일', times)) +
                flex(badge, i('chevron-right', 16)),
              'listrow',
            )
          }
          if (auto || absent) {
            const [badge, times, open] = [
              absent ? [tag('출근 누락', 'peach'), '출근 기록 없음', 'correct-missed'] : ['', '08:58 ~ 18:00', 'correct-auto'],
              ['', '08:59 ~ 18:00' + extra('2시간'), 'correct-auto'],
              ['', '10:00 ~ 14:00' + extra('4시간'), 'correct-request'],
              [tag('지각', 'peach'), '09:24 ~ 18:00', 'correct-auto'],
              [tag('지각', 'peach') + tag('조퇴', 'peach'), '09:16 ~ 16:20', 'correct-request'],
            ][j]
            return go(
              open,
              flex(box('clock-3', 'gray'), copy('12월 ' + d + '일 ' + '화월토금목'[j] + '요일', times)) +
                flex(badge, i('chevron-right', 16)),
              'listrow',
            )
          }
          const mark = !missed ? '' : j === 0 ? tag('퇴근 누락', 'peach') : j === 2 ? tag('출근 누락', 'peach') : ''
          const note = mark ? (j ? '출근 기록 없음' : '09:00 출근') : '09:0' + j + ' ~ 18:0' + j
          return go(
            mark && !j ? 'correct-missed' : 'correct-request',
            flex(box('clock-3', 'gray'), copy('12월 ' + d + '일 ' + ['월', '금', '목', '수'][j] + '요일', note)) +
              flex(mark, i('chevron-right', 16)),
            'listrow',
          )
        })
        .join(''),
    ),
  )
  const mine = card(
    between(b('내 정정 요청'), tag('검토 대기', 'peach')),
    two(
      div('panel', copy('12월 15일 출근 기록 없음', '08:52에 회사 밖이라 막힘')),
      div('panel mint', copy('정정 요청', '08:52 출근')),
    ),
    small('사무실 와이파이가 끊겨 휴대폰 데이터로 접속했어요.'),
  )
  const balance = card(
    title('calendar-check', '휴가 잔여량', 'mint'),
    two(
      div('balance lilac', b('연차') + (booked ? '<h2>14일</h2>' + div('', '부여 15일 · 사용 1일') : '<h2>15일</h2>' + div('', '부여 15일 · 사용 0일'))),
      div('balance lilac', b('보상 휴가') + '<h2>4시간</h2>' + div('', '부여 4시간 · 사용 0일')),
    ),
    small('2026년 1월 1일 ~ 12월 31일 · 1일 8시간 기준'),
  )
  const leaveRow = (when, state, tone, to) =>
    go(to, flex(box('calendar-days', tone), copy('연차', when)) + flex(tag(state, tone), i('chevron-right', 16)), 'listrow')
  const leaves = id === 'leave-booked'
    ? leaveRow('12월 29일', '승인 완료', 'mint', 'leave-detail')
    : changing
    ? div(
        '',
        leaveRow('12월 30일', '결재 중', 'blue', null) + leaveRow('12월 29일', '변경 요청 중', 'peach', null),
      )
    : div('center', box('calendar-days') + b('신청한 휴가가 없어요'))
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
      leaves,
    ),
  )
  return desk(
    'attendance',
    header('근태', (leave ? main : btn)('휴가 신청', 'request', 'plus')) +
      tabs(
        [
          ['attendance', '내 근무', 'clock-3'],
          ['leave', '내 휴가', 'calendar-days'],
        ],
        leave ? 'leave' : 'attendance',
      ) +
      (leave ? leavePanel : two(timeBox, waiting ? stack(records, mine) : records)),
  )
}
// 남은 휴가를 보여 주는 자리는 leaveKind 한 곳에서만 정한다.
const leaveKind = (name, left, open) =>
  (open
    ? '<style>.modal{overflow:visible!important}.modal .cap{border-radius:28px 28px 0 0}</style>'
    : '<style>.pk-field>.field .input>svg{transform:none!important}</style>') +
  go(
    open ? 'request' : 'request-types',
    pickField(
      left ? counted('휴가 종류', left) : '휴가 종류',
      name,
      open
        ? div(
            'pk-box pk-float',
            ['연차', '보상 휴가', '병가', '경조 휴가', '예비군 훈련']
              .map((one) => pickRow(one, '', one === name, one === '병가' ? 'request-evidence' : 'request'))
              .join(''),
          )
        : '',
    ),
  )
function leaveChange() {
  return modal(
    attendance('leave-booked'),
    'leave',
    '휴가 날짜 변경',
    stack(
      div('panel', facts([['기존 휴가', '12월 29일 · 연차 1일']])),
      two(date('시작일', '2026. 12. 30.'), date('마지막 날', '2026. 12. 30.')),
      inp('변경 사유', '고객 회의 일정 변경'),
      sel(counted('결재자', 1), '이윤서'),
      small('승인 전까지 기존 휴가가 유지돼요.'),
    ),
    footer('leave', '변경 요청', 'leave-changing'),
  )
}
function leaveRequest(id) {
  const half = id === 'request-half'
  const evidence = id === 'request-evidence'
  const hour = id === 'request-hour'
  const units = segment(
    '신청 단위',
    [
      ['하루', 'request'],
      ['반차', 'request-half'],
      ['반반차'],
      ['시간', 'request-hour'],
    ],
    half ? '반차' : hour ? '시간' : '하루',
  )
  return modal(
    attendance('leave'),
    'leave',
    '휴가 신청',
    stack(
      // 고를 휴가 종류가 하나뿐인 회사의 화면.
      hour
        ? div('panel', facts([['휴가 종류', '연차'], ['남은 연차', '15일']]))
        : leaveKind(evidence ? '병가' : '연차', evidence ? '' : '15일 남음', id === 'request-types'),
      units,
      half
        ? date('날짜', '2026. 12. 29.') +
            segment(
              '시간',
              [['오전 09:00 ~ 14:00'], ['오후 14:00 ~ 18:00']],
              '오후 14:00 ~ 18:00',
            )
        : hour
          ? date('날짜', '2026. 12. 29.') + `<div class="two" style="grid-template-columns:1fr 1fr">${sel('시작 시간', '14:00')}${sel('종료 시간', '16:00')}</div>`
          : two(date('시작일', '2026. 12. 29.'), date('마지막 날', '2026. 12. 29.')),
      evidence
        ? ''
        : div(
            'panel',
            facts([
              ['차감', half ? '4시간' : hour ? '2시간' : '1일'],
              ['승인 후 남는 연차', half ? '14일 4시간' : hour ? '14일 6시간' : '14일'],
            ]),
          ),
      inp('신청 사유 (선택)', evidence ? '' : '개인 일정'),
      evidence ? div('field', '<strong>증빙 파일</strong>' + fileAttachment('진료확인서.pdf')) : '',
      sel(counted('결재자', 1), '이윤서'),
    ),
    footer('leave', '결재 요청', 'sent'),
  )
}
const worklogStyles = `<style>
.wl-find{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.wl-find>.tabs{margin:0 auto 0 0}
.wl-find>.search{flex:0 1 200px}
.wl{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.wl :is(th,td){height:52px;padding:6px 10px;border-bottom:1px solid var(--stroke);text-align:right;white-space:nowrap;font-weight:500}
.wl thead th{height:38px;color:var(--muted);font-size:13px}
.wl :is(th,td):first-child,.wl.days :is(th,td):is(:nth-child(2),:last-child){text-align:left}
.wl .sum>*{font-weight:700}
.wl tr:last-child>*{border-bottom:0}
@media(max-width:700px){
.wl-find>.tabs{flex:1 0 100%}.wl-find>.tabs>*{flex:1}.wl-find>.search{flex:1 1 0;min-width:0}
.wl thead{display:none}
.wl tr{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:12px 0;border-bottom:1px solid var(--stroke)}
.wl :is(th,td){height:auto;padding:0;border:0}
.wl tbody th{flex:1 0 100%}.wl.days tbody th{flex:0 0 auto}
.wl td.none{display:none}
.wl td[data-label]::before{content:attr(data-label) " ";color:var(--muted)}
.wl.days td:last-child{margin-left:auto}
}
</style>`
function worklog(id) {
  const byDay = id === 'worklog-days'
  const cell = (label, value) => `<td${label ? ` data-label="${label}"` : ''}${value ? '' : ' class="none"'}>${value || '-'}</td>`
  const lines = (names, sum, rows) =>
    `<table class="wl${byDay ? ' days' : ''}"><thead><tr>${names.map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead><tbody><tr class="sum">${sum}</tr>${rows.join('')}</tbody></table>`
  const columns = ['근무 시간', '연장근무', '지각', '조퇴', '결근', '휴가']
  const people = [
    ['가온', '제품팀', 'mint', '154시간 2분', '3시간', '1회', '1회', '', '1일'],
    ['나래', '제품팀', 'blue', '154시간 2분', '3시간', '1회', '1회', '', '1일'],
    ['다솜', '디자인팀', 'peach', '146시간 42분', '3시간', '1회', '', '1회', '1일'],
    ['라온', '디자인팀', 'pink', '146시간 24분', '3시간', '2회', '', '1회', '1일'],
    ['마루', '제품팀', 'lilac', '146시간 2분', '3시간', '1회', '1회', '1회', '1일'],
  ]
  const days = [
    ['1월 29일', '가온', '09:00', '18:00', '8시간', '', ''],
    ['1월 29일', '나래', '09:18', '18:00', '7시간 42분', '', tag('지각', 'peach')],
    ['1월 29일', '다솜', '', '', '', '', tag('결근', 'gray')],
    ['1월 29일', '마루', '09:00', '19:30', '9시간 30분', '1시간 30분', ''],
    ['1월 28일', '가온', '09:00', '17:20', '7시간 20분', '', tag('조퇴', 'peach')],
    ['1월 28일', '다솜', '', '', '', '', tag('휴가', 'gray')],
  ]
  return (
    worklogStyles +
    card(
      div(
        'wl-find',
        tabs(
          [
            ['worklog', '사람별'],
            ['worklog-days', '날짜별'],
          ],
          id,
        ) +
          filterSelect('이번 달') +
          div('pc', flex(filterSelect('모든 조직'), filterSelect('모든 상태'))) +
          search('이름 검색') +
          filterIcon(),
      ),
      byDay
        ? lines(
            ['날짜', '이름', '출근', '퇴근', '근무 시간', '연장근무', '상태'],
            `<th scope="row">합계</th>${cell()}${cell()}${cell()}${cell('근무 시간', '747시간 12분')}${cell('연장근무', '15시간')}${cell()}`.replaceAll('>-<', '><'),
            days.map(
              ([date, name, from, until, worked, over, mark]) =>
                `<tr><th scope="row">${date}</th><td>${name}</td>${cell('출근', from)}${cell('퇴근', until)}${cell('근무 시간', worked)}${cell('연장근무', over)}<td>${mark}</td></tr>`,
            ),
          )
        : lines(
            ['이름', ...columns],
            `<th scope="row">합계 ${tag('5명')}</th>` +
              ['747시간 12분', '15시간', '6회', '3회', '3회', '5일'].map((value, j) => cell(columns[j], value)).join(''),
            people.map(
              ([name, team, color, ...values]) =>
                `<tr><th scope="row">${go('worklog-days', person(name, team, color))}</th>${values.map((value, j) => cell(columns[j], value)).join('')}</tr>`,
            ),
          ),
    )
  )
}
function hr(id, empty = false) {
  const who = empty ? person('한가람', '제품팀 · 팀원', 'blue') : person('김하늘', '제품팀 · 대표')
  const list = card(
    title('users-round', '구성원'),
    search('이름 또는 조직 검색'),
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
  const missing = (name, text) =>
    stack(row(b(name), btn('정보 등록', 'register', 'plus')), div('center', box('users-round') + b(text)))
  const mainHr = empty
    ? id === 'hr'
      ? missing('재직 정보', '인사 정보가 없어요')
      : missing('계약 문서', '계약을 등록하려면 인사 정보가 필요해요')
    : id === 'hr'
      ? stack(
          row(b('재직 정보'), pen()),
          facts([
            ['입사일', '2025년 3월 4일'],
            ['고용 형태', '정규직'],
            ['소속 조직', '제품팀'],
            ['직책', '대표'],
            ['근무지', '서울 본사'],
          ]),
        )
      : id === 'contracts'
        ? stack(
            small('열람과 내려받기는 기록돼요.'),
            row(small('최신 등록본'), pen('contract-edit')),
            shortcut(
              'file-text',
              '근로계약서',
              '2025년 3월 4일 ~ 기간 제한 없음',
              null,
              'blue',
              tag('파일 대기', 'peach'),
            ),
            fileAttachment(),
            btn('계약 등록', null, 'plus'),
          )
        : stack(
            sel('휴가 종류와 사용 기간', '연차 · 2026년 1월 1일 ~ 2026년 12월 31일'),
            div('balance lilac', b('남은 연차') + '<h2>15일</h2>'),
            facts([
              ['부여', '15일'],
              ['사용', '0일'],
              ['조정', '0일'],
              ['이월', '0일'],
            ]),
          )
  const missed = id === 'correction-blocked'
  const corrections = card(
    `<style>.fix-find{display:flex;align-items:center;gap:8px}.fix-find .search{width:200px;min-width:0}@media(max-width:700px){.fix-find{width:100%}.fix-find .search{flex:1;width:auto}}</style>` +
      row(
        flex(b('정정 요청'), tag('1건')),
        div('fix-find', search('이름 검색') + div('pc', filterSelect(tag('검토 대기', 'peach'))) + filterIcon()),
      ),
    person('이윤서', missed ? '제품팀 · 12월 15일 화요일' : '제품팀 · 12월 14일 월요일', 'blue'),
    two(
      div('panel', missed ? copy('12월 15일 출근 기록 없음', '08:52에 회사 밖이라 막힘') : copy('기존 기록', '09:00 ~ 18:00')),
      div('panel mint', copy('정정 요청', missed ? '08:52 출근' : '09:00 ~ 18:30')),
    ),
    inp('정정 사유', missed ? '사무실 와이파이가 끊겨 휴대폰 데이터로 접속했어요.' : '고객사 회의 종료 시간이 연장되었어요.'),
    inp('처리 의견 (선택)', ''),
    flex(btn('반려', 'correction'), main('승인', 'hr')),
  )
  const reviewing = missed || id === 'correction'
  return adm(
    header('인사 관리') +
      tabs(
        [
          ['hr', '구성원'],
          ['worklog', '근무 조회'],
          ['correction', '근태 정정'],
        ],
        reviewing ? 'correction' : id.startsWith('worklog') ? 'worklog' : 'hr',
      ) +
      (reviewing
        ? corrections
        : id.startsWith('worklog')
          ? worklog(id)
          : div('split hrgrid', list + card(empty ? row(who, tag('인사 정보 미등록', 'peach')) : who, tabsHr, mainHr))),
    'hr',
  )
}
icons['mail']='<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/><rect x="2" y="4" width="20" height="16" rx="2"/>'
icons['mail-check'] =
  '<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/><path d="m16 19 2 2 4-4"/>'
function accountField(returning, value = '', error = '') {
  const domain = returning && !value.includes('@') ? '@sand.mingle.test' : ''
  return inp(
    '아이디',
    value || (domain ? '아이디 입력' : '예) yun@sand.mingle.test'),
    error ? 'error' : value ? '' : 'hint',
    error,
    domain,
  )
}
const passwordStyles = `<style>
.delivery{text-align:center;display:grid;gap:7px}
.delivery b{font-size:17px;color:var(--deep);letter-spacing:0}
.delivery .muted,.entrycard .stack>small,.entrycard .stack>.muted{text-wrap:balance}
.pending{color:var(--muted)}
.mailbg{background:var(--surface)}
.letter{width:min(100%,540px);border:1px solid var(--stroke);border-radius:19px;box-shadow:var(--shadow)}
.mailfoot{border-top:1px solid #eceef5;padding-top:17px}
</style>`
function passwordLink(id) {
  const info = note('garam@sand.mingle.test', 'lilac', 'user-round')
  const user = 'garam@sand.mingle.test'
  const back = btn('로그인으로 돌아가기', 'login', 'arrow-left', 'link')
  function show(title, icon, content, foot = '', tone = 'lilac') {
    return div(
      'entry',
      div('entrycard', div('center', logo + box(icon, tone, 22) + '<h2>' + title + '</h2>') + content + foot),
    )
  }
  if (id === 'ask' || id === 'remembered' || id === 'bad') {
    return show(
      '비밀번호 찾기',
      'key-round',
      stack(
        muted('등록된 개인 이메일로 재설정 링크를 보내드려요.'),
        accountField(
          id === 'remembered',
          id === 'bad' ? 'garam' : '',
          id === 'bad' ? '회사 도메인까지 입력해 주세요.' : '',
        ),
        main('링크 보내기', 'reset-sent'),
      ),
      btn('로그인으로 돌아가기', id === 'remembered' ? 'login-return' : 'login', 'arrow-left', 'link'),
    )
  } else if (id === 'reset-sent' || id === 'resent' || id === 'ready') {
    return show(
      '메일을 확인해 주세요',
      'mail-check',
      stack(
        muted('등록된 개인 이메일이 있으면 재설정 링크가 도착해요. 30분 안에 열어 주세요.'),
        id === 'ready'
          ? btn('다시 보내기', 'resent', 'refresh-cw')
          : btn(
              '다시 보내기 (' + (id === 'resent' ? '60' : '59') + '초)',
              null,
              'refresh-cw',
              'soft pending',
            ),
      ),
      back,
      'mint',
    )
  } else if (id === 'invite' || id === 'email') {
    const first = id === 'invite'
    return div(
      'entry mailbg',
      div(
        'entrycard letter',
        div('mailhead', logo) +
          stack(
            '<h2>' + (first ? '계정 생성이 완료되었어요.' : '비밀번호 재설정 안내') + '</h2>',
            first
              ? '한가람님, 모래상자에서 사용할 비밀번호를 설정해 주세요.'
              : '한가람님, 아래 버튼을 눌러 새 비밀번호를 설정해 주세요.',
            div(
              'panel',
              facts([
                ['아이디', user],
                ['유효 기간', first ? '발송 후 72시간' : '발송 후 30분'],
              ]),
            ),
            main(first ? '설정 완료' : '재설정 완료', first ? 'first' : 'reset'),
          ) +
          div(
            'mailfoot',
            small(
              first
                ? '이 메일을 잘못 받으셨다면 링크를 열지 말고 삭제해 주세요.'
                : '직접 요청하지 않았다면 이 메일을 무시해 주세요. 기존 비밀번호는 그대로 유지돼요.',
            ),
          ),
      ),
    )
  } else if (id === 'first' || id === 'reset' || id === 'mismatch') {
    const first = id === 'first'
    return show(
      first ? '최초 비밀번호 설정' : '비밀번호 재설정',
      'key-round',
      stack(
        info,
        id === 'mismatch'
          ? password('새 비밀번호')
          : inp('새 비밀번호', '새 비밀번호 입력', 'pass hint'),
        id === 'mismatch'
          ? inp('새 비밀번호 확인', '••••••••••', 'error', '새 비밀번호가 서로 달라요.')
          : inp('새 비밀번호 확인', '새 비밀번호 다시 입력', 'pass hint'),
        first ? '' : small('비밀번호를 변경하면 모든 기기에서 로그아웃돼요.'),
        main(first ? '설정 완료' : '재설정 완료', first ? 'created-password' : 'done'),
      ),
      '',
      'mint',
    )
  } else if (id === 'expire' || id === 'expired-invite') {
    const first = id === 'expired-invite'
    return show(
      '링크가 만료됐어요',
      'clock-3',
      stack(
        muted(
          first
            ? '관리자에게 비밀번호 설정 메일을 다시 요청해 주세요.'
            : '비밀번호 찾기에서 새 링크를 받아 주세요.',
        ),
        first ? main('로그인으로 돌아가기', 'login', 'arrow-left') : main('새 링크 요청', 'ask'),
      ),
      first ? '' : back,
      'peach',
    )
  } else if (id === 'done' || id === 'created-password') {
    const first = id === 'created-password'
    return show(
      first ? '비밀번호를 설정했어요' : '비밀번호를 재설정했어요',
      'circle-check',
      stack(
        muted(
          first
            ? '아이디와 새 비밀번호로 로그인해 주세요.'
            : '모든 기기에서 로그아웃됐어요.<br>새 비밀번호로 다시 로그인해 주세요.',
        ),
        main('로그인', 'login'),
      ),
      '',
      'mint',
    )
  }
}

// 앱 전용 화면: 여는 중·연결 안내 카드와 새 버전 토스트(공통 기본 토스트의 정적 표현).
icons['wifi'] =
  '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>'
icons['wifi-off'] =
  '<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>'
const APP_UPDATE_CSS = `.shell{ position: relative;} .apptoast{ position: absolute; z-index: 3; height: 50px; padding: 0 10px 0 14px; border-radius: 12px; background: #222540; color: #fff; font-size: 14px; font-weight: 550; box-shadow: 0 14px 40px #2221472b;} .apptoast > .flex{ gap: 10px; height: 100%;} .apptoast span{ flex: 1; white-space: nowrap;} .apptoast b{ display: block; padding: 5px 9px; border-radius: 8px; background: #ffffff1a; color: #c9c2ee; font-size: 13.5px; font-weight: 750;} .apptoast.at-pc{ left: calc(50% + 47px); bottom: 28px; transform: translateX(-50%);} .apptoast.at-phone{ left: 16px; right: 16px; bottom: 100px;}`
function appScreen(id) {
  if (id === 'app-loading') return div('entry', div('entrycard', div('center', logo + muted('불러오는 중…')))) + '<style>.entrycard .muted{margin-top:4px;font-size:14px;font-weight:400;color:#5d6485}</style>'
  if (id === 'app-offline')
    return div(
      'entry',
      div('entrycard', div('center', logo + box('wifi-off', 'peach', 22) + '<h2>인터넷에 연결되지 않았어요</h2>') + main('다시 시도', 'today')),
    )
  if (id === 'app-error')
    return (
      div(
        'entry',
        div(
          'entrycard',
          div('center', logo + box('circle-alert', 'peach', 22) + '<h2>밍글에 연결하지 못했어요</h2>' + muted('잠시 후 다시 시도해 주세요.')) +
            main('다시 시도', 'today'),
        ),
      ) + '<style>.entrycard .muted{margin-top:-6px;font-size:14px;font-weight:400;color:#5d6485}</style>'
    )
  const toast = flex(i('info', 18), '<span>새 버전이 있어요.</span>', go('app-offline', b('업데이트')), i('x', 16))
  return attendance().replace(/<\/div>$/, div('pc apptoast at-pc', toast) + div('phone apptoast at-phone', toast) + '</div>') + `<style>${APP_UPDATE_CSS}</style>`
}

const OPERATOR_CSS = '<style>.cd{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}.cd div{display:grid;place-items:center;height:52px;border:1px solid #dfe2ee;border-radius:10px;font-size:21px;font-weight:700}.cd .now{border:2px solid var(--violet)}.cq{display:block;margin:auto}.cc{display:grid;grid-template-columns:1fr 1fr;gap:12px 20px;padding:16px;border-radius:10px;background:#f0edff;text-align:center;font:600 15px ui-monospace,monospace}.ct{display:grid;grid-template-columns:1fr 1fr;gap:8px}@media(max-width:700px){.ct{grid-template-columns:minmax(0,1fr);gap:14px}}.entrycard .stack>.muted{text-align:center;text-wrap:balance}</style>'
const codeCells = (typed) => div('cd', [...typed.padEnd(6)].map((c, at) => div(at === typed.length ? 'now' : '', c)).join(''))
// 모양만 보여 주는 예시 QR이다. 읽히지 않는다.
function sampleQr() {
  const corner = (x, y) => (x < 7 && y < 7) || (x > 17 && y < 7) || (x < 7 && y > 17)
  let seed = 7
  let dots = ''
  for (let at = 0; at < 625; at++) {
    const [x, y] = [at % 25, Math.floor(at / 25)]
    seed = (seed * 73 + 41) % 997
    if (!corner(x, y) && seed % 2) dots += `<path d="M${x} ${y}h1v1h-1z"/>`
  }
  for (const [x, y] of [[0, 0], [18, 0], [0, 18]])
    dots += `<path fill-rule="evenodd" d="M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z"/>`
  return `<svg class="cq" viewBox="-1 -1 27 27" width="172" height="172" fill="#222540">${dots}</svg>`
}
function operatorSignIn(id) {
  const back = btn('로그인으로 돌아가기', 'login', 'arrow-left', 'link')
  const show = (icon, content, foot = '') =>
    div('entry', div('entrycard', div('center', logo + box(icon, 'lilac', 22) + '<h2>' + pages[id].name + '</h2>') + stack(content) + foot)) + OPERATOR_CSS
  if (id === 'operator-otp')
    return show('smartphone', '<b>인증 앱의 6자리 숫자</b>' + codeCells('4829') + main('확인', 'ops'), btn('기기 분실', 'operator-recovery', '', 'link') + back)
  if (id === 'operator-enroll')
    return show('smartphone', muted('인증 앱으로 스캔한 뒤 6자리 숫자를 입력해 주세요.') + sampleQr() + codeCells('') + main('등록', 'operator-codes'), btn('설정 키 직접 입력', 'operator-enroll', '', 'link') + back)
  if (id === 'operator-codes') {
    const codes = ['7KQ2-M5XD', 'B4TN-6IHF', 'R3WC-3JLE', 'P5ZG-V2SA', 'QHMD-K7QT', 'C3XF-4NBR', 'L6JA-W4PE', 'T2VS-5GKH']
    return show('key-round', muted('기기를 잃어버렸을 때 한 번씩 쓸 수 있어요.') + div('cc', codes.map((x) => `<span>${x}</span>`).join('')) + div('ct', btn('내려받기', id, 'download') + btn('복사', id, 'copy')) + main('저장했어요', 'ops'))
  }
  return show('key-round', inp('복구 코드', '7KQ2-M5XD') + main('확인하고 재등록', 'operator-enroll') + muted('복구 코드도 없으면 서버 관리자에게 초기화를 요청해 주세요.'), back)
}

function people(id) {
  if (id.startsWith('operator-')) return operatorSignIn(id)
  if (id.startsWith('app-')) return appScreen(id)
  const link = passwordLink(id)
  if (link) return link + passwordStyles
  if (['login', 'login-return'].includes(id)) return entry(id) +
    '<style>.entrycard .between>.link{padding-inline:4px}.entrycard .stack>.between{flex-wrap:wrap}</style>'
  if (['landing', 'first-login', 'expired', 'member-changed', 'no-access', 'loading'].includes(id)) return entry(id)
  if (id.startsWith('alerts-')) return notificationSettings(id)
  if (['ops-settings', 'settings', 'settings-menu', 'settings-work', 'alerts', 'password', 'account', 'recovery-email', 'recovery-code'].includes(id))
    return preferences(id)
  if ([...approvalTabs, ...memberTabs].some(([k]) => k === id)) return approvals(id)
  if (id === 'approvals-picking') return approvals('approvals', 0)
  if (id === 'approvals-picked') return approvals('approvals', 2)
  if (id === 'approvals-confirm') return approvalsConfirm()
  if (id === 'approvals-reject') return approvalsReject()
  if (id === 'approvals-refused') return approvalsRefused()
  if (id === 'delegation') return delegationList()
  if (id === 'today' || id.startsWith('today-')) return today(id)
  if (['attendance', 'on-duty', 'on-duty-blocked', 'attendance-done', 'attendance-late', 'attendance-late-waiting', 'attendance-marks', 'leave', 'leave-changing', 'attendance-blocked', 'attendance-waiting', 'attendance-missed', 'attendance-auto', 'attendance-absent', 'attendance-leave'].includes(id)) return attendance(id)
  if (['hr', 'contracts', 'ledger', 'worklog', 'worklog-days', 'correction', 'correction-blocked'].includes(id)) return hr(id)
  if (id === 'hr-empty') return hr('hr', true)
  if (id === 'contracts-empty') return hr('contracts', true)
  switch (id) {
    case 'compose':
      return modal(
        approvals(),
        'approvals',
        '새 기안',
        stack(
          flex(box('file-text', 'lilac', 15), b('일반 기안')),
          inp('문서 제목', '연말 워크숍 진행 요청'),
          inp('금액 (선택)', '450,000원'),
          inp('내용', '팀 워크숍을 위한 공간 대관비와 준비물 구입비를 요청합니다.', 'area'),
        ),
        footer('sent', '다음', 'route', '임시 저장'),
        flow(draftSteps, 1),
      )
    case 'route':
    case 'route-pick': {
      const open = id === 'route-pick'
      const label = counted('결재자', 2)
      return modal(
        approvals(),
        open ? 'route' : 'compose',
        '새 기안',
        stack(
          div('panel', copy('연말 워크숍 진행 요청', '김하늘 · 450,000원')),
          b('결재선'),
          open
            ? pickField(label, placeholder('결재자 추가'), pickList(pickPeople(['박솔', '정다은'], { order: true }) + btn('병렬 합의 추가', '', 'plus', 'link'), true))
            : go('route-pick', sel(label, placeholder('결재자 추가'))),
          routeLines('박솔', '정다은'),
          sel(counted('참조자 (선택)', 1), '이윤서'),
        ),
        footer('compose', '다음', 'route-review', '이전'),
        flow(draftSteps, 2),
      )
    }
    case 'route-review':
      return modal(
        approvals(),
        'route',
        '새 기안',
        stack(
          div('panel', copy('연말 워크숍 진행 요청', '김하늘 · 450,000원')),
          b('요청 전 확인'),
          div(
            'panel',
            facts([
              ['1단계', '박솔'],
              ['2단계', '정다은'],
              ['참조자', '이윤서'],
            ]),
          ),
          note('요청 후에는 본문과 결재선을 수정할 수 없어요. 첫 결재자가 처리하기 전까지 회수할 수 있어요.'),
        ),
        footer('route', '결재 요청', 'sent', '이전'),
        flow(draftSteps, 3),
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
              ['기간', '12월 22일'],
              ['차감 예정', '1일'],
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
        approvals(),
        'delegation',
        '위임 등록',
        stack(
          sel('대결자', '박솔'),
          sel('위임 범위', '전체 문서'),
          whenPair(['위임 시작', '2026. 12. 21.', '09:00'], ['위임 종료', '2026. 12. 24.', '09:00']),
          small('종료 시각 제외'),
        ),
        footer('delegation', '등록'),
      )
    case 'leave-change':
      return leaveChange()
    case 'leave-detail':
      return modal(
        attendance('leave-booked'),
        'leave',
        '휴가 신청',
        stack(
          row(flex(av('김하늘'), copy('김하늘', '휴가')), tag('승인 완료', 'mint')),
          div('panel', facts([['기간', '12월 29일'], ['차감', '1일'], ['사유', '개인 일정']])),
          b('결재 순서'),
          div('panel', row(copy('1단계 · 이윤서', '순차 결재'), tag('승인 완료', 'mint'))),
        ),
        footer(null, '날짜 변경', 'leave-change', '휴가 취소'),
      )
    case 'request':
    case 'request-types':
    case 'request-half':
    case 'request-hour':
    case 'request-evidence':
      return leaveRequest(id)
    case 'register':
      return modal(
        hr('hr', true),
        'hr-empty',
        '인사 정보 등록',
        stack(
          person('김하늘', '제품팀 · 대표'),
          sel('고용 형태', '정규직'),
          two(inp('직책', '대표'), inp('근무지', '서울 본사')),
        ),
        footer('hr-empty', '등록', 'hr'),
      )
    case 'contract-edit':
      return modal(
        hr('contracts'),
        'contracts',
        '계약 수정',
        stack(
          div('', '<b>김하늘</b> · 1001'),
          inp('계약 제목', '근로계약서'),
          two(date('시작일', '2025. 03. 04.'), inp('종료일 (선택)', '연도. 월. 일.', 'hint')),
          inp('등록 사유', '신규 입사', 'area'),
        ),
        footer('contracts', '저장', 'contracts'),
      )
    case 'correct-request':
      return modal(
        attendance(),
        'attendance',
        '근태 정정 요청',
        stack(
          div('panel', copy('12월 14일 월요일', '기존 기록 · 09:00 ~ 18:00')),
          two(sel('출근 시각', '09:00'), go('correct-time', sel('퇴근 시각', '18:30'))),
          inp('정정 사유', '회의 종료 시간 연장', 'area'),
          small('서지안 조직장이 승인하면 바뀌어요.'),
        ),
        footer('attendance', '정정 요청'),
      )
    case 'correct-auto':
      return modal(
        attendance('attendance-auto'),
        'attendance-auto',
        '근태 정정 요청',
        stack(
          div('panel', copy('12월 14일 월요일', '기존 기록 · 08:59 ~ 18:00') + small('퇴근 시각 자동 기록')),
          two(sel('출근 시각', '08:59'), sel('퇴근 시각', '18:00')),
          inp('정정 사유', '', 'area'),
          small('서지안 조직장이 승인하면 바뀌어요.'),
        ),
        footer('attendance-auto', '정정 요청'),
      )
    case 'overtime-day':
      return modal(
        attendance('attendance-auto'),
        'attendance-auto',
        '연장근무 신청',
        stack(
          inp('날짜', '2026년 12월 15일', 'date'),
          div('panel', small('근무 08:58 ~ 18:00')),
          two(sel('시작', '18:00'), sel('종료', '20:00')),
          inp('사유', '배포 전 점검', 'area'),
          small('서지안 조직장이 승인하면 연장근무로 기록돼요.'),
        ),
        footer('attendance-auto', '신청'),
      )
    case 'correct-time':
      return modal(
        attendance(),
        'attendance',
        '근태 정정 요청',
        stack(
          div('panel', copy('12월 14일 월요일', '기존 기록 · 09:00 ~ 18:00')),
          two(sel('출근 시각', '09:00'), timeField('퇴근 시각', '20:10', '20:00', 'correct-request')),
          inp('정정 사유', '회의 종료 시간 연장', 'area'),
          small('서지안 조직장이 승인하면 바뀌어요.'),
        ),
        footer('attendance', '정정 요청'),
      )
    case 'correct-missed':
      return modal(
        attendance('attendance-missed'),
        'attendance-missed',
        '근태 정정 요청',
        stack(
          div('panel', copy('12월 14일 월요일', '기존 기록 · 09:00 출근 · 퇴근 누락')),
          two(sel('출근 시각', '09:00'), sel('퇴근 시각', '18:00')),
          inp('정정 사유', '퇴근 버튼을 누르지 않고 퇴근', 'area'),
          small('서지안 조직장이 승인하면 바뀌어요.'),
        ),
        footer('attendance-missed', '정정 요청'),
      )
    case 'shift-review':
      return modal(
        today('today-review'),
        'today-review',
        '근태 정정 요청',
        stack(
          person('이윤서', '제품팀 · 12월 14일 월요일', 'blue'),
          two(
            div('panel', copy('기존 기록', '09:00 출근 · 퇴근 누락')),
            div('panel mint', copy('정정 요청', '09:00 ~ 18:00')),
          ),
          div('panel', copy('정정 사유', '퇴근 버튼을 누르지 않고 퇴근')),
          inp('처리 의견 (선택)', ''),
        ),
        footer('today', '승인', 'today', '반려'),
      )
    case 'overtime-review':
      return modal(
        today('today-overtime'),
        'today-overtime',
        '연장근무 신청',
        stack(
          person('이윤서', '제품팀 · 12월 14일 월요일', 'blue'),
          two(
            div('panel', copy('근무 기록', '09:00 ~ 20:10')),
            div('panel mint', copy('연장근무', '18:00 ~ 20:10 · 2시간 10분')),
          ),
          div('panel', copy('사유', '배포 전 점검')),
          inp('처리 의견 (선택)', ''),
        ),
        footer('today', '승인', 'today', '반려'),
      )
    case 'overtime-request':
      return modal(
        attendance('attendance-late'),
        'attendance-late',
        '연장근무 신청',
        overtimeForm('12월 15일 화요일', '08:58 ~ 20:10'),
        footer('attendance-late', '신청', 'attendance-late-waiting'),
      )
    case 'overtime-past':
      return modal(
        attendance('attendance-marks'),
        'attendance-marks',
        '근무 기록',
        stack(
          tabs(
            [
              ['correct-request', '시각 정정'],
              ['overtime-past', '연장근무 신청'],
            ],
            'overtime-past',
          ),
          overtimeForm('12월 14일 월요일', '09:00 ~ 20:10'),
        ),
        footer('attendance-marks', '신청'),
      )
    case 'overtime-waiting':
      return modal(
        attendance('attendance-marks'),
        'attendance-marks',
        '연장근무 신청',
        stack(
          between(b('12월 11일 금요일'), tag('승인 대기', 'peach')),
          facts([
            ['신청 시각', '18:00 ~ 20:10'],
            ['연장 시간', '2시간 10분'],
            ['사유', '배포 전 점검'],
            ['승인할 사람', '서지안 조직장'],
          ]),
        ),
      )
    case 'overtime-again':
      return modal(
        attendance('attendance-marks'),
        'attendance-marks',
        '근무 기록',
        stack(
          tabs(
            [
              ['correct-request', '시각 정정'],
              ['overtime-again', '연장근무 신청'],
            ],
            'overtime-again',
          ),
          overtimeForm('12월 10일 목요일', '09:02 ~ 19:32', '19:30', '저녁 식사 30분을 빼고 신청해 주세요.'),
        ),
        footer('attendance-marks', '신청'),
      )
    case 'shift-gaps':
      return modal(
        today('today-gaps'),
        'today-gaps',
        '지난주 출퇴근 누락',
        stack(
          between(b('12월 7일 ~ 13일'), tag('3명', 'gray')),
          div(
            '',
            [
              ['정다온', '디자인팀 · 12월 10일', '출근 누락', 'peach', 'shift-gap-start'],
              ['한가람', '제품팀 · 12월 9일', '퇴근 누락', 'peach', 'shift-gap-end'],
              ['이도윤', '제품팀 · 12월 8일', '퇴근 누락', 'peach', 'shift-gap-end'],
            ]
              .map(([name, day, kind, tone, to]) => shortcut('clock-3', name, day, to, tone, tag(kind, tone)))
              .join(''),
          ),
        ),
        footer('today-gaps', '정정 요청 알림 전송', 'today-gaps', '닫기'),
      )
    case 'shift-gap-end':
      return modal(
        today('today-gaps'),
        'shift-gaps',
        '퇴근 누락 처리',
        stack(
          person('한가람', '12월 9일 수요일 · 09:00 출근', 'blue'),
          sel('퇴근 시각', '18:00'),
          inp('사유', '퇴근 버튼을 누르지 않고 퇴근'),
        ),
        footer('shift-gaps', '저장'),
      )
    case 'shift-gap-start':
      return modal(
        today('today-gaps'),
        'shift-gaps',
        '출근 누락 처리',
        stack(
          person('정다온', '12월 10일 목요일', 'blue'),
          stack(
            ...['근무', '결근'].map((name, at) =>
              flex(`<span class="tick" style="border-radius:50%${at ? '' : ';border:5px solid var(--violet)'}"></span>`, name),
            ),
          ),
          two(sel('출근', '09:00'), sel('퇴근', '18:00')),
          inp('사유', '출근 버튼을 누르지 않고 근무'),
        ),
        footer('shift-gaps', '저장'),
      )
    case 'correct-start':
      return modal(
        attendance('on-duty'),
        'on-duty',
        '근태 정정 요청',
        stack(
          div('panel', copy('12월 15일 화요일', '기존 기록 · 09:00 출근 · 근무 중')),
          sel('출근 시각', '08:52'),
          inp('정정 사유', '출근을 늦게 눌렀어요.', 'area'),
          small('서지안 조직장이 승인하면 바뀌어요.'),
        ),
        footer('on-duty', '요청 완료'),
      )
  }
}

// 상자 밖의 줄도 푸시 상자의 안쪽 여백에 맞춘다.
const ALERT_CSS = (() => {
  const inset = (px) => `.alert-line,.alert-form>.between,.alert-options>.between,.alert-options>.stack{padding-inline:${px}px}.alert-options .alert-line>.between{padding-inline:0}`
  return `<style>${inset(15)}@media(max-width:700px){${inset(13)}}</style>`
})()

function notificationSettings(id) {
  const blocked = id === 'alerts-blocked'
  const on = id !== 'alerts' && !blocked
  const types = id === 'alerts-types'
  const quiet = id === 'alerts-quiet'
  const line = (label, action, hint) => div('alert-line',between(copy(label,hint),action))
  const toggle = (enabled) => div('switch'+(enabled?' on':''),'')
  const categories = ['1:1 대화','그룹 대화','메일','내 업무 배정','팀 업무 변경','결재 요청','결재 결과','근태','일정 변경','업무 마감 전날']
  const pushes = [true,false,true,true,false,true,false,true,false,false]
  const summary = go(on?'alerts':'alerts-on', copy('이 기기 푸시 알림',on||blocked?'':'켜면 알림 권한을 요청해요.')+toggle(on),'alert-push lilac') +
    (blocked ? note('브라우저에서 알림이 막혀 있어요. 주소창 왼쪽의 아이콘을 눌러 알림을 허용해 주세요.','peach','circle-alert') : '')
  const details = on ? div('alert-options',
    line('메시지 미리보기',filterSelect('모두 숨김')),
    div('alert-sample',mark,copy('밍글','새 메시지가 도착했어요.'),small('지금')),
    between('<span></span>',btn('테스트 알림',null,'','link')),
    line('알림음',toggle(true)),
    go(quiet?'alerts-on':'alerts-quiet',line('방해 금지',toggle(quiet))),
    quiet ? stack(b('시작 요일'),div('alert-week',[...'월화수목금토일'].map(day=>div('lilac',day)).join('')),
      two(sel('시작', '22:00'),sel('종료', '08:00')),small('Asia/Seoul 기준으로 다음 날 08:00에 푸시를 다시 받아요.')):''):''
  return modal(approvals(),'leave','개인 설정',stack(
    tabs(preferenceTabs,'alerts'),
    div('alert-form',summary,details,
      on ? go(types?'alerts-on':'alerts-types',line('종류별 푸시 설정',flex(small('기본값'),i(types?'chevron-up':'chevron-down',17)))) : '',
      types?categories.map((name,j)=>line(name,toggle(pushes[j]))).join(''):'',
      between(small('이 기기에서만 적용돼요.'),btn('기본값으로',null,'history','link')))),footer('leave'),adminLink,false,'alert-dialog') + ALERT_CSS
}
