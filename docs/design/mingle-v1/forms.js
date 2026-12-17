// 결재 양식: 관리자 양식 관리(정책 설정의 네 번째 탭)와 양식으로 쓰는 새 기안.
const formRows = [
  ['file-text', '품의서', '입력 항목 4개 · 기본 결재선 정다은 → 김하늘', '사용 중', 'mint', 'lilac'],
  ['sheet', '지출결의서', '입력 항목 5개 · 기본 결재선 정다은 → 김하늘', '사용 중', 'mint', 'mint'],
  ['briefcase-business', '출장 신청서', '입력 항목 6개 · 기본 결재선 없음', '사용 중', 'mint', 'blue'],
  ['files', '구매 요청서', '입력 항목 3개 · 새 기안에서 숨김', '사용 안 함', 'gray', 'peach'],
]
function formList(empty = false) {
  const list = empty
    ? div(
        'form-empty',
        box('file-text', 'lilac', 24) +
          b('아직 만든 양식이 없어요') +
          muted('양식이 없으면 구성원은 제목과 내용만 쓰는 일반 기안을 사용해요.') +
          flex(btn('기본 양식 불러오기', 'approval-forms', 'import'), main('양식 만들기', 'approval-form-edit', 'plus')),
      )
    : div(
        '',
        formRows
          .map(([ic, t, d, s, c, bc]) => shortcut(ic, t, d, 'approval-form-edit', bc, tag(s, c)))
          .join(''),
      )
  return adm(
    header('정책 설정', btn('발행 이력', 'versions', 'history')) +
      tabs(policyTabs, 'approval-forms') +
      div(
        'policy',
        card(
          row(
            flex(b('결재 양식'), tag(empty ? '0개' : '4개')),
            empty ? '' : main('양식 만들기', 'approval-form-edit', 'plus'),
          ),
          list,
        ) +
          card(
            title('info', '양식 안내'),
            facts([
              ['사용 중', empty ? '0개' : '3개'],
              ['사용 안 함', empty ? '0개' : '1개'],
            ]),
            note('양식을 고쳐도 이미 올린 기안은 올릴 때의 양식 그대로 남아요.'),
          ),
      ),
    'rules',
  )
}
const formFields = [
  ['heading', '짧은 글', '지출 목적'],
  ['calendar-days', '날짜', '지출 일자'],
  ['hash', '금액', '합계 금액'],
  ['sheet', '표', '지출 내역'],
  ['paperclip', '첨부 파일', '영수증'],
]
const formIcon = (k) => div('iconbtn', i(k, 16))
function formEdit(bad = false) {
  const rows = formFields
    .map(([ic, kind, name], j) =>
      div(
        'form-field',
        div('form-grip', i('ellipsis', 16)) +
          div('form-name', b(name) + (j < 3 ? tag('필수', 'pink') : '')) +
          div('form-kind', i(ic, 15) + kind) +
          formIcon('pencil') +
          formIcon('x'),
      ),
    )
    .join('')
  return modal(
    formList(),
    'approval-forms',
    bad ? '양식 만들기' : '양식 편집',
    stack(
      bad ? inp('양식 이름', '', 'error', '양식 이름을 입력하세요.') : inp('양식 이름', '지출결의서'),
      inp('설명 (선택)', bad ? '' : '업무에 쓴 비용을 정산해요.'),
      between(b('입력 항목'), btn('항목 추가', 'approval-form-edit', 'plus', 'soft')),
      bad ? small('입력 항목을 하나 이상 추가하세요.') : div('form-fields', rows),
      small('문서 제목과 내용은 모든 양식에 기본으로 들어가요.'),
      b('기본 결재선'),
      two(sel('결재자', bad ? '선택 안 함' : '정다은 → 김하늘'), sel('참조자 (선택)', bad ? '선택 안 함' : '이윤서')),
      togg('새 기안에서 사용', '끄면 구성원이 이 양식을 고를 수 없어요. 이미 올린 문서는 그대로예요.', true),
    ),
    footer('approval-forms', '저장', bad ? 'approval-form-invalid' : 'approval-forms'),
  )
}
function formPick(only = false) {
  const choices = [
    ['file-text', '일반 기안', '제목과 내용을 자유롭게 작성해요.', 'lilac'],
    ...(only
      ? []
      : [
          ['file-text', '품의서', '안건과 기대 효과를 정리해 승인받아요.', 'lilac'],
          ['sheet', '지출결의서', '업무에 쓴 비용을 정산해요.', 'mint'],
          ['briefcase-business', '출장 신청서', '출장 일정과 경비를 요청해요.', 'blue'],
        ]),
  ]
  const chosen = only ? 0 : 2
  return modal(
    approvals(),
    'approvals',
    '새 기안',
    stack(
      only ? '' : search('양식 이름 검색'),
      div(
        'form-pick',
        choices
          .map(([ic, t, d, c], j) =>
            div('form-choice' + (j === chosen ? ' chosen' : ''), box(ic, c) + copy(t, d) + div('form-radio', '')),
          )
          .join(''),
      ),
      only
        ? note('회사에서 만든 양식이 아직 없어요. 일반 기안으로 작성할 수 있어요.', 'gray')
        : small('회사에서 사용 중인 양식만 보여요.'),
    ),
    footer('approvals', '다음', only ? 'compose' : 'compose-form'),
    flow(draftSteps, 0),
  )
}
const required = (t) => t + '<span class="form-required">*</span>'
function formCompose(state = '') {
  const miss = state === 'missing'
  const off = state === 'inactive'
  const table = div(
    'form-table',
    div('form-tr form-th', '<span>항목</span><span class="form-num">금액</span><span></span>') +
      div('form-tr', '<span>대관비</span><span class="form-num">350,000원</span>' + formIcon('x')) +
      div('form-tr', '<span>준비물</span><span class="form-num">100,000원</span>' + formIcon('x')),
  )
  return modal(
    approvals(),
    'approvals',
    '새 기안',
    stack(
      off
        ? note('이 양식은 사용이 중지됐어요. 결재를 요청하려면 다른 양식을 고르세요.', 'peach', 'triangle-alert')
        : miss
          ? note('필수 항목 2개를 입력하세요.', 'pink', 'triangle-alert')
          : '',
      between(flex(box('sheet', 'mint', 15), b('지출결의서')), btn('양식 바꾸기', 'compose-pick', 'refresh-cw', 'link')),
      inp(required('문서 제목'), '연말 워크숍 비용 정산'),
      inp(required('지출 목적'), '팀 워크숍 공간 대관과 준비물 구입'),
      two(
        miss
          ? inp(required('지출 일자'), '날짜 선택', 'error', '필수 항목이에요.')
          : date(required('지출 일자'), '2026. 12. 12.'),
        miss
          ? inp(required('합계 금액'), '', 'error', '필수 항목이에요.', '원')
          : inp(required('합계 금액'), '450,000', '', '', '원'),
      ),
      stack(between(b('지출 내역 (선택)'), btn('행 추가', 'compose-form', 'plus', 'link')), table),
      stack(b('영수증 (선택)'), fileAttachment('영수증.txt')),
      inp('내용 (선택)', '세부 영수증을 첨부합니다.', 'area'),
      small('결재를 요청하기 전까지 나만 볼 수 있어요.'),
    ),
    off
      ? footer('draft', '양식 바꾸기', 'compose-pick', '임시 저장')
      : footer('draft', '결재선 확인', miss ? 'compose-form-missing' : 'route-form', '임시 저장'),
    flow(draftSteps, 1),
  )
}
function formRoute() {
  return modal(
    approvals(),
    'compose-form',
    '결재선 확인',
    stack(
      div('panel', copy('연말 워크숍 비용 정산', '지출결의서 · 김하늘 · 450,000원')),
      between(title('workflow', '순차 결재'), tag('양식 기본 결재선', 'lilac')),
      person('정다은', '디자인팀 · 팀장 · 1단계', 'mint'),
      person('김하늘', '제품팀 · 대표 · 2단계', 'lilac'),
      stack(b('참조자'), small('지정된 참조자가 없어요.')),
      flex(btn('결재선 수정', 'route')),
    ),
    footer('compose-form', '결재선 검토', 'route', '이전'),
    flow(draftSteps, 2),
  )
}
function formChanged() {
  return modal(
    formCompose(),
    'compose-form',
    '양식이 변경됐어요',
    small('작성한 내용과 첨부는 그대로예요. 최신 양식에서도 같은 항목은 이어서 작성할 수 있어요.'),
    footer('compose-form', '최신 양식 확인', 'compose-form', '계속 작성'),
  )
}
function forms(id) {
  const screens = {
    'approval-forms': () => formList(),
    'approval-forms-empty': () => formList(true),
    'approval-form-edit': () => formEdit(),
    'approval-form-invalid': () => formEdit(true),
    'compose-pick': () => formPick(),
    'compose-pick-empty': () => formPick(true),
    'compose-form': () => formCompose(),
    'compose-form-missing': () => formCompose('missing'),
    'compose-form-inactive': () => formCompose('inactive'),
    'compose-form-changed': () => formChanged(),
    'route-form': () => formRoute(),
  }
  return screens[id]?.() ?? ''
}
