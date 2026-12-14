import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const mark = readFileSync(new URL('../../packages/assets/src/mark.svg', import.meta.url), 'utf8')
const firstFonts = [119, 118, 117, 116, 115, 114, 'latin']
  .map(
    (range) =>
      `<link rel="preload" as="font" type="font/woff2" crossorigin href="./node_modules/@fontsource-variable/noto-sans-kr/files/noto-sans-kr-${range}-wght-normal.woff2">`,
  )
  .join('\n')

export default defineConfig({
  plugins: [
    {
      name: 'mingle-startup',
      enforce: 'pre',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          html.replace('<!-- first-fonts -->', firstFonts).replace('<!-- brand-mark -->', mark),
      },
      transform(css, id) {
        // New glyphs encountered on later screens should never swap under the reader.
        if (id.endsWith('/@fontsource-variable/noto-sans-kr/index.css'))
          return css.replaceAll('font-display: swap', 'font-display: optional')
      },
    },
    react(),
    tailwindcss(),
  ],
  publicDir: false,
  build: {
    outDir: 'dist-product',
    rollupOptions: { input: fileURLToPath(new URL('./product.html', import.meta.url)) },
  },
})
