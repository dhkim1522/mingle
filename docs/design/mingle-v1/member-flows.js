// 이 화면들에서만 쓰는 모양이라 공통 스타일시트 대신 여기서 정의한다.
const ADDRESS_CSS = `.member-flow .address-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px;} .member-flow .address-head > .search { flex: 0 1 260px; margin-left: auto;} .member-flow .address-head > .btn { order: 1;} .member-flow .orgtree .treerow > .between { width: 100%;} .member-flow .status-quick { display: flex; flex-wrap: wrap; gap: 8px;} .member-flow .inset .btn, .member-flow .status-quick .btn { min-height: 36px; padding: 7px 12px; font-size: 13px;} .member-flow .contact-link { color: var(--deep); text-decoration: underline; text-underline-offset: 3px;} @media (max-width: 700px){ .member-flow .status-now .row { flex-wrap: nowrap;} .member-flow .status-now b { font-size: 12px;} .member-flow .address { gap: 14px;} .member-flow .org-fold { padding: 14px 16px;} .member-flow .address-head > .search { flex: 1 0 100%; order: 2; margin-left: 0;} .member-flow .address-head > .btn { margin-left: auto;}}`
// 내 프로필과 사진 화면에서만 쓴다.
const FACTS_CSS =
  '<style>.member-flow .panel .facts > .between{justify-content:flex-start}.member-flow .panel .facts .muted{width:56px}.member-flow .panel .facts b{text-align:left}</style>'
const MORE_CSS = `<style>.member-flow .modal .btn:not(.primary){justify-content:flex-start;gap:14px;min-height:48px;padding:0 4px;border:0;background:none;box-shadow:none;color:var(--ink);font-size:15px;font-weight:600} .member-flow .modal .btn svg{color:var(--muted)} .member-flow .modal .stack{gap:0} .member-flow .modal hr{width:100%;margin:8px 0;border:0;border-top:1px solid var(--stroke)}</style>`
const MINE_CSS = `<style>.member-flow .cam-wrap { position: relative; display: inline-block;} .member-flow .cam { position: absolute; right: -4px; bottom: -3px; display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid var(--stroke); border-radius: 50%; background: #fff; box-shadow: 0 2px 8px #22214724; color: var(--violet);} .member-flow .cam-wrap > .avatar { width: 75px; height: 75px; font-size: 24px;} .member-flow .me-pen { flex: none; width: 16px; height: 16px; color: var(--muted);} .member-flow .me-two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px;} .member-flow .me-two .off { opacity: 0.45;} .member-flow .me-save { display: flex; justify-content: flex-end; gap: 8px;} .member-flow .me-save .btn { min-height: 36px; padding: 7px 14px; font-size: 13px;} .member-flow .me-now { display: grid; place-items: center; height: 180px; border-radius: 16px; background: var(--canvas, #f7f8fc);} .member-flow .me-now > .avatar { width: 96px; height: 96px; font-size: 30px;} .member-flow .me-crop { position: relative; display: grid; place-items: center; height: 260px; overflow: hidden; border-radius: 16px; background: #dcd5fd;} .member-flow .me-crop > svg { width: 260px; height: 260px;} .member-flow .me-crop::after { content: ''; position: absolute; top: 50%; left: 50%; width: 212px; height: 212px; margin: -106px; border-radius: 50%; box-shadow: 0 0 0 400px rgb(37 40 66 / 50%), inset 0 0 0 2px #fff;} .member-flow .me-zoom { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; color: var(--muted);} .member-flow .me-zoom > div { height: 4px; border-radius: 4px; background: linear-gradient(90deg, var(--violet) 12%, #e1e3ee 12%);}</style>`
icons['camera'] =
  '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>'
// 가상 인물의 프로필 사진. 사진은 이 화면들에만 그리고, 나머지 화면은 등록하지 않은 모습으로 둔다.
const portraits = {
  김하늘: ['#dcd5fd', '#f3cdb3', '#3a2f3e', '#6650ce', true],
  이윤서: ['#bcd8fb', '#f0c6a6', '#2b2b38', '#255fbc', false],
  박솔: ['#ffd9e6', '#f3cdb3', '#4b3029', '#b02c60', true],
}
function photo(name) {
  const [back, skin, hair, top, long] = portraits[name]
  return `<svg viewBox="0 0 80 80" role="img" aria-label="${name}" style="display:block;width:100%;height:100%"><rect width="80" height="80" fill="${back}"/>${long ? `<path fill="${hair}" d="M20 36c0-14 9-22 20-22s20 8 20 22v24H20z"/>` : ''}<path fill="${top}" d="M12 84c0-17 12-25 28-25s28 8 28 25z"/><rect x="34" y="48" width="12" height="15" rx="6" fill="${skin}"/><ellipse cx="40" cy="38" rx="13.5" ry="16" fill="${skin}"/><path fill="${hair}" d="${long ? 'M25 38c0-14 6-20 15-20s15 6 15 20c-4-3-6-8-7-11-5 5-14 7-23 11z' : 'M25 36c-2-14 6-21 16-21s16 7 14 21c-2-4-3-7-5-9-7 2-15 1-20-1-3 3-4 6-5 10z'}"/></svg>`
}
const shot = (name) =>
  `<div class="avatar" style="padding:0;overflow:hidden;background:none">${photo(name)}</div>`
