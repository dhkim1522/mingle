// 동료에게 공개되는 상태와 직접 설정한 상태를 구분한다.
function memberFlow(key) {
  function contacts(mode = 'contacts') {
    const group = mode === 'contacts-group'
    const side = card(
      title('network', '조직도'),
      div('orgtree', orgRoot(!group, 'contacts'), div('treerow', '제품팀'), div('treerow', '디자인팀')),
      title('users-round', '그룹', 'mint'),
      mode === 'group-error'
        ? stack(muted('그룹을 불러오지 못했어요.'), btn('다시 시도', 'contacts-group', '', 'soft'))
        : div(
            'orgtree',
            go('contacts-group', '신제품 TF · 3명', 'treerow' + (group ? ' selected' : '')),
            div('treerow', '사내 동호회 · 2명'),
          ),
    )
    const list = card(
      group
        ? row(flex(b('신제품 TF'), tag('3명')), main('그룹 대화', 'group-room', 'messages-square'))
        : row(b('전체 구성원'), tag('3명')),
      group ? muted('신제품 출시 준비 · 2027년 3월까지') : '',
      div(
        'contacts-list',
        userRows
          .slice(0, 3)
          .map(([name, team, color], index) => {
            const label = div('member-tag', b(name), group && index === 0 ? tag('그룹장') : '')
            return line(
              flex(av(name, color), div('copy', label, small(team))),
              small(status(contactStatus[name])),
              index === 0 ? 'my-status' : 'profile',
            )
          })
          .join(''),
      ),
    )
    return desk(
      'contacts',
      header('주소록', search('이름 또는 팀 검색', 'profile')) + div('split', side, list),
    )
  }
  function room(changed) {
    const chosen = [userRows[1], userRows[changed ? 3 : 2]]
    return modal(
      contacts('contacts-group'),
      'contacts-group',
      '새 대화',
      stack(
        tabs(
          [
            ['new-room', '1:1 대화'],
            ['group-room', '그룹 대화'],
          ],
          'group-room',
        ),
        inp('대화방 이름', '신제품 TF'),
        changed
          ? note(
              '그룹 구성원이 바뀌었어요. 박솔 님이 빠지고 정다은 님이 추가됐어요. 초대할 사람을 다시 확인해 주세요.',
              'peach',
            )
          : '',
        row(b('초대할 구성원'), tag('2명 선택')),
        search('이름 또는 팀 검색'),
        div(
          'group-dialog',
          chosen
            .map(([name, team, color]) => line(person(name, team, color), div('tick on', i('check', 13))))
            .join(''),
        ),
        small('새 대화방을 만들어요. 이후 그룹을 변경해도 대화방 참여자는 유지돼요.'),
      ),
      footer(
        'contacts-group',
        changed ? '확인 후 대화 시작' : '대화 시작',
        changed ? 'confirmed-room' : 'group-changed',
      ),
    )
  }
  function stateForm() {
    const leave = key === 'status-leave',
      busy = key === 'status-busy' || leave,
      away = key === 'status-away'
    const [name, color] = leave
      ? ['휴가', 'peach']
      : key === 'status-off'
        ? ['퇴근', 'gray']
        : busy
          ? ['바쁨', 'pink']
          : away
            ? ['자리 비움', 'gray']
            : ['근무 중', 'mint']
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
      choice('status-busy', sdot('busy'), '바쁨', '집중이 필요할 때', busy),
      choice('status-away', sdot('away'), '자리 비움', '잠시 자리를 비울 때', away),
    )
    return modal(
      contacts(),
      'contacts',
      '내 상태',
      stack(
        div('inset', row(b('지금 동료에게 보이는 상태'), tag(name, color))),
        leave
          ? note('휴가 중에는 휴가가 먼저 표시돼요. 휴가가 끝나면 남은 시간 동안 바쁨으로 표시돼요.', 'peach')
          : '',
        choose,
        inp(
          '상태 메시지',
          busy || away ? '오후 3시까지 외근' : '<span class="weak">예) 오후 3시까지 외근</span>',
          '',
          '주소록과 대화에서 동료에게 보여요.',
        ),
        busy || away ? sel('유지 시간', '기존 종료 시각 유지 · 오늘 오후 3시') : '',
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
        return modal(
          contacts(),
          'contacts',
          '구성원 프로필',
          stack(
            div('center', av('이윤서', 'blue'), '<h2>이윤서</h2>', muted('제품팀 · 기획자')),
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
      case 'direct':
        return innerWidth <= 700
          ? chats('direct').replace(status('leave'), status('leave') + ' · 제품팀')
          : chats('direct')
      case 'logo-work': {
        const symbol = div('logo-sample', '모')
        return contacts()
          .replace(mark, symbol)
          .replace('<b>모래상자</b>', flex(symbol, b('모래상자')))
      }
    }
  }
  const frame = render()
  return frame && div('member-flow', frame)
}
