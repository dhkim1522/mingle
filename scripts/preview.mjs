import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const port = Number(process.env.MINGLE_PREVIEW_PORT || 49832)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const mime = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.txt': 'text/plain',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
}
const server = createServer((req, res) => {
  const missing = () => res.writeHead(404).end()
  if (!['HEAD', 'GET'].includes(req.method) || req.headers.host !== '127.0.0.1:' + port) return missing()
  let url
  try {
    url = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname)
  } catch {
    return missing()
  }
  if (url === '/storybook') return res.writeHead(302, { Location: '/storybook/' }).end()
  const book = url.startsWith('/storybook/')
  const base = resolve(root, book ? 'apps/storybook/dist' : 'apps/web/dist')
  const filename = resolve(
    base,
    (book ? url.slice(11) : url.slice(1)) + (url.endsWith('/') ? 'index.html' : ''),
  )
  const file = url === '/reference.html' ? resolve(root, 'docs/design/review.html') : filename
  if (!filename.startsWith(base + sep) || file.includes('\0') || !mime[extname(file)]) return missing()
  const stats = statSync(file, { throwIfNoEntry: false })
  if (!stats?.isFile()) return missing()
  const contentType = mime[extname(file)]
  res.writeHead(200, {
    'Content-Type': contentType + (contentType.startsWith('text/') ? '; charset=utf-8' : ''),
    'Content-Length': stats.size,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache',
    'Referrer-Policy': 'no-referrer',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res)
})
server.listen(port, '127.0.0.1', () => console.log('Mingle UI: http://127.0.0.1:' + port + '/'))