const withPhotos = (html) =>
  html.replaceAll(face('이윤서', 'blue'), shot('이윤서')).replaceAll(av('이윤서', 'blue'), shot('이윤서')).replaceAll(av('김하늘'), shot('김하늘'))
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
              '',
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
  function profile() {
    // 메일 앱과 전화 앱을 여는 링크 옆에 복사 단추를 둔다.
    const contact = (text) => flex(`<span class="contact-link">${text}</span>`, i('copy', 16))
    return modal(
      contacts(),
      'contacts',
      '구성원 프로필',
      stack(
        FACTS_CSS + div('center', shot('이윤서'), '<h2>이윤서</h2>', muted('기획자')),
        div(
          'panel',
          facts([
            ['상태', status('working')],
            ['소속', '제품팀'],
            ['이메일', contact('yun@sand.mingle.test')],
            ['연락처', contact('02-555-0114')],
          ]),
        ),
        main('1:1 대화', 'direct'),
      ),
      '',
      '',
      false,
      'narrow',
    )
  }
  const over = (title, body, foot = '', back = 'start') =>
    modal(withPhotos(chats('start')), back, title, MINE_CSS + FACTS_CSS + body, foot, '', false, 'narrow')
  // 고칠 수 있는 줄에만 연필을 값 바로 옆에 둔다.
  function mine({ empty, editing } = {}) {
    const value = (text, to) => flex(text, to ? go(to, i('pencil', 16), 'me-pen') : '')
    const picture = empty ? av('김하늘') : shot('김하늘')
    return over(
      '내 프로필',
      stack(
        div(
          'center',
          go(empty ? 'photo-check' : 'photo-change', picture + `<span class="cam">${i('camera', 15)}</span>`, 'cam-wrap'),
          '<h2>김하늘</h2>',
          muted('대표'),
        ),
        div(
          'panel stack',
          facts([
            ['상태', value('회의 중', 'my-status')],
            ['소속', value('제품팀 · 디자인팀')],
            ['이메일', value('min@sand.mingle.test')],
            ...(editing ? [] : [['연락처', value('02-555-0112', 'profile-phone')]]),
          ]),
          editing
            ? stack(inp('연락처', '02-555-0112'), div('me-save', btn('취소', 'profile-me', '', 'soft') + main('저장', 'profile-me')))
            : '',
        ),
        div('me-two', btn('계정 보안', 'account', 'lock-keyhole') + btn('로그아웃', 'login-return', 'log-out')),
      ),
    )
  }
  const photoCheck = () =>
    over(
      '사진 등록',
      stack(
        div('me-crop', photo('김하늘')),
        div('me-zoom', i('minus', 18) + '<div></div>' + i('plus', 18)),
      ),
      footer('profile-empty', '저장', 'profile-me'),
      'profile-empty',
    )
  const photoChange = (plain) =>
    over(
      '사진 변경',
      stack(
        div('me-now', plain ? av('김하늘') : shot('김하늘')),
        div(
          'me-two',
          btn('이미지 선택', 'photo-check', 'image') +
            btn('기본 이미지 사용', plain ? null : 'photo-default', 'rotate-ccw', plain ? 'off' : ''),
        ),
      ),
      footer('profile-me', '저장', plain ? 'profile-empty' : 'profile-me'),
      'profile-me',
    )
  const more = () =>
    over(
      '더보기',
      stack(
        go(
          'profile-me',
          flex(shot('김하늘'), copy('김하늘', '내 프로필')) + flex(small('회의 중'), i('chevron-right', 18)),
          'between',
        ),
        MORE_CSS + UNREAD_CSS + go('mail', i('mail', 17) + '메일' + `<div class="menu-count" style="margin-left:auto">${unreadMenus.more.mail}</div>`, 'btn'),
        btn('일정', 'company-calendar', 'calendar-days'),
        btn('드라이브', 'drive', 'hard-drive'),
        btn('주소록', 'contacts', 'contact-round'),
        btn('근태', 'attendance', 'clock-3'),
        '<hr>',
        btn('관리자 시스템', 'home', 'external-link'),
        btn('개인 설정', 'settings', 'settings'),
      ),
    )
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
      ? dotStatus('leave')
      : key === 'status-off'
        ? '퇴근'
        : chosen
          ? dotStatus(busy ? 'busy' : 'away', ' · 15:00까지 · 견적 검토 중')
          : dotStatus('working')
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
          chosen ? '견적 검토 중' : '<span class="weak">예) 15:00까지 외근</span>',
        ),
        chosen ? sel('유지 시간', '그대로 · 15:00까지') : '',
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
        return profile()
      case 'profile-me':
        return mine()
      case 'profile-empty':
        return mine({ empty: true })
      case 'profile-phone':
        return mine({ editing: true })
      case 'photo-check':
        return photoCheck()
      case 'photo-change':
      case 'photo-default':
        return photoChange(key === 'photo-default')
      case 'more':
        return more()
      case 'start':
      case 'direct':
        return withPhotos(chats(key))
      case 'logo-work':
        // 등록한 로고는 밍글 심볼 자리에 정사각 아이콘으로 보인다.
        return contacts().replaceAll(mark, companyIcon)
    }
  }
  const frame = render()
  return frame && div('member-flow', `<style>${ADDRESS_CSS}</style>` + frame)
}
