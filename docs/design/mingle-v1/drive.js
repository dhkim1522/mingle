// 드라이브. 카드·표·창의 치수는 apps/web/src/product/drive.css와 같다.
const DRIVE_CSS = `<style>
.drv .body{display:grid;grid-template-columns:232px minmax(0,1fr);padding:0;max-width:none;gap:0;background:#fff}
.dv-side{display:flex;flex-direction:column;gap:16px;padding:23px 14px;border-right:1px solid var(--stroke);background:#fafbfe}
.dv-side h2{padding:0 8px}.dv-side nav{display:grid;gap:2px}.dv-side .btn{width:100%}
.dv-place{display:flex;align-items:center;gap:11px;min-height:42px;padding:0 12px;border-radius:12px;color:#59617b;font-weight:600}
.dv-place.cur{background:#ece9ff;color:#4736a1}
.dv-used{display:grid;gap:7px;margin-top:auto;padding:0 12px}.dv-line{height:6px;border-radius:9px;background:#e6e8f2;overflow:hidden}
.dv-line em{display:block;height:100%;border-radius:9px;background:var(--violet)}
.dv-main{position:relative;display:flex;flex-direction:column;min-width:0}
.dv-bar{display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:78px;padding:0 28px;border-bottom:1px solid var(--stroke)}
.dv-bar .flex{gap:8px}.dv-crumb{display:flex;align-items:center;gap:6px;font-size:20px;font-weight:700}.dv-crumb .up{color:var(--muted);font-weight:600}.dv-crumb .flex>svg{color:#a5adc3}
.dv-view{display:inline-flex;gap:2px;padding:3px;border:1px solid var(--stroke);border-radius:12px}.dv-view>div{display:grid;place-items:center;width:38px;height:34px;border-radius:9px;color:var(--muted)}.dv-view .cur{background:#ece9ff;color:#4736a1}
.dv-table{display:grid;padding:6px 16px}.dv-row{display:grid;grid-template-columns:minmax(0,1fr) 170px 104px 84px 36px;align-items:center;gap:14px;min-height:54px;padding:0 12px;color:var(--muted);font-size:13px}
.dv-table.own .dv-row{grid-template-columns:minmax(0,1fr) 104px 84px 36px}.dv-row+.dv-row{box-shadow:0 -1px #eceef5}.dv-row.head{min-height:38px;font-size:12px;font-weight:600}.dv-row.cur{background:#f5f3ff;border-radius:10px}
.dv-name{display:flex;align-items:center;gap:12px;min-width:0;color:var(--ink);font-size:14px;font-weight:600}.dv-name small{display:block;font-weight:480}
.dv-file{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:10px}
.dv-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;padding:22px 28px 0}.dv-card{border:1px solid var(--stroke);border-radius:15px;overflow:hidden}.dv-card b{flex:1;min-width:0;font-size:14px;overflow-wrap:anywhere}
.dv-card.dir{display:flex;align-items:center;gap:12px;padding:10px 8px 10px 14px}.dv-pic{height:132px;display:grid;place-items:center}.dv-cap{display:flex;align-items:center;gap:6px;padding:12px 8px 12px 14px}.dv-cap .copy{flex:1;min-width:0}
.dv-menu{position:absolute;z-index:5;width:190px;padding:7px;border:1px solid var(--stroke);border-radius:14px;background:#fff;box-shadow:0 14px 40px #2221472e}.dv-menu>div{display:flex;align-items:center;gap:10px;min-height:40px;padding:0 10px;border-radius:9px;font-size:14px;font-weight:600}.dv-menu>.sep{min-height:0;height:1px;margin:5px 4px;padding:0;background:#eceef5}.modal:has(.dv-menu){overflow:visible}.modal:has(.dv-menu) .cap{border-radius:24px 24px 0 0}.dv-menu .dv-pick{justify-content:space-between}.dv-menu .red,.dv-bad{color:var(--red)}
.dv-box{position:absolute;z-index:4;right:28px;bottom:24px;width:360px;display:grid;gap:4px;padding:16px 18px;border:1px solid var(--stroke);border-radius:16px;background:#fff;box-shadow:0 14px 40px #2221472e}.dv-up{display:grid;grid-template-columns:20px minmax(0,1fr) auto;align-items:center;gap:10px;min-height:46px}.dv-up .dv-line{grid-column:2/4;height:4px;margin-top:-8px}.dv-bad small{color:var(--red)}
.dv-tree{display:grid;gap:2px;padding:7px;border:1px solid var(--stroke);border-radius:14px}.dv-node{display:flex;align-items:center;gap:10px;min-height:44px;padding:0 12px;border-radius:10px;font-weight:600}.dv-node.in{padding-left:38px}.dv-node.cur{background:#f5f6fb}.dv-node svg:last-child:not(:first-child){margin-left:auto}
.dv-with{color:var(--deep);font-size:13px;font-weight:600}.dv-none{display:grid;place-items:center;align-content:center;gap:12px;min-height:420px;color:var(--muted)}
.dv-person{position:relative;display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:60px}.dv-person+.dv-person{box-shadow:0 -1px #eceef5}.dv-role{display:flex;align-items:center;gap:5px;font-size:13px;font-weight:600}
.dv-tabs{padding:12px 16px 0}.dv-float{position:fixed;right:16px;bottom:100px;z-index:3}
@media(max-width:700px){.drv .body{grid-template-columns:1fr;align-content:start;flex:1}.dv-side,.dv-pc{display:none!important}.dv-bar{min-height:62px;padding:0 16px}.dv-bar .flex{gap:2px}.dv-crumb{font-size:18px}.dv-table{padding:4px 8px}.dv-table .dv-row,.dv-table.own .dv-row{grid-template-columns:minmax(0,1fr) 36px;min-height:62px;padding:0 8px}.dv-row>.dv-pc,.dv-row.head{display:none}.dv-cards{grid-template-columns:1fr 1fr;gap:10px;padding:14px 16px 0}.dv-card.dir{padding:8px 4px 8px 10px;gap:8px}.dv-pic{height:96px}.dv-cap{padding:10px 2px 10px 12px;gap:0}.dv-box{position:fixed;left:12px;right:12px;bottom:92px;width:auto}}
@media(min-width:701px){.dv-phone{display:none!important}}
</style>`
// 휴대폰에서만 다른 두 화면. 메뉴는 아래에서 올라오고, 검색은 위·아래 막대 없이 화면 전체를 쓴다.
const DRIVE_SHEET = `<style>
@media(max-width:700px){.dv-bar,.dv-tabs,.dv-table,.dv-float,.drv .mobiletop,.drv .mobilebottom{filter:blur(3px)}.drv::after{content:"";position:fixed;inset:0;z-index:20;background:#22214738}.drv .dv-main>.dv-menu{position:fixed;z-index:21;inset:auto 0 0!important;width:auto;padding:16px 18px 18px;border:0;border-radius:24px 24px 0 0}.dv-menu>div{min-height:50px;padding:0 6px;font-size:15px}}
</style>`
const DRIVE_FIND = `<style>
.dv-bar .search{min-height:42px;padding-block:0;color:var(--ink)}.dv-bar .search .iconbtn{margin-left:auto;width:32px;height:32px;min-height:0}
@media(max-width:700px){.drv .mobiletop,.drv .mobilebottom,.dv-tabs,.dv-float{display:none!important}.dv-bar{gap:8px;padding:10px 16px 10px 6px}.dv-bar .flex{flex:1}.dv-bar .search{flex:1;min-width:0}}
@media(min-width:701px){.dv-bar .search{width:512px}}
</style>`
const driveKinds = {
  folder: ['folder-closed', 'lilac'],
  doc: ['file-text', 'blue'],
  sheet: ['file-spreadsheet', 'mint'],
  image: ['file-image', 'pink'],
}
const driveIcon = (kind, n = 18) => div('dv-file ' + driveKinds[kind][1], i(driveKinds[kind][0], n))
const pcOnly = (x) => div('dv-pc', x)
const phoneOnly = (x) => div('dv-phone', x)
const drivePlaces = [
  ['drive', '내 드라이브', 'folder-closed'],
  ['drive-shared', '공유 폴더', 'users'],
  ['drive-trash', '휴지통', 'trash-2'],
]
const driveMine = [
  ['folder', '2027 제품 계획', '12월 24일', '—'],
  ['folder', '회의 자료', '12월 22일', '—'],
  ['doc', '출시 준비 회의록.pdf', '오늘', '420KB'],
  ['sheet', '체험 신청 현황.xlsx', '어제', '88KB'],
  ['image', '첫 화면 시안.png', '12월 23일', '840KB'],
  ['doc', '고객 문의 정리.docx', '12월 21일', '156KB'],
]
const driveShared = [
  ['folder', '디자인 자료', '오늘', '—', '디자인팀, 이윤서', 'drive-shared-folder'],
  ['folder', '신규 서비스 출시', '어제', '—', '제품팀, 디자인팀'],
  ['folder', '회사 양식', '12월 18일', '—', '전체 구성원'],
]
// 다섯째 값은 가운데 열(함께 쓰는 사람·올린 사람·위치)이다. 휴대폰에서는 이름 아래에 적는다.
function driveTable(rows, column = '', { date = '수정', on = -1, action } = {}) {
  return div(
    'dv-table' + (column ? '' : ' own'),
    div('dv-row head', ...['이름', ...(column ? [column] : []), date, '크기', ''].map((x) => div('', x))),
    rows
      .map(([kind, name, day, size, middle, to], j) =>
        div(
          'dv-row' + (j === on ? ' cur' : ''),
          go(to, driveIcon(kind) + div('', name + phoneOnly(small((middle ? middle + ' · ' : '') + day))), 'dv-name'),
          column ? pcOnly(middle) : '',
          pcOnly(day),
          pcOnly(size),
          action || ic('ellipsis', 'drive-menu'),
        ),
      )
      .join(''),
  )
}
const driveCards = (rows) =>
  [rows.filter(([kind]) => kind === 'folder'), rows.filter(([kind]) => kind !== 'folder')]
    .map((group) =>
      div(
        'dv-cards',
        group
          .map(([kind, name, day, size]) =>
            kind === 'folder'
              ? div('dv-card dir', driveIcon(kind), b(name), ic('ellipsis', 'drive-menu'))
              : div(
                  'dv-card',
                  div('dv-pic ' + driveKinds[kind][1], i(driveKinds[kind][0], 34)),
                  div('dv-cap', copy(name, day + ' · ' + size), ic('ellipsis', 'drive-menu')),
                ),
          )
          .join(''),
      ),
    )
    .join('')
