// 결재 양식: 관리자 양식 관리(결재 설정의 결재 양식 탭)와 양식으로 쓰는 새 기안.
const formRows = [
  ['sheet', '구매 요청서', 8],
  ['calendar-off', '부재 일정 신청서', 6],
  ['message-square-text', '사유서', 7],
  ['user-round-minus', '사직서', 5],
  ['file-check-2', '서약서', 6],
  ['sheet', '지출결의서', 13],
  ['briefcase-business', '출장 신청서', 8],
  ['file-text', '품의서', 6],
].map(([icon, name, items]) => [icon, name, `입력 항목 ${items}개 · 새 기안에서 숨김`, '사용 안 함', 'gray', 'gray'])
const formOwner = (name, role, body) =>
  div(
    'fo stack',
    '<style>.fo{gap:6px;padding:12px 14px;border-radius:12px;background:#f7f8fc}.fo .between{gap:8px}.fo-menu{box-shadow:0 14px 40px #2221472e}</style>' +
      between(`<span>${b('양식 담당자')} · ${name}${role}</span>`, body) +
      small('담당자만 양식을 만들고 고칠 수 있어요.'),
  )
const formOwnerMenu =
  pickStyle +
  pickList(
    pickRow('김하늘 (나)', '제품팀', true, 'approval-forms-view') +
      pickRow('이윤서', '제품팀', false, 'approval-forms-view') +
      pickRow('박솔', '디자인팀', false, 'approval-forms-view'),
  ).replace('pk-box', 'pk-box fo-menu')
