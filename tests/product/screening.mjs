import { strict as assert } from 'node:assert'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword, hashSlots, matches } from '../../apps/server/dist/password.js'
import { listed, loadBlocklist, safeContent } from '../../apps/server/dist/screening.js'

export async function screening() {
  assert.equal(hashSlots(512, 8), 1)
  assert.equal(hashSlots(1024, 1), 1)
  assert.equal(hashSlots(768, 8), 2)
  assert.equal(hashSlots(4096, 12), 3)
  assert.equal(hashSlots(512, 12, 7), 1)
  assert.equal(hashSlots(1024, 12, 7), 3)
  assert.equal(hashSlots(4096, 12, 7), 6)
  assert.equal(hashSlots(4096, 2, 7), 2)
  assert.equal(hashSlots(4096, 12, 2), 1)
  const values = Array.from({ length: 5 }, () => randomUUID())
  const hashes = await Promise.all(values.map(hashPassword))
  await Promise.all(
    hashes.map(async (h, i) => {
      assert.ok(h.startsWith('scrypt-v1.'))
      assert.equal(await matches(values[i], h), true)
      assert.equal(await matches(values[(i + 1) % values.length], h), false)
    }),
  )
  const dir = await mkdtemp(join(tmpdir(), 'mx-'))
  const path =
    process.platform === 'win32' ? String.raw`\\.\pipe\mingle-scan-${randomUUID()}` : join(dir, 'scan.sock')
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
