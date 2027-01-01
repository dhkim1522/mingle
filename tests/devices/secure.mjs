import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A certificate for this run alone. Only the public half leaves this process, into the test app. */
function certificate() {
  const folder = mkdtempSync(join(tmpdir(), 'mingle-devices-'))
  const [key, cert] = ['key.pem', 'cert.pem'].map((name) => join(folder, name))
  try {
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=Mingle device tests']
        .concat(['-keyout', key, '-out', cert])
        .concat(['-addext', 'subjectAltName=IP:127.0.0.1', '-addext', 'extendedKeyUsage=serverAuth']),
      { stdio: 'ignore' },
    )
    return { key: readFileSync(key), cert: readFileSync(cert) }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/**
 * HTTPS in front of a device's line, because a phone keeps the login cookie only there. The server accepts
 * one address, its own, so that is put in the place of this one. Any other origin goes on as it is.
 * `port` is the one the device uses, when that is not the port opened here. `listen` opens a certain one.
 */
export async function secure(line, origin, { port, listen = 0 } = {}) {
  let own
  const pair = certificate()
  const forward = (req) =>
    request({
      host: '127.0.0.1',
      port: line.port,
      method: req.method,
      path: req.url,
      headers: {
        ...req.headers,
        host: new URL(origin).host,
        ...(req.headers.origin === own ? { origin } : {}),
      },
    })
  const open = new Set()
  const server = createServer(pair, (req, res) => {
    const upstream = forward(req)
    upstream.on('response', (reply) => {
      res.writeHead(reply.statusCode, reply.headers)
      reply.pipe(res)
      reply.on('error', () => req.socket.destroy())
    })
    // A cut line must look like a lost network, not like an answer from a server.
    upstream.on('error', () => req.socket.destroy())
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  })
  server.on('upgrade', (req, socket, head) => {
    const upstream = forward(req)
    socket.on('error', () => upstream.destroy())
    socket.on('close', () => upstream.destroy())
    upstream.on('error', () => socket.destroy())
    upstream.on('response', () => socket.destroy())
    upstream.on('upgrade', (reply, other, rest) => {
      const headers = Object.entries(reply.headers).map(([name, value]) => `${name}: ${value}`)
      socket.write(['HTTP/1.1 101 Switching Protocols', ...headers, '', ''].join('\r\n'))
      if (rest.length) socket.write(rest)
      if (head.length) other.write(head)
      for (const [one, next] of [
        [socket, other],
        [other, socket],
      ]) {
        one.on('error', () => next.destroy())
        one.on('close', () => next.destroy())
        one.pipe(next)
      }
    })
    upstream.end()
  })
  server.on('connection', (socket) => {
    open.add(socket)
    socket.on('close', () => open.delete(socket))
  })
  server.listen(listen, '127.0.0.1')
  await once(server, 'listening')
  own = `https://127.0.0.1:${port ?? server.address().port}`
  return {
    origin: own,
    port: server.address().port,
    cert: pair.cert,
    async close() {
      server.close()
      for (const socket of open) socket.destroy()
      await once(server, 'close')
    },
  }
}