function formList(state = '') {
  const view = state === 'view'
  const list = div(
    '',
    formRows.map(([ic, t, d, s, c, bc]) => shortcut(ic, t, d, view ? 'approval-form-preview' : 'approval-form-edit', bc, tag(s, c) + (view ? tag('보기만', 'gray') : ''))).join(''),
  )
  return adm(
    header('결재 설정') +
      settingBar('approval-forms') +
      div(
        'policy',
        card(
          (view ? note('결재 양식은 담당자 박솔님만 고칠 수 있어요.', 'peach') : '') +
            row(flex(b('결재 양식'), tag('8개')), view ? '' : main('새 양식', 'approval-form-new', 'plus')),
          list,
        ) +
          card(
            title('info', '양식 안내'),
            facts([
              ['사용 중', '0개'],
              ['사용 안 함', '8개'],
            ]),
            view
              ? formOwner('박솔', '', btn('바꾸기', 'approval-form-owner'))
              : formOwner('김하늘', ' (최고관리자)', btn('바꾸기', state === 'owner' ? 'approval-forms' : 'approval-form-owner')),
            state === 'owner' ? formOwnerMenu : '',
          ),
      ),
    'approval-policy',
  )
}
const formIcon = (k) => div('iconbtn', i(k, 16))
const required = (t) => t + '<span class="form-required">*</span>'
// 전체 화면 양식 편집기. 이 화면에서만 쓰는 스타일이라 원본 안에 둔다.
const FORM_ROW_CSS = `
.fr{display:flex;gap:18px}
.fr>*{flex:1 1 0;min-width:0}
.fr>.fr-2{flex:2 1 18px}
.fr .fieldval{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fx-notice{display:flex;gap:9px;background:#f2f4fa;border-radius:12px;padding:12px 14px;color:#484f70;font-size:13px}
.fx-notice svg{color:var(--violet);margin-top:1px}
.fx-divider{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12px;font-weight:700}
.fx-divider:after{content:"";flex:1;height:1px;background:#eceef5}
.fx-checks{display:grid;gap:2px}
.fx-checks>.flex{min-height:36px}
.fx-fixed .input{background:#f3f4fa;border-color:#f3f4fa}
.fx-br{display:none}
@media(max-width:700px){.fr{flex-direction:column;gap:14px}.fr>*,.fr>.fr-2{flex:none;width:100%}.fr>.fr-ghost,.fx-to{display:none}.fx-br{display:inline}}
`
const formRowStyle = `<style>${FORM_ROW_CSS}</style>`
const formRow = (...cells) => div('fr', cells.join('') + (cells.length === 1 ? div('fr-ghost', '') : ''))
const FORM_EDITOR_CSS = `
.fe{min-height:100vh;display:flex;flex-direction:column;background:#f7f8fc}
.fe-top{height:76px;flex:none;background:#fff;border-bottom:1px solid #e3e6f1;display:flex;align-items:center;padding:0 24px;gap:12px}
.fe-top h1{font-size:24px;white-space:nowrap}
.fe-top .field{width:320px;position:relative}
.fe-top .field>strong{display:none}
.fe-top .field>small{position:absolute;top:100%;left:2px;white-space:nowrap}
.fe-top>small{flex:1;font-size:12px}
.fe-main{flex:1;display:flex}
.fe-pal{width:256px;flex:none;background:#fff;border-right:1px solid #e3e6f1;padding:22px 16px}
.fe-group{font-size:12px;font-weight:700;color:var(--muted);margin-bottom:8px}
.fe-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.fe-grid+.fe-group{margin-top:16px}
.fe-kind{min-height:41px;border:1px solid #e3e6f1;border-radius:12px;display:flex;align-items:center;gap:6px;padding:0 8px;font-size:13px;font-weight:600;color:#484f70;background:#fff;white-space:nowrap}
.fe-kind svg{color:var(--violet)}
.fe-kind.used{opacity:.45}
.fe-kind small{margin-left:auto;font-size:11px}
.fe-canvas{flex:1;min-width:0;padding:22px 30px 40px;display:flex;flex-direction:column;align-items:center;gap:10px}
.fe-doc,.fe-canvas>.fe-bar{width:100%;max-width:604px}
.fe-doc{background:#fff;border:1px solid #e3e6f1;border-radius:24px;padding:24px 30px;display:grid;gap:6px;box-shadow:0 3px 14px #24235704}
.fe-fixed{background:#f7f8fc;border-radius:13px;padding:11px 15px;color:var(--muted);font-size:13px;margin-bottom:8px}
.fe-doc .fr{gap:4px}
.fe-item{border:2px solid transparent;border-radius:12px;padding:8px 8px 10px 22px;position:relative}
.fe-item>.fe-grip{position:absolute;left:2px;top:9px;color:#a7aec6}
.fe-item.chosen{border-color:var(--violet);background:#fbfaff}
.fe-item.wrong{border-color:#d94763;background:#fff7f9}
.fe-item.wrong>small{display:block;margin-top:5px;color:var(--red);font-size:12px}
.fe-item .field>strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fe-acts{position:absolute;top:-28px;right:10px;display:flex;gap:4px}
.fe-acts>div{width:36px;height:41px;border:1px solid #dfe2ee;border-radius:9px;background:#fff;color:#58617d;display:grid;place-items:center}
.fe-sum{display:flex;justify-content:space-between;padding:10px 12px;border-top:1px solid #eceef5;background:#fafafd;font-weight:700}
.fe-set{width:332px;flex:none;background:#fff;border-left:1px solid #e3e6f1;padding:22px 20px}
.fe-cols{display:grid;gap:6px}
.fe-cols>div{display:grid;grid-template-columns:1fr 112px 28px;gap:6px;align-items:center;color:var(--muted)}
.fe-moves{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fe-remove{color:var(--red);width:100%}
.fe-empty{border:1.5px dashed #d6dbee;border-radius:16px;padding:26px 18px;text-align:center;color:var(--muted);font-size:13px;display:grid;gap:12px}
.fe-empty>.flex{justify-content:center;flex-wrap:wrap;gap:6px}
.fe-bar{display:flex;align-items:center;gap:10px;border-radius:13px;padding:11px 14px;font-size:13px}
.fe-bar>div:nth-child(2){flex:1}
.fe-bar.keep{background:var(--wash);color:#5742bd}
.fe-bar.stop{background:#fff;border:1px solid #d94763;color:var(--red)}
.fe-bar .btn{min-height:41px}
.fe-m{display:none}
@media(max-width:700px){
.fe-pc{display:none}
.fe-m{display:block}
.fe-top{height:60px;padding:0 10px;gap:6px}
.fe-top h1{font-size:20px;flex:1}
.fe-body{padding:16px 16px 96px;display:grid;gap:14px}
.fe-rows{display:grid;gap:8px}
.fe-line{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #e3e6f1;border-radius:14px;min-height:60px;padding:0 6px 0 10px}
.fe-line>b{overflow:hidden;text-overflow:ellipsis}
.fe-line>.fe-grip{color:#a7aec6}
.fe-line>.fe-type{margin-left:auto;display:flex;align-items:center;gap:4px;color:var(--muted);font-size:12px;white-space:nowrap}
.fe-line.wrong{border-color:#d94763}
.fe-foot{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #e3e6f1;padding:10px 16px 16px}
.fe-foot>.btn{width:100%;min-height:46px}
.fe-bar{flex-wrap:wrap}
.fe-bar>div:nth-child(2){flex:1 1 calc(100% - 40px)}
.fe-bar .btn{flex:1}
}
`
const formKinds = {
  text: ['짧은 글', 'heading'],
  number: ['숫자', 'hash'],
  amount: ['금액', 'hash'],
  date: ['날짜', 'calendar-days'],
  period: ['기간', 'calendar-range'],
  choice: ['선택 목록', 'list'],
  member: ['구성원', 'user-round'],
  department: ['부서', 'building-2'],
  longText: ['긴 글', 'text-quote'],
  multiChoice: ['여러 개 선택', 'list-checks'],
  table: ['표', 'sheet'],
  file: ['첨부 파일', 'paperclip'],
  notice: ['안내 문구', 'info'],
  divider: ['구분선', 'minus'],
}
const shortKinds = ['text', 'number', 'amount', 'date', 'period', 'choice', 'member', 'department']
const longKinds = ['longText', 'multiChoice', 'table', 'file', 'notice', 'divider']
// 이름, 종류, 필수
const formFields = [
  ['신청자', 'member', true],
  ['부서', 'department', true],
  ['지출 목적', 'text', true],
  ['지급 방법', 'choice', true],
  ['지출일(지급 희망일)', 'date', true],
  ['합계 금액(VAT 포함)', 'amount', true],
  ['증빙 종류', 'choice', true],
  ['지출 내역', 'table', false],
  ['받는 계좌(이체할 때만)', 'divider', false],
  ['받는 곳(예금주)', 'text', false],
  ['은행', 'text', false],
  ['계좌번호', 'text', false],
  ['증빙 파일', 'file', false],
]
// 이어진 짧은 항목은 한 줄에 세 칸까지, 긴 항목은 한 줄을 다 쓴다. draw는 항목 순서를 받는다.
const fieldRows = (fields, draw) => {
  const rows = []
  fields.forEach(([, kind], at) => {
    // 신청자와 부서로 시작하는 양식은 두 칸을 한 줄에 따로 둔다.
    if (at === 2 && fields[0][1] === 'member' && fields[1][1] === 'department') rows.at(-1).short = false
    const short = shortKinds.includes(kind)
    const last = rows.at(-1)
    if (short && last?.short && last.cells.length < 3) last.cells.push(draw(at))
    else rows.push({ short, cells: [draw(at)] })
  })
  return rows.map(({ short, cells }) => (short || cells.length > 1 ? formRow(...cells) : div('fr', cells.join('')))).join('')
}
const palette14 = (long = ' · 한 줄 전체', short = ' · 자동 3칸', to, usedFile = true) =>
  [
    ['짧은 항목' + short, shortKinds],
    ['긴 항목' + long, longKinds],
  ]
    .map(
      ([name, kinds]) =>
        div('fe-group', name) +
        div(
          'fe-grid',
          kinds
            .map((k) => {
              const used = k === 'file' && usedFile
              return go(used ? null : to, i(formKinds[k][1], 17) + formKinds[k][0] + (used ? small('1개만') : ''), 'fe-kind' + (used ? ' used' : ''))
            })
            .join(''),
        ),
    )
    .join('')