function drivePage(place, body, { path = [], bar, actions, find = true, cards = false } = {}) {
  const at = drivePlaces.find(([id]) => id === place)
  const crumbs = [[at[1], place], ...path.map((name) => [name])]
  const side = div(
    'dv-side',
    '<h2>드라이브</h2>',
    main('올리기', 'drive-upload', 'upload'),
    `<nav>${drivePlaces.map(([id, name, icon]) => go(id, i(icon, 18) + name, 'dv-place' + (id === place ? ' cur' : ''))).join('')}</nav>`,
    div('dv-used', div('dv-line', '<em style="width:38%"></em>'), small('회사 용량 38GB / 100GB')),
  )
  const crumb = div(
    'dv-crumb',
    path.length ? phoneOnly(ic('arrow-left', place)) : '',
    crumbs
      .map(([name, to], j) =>
        j < crumbs.length - 1 ? pcOnly(flex(go(to, name, 'up'), i('chevron-right', 18))) : b(name),
      )
      .join(''),
  )
  const tools = find
    ? pcOnly(search('파일 이름 검색', 'drive-search')) +
      pcOnly(
        div('dv-view', go('drive', i('list', 18), cards ? '' : 'cur'), go('drive-cards', i('layout-grid', 18), cards ? 'cur' : '')),
      ) +
      phoneOnly(ic('search', 'drive-search')) +
      phoneOnly(ic(cards ? 'list' : 'layout-grid', cards ? 'drive' : 'drive-cards'))
    : ''
  const add = actions ?? pcOnly(btn('새 폴더', null, 'folder-plus')) + phoneOnly(ic('folder-plus'))
  return (
    desk(
      'drive',
      side +
        div(
          'dv-main',
          bar ?? div('dv-bar', crumb, flex(tools, add)),
          phoneOnly(div('dv-tabs', tabs(drivePlaces.map(([id, name]) => [id, name]), place))),
          body,
          place === 'drive-trash' || (place === 'drive-shared' && !path.length) ? '' : phoneOnly(div('dv-float', main('올리기', 'drive-upload', 'upload'))),
        ),
      'drv',
    ) + DRIVE_CSS
  )
}
const driveList = (body = '') => drivePage('drive', driveTable(driveMine) + body)
const sharedList = () =>
  drivePage('drive-shared', driveTable(driveShared, '함께 쓰는 사람'), {
    actions:
      pcOnly(btn('공유 폴더 만들기', 'drive-share-new', 'folder-plus')) +
      phoneOnly(ic('folder-plus', 'drive-share-new')),
  })
