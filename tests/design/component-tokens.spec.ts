import { expect, type Page, test } from '@playwright/test'

// Common controls must take their size, colour and focus ring from design tokens, at desktop and
// mobile widths (the tokens change below 700px). This guards shared components without screenshots:
// a component fails when its value differs from the token's, or the token is missing. A hardcoded
// value that happens to equal the token passes; the usage test catches hardcoded colours.
type Check = [property: string, token: string, probe?: string]
const cases: { title: string; args?: string; selector: string; checks: Check[] }[] = [
  {
    title: 'Button',
    selector: '.mg-btn',
    checks: [
      ['min-height', '--control-height'],
      ['background-color', '--accent', 'background-color'],
      ['border-radius', '--radius'],
      ['font-size', '--font-body'],
    ],
  },
  {
    title: 'Button',
    args: 'variant:secondary',
    selector: '.mg-btn',
    checks: [
      ['min-height', '--control-height'],
      ['background-color', '--surface', 'background-color'],
      ['border-top-color', '--button-line', 'color'],
      ['color', '--button-ink', 'color'],
    ],
  },
  ...['Input', 'Select', 'Textarea'].map((title) => ({
    title,
    selector: '.mg-field',
    checks: [
      // A textarea is taller by design: several rows.
      ...(title === 'Textarea' ? [] : [['min-height', '--field-height'] as Check]),
      ['border-radius', '--radius'],
      ['font-size', '--font-input'],
      ['border-top-color', '--field-line', 'color'],
      ['background-color', '--surface', 'background-color'],
    ] as Check[],
  })),
]

let stories: Record<string, { id: string; title: string; type: string }>
test.beforeAll(async ({ request }) => {
  stories = (await (await request.get('/storybook/index.json')).json()).entries
})

// The computed value a token gives the same property, read from a probe element in the story.
const resolve = (page: Page, property: string, token: string) =>
  page.evaluate(
    ([property, token]) => {
      const probe = document.createElement('div')
      probe.style.setProperty(property, `var(${token})`)
      document.body.append(probe)
      const value = getComputedStyle(probe).getPropertyValue(property)
      probe.remove()
      return value
    },
    [property, token],
  )

for (const width of [1440, 390])
  for (const { title, args, selector, checks } of cases)
    test(`${title}${args ? ' ' + args : ''} uses tokens at ${width}px`, async ({ page }) => {
      const story = Object.values(stories).find((s) => s.type === 'story' && s.title.endsWith('· ' + title))
      expect(story, title).toBeTruthy()
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`/storybook/iframe.html?id=${story?.id}&viewMode=story${args ? '&args=' + args : ''}`)
      const control = page.locator('#storybook-root ' + selector).first()
      await expect(control).toBeVisible()
      for (const [property, token, probe = property] of checks) {
        const expected = await resolve(page, probe, token)
        expect(expected, `${token} is defined`).not.toBe('')
        await expect(control, `${title} ${property} ← ${token}`).toHaveCSS(property, expected)
      }
      if (title === 'Button' && !args) {
        // Keyboard focus, so :focus-visible applies. The story frame may hold other focusable nodes.
        for (let i = 0; i < 5 && !(await control.evaluate((el) => el === document.activeElement)); i++)
          await page.keyboard.press('Tab')
        await expect(control).toBeFocused()
        await expect(control).toHaveCSS('outline-color', await resolve(page, 'color', '--accent-ink'))
        await expect(control).toHaveCSS('outline-width', '3px')
      }
    })