const formLabel = (name, need) => (need ? required(name) : name)
const formTable = (sum = true) =>
  div(
    'form-table',
    div('form-tr form-th', '<span>항목</span><span class="form-num">금액</span><span></span>') +
      div('form-tr', '<span>입력</span><span class="form-num">0원</span>' + div('', i('x', 16))) +
      (sum ? div('fe-sum', '<span>합계</span><span>0원</span>') : ''),
  )
const formControl = ([name, kind, need]) => {
  const label = formLabel(name, need)
  if (kind === 'table') return stack(between(b(label), btn('행 추가', '', 'plus', 'link')), formTable())
  if (kind === 'file') return stack(b(label), fileAttachment())
  if (kind === 'date') return inp(label, '날짜 선택', 'date hint')
  if (kind === 'amount') return inp(label, '0', 'hint', '', '원')
  if (kind === 'member') return sel(label, name === '신청자' ? '김하늘' : '선택 안 함')
  if (kind === 'department') return div('fx-fixed', inp(label, '제품팀'))
  if (kind === 'choice') return sel(label, '선택해 주세요')
  if (kind === 'divider') return div('fx-divider', name)
  return inp(label, '입력해 주세요', 'hint')
}
const canvasItem = (field, state = '', error = '') =>
  div(
    'fe-item ' + state,
    (state === 'chosen' ? div('fe-acts', div('', i('copy', 15)) + div('', i('trash-2', 15))) : '') +
      div('fe-grip', i('grip-vertical', 16)) +
      formControl(field) +
      (error ? small(error) : ''),
  )
