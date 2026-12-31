// The guide reads the same spec as design-system.md and tokens.json.
function guide() {
  const d = designSystem
  const items = (values, fn) => Object.values(values).map(fn).join('')
  const refs = (...ids) =>
    `<div class="ds-refs">${items(
      ids,
      (id) =>
        `<a href="#${id}"><span>${pages[id].no}</span>${pages[id].name}${sym('arrow-up-right', 14)}</a>`,
    )}</div>`
  const table = (
    headers,
    rows,
    cls = '',
  ) => `<table class="ds-grid ${cls}"><thead><tr>${items(headers, (h) => `<th scope="col">${h}</th>`)}</tr></thead>
    <tbody>${items(rows, (row) => `<tr>${items(row, (cell, i) => (i === 0 ? `<th scope="row">${cell}</th>` : `<td data-heading="${headers[i]}">${cell}</td>`))}</tr>`)}</tbody></table>`
  const dims = (rows, label = '구성 요소') => table([label, 'PC', '모바일', '적용 기준'], rows, 'ds-dims')
  const names = (rows) => rows.map(([name, meaning, avoid]) => [name, meaning, avoid.join(', ') || '-'])
  const subtitle = (title, desc = '') => `<h3>${title}</h3>${desc ? `<p>${desc}</p>` : ''}`
  const section = (id, html) => {
    const idx = Object.keys(d.chapters).indexOf(id) + 1
    const [, title, desc] = d.chapters[id]
    return `<section id="guide/${id}" class="ds-chapter" aria-labelledby="ds-${id}">
      <h2 id="ds-${id}"><span>0${idx}</span>${title}</h2><p>${desc}</p>${html}</section>`
  }
  const colors = (entries) =>
    `<div class="ds-colors">${items(
      entries,
      ([
        label,
        hex,
      ]) => `<button type="button" data-hex="${hex}" aria-label="${label} ${hex} 복사" title="색상값 복사">
    <span style="background:${hex}"></span><b>${label}</b><span>${hex} ${sym('copy', 13)}</span></button>`,
    )}</div>`
  const paint = (hex) =>
    `<button type="button" data-hex="${hex}" class="ds-hex" title="색상값 복사" aria-label="${hex} 복사"><span style="background:${hex}"></span>${hex}</button>`
  const typeRows = Object.values(d.type).map(([role, example, pc, mobile, weight, lh, ls]) => [
    `<span class="ds-glyph" style="--pc:${pc}px;--mobile:${mobile}px;line-height:${lh};font-weight:${weight};letter-spacing:${ls === '상속' ? '-0.35px' : ls}">${example}</span>`,
    role,
    pc,
    mobile,
    weight,
    lh,
    ls,
  ])
  const typography = `<div class="ds-font"><div><strong>Noto Sans KR</strong><span>Variable · 100–900</span></div>
    <div class="ds-toggle" role="group" aria-label="글자 예시 크기">
      <button data-sample="pc" aria-pressed="true">${sym('monitor', 16)}PC</button>
      <button data-sample="mobile" aria-pressed="false">${sym('smartphone', 16)}모바일</button>
    </div></div>
    ${table(['표기 예시', '역할', 'PC', '모바일', '굵기', '행간', '자간'], typeRows, 'ds-type')}
    <p class="ds-caption">크기는 px, 행간은 글자 크기의 배수입니다. 상속은 본문 14px에서 정한 자간 −0.025em(−0.35px)을 유지합니다. ${d.font.wrapping}</p>
    <details><summary>화면별 글자 크기 예외 ${sym('chevron-down')}</summary>${dims(d.exceptions, '적용 위치')}</details>
    ${refs('ops', 'company', 'chat', 'login')}`
  const palette = `${subtitle('기본 색상', '색상표에서 원하는 색을 누르면 HEX 값이 복사됩니다.')}${colors(d.colors)}
    ${subtitle('상태별 색 조합')}
    ${table(
      ['색상 예시', '글자', '바탕', '뜻', '상태'],
      Object.entries(d.tones).map(([tone, [, example, fg, bg, use]]) => [
        `<span class="ds-tag" style="color:${fg};background:${bg}">${example}</span>`,
        paint(fg),
        paint(bg),
        use,
        d.statuses[tone] ?? '-',
      ]),
      'ds-tones',
    )}
    ${subtitle(d.statusOrder.title, d.statusOrder.body)}<ol>${items(d.statusOrder.items, (text) => `<li>${text}</li>`)}</ol>
    ${subtitle(d.statusRules.title)}<ul>${items(d.statusRules.items, (text) => `<li>${text}</li>`)}</ul>
    ${subtitle('테마와 개인 강조색', d.themesRule)}<div class="ds-themes">${colors(d.themes)}</div>${refs('theme', 'settings', 'history')}`
  const space = `${subtitle('간격', '막대는 PC와 모바일의 여백을 같은 배율로 보여 줍니다.')}
    ${table(
      ['용도', 'PC', '모바일', '적용 위치'],
      Object.values(d.spacing).map(([name, a, b, usage]) => [
        name,
        ...[a, b].map((n) => `<span class="ds-measure">${n}<i style="width:${n * 3}px"></i></span>`),
        usage,
      ]),
      'ds-spacing',
    )}
    ${subtitle('모서리', d.radiiRule)}
    ${dims(Object.values(d.radii), '적용 대상')}
    ${subtitle('화면 구조', 'PC 1440px와 모바일 390px가 기준입니다. 시안은 700px 이하에서 모바일 배치를 사용합니다.')}
    ${dims(d.layouts, '영역')}
    ${subtitle('그림자')}
    ${table(
      ['표면', '가로 · 세로 · 흐림 · 색상'],
      Object.values(d.shadows).map(([role, value]) => [role, `<code>${value}</code>`]),
      'ds-shadows',
    )}
    ${refs('home', 'members', 'rules', 'board')}`
  // Each detail is a viewport onto an original PNG, without a second set of component styles.
  const crop = (id, w, x, y, cw, ch, alt) =>
    `<span class="ds-detail" style="width:${cw}px;aspect-ratio:${cw}/${ch}"><img src="screens/${id}-${w}.png" loading="lazy" alt="${alt}" style="width:${(100 * w) / cw}%;left:${(-100 * x) / cw}%;top:${(-100 * y) / ch}%"></span>`
  const examples = {
    buttons: [
      crop('create-company', 390, 26, 863, 338, 52, '취소와 다음'),
      crop('status', 390, 26, 576, 338, 52, '취소와 이용 정지'),
    ],
    fields: [
      crop('create-company', 390, 26, 255, 338, 104, '회사 코드와 접미사'),
      crop('invalid', 390, 26, 280, 338, 104, '회사 코드 형식 오류'),
      crop('task', 390, 26, 401, 338, 78, '업무 상태와 담당자 선택창'),
      crop('board', 390, 14, 196, 362, 53, '보드와 담당자 필터'),
    ],
    choices: [
      crop('alerts', 390, 26, 331, 338, 140, '설정 탭과 알림 스위치'),
      crop('roles', 390, 26, 472, 338, 150, '소속 체크와 조직 내 역할'),
    ],
    cards: [
      crop('roles', 390, 26, 118, 338, 105, '구성원 프로필과 상태'),
      crop('issued', 390, 26, 478, 338, 75, '비밀번호 전달 안내'),
    ],
    toasts: [crop('room-hidden', 390, 8, 616, 374, 138, '새 대화 버튼 위에 뜬 완료 토스트와 되돌리기')],
    dialogs: [
      crop('create-company', 390, 10, 20, 370, 98, '단계형 등록 헤더'),
      crop('create-company', 390, 26, 863, 338, 52, '하단 버튼 비율'),
    ],
  }
  const components = items(
    d.components,
    ({ id, title, body, rows, screens }) => `<div class="ds-component">
    ${subtitle(title, body)}<div class="ds-examples">${items(examples[id], (e) => `<div>${e}</div>`)}</div>${dims(rows)}${refs(...screens)}</div>`,
  )
  const iconsView = `<div class="ds-lucide">${sym('messages-square', 39)}<div><strong>Lucide</strong><p>24 × 24 · 선 1.8 · 둥근 끝과 모서리 · 채우기 없음 · 현재 글자색</p></div></div>
    ${table(
      ['아이콘', '용도', '크기', '적용 위치'],
      d.icons.sizes.map(([icon, name, n, use]) => [sym(icon, n), name, n + 'px', use]),
      'ds-sizes',
    )}
    <p class="ds-caption">${d.icons.rules}</p>
    ${subtitle('기능별 아이콘')}<div class="ds-icons">${items(d.icons.map, ([icon, label]) => `<div>${sym(icon, 22)}<span>${label}</span><small>${icon}</small></div>`)}</div>
    ${subtitle('브랜드 자산과 아이콘 영역')}<div class="ds-assets"><img src="assets/wordmark.svg" alt="Mingle 워드마크" width="119"><img src="assets/mark.svg" alt="밍글 심볼" width="39"><img src="assets/mingle-kit.svg" alt="밍글 일러스트" width="148"></div>
    ${dims(d.icons.containers)}${refs('start', 'roles', 'landing')}`
  const patterns = `<div class="ds-patterns">${items(
    d.patterns,
    ([title, body, screens]) => `<article>
    <a href="#${screens[0]}" class="ds-shot" aria-label="${pages[screens[0]].name} 열기"><img loading="lazy" src="screens/${screens[0]}-1440.png" alt=""></a>
    <div>${subtitle(title, body)}${refs(...screens)}</div></article>`,
  )}</div>`
  const states = `${table(
    ['상태', '원칙', '사용 문구'],
    d.states.map(([name, rule, example, id]) => [
      `<a href="#${id}">${name} ${sym('arrow-up-right', 14)}</a>`,
      rule,
      example,
    ]),
    'ds-states',
  )}
    ${subtitle('역할과 업무 이름')}${table(['역할', '뜻', '쓰지 않는 말'], names(d.names.roles), 'ds-states')}
    ${table(['업무와 화면', '뜻', '쓰지 않는 말'], names(d.names.work), 'ds-states')}
    ${subtitle('메뉴와 탭')}<ol>${items(d.names.rules, (rule) => `<li>${rule}</li>`)}</ol>
    ${subtitle('용어와 문장', d.copy)}${subtitle('키보드와 화면 전환', d.behavior)}
    <p class="ds-caption">${d.scopeNote}</p><a class="ds-up" href="#guide">처음으로 ${sym('chevron-up', 16)}</a>`
  return `<div class="guidepage" data-preview="${matchMedia('(max-width:700px)').matches ? 'mobile' : 'pc'}">
    <nav class="ds-toc" aria-label="디자인 시스템 목차"><div>${Object.entries(d.chapters)
      .map(([id, [title]]) => `<a href="#guide/${id}">${title}</a>`)
      .join('')}</div></nav>
    <div class="ds-intro"><div><h2>밍글 디자인 시스템</h2><p>${d.scope}<br>${d.principle}</p>
    <div class="ds-files"><a href="${document.getElementById('guideSpec').dataset.doc}" target="_blank" rel="noopener" aria-label="디자인 문서 MD 새 창에서 열기">디자인 문서 <span>MD</span>${sym('arrow-up-right', 15)}</a>
    <a href="tokens.json" target="_blank" rel="noopener" aria-label="디자인 토큰 JSON 새 창에서 열기">디자인 토큰 <span>JSON</span>${sym('arrow-up-right', 15)}</a></div></div>
    <img src="assets/mingle-kit.svg" alt=""></div>
    ${section('type', typography)}${section('color', palette)}${section('space', space)}${section('components', '<mingle-controls></mingle-controls>' + components)}
    ${section('icons', iconsView)}${section('patterns', patterns)}${section('states', states)}
    <div class="ds-toast" role="status"></div></div>`
}

