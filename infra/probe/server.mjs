import http from 'node:http'
import { WebSocketServer } from 'ws'
import { pool, readiness, local } from './service.mjs'

const release = local ? process.env.RELEASE : process.env.RENDER_GIT_COMMIT
if (!release || (!local && !/^[a-f0-9]{40}$/.test(release))) throw Error('Missing release identity')
let pending, previous
async function check() {
  pending ??= readiness().finally(() => { pending = undefined })
  const result = await pending
  const state = JSON.stringify(result)
  if (previous !== state) {
    console.log(JSON.stringify({ event: 'readiness', ...result, time: new Date().toISOString() }))
    previous = state
  }
  return result.database && result.storage
}

const server = http.createServer({ requestTimeout: 10000, headersTimeout: 8000 }, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (!['GET','HEAD'].includes(req.method) ||
      !['/health/live','/health/ready'].includes(req.url)) return res.writeHead(404).end()
  const ready = req.url === '/health/live' || await check().catch(() => false)
  res.writeHead(ready ? 200 : 503, {'Content-Type': 'application/json'})
  res.end(JSON.stringify({status:ready ? 'ok' : 'unavailable', release}))
})
const socket = new WebSocketServer({ server, path:'/health/ws', maxPayload:64 })
socket.on('connection', client => {
  client.on('error', () => client.terminate())
  client.send('ready')
  client.close()
  setTimeout(() => client.terminate(), 2000).unref()
})
server.listen(Number(process.env.PORT), '0.0.0.0')
process.once('SIGTERM', () => {
  server.close(() => pool.end())
  setTimeout(() => process.exit(1), 8000).unref()
})