const formSettings = (fresh = false) =>
  stack(
    inp('양식 설명 (선택)', fresh ? '' : '비용 정산이나 대금 지급을 요청해요.'),
    sel(fresh ? '기본 결재자 (선택)' : counted('기본 결재자 (선택)', 2), fresh ? '선택 안 함' : '정다은 → 김하늘'),
    sel(fresh ? '기본 참조자 (선택)' : counted('기본 참조자 (선택)', 1), fresh ? '선택 안 함' : '이윤서'),
    togg('새 기안에서 사용', '끄면 구성원이 이 양식을 고를 수 없어요.', true),
  )
const orderButtons = () =>
  stack(b('순서'), div('fe-moves', btn(i('arrow-up', 17) + '위로') + btn(i('arrow-down', 17) + '아래로')))
const removeItem = (to) => btn('이 항목 삭제', to, 'trash-2', 'fe-remove')
const tableSettings = () =>
  stack(
    inp('항목 이름', '지출 내역'),
    tick('필수 항목', false),
    div(
      'stack',
      b('열') +
        div(
          'fe-cols',
          [
            ['항목', '글'],
            ['금액', '금액'],
          ]
            .map(([n, k]) => div('', div('input', div('fieldval', n)) + filterSelect(k) + i('x', 16)))
            .join(''),
        ) +
        btn('열 추가', '', 'plus', 'link'),
    ),
    stack(b('합계'), tick('금액 열의 합계를 맨 아래에 보여 주기')),
    orderButtons(),
    removeItem('approval-form-edit'),
  )
const memberSettings = () =>
  stack(inp('항목 이름', '출장자'), tick('필수 항목'), tick('여러 명 고를 수 있음'), orderButtons(), removeItem('approval-form-edit'))