const uploadLine = (icon, name, state, action, { done = 0, bad = false } = {}) =>
  div(
    'dv-up' + (bad ? ' dv-bad' : ''),
    i(bad ? 'circle-alert' : icon, 18),
    copy(name, state),
    action,
    done ? div('dv-line', `<em style="width:${done}%"></em>`) : '',
  )
const sharedWith = (who, role, menu = '') =>
  div('dv-person', who, div('dv-role', role + i('chevron-down', 15)), menu)
// 만든 사람은 권한을 바꿀 수 없어 목록 위에 따로 둔다.
const madeBy = (who) => div('stack', b('만든 사람'), who)
const team = (name, count) => flex(box('users-round', 'mint'), copy(name, count))
const shareWindow = (base, close, name, first, rows, done) =>
  modal(
    base,
    close,
    name,
    first +
      div(
        'field',
        '<strong>함께 쓰는 사람</strong>',
        div('input select', div('fieldval', placeholder('이름 또는 팀 추가')), i('chevron-down', 16)),
        div('', rows),
      ),
    footer(close, done),
  )
const roleMenu = () =>
  `<div class="dv-menu" style="right:0;top:50px;width:148px">${div('', '편집')}${div('dv-pick', '보기' + i('check', 16))}${div('sep')}${div('red', '공유 해제')}</div>`