function setSample(device) {
  const root = document.querySelector('.guidepage')
  root.dataset.preview = device
  root
    .querySelectorAll('[data-sample]')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.sample === device)))
}

function guideChapter() {
  if (page !== 'guide') return
  const toc = document.querySelector('.ds-toc')
  if (!toc) return
  const limit = toc.getBoundingClientRect().bottom + 28
  const sections = [...document.querySelectorAll('.ds-chapter')]
  const last = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2
  const selected =
    (last ? sections.at(-1) : sections.findLast((el) => el.getBoundingClientRect().top <= limit)) ||
    sections[0]
  for (const a of toc.querySelectorAll('a')) {
    if (a.hash === '#' + selected.id) a.setAttribute('aria-current', 'location')
    else a.removeAttribute('aria-current')
  }
}

function goToChapter() {
  const target = location.hash.startsWith('#guide/') ? document.getElementById(location.hash.slice(1)) : null
  if (!target?.classList.contains('ds-chapter')) window.scrollTo(0, 0)
  else {
    const toc = document.querySelector('.ds-toc')
    const y =
      target.getBoundingClientRect().top +
      window.scrollY -
      document.querySelector('.mast').offsetHeight -
      toc.offsetHeight -
      8
    window.scrollTo(0, y)
  }
  guideChapter()
}

let feedbackTimer
async function copySwatch(el) {
  const hex = el.dataset.hex
  let success = false
  try {
    await navigator.clipboard.writeText(hex)
    success = true
  } catch {
    const temp = document.createElement('textarea')
    temp.value = hex
    temp.style.cssText = 'position:fixed;top:0;opacity:0'
    document.body.append(temp)
    temp.select()
    try {
      success = document.execCommand('copy')
    } finally {
      temp.remove()
      el.focus({ preventScroll: true })
    }
  }
  const feedback = document.querySelector('.ds-toast')
  if (!feedback) return
  feedback.textContent = success ? hex + ' 복사했어요' : hex + ' 값을 직접 복사해 주세요.'
  clearTimeout(feedbackTimer)
  feedbackTimer = setTimeout(() => (feedback.textContent = ''), 1800)
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('.guidepage button')
  if (button?.dataset.sample) setSample(button.dataset.sample)
  if (button?.dataset.hex) copySwatch(button)
  const link = e.target.closest('.guidepage a[href^="#guide"]')
  if (link && link.hash === location.hash) {
    e.preventDefault()
    goToChapter()
  }
})
window.addEventListener('scroll', guideChapter, { passive: true })
window.addEventListener('resize', guideChapter)