const panelHead = (name, kind) => `<h3>${name}</h3>` + (kind ? small(formKinds[kind][0]) : '')
function formEditor(state = 'edit') {
  const bad = state === 'invalid'
  const fresh = state === 'new'
  const chosen = { edit: 7, invalid: 4, item: 13 }[state]
  const fields = fresh
    ? []
    : bad
      ? [...formFields.slice(0, 4), ['', 'date', true], ...formFields.slice(5)]
      : state === 'item'
        ? [...formFields, ['출장자', 'member', true]]
        : formFields
  const wrong = '항목 이름을 입력해 주세요.'
  const shown = (field) => (field[0] ? field : ['이름 없는 항목', field[1], field[2]])
  const cell = (at) => canvasItem(shown(fields[at]), bad && at === 4 ? 'wrong' : at === chosen ? 'chosen' : '', bad && at === 4 ? wrong : '')
  const nameValue = bad || fresh ? '' : '지출결의서'
  const heading = fresh ? '새 양식' : '양식 편집'
  const nameHint = '<span style="color:var(--placeholder,#717a95)">양식 이름 (예: 출장 신청서)</span>'
  const quick = flex(...['date', 'amount', 'file'].map((k) => btn(formKinds[k][0], 'approval-form-item', formKinds[k][1])))
  const bar = bad
    ? div('fe-bar stop', i('circle-alert', 18) + copy('저장하지 못했어요.', '고칠 곳 2개를 빨간색으로 표시했어요.') + btn('첫 번째로 이동', 'approval-form-invalid'))
    : state === 'draft'
      ? div('fe-bar keep', i('rotate-ccw', 18) + copy('저장하지 않은 수정이 있어요.', '오후 2:18') + btn('버리기', 'approval-form-edit') + main('이어 쓰기', 'approval-form-edit'))
      : ''
  const status = fresh ? '' : state === 'item' ? '이 기기에 임시 보관됨 · 오후 2:18' : bad ? '이 기기에 임시 보관됨 · 오후 2:18' : '모든 변경 저장됨'
  const canvas = fresh
    ? div('fe-empty', '<div>자주 쓰는 항목부터 넣어 볼까요?</div>' + quick)
    : fieldRows(fields, cell)
  const panel =
    state === 'edit'
      ? panelHead('지출 내역', 'table') + tableSettings()
      : state === 'item'
        ? panelHead('출장자', 'member') + memberSettings()
        : bad
          ? panelHead('이름 없는 항목', 'date') + stack(inp('항목 이름', '', 'error', wrong), tick('필수 항목'), orderButtons(), removeItem('approval-form-edit'))
          : '<h3>양식 설정</h3>' + formSettings(fresh)
  const pc = div(
    'fe fe-pc',
    div(
      'fe-top',
      ic('arrow-left', 'approval-forms') +
        `<h1>${heading}</h1>` +
        (bad ? inp('양식 이름', nameHint, 'error', '양식 이름을 입력해 주세요.') : inp('양식 이름', nameValue || nameHint, nameValue ? '' : 'hint')) +
        small(status) +
        btn('미리 보기', 'approval-form-preview', 'eye') +
        btn('취소', 'approval-forms') +
        main('저장', state === 'new' ? 'approval-form-invalid' : 'approval-forms'),
    ) +
      div(
        'fe-main',
        div('fe-pal', palette14(undefined, undefined, 'approval-form-item', !fresh)) +
          div('fe-canvas', bar + div('fe-doc', div('fe-fixed', '문서 제목과 내용은 모든 양식에 기본으로 들어가요.') + canvas)) +
          div('fe-set stack', panel),
      ),
  )
  const line = (field, at) => {
    const [name, kind, need] = shown(field)
    return div(
      'fe-line' + (bad && at === 4 ? ' wrong' : ''),
      div('fe-grip', i('grip-vertical', 16)) +
        go('approval-form-item', name, 'fe-name') +
        (need ? tag('필수', 'pink') : '') +
        div('fe-type', i(formKinds[kind][1], 15) + formKinds[kind][0] + (kind === 'table' ? ' · 합계' : '')) +
        div('iconbtn', i('x', 17)),
    )
  }
  const mobile = div(
    'fe fe-m',
    div(
      'fe-top',
      ic('arrow-left', 'approval-forms') +
        `<h1>${heading}</h1>` +
        btn('미리 보기', 'approval-form-preview') +
        main('저장', state === 'new' ? 'approval-form-invalid' : 'approval-forms'),
    ) +
      div(
        'fe-body',
        bar +
          (bad ? inp('양식 이름', nameHint, 'error', '양식 이름을 입력해 주세요.') : inp('양식 이름', nameValue || nameHint, nameValue ? '' : 'hint')) +
          go('approval-form-settings', i('settings', 18) + b('양식 설정') + div('fe-type', '설명 · 결재선 · 사용') + i('chevron-right', 16), 'fe-line') +
          stack(
            b('입력 항목'),
            fresh
              ? div('fe-empty', '<div>아래 [항목 추가]를 누르거나 자주 쓰는 항목부터 넣어 보세요.</div>' + quick)
              : div('fe-rows', fields.map(line).join('')),
          ),
      ) +
      div('fe-foot', btn('항목 추가', 'approval-form-add', 'plus')),
  )
  return `<style>${FORM_ROW_CSS}${FORM_EDITOR_CSS}</style>` + pc + mobile
}
// PC에서는 옆 패널이 맡는 일을 모바일에서는 공통 모달로 연다.
const mobileModal = (base, name, body, actions = '') =>
  div('fe-pc', base) + div('fe-m', modal(base, 'approval-form-edit', name, body, actions))
