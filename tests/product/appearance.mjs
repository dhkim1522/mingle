// Executed in Chromium via page.evaluate. Compare computed styles, including local overrides,
// to the product's root tokens. Avoid snapshots of messages, dates or employee data.
export function appearanceIssues(landing = false) {
  const root = document.querySelector('dialog[open],[role="dialog"]') || document.body
  const tokens = getComputedStyle(document.documentElement)
  const token = (name) => parseFloat(tokens.getPropertyValue('--' + name))
  const issues = new Set()
  function inspect(selector, check) {
    for (const element of root.querySelectorAll(selector)) {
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

  inspect('h1', (style, match) => {
    if (landing) {
      // The public hero scales with the viewport. Product pages use the UI kit.
      const size =
        innerWidth <= 760
          ? Math.min(55, Math.max(29, innerWidth * 0.0925))
          : Math.min(84, Math.max(42, innerWidth * 0.0565))
      match('font-size', style.fontSize, size)
      match('line-height', style.lineHeight, size * 1.18)
      match('font-weight', style.fontWeight, 820)
      if (style.fontFamily !== getComputedStyle(document.body).fontFamily) issues.add('hero · font-family')
      return
    }
    match('font-size', style.fontSize, token('font-page'))
    match('line-height', style.lineHeight, token('font-page') * token('leading-page'))
    match('font-weight', style.fontWeight, token('weight-page'))
    if (style.fontFamily !== tokens.fontFamily) issues.add('h1 · font-family')
  })
  inspect('.mg-tabs button', (style, match, _, rect) => {
    const line = token('font-helper') * token('leading-helper')
    match('font-size', style.fontSize, token('font-helper'))
    match('line-height', style.lineHeight, line)
    match('height', rect.height, Math.max(32, line + 12), 0.5)
    match('font-weight', style.fontWeight, 600)
  })
  inspect('.mg-btn', (_, match, button, rect) => {
    const minimum = { sm: 32, md: token('control-height'), lg: 48 }[button.dataset.size]
    if (!(rect.height >= minimum)) issues.add(`.mg-btn · ${button.dataset.size} · min-height ${minimum}`)
  })
  inspect('svg.lucide', (style, match) => match('stroke-width', style.strokeWidth, 1.8, 0.01))
  inspect(
    ':is(.mg-btn, .mg-icon, .mg-tabs button, .mg-search, .mg-navigation > button) > svg.lucide',
    (style, match, icon) => {
      // A page-level --icon-size override must not change both the result and the expectation.
      const control = icon.parentElement
      let size = token('icon-action')
      if (control.matches('.mg-search, .mg-btn[data-size="sm"], .mg-tabs button')) size = token('icon-inline')
      if (control.matches('.mg-navigation > button'))
        size = control.matches('.msw-rail > button') && innerWidth > 900 ? 22 : token('icon-nav')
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
  inspect('.mx-form:not(.mx-stack)', (style, match) => match('row-gap', style.rowGap, token('space-3')))
  inspect('.mx-stack, .mx-facts', (style, match) => match('row-gap', style.rowGap, 9))
  inspect('.mx-form label .mg-field', (style, match) =>
    match('margin-top', style.marginTop, token('space-1')),
  )
  return [...issues]
}

// Menus may include account dialogs, sign-out or links to a different shell.
export async function recordMenuCoverage(page, coverage) {
  const pages = await page.locator('nav.mg-navigation:visible > button:visible').evaluateAll((buttons) =>
    buttons
      .filter((button) => !button.matches('[data-utility], .mg-management-exit, .msw-account:not(.msw-bell)'))
      .map((button) => ({
        menu: button.parentElement.getAttribute('aria-label'),
        label: button.innerText.trim(),
        current: button.getAttribute('aria-current') === 'page',
      })),
  )
  for (const { menu, label, current } of pages) {
    if (!coverage.has(menu)) coverage.set(menu, new Map())
    const seen = coverage.get(menu)
    seen.set(label, current || seen.get(label) === true)
  }
}
