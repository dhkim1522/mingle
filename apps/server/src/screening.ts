import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createConnection } from 'node:net'
import { isAbsolute } from 'node:path'
import { ApiFailure } from './core'

// Read an operator-supplied, bounded, local list of SHA-256 fingerprints.
// This is a denylist, independent of the salted password hashes in accounts.
export function loadBlocklist(file?: string) {
  if (!file) return new Set<string>()
  if (!isAbsolute(file) || statSync(file).size > 8 * 1024 * 1024) throw Error('Invalid password blocklist')
  const rows = readFileSync(file, 'utf8').trim().toLowerCase().split(/\r?\n/)
  if (!rows.every((r) => /^[\da-f]{64}$/.test(r))) throw Error('Invalid password blocklist entry')
  return new Set(rows)
}
const blocked = loadBlocklist(process.env.MINGLE_BLOCKLIST)
export function listed(candidate: string, list = blocked) {
  return list.has(createHash('sha256').update(candidate).digest('hex'))
}

// ClamD INSTREAM on a configured local Unix socket. No network or public upload.
// Once enabled, a broken socket, timeout or ambiguous answer fails closed.
export async function safeContent(bytes: Buffer, path = process.env.MINGLE_CLAMD_SOCKET) {
  if (!path) return true
  if (!isAbsolute(path)) throw new ApiFailure(503, 'SCAN_UNAVAILABLE')
  return new Promise<boolean>((resolve, reject) => {
    const socket = createConnection({ path })
    const stop = () => {
      socket.destroy()
      reject(new ApiFailure(503, 'SCAN_UNAVAILABLE'))
    }
    const deadline = setTimeout(stop, 5000)
    socket.once('error', stop)
    let reply = ''
    let answered = false
    socket.once('close', () => {
      clearTimeout(deadline)
      if (!answered) stop()
    })
    socket.on('data', (chunk) => {
      reply += chunk.toString('utf8')
      if (reply.length > 1024) return stop()
      if (!reply.includes('\0')) return
      answered = true
      socket.destroy()
      if (reply === 'stream: OK\0') resolve(true)
      else if (/^stream: [^\0\r\n]+ FOUND\0$/.test(reply)) resolve(false)
      else stop()
    })
    socket.once('connect', () => {
      socket.write('zINSTREAM\0')
      for (let i = 0; i < bytes.length; i += 65536) {
        const slice = bytes.subarray(i, i + 65536)
        const length = Buffer.alloc(4)
        length.writeUInt32BE(slice.length)
        socket.write(length)
        socket.write(slice)
      }
      socket.write(Buffer.alloc(4))
    })
  })
}
