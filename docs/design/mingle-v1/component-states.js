// Interactive specimens are isolated so the viewer cannot override product styles.
function controlSample(kind, state, title) {
  const locked = ['disabled', 'locked', 'busy'].includes(state)
  const selected = ['selected', 'on', 'locked'].includes(state)
  const focus = ['input', 'search', 'select', 'filter'].includes(kind) ? 'focus' : 'focus-visible'
  const pose = state === 'focus' ? focus : state === 'pressed' ? 'active' : state
  const props = `data-pose="${pose}" ${locked ? 'disabled' : ''} ${state === 'error' ? 'aria-invalid="true"' : ''}`
  const icon = (name) => sym(name, 19).replace('<svg ', '<svg class="lucide" ')
  const buttons = { primary: '저장', secondary: '취소', ghost: '더 보기', danger: '삭제' }
  if (buttons[kind])
    return `<button type="button" class="mg-btn" data-variant="${kind}" ${props} ${state === 'busy' ? 'aria-busy="true"' : ''}>${buttons[kind]}</button>`
  if (kind === 'icon')
    return `<button type="button" class="mg-icon" aria-label="다음 달" ${props}>${icon('chevron-right')}</button>`
  if (kind === 'file')
    return `<div class="mg-file-field">
      <label class="mg-file-picker" ${state === 'focus' ? 'style="outline:2px solid var(--accent);outline-offset:2px"' : ''} ${locked ? 'data-disabled="true"' : ''}>
        ${icon('paperclip')}<span class="mg-file-picker-copy"><strong>파일 첨부</strong>
        <small class="mg-file-picker-pc">파일을 끌어 놓거나 눌러서 선택해 주세요.</small>
        <small class="mg-file-picker-mobile">눌러서 파일을 선택해 주세요.</small></span>
        <input type="file" multiple aria-label="파일 첨부" ${props}>
      </label>
      ${state === 'filled' ? `<div class="mg-attachment-row"><span class="mg-attachment-file">${icon('file-text')}<b>영수증.txt</b><small>1 KB</small></span></div>` : ''}
    </div>`
  if (kind === 'input' || kind === 'search') {
    const search = kind === 'search'
    const field = `<input class="mg-field" aria-label="${search ? '이름 검색' : '이름'}" placeholder="${search ? '검색' : '이름'}" value="${state === 'filled' ? '박솔' : state === 'error' ? '박' : ''}" ${props}>`
    return search ? `<div class="mg-search">${icon('search')}${field}</div>` : field
  }
  if (kind === 'select' || kind === 'filter') {
    const filter = kind === 'filter'
    const options = filter ? ['모든 상태', '검토 대기', '완료'] : ['선택', '제품팀', '디자인팀']
    return `<select class="mg-field" aria-label="${filter ? '상태' : '소속 팀'}" ${filter ? 'data-compact' : ''} ${props}>${options.map((name, i) =>
      `<option ${selected && i === 1 ? 'selected' : ''}>${name}</option>`).join('')}</select>`
  }
  if (kind === 'checkbox')
    return `<label class="mg-check"><input type="checkbox" ${props} ${selected ? 'checked' : ''}>제품팀</label>`
  if (kind === 'switch') {
    const value = selected ? 'checked' : 'unchecked'
    return `<button type="button" role="switch" aria-label="업무 카드 간격 좁게" aria-checked="${selected}" data-state="${value}" class="mg-switch" ${props}><span data-state="${value}"></span></button>`
  }
  if (kind === 'tabs') {
    const live = state === 'live'
    return `<fieldset class="mg-tabs" aria-label="업무 보기">${live ? '<button type="button" aria-pressed="true">전체</button>' : ''}
    <button type="button" aria-pressed="${selected}" ${props}>담당</button></fieldset>`
  }
  throw Error('Missing control ' + title)
}

