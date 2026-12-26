// 이 화면들에서만 쓰는 모양이라 공통 스타일시트 대신 여기서 정의한다.
const ADDRESS_CSS = `.member-flow .logo-wide { display: flex; align-items: center; justify-content: center; gap: 3px; flex: none; box-sizing: border-box; width: 66px; height: 31px; border: 1px solid var(--stroke); border-radius: 7px; background: white; color: #12665a; font-size: 11px; font-weight: 800;} .member-flow .logo-wide i { width: 12px; height: 12px; border-radius: 50% 50% 50% 3px; background: #e79a33;} .member-flow .mobiletop .logo-wide { height: 25px;} .member-flow .mobiletop .flex .brand-line { padding-left: 11px; margin-left: 3px; border-left: 1px solid var(--stroke);} .member-flow .mobiletop .flex .brand-line b { padding: 0; margin: 0; border: 0;} .member-flow .brand-company { width: 66px; color: var(--ink); font-size: 11px; line-height: 1.3; text-align: center;} .member-flow .address-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px;} .member-flow .address-head > .search { flex: 0 1 260px; margin-left: auto;} .member-flow .address-head > .btn { order: 1;} .member-flow .orgtree .treerow > .between { width: 100%;} .member-flow .status-quick { display: flex; flex-wrap: wrap; gap: 8px;} .member-flow .inset .btn, .member-flow .status-quick .btn { min-height: 36px; padding: 7px 12px; font-size: 13px;} .member-flow .contact-link { color: var(--deep); text-decoration: underline; text-underline-offset: 3px;} @media (max-width: 700px){ .member-flow .status-now .row { flex-wrap: nowrap;} .member-flow .status-now b { font-size: 12px;} .member-flow .address { gap: 14px;} .member-flow .org-fold { padding: 14px 16px;} .member-flow .address-head > .search { flex: 1 0 100%; order: 2; margin-left: 0;} .member-flow .address-head > .btn { margin-left: auto;}}`
// 동료에게 공개되는 상태와 직접 설정한 상태를 구분한다.
function memberFlow(key) {
  function contacts(mode = 'contacts') {
    const group = mode === 'contacts-group'
    const team = mode === 'contacts-team'
    const org = (name, count, to, selected) =>
      go(to, between(name, small(count + '명')), 'treerow' + (selected ? ' selected' : ''))
    const side = card(
      title('network', '조직도'),
      div(
        'orgtree',
        orgRoot(!group && !team, 'contacts'),
        org('제품팀', 2),
        org('디자인팀', 1, 'contacts-team', team),
      ),
      title('users-round', '그룹', 'mint'),
      mode === 'group-error'
        ? stack(muted('그룹을 불러오지 못했어요.'), btn('다시 시도', 'contacts-group', '', 'soft'))
        : div(
            'orgtree',
            go('contacts-group', '신제품 TF · 3명', 'treerow' + (group ? ' selected' : '')),
            div('treerow', '사내 동호회 · 2명'),
          ),
    )
    // 휴대폰에서는 고른 조직 한 줄만 보이고, 누르면 조직도와 그룹이 펼쳐진다.
    const fold = div(
      'card phone org-fold',
      between(
        flex(box('network', 'lilac', 17), b(group ? '신제품 TF' : team ? '디자인팀' : '모래상자')),
        i('chevron-down', 18),
      ),
    )
    // 겸직하는 사람은 목록 끝에 배지와 함께 보이고 팀 인원에는 세지 않는다.
    const people = team ? [userRows[2], ['김하늘', '제품팀 · 디자인팀 · 대표', 'lilac']] : userRows.slice(0, 3)
    const list = card(
      div(
        'address-head',
        flex(
          b(group ? '신제품 TF' : team ? '디자인팀' : '전체 구성원'),
          tag(team ? '1명' : '3명'),
        ),
        group ? main('그룹 대화', 'group-room', 'messages-square') : '',
        search('이름, 팀, 이메일 검색', 'profile'),
      ),
      group ? muted('신제품 출시 준비 · 2027년 3월까지') : '',
      div(
        'contacts-list',
        people
          .map(([name, belongs, color], index) => {
            const label = div(
              'member-tag',
              b(name),
              group && index === 0 ? tag('그룹장') : team && index === 1 ? tag('겸직', 'gray') : '',
            )
            return line(
              flex(av(name, color), div('copy', label, small(belongs))),
              small(status(contactStatus[name])),
              name === '김하늘' ? 'profile-me' : 'profile',
            )
          })
          .join(''),
      ),
    )
    return desk(
      'contacts',
      header('주소록') + div('split address', fold + div('pc', side), list),
    )
  }
  function profile(me) {
    const [name, team, color] = me ? ['김하늘', '제품팀 · 디자인팀', 'lilac'] : ['이윤서', '제품팀', 'blue']
    // 메일 앱과 전화 앱을 여는 링크 옆에 복사 단추를 둔다.
    const contact = (text) => flex(`<span class="contact-link">${text}</span>`, i('copy', 16))
    return modal(
      contacts(),
      'contacts',
      '구성원 프로필',
      stack(
        div('center', av(name, color), `<h2>${name}</h2>`, muted(me ? '대표' : '기획자')),
        div(
          'panel',
          facts([
            ['상태', me ? status('meeting') : status('leave')],
            ['소속', team],
            ['이메일', contact(me ? 'min@sand.mingle.test' : 'yun@sand.mingle.test')],
            ...(me ? [] : [['연락처', contact('02-555-0114')]]),
          ]),
        ),
        me ? btn('내 상태 변경', 'my-status', '', 'soft') : main('1:1 대화', 'direct'),
      ),
      '',
      '',
      false,
      'narrow',
    )
  }
  function room(changed) {
    const chosen = ['이윤서', changed ? '정다은' : '박솔']
    return modal(
      contacts('contacts-group'),
      'contacts-group',
      '새 대화',
      stack(
        changed
          ? note(
              '그룹 구성원이 바뀌었어요. 박솔 님이 빠지고 정다은 님이 추가됐어요. 초대할 사람을 다시 확인해 주세요.',
              'peach',
            )
          : '',
        pickField(counted('초대할 구성원', 2), chosen.join(', '), pickList(pickPeople(chosen))),
        inp('대화방 이름 (선택)', '신제품 TF'),
      ),
      footer(
        'contacts-group',
        changed ? '대화 시작' : '그룹 대화 시작',
        changed ? 'confirmed-room' : 'group-changed',
      ),
    )
  }
  function stateForm() {
    const leave = key === 'status-leave',
      busy = key === 'status-busy' || leave,
      away = key === 'status-away'
    const chosen = busy || away
    const now = leave
      ? status('leave')
      : key === 'status-off'
        ? '퇴근'
        : chosen
          ? status(busy ? 'busy' : 'away', ' · 오후 3시까지 · 견적 검토 중')
          : status('working')
    const choice = (to, icon, label, desc, selected) =>
      go(to, flex(icon, copy(label, desc)) + div('radio' + (selected ? ' on' : '')), 'listrow')
    const choose = div(
      'compact-choice',
      choice(
        'my-status',
        box('clock-3', 'mint'),
        '자동 상태',
        '근태, 회의, 승인된 휴가에 따라 표시돼요.',
        !busy && !away,
      ),
      choice('status-busy', div('ico presence-slot', sdot('busy')), '바쁨', '집중이 필요할 때', busy),
      choice('status-away', div('ico presence-slot', sdot('away')), '자리 비움', '잠시 자리를 비울 때', away),
    )
    return modal(
      contacts(),
      'contacts',
      '내 상태',
      stack(
        div('inset status-now', row(b(now), chosen ? btn('상태 지우기', 'my-status') : '')),
        leave
          ? note('휴가 중에는 휴가가 먼저 표시돼요. 휴가가 끝나면 남은 시간 동안 바쁨으로 표시돼요.', 'peach')
          : '',
        div('status-quick', ...['외근', '재택근무', '점심'].map((name) => btn(name, null))),
        choose,
        inp(
          '상태 메시지',
          chosen ? '견적 검토 중' : '<span class="weak">예) 오후 3시까지 외근</span>',
        ),
        chosen ? sel('유지 시간', '그대로 · 오후 3시까지') : '',
      ),
      footer('contacts', '적용', 'contacts'),
      '',
      false,
      'narrow',
    )
  }
  function confirmedRoom() {
    const el = document.createElement('div')
    el.innerHTML = chats('chat')
    el.querySelector('.chatheader h3').textContent = '신제품 TF'
    el.querySelector('.room.picked b').textContent = '신제품 TF'
    el.querySelector('.room.picked .between:last-child small').textContent = '새 대화'
    el.querySelector('.room.picked').dataset.to = 'confirmed-room'
    el.querySelector('.messages').innerHTML =
      div('dateline', '2026년 12월 15일 화요일') +
      div(
        'center',
        box('messages-square'),
        b('신제품 TF'),
        muted('김하늘 · 이윤서 · 정다은'),
        small('첫 메시지를 보내 보세요.'),
      )
    return el.innerHTML
  }
  function render() {
    switch (key) {
      case 'contacts':
      case 'contacts-group':
      case 'contacts-team':
      case 'group-error':
        return contacts(key)
      case 'group-room':
      case 'group-changed':
        return room(key === 'group-changed')
      case 'confirmed-room':
        return confirmedRoom()
      case 'my-status':
      case 'status-busy':
      case 'status-away':
      case 'status-leave':
      case 'status-off':
        return stateForm()
      case 'profile':
      case 'profile-me':
        return profile(key === 'profile-me')
      case 'direct':
        return innerWidth <= 700
          ? chats('direct').replace(status('leave'), status('leave') + ' · 제품팀')
          : chats('direct')
      case 'logo-work': {
        // 등록한 로고는 원래 비율로 보이고, PC에서는 Mingle 글자 자리에 회사 이름이 온다.
        const symbol = `<div class="logo-wide"><i></i>모래상자</div>`
        return contacts()
          .replace(mark + div('brand-name', logo), symbol + '<strong class="brand-company">모래상자</strong>')
          .replace('<b>모래상자</b>', div('flex brand-line', symbol + b('모래상자')))
      }
    }
  }
  const frame = render()
  return frame && div('member-flow', `<style>${ADDRESS_CSS}</style>` + frame)
}
