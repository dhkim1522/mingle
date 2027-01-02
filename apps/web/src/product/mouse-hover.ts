import type { CSSOptions } from 'vite'

type Accepted = NonNullable<Exclude<NonNullable<CSSOptions['postcss']>, string>['plugins']>[number]

// A tap leaves :hover on until the next tap, so a touched row looks selected. Hover styles therefore apply
// only with a mouse. Everywhere else :hover becomes a class that no element has: the selector keeps its
// specificity, and the other states listed beside it still match.
export const mouseHover: Extract<Accepted, { postcssPlugin: string }> = {
  postcssPlugin: 'mouse-hover',
  Once(root, { AtRule }) {
    const limited = new WeakSet<object>()
    root.walkAtRules('media', (media) => {
      // Already limited by hand.
      if (media.params.includes('hover: hover')) media.walkRules((rule) => void limited.add(rule))
    })
    root.walkRules(/:hover/, (rule) => {
      if (limited.has(rule)) return
      // Without :hover this would match under a mouse as well.
      if (/:not\([^)]*:hover/.test(rule.selector))
        throw rule.error(':not(:hover)는 @media (hover: hover) 안에 쓰세요')
      const media = new AtRule({ name: 'media', params: '(hover: hover) and (pointer: fine)' })
      const mouse = rule.clone()
      limited.add(mouse)
      media.append(mouse)
      rule.after(media)
      rule.selector = rule.selector.replaceAll(':hover', '.no-hover')
    })
  },
}