function drive(id) {
  const yun = person('이윤서', '제품팀 · 기획자', 'blue')
  const folder = () =>
    drivePage(
      'drive-shared',
      driveTable(
        [
          ['folder', '로고', '12월 20일', '—', '박솔'],
          ['image', '첫 화면 시안.png', '오늘', '1.1MB', '박솔'],
          ['image', '소식지 표지.png', '어제', '2.3MB', '정다은'],
          ['doc', '디자인 기준.pdf', '12월 19일', '640KB', '정다은'],
        ],
        '올린 사람',
      ),
      {
        path: ['디자인 자료'],
        actions:
          pcOnly(btn('함께 쓰는 사람 3명', 'drive-share-edit', 'users')) +
          phoneOnly(ic('users', 'drive-share-edit')) +
          pcOnly(btn('새 폴더', null, 'folder-plus')) +
          phoneOnly(ic('folder-plus')),
      },
    )
  switch (id) {
    case 'drive':
      return driveList()
    case 'drive-cards':
      return drivePage('drive', driveCards(driveMine), { cards: true })
    case 'drive-empty':
      return drivePage(
        'drive',
        div('dv-none', box('hard-drive', 'lilac', 22), b('파일이 없어요'), pcOnly(btn('올리기', 'drive-upload', 'upload'))),
      )
    case 'drive-menu':
      return (
        drivePage(
          'drive',
          driveTable(driveMine, '', { on: 2 }) +
          `<div class="dv-menu" style="right:28px;top:284px">${div('', i('download', 17), '내려받기')}${div('', i('pencil', 17), '이름 변경')}${go('drive-move', i('folder-input', 17) + '이동')}${div('sep')}${go('drive-trash', i('trash-2', 17) + '삭제', 'red')}</div>`,
        ) + DRIVE_SHEET
      )
    case 'drive-upload':
      return driveList(
        div(
          'dv-box',
          between(b('파일 4개 올리는 중'), ic('x', 'drive')),
          uploadLine('file-text', '출시 안내문.pdf', '2.1MB / 3.4MB', ic('x'), { done: 62 }),
          uploadLine('file-image', '행사 사진.jpg', '올렸어요', i('check', 18)),
          uploadLine('file', '제품 소개 영상.mp4', '연결이 끊겼어요', btn('다시 시도', null, '', 'link'), { bad: true }),
          uploadLine('file', '설치도구.exe', '실행 파일은 올릴 수 없어요', ic('x'), { bad: true }),
        ),
      )
    case 'drive-search':
      return (
        drivePage(
          'drive',
          driveTable(
            [
              ['folder', '신규 서비스 출시', '어제', '—', '공유 폴더'],
              ['doc', '출시 준비 회의록.pdf', '오늘', '420KB', '내 드라이브'],
              ['doc', '출시 안내문.pdf', '오늘', '3.4MB', '신규 서비스 출시'],
            ],
            '위치',
          ),
          {
            bar: div(
              'dv-bar',
              flex(ic('arrow-left', 'drive'), div('search', i('search', 17), '출시', ic('x', 'drive'))),
              muted('3건'),
            ),
          },
        ) + DRIVE_FIND
      )
    case 'drive-trash':
      return drivePage(
        'drive-trash',
        driveTable(
          [
            ['doc', '지난 회의록.pdf', '12월 24일', '210KB', '내 드라이브'],
            ['folder', '예전 시안', '12월 20일', '—', '디자인 자료'],
          ],
          '원래 위치',
          { date: '삭제', action: ic('undo-2', 'drive') },
        ),
        { find: false, actions: btn('비우기', null, '', 'soft') },
      )
    case 'drive-move':
      return modal(
        driveList(),
        'drive',
        '이동',
        flex(driveIcon('doc'), b('출시 준비 회의록.pdf')) +
          div(
            'dv-tree',
            [
              ['hard-drive', '내 드라이브'],
              ['folder-closed', '2027 제품 계획', 'in'],
              ['folder-closed', '회의 자료', 'in'],
              ['users', '공유 폴더'],
              ['folder-closed', '디자인 자료', 'in cur'],
              ['folder-closed', '신규 서비스 출시', 'in'],
            ]
              .map(([icon, name, state = '']) =>
                div('dv-node ' + state, i(icon, 18), name, state.includes('cur') ? i('check', 17) : ''),
              )
              .join(''),
          ) +
          div('dv-with', '공개 대상: 박솔, 디자인팀, 이윤서'),
        footer('drive', '이동', 'drive-shared-folder'),
      )
    case 'drive-shared':
      return sharedList()
    case 'drive-shared-folder':
      return folder()
    case 'drive-share-new':
      return shareWindow(
        sharedList(),
        'drive-shared',
        '공유 폴더 만들기',
        inp('폴더 이름', '연말 행사') + madeBy(person('김하늘', '제품팀 · 대표')),
        sharedWith(team('디자인팀', '2명'), '편집') +
          sharedWith(yun, '보기'),
        '만들기',
      )
    case 'drive-share-edit':
      return shareWindow(
        folder(),
        'drive-shared-folder',
        '디자인 자료 공유',
        madeBy(person('박솔', '디자인팀 · 디자이너', 'pink')),
        sharedWith(team('디자인팀', '2명'), '편집') +
          sharedWith(yun, '보기', roleMenu()),
        '저장',
      )
  }
}
