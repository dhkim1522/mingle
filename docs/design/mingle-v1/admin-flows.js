// 관리 홈, 조직 관리, 회사 로고 및 인사 기록의 검토 단계.
// 회사 설정 화면에서만 쓰는 모양이라 공통 스타일시트 대신 여기서 정의한다.
const HOLIDAY_CSS = `
.hd-card{ max-width: 680px; gap: 0;}
.hd-head{ display: flex; align-items: center; gap: 8px; margin-bottom: 8px;}
.hd-head h3{ margin: 0; font-size: 17px;}
.hd-head .btn{ margin-left: auto;}
.hd-row{ display: flex; align-items: center; gap: 12px; min-height: 57px;}
.hd-row + .hd-row{ border-top: 1px solid var(--stroke);}
.hd-row > b{ flex: 0 0 76px;}
.hd-row > small{ flex: 0 0 20px;}
.hd-name{ flex: 1; min-width: 0;}
.hd-row > .iconbtn{ margin-right: 3.5px;}
.hd-pair{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px;}
@media (max-width: 700px){ .hd-pair{ grid-template-columns: 1fr;}}
`
const COMPANY_CSS = `
.admin-flow .co-settings{align-items:start}
.admin-flow .co-facts{display:grid;margin-bottom:-10px}
.admin-flow .co-fact{display:grid;grid-template-columns:56px minmax(0,1fr) auto;gap:0 14px;align-items:center;min-height:60px;padding:8px 0}
.admin-flow .co-fact+.co-fact{border-top:1px solid var(--stroke)}
.admin-flow .co-value{min-width:0;overflow-wrap:anywhere}
.admin-flow .co-value>small{display:block;margin-top:2px}
.admin-flow .co-acts{display:flex;gap:16px}
.admin-flow .co-value .mark{display:block;width:48px;height:48px;border-radius:30%}
.admin-flow .inset .mark{width:48px}
.admin-flow .co-edit{align-items:start}
.admin-flow .co-edit>.muted{line-height:43px}
.admin-flow .co-edit>.co-value{grid-column:2/-1;display:grid;gap:8px}
.admin-flow .co-save{display:flex;justify-content:flex-end;gap:8px}
.admin-flow .co-now{display:grid;place-items:center;height:180px;border-radius:15px;background:#f7f8fc}
.admin-flow .co-now .mark{width:96px;height:96px;border-radius:30%}
.admin-flow .co-pick{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.admin-flow .co-tile{display:block;flex:none;box-sizing:border-box;border-radius:30%;background:white;box-shadow:0 0 0 1px var(--stroke)}
.admin-flow .co-crop{position:relative;height:216px;overflow:hidden;border-radius:16px;background:#e9ebf3}
.admin-flow .co-crop svg{position:absolute;top:50%;left:50%;width:176px;height:176px;transform:translate(-50%,-50%)}
.admin-flow .co-crop .co-out{overflow:visible;opacity:.38}
.admin-flow .co-crop .co-tile{box-shadow:0 0 0 2px #6451ce}
.admin-flow .co-zoom{display:flex;align-items:center;gap:14px;height:44px;margin-block:-10px;color:var(--muted)}
.admin-flow .co-zoom>div{position:relative;flex:1;height:4px;border-radius:2px;background:var(--stroke)}
.admin-flow .co-zoom>div::after{content:'';position:absolute;top:-8px;left:0;box-sizing:border-box;width:20px;height:20px;border:2px solid #6451ce;border-radius:50%;background:white}
.admin-flow .co-shells{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.admin-flow .co-shell{display:flex;align-items:center;justify-content:center;gap:10px;height:96px;margin-top:6px;border:1px solid var(--stroke);border-radius:12px;font-size:14.5px}
.admin-flow .co-shell .co-tile{width:34px;height:34px}
.admin-flow .co-shell.tall{flex-direction:column;gap:6px;font-size:12px}
.admin-flow .co-shell.tall .co-tile{width:40px;height:40px}
.admin-flow .co-record{display:grid;gap:10px;padding:14px;border-radius:12px;background:#f5f6fa}
.admin-flow .co-record>div{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:8px;align-items:center}
.admin-flow .co-record b{font-weight:600;overflow-wrap:anywhere}`
function adminFlow(id) {
  const at = (to, html) => go(to, html)
  const hint = (x) => '<span class="weak">' + x + '</span>'
  const panels = (s) => div('inset', s)
  const badgeName = (name, sub, color, chip) =>
    flex(av(name, color), div('copy', div('member-tag', b(name) + chip) + small(sub)))
  const orgPage = (active, section) => adm(accountHeader() + accountTabs(active) + section, 'members')
  const stateTag = (state) =>
    tag(state, state === '재발급 필요' ? 'pink' : state === '사용 중' ? 'mint' : 'peach')
  const expiredMembers = () =>
    orgPage(
      'members',
      card(
        memberFilters('전체 구성원', '1명', div('pc', at('members', filterSelect(tag('재발급 필요', 'pink')))) + filterIcon('members', true)),
        filterChips(['재발급 필요', 'pink', 'members']),
        go(
          'manage',
          badgeName('한가람', '제품팀 · garam@sand.mingle.test', 'blue', stateTag('재발급 필요')) +
            i('chevron-right', 16),
          'memberrow',
        ),
      ),
    )
  const groupPage = () =>
    orgPage(
      'groups',
      div(
        'split group-layout',
        card(
          row(flex(b('그룹'), tag('3개')), btn('새 그룹', 'group-edit', 'plus', 'link')),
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
        sel(counted('구성원', 3), '김하늘, 이윤서, 박솔'),
        sel('그룹장', '김하늘'),
        muted('모든 구성원이 주소록에서 볼 수 있어요.'),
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
        search('이름 또는 조직 검색'),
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
      sel(extra ? '겸직 조직' : '주 소속 조직', extra || add ? '제품팀' : '디자인팀'),
      sel('조직 내 역할', extra || add ? '구성원' : '조직장'),
      extra ? go('roles-single', i('x', 18), 'iconbtn remove') : alone ? '' : div('iconbtn off', ''),
    )
  // 휴대폰에서는 해제 버튼이 한 줄에만 있어도 네 칸의 너비를 같게 둔다.
  const sameWidth =
    '<style>@media(max-width:700px){.admin-flow .teamsel.teamsel{grid-template-columns:1fr 36px}.admin-flow .teamsel.teamsel>.field{grid-column:1}}</style>'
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
          '소속 조직',
          teamRow(false, add, add || single) +
            (!add && !single ? teamRow(true) + sameWidth : '') +
            btn('겸직 조직 추가', single ? 'roles' : null, 'plus', 'link'),
          'mint',
        ) +
        (add && scope
          ? block(
              'briefcase-business',
              '인사 정보 · 선택',
              two(sel('직급', '대리'), date('입사일', '2026. 12. 21.')),
              'blue',
            )
          : add
            ? note('인사 정보 등록은 제품팀 인사 담당자에게 요청해 주세요.')
            : '') +
        block('shield-check', '회사 권한', checks(['관리자', '인사 담당자'], 0), 'peach'),
      footer(
        'members',
        '다음',
        add ? (scope ? 'issue-check' : 'limited-check') : single ? 'single-check' : 'roles-check',
      ),
      steps('정보 입력', add ? '발급 확인' : '변경 확인'),
    )
  const reviewAccount = (issuing, limited = false) => {
    const back = issuing ? (limited ? 'issue-limited' : 'issue') : limited ? 'roles-single' : 'roles'
    return modal(
      members(),
      back,
      issuing ? '새 계정 발급' : '소속·역할 관리',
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
            ['주 소속', issuing ? '제품팀 · 구성원' : '디자인팀 · 조직장'],
            ['겸직', issuing || limited ? '없음' : '제품팀 · 구성원'],
            ['회사 권한', '없음'],
          ]),
        ),
        issuing && !limited
          ? facts([
              ['직급', '대리'],
              ['입사일', '2026년 12월 21일'],
            ])
          : '',
        issuing
          ? note(
              '임시 비밀번호는 발급 직후 한 번만 표시돼요. 72시간 안에 새 비밀번호를 설정해야 해요.',
              'peach',
            )
          : muted('저장하면 구성원이 다시 로그인해야 해요.'),
      ),
      footer(back, issuing ? '발급' : '저장', issuing ? 'issued' : 'members', '이전'),
      steps('정보 입력', issuing ? '발급 확인' : '변경 확인', true),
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
                small('대리 · 2026년 12월 21일'),
              ),
            ),
            panels(
              stack(
                copy('3행 · 송지수', '디자인팀 · 팀원 · 정규직'),
                div('danger-text', '인사 정보를 등록하려면 직급과 입사일을 모두 입력해 주세요.'),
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
              ['선택 3열', '사용자 유형, 직책, 사번'],
              ['인사 2열', '직급, 입사일'],
            ]),
            muted(
              '필수 열만 있는 양식도 사용할 수 있어요. 인사 정보는 담당 부서에 한해 직급과 입사일을 함께 입력해 주세요.',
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
        sel('부서', '제품팀'),
        two(sel('직급', empty ? hint('등록된 직급 없음') : '대리'), date('입사일', '2026. 12. 21.')),
        empty
          ? note('회사에 등록된 직급이 없어요.', 'peach').replace('">', '" style="align-items:center">').replace(
              /<\/div>$/,
              btn('직급 등록', 'ranks').replace('class="btn', 'style="margin-left:auto;background:var(--surface)" class="btn') +
                '</div>',
            )
          : '',
        small('입사일부터 적용돼요. 처리자가 인사 이력에 남아요.'),
      ),
      empty
        ? div('actions', btn('취소', 'hr-empty', '', 'soft'), btn('등록', null, '', 'soft weak'))
        : footer('hr-empty', '등록', 'hr'),
    )

  // 가로로 긴 로고를 처음 열었을 때. 전체가 정사각 안에 들어온다.
  const wide = `viewBox="-10 -114 330 330"><rect x="-10" width="330" height="102" fill="#fff"/>${drop}<text x="98" y="70" font-weight="800" font-size="52" letter-spacing="-2" fill="#14594a">모래상자</text></svg>`
  const tile = '<svg class="co-tile" ' + wide
  // Facts of the company, one line each, with what changes them at the end.
  const fact = (label, value, ...actions) =>
    div('co-fact', muted(label) + div('co-value', value) + (actions.length ? div('co-acts', actions.join('')) : ''))
  const change = (to, label = '변경') => btn(label, to, '', 'link')
  // 값을 바꾼 자리에서 저장한다. 창을 열지 않는다.
  const saveHere = () => div('co-save', btn('취소', 'theme', '', 'soft') + main('저장', 'theme'))
  const companyPage = ({ hasLogo = true, pending = false, naming = false, theme = 0 } = {}) => {
    const page = adm(
      header('회사 설정') +
        settingBar('theme') +
        `<style>${COMPANY_CSS}</style>` +
        div(
          'two co-settings',
          card(
            title('building-2', '회사 정보', 'peach') +
              div(
                'co-facts',
                (hasLogo
                  ? fact('로고', companyIcon, pen('logo-change'))
                  : fact(
                      '로고',
                      flex(mark, small('1MB 이하<br>정사각 이미지 권장')),
                      change('logo-check', '등록'),
                    )) +
                  (naming
                    ? fact('이름', '<div class="input"><div class="fieldval">모래상자</div></div>' + saveHere()).replace('co-fact', 'co-fact co-edit')
                    : fact('이름', '모래상자', pen('company-name'))) +
                  fact(
                    '도메인',
                    'sand.mingle.test' + (pending ? `<small>example.org ${tag('인증 대기', 'peach')}</small>` : ''),
                    change(pending ? 'domain-value' : 'domain', pending ? '이어서 연결' : '도메인 연결'),
                  ),
              ),
          ),
          card(
            title('palette', '테마·시간대') +
              stack(b('테마 색상'), go('edit-theme', palette(theme))) +
              sel('시간대', '서울 (한국 표준시)') +
              (theme ? saveHere() : ''),
          ),
        ),
      'theme',
    )
    return hasLogo ? page.replaceAll(mark, companyIcon) : page
  }
  // 공휴일은 켜고 끄고, 회사 휴무일은 창에서 고친다. 2027년 상반기를 예시로 쓴다.
  const holidays = () => {
    const rows = [
      ['1월 1일', '금', '신정'],
      ['2월 6일', '토', '설날 연휴'],
      ['2월 7일', '일', '설날'],
      ['2월 8일', '월', '설날 연휴'],
      ['2월 9일', '화', '대체공휴일'],
      ['3월 1일', '월', '삼일절'],
      ['5월 1일', '토', '노동절'],
      ['5월 3일', '월', '대체공휴일'],
      ['5월 5일', '수', '어린이날', false],
      ['5월 13일', '목', '부처님오신날'],
      ['6월 6일', '일', '현충일'],
      ['6월 11일', '금', '창립기념일', 'closure'],
    ]
    return adm(
      header('회사 설정') +
        settingBar('holidays') +
        `<style>${HOLIDAY_CSS}</style>` +
        div(
          'card hd-card',
          div(
            'hd-head',
            ic('chevron-left') + '<h3>2027년</h3>' + ic('chevron-right') + main('휴무일 추가', 'closure-add', 'plus'),
          ) +
            rows
              .map(([day, week, name, on = true]) =>
                div(
                  'hd-row',
                  b(day) +
                    small(week) +
                    div('hd-name', b(name)) +
                    (on === 'closure'
                      ? tag('회사 휴무일', 'mint') + ic('ellipsis', 'closure-edit')
                      : div('switch ' + (on ? 'on' : ''), '')),
                ),
              )
              .join(''),
        ),
      'theme',
    )
  }
  const closure = (editing) =>
    modal(
      holidays(),
      'holidays',
      editing ? '휴무일 수정' : '휴무일 추가',
      stack(
        inp('이름', editing ? '창립기념일' : '예) 창립기념일', editing ? '' : 'hint'),
        div('hd-pair', date('시작 날짜', editing ? '2027-06-11' : '연도-월-일') + date('끝 날짜', editing ? '2027-06-11' : '연도-월-일')),
        togg('매년 반복', '', editing),
        editing ? btn('삭제', 'holidays', '', 'link') : '',
      ),
      footer('holidays', editing ? '저장' : '추가'),
      '',
      false,
      'narrow',
    )
  const logoChange = () =>
    modal(
      companyPage(),
      'theme',
      '회사 로고 변경',
      stack(
        div('co-now', companyIcon),
        div('co-pick', btn('이미지 선택', 'logo-check', 'image') + btn('기본 로고 사용', null, 'rotate-ccw')),
      ),
      footer('theme'),
      '',
      false,
      'narrow',
    )
  const logoCheck = () =>
    modal(
      companyPage({ hasLogo: false }),
      'theme',
      '회사 로고 맞추기',
      stack(
        div('co-crop', '<svg class="co-out" ' + wide + tile) +
          div('co-zoom', i('minus', 18) + '<div></div>' + i('plus', 18)) +
          div(
            'co-shells',
            div('', small('PC') + div('co-shell tall', tile + b('모래상자'))) +
              div('', small('모바일') + div('co-shell', tile + b('모래상자'))),
          ),
      ),
      footer('theme', '등록'),
      '',
      false,
      'narrow',
    )
  const domainStart = () =>
    modal(
      companyPage(),
      'theme',
      '회사 도메인 연결',
      stack(inp('회사 보유 도메인', 'example.org', 'hint'), muted('인증한 도메인은 새 계정에만 적용돼요.')),
      footer('theme', '인증 값 받기', 'domain-value'),
    )
  const domainValue = () =>
    modal(
      companyPage({ pending: true }),
      'theme',
      'example.org 연결',
      stack(
        div('', '도메인 등록 업체의 DNS 설정에 아래 TXT 레코드를 추가해 주세요.'),
        div(
          'co-record',
          [
            ['이름', '_mingle.example.org'],
            ['값', 'mingle-verification=A1b2C3d4E5f6G7h8J9k0L1m2N3p4Q5r6S7t8U9v0'],
          ]
            .map(([label, value]) => div('', muted(label) + b(value) + div('iconbtn', i('copy', 16))))
            .join(''),
        ),
      ),
      footer('domain', '인증 확인', 'theme', '도메인 변경'),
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
    'edit-theme': () => companyPage({ theme: 1 }),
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
    import: () => bulk(false),
    'import-check': () => bulk(true),
    theme: () => companyPage(),
    holidays,
    'closure-add': () => closure(false),
    'closure-edit': () => closure(true),
    'logo-empty': () => companyPage({ hasLogo: false }),
    'company-name': () => companyPage({ naming: true }),
    domain: domainStart,
    'domain-value': domainValue,
    'logo-check': logoCheck,
    'logo-change': logoChange,
  }
  return Object.hasOwn(pages, id) ? div('admin-flow', pages[id]()) : null
}
