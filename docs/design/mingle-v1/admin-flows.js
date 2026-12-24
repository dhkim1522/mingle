// 관리 홈, 조직·계정, 회사 로고 및 인사 기록의 검토 단계.
function adminFlow(id) {
  const at = (to, html) => go(to, html)
  const hint = (x) => '<span class="weak">' + x + '</span>'
  const panels = (s) => div('inset', s)
  const badgeName = (name, sub, color, chip) =>
    flex(av(name, color), div('copy', div('member-tag', b(name) + chip) + small(sub)))
  const checkIcon = (on = true) => div('tick ' + (on ? 'on' : ''), on ? i('check', 13) : '')
  const peopleList = (arr, picked = []) =>
    div(
      'group-dialog',
      arr.map(([name, sub, c], j) => line(person(name, sub, c), checkIcon(picked.includes(j)))).join(''),
    )
  const orgPage = (active, section) => adm(accountHeader() + accountTabs(active) + section, 'members')
  const stateTag = (state) =>
    tag(state, state === '재발급 필요' ? 'pink' : state === '사용 중' ? 'mint' : 'peach')
  const expiredMembers = () =>
    orgPage(
      'members',
      card(
        row(b('구성원 1명'), search('이름 또는 아이디 검색'), at('members', filterSelect('재발급 필요'))),
        div(
          'memberrow',
          badgeName('한가람', '제품팀 · garam@sand.mingle.test', 'blue', stateTag('재발급 필요')) +
            btn('계정 관리', 'manage', '', 'soft'),
        ),
      ),
    )
  const groupPage = () =>
    orgPage(
      'groups',
      div(
        'split group-layout',
        card(
          row(b('그룹 · 3개'), btn('새 그룹', 'group-edit', 'plus')),
          search('그룹 검색'),
          div(
            '',
            groupRows
              .map(([name, desc, num, c], k) =>
                go(
                  null,
                  flex(box('users-round', c), copy(name, desc.replace(/ (\d)/g, ' $1'))) +
                    flex(tag(num, c), i('chevron-right', 16)),
                  'listrow' + (k ? '' : ' selected'),
                ),
              )
              .join(''),
          ),
        ),
        card(
          row(
            title('users-round', '신제품 TF'),
            flex(
              btn('구성원 편집', 'group-modify', 'pencil', 'soft'),
              btn('삭제', 'group-delete', '', 'link danger-text'),
            ),
          ),
          muted('신제품 출시 준비 · 2027년 3월까지'),
          div(
            'slim',
            userRows
              .slice(0, 3)
              .map(([n, t, c], j) => line(person(n, t, c), j === 0 ? tag('그룹장') : ''))
              .join(''),
          ),
        ),
      ),
    )
  const groupDialog = (editing) =>
    modal(
      groupPage(),
      'groups',
      editing ? '그룹 편집' : '새 그룹',
      stack(
        inp('그룹 이름', '신제품 TF'),
        inp('설명', '신제품 출시 준비 · 2027년 3월까지'),
        row(b('구성원'), tag('3명 선택')),
        search('이름 또는 팀 검색'),
        peopleList(userRows.slice(0, 4), [0, 1, 2]),
        sel('그룹장', '김하늘 · 제품팀'),
        note('모든 구성원이 주소록에서 이 그룹을 볼 수 있어요. 소속과 권한은 그대로 유지돼요.'),
      ),
      footer('groups', editing ? '저장' : '만들기', 'groups'),
    )
  const listPage = (kind = 'catalog') => {
    const ranks = kind === 'ranks'
    const choices = ranks
      ? [
          ['사원', 14],
          ['대리', 12],
          ['과장', 7],
          ['차장', 5],
          ['부장', 2],
        ]
      : [
          ['대표', 1],
          ['본부장', 2],
          ['팀장', 6],
          ['파트장', 4],
          ['팀원', 27],
        ]
    return orgPage(
      'catalog',
      card(
        row(
          title('user-round-check', '직책·직급·유형'),
          btn('목록 변경', ranks ? 'rank-edit' : kind === 'types' ? 'type-edit' : 'catalog-edit', 'pencil'),
        ),
        tabs(
          [
            ['catalog', '직책'],
            ['ranks', '직급'],
            ['types', '사용자 유형'],
          ],
          kind,
        ),
        muted(
          ranks
            ? '직급별 인원수만 표시해요. 개인별 직급은 권한이 있는 인사 담당자가 확인해요.'
            : kind === 'types'
              ? '구성원별 유형은 관리자와 인사 담당자만 볼 수 있어요.'
              : '직책은 주소록과 프로필에서 모든 구성원에게 보여요.',
        ),
        div(
          '',
          (kind === 'types'
            ? [
                ['정규직', 35],
                ['계약직', 5],
              ]
            : choices
          )
            .map(([name, n], j) =>
              go(
                kind === 'catalog' && j === 4 ? 'catalog-members' : null,
                flex(small(String(j + 1)), b(name)) +
                  flex(
                    ranks ? tag(n + '명', 'gray') : div('mini-link', tag(n + '명'), i('chevron-right', 16)),
                  ),
                'listrow',
              ),
            )
            .join(''),
        ),
      ),
    )
  }

  const listEditor = (kind = 'catalog') => {
    const [noun, example, items] = {
      catalog: ['직책', '수석', ['대표', '본부장', '팀장', '파트장', '팀원']],
      ranks: ['직급', '이사', ['사원', '대리', '과장', '차장', '부장']],
      types: ['사용자 유형', '계약직', ['정규직', '계약직']],
    }[kind]
    return modal(
      listPage(kind),
      kind,
      noun + ' 목록 변경',
      stack(
        div('addrow', inp('새 ' + noun, '예) ' + example, 'hint'), btn('추가', null, 'plus')),
        div(
          'slim',
          items
            .map((v, k, a) =>
              div(
                'listrow',
                flex(small(String(k + 1)), b(v)) +
                  flex(
                    k ? ic('chevron-up') : div('iconbtn', ''),
                    k < a.length - 1 ? ic('chevron-down') : div('iconbtn', ''),
                    ic('x'),
                  ),
              ),
            )
            .join(''),
        ),
        note('목록에서 삭제해도 기존 구성원의 기록은 유지돼요.'),
      ),
      footer(kind, '저장'),
      '',
      false,
      'narrow',
    )
  }
  const memberNames = () =>
    modal(
      listPage(),
      'catalog',
      '팀원 · 27명',
      stack(
        search('이름 또는 팀 검색'),
        div(
          'slim',
          [
            ['한가람', '제품팀', 'blue', '재발급 필요'],
            ['정다은', '디자인팀', 'mint', '첫 로그인 대기'],
            ['김서준', '제품팀', 'lilac', '사용 중'],
          ]
            .map(([n, t, c, s]) =>
              line(badgeName(n, t, c, stateTag(s)), btn('계정 관리', 'manage', '', 'link')),
            )
            .join(''),
        ),
        small('27명 중 3명 표시'),
        btn('더 보기', null, 'chevron-down', 'soft'),
      ),
      div('actions single-action', main('닫기', 'catalog')),
    )
  const teamRow = (extra, add = false, alone = add) =>
    div(
      'teamsel' + (alone ? ' alone' : ''),
      sel(extra ? '겸직 팀' : '주 소속 팀', extra || add ? '제품팀' : '디자인팀'),
      sel('팀 내 역할', extra || add ? '일반 구성원' : '조직장'),
      extra ? go('roles-single', i('x', 18), 'iconbtn remove') : alone ? '' : div('iconbtn off', ''),
    )
  const rolesForm = (add = false, single = false, scope = true) =>
    modal(
      members(),
      'members',
      add ? '새 계정 발급' : '소속·역할 관리',
      block(
        'user-round',
        '구성원 정보',
        (add
          ? two(inp('이름', '한가람'), inp('아이디', 'garam', '', '', '@sand.mingle.test'))
          : memberProfile() + inp('이름', '박솔')) +
          two(sel('직책', add ? '팀원' : '디자이너'), sel('사용자 유형', '정규직')) +
          (add
            ? inp('개인 이메일 (선택)', 'garam@example.com')
            : div('fold', i('chevron-right', 16), '주소록에 공개할 업무 연락처')),
      ) +
        block(
          'network',
          '팀과 소속',
          teamRow(false, add, add || single) +
            (!add && !single ? teamRow(true) : '') +
            btn('겸직 팀 추가', single ? 'roles' : null, 'plus', 'link'),
          'mint',
        ) +
        (add && scope
          ? block(
              'briefcase-business',
              '인사 정보 · 선택',
              two(inp('사번', 'M-2026-041'), sel('직급', '대리')) +
                date('입사일', '2026. 12. 21.') +
                small('세 항목을 모두 입력하면 제품팀으로 첫 인사 기록을 만들어요.'),
              'blue',
            )
          : add
            ? note('인사 정보 등록은 제품팀 인사 담당자에게 요청해 주세요.')
            : '') +
        block('shield-check', '회사 권한', checks(['고객사 관리자', '인사 담당자'], 0), 'peach'),
      footer(
        'members',
        add ? '발급 내용 확인' : '변경 내용 확인',
        add ? (scope ? 'issue-check' : 'limited-check') : single ? 'single-check' : 'roles-check',
      ),
    )
  const reviewAccount = (issuing, limited = false) => {
    const back = issuing ? (limited ? 'issue-limited' : 'issue') : limited ? 'roles-single' : 'roles'
    return modal(
      members(),
      back,
      issuing ? '발급 내용 확인' : '변경 내용 확인',
      stack(
        person(
          issuing ? '한가람' : '박솔',
          issuing ? 'garam@sand.mingle.test' : 'sol@sand.mingle.test',
          'pink',
        ),
        panels(
          facts([
            ['직책', issuing ? '팀원' : '디자이너'],
            ['사용자 유형', '정규직'],
            ['주 소속', issuing ? '제품팀 · 일반 구성원' : '디자인팀 · 조직장'],
            ['겸직', issuing || limited ? '없음' : '제품팀 · 일반 구성원'],
            ['회사 권한', '없음'],
          ]),
        ),
        issuing && !limited
          ? facts([
              ['사번', 'M-2026-041'],
              ['직급', '대리'],
              ['입사일', '2026. 12. 21.'],
            ])
          : '',
        issuing
          ? note(
              '임시 비밀번호는 발급 직후 한 번만 표시돼요. 72시간 안에 새 비밀번호를 설정해야 해요.',
              'peach',
            )
          : note('소속이나 권한이 바뀌면 해당 구성원은 다시 로그인해야 해요.'),
      ),
      footer(back, issuing ? '계정 발급' : '저장', issuing ? 'issued' : 'members', '이전'),
      '',
      false,
      'narrow',
    )
  }
  const bulk = (preview) =>
    modal(
      members(),
      'members',
      preview ? '발급 내용 확인' : '일괄 발급',
      preview
        ? stack(
            row(b('2명 중 1명 확인 필요'), tag('발급 대기', 'peach')),
            panels(
              stack(
                copy('2행 · 한가람', '제품팀 · 팀원 · 정규직'),
                small('M-2026-041 · 대리 · 2026. 12. 21.'),
              ),
            ),
            panels(
              stack(
                copy('3행 · 송지수', '디자인팀 · 팀원 · 정규직'),
                div('danger-text', '사번과 직급을 입력했어요. 입사일도 입력해 주세요.'),
              ),
            ),
            note('오류를 수정한 파일을 다시 선택해 주세요. 아직 발급된 계정은 없어요.', 'peach'),
          )
        : stack(
            shortcut(
              'file-spreadsheet',
              '예시 양식',
              'CSV · 아이디, 이름, 부서 외 5개 열',
              null,
              'mint',
              i('download'),
            ),
            facts([
              ['필수 3열', '아이디, 이름, 부서'],
              ['선택 2열', '사용자 유형, 직책'],
              ['인사 3열', '사번, 직급, 입사일'],
            ]),
            note(
              '기존 3열 양식도 사용할 수 있어요. 인사 정보는 담당 부서에 한해 세 항목을 함께 입력해 주세요.',
            ),
            at(
              'import-check',
              div('drop', box('upload') + b('파일 선택') + small('CSV 또는 XLSX · 1MB 이하 · 최대 40명')),
            ),
          ),
      preview
        ? footer('import', '파일 다시 선택', 'import', '이전')
        : footer('members', '입력 내용 확인', 'import-check'),
    )
  const recordForm = (empty) =>
    modal(
      people('hr-empty'),
      'hr-empty',
      '인사 정보 등록',
      stack(
        person('한가람', '제품팀 · 팀원', 'blue'),
        two(inp('사번', 'M-2026-041'), inp('부서', '제품팀')),
        two(sel('직급', empty ? hint('등록된 직급 없음') : '대리'), date('입사일', '2026. 12. 21.')),
        empty ? note('회사에 등록된 직급이 없어요. 조직 관리자에게 직급 등록을 요청해 주세요.', 'peach') : '',
        date('적용 시작일', '2026. 12. 21.'),
        inp('등록 사유', '최초 인사 정보 등록', 'area'),
        small('등록 사유와 처리자가 인사 이력에 남아요.'),
      ),
      empty
        ? div('actions', btn('취소', 'hr-empty', '', 'soft'), btn('등록', null, '', 'soft weak'))
        : footer('hr-empty', '등록', 'hr'),
    )

  const recordConflict = () =>
    modal(
      people('hr'),
      'hr',
      '발령·재직 정보 변경',
      stack(
        conflictNote('이윤서님이 먼저 수정했어요. 표시한 칸 2개를 확인해 주세요.'),
        person('한가람', '제품팀 · 팀원', 'blue'),
        two(inp('사번', 'M-2026-041'), conflictField(inp('부서', '고객경험팀'), '바꾸기 전 값 · 제품팀')),
        two(conflictField(sel('직급', '대리'), '이윤서님이 저장한 값 · 과장'), date('입사일', '2025. 03. 04.')),
        two(date('발령 적용일', '2026. 12. 23.'), date('퇴사일 (선택)', hint('연도. 월. 일.'))),
        inp('변경 사유', '정기 승진', 'area'),
        small('즉시 반영돼요. 권한과 계정 정지는 회사 관리자가 처리해요.'),
      ),
      footer('hr', '다시 저장', 'hr'),
    )

  const symbol = div('logo-sample', '모')
  const logoPage = (hasLogo) => {
    const page = adm(
      header('테마·시간대', main('테마·시간대 변경', 'edit-theme', 'pencil')) +
        two(
          card(
            title('image', '회사 로고', 'peach') +
              flex(
                hasLogo ? symbol : box('building-2'),
                copy(
                  hasLogo ? '모래상자 로고' : '등록된 로고가 없어요',
                  hasLogo ? 'PNG · 120 × 120px' : '정사각형 · 120 × 120px 이상 권장',
                ),
              ) +
              muted('PNG, JPG, WEBP · 1MB 이하') +
              div(
                'logo-actions',
                btn(hasLogo ? '로고 변경' : '로고 등록', 'logo-check', 'upload'),
                hasLogo ? btn('삭제', 'logo-remove', '', 'link danger-text') : '',
              ) +
              small('같은 회사의 관리 메뉴와 그룹웨어에만 표시돼요.'),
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
    )

    return hasLogo
      ? page
          .replace(box('building-2'), symbol)
          .replace('<b>모래상자 관리</b>', b(flex(symbol, '모래상자 관리')))
      : page
  }
  const logoCheck = (remove) =>
    modal(
      logoPage(remove),
      'theme',
      remove ? '회사 로고를 삭제할까요?' : '회사 로고 확인',
      stack(
        panels(
          flex(
            remove ? box('building-2') : symbol,
            copy('모래상자', remove ? '기본 회사 아이콘' : 'PNG · 120 × 120px'),
          ),
        ),
        muted(
          remove
            ? '관리 메뉴와 그룹웨어에 기본 아이콘이 표시돼요. 다시 사용하려면 로고를 새로 등록해 주세요.'
            : '관리 메뉴와 그룹웨어에 표시돼요. 로그인 화면에는 표시되지 않아요.',
        ),
      ),
      footer('theme', remove ? '삭제' : '로고 등록', remove ? 'logo-empty' : 'theme', '취소', remove),
      '',
      false,
      'narrow',
    )

  const pages = {
    home: adminHome,
    members: () => members(),
    org: () => members('org'),
    'org-order': () => members('org-order'),
    permissions: () => members('permissions'),
    'members-expired': expiredMembers,
    'type-edit': () => listEditor('types'),
    'single-check': () => reviewAccount(false, true),
    'limited-check': () => reviewAccount(true, true),
    'edit-theme': () =>
      modal(
        logoPage(true),
        'theme',
        '테마·시간대 변경',
        stack(themeFields(), note('개인 강조색을 설정한 구성원은 선택한 색상을 유지해요.')),
        footer('theme'),
      ),
    groups: groupPage,
    'group-edit': () => groupDialog(false),
    'group-modify': () => groupDialog(true),
    'group-delete': () =>
      modal(
        groupPage(),
        'groups',
        '그룹을 삭제할까요?',
        stack(
          panels(copy('신제품 TF', '구성원 3명')),
          muted('주소록에서 그룹이 사라져요. 기존 대화방과 구성원의 소속, 권한은 유지돼요.'),
        ),
        footer('groups', '그룹 삭제', 'groups', '취소', true),
        '',
        false,
        'narrow',
      ),
    catalog: () => listPage(),
    ranks: () => listPage('ranks'),
    types: () => listPage('types'),
    'catalog-edit': () => listEditor(),
    'rank-edit': () => listEditor('ranks'),
    'catalog-members': memberNames,
    roles: () => rolesForm(),
    'roles-single': () => rolesForm(false, true),
    'roles-check': () => reviewAccount(false),
    issue: () => rolesForm(true),
    'issue-limited': () => rolesForm(true, false, false),
    'issue-check': () => reviewAccount(true),
    register: () => recordForm(false),
    'register-empty': () => recordForm(true),
    'hr-conflict': recordConflict,
    import: () => bulk(false),
    'import-check': () => bulk(true),
    theme: () => logoPage(true),
    'logo-empty': () => logoPage(false),
    'logo-check': () => logoCheck(false),
    'logo-remove': () => logoCheck(true),
  }
  return Object.hasOwn(pages, id) ? div('admin-flow', pages[id]()) : null
}
