function companies() {
  const rows = [
    ['달빛정원', 'moon', 'mint'],
    ['모래상자', 'sand', 'lilac'],
  ]
  return opsPage(
    header('고객사 목록', main('고객사 등록', 'create-company', 'plus'), '플랫폼 운영') +
      div(
        'metrics',
        metric('운영 중', '2곳', 'building-2', 'lilac', 'ops') +
          metric('개통 전', '0곳', 'clock-3', 'blue', 'ops') +
          metric('이용 정지', '0곳', 'circle-pause', 'peach', 'ops'),
      ) +
      note(
        '자료를 열려면 접근 사유와 본인 확인이 필요해요. 고객사 승인 없이 열람하며 모든 접근과 변경을 기록해요.',
        'peach',
        'shield-check',
      ) +
      card(
        row(
          flex(b('전체 고객사'), tag('2곳')),
          flex(search('고객사명 또는 도메인'), filterSelect('모든 상태')),
        ),
        div(
          '',
          rows
            .map(([name, slug, c]) =>
              line(
                flex(div('markbox ' + c, name[0]), copy(name, slug + '.mingle.test')),
                flex(div('pc', '서울 · UTC+09:00'), tag('운영 중', 'mint')),
                slug === 'sand' ? 'access' : null,
              ),
            )
            .join(''),
        ),
      ),
  )
}
function registration(id) {
  const invalid = id === 'invalid',
    custom = id === 'custom',
    step = id === 'review'
  const company = block(
    'building-2',
    '회사 정보',
    two(
      inp(
        '고객사 이름',
        invalid ? '' : '모아컴퍼니',
        invalid ? 'error' : '',
        invalid ? '고객사 이름을 입력해 주세요.' : '',
      ),
      inp(
        '회사 코드',
        invalid ? 'Mo_a' : 'moa',
        invalid ? 'error' : '',
        invalid ? '영문 소문자, 숫자, 하이픈만 사용해 주세요.' : '영문 소문자로 시작하는 3~32자',
        '.mingle.test',
      ),
    ),
  )
  const owner = block(
    'user-round',
    '최고관리자',
    two(
      inp('이름', '김지우'),
      inp(
        '아이디',
        invalid ? 'jiwoo..' : 'jiwoo',
        invalid ? 'error' : '',
        invalid ? '마침표는 연속해서 사용할 수 없어요.' : '',
        invalid ? '@회사코드.mingle.test' : '@moa.mingle.test',
      ),
    ),
    'mint',
  )
  const env = block(
    'palette',
    '회사 환경',
    go(custom ? 'create-company' : 'custom', themeFields(custom ? 1 : 0)),
    'peach',
  )
  const confirm = stack(
    div(
      'panel stack',
      flex(div('markbox lilac', '모'), copy('모아컴퍼니', 'moa.mingle.test')) +
        facts([
          ['최고관리자', '김지우'],
          ['로그인 아이디', 'jiwoo@moa.mingle.test'],
          ['회사 환경', '라일락 · 서울 (UTC+09:00)'],
        ]),
    ),
    note('등록 직후 최고관리자의 임시 비밀번호를 한 번만 확인할 수 있어요.', 'peach', 'key-round'),
    inp('처리 사유', '신규 고객사 개통 요청'),
    password('운영자 비밀번호'),
  )
  return modal(
    companies(),
    'ops',
    '고객사 등록',
    step ? confirm : company + owner + env,
    step
      ? footer('create-company', '고객사 등록', 'created', '이전')
      : footer('ops', '다음 ' + i('arrow-right', 16), invalid ? 'create-company' : 'review'),
    steps('정보 입력', '등록 확인', step),
    true,
  )
}
function issued(ops) {
  const target = ops ? 'ops' : 'members'
  return modal(
    ops ? companies() : members(),
    target,
    ops ? '고객사 등록 완료' : '계정 발급 완료',
    stack(
      flex(
        box('circle-check', 'mint'),
        copy(ops ? '모아컴퍼니 · 김지우' : '한가람 · 제품팀', ops ? '최고관리자' : '일반 구성원'),
      ),
      div(
        'panel',
        facts([
          ['아이디', ops ? 'jiwoo@moa.mingle.test' : 'garam@sand.mingle.test'],
          ['임시 비밀번호', '•••• •••• ••••'],
          ['유효 기간', '발급 후 72시간'],
        ]),
      ),
      note(
        '이 창을 닫으면 임시 비밀번호를 다시 볼 수 없어요. 본인에게 안전하게 전달해 주세요.',
        'peach',
        'lock-keyhole',
      ),
    ),
    div('actions', btn('정보 복사', null, 'copy', 'soft') + main('완료', target)),
    '',
    false,
    'narrow',
  )
}
function company(id) {
  const data = id === 'data'
  return opsPage(
    header(data ? '회사 자료' : '고객사 상세', btn('접근 종료', 'events', 'log-out')) +
      note('플랫폼 운영자 김민준 · 모래상자 열람 중 · 남은 시간 14분 23초', 'peach', 'shield-alert') +
      row(
        flex(div('markbox lilac', '모'), copy('모래상자', 'sand.mingle.test'), tag('운영 중', 'mint')),
        tabs(
          [
            ['company', '기본 정보'],
            ['data', '회사 자료'],
          ],
          id,
        ),
      ) +
      (data
        ? card(
            row(
              tabs(
                [
                  ['data', '대화'],
                  [null, '업무'],
                  [null, '인사'],
                  [null, '계약'],
                ],
                'data',
              ),
              search('회사 자료 검색'),
            ),
            note('열람한 자료와 접근 사유가 운영 기록에 남아요.'),
            div(
              '',
              shortcut(
                'messages-square',
                '신규 서비스 출시 준비',
                '그룹 대화 · 참여자 3명',
                'data',
                'blue',
                small('12월 14일'),
              ) +
                shortcut(
                  'user-round',
                  '김하늘 · 이윤서',
                  '1:1 대화 · 참여자 2명',
                  'data',
                  'lilac',
                  small('12월 11일'),
                ),
            ),
          )
        : div(
            'two company-info',
            card(
              between(title('building-2', '회사 정보'), btn('수정', 'company-edit', 'pencil')),
              facts([
                ['로그인 도메인', 'sand.mingle.test'],
                ['최고관리자', '김하늘'],
                ['시간대', '서울 (UTC+09:00)'],
                ['회사 테마', '라일락'],
              ]),
            ),
            card(
              title('shield-check', '운영 관리', 'peach'),
              div(
                '',
                shortcut('key-round', '최고관리자 복구', '로그인 정보 재발급', 'recover', 'peach') +
                  shortcut('circle-pause', '이용 상태 변경', '접속 정지 또는 재개', 'status', 'pink'),
              ),
            ),
          )),
  )
}
function memberProfile() {
  return div(
    'member-profile',
    div('avatar pink', i('user-round', 27)) +
      div(
        'member-info',
        flex('<strong>박솔</strong>', tag('활성', 'mint')) +
          div('member-team', '디자인팀 · 디자이너') +
          muted('sol@sand.mingle.test'),
      ),
  )
}
function teamMembership(add) {
  const teams = [
    ['제품팀', add, '일반 구성원'],
    ['디자인팀', !add, '조직장'],
  ]
  return div(
    'team-grid',
    div('team-line team-head', '<span>팀 이름</span><span>소속</span><span>팀 내 역할</span>') +
      teams
        .map(([name, member, role]) =>
          div(
            'team-line',
            b(name) +
              tick('', member) +
              div(
                'input select' + (member ? '' : ' disabled'),
                (member ? role : '미소속') + i('chevron-down', 16),
              ),
          ),
        )
        .join(''),
  )
}
function members(id = 'members') {
  const org = id === 'org',
    role = id === 'permissions'
  return adm(
    header(
      '조직·계정',
      flex(btn('일괄 발급', 'import', 'file-spreadsheet'), main('계정 발급', 'issue', 'user-round-plus')),
    ) +
      row(
        tabs(
          [
            ['members', '전체 구성원'],
            ['org', '조직'],
            ['permissions', '권한'],
            ['catalog', '직책·직급·유형'],
            ['groups', '그룹'],
          ],
          id,
        ),
        btn('팀 만들기', 'team', 'plus'),
      ) +
      div(
        'split',
        card(
          title('network', '조직'),
          div(
            'orgtree',
            orgRoot(!org, 'members') +
              ['제품팀', '디자인팀']
                .map((x, j) =>
                  go(
                    j ? null : 'org',
                    between(flex(i('corner-down-right', 15), x), '2'),
                    'treerow ' + (org && !j ? 'selected' : ''),
                  ),
                )
                .join(''),
          ),
        ),
        cardList(),
      ),
    'members',
  )
  function cardList() {
    return card(
      row(
        b(org ? '제품팀 · 2명' : role ? '관리 권한 · 3명' : '전체 구성원 · 3명'),
        search('이름 또는 아이디 검색'),
        filterSelect('모든 상태'),
      ),
      role
        ? note('회사 역할은 전체 조직에, 조직장 권한은 소속 팀에만 적용돼요.')
        : org
          ? note('팀장 김하늘 · 상위 조직 모래상자', 'mint', 'users-round')
          : '',
      div(
        '',
        userRows
          .slice(0, org ? 2 : 3)
          .map(([n, team, c], j) =>
            div(
              'memberrow',
              flex(
                av(n, c),
                div(
                  'copy',
                  flex(b(n), j === 0 ? tag('최고관리자') : '') +
                    small(
                      role
                        ? ['회사 관리 · 제품팀장', '인사 담당자', '디자인팀장'][j]
                        : ['min', 'yun', 'sol'][j] + '@sand.mingle.test · ' + team.split(' ·')[0],
                    ),
                ),
              ) +
                flex(
                  btn('소속·역할', j === 2 ? 'roles' : null, '', 'soft'),
                  j ? btn('계정 관리', j === 2 ? 'manage' : null, '', 'link') : '',
                ),
            ),
          )
          .join(''),
      ),
    )
  }
}
const groupRows = [
  ['신제품 TF', '제품팀 2 · 디자인팀 1', '3명', 'lilac'],
  ['사내 동호회', '제품팀 1 · 디자인팀 1', '2명', 'mint'],
  ['보안 점검반', '제품팀', '2명', 'blue'],
]
function groups() {
  return adm(
    header(
      '조직·계정',
      flex(btn('일괄 발급', 'import', 'file-spreadsheet'), main('계정 발급', 'issue', 'user-round-plus')),
    ) +
      row(
        tabs(
          [
            ['members', '전체 구성원'],
            ['org', '조직'],
            ['permissions', '권한'],
            ['catalog', '직책·직급·유형'],
            ['groups', '그룹'],
          ],
          'groups',
        ),
        btn('그룹 만들기', 'group-edit', 'plus'),
      ) +
      div(
        'split',
        card(
          b('그룹 · 3개'),
          search('그룹 검색'),
          div(
            '',
            groupRows
              .map(([n, d, c, t], j) =>
                go(
                  null,
                  between(flex(box('users-round', t), copy(n, d)), flex(tag(c, t), i('chevron-right', 16))),
                  'listrow' + (j ? '' : ' selected'),
                ),
              )
              .join(''),
          ),
        ),
        card(
          row(
            title('users-round', '신제품 TF'),
            flex(btn('구성원 편집', 'group-edit', 'pencil', 'soft'), btn('삭제', null, '', 'link')),
          ),
          muted('팀과 상관없이 묶은 사람들이에요. 소속 팀과 권한은 바뀌지 않아요.'),
          div('', '신제품 출시 준비 · 2027년 3월까지'),
          div(
            '',
            userRows
              .slice(0, 3)
              .map(([n, t, c]) => line(person(n, t.split(' ·')[0], c), n === '김하늘' ? tag('그룹장') : ''))
              .join(''),
          ),
        ),
      ),
    'members',
  )
}
const catalogRows = [
  ['대표', 1],
  ['본부장', 2],
  ['팀장', 6],
  ['파트장', 4],
  ['팀원', 27],
]
function catalogPage() {
  return adm(
    header(
      '조직·계정',
      flex(btn('일괄 발급', 'import', 'file-spreadsheet'), main('계정 발급', 'issue', 'user-round-plus')),
    ) +
      row(
        tabs(
          [
            ['members', '전체 구성원'],
            ['org', '조직'],
            ['permissions', '권한'],
            ['catalog', '직책·직급·유형'],
            ['groups', '그룹'],
          ],
          'catalog',
        ),
      ) +
      card(
        row(title('user-round-check', '직책 목록'), btn('목록 변경', 'catalog-edit', 'pencil')),
        tabs(
          [
            ['catalog', '직책'],
            [null, '직급'],
            [null, '사용자 유형'],
          ],
          'catalog',
        ),
        muted('주소록과 프로필에 공개돼요. 팀 안에서 맡은 역할이에요.'),
        div(
          '',
          catalogRows
            .map(([name, n], j) => line(flex(small(String(j + 1)), b(name)), small(n + '명'), j === 4 ? 'catalog-members' : null))
            .join(''),
        ),
      ),
    'members',
  )
}
function memberStatus() {
  const rows = [
    ['사용 중', '36명', 'user-round-check', 'mint', ''],
    ['첫 로그인 대기', '2명', 'clock-3', 'peach', ''],
    ['재발급 필요', '1명', 'triangle-alert', 'pink', tag('임시 비밀번호 만료', 'pink')],
    ['이용 정지', '1명', 'lock-keyhole', 'gray', ''],
    ['퇴사', '0명', 'user-round-minus', 'gray', ''],
  ]
  return card(
    row(b('구성원 현황'), small('전체 40명')),
    div(
      '',
      rows.map(([l, n, icon, c, extra]) => line(flex(box(icon, c), b(l)), flex(extra, b(n)), 'members')).join(''),
    ),
  )
}
function adminHome() {
  return adm(
    header(
      '관리 홈',
      flex(btn('일괄 발급', 'import', 'file-spreadsheet'), main('계정 발급', 'issue', 'user-round-plus')),
    ) +
      hero(
        '모래상자  /  sand.mingle.test',
        '우리 회사의 업무 환경',
        '구성원과 팀, 회사에 적용된 정책을 확인하세요.',
      ) +
      two(
        memberStatus(),
        card(row(b('최근 변경'), btn('전체 보기', 'changes', 'arrow-right', 'link')), recentChanges()),
      ) +
      card(
        row(b('업무 정책'), btn('발행 이력', 'versions', 'history', 'link')),
        div(
          '',
          shortcut('clock-3', '근무 정책', '월~금 · 09:00~18:00', 'rules', 'blue', tag('적용 중', 'mint')) +
            shortcut(
              'calendar-days',
              '휴가 정책',
              '연차 · 반차 · 시간 단위',
              'leave-policy',
              'mint',
              tag('적용 중', 'mint'),
            ) +
            shortcut(
              'files',
              '결재 정책',
              '순차 결재 · 참조',
              'approval-policy',
              'peach',
              tag('적용 중', 'mint'),
            ),
        ),
      ),
  )
}
function recentChanges() {
  return div(
    '',
    changeRows
      .slice(0, 3)
      .map(([when, area, text, actor], j) =>
        line(
          flex(
            box(['users-round', 'key-round', 'files'][j], ['blue', 'lilac', 'peach'][j]),
            copy(text, actor + ' · ' + area),
          ),
          small(when.slice(0, 5)),
          'change' + j + 'menu',
        ),
      )
      .join(''),
  )
}
function records(ops = false) {
  const rows = ops ? eventRows : changeRows
  const headers = ops
    ? ['일시 (UTC)', '고객사', '작업 내용', '작업자', '결과']
    : ['일시', '구분', '변경 내용', '작업자']
  return div(
    'records' + (ops ? ' operations' : ''),
    div('logline loghead', headers.map((x) => '<span>' + x + '</span>').join('')) +
      rows
        .map(([when, area, text, actor, status], index) =>
          go(
            (ops ? 'event' : 'change') + index + 'menu',
            div('logtime', when) +
              div('logarea', area) +
              b(text) +
              div('logactor', actor) +
              (ops ? tag(status, 'logstatus ' + eventTone(status)) : '') +
              i('chevron-right', 15),
            'logline',
          ),
        )
        .join(''),
  )
}
function policy(id) {
  const k = ['rules', 'leave-policy', 'approval-policy'].indexOf(id)
  const body = [
    block('calendar-days', '근무 요일', checks(['월', '화', '수', '목', '금', '토', '일'], 5)) +
      block(
        'briefcase-business',
        '근무 형태',
        checks(['사무실', '재택', '외근']) + checks(['고정 출퇴근', '시차 출퇴근', '교대 근무'], 1),
        'mint',
      ) +
      block(
        'clock-3',
        '기본 근무표',
        two(inp('출근 시각', '09:00'), inp('퇴근 시각', '18:00')) +
          two(inp('휴게 시간', '12:00 ~ 13:00'), inp('하루 기준 근무', '480분')),
        'peach',
      ),
    block(
      'calendar-check',
      '허용 단위',
      checks(['하루', '반차', '반반차', '시간 단위']) +
        togg('근무 시간에 따라 휴가 분량 계산', '선택한 근무표에서 휴게 시간을 제외해요.', true),
    ) +
      block(
        'calendar-days',
        '휴가 종류',
        two(inp('표시 이름', '연차'), inp('휴가 코드', 'annual')) +
          checks(['유급 휴가', '잔여량 차감']) +
          two(sel('부여 기준', '연도별'), inp('기준일', '매년 1월 1일')),
        'mint',
      ),
    block(
      'workflow',
      '허용할 결재 방식',
      checks(['순차 결재', '병렬 합의', '대결·위임', '참조·열람']) +
        togg('금액별 결재선', '금액이 기준 이상인 문서에 결재자를 추가해요.', true),
    ) +
      block(
        'clipboard-check',
        '결재선 기준',
        two(inp('기준 금액', '1,000,000원'), sel('최종 결재자', '회사 대표')) +
          togg('휴가 기본 결재선 지정', '소속 팀의 조직장을 첫 결재자로 지정해요.', true),
        'mint',
      ),
  ][k]
  return adm(
    header('정책 설정', btn('발행 이력', 'versions', 'history')) +
      tabs(
        [
          ['rules', '근무 정책'],
          ['leave-policy', '휴가 정책'],
          ['approval-policy', '결재 정책'],
        ],
        id,
      ) +
      div(
        'policy',
        card(body) +
          card(
            title('building-2', '적용 범위'),
            facts([
              ['대상', '회사 전체'],
              ['발행 버전', 'v1'],
              ['적용일', '2026. 12. 01.'],
            ]),
            note('발행 전에는 구성원에게 기존 기준이 적용돼요.'),
            main('변경 내용 검토', 'publish', 'list-checks'),
          ),
      ),
    'rules',
  )
}
function admin(id) {
  if (['create-company', 'invalid', 'custom', 'review'].includes(id)) return registration(id)
  if (['issued', 'created'].includes(id)) return issued(id === 'created')
  if (['rules', 'leave-policy', 'approval-policy'].includes(id)) return policy(id)
  if (['members', 'org', 'permissions'].includes(id)) return members(id)
  if (id === 'groups') return groups()
  if (['company', 'data'].includes(id)) return company(id)
  // A company with a registered logo: it takes the company icon's square in the
  // sidebar and sits beside the company name in the mobile top bar.
  const logoBox = (size) =>
    div(`markbox lilac" role="img" aria-label="모래상자 로고" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px`, '모')
  const withLogo = (html) =>
    html
      .replace(/<div class="ico lilac">[^]*?<\/svg><\/div>/, logoBox(39))
      .replace('<b>모래상자 관리</b>', b(flex(logoBox(24), '모래상자 관리')))
  const theme = () =>
    withLogo(
      adm(
        header('테마·시간대', main('테마·시간대 변경', 'edit-theme', 'pencil')) +
          two(
            card(
              title('image', '회사 로고', 'peach'),
              flex(logoBox(64), copy('등록된 로고', 'PNG · 120×120px')),
              muted('PNG·JPG·WEBP, 1MB 이하. 메뉴 왼쪽 위 회사 이름 옆에 보여요.'),
              flex(btn('로고 변경', null, 'upload'), btn('삭제', null, '', 'link')),
            ),
            card(
              title('palette', '회사 테마'),
              hero('현재 테마', '라일락', '모래상자'),
              palette(),
              flex(main('기본 버튼', 'edit-theme'), tag('선택 상태')),
            ),
          ) +
          card(
            title('globe-2', '회사 시간대', 'mint'),
            facts([
              ['지역', '대한민국 · 서울'],
              ['표준 시간', 'UTC+09:00'],
              ['시간대 이름', 'Asia/Seoul'],
            ]),
            note('근태 기록과 일정, 정책 적용일에 이 시간대를 사용해요.'),
          ),
        'theme',
      ),
    )
  switch (id) {
    case 'ops':
      return companies()
    case 'events':
      return opsPage(
        header('운영 기록', btn('새로고침', 'events', 'refresh-cw'), '김민준 · UTC 기준') +
          card(
            row(
              b('12월 15일 화요일'),
              tabs(
                [
                  ['events', '전체'],
                  [null, '성공'],
                  [null, '거부'],
                  [null, '실패'],
                ],
                'events',
              ),
            ),
            records(true),
          ),
        'events',
      )
    case 'access':
      return modal(
        companies(),
        'ops',
        '회사 자료 접근',
        stack(
          flex(div('markbox lilac', '모'), copy('모래상자', 'sand.mingle.test')),
          note(
            '고객사 승인 없이 1:1 대화와 인사·계약 자료까지 열 수 있어요. 접근 사유와 조회·변경 내역을 모두 기록해요.',
            'peach',
            'shield-alert',
          ),
          inp('접근 사유', '관리자 요청에 따른 계정 상태 확인', 'area'),
          password('운영자 비밀번호'),
        ),
        footer('ops', '접근 시작', 'company'),
      )
    case 'company-edit':
      return modal(
        company('company'),
        'company',
        '고객사 수정',
        stack(
          inp('고객사 이름', '모래상자'),
          div('panel', facts([['기본 도메인', 'sand.mingle.test']])),
          inp('변경 사유', '고객사명 표기 정정', 'area'),
        ),
        footer('company'),
      )
    case 'status':
    case 'recover': {
      const stop = id === 'status'
      return modal(
        company('company'),
        'company',
        pages[id].name,
        stack(
          flex(
            div('markbox lilac', '모'),
            copy('모래상자', stop ? 'sand.mingle.test' : '김하늘 · min@sand.mingle.test'),
          ),
          note(
            stop
              ? '이용을 정지하면 현재 모든 구성원의 접속이 종료되고 재개할 때까지 로그인할 수 없어요.'
              : '이전 비밀번호와 로그인 세션이 만료돼요. 임시 비밀번호는 발급 후 한 번만 확인할 수 있어요.',
            stop ? 'pink' : 'peach',
            'shield-alert',
          ),
          inp('처리 사유', stop ? '이용 중단 요청 확인' : '본인 확인 후 복구 요청', 'area'),
        ),
        footer('company', stop ? '이용 정지' : '임시 비밀번호 재발급', 'company', '취소', stop),
      )
    }
    case 'home':
      return adminHome()
    case 'team':
      return modal(
        members(),
        'members',
        '팀 만들기',
        stack(inp('팀 이름', '서비스기획팀'), sel('상위 조직', '모래상자')),
        footer('members', '팀 만들기'),
        ' ',
        false,
        'narrow',
      )
    case 'roles':
    case 'issue': {
      const add = id === 'issue'
      return modal(
        members(),
        'members',
        add ? '새 계정 발급' : '소속·역할 관리',
        (add
          ? block(
              'user-round',
              '구성원 정보',
              two(inp('이름', '한가람'), inp('아이디', 'garam', '', '', '@sand.mingle.test')) +
                two(sel('사용자 유형', '정규직'), sel('직책', '팀원')),
            )
          : div(
              'block stack',
              memberProfile() +
                two(sel('직책', '디자이너'), sel('사용자 유형', '정규직')) +
                inp('업무 연락처', '디자인팀 내선 203'),
            )) +
          block('network', '팀과 소속', teamMembership(add), 'mint') +
          (add
            ? block(
                'briefcase-business',
                '인사 정보',
                two(inp('사번', 'M-2026-041'), sel('직급', '대리')) +
                  two(date('입사일', '2026. 12. 21.'), '') +
                  small('인사 관리에 첫 인사 기록으로 저장돼요. 인사 담당 권한이 있는 사람만 볼 수 있어요.'),
                'blue',
              )
            : '') +
          block('shield-check', '회사 권한', checks(['고객사 관리자', '인사 담당자'], 0), 'peach'),
        footer('members', add ? '계정 발급' : '변경 저장', add ? 'issued' : 'members'),
      )
    }
    case 'catalog':
      return catalogPage()
    case 'group-edit':
      return modal(
        groups(),
        'groups',
        '그룹 만들기',
        stack(
          inp('그룹 이름', '신제품 TF'),
          inp('설명', '신제품 출시 준비 · 2027년 3월까지'),
          search('구성원 이름 또는 팀 검색'),
          div(
            '',
            userRows
              .slice(0, 4)
              .map(([n, t, c], k) => line(person(n, t, c), i(k < 3 ? 'circle-check' : 'circle', 20)))
              .join(''),
          ),
          sel('그룹장', '김하늘'),
          note('그룹은 주소록에서 모든 구성원에게 보여요. 그룹에 넣어도 권한은 바뀌지 않아요.'),
        ),
        footer('groups', '만들기', 'groups'),
      )
    case 'catalog-edit':
      return modal(
        catalogPage(),
        'catalog',
        '직책 목록 변경',
        stack(
          row(inp('새 직책', '수석'), btn('추가', null, 'plus')),
          div(
            '',
            catalogRows
              .slice(0, 4)
              .map(([name], j) =>
                div('listrow', flex(small(String(j + 1)), b(name)) + flex(ic('chevron-up'), ic('chevron-down'), ic('x'))),
              )
              .join(''),
          ),
          note('이미 입력된 값은 그대로 유지돼요. 사용 중인 항목을 지워도 기존 기록은 바뀌지 않아요.'),
        ),
        footer('catalog', '변경 저장', 'catalog'),
      )
    case 'catalog-members':
      return modal(
        catalogPage(),
        'catalog',
        '팀원 · 3명',
        div(
          '',
          userRows
            .slice(1, 4)
            .map(([n, t, c]) => line(person(n, t.split(' ·')[0], c), btn('계정 관리', 'manage', '', 'link'), null))
            .join(''),
        ),
      )
    case 'manage':
      return modal(
        members(),
        'members',
        '계정 관리',
        stack(
          memberProfile(),
          div(
            '',
            shortcut('key-round', '임시 비밀번호 재발급', '기존 로그인 정보가 만료돼요.', 'members') +
              shortcut(
                'circle-pause',
                '계정 정지',
                '활성 세션을 종료하고 로그인을 차단해요.',
                'members',
                'peach',
              ) +
              shortcut('user-round-minus', '퇴사 처리', '소속과 권한을 해제해요.', 'members', 'pink'),
          ),
        ),
        div('actions single-action', btn('닫기', 'members', '', 'soft')),
        '',
        false,
        'manage-account',
      )
    case 'import':
      return modal(
        members(),
        'members',
        '계정 일괄 발급',
        stack(
          note('한 행에 한 사람씩 입력하세요. 관리자 권한은 발급 후 지정해요.'),
          shortcut('file-spreadsheet', '예시 양식', '아이디 · 이름 · 부서 · 사용자 유형 · 직책 · 인사 정보', null, 'mint', i('download')),
          note('사용자 유형·직책·직급은 회사 목록 이름으로 적어요. 사번·직급·입사일은 인사 담당자만 입력할 수 있어요.'),
          div('drop', box('upload') + b('파일을 선택하세요') + small('CSV 또는 XLSX · 1MB 이하 · 최대 40명')),
        ),
        footer('members', '입력 내용 확인', 'members'),
      )
    case 'domain':
      return adm(
        header('회사 도메인') +
          two(
            card(
              title('globe-2', '기본 도메인'),
              div(
                'panel',
                facts([
                  ['회사 주소', 'sand.mingle.test'],
                  ['내 로그인 아이디', 'min@sand.mingle.test'],
                ]),
              ),
              note('도메인을 포함한 아이디로 로그인해요.'),
            ),
            card(
              title('shield-check', '회사 보유 도메인', 'mint'),
              inp('확인할 도메인', 'example.org', 'hint'),
              main('소유 확인 시작', 'domain', 'arrow-right'),
            ),
          ),
        'domain',
      )
    case 'theme':
      return theme()
    case 'edit-theme':
      return modal(
        theme(),
        'theme',
        '테마·시간대 변경',
        stack(themeFields(), note('개인 강조색을 설정한 구성원은 선택한 색상을 유지해요.')),
        footer('theme'),
      )
    case 'versions':
      return modal(
        policy('rules'),
        'rules',
        '정책 발행 이력',
        stack(
          sel('정책 종류', '근무 정책'),
          div(
            'panel stack',
            between(b('v1 · 회사 전체'), tag('적용 중', 'mint')) +
              facts([
                ['발행자', '김하늘'],
                ['적용일', '2026. 12. 01.'],
                ['사유', '기본 근무표 적용'],
              ]),
          ),
        ),
        footer('rules', '정책 보기'),
      )
    case 'publish':
      return modal(
        policy('rules'),
        'rules',
        '정책 변경 검토',
        stack(
          note('모래상자 전체 구성원에게 적용돼요.', 'peach'),
          facts([
            ['기준 근무표', '고정 출퇴근'],
            ['출근 시각', '09:00 → 09:30'],
            ['퇴근 시각', '18:00 → 18:30'],
          ]),
          date('적용 시작일', '2027. 01. 01.'),
          inp('변경 사유', '근무 시간 조정 안내 반영'),
        ),
        footer('rules', '정책 발행', 'versions'),
      )
    case 'changes':
      return adm(
        header('변경 이력', btn('새로고침', 'changes', 'refresh-cw')) +
          card(
            row(
              filterSelect('전체'),
              btn('12월 1일 ~ 12월 15일', null, 'calendar-days'),
            ),
            records(),
          ),
        'changes',
      )
  }
}
