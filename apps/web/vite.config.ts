import { createReadStream } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'local-reference',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url !== '/reference.html') return next()
          res.setHeader('Content-Type', 'text/html;charset=utf-8')
          createReadStream(new URL('../../docs/design/review.html', import.meta.url)).pipe(res)
        })
      },
    },
  ],
  build: { assetsInlineLimit: 0 },
  server: { host: '127.0.0.1' },
})