const doneFooter = div('actions single-action', main('완료', 'approval-form-edit'))
function formPreview() {
  return modal(
    formEditor(),
    'approval-form-edit',
    '지출결의서',
    div('fe-pc', div('tabs', div('selected', i('monitor', 16) + 'PC 폭') + div('', i('smartphone', 16) + '휴대폰 폭'))) +
      stack(
        inp(required('문서 제목'), '제목을 입력해 주세요', 'hint'),
        fieldRows(formFields, (at) => formControl(formFields[at])),
        inp('내용 (선택)', '', 'area'),
      ),
    footer('approval-form-edit', '필수 항목 확인', 'approval-form-preview', '닫기'),
  )
}
function formPick(only = false, chosen = only ? 0 : 2) {
  // 자주 쓰는 기본 양식부터 두고 회사가 만든 양식은 그 뒤에 이름순으로 둔다.
  const choices = [
    ['file-text', '일반 기안', '제목과 내용을 자유롭게 작성해요.', 'lilac'],
    ...(only
      ? []
      : [
          ['file-text', '품의서', '안건과 기대 효과를 정리해 승인받아요.', 'lilac'],
          ['sheet', '지출결의서', '비용 정산이나 대금 지급을 요청해요.', 'mint'],
          ['sheet', '구매 요청서', '필요한 물품이나 서비스의 구매를 요청해요.', 'blue'],
          ['briefcase-business', '출장 신청서', '출장 일정과 경비를 요청해요.', 'peach'],
          ['calendar-off', '부재 일정 신청서', '휴가가 아닌 교육·훈련 부재를 알려요.', 'pink'],
          ['message-square-text', '사유서', '지각·결근이나 업무 문제의 경위를 설명해요.', 'lilac'],
          ['user-round-minus', '사직서', '퇴직 의사와 예정일을 알려요.', 'mint'],
          ['file-check-2', '서약서', '회사가 정한 내용을 지키겠다고 확인해요.', 'blue'],
        ]),
  ]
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
    ),
    footer('approvals', '다음', only ? 'compose' : 'compose-form'),
    flow(draftSteps, 0),
  )
}
const writerRow = () => formRow(sel(required('신청자'), '김하늘'), div('fx-fixed', inp(required('부서'), '제품팀')))
function formCompose(state = '') {
  const miss = state === 'missing'
  const off = state === 'inactive'
  const table = div(
    'form-table',
    div('form-tr form-th', '<span>항목</span><span class="form-num">금액</span><span></span>') +
      div('form-tr', '<span>대관비</span><span class="form-num">350,000원</span>' + formIcon('x')) +
      div('form-tr', '<span>준비물</span><span class="form-num">100,000원</span>' + formIcon('x')) +
      div('form-tr', b('합계') + '<b class="form-num">450,000원</b><span></span>'),
  )
  return modal(
    approvals(),
    'approvals',
    '새 기안',
    formRowStyle + stack(
      off
        ? note('이 양식은 사용이 중지됐어요. 결재를 요청하려면 다른 양식을 골라 주세요.', 'peach', 'triangle-alert')
        : '',
      between(flex(box('sheet', 'mint', 15), b('지출결의서')), btn('양식 변경', 'compose-pick', '', 'link')),
      inp(required('문서 제목'), '연말 워크숍 비용 정산'),
      writerRow(),
      formRow(
        inp(required('지출 목적'), '워크숍 대관·준비물'),
        sel(required('지급 방법'), '개인 카드·현금'),
        miss
          ? inp(required('지출일(지급 희망일)'), '날짜 선택', 'error', '지출일(지급 희망일)을 선택해 주세요.')
          : date(required('지출일(지급 희망일)'), '2026. 12. 12.'),
      ),
      formRow(
        miss
          ? inp(required('합계 금액(VAT 포함)'), '', 'error', '합계 금액(VAT 포함)을 입력해 주세요.', '원')
          : inp(required('합계 금액(VAT 포함)'), '450,000', '', '', '원'),
        sel(required('증빙 종류'), '카드 영수증'),
      ),
      stack(between(b('지출 내역 (선택)'), btn('행 추가', 'compose-form', 'plus', 'link')), table),
      div('fx-divider', '받는 계좌(이체할 때만)'),
      formRow(inp('받는 곳(예금주) (선택)'), inp('은행 (선택)'), inp('계좌번호 (선택)')),
      stack(b('증빙 파일 (선택)'), fileAttachment('영수증.txt')),
      inp('내용 (선택)', '세부 영수증을 첨부합니다.', 'area'),
    ),
    off
      ? footer('draft', '양식 변경', 'compose-pick', '임시 저장')
      : footer('draft', '결재선 확인', miss ? 'compose-form-missing' : 'route-form', '임시 저장'),
    flow(draftSteps, 1),
  )
}
// 구성원·부서 검색과 여러 개 선택, 안내 문구, 구분선이 들어간 양식.
function formComposeItems() {
  // 한 명 칸은 작성자 본인을 값으로 미리 넣고, 부서 칸은 그 사람의 부서를 따라가요.
  return modal(
    approvals(),
    'approvals',
    '새 기안',
    formRowStyle + stack(
      between(flex(box('briefcase-business', 'blue', 15), b('외근 신청서')), btn('양식 변경', 'compose-pick', '', 'link')),
      inp(required('문서 제목'), '하반기 고객사 방문'),
      div('fx-notice', i('info', 17) + div('', '방문 3일 전까지 올려 주세요.')),
      formRow(
        sel(required('외근자'), '김하늘'),
        div('fx-fixed', inp(required('부서'), '제품팀')),
      ),
      sel(counted('함께 가는 사람 (선택)', 2), '박솔, 정다은'),
      formRow(div('fr-2', inp(required('기간'), '2026. 12. 21. ~ 2026. 12. 23.', 'date')), inp('예상 경비 (선택)', '120,000', '', '', '원')),
      stack(b('준비물 (선택)'), div('fx-checks', tick('노트북') + tick('명함', false) + tick('제품 소개서', false))),
      div('fx-divider', '정산 정보'),
      inp('내용 (선택)', '', 'area'),
    ),
    footer('draft', '결재선 확인', 'route-form', '임시 저장'),
    flow(draftSteps, 1),
  )
}
const PURCHASE_CSS = `
.fp .form-tr{grid-template-columns:1fr 64px 120px 36px}
@media(max-width:700px){.fp .form-tr{grid-template-columns:1fr 40px 92px 28px}}
`
function formComposePurchase() {
  const row = (item, count, cost) =>
    div('form-tr', `<span>${item}</span><span class="form-num">${count}</span><span class="form-num">${cost}원</span>` + formIcon('x'))
  const table = div(
    'form-table',
    div('form-tr form-th', '<span>품명</span><span class="form-num">수량</span><span class="form-num">금액</span><span></span>') +
      row('모니터 받침대', '5', '150,000') +
      row('무선 키보드', '3', '180,000') +
      div('form-tr', b('합계') + '<span></span><b class="form-num">330,000원</b><span></span>'),
  )
  return modal(
    approvals(),
    'approvals',
    '새 기안',
    `<style>${PURCHASE_CSS}</style>` + formRowStyle + stack(
      between(flex(box('sheet', 'lilac', 15), b('구매 요청서')), btn('양식 변경', 'compose-pick', '', 'link')),
      inp(required('문서 제목'), '새 자리 사무용품 구매'),
      writerRow(),
      formRow(
        inp(required('구매 목적'), '새 자리 준비'),
        date(required('필요한 날'), '2026. 12. 28.'),
        inp(required('예상 금액(VAT 포함)'), '330,000', '', '', '원'),
      ),
      div('stack fp', between(b(required('구매 품목')), btn('행 추가', 'compose-form-purchase', 'plus', 'link')) + table),
      formRow(inp('구매처 (선택)', '달빛문구')),
      stack(b('견적서 (선택)'), fileAttachment('견적서.pdf')),
      inp('내용 (선택)', '', 'area'),
    ),
    footer('draft', '결재선 확인', 'route-form', '임시 저장'),
    flow(draftSteps, 1),
  )
}
// 표나 상태가 따로 없는 기본 양식. 신청자와 부서 다음 칸만 다르다.
const composeDefault = (icon, tone, name, subject, rows) =>
  modal(
    approvals(),
    'approvals',
    '새 기안',
    formRowStyle +
      stack(
        between(flex(box(icon, tone, 15), b(name)), btn('양식 변경', 'compose-pick', '', 'link')),
        inp(required('문서 제목'), subject),
        writerRow(),
        ...rows,
        inp('내용 (선택)', '', 'area'),
      ),
    footer('draft', '결재선 확인', 'route-form', '임시 저장'),
    flow(draftSteps, 1),
  )
