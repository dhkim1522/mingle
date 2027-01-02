import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { managementFonts, signInFonts } from './src/product/font-ranges.ts'
import { mouseHover } from './src/product/mouse-hover.ts'

const mark = readFileSync(new URL('../../packages/assets/src/mark.svg', import.meta.url), 'utf8')
const gatedRanges = Object.keys({ ...signInFonts, ...managementFonts })
const firstFonts = Object.keys(signInFonts)
  .map(
    (range) =>
      `<link rel="preload" as="font" type="font/woff2" crossorigin href="./node_modules/@fontsource-variable/noto-sans-kr/files/noto-sans-kr-${range}-wght-normal.woff2">`,
  )
  .join('\n')

export default defineConfig({
  plugins: [
    {
      name: 'mingle-startup',
      configureServer(server) {
        server.middlewares.use('/mingle.svg', (_request, response) => {
          response.setHeader('Content-Type', 'image/svg+xml')
          response.end(mark)
        })
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'mingle.svg', source: mark })
      },
      enforce: 'pre',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          html.replace('<!-- first-fonts -->', firstFonts).replace('<!-- brand-mark -->', mark),
      },
      transform(css, id) {
        // New glyphs encountered on later screens should never swap under the reader.
        if (id.endsWith('/@fontsource-variable/noto-sans-kr/index.css'))
          return css.replace(/@font-face\s*\{[^}]*\}/g, (face) => {
            // WebKit abandons optional fonts after ~100 ms. JS already waits for
            // the critical ranges and locks in a fallback before showing text.
            if (gatedRanges.some((range) => face.includes(`noto-sans-kr-${range}-wght-`))) return face
            return face.replace('font-display: swap', 'font-display: optional')
          })
      },
    },
    {
      name: 'mingle-preload-login',
      apply: 'build',
      transformIndexHtml(_, { bundle }) {
        // Start the login code and CSS with the document. Keeping the stylesheet
        // non-blocking preserves the inline loader and its module failure recovery.
        const main = Object.values(bundle ?? {}).find(
          (file) => file.type === 'chunk' && file.facadeModuleId?.endsWith('/src/product/main.tsx'),
        )
        if (main?.type !== 'chunk') throw Error('Missing product login chunk')
        // List the workspace files without a rel, so nothing loads until the login form
        // shows and main.tsx turns them into prefetches.
        const later = new Set<string>()
        const collect = (name: string) => {
          const file = bundle?.[name]
          if (file?.type !== 'chunk' || file === main || later.has(name)) return
          later.add(name)
          for (const css of file.viteMetadata?.importedCss ?? []) later.add(css)
          file.imports.forEach(collect)
        }
        const workspace = main.dynamicImports.find((name) => {
          const file = bundle?.[name]
          return file?.type === 'chunk' && file.facadeModuleId?.endsWith('/src/product/workspace.tsx')
        })
        if (!workspace) throw Error('Missing workspace chunk')
        collect(workspace)
        return [
          { tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: '/' + main.fileName } },
          ...Array.from(main.viteMetadata?.importedCss ?? [], (css) => ({
            tag: 'link',
            attrs: { rel: 'preload', as: 'style', href: '/' + css },
          })),
          ...Array.from(later, (name) => ({
            tag: 'link',
            attrs: { 'data-later': true, as: name.endsWith('.css') ? 'style' : 'script', href: '/' + name },
          })),
        ]
      },
    },
    react(),
    tailwindcss(),
  ],
  publicDir: 'product-public',
  css: { postcss: { plugins: [mouseHover] } },
  build: {
    outDir: 'dist-product',
    rollupOptions: { input: fileURLToPath(new URL('./product.html', import.meta.url)) },
  },
})