function checklistSample(title, hint) {
  const row = (name, icon, checked = false) =>
    `<label class="mg-check mg-check-item">${icon ? sym(icon) : '<span class="mg-check-dot" data-tone="blue"></span>'}
      <span class="mg-check-name">${name}</span><input type="checkbox" ${checked ? 'checked' : ''}></label>`
  return `<section data-group="choices" data-kind="checklist" class="checklist-sample" aria-labelledby="title-checklist">
    <div><h4 id="title-checklist">${title}</h4>
      <div class="mg-check-list">${row('외근·미팅', '', true)}
        <div class="mg-check-row"><button type="button" class="mg-icon mg-check-expand" aria-label="제품본부 하위 조직" aria-expanded="true" aria-controls="sample-children">${sym('chevron-down')}</button>
          ${row('제품본부', 'building-2')}</div>
        <div id="sample-children" class="mg-check-children">${row('디자인팀', 'users-round', true)}${row('개발팀', 'users-round')}</div>
        ${row('내 일정만', 'user-round')}
      </div>
    </div><p>${hint}</p></section>`
}

function bindChecklist(section) {
  const expand = section.querySelector('.mg-check-expand')
  const children = section.querySelector('.mg-check-children')
  const parent = section.querySelector('.mg-check-row input')
  const teams = [...children.querySelectorAll('input')]
  const sync = () => {
    parent.checked = teams.every(team => team.checked)
    parent.indeterminate = !parent.checked && teams.some(team => team.checked)
  }
  expand.onclick = () => {
    children.hidden = !children.hidden
    expand.setAttribute('aria-expanded', String(!children.hidden))
  }
  parent.onchange = () => {
    for (const team of teams) team.checked = parent.checked
    sync()
  }
  children.onchange = sync
  sync()
}

function controlRow([kind, group, title, states, hint]) {
  if (kind === 'checklist') return checklistSample(title, hint)
  const labels = designSystem.controlStates.labels
  const message = { input: '두 글자 이상 입력해 주세요.', select: '팀을 선택해 주세요.', checkbox: '팀을 한 개 이상 선택해 주세요.' }
  const cells = states.map((state) => `<div class="sample" role="img" aria-label="${title} · ${labels[state]}${state === 'error' ? ' · ' + message[kind] : ''}">
    <div class="example" inert>${controlSample(kind, state, title)}</div>
    <span>${labels[state]}</span>${state === 'error' ? `<small>${message[kind]}</small>` : ''}
  </div>`).join('')
  return `<section data-group="${group}" data-kind="${kind}" aria-labelledby="title-${kind}">
    <div class="line"><div class="name"><h4 id="title-${kind}">${title}</h4>
    <button type="button" class="try" aria-label="${title} 직접 사용" aria-expanded="false" aria-controls="demo-${kind}">직접 사용 ${sym('chevron-down', 14)}</button></div>
    <div class="samples" style="--count:${states.length}">${cells}</div></div>
    <div class="demo" id="demo-${kind}" hidden>
      <div class="live">${controlSample(kind, 'live', title)}</div>
      <div class="help"><p>${hint}</p><output aria-live="polite"></output></div>
      <button type="button" class="reset">초기화</button>
    </div></section>`
}

customElements.define('mingle-controls', class extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return
    const root = this.attachShadow({ mode: 'open' })
    const { rows, groups } = designSystem.controlStates
    const choices = (values, field) => Object.entries(values).map(([value, label], i) =>
      `<button type="button" data-${field}="${value}" aria-pressed="${i === 0}">${label}</button>`).join('')
    root.innerHTML = `<style>${componentStyles}\n${sampleLayout}</style>
      <div class="tools">
        <div class="groups" role="group" aria-label="컴포넌트 종류">${choices({ all: '전체', ...groups }, 'filter')}</div>
        <div class="modes" role="group" aria-label="예시 색상 모드">${choices({ light: '라이트', dark: '다크' }, 'mode')}</div>
      </div>
      <div class="example-ui" data-mode="light" data-theme="lilac">${rows.map(controlRow).join('')}</div>
      <p class="foot">직접 사용을 열어 클릭하거나 Tab 키로 이동해 보세요. 예시의 값은 저장되지 않아요.</p>`
    root.querySelector('[data-pose="mixed"]').indeterminate = true
    const panel = root.querySelector('.example-ui')
    const activate = (button) => {
      for (const item of button.parentElement.children)
        item.setAttribute('aria-pressed', String(item === button))
    }
    root.addEventListener('click', (event) => {
      const button = event.target.closest('button')
      if (!button) return
      if (button.dataset.mode) {
        activate(button)
        panel.dataset.mode = button.dataset.mode
      } else if (button.dataset.filter) {
        activate(button)
        const filter = button.dataset.filter
        for (const row of panel.children)
          row.hidden = filter !== 'all' && row.dataset.group !== filter
      } else if (button.matches('.try')) {
        const demo = root.getElementById(button.getAttribute('aria-controls'))
        demo.hidden = !demo.hidden
        button.setAttribute('aria-expanded', String(!demo.hidden))
        if (!demo.hidden) demo.scrollIntoView({ block: 'nearest' })
      }
    })
    for (const section of panel.children) bindDemo(section)
  }
})

