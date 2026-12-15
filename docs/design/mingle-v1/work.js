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
function chats(id) {
  const first = id === 'start',
    searchMode = id === 'message-search',
    unread = id === 'unread',
    dm = id === 'direct',
    reply = id === 'message-reply',
    error = id === 'send-error'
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
      'bubble ' + (me ? 'own' : '') + (highlight ? ' hit' : ''),
      (me ? '' : av(n, n === '이윤서' ? 'blue' : 'pink')) +
        div('msg', (me ? '' : b(n)) + div('msgbody', text) + small(time)) +
        extra,
    )
  }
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
              bubble('', '오전 11:49', '좋아요. 제가 메일 제목도 서비스 이름으로 시작하게 바꿀게요.') +
              div('dateline fresh', '여기부터 새 메시지') +
              bubble(
                '이윤서',
                '오전 11:57',
                '모바일에서 체험 신청부터 메일 확인까지 한 번 더 테스트해 볼까요?',
                action,
              )) +
          (error
            ? bubble(
                '',
                '전송 실패',
                '네, 제가 확인할게요.',
                btn('다시 보내기', 'chat', 'refresh-cw', 'pink'),
              )
            : ''),
      ) +
      (reply ? go(null, i('arrow-down', 16) + '최신 메시지', 'btn latest') : '') +
      div(
        'composer',
        (reply
          ? div(
              'quoted',
              between(copy('이윤서에게 답장', '모바일에서 체험 신청부터 메일 확인까지…'), ic('x', 'chat')),
            )
          : '') +
          muted(reply ? '제가 안드로이드에서 확인할게요.' : '메시지 보내기') +
          between(flex(ic('paperclip'), ic('smile')), main('', 'chat', 'send-horizontal')),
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
    list + (first || unread ? welcome : talk),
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
function work(id) {
  if (['start', 'chat', 'message-search', 'message-reply', 'unread', 'direct', 'send-error'].includes(id))
    return chats(id)
  if (['board', 'empty-board', 'calendar'].includes(id)) return boards(id)
  const contacts = () =>
    desk(
      'contacts',
      header('주소록', search('이름 또는 팀 검색', 'profile')) +
        div(
          'split',
          card(
            title('network', '조직도'),
            div(
              'orgtree',
              orgRoot(true) + div('treerow', '제품팀') + div('treerow', '디자인팀'),
            ),
          ),
          card(
            row(b('전체 구성원'), tag('3명')),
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
      return desk(
        'inbox',
        header('알림', btn('새로고침', 'inbox', 'refresh-cw')) +
          row(
            tabs(
              [
                ['inbox', '전체'],
                [null, '안 읽음'],
              ],
              'inbox',
            ),
            filterSelect('모든 종류'),
          ) +
          card(
            div(
              '',
              [
                [
                  'messages-square',
                  '이윤서님이 답장을 남겼어요',
                  '신규 서비스 출시 준비 · 11:57',
                  'chat',
                  'lilac',
                ],
                ['square-check', '새 업무를 맡았어요', '자주 묻는 질문 업데이트 · 11:51', 'detail', 'blue'],
                ['clipboard-check', '결재 요청이 도착했어요', '휴가 신청 · 10:30', 'document', 'mint'],
                ['clock-3', '근태 정정 요청이 도착했어요', '인사 관리 · 어제', 'correction', 'peach'],
              ]
                .map(([key, t, d, to, c], j) =>
                  shortcut(key, t, d, to, c, j < 2 ? tag('읽음 처리', 'gray') : ''),
                )
                .join(''),
            ),
          ),
      )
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
