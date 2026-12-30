// Executed in Chromium via page.evaluate. Compare computed styles, including local overrides,
// to the product's root tokens. Avoid snapshots of messages, dates or employee data.
export function appearanceIssues(landing = false) {
  const root = document.querySelector('dialog[open],[role="dialog"]') || document.body
  // A list of people floats over the page, outside the window its field is in.
  const roots = [root, ...document.querySelectorAll('.mg-pick-menu')].filter(
    (one) => one === root || !root.contains(one),
  )
  const tokens = getComputedStyle(document.documentElement)
  const token = (name) => parseFloat(tokens.getPropertyValue('--' + name))
  const issues = new Set()
  function inspect(selector, check) {
    for (const element of roots.flatMap((one) => [...one.querySelectorAll(selector)])) {
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      const style = getComputedStyle(element)
      const match = (name, actual, expected, tolerance = 0.1) => {
        if (!(Math.abs(parseFloat(actual) - expected) <= tolerance)) {
          issues.add(`${selector} · ${name}: ${actual} (expected ${expected})`)
        }
      }
      check(style, match, element, rect)
    }
  }

  inspect('h1', (style, match, heading) => {
    if (landing) {
      // The public hero scales with the viewport. Product pages use the UI kit.
      const size = innerWidth <= 700 ? 32 : 52
      match('font-size', style.fontSize, size)
      match('line-height', style.lineHeight, size * 1.24)
      match('font-weight', style.fontWeight, 800)
      if (style.fontFamily !== getComputedStyle(document.body).fontFamily) issues.add('hero · font-family')
      return
    }
    const role = heading.closest('.mx-gate,.msw-start')
      ? 'intro'
      : heading.closest('.msw-conversation, .drive-bar')
        ? heading.dataset.direct === 'true'
          ? 'name'
          : 'room'
        : heading.closest('.msw-mail-read')
          ? 'intro'
          : heading.matches('.msw-mail-chosen')
            ? 'name'
            : heading.closest('.msw-mail-bar')
              ? 'room'
              : 'page'
    match('font-size', style.fontSize, token('font-' + role))
    match('line-height', style.lineHeight, token('font-' + role) * token('leading-' + role))
    match('font-weight', style.fontWeight, token('weight-' + role))
    if (style.fontFamily !== tokens.fontFamily) issues.add('h1 · font-family')
  })
  inspect('.mg-tabs button', (style, match, _, rect) => {
    const line = token('font-tab') * token('leading-tab')
    match('font-size', style.fontSize, token('font-tab'))
    match('line-height', style.lineHeight, line)
    match('height', rect.height, Math.max(token('tab-height'), line + 12), 0.5)
    match('font-weight', style.fontWeight, 600)
  })
  inspect('.mg-btn', (_, match, button, rect) => {
    const minimum = { sm: 32, md: token('control-height'), lg: token('action-height') }[button.dataset.size]
    if (!(rect.height >= minimum)) issues.add(`.mg-btn · ${button.dataset.size} · min-height ${minimum}`)
  })
  if (!matchMedia('(forced-colors: active)').matches) {
    inspect('.mg-field[placeholder]', (_, match, field) => {
      const placeholder = tokens.getPropertyValue('--placeholder').trim()
      const rgb = placeholder.match(/[a-f\d]{2}/gi).map((hex) => parseInt(hex, 16))
      const hint = getComputedStyle(field, '::placeholder')
      if (hint.color !== 'rgb(' + rgb.join(', ') + ')') issues.add('입력 예시 색상 · ' + hint.color)
      match('opacity', hint.opacity, 1, 0)
    })
    inspect('select.mg-field', (style, match, select) => {
      if (select.multiple || select.size > 1) return
      const compact = select.hasAttribute('data-compact')
      if (style.appearance !== 'none' || style.backgroundImage === 'none') issues.add('select · 화살표 누락')
      match('아이콘 크기', style.backgroundSize, 16)
      match('아이콘 여백', style.getPropertyValue('--select-inset'), compact ? 6 : 10)
      match('텍스트 끝 여백', style.paddingInlineEnd, compact ? 26 : 32)
      if (select.matches('.ma-filters > select,.staff-inline > select')) {
        const available = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        if (available < parseFloat(style.fontSize) * 4.4)
          issues.add('select · 상태 필터의 글자 공간이 부족합니다')
        const refresh = select.nextElementSibling
        if (refresh?.matches('.mg-icon')) {
          const button = refresh.getBoundingClientRect()
          const field = select.getBoundingClientRect()
          if (button.top >= field.bottom) issues.add('select · 새로고침 버튼이 다음 줄로 밀립니다')
        }
      }
    })
  }
  inspect('.mg-icon, .mg-org-expand, .msw-attach .mg-file-picker', (_, match, button, box) => {
    if (box.width < 36 || box.height < 41) issues.add('아이콘 동작 영역 · 최소 36 × 41')
    const control = button instanceof HTMLLabelElement ? button.control : button
    if (!control?.getAttribute('aria-label')?.trim()) issues.add('아이콘 동작 이름 누락')
    if (control && control !== button) {
      const input = control.getBoundingClientRect()
      for (const edge of ['left', 'top', 'right', 'bottom']) {
        match('파일 선택 영역 ' + edge, input[edge], box[edge])
      }
    }
    const icon = button.querySelector('svg')?.getBoundingClientRect()
    if (!icon) issues.add('아이콘 누락')
    else {
      match('icon-x', icon.left + icon.width / 2, box.left + box.width / 2, 1)
      match('icon-y', icon.top + icon.height / 2, box.top + box.height / 2, 1)
    }
  })
  // The whole row is the control. What shows the choice is the mark at its end.
  inspect('.mg-pick-row', (_, match, row, box) => {
    const input = row.querySelector('input').getBoundingClientRect()
    for (const edge of ['left', 'top', 'right', 'bottom'])
      match('선택 영역 ' + edge, input[edge], box[edge], 1)
    if (box.height < 44) issues.add('사람 목록 · 한 줄 최소 높이 44')
    const shown = row.querySelector('.mg-pick-mark > *')?.getBoundingClientRect()
    if (row.querySelector('input').checked !== !!shown?.width) issues.add('사람 목록 · 선택 표시 오류')
    if (shown && (shown.right > box.right || shown.left < box.left)) issues.add('사람 목록 · 선택 표시 잘림')
  })
  // A switch in a form keeps a hidden checkbox for the browser. The switch itself is checked below.
  inspect(
    'input[type="checkbox"]:not(.mg-pick-row > input, [aria-hidden="true"])',
    (style, match, check, box) => {
      match('width', box.width, 17)
      match('height', box.height, 17)
      if (matchMedia('(forced-colors: active)').matches) return
      match('radius', style.borderRadius, 5)
      if (check.checked && style.backgroundImage === 'none') issues.add('체크박스 선택 표시 누락')
    },
  )
  inspect('.mg-switch', (style, match, control, box) => {
    match('width', box.width, 43)
    match('height', box.height, 24)
    if (control.getAttribute('aria-checked') === 'false' && !matchMedia('(forced-colors: active)').matches) {
      // On dark pages the grey of the text would outshine the switch that is on.
      const dark = document.documentElement.dataset.mode === 'dark'
      const color = tokens.getPropertyValue(dark ? '--field-line' : '--muted').trim()
      const rgb = color.match(/[a-f\d]{2}/gi).map((hex) => parseInt(hex, 16))
      if (style.backgroundColor !== 'rgb(' + rgb.join(', ') + ')') issues.add('스위치 꺼짐 색상')
    }
  })
  inspect('svg.lucide', (style, match) => match('stroke-width', style.strokeWidth, 1.8, 0.01))
  inspect(
    ':is(.mg-btn, .mg-icon, .mg-tabs button, .mg-search, .mg-navigation > button) > svg.lucide',
    (style, match, icon) => {
      // A page-level --icon-size override must not change both the result and the expectation.
      const control = icon.parentElement
      let size = token('icon-action')
      if (control.matches('.mg-search, .mg-btn')) size = token('icon-inline')
      if (control.matches('.mg-tabs button, .msw-contact > .mg-icon, .mg-icon.mx-edit')) size = 16
      if (control.matches('.mg-navigation > button'))
        size = control.matches('.msw-rail > button') ? 22 : token('icon-nav')
      if (control.matches('.msw-more-menu > .mg-btn:not(.msw-mine)')) size = token('icon-nav')
      // On a phone the actions for chosen mails are icons without words.
      if (control.matches('.msw-mail-tools > .mg-btn') && innerWidth <= 700) size = token('icon-action')
      match('width', style.width, size)
      match('height', style.height, size)
    },
  )
  inspect('.mx-header, .msw-top, .staff-header', (style, match, header) => {
    // On narrow boards the filter bar replaces the page title.
    if (header.querySelector('h1')?.clientHeight) match('min-height', style.minHeight, token('header-height'))
  })
  inspect('.mx-body', (style, match) => match('row-gap', style.rowGap, token('section-gap')))
  // A single input and its help text can be grouped as a compact information panel.
  inspect('.mx-form,.mx-stack', (style, match, form) =>
    match('row-gap', style.rowGap, form.closest('.mx-card') && innerWidth > 700 ? 17 : token('form-gap')),
  )
  inspect('.mx-facts', (style, match) => match('row-gap', style.rowGap, token('fact-gap')))
  inspect('.mx-form label .mg-field', (style, match) =>
    match('margin-top', style.marginTop, token('field-gap')),
  )
  return [...issues]
}