function bindDemo(section) {
  const kind = section.dataset.kind
  if (kind === 'checklist') return bindChecklist(section)
  const demo = section.querySelector('.demo')
  const live = demo.querySelector('.live')
  const output = demo.querySelector('output')
  const status = (text) => { output.textContent = text }
  let timer
  demo.querySelector('.reset').onclick = () => {
    clearTimeout(timer)
    live.innerHTML = controlSample(kind, 'live', section.querySelector('h4').textContent)
    status('초기화했어요.')
  }
  if (kind === 'file') {
    const files = []
    function add(selected) {
      files.push(...selected)
      status(files.map((file) => file.name).join(', '))
    }
    demo.querySelector('.reset').addEventListener('click', () => { files.length = 0 })
    live.addEventListener('change', (event) => {
      add(event.target.files)
      event.target.value = ''
    })
    live.addEventListener('dragover', (event) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      live.querySelector('label').dataset.dragging = ''
    })
    live.addEventListener('dragleave', (event) => {
      if (!live.contains(event.relatedTarget)) delete live.querySelector('label').dataset.dragging
    })
    live.addEventListener('drop', (event) => {
      event.preventDefault()
      delete live.querySelector('label').dataset.dragging
      add(event.dataTransfer.files)
    })
    return
  }
  // Like a form: typing clears the error, and the check runs once the value is committed.
  live.addEventListener('input', (e) => {
    const field = e.target
    if (kind === 'input') field.setAttribute('aria-invalid', 'false')
    status(field.type === 'checkbox' ? (field.checked ? '선택' : '선택 해제') : field.value)
  })
  if (kind === 'input')
    live.addEventListener('change', (e) => {
      const error = e.target.value.trim().length === 1
      e.target.setAttribute('aria-invalid', String(error))
      if (error) status('두 글자 이상 입력해 주세요.')
    })
  live.addEventListener('click', (event) => {
    const button = event.target.closest('button')
    if (!button) return
    if (kind === 'switch') {
      const checked = button.getAttribute('aria-checked') !== 'true'
      button.setAttribute('aria-checked', String(checked))
      button.dataset.state = button.firstElementChild.dataset.state = checked ? 'checked' : 'unchecked'
      status(checked ? '켜짐' : '꺼짐')
    } else if (kind === 'tabs') {
      for (const item of button.parentElement.children)
        item.setAttribute('aria-pressed', String(item === button))
      status(button.textContent + ' 선택')
    } else if (kind === 'primary' || kind === 'danger') {
      button.disabled = true
      button.setAttribute('aria-busy', 'true')
      status('처리 중…')
      timer = setTimeout(() => {
        button.disabled = false
        button.removeAttribute('aria-busy')
        status('예시 동작을 마쳤어요.')
      }, 1100)
    } else status((button.getAttribute('aria-label') || button.textContent) + ' 버튼을 눌렀어요.')
  })
}

