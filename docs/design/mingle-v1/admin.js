function companies() {
  const rows = [
    ['달빛정원', 'moon', 'mint'],
    ['모래상자', 'sand', 'lilac'],
  ]
  return opsPage(
    header('고객사 목록', main('고객사 등록', 'create-company', 'plus'), '플랫폼 운영') +
      div(
        'metrics',
        metric('운영 중', '2곳', 'building-2', 'mint', 'ops') +
          metric('개설 중', '0곳', 'clock-3', 'blue', 'ops') +
          metric('정지', '0곳', 'circle-pause', 'pink', 'ops'),
      ) +
      card(
        `<style>
@media(max-width:700px){.company-filter,.company-filter>.flex:last-child{width:100%}.company-filter>.flex:last-child{flex-wrap:nowrap}.company-filter .search{flex:1;width:auto}.company-filter .filter-select{flex:none}}
</style>` +
          div(
            'row company-filter',
            flex(b('전체 고객사'), tag('2곳')) +
              flex(search('고객사명 또는 도메인'), filterSelect('모든 상태')),
          ),
        div(
          '',
          rows
            .map(([name, slug, c]) =>
              line(
                flex(div('markbox ' + c, name[0]), copy(name, slug + '.mingle.test')),
                flex(div('pc', '라일락 · Asia/Seoul'), tag('운영 중', 'mint')),
                slug === 'sand' ? 'company' : null,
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
        invalid ? '영문 소문자·숫자·하이픈(-)만 쓸 수 있어요.' : '',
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
        invalid ? '마침표는 연달아 쓰거나 끝에 둘 수 없어요.' : '',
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
          ['회사 환경', '라일락 · Asia/Seoul'],
        ]),
    ),
    note('등록 직후 최고관리자의 임시 비밀번호를 한 번만 확인할 수 있어요.', 'peach', 'key-round'),
    password('플랫폼 운영자 비밀번호'),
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
  if (!ops)
    return modal(
      members(),
      'members',
      '계정 발급 완료',
      stack(
        flex(box('circle-check', 'mint'), copy('한가람 · 제품팀', '구성원')),
        div(
          'panel',
          facts([
            ['아이디', 'garam@sand.mingle.test'],
            ['개인 이메일', 'ga******@example.com'],
          ]),
        ),
        note(
          '개인 이메일로 비밀번호 설정 링크를 보냈어요.<br>발송 후 72시간 안에 설정할 수 있어요.',
          'lilac',
          'mail-check',
        ),
      ),
      div('actions single-action', main('완료', 'members')),
      '',
      false,
      'narrow',
    )
  const target = 'ops'
  return modal(
    companies(),
    target,
    '고객사 등록 완료',
    stack(
      flex(box('circle-check', 'mint'), copy('모아컴퍼니 · 김지우', '최고관리자')),
      div(
        'panel',
        facts([
          ['아이디', 'jiwoo@moa.mingle.test'],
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

// 회사 자료의 업무 묶음. 첫 줄만 ‘기록 상세’를 펼친 모습이다.
const companyTasks = [
  [
    '모바일 체험 신청 흐름 점검',
    '할 일 · 마감 12월 17일',
    [
      ['담당자', '이윤서'],
      ['팀', '제품팀'],
      ['프로젝트', '홈페이지 개편'],
      ['등록자', '김하늘'],
      ['시작일', '없음'],
      ['설명', '없음'],
    ],
  ],
  ['자주 묻는 질문 업데이트', '할 일 · 마감 12월 18일'],
]
// 넓은 자리에서는 값을 반대쪽 끝이 아니라 이름 바로 옆에 둔다.
const readFacts = (at) => `${at}{grid-template-columns:max-content minmax(0,1fr);column-gap:24px}
${at}>.between{display:contents}
${at} b{text-align:left}`
const recordStyle = `<style>
.record-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.record-find{display:flex;align-items:center;gap:8px;flex:1 1 400px;min-width:0}
.record-find .search{margin-left:auto;width:210px}
.record-find .filter-select,.record-find .tag{flex:none}
.company-record{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 14px;align-items:start}
.record-more{grid-column:2/-1}
.record-toggle{display:inline-flex;align-items:center;gap:4px;color:var(--main);font-size:13px;font-weight:560}
${readFacts('.record-more .facts')}
.record-more .panel{width:fit-content;max-width:min(100%,640px);margin-top:10px}
@media(max-width:700px){.record-tabs,.record-find{width:100%}.record-find{flex-basis:100%}.record-find .search{flex:1;width:auto}.record-tabs .tabs{display:grid;grid-template-columns:1.35fr repeat(6,1fr);width:100%}.record-tabs .tabs>div{padding-inline:0}}
</style>`
// 모바일에서 제목 아래 검색과 상태 선택을 한 줄에 둔다.
const memberFilters = (name, count, select) =>
  `<style>
@media(max-width:700px){.member-filters{display:grid;grid-template-columns:minmax(0,1fr) auto}.member-filters>.flex:first-child{grid-column:1/-1}.member-filters .search{width:auto}}
</style>` + div('row member-filters', flex(b(name), tag(count)) + search('이름·아이디 검색') + select)
function company(id) {
  const data = id === 'data'
  const name = flex(
    div('markbox lilac', '모'),
    copy('모래상자', 'sand.mingle.test'),
    tag('운영 중', 'mint'),
  )
  if (data)
    return opsPage(
      header('회사 자료', btn('나가기', 'company', 'log-out')) +
        note('플랫폼 운영자 · 모래상자 열람 중 · 남은 시간 9분 54초', 'peach', 'shield-alert') +
        name +
        card(
          div(
            'record-bar',
            div(
              'record-tabs',
              tabs(
                ['구성원', '대화', '업무', '결재', '근태', '인사', '설정'].map((label) => [
                  label === '업무' ? 'data' : null,
                  label,
                ]),
                'data',
              ),
            ) + div('record-find', filterSelect('업무') + tag('2건') + search('검색')),
          ),
          div(
            '',
            recordStyle +
              companyTasks
              .map(([label, desc, detail]) =>
                div(
                  'listrow company-record',
                  box('file-text', 'blue') +
                    copy(label, desc) +
                    btn('수정', 'data-edit') +
                    div(
                      'record-more',
                      `<span class="record-toggle">${i(detail ? 'chevron-down' : 'chevron-right', 14)}기록 상세</span>` +
                        (detail ? div('panel', facts(detail)) : ''),
                    ),
                ),
              )
              .join(''),
          ),
        ),
    )
  return opsPage(
    header('고객사 상세', btn('고객사 목록', 'ops', 'arrow-left')) +
      name +
      div(
        'two company-info',
        card(
          `<style>${readFacts('.company-info .facts')}
@media(min-width:1061px){.company-info>.card:first-child{grid-template-rows:auto minmax(0,1fr);align-content:stretch}.company-info .facts{align-content:stretch;grid-auto-rows:1fr;align-items:center}}
</style>` + between(title('building-2', '회사 정보'), pen('company-edit')),
          facts([
            ['로그인 도메인', 'sand.mingle.test'],
            ['시간대', 'Asia/Seoul'],
            ['회사 테마', '라일락'],
          ]),
        ),
        card(
          title('shield-check', '운영 관리'),
          div(
            '',
            shortcut('building-2', '회사 자료 열람', '10분 동안 열람', 'access', 'blue') +
              shortcut('key-round', '최고관리자 복구', '로그인 정보 재발급', 'recover', 'peach') +
              shortcut('circle-pause', '운영 정지', '모든 구성원 접속 종료', 'status', 'pink'),
          ),
        ),
      ),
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
function accountTabs(active) {
  const phone = innerWidth <= 700
  return div(
    'categories',
    tabs(
      [
        ['members', phone ? '구성원' : '전체 구성원'],
        ['org', '조직'],
        ['permissions', '권한'],
        ['catalog', phone ? '목록' : '직책·직급·유형'],
        ['groups', '그룹'],
      ],
      active,
    ),
  )
}
const accountHeader = () =>
  header(
    '조직 관리',
    flex(btn('일괄 발급', 'import', 'file-spreadsheet'), main('계정 발급', 'issue', 'user-round-plus')),
  )
// Kept with these screens so that the shared stylesheet, and every other screen, stays the same.
const ORG_ORDER_CSS = `
.orgfoot{display:flex;gap:8px;margin-top:12px}.orgfoot .btn{flex:1;justify-content:center}
.orgfoot.end{justify-content:flex-end}.orgfoot.end .btn{flex:none}
.orgsort>div{display:flex;align-items:center;gap:8px;min-height:48px;border-radius:12px;padding-right:10px;font-weight:600}
.orgsort>.nested{margin-left:26px}
.orgsort>.held{outline:2px solid var(--violet);background:#fff;box-shadow:0 10px 26px #2a2f5540}
.orgsort .orggrip{width:44px;height:44px;display:grid;place-items:center;color:var(--muted)}`
const organizationOrder = () =>
  div(
    'orgsort',
    [
      ['경영지원본부', true],
      ['인사팀', false, 'nested'],
      ['재무팀', false, 'nested'],
      ['연구소', false, 'held'],
      ['디자인팀'],
      ['제품팀'],
    ]
      .map(([name, division, state = '']) =>
        div(state, div('orggrip', i('grip-vertical', 17)) + i(division ? 'building-2' : 'users-round', 17) + name),
      )
      .join(''),
  )
function organizationTree(active) {
  const mobile = innerWidth <= 700
  const rows = [
    ['경영지원본부', 'division', 0],
    ['인사팀', 'team', 0, true],
    ['재무팀', 'team', 0, true],
    ['디자인팀', 'team', 2],
    ['연구소', 'team', 0],
    ['제품팀', 'team', 2],
  ]
  return div(
    'orgtree',
    mobile
      ? go('members', '모래상자 3', 'treerow' + (!active ? ' selected' : ''))
      : orgRoot(!active, 'members'),
    rows
      .map(([name, type, count, nested]) => {
        const icon = type === 'division' ? 'building-2' : 'users-round'
        const label = flex(nested ? i('corner-down-right', 15) : '', i(icon, 17), name)
        return go(
          name === '연구소' ? 'org' : null,
          mobile ? name + ' ' + count : between(label, small(count + '명')),
          'treerow' + (active && name === '연구소' ? ' selected' : ''),
        )
      })
      .join(''),
  )
}
function members(id = 'members') {
  const sorting = id === 'org-order'
  const org = id === 'org' || sorting,
    role = id === 'permissions'
  return adm(
    (org ? `<style>${ORG_ORDER_CSS}</style>` : '') +
      accountHeader() +
      accountTabs(sorting ? 'org' : id) +
      div(
        'split',
        card(
          row(
            title('network', '조직'),
            sorting ? small('같은 단계끼리 옮겨요') : btn('새 조직', 'team', 'plus', 'link'),
          ),
          sorting ? organizationOrder() : organizationTree(org),
          sorting
            ? div('orgfoot end', btn('취소', 'org', '', 'soft') + main('완료', 'org'))
            : org
              ? div('orgfoot', btn('조직 편집', 'team-edit') + btn('순서 바꾸기', 'org-order'))
              : '',
        ),
        cardList(),
      ),
    'members',
  )
  function cardList() {
    return card(
      memberFilters(
        org ? '연구소' : role ? '관리 권한' : '전체 구성원',
        org ? '0명' : '3명',
        filterSelect('모든 상태'),
      ),
      role
        ? ''
        : org
          ? muted('조직장 미지정 · 상위 조직 모래상자')
          : '',
      org
        ? div('center', box('users-round') + b('구성원이 없어요'))
        : div(
            '',
            userRows
              .slice(0, 3)
              .map(([n, team, c], j) =>
                go(
                  j === 2 ? 'manage' : null,
                  flex(
                    av(n, c),
                    div(
                      'copy',
                      flex(b(n), j === 0 ? tag('최고관리자') : '') +
                        small(
                          role
                            ? ['관리자 · 조직장', '인사 담당자', '조직장'][j]
                            : j === 2
                              ? '디자인팀 · 제품팀 · sol@sand.mingle.test'
                              : ['min', 'yun'][j] + '@sand.mingle.test · ' + team.split(' ·')[0],
                        ),
                    ),
                  ) +
                    i('chevron-right', 16),
                  'memberrow',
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
// 관리 홈의 구성원 지표와 회사 주소 줄. 이 화면에서만 쓴다.
const HOME_CSS = `.homemetrics{ grid-auto-flow: row; grid-template-columns: repeat(4, 1fr);} .homemetrics em{ display: block; margin-top: 3px; font-style: normal; font-size: 12.5px; font-weight: 600; color: #b02c60;} .homedomain{ display: flex; align-items: center; gap: 4px; margin-top: -12px; color: #626b8b;} @media (max-width: 700px){ .homemetrics{ grid-template-columns: 1fr 1fr;} .homedomain{ margin-top: -8px;}}`
function memberStatus() {
  const list = [
    ['사용 중', '36명', 'user-round-check', 'mint'],
    ['첫 로그인 대기', '2명', 'clock-3', 'peach'],
    ['재발급 필요', '1명', 'triangle-alert', 'pink'],
    ['이용 정지', '1명', 'lock-keyhole', 'pink'],
  ]
  return div(
    'stack',
    `<style>${HOME_CSS}</style>`,
    row(
      div('flex', b('구성원 40명'), small('퇴사 0명')),
      btn('구성원 보기', 'members', 'arrow-right', 'link'),
    ),
    div(
      'metrics homemetrics',
      list
        .map(([k, n, icon, c], j) =>
          metric(k, n, icon, c, j === 2 ? 'members-expired' : 'members').replace(
            /<\/div>$/,
            (j === 2 ? '<em>임시 비밀번호 만료</em>' : '') + '</div>',
          ),
        )
        .join(''),
    ),
  )
}
function adminHome() {
  return adm(
    header(
      '관리 홈',
      flex(btn('일괄 발급', 'import', 'file-spreadsheet'), main('계정 발급', 'issue', 'user-round-plus')),
    ) +
      go('theme', '모래상자 · sand.mingle.test' + i('chevron-right', 14), 'homedomain') +
      memberStatus() +
      two(
        card(row(b('최근 변경'), btn('전체 보기', 'changes', 'arrow-right', 'link')), recentChanges()),
        card(
        b('업무 정책'),
        div(
          '',
          shortcut('clock-3', '근무 시간', '월~금 · 09:00 ~ 18:00', 'rules', 'blue', tag('발행됨', 'mint')) +
            shortcut(
              'calendar-days',
              '휴가',
              '연차 · 반차 · 시간 단위',
              'leave-policy',
              'mint',
              tag('발행됨', 'mint'),
            ) +
            shortcut(
              'files',
              '결재선',
              '순차 결재 · 참조',
              'approval-policy',
              'peach',
              tag('발행됨', 'mint'),
            ),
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
            box(['users-round', 'key-round', 'file-text'][j], ['blue', 'lilac', 'peach'][j]),
            copy(text, actor + ' · ' + area),
          ),
          small(when.replace(/ 오[전후].*/, '')),
          'change' + j + 'menu',
        ),
      )
      .join(''),
  )
}
// 운영 기록에서만 써서 원본 안에 둔다.
const operationsStyle = `<style>
.operations .logline{grid-template-columns:23% 18% 1fr 12% 16px}
.operations .logline:not(.loghead){min-height:62px}
.operations .logline b small{display:block;margin-top:2px}
.operations .logstatus{justify-self:start}
@media(max-width:700px){
.operations .logline{grid-template-columns:auto 1fr auto 15px;grid-template-areas:'action action result arrow' 'time area result arrow'}
.operations .logline:not(.loghead){min-height:78px}
}
</style>`
function records(ops = false) {
  const headers = ops
    ? ['처리 일시', '고객사', '처리 내용', '처리 결과']
    : ['일시', '구분', '변경 내용', '작업자']
  const rows = ops
    ? eventRows.map(([when, area, text, status, reason]) => [
        when,
        area,
        `<b>${text}${reason ? small(reason) : ''}</b>` + tag(status, 'logstatus ' + eventTone(status)),
      ])
    : changeRows.map(([when, area, text, actor]) => [when, area, b(text) + div('logactor', actor)])
  return div(
    'records' + (ops ? ' operations' : ''),
    (ops ? operationsStyle : '') +
      div('logline loghead', headers.map((x) => '<span>' + x + '</span>').join('')) +
      rows
        .map(([when, area, rest], index) =>
          go(
            (ops ? 'event' : 'change') + index + 'menu',
            div('logtime', when) + div('logarea', area) + rest + i('chevron-right', 15),
            'logline',
          ),
        )
        .join(''),
  )
}
// 관리자 메뉴마다 화면을 탭으로 나눈다. 근태와 결재는 따로 검토하고 발행한다.
const settingTabs = [
  [
    ['theme', '회사 정보'],
    ['holidays', '휴일'],
  ],
  [
    ['rules', '근무 시간'],
    ['leave-policy', '휴가'],
    ['attendance-check', '출퇴근 제한'],
  ],
  [
    ['approval-policy', '결재선'],
    ['approval-forms', '결재 양식'],
  ],
  [['changes', '변경 이력']],
]
const settingBar = (id) =>
  tabs(settingTabs.find((group) => group.some(([tab]) => tab === id)), id).replace(
    'class="tabs"',
    'class="tabs setting-tabs"',
  ) + '<style>@media(max-width:700px){.setting-tabs{width:100%}}</style>'
const companyNetworks = [
  ['본사', '203.0.113.10'],
  ['부산 지점', '198.51.100.0/28'],
]
function attendanceCheck(on = true) {
  const list = companyNetworks
    .map(([name, address]) => shortcut('wifi', name, address, 'attendance-check-edit', 'mint'))
    .join('')
  const limit = (label, to, state = '') => row(flex(b(label), state ? tag(state, 'gray') : ''), go(to, '', 'switch' + (on && !state ? ' on' : '')))
  return adm(
    header('근태 설정') +
      settingBar('attendance-check') +
      '<style>.ip-list{padding-left:16px}.gps{padding-top:17px;border-top:1px solid var(--stroke)}.gps b{color:var(--muted)}.gps .switch{opacity:.5}</style>' +
      div(
        'policy',
        card(
          limit('IP 출퇴근 제한', on ? 'attendance-check-off' : 'attendance-check-confirm'),
          on
            ? div(
                'stack ip-list',
                row(flex(b('허용 IP 대역'), tag('2개')), btn('IP 추가', 'attendance-check-add', 'plus', 'link')) + div('', list),
              )
            : '',
          div('gps', limit('GPS 출퇴근 제한', null, '준비 중')),
        ),
      ),
    'rules',
  )
}
const addressField = (value, hint) =>
  '<style>.ip-field .btn{min-height:36px;margin:-6px -8px -6px 0;padding:0 12px;border:0;background:#f5f6fb;font-size:13px}</style>' +
  div('field ip-field', '<strong>IP 주소</strong>' + div('input ' + hint, div('fieldval', value) + btn('현재 IP 설정')))
const radios = (items) =>
  div(
    'chips',
    items.map((x, j) => flex(`<span class="tick" style="border-radius:50%${j ? '' : ';border:5px solid var(--violet)'}"></span>`, x)).join(''),
  )
// 근무·휴가 적용 대상. 회사 전체는 누르면 바로, 조직은 여러 개 고르고 목록을 닫으면 적용한다.
const scopeCard = (open) =>
  div(
    'card stack',
    `<style>.scope-card{overflow:visible}.scope-card .pk-field{max-width:360px}.scope-card .field>strong{display:none}${open ? '' : '.scope-card .pk-field>.field .input>svg{transform:none}'}.scope-card hr{border:0;border-top:1px solid var(--stroke);margin:4px 10px}.scope-card .pk-row>.tick{flex:none}@media(max-width:700px){.scope-card .pk-field{max-width:none}}</style>` +
      title('sliders-horizontal', '근무·휴가 적용 대상') +
      go(
        open ? 'rules' : 'rules-scope',
        pickField(
          '',
          open ? '제품팀, 디자인팀' : '회사 전체',
          open
            ? div(
                'pk-box pk-float',
                div('pk-row', b('회사 전체')) +
                  '<hr>' +
                  ['제품팀', '디자인팀', '개발팀', '경영지원팀']
                    .map((name, j) => div('pk-row', tick('', j < 2) + b(name)))
                    .join(''),
              )
            : '',
        ),
      ),
  ).replace('card stack', 'card stack scope-card')
const leaveTypes = [
  ['연차', '유급 · 매년 15일', 'calendar-check', 'mint'],
  ['보상 휴가', '유급 · 직접 부여', 'calendar-check', 'mint'],
  ['병가', '무급 · 증빙 파일 필수', 'calendar-days', 'gray'],
  ['경조 휴가', '유급 · 증빙 파일 필수', 'calendar-days', 'gray'],
  ['예비군 훈련', '유급 · 증빙 파일 선택', 'calendar-days', 'gray'],
]
const leaveType = () =>
  modal(
    policy('leave-policy'),
    'leave-policy',
    '휴가 종류 변경',
    stack(
      inp('휴가 이름', '병가'),
      segment(
        '증빙 파일',
        [['받지 않음'], ['선택'], ['필수']],
        '필수',
      ),
      checks(['유급 휴가', '남은 휴가에서 차감'], 0),
      div('remove-type', '<style>.remove-type{display:grid;justify-items:center}.remove-type .btn{color:#b7304c}</style>' + btn('종류 삭제', 'leave-policy', '', 'link')),
    ),
    footer('leave-policy', '적용'),
  )
function policy(id, open = false) {
  const k = ['rules', 'leave-policy', 'approval-policy'].indexOf(id)
  const approval = id === 'approval-policy'
  const body = [
    block('calendar-days', '근무 요일', checks(['월', '화', '수', '목', '금', '토', '일'], 5)) +
      block(
        'briefcase-business',
        '근무 형태',
        radios(['고정 출퇴근', '시차·유연근무', '교대·야간']),
        'mint',
      ) +
      block(
        'clock-3',
        '기본 근무표',
        between(b('고정 출퇴근'), tag('하루 8시간', 'gray')) +
          two(sel('출근 시각', '09:00'), sel('퇴근 시각', '18:00')) +
          `<div style="position:relative">${two(sel('휴게 1 시작', '12:00'), sel('휴게 1 종료', '13:00'))}<small style="position:absolute;top:0;right:4px;color:var(--deep);font-weight:600">휴게 1 삭제</small></div>`,
        'peach',
      ),
    block(
      'calendar-check',
      '허용 단위',
      checks(['하루', '반차', '반반차', '시간 단위']) +
        togg('근무 시간에 따라 휴가 분량 계산', '선택한 근무표에서 휴게 시간을 제외해요.', true),
    ) +
      div(
        'block stack',
        between(title('calendar-days', '휴가 종류', 'mint'), btn('종류 추가', 'leave-type', 'plus', 'soft')) +
          div('', leaveTypes.map(([name, text, icon, tone]) => shortcut(icon, name, text, 'leave-type', tone)).join('')),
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
          togg('휴가 기본 결재선 지정', '소속 조직의 조직장을 첫 결재자로 지정해요.', true),
        'mint',
      ),
  ][k]
  return adm(
    header(id === 'approval-policy' ? '결재 설정' : '근태 설정') +
      settingBar(id) +
      (approval ? '' : scopeCard(open)) +
      div(
        'policy',
        card(body) +
          card(
            approval ? title('building-2', '적용 범위') : title('list-checks', '정책 발행'),
            facts([
              ...(approval ? [['대상', '회사 전체']] : []),
              ['발행 버전', 'v1'],
              ['적용일', '2026년 12월 1일'],
            ]),
            note('발행 전에는 구성원에게 기존 기준이 적용돼요.'),
            main('변경 내용 검토', 'publish', 'list-checks'),
          ),
      ),
    id === 'approval-policy' ? id : 'rules',
  )
}
// 발행 전 확인: 바뀐 항목 표와 접힌 나머지 항목. 이 화면에서만 쓴다.
const POLICY_REVIEW_CSS = `
.pdmeta{display:grid;grid-template-columns:auto 1fr;gap:8px 20px}
.pdsec{display:grid;gap:12px;border-top:1px solid var(--stroke);padding-top:20px;margin-top:6px}
.pdtable{border:1px solid var(--stroke);border-radius:14px;overflow:hidden}
.pdrow{display:grid;grid-template-columns:1.1fr 1.3fr 18px 1.3fr;align-items:center;gap:12px;padding:13px 17px}
.pdrow+.pdrow{border-top:1px solid var(--stroke)}
.pdrow.head{padding-block:9px;background:var(--surface);color:var(--muted);font-size:13px}
.pdrow b{font-weight:600}.pdrow small{display:block}.pdrow .new{color:var(--deep)}
.pdrow s{text-decoration-thickness:1.5px}.pdrow svg{color:var(--muted)}
.pdmore{display:flex;align-items:center;gap:6px;min-height:44px;color:var(--muted)}
@media (max-width:600px){
.pdrow{grid-template-columns:fit-content(50%) 16px 1fr;gap:4px 8px;padding:12px 14px}
.pdrow.head{display:none}.pdrow.head+.pdrow{border-top:0}
.pdrow>:first-child{grid-column:1/-1}.pdrow small{display:inline;margin-left:6px}}`
function policyReview() {
  const section = (name, changes, same) =>
    div(
      'pdsec',
      between(`<h3>${name} · 회사 전체</h3>`, tag(changes.length + '개 변경', 'gray')) +
        div(
          'pdtable',
          div('pdrow head', '<span>항목</span><span>기존 v1</span><span></span><span>변경 후</span>') +
            changes
              .map(([item, scope, before, after]) =>
                div(
                  'pdrow',
                  div('', b(item) + (scope ? small(scope) : '')) +
                    muted(before) +
                    i('arrow-right', 16) +
                    `<b class="new">${after}</b>`,
                ),
              )
              .join(''),
        ) +
        div('pdmore', `그대로인 항목 ${same}개` + i('chevron-down', 16)),
    )
  return modal(
    policy('rules'),
    'rules',
    '발행 전 확인',
    `<style>${POLICY_REVIEW_CSS}</style>` +
      div(
        'pdmeta',
        muted('적용 시작일') +
          div('', '2027년 3월 2일 (Asia/Seoul)') +
          muted('변경 사유') +
          div('', '근무 기준 정리'),
      ) +
      section(
        '근무 시간',
        [
          ['근무 요일', '', '월 · 화 · 수 · 목 · 금 · <s>토</s>', '월 · 화 · 수 · 목 · 금'],
          ['출근 가능 시간', '시차·유연근무', '08:00 ~ 10:00', '07:00 ~ 10:00'],
        ],
        6,
      ) +
      section(
        '휴가',
        [
          ['휴가 중복 신청', '', '허용 안 함', '허용'],
          ['이월 상한', '연차', '1일', '5일'],
        ],
        5,
      ),
    footer('rules', '정책 발행', 'rules', '편집으로'),
  )
}
const operated = () =>
  row(flex(div('markbox lilac', '모'), copy('모래상자', 'sand.mingle.test')), tag('운영 중', 'mint'))
function admin(id) {
  if (['create-company', 'invalid', 'custom', 'review'].includes(id)) return registration(id)
  if (['issued', 'created'].includes(id)) return issued(id === 'created')
  if (['rules', 'leave-policy', 'approval-policy'].includes(id)) return policy(id)
  if (id === 'leave-type') return leaveType()
  if (id === 'rules-scope') return policy('rules', true)
  if (['members', 'org', 'org-order', 'permissions'].includes(id)) return members(id)
  if (['company', 'data'].includes(id)) return company(id)
  switch (id) {
    case 'ops':
      return companies()
    case 'events':
      return opsPage(
        header('운영 기록') +
          card(
            row(
              muted('최근 30일 · Asia/Seoul'),
              flex(
                filterSelect('모든 고객사'),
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
            ),
            records(true),
          ),
        'events',
      )
    case 'access':
      return modal(
        company('company'),
        'company',
        '회사 자료 접근',
        stack(
          operated(),
          note(
            '1:1 대화와 인사 기록을 포함한 회사 자료를 고객사 승인 없이 열람할 수 있어요. 사유와 모든 접근·변경을 기록해요.',
            'peach',
            'shield-alert',
          ),
          inp('접근 사유', '업무 화면 오류 문의 확인'),
          password('플랫폼 운영자 비밀번호 재확인'),
        ),
        footer('company', '접근 시작', 'data'),
      )
    case 'data-edit':
      return modal(
        company('data'),
        'data',
        '일정 수정',
        stack(
          b('출시 전 최종 검토'),
          inp('일정 제목', '출시 전 최종 검토'),
          date('시작', '2026. 12. 18. 오후 2:00'),
          date('종료', '2026. 12. 18. 오후 2:30'),
          inp('변경 사유', '회의 시간 정정 요청'),
        ),
        footer('data'),
      )
    case 'company-edit':
      return modal(
        company('company'),
        'company',
        '고객사 수정',
        stack(
          operated(),
          inp('고객사 이름', '모래상자'),
          sel('기준 시간대', 'Asia/Seoul'),
          sel('테마', '라일락'),
          inp('변경 사유', '고객사명 표기 정정'),
          password('플랫폼 운영자 비밀번호 재확인'),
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
          operated(),
          note(
            stop
              ? '이용을 정지하면 현재 모든 구성원의 접속이 종료되고 재개할 때까지 로그인할 수 없어요.'
              : '모래상자 최고관리자의 비밀번호를 초기화하고 모든 기기에서 로그아웃해요. 본인임을 확인한 뒤 진행해 주세요.',
            stop ? 'pink' : 'peach',
            'shield-alert',
          ),
          inp('처리 사유', stop ? '계약 종료 요청' : '본인 확인 후 복구 요청'),
          password('플랫폼 운영자 비밀번호 재확인'),
        ),
        footer('company', stop ? '운영 정지' : '최고관리자 복구', 'company', '취소', stop),
      )
    }
    case 'home':
      return adminHome()
    case 'team':
    case 'team-edit': {
      const editing = id === 'team-edit'
      return modal(
        members('org'),
        'org',
        editing ? '조직 편집' : '새 조직',
        stack(
          inp('조직 이름', editing ? '연구소' : '서비스기획팀'),
          sel('조직 유형', editing ? '본부' : '팀'),
          sel('상위 조직', editing ? '없음 · 회사 직속' : '경영지원본부'),
          editing ? '조직장 없음 · 구성원 0명' : '',
        ),
        footer('org', editing ? '저장' : '만들기'),
        '',
        false,
        'narrow',
      )
    }
    case 'manage':
      return modal(
        members(),
        'members',
        '구성원 관리',
        stack(
          memberProfile().replace(div('avatar pink', i('user-round', 27)), shot('박솔')),
          div(
            '',
            shortcut('network', '소속·역할', '디자인팀 조직장 · 제품팀', 'roles', 'mint') +
              shortcut('image', '프로필 사진 삭제', '', 'members', 'blue') +
              shortcut('key-round', '비밀번호 설정 링크 재발송', '기존 비밀번호와 로그인 세션이 만료돼요.', 'issued') +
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
    case 'publish':
      return policyReview()
    case 'attendance-check':
      return attendanceCheck()
    case 'attendance-check-off':
      return attendanceCheck(false)
    case 'attendance-check-add':
      return modal(
        attendanceCheck(),
        'attendance-check',
        'IP 추가',
        stack(inp('이름', '예) 본사', 'hint'), addressField('예) 203.0.113.10', 'hint')),
        footer('attendance-check', '추가'),
      )
    case 'attendance-check-edit':
      return modal(
        attendanceCheck(),
        'attendance-check',
        'IP 수정',
        stack(inp('이름', '본사'), addressField('203.0.113.10', '')),
        footer('attendance-check', '저장') +
          '<style>.remove-ip{display:grid;justify-items:center;padding-bottom:12px}.remove-ip .btn{color:#b7304c}</style>' +
          div('remove-ip', btn('삭제', 'attendance-check', '', 'link')),
      )
    case 'attendance-check-confirm':
      return modal(
        attendanceCheck(false),
        'attendance-check-off',
        '허용 IP를 확인해 주세요',
        note('현재 IP(198.51.100.24)는 허용 IP가 아니에요. 켜면 여기서는 출퇴근할 수 없어요.', 'peach'),
        footer('attendance-check-off', '켜기', 'attendance-check'),
      )
    case 'changes':
      return adm(
        header('보안') +
          settingBar('changes') +
          card(row(filterSelect('전체'), btn('12월 1일 ~ 12월 15일', null, 'calendar-days')), records()),
        'changes',
      )
  }
}