const composeProposal = () =>
  composeDefault('file-text', 'peach', '품의서', '사내 교육 진행', [
    formRow(inp(required('안건'), '새 업무 도구 교육')),
    inp(required('추진 배경'), '새 업무 도구를 함께 익히려 합니다.', 'area'),
    inp('기대 효과 (선택)', '', 'area'),
    formRow(inp('예상 금액 (선택)', '300,000', '', '', '원')),
  ])
const composeTrip = () =>
  composeDefault('briefcase-business', 'blue', '출장 신청서', '협력사 정기 점검', [
    formRow(inp(required('출장지'), '부산'), date(required('출발일'), '2026. 12. 28.'), date(required('복귀일'), '2026. 12. 29.')),
    inp(required('출장 목적'), '협력사 설비를 점검합니다.', 'area'),
    formRow(sel('교통편 (선택)', '대중교통'), inp('예상 경비 (선택)', '240,000', '', '', '원')),
  ])
const composeAbsence = () =>
  composeDefault('calendar-off', 'mint', '부재 일정 신청서', '12월 29일 외부 교육', [
    formRow(sel(required('부재 종류'), '교육')),
    inp(required('기간'), '2026. 12. 29. 13:00<span class="fx-to"> ~ </span><br class="fx-br">2026. 12. 29. 18:00', 'date'),
    formRow(inp('장소 (선택)', '서울 교육장'), sel('업무 대행자 (선택)', '선택 안 함')),
  ])
