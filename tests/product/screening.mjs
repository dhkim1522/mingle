import { strict as assert } from 'node:assert'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { loadBlocklist, listed, safeContent } from '../../apps/server/dist/screening.js'

export async function screening() {
  const dir = await mkdtemp(join(tmpdir(), 'mx-'))
  const path = join(dir, 'scan.sock')
  const data = Buffer.alloc(76000, 0x41)
  const replies = ['stream: OK\0', 'stream: rejected FOUND\0', 'stream: ERROR\0']
  const server = createServer((socket) => {
    let frame = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      frame = Buffer.concat([frame, chunk])
      if (frame.length < data.length + 22) return
      assert.equal(frame.toString('ascii', 0, 10), 'zINSTREAM\0')
      assert.equal(frame.readUInt32BE(10), 65536)
      assert.equal(frame.readUInt32BE(65550), data.length - 65536)
      assert.equal(frame.readUInt32BE(frame.length - 4), 0)
      assert.ok(Buffer.concat([frame.subarray(14, 65550), frame.subarray(65554, -4)]).equals(data))
      socket.end(replies.shift())
    })
  })
  try {
    const candidate = randomUUID()
    const file = join(dir, 'blocked.sha256')
    await writeFile(file, createHash('sha256').update(candidate).digest('hex') + '\n')
    const list = loadBlocklist(file)
    assert.equal(listed(candidate, list), true)
    assert.equal(listed(candidate + 'x', list), false)
    await writeFile(file, 'malformed')
    assert.throws(() => loadBlocklist(file))
    await assert.rejects(safeContent(data, path), { code: 'SCAN_UNAVAILABLE' })
    server.listen(path)
    await once(server, 'listening')
    assert.equal(await safeContent(data, path), true)
    assert.equal(await safeContent(data, path), false)
    await assert.rejects(safeContent(data, path), { code: 'SCAN_UNAVAILABLE' })
  } finally {
    server.close()
    await rm(dir, { recursive: true, force: true })
  }
}
