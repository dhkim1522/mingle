// Local development only. The browser, API cookies and WebSocket keep one origin.
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { createServer as tcpServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { developmentPort, workspace } from './local-runtime.mjs'
import ts from 'typescript'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
if (process.env.MINGLE_INSTANCE && process.env.MINGLE_INSTANCE !== 'dev') {
  throw Error('app:dev는 로컬 개발 환경에서만 실행하세요.')
}
const host = '127.0.0.1'
const port = developmentPort()
const target = 'http://' + host + ':' + (port + 3)
for (const p of [port, port + 3]) {
  const probe = tcpServer()
  probe.listen(p, host)
  await once(probe, 'listening')
  probe.close()
}

let apiReady = false
const vite = await createServer({
  root: resolve('apps/web'),
  configFile: resolve('apps/web/vite.product.ts'),
  appType: 'mpa',
  plugins: [
    {
      name: 'mingle-product-pages',
      transformIndexHtml(html) {
        return process.env.MINGLE_PASSWORD_LINKS_ENABLED === 'true'
          ? html.replace('<html ', '<html data-password-links="true" ')
          : html
      },
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          res.setHeader('X-Mingle-Workspace', workspace)
          const route = req.url?.split('?')[0]
          if (
            route?.startsWith('/v1/') ||
            route?.startsWith('/health/') ||
            ['/signup', '/invite', '/reset'].includes(route)
          ) {
            // Delay new requests while the API restarts. Never replay an in-flight write.
            for (let i = 0; !apiReady && i < 100 && !res.destroyed; i++) await wait(80)
            if (res.destroyed) return
            if (!apiReady) {
              res.writeHead(503).end()
              return
            }
          }
          if (['/login', '/app', '/admin', '/platform'].includes(route)) req.url = '/product.html'
          next()
        })
      },
    },
  ],
  server: {
    host,
    port,
    strictPort: true,
    cors: false,
    fs: {
      strict: true,
      allow: ['apps/web', 'packages', 'node_modules'].map((dir) => resolve(dir)),
      deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.local/**'],
    },
    proxy: {
      '^/(?:screens/.*|files/.*|font\\.css|wordmark\\.svg|mingle-kit\\.svg|share\\.png|style\\.css|view\\.js|mark\\.svg|lucide-license\\.txt)?(?:\\?|$)':
        {
          target,
          changeOrigin: false,
        },
      '/v1/': { target, ws: true, changeOrigin: false },
      '/health/': { target, changeOrigin: false },
      '/inquiries': { target, changeOrigin: false },
      '^/(signup|invite|reset)(\\?|$)': { target, changeOrigin: false },
    },
  },
})

let child
let prepared = false
let closing = false
let watcher
let restarts = Promise.resolve()
async function stopServer() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const stopped = once(child, 'exit')
  child.kill()
  await stopped
}
async function shutdown(code) {
  if (closing) return
  closing = true
  watcher?.close()
  await Promise.all([stopServer(), vite.close()])
  process.exitCode = code
}
process.once('SIGINT', () => shutdown(0))
process.once('SIGTERM', () => shutdown(0))
async function restart() {
  apiReady = false
  await stopServer()
  if (closing) return
  if (!prepared) {
    execFileSync(process.execPath, ['apps/server/dist/local.js', 'up'], { stdio: 'inherit' })
    prepared = true
  }
  execFileSync(process.execPath, ['apps/server/dist/compile-contract.js'], { stdio: 'inherit' })
  child = fork('apps/server/dist/main.js', [], {
    env: { UV_THREADPOOL_SIZE: '7', ...process.env, MINGLE_INSTANCE: 'watch' },
  })
  child.once('message', (message) => {
    if (message === 'ready') apiReady = true
  })
  child.once('exit', (code) => {
    apiReady = false
    if (code && !closing) console.error('API 실행 실패 · 서버 코드를 수정하면 다시 시도합니다.')
  })
  if (!vite.httpServer.listening) await vite.listen()
}

const report = (d) =>
  console.error(
    ts.formatDiagnostic(d, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: ts.sys.getCurrentDirectory,
      getNewLine: () => ts.sys.newLine,
    }),
  )
const compiler = ts.createWatchCompilerHost(
  'apps/server/tsconfig.json',
  { noEmitOnError: true },
  ts.sys,
  ts.createEmitAndSemanticDiagnosticsBuilderProgram,
  report,
  () => {},
)
// Start the API only after a complete, successful TypeScript build.
compiler.afterProgramCreate = (program) => {
  const errors = ts.getPreEmitDiagnostics(program.getProgram())
  if (errors.length) {
    for (const error of errors) report(error)
    return
  }
  const result = program.emit()
  if (result.emitSkipped) {
    for (const error of result.diagnostics) report(error)
    return
  }
  restarts = restarts.then(restart).catch(async (error) => {
    console.error(error.message)
    await shutdown(1)
  })
}
watcher = ts.createWatchProgram(compiler)
