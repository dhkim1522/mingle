import { once } from 'node:events'
import { connect, createServer } from 'node:net'

/** One device's own way to the test server. Cutting it is the same as that device losing its network. */
export async function relay(target) {
  const open = new Set()
  let cut = false
  let deaf = false
  const server = createServer((socket) => {
    if (cut) return socket.destroy()
    const upstream = connect(target, '127.0.0.1')
    for (const [one, other] of [
      [socket, upstream],
      [upstream, socket],
    ]) {
      open.add(one)
      one.on('error', () => other.destroy())
      one.on('close', () => {
        open.delete(one)
        other.destroy()
      })
      one.on('data', (bytes) => {
        // The server did the work, but its answer gets lost on the way back.
        if (deaf && one === upstream) return
        if (!other.write(bytes)) one.pause()
      })
      other.on('drain', () => one.resume())
      one.on('end', () => other.end())
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const drop = () => {
    for (const socket of open) socket.destroy()
  }
  return {
    port: server.address().port,
    loseAnswers(value) {
      deaf = value
    },
    offline(value) {
      cut = value
      // Back online is back to normal, also after a check that failed halfway.
      if (!value) deaf = false
      if (cut) drop()
    },
    async close() {
      server.close()
      drop()
      await once(server, 'close')
    },
  }
}