const composeReason = () =>
  composeDefault('message-square-text', 'mint', '사유서', '12월 24일 지각 사유', [
    formRow(date(required('발생일'), '2026. 12. 24.'), inp('장소 (선택)')),
    inp(required('경위와 사유'), '지하철 운행이 멈춰 오전 9시 40분에 도착했습니다.', 'area'),
    inp('재발 방지 계획 (선택)', '', 'area'),
    stack(b('증빙 파일 (선택)'), fileAttachment()),
  ])
const composeResign = () =>
  composeDefault('user-round-minus', 'mint', '사직서', '사직서', [
    formRow(date(required('퇴직 예정일'), '2027. 1. 31.')),
    inp(required('사직 사유'), '개인 사정', 'area'),
    inp('인수인계 계획 (선택)', '', 'area'),
  ])
const composePledge = () =>
  composeDefault('file-check-2', 'mint', '서약서', '입사 서약', [
    formRow(sel(required('서약 구분'), '입사')),
    div('fx-divider', '서약 내용'),
    div(
      'fx-notice',
      i('info', 17) +
        div(
          '',
          '업무를 하며 알게 된 회사와 고객의 비공개 정보를 외부에 알리지 않습니다.<br>회사 자료와 계정은 업무에만 사용합니다.<br>퇴사할 때 회사 자료를 돌려주거나 삭제합니다.',
        ),
    ),
    stack(b(required('확인')), div('fx-checks', tick('위 내용을 모두 읽고 지키겠습니다.'))),
  ])
function formComposeTransfer() {
  return modal(
    approvals(),
    'approvals',
    '새 기안',
    formRowStyle + stack(
      between(flex(box('credit-card', 'pink', 15), b('이체(지급) 신청서')), btn('양식 변경', 'compose-pick', '', 'link')),
      inp(required('문서 제목'), '12월 사무용품 대금 지급'),
      writerRow(),
      div('fx-divider', '지급 정보'),
      formRow(
        inp(required('받는 곳'), '달빛문구'),
        date(required('지급 희망일'), '2026. 12. 28.'),
        inp(required('금액(VAT 포함)'), '330,000', '', '', '원'),
      ),
      div('fx-divider', '받는 계좌'),
      formRow(inp(required('은행'), '가상은행'), inp(required('계좌번호'), '000-0000-0000'), inp(required('예금주'), '달빛문구')),
      div('fx-divider', '증빙'),
      formRow(sel(required('증빙 종류'), '세금계산서')),
      stack(b('증빙 파일 (선택)'), fileAttachment('세금계산서.pdf')),
      inp('내용 (선택)', '', 'area'),
      small('결재를 요청하기 전까지 나만 볼 수 있어요.'),
    ),
    footer('draft', '결재선 확인', 'route-form', '임시 저장'),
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
function formSwitch() {
  return modal(
    formPick(false, 3),
    'compose-form',
    '양식을 변경할까요?',
    small('문서 제목과 내용은 그대로 남아요. 지금 양식에 입력한 항목과 고른 파일은 사라져요.'),
    footer('compose-pick', '변경', 'compose-form'),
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
    'approval-form-owner': () => formList('owner'),
    'approval-forms-view': () => formList('view'),
    'approval-form-edit': () => formEditor(),
    'approval-form-new': () => formEditor('new'),
    'approval-form-invalid': () => formEditor('invalid'),
    'approval-form-draft': () => formEditor('draft'),
    'approval-form-item': () => mobileModal(formEditor('item'), '출장자', small('구성원') + memberSettings(), doneFooter),
    'approval-form-settings': () => mobileModal(formEditor('settings'), '양식 설정', formSettings(), doneFooter),
    'approval-form-add': () => mobileModal(formEditor('item'), '항목 추가', div('', palette14('', '', 'approval-form-item'))),
    'approval-form-preview': () => formPreview(),
    'compose-pick': () => formPick(),
    'compose-pick-empty': () => formPick(true),
    'compose-pick-change': () => formSwitch(),
    'compose-form': () => formCompose(),
    'compose-form-items': () => formComposeItems(),
    'compose-form-purchase': () => formComposePurchase(),
    'compose-form-proposal': () => composeProposal(),
    'compose-form-trip': () => composeTrip(),
    'compose-form-absence': () => composeAbsence(),
    'compose-form-reason': () => composeReason(),
    'compose-form-resign': () => composeResign(),
    'compose-form-pledge': () => composePledge(),
    'compose-form-transfer': () => formComposeTransfer(),
    'compose-form-missing': () => formCompose('missing'),
    'compose-form-inactive': () => formCompose('inactive'),
    'compose-form-changed': () => formChanged(),
    'route-form': () => formRoute(),
  }
  return screens[id]?.() ?? ''
}