// Runs in the page: the title line sits at one height on every page, and every dialog keeps its
// closing buttons whole at the bottom edge at any scroll position, with a filled cancel button.
// Buttons that belong to one <section> of the dialog stay in place.
export function frameIssues(titleCenter) {
  const issues = []
  const shown = (node) => node.checkVisibility() && node.getClientRects().length > 0
  const dialog = [...document.querySelectorAll('.mg-modal:not(.mg-drawer)')].filter(shown).at(-1)
  if (!dialog) {
    // The phone work page starts with its team picker; a conversation bar names the room, not the page.
    const title = [
      '.msw-inbox > header h1',
      '.msw-mobile-team',
      '.mx-header h1',
      ':not(.msw-conversation) > .msw-top h1',
    ]
      .map((selector) => [...document.querySelectorAll(selector)].filter(shown).at(-1))
      .find(Boolean)
    if (title && titleCenter) {
      const { top, height } = title.getBoundingClientRect()
      const center = top + height / 2
      if (Math.abs(center - titleCenter) > 0.75) issues.push(['title center', center, titleCenter])
    }
    return issues
  }
  const rows = [...dialog.querySelectorAll('.mx-actions, .mp-actions')].filter(shown)
  for (const row of rows.filter((node) => node.closest('section'))) {
    if (getComputedStyle(row).position === 'sticky') issues.push(['section buttons', row.innerText])
  }
  const closing = rows.filter((node) => !node.closest('section')).at(-1)
  if (!closing) return issues
  const { position } = getComputedStyle(closing)
  // The full-page schedule form registers from its heading line.
  if (position === 'absolute') return issues
  const panel = innerWidth > 900 ? (closing.closest('.msw-event-card') ?? dialog) : dialog
  const start = dialog.scrollTop
  for (const part of [0, 0.5, 1]) {
    dialog.scrollTop = part * (dialog.scrollHeight - dialog.clientHeight)
    // A card longer than the dialog runs past its lower edge, where the buttons stay in sight.
    const edge = Math.min(panel.getBoundingClientRect().bottom, dialog.getBoundingClientRect().bottom)
    const gap = edge - closing.getBoundingClientRect().bottom
    if (position !== 'sticky' || Math.abs(gap) > 2) issues.push(['dialog buttons', position, part, gap])
  }
  dialog.scrollTop = start
  const cancel = closing.querySelector(':scope > .mg-btn[data-variant="secondary"]:first-child')
  if (cancel) {
    const sample = document.createElement('i')
    sample.style.background = 'var(--soft)'
    dialog.append(sample)
    const filled = getComputedStyle(sample).backgroundColor
    sample.remove()
    if (getComputedStyle(cancel).backgroundColor !== filled) issues.push(['cancel fill', filled])
  }
  return issues
}

// Menus may include account dialogs, sign-out or links to a different shell.
export async function recordMenuCoverage(page, coverage) {
  const pages = await page.locator('nav.mg-navigation:visible > button:visible').evaluateAll((buttons) =>
    buttons
      .filter((button) => !button.matches('[data-utility], .mg-management-exit, .msw-account:not(.msw-bell)'))
      .map((button) => ({
        menu: button.parentElement.getAttribute('aria-label'),
        // The unread count changes independently of the bell's destination.
        label: button.matches('.msw-bell') ? button.getAttribute('aria-label') : button.innerText.trim(),
        current: button.getAttribute('aria-current') === 'page',
      })),
  )
  for (const { menu, label, current } of pages) {
    if (!coverage.has(menu)) coverage.set(menu, new Map())
    const seen = coverage.get(menu)
    seen.set(label, current || seen.get(label) === true)
  }
}
