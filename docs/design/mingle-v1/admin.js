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
          metric('개설 중', '0곳', 'clock-3', 'peach', 'ops') +
          metric('정지', '0곳', 'circle-pause', 'pink', 'ops'),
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
        invalid
          ? ['영문 소문자, 숫자, 하이픈만 사용해 주세요.', '영문 소문자로 시작하는 3~32자']
          : '영문 소문자로 시작하는 3~32자',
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
        invalid ? '영문·숫자로 시작해 1~48자로 입력해 주세요. 마침표는 연달아 쓰거나 끝에 둘 수 없어요.' : '',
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
  if (!ops)
    return modal(
      members(),
      'members',
      '계정 발급 완료',
      stack(
        flex(box('circle-check', 'mint'), copy('한가람 · 제품팀', '일반 구성원')),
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

function company(id) {
  const data = id === 'data'
  return opsPage(
    header(data ? '회사 자료' : '고객사 상세', btn('나가기', 'events', 'log-out')) +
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
              title('shield-check', '운영 관리'),
              div(
                '',
                shortcut('key-round', '최고관리자 복구', '로그인 정보 재발급', 'recover', 'peach') +
                  shortcut('circle-pause', '운영 상태 변경', '접속 정지 또는 재개', 'status', 'pink'),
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
    '조직·계정',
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
      row(
        b(org ? '연구소 · 0명' : role ? '관리 권한 · 3명' : '전체 구성원 · 3명'),
        search('이름 또는 아이디 검색'),
        filterSelect('모든 상태'),
      ),
      role
        ? note('회사 역할은 전체 조직에, 조직장 권한은 소속 팀에만 적용돼요.')
        : org
          ? note('팀장 미지정 · 상위 조직 모래상자', 'mint', 'circle-check')
          : '',
      org
        ? div('center', muted('해당하는 구성원이 없어요.'))
        : div(
            '',
            userRows
              .slice(0, 3)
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
                            : j === 2
                              ? '디자인팀 · 제품팀 · sol@sand.mingle.test'
                              : ['min', 'yun'][j] + '@sand.mingle.test · ' + team.split(' ·')[0],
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
// 관리 홈의 구성원 지표와 회사 주소 줄. 이 화면에서만 쓴다.
const HOME_CSS = `.homemetrics{ grid-auto-flow: row; grid-template-columns: repeat(4, 1fr);} .homemetrics em{ display: block; margin-top: 3px; font-style: normal; font-size: 12.5px; font-weight: 600; color: #b02c60;} .homedomain{ display: flex; align-items: center; gap: 4px; margin-top: -12px; color: #626b8b;} @media (max-width: 700px){ .homemetrics{ grid-template-columns: 1fr 1fr;} .homedomain{ margin-top: -8px;}}`
function memberStatus() {
  const list = [
    ['사용 중', '36명', 'user-round-check', 'mint'],
    ['첫 로그인 대기', '2명', 'clock-3', 'peach'],
    ['재발급 필요', '1명', 'triangle-alert', 'pink'],
    ['이용 정지', '1명', 'lock-keyhole', 'gray'],
  ]
  return div(
    'stack',
    `<style>${HOME_CSS}</style>`,
    row(
      div('flex', b('구성원 40명'), small('퇴사 0명')),
      btn('조직·계정 보기', 'members', 'arrow-right', 'link'),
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
      go('domain', '모래상자 · sand.mingle.test' + i('chevron-right', 14), 'homedomain') +
      memberStatus() +
      two(
        card(row(b('최근 변경'), btn('전체 보기', 'changes', 'arrow-right', 'link')), recentChanges()),
        card(
        row(b('업무 정책'), btn('정책 설정', 'rules', 'arrow-right', 'link')),
        div(
          '',
          shortcut('clock-3', '근무 정책', '월~금 · 09:00~18:00', 'rules', 'blue', tag('발행됨', 'mint')) +
            shortcut(
              'calendar-days',
              '휴가 정책',
              '연차 · 반차 · 시간 단위',
              'leave-policy',
              'mint',
              tag('발행됨', 'mint'),
            ) +
            shortcut(
              'files',
              '결재 정책',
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
const policyTabs = [
  ['rules', '근무 정책'],
  ['leave-policy', '휴가 정책'],
  ['approval-policy', '결재 정책'],
  ['approval-forms', '결재 양식'],
  ['attendance-check', '출근 확인'],
]
// 탭 다섯 개를 휴대폰에서도 한 줄에 둔다. 정책 설정에서만 써서 원본 안에 둔다.
const policyBar = (id) =>
  tabs(policyTabs, id).replace('class="tabs"', 'class="tabs policy-tabs"') +
  '<style>@media(max-width:700px){.policy-tabs{flex-wrap:nowrap;width:100%;gap:0}.tabs.policy-tabs>div{flex:1 1 auto;padding:5px 4px;font-size:12.5px;white-space:nowrap}}</style>'
const companyNetworks = [
  ['본사', '203.0.113.10'],
  ['부산 지점', '198.51.100.0/28'],
]
function attendanceCheck(here = '203.0.113.10') {
  const known = companyNetworks.find(([, address]) => address === here)
  const list = companyNetworks
    .map(([name, address]) =>
      shortcut('wifi', name, address, 'attendance-check-edit', 'mint', known?.[0] === name ? tag('지금 접속 중', 'mint') : ''),
    )
    .join('')
  return adm(
    header('정책 설정', btn('변경 이력', 'changes', 'history')) +
      policyBar('attendance-check') +
      div(
        'policy',
        card(
          togg('회사 인터넷에서만 출근', '근무 장소가 사무실일 때 확인해요.', true),
          '<hr style="width:100%;border:0;border-top:1px solid var(--stroke)">',
          row(flex(b('회사 인터넷'), tag('2개')), main('인터넷 추가', 'attendance-check-add', 'plus')),
          div('', list),
        ) +
          card(
            title('wifi', '지금 접속한 인터넷'),
            facts([
              ['주소', here],
              ['등록', known?.[0] ?? '등록 안 됨'],
            ]),
            known ? '' : note('이 인터넷에서는 사무실 출근이 막혀요.', 'peach'),
          ),
      ),
    'rules',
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
      policyBar(id) +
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
          div('', '2027년 3월 2일 (서울 시간)') +
          muted('변경 사유') +
          div('', '근무 기준 정리'),
      ) +
      note('한 건이라도 저장에 실패하면 모든 정책을 기존 상태로 유지해요.') +
      section(
        '근무 정책',
        [
          ['허용 장소', '', '사무실 · 재택 · <s>외근</s>', '사무실 · 재택'],
          ['출근 가능 시간', '시차·유연근무', '08:00 ~ 10:00', '07:00 ~ 10:00'],
        ],
        6,
      ) +
      section(
        '휴가 정책',
        [
          ['휴가 중복 신청', '', '허용 안 함', '허용'],
          ['이월 상한', '연차', '8시간', '40시간'],
        ],
        5,
      ),
    footer('rules', '정책 발행', 'versions', '편집으로'),
  )
}
function admin(id) {
  if (['create-company', 'invalid', 'custom', 'review'].includes(id)) return registration(id)
  if (['issued', 'created'].includes(id)) return issued(id === 'created')
  if (['rules', 'leave-policy', 'approval-policy'].includes(id)) return policy(id)
  if (['members', 'org', 'org-order', 'permissions'].includes(id)) return members(id)
  if (['company', 'data'].includes(id)) return company(id)
  switch (id) {
    case 'ops':
      return companies()
    case 'events':
      return opsPage(
        header('운영 기록', '', '김민준 · UTC 기준') +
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
        footer('company', stop ? '변경' : '임시 비밀번호 재발급', 'company', '취소', stop),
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
          editing ? '팀장 없음 · 구성원 0명' : '',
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
        '계정 관리',
        stack(
          memberProfile(),
          div(
            '',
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
      return policyReview()
    case 'attendance-check':
      return attendanceCheck()
    case 'attendance-check-outside':
      return attendanceCheck('198.51.100.24')
    case 'attendance-check-add':
      return modal(
        attendanceCheck('198.51.100.24'),
        'attendance-check',
        '회사 인터넷 추가',
        stack(
          inp('이름', '예) 본사', 'hint'),
          inp('인터넷 주소 (IP)', '198.51.100.24', '', '지금 접속한 주소예요. 회사 인터넷일 때만 등록해 주세요.'),
        ),
        footer('attendance-check', '추가'),
      )
    case 'attendance-check-edit':
      return modal(
        attendanceCheck('198.51.100.24'),
        'attendance-check',
        '회사 인터넷 수정',
        stack(
          inp('이름', '본사'),
          inp('인터넷 주소 (IP)', '203.0.113.10', '', '여러 주소는 203.0.113.0/24처럼 범위로 입력해요.'),
          btn('지금 접속한 주소로 채우기', null, 'wifi'),
          btn('삭제', 'attendance-check', '', 'link'),
        ),
        footer('attendance-check', '저장'),
      )
    case 'attendance-check-confirm':
      return modal(
        attendanceCheck('198.51.100.24'),
        'attendance-check',
        '회사 인터넷이 맞는지 확인해 주세요',
        note('지금 접속한 인터넷(198.51.100.24)은 등록돼 있지 않아요. 켜면 여기서는 사무실 출근이 막혀요.', 'peach'),
        footer('attendance-check', '켜기', 'attendance-check-outside'),
      )
    case 'changes':
      return adm(
        header('변경 이력') +
          card(row(filterSelect('전체'), btn('12월 1일 ~ 12월 15일', null, 'calendar-days')), records()),
        'changes',
      )
  }
}