const sampleLayout = `
  :host { display:block; container-type:inline-size; margin-top:22px; color:#222540 }
  :host,button,input,select { font-family:inherit }
  [hidden] { display:none !important }
  button,select,input { scroll-margin-block:175px 32px }
  .tools,.groups,.modes,.line,.name,.try,.demo { display:flex; align-items:center }
  .tools { flex-wrap:wrap; justify-content:space-between; margin:0 0 14px; gap:12px }
  .tools button { color:#555f7a; font-weight:600; min-height:36px; padding:5px 13px; border-radius:10px }
  .tools button:focus-visible { outline-color:#5742bd }
  .groups,.modes { gap:3px; flex-wrap:wrap }
  .groups button:hover,.modes button:hover { color:#5742bd }
  .groups [aria-pressed=true] { background:#efedff; color:#5742bd }
  .modes { background:#eceef6; padding:4px; border-radius:13px }
  .modes button { min-height:34px; font-size:13px }
  .modes [aria-pressed=true] { color:#5742bd; background:white; box-shadow:0 1px 6px #24235710 }
  .example-ui { background:var(--surface); border:1px solid var(--line); border-radius:16px; overflow:clip }
  section:not([hidden]) ~ section:not([hidden]) { border-top:1px solid var(--divider) }
  .checklist-sample { display:grid; grid-template-columns:minmax(260px,315px) 1fr; gap:24px; align-items:center; padding:14px 20px }
  .checklist-sample .mg-check-children {padding-inline-start:50px}
  .checklist-sample p { font-size:14px; line-height:1.7 }
  @container (max-width:695px) { .checklist-sample { grid-template-columns:1fr; gap:12px; padding:12px } }
  .line { padding:15px 16px; gap:10px }
  .name { width:115px; flex:none; align-items:flex-start; flex-direction:column; gap:4px }
  h4 { font-size:14px; margin:0; font-weight:700; letter-spacing:-.035em }
  .try,.reset { gap:3px; font-size:12px; font-weight:600; color:var(--accent-ink); min-height:30px; border-radius:7px }
  .try[aria-expanded=true] svg { transform:rotate(180deg) }
  .try:hover,.reset:hover { text-decoration:underline }
  .samples { flex:1; min-width:0; display:grid; grid-template-columns:repeat(var(--count),minmax(0,1fr)); gap:10px 12px; align-items:start }
  .sample { min-width:0; text-align:center; color:var(--muted); font-size:12px }
  .example { display:flex; align-items:center; justify-content:center; color:var(--ink); font-size:var(--font-body); min-height:54px; margin-bottom:3px; pointer-events:none }
  .example .mg-field,.example .mg-search { width:100%; max-width:148px }
  .example .mg-btn[aria-busy]::after { animation:none; transform:scaleX(.63) }
  .sample > small { display:block; color:var(--danger); font-size:12px }
  .demo { gap:20px; padding:16px 20px; background:var(--canvas); border-top:1px solid var(--divider) }
  .live { display:flex; align-items:center; min-width:0; width:clamp(138px,30%,230px); min-height:46px }
  .live .mg-search { width:100% }
  .help { flex:1; color:var(--label); font-size:13px; overflow-wrap:anywhere }
  output { display:block; font-weight:600; color:var(--accent-ink) }
  .live:has([aria-invalid=true]) + .help output { color:var(--danger) }
  .reset { padding-inline:8px; border:1px solid var(--button-line); background:var(--surface) }
  .foot { margin-top:12px; font-size:13px; color:#555f7a }
  @container (min-width: 696px) {
    [data-group=buttons] .samples { grid-template-columns:repeat(6,minmax(0,1fr)) }
    [data-group=buttons] .sample:last-child { grid-column:-2 }
  }
  @container (max-width: 855px) {
    .line { flex-direction:column; align-items:stretch; padding:16px; gap:8px }
    .name { width:auto; flex-direction:row; align-items:center; justify-content:space-between }
    .try { font-size:13px; min-height:36px }
    .demo { gap:14px; padding:14px 16px }
  }
  @container (max-width: 695px) {
    .samples { grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px 12px }
    [data-kind=checkbox] .samples,[data-kind=tabs] .samples,[data-kind=search] .samples,[data-kind=filter] .samples { grid-template-columns:repeat(4,minmax(0,1fr)) }
    .demo { display:grid; grid-template-columns:1fr auto }
    .help { grid-column:1 / -1; grid-row:2 }
    .live { width:100%; max-width:230px }
  }
  @container (max-width: 545px) {
    .groups { width:100%; justify-content:space-between; gap:1px }
    .tools button { font-size:13px; padding-inline:7px }
    .modes button { padding-inline:12px }
    .line { padding:10px 12px 16px }
    .samples,section[data-kind] .samples { grid-template-columns:repeat(2,minmax(0,1fr)) }
    section[data-kind=icon] .samples,section[data-kind=switch] .samples { grid-template-columns:repeat(3,minmax(0,1fr)) }
    .try { min-height:41px }
  }
  @container (max-width: 312px) {
    [data-kind=filter] .line { padding-inline:6px }
    [data-kind=filter] .samples { gap:12px 4px }
    .tools button { font-size:12px; padding-inline:5px }
    .modes button { padding-inline:12px }
    .demo { padding-inline:10px; gap:10px }
  }
`
