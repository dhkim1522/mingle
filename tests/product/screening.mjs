import { strict as assert } from 'node:assert'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { receiveUpload } from '../../apps/server/dist/uploads.js'
import { hashPassword, hashSlots, matches } from '../../apps/server/dist/password.js'
import { listed, loadBlocklist, safeContent } from '../../apps/server/dist/screening.js'
import { TransferBudget } from '../../apps/server/dist/transfers.js'

/** An upload that stops halfway is answered, and its share is free for the next one. */
async function cutOff() {
  const start =
    '--cut\r\nContent-Disposition: form-data; name="file"; filename="가상.bin"\r\n\r\n' + 'x'.repeat(70000)
  for (let turn = 0; turn < 4; turn++) {
    const req = Object.assign(new PassThrough(), {
      headers: { 'content-type': 'multipart/form-data; boundary=cut', 'content-length': '20000000' },
      is: () => true,
    })
    const res = new PassThrough()
    const answered = new Promise((resolve) => receiveUpload(req, res, resolve))
    req.end(start)
    assert.equal(await answered, undefined)
    assert.equal(req.body.received, undefined)
    res.destroy()
    await once(res, 'close')
  }
}
/** What was read of an upload is let go when its sender leaves, not when its time is up. */
async function left() {
  const req = Object.assign(new PassThrough(), {
    headers: { 'content-type': 'multipart/form-data; boundary=cut', 'content-length': '20000000' },
    is: () => true,
  })
  const res = new PassThrough()
  const done = receiveUpload(req, res, () => assert.fail('nothing to go on with'))
  req.write('--cut\r\nContent-Disposition: form-data; name="file"; filename="a.bin"\r\n\r\nx')
  res.destroy()
  await Promise.race([done, once(process, 'never', { signal: AbortSignal.timeout(2000) })])
}
async function transfers() {
  const budget = new TransferBudget(30)
  const first = budget.tryTake(20)
  assert.equal(budget.tryTake(20), undefined)
  const large = budget.take(20, 5000)
  // A smaller transfer that fits does not queue behind the large one.
  const small = await budget.take(10, 5000)
  assert.equal(await budget.take(1, 20), undefined)
  first()
  first()
  const second = await large
  assert.equal(budget.tryTake(1), undefined)
  small()
  second()
  assert.ok(budget.tryTake(30))
  // One person, then one company, stops short of the whole budget. One file is always allowed.
  const shared = new TransferBudget(30, { company: 20, person: 10 })
  const [ga, na, da] = [
    { company: 'sand', person: 'ga' },
    { company: 'sand', person: 'na' },
    { company: 'moon', person: 'da' },
  ]
  const own = shared.tryTake(10, ga)
  assert.equal(shared.tryTake(1, ga), undefined)
  const next = shared.take(10, 5000, ga)
  const colleague = shared.tryTake(10, na)
  assert.equal(shared.tryTake(10, { company: 'sand', person: 'ra' }), undefined)
  assert.ok(shared.tryTake(10, da))
  own()
  ;(await next)()
  colleague()
  assert.ok(shared.tryTake(20, ga))
  await cutOff()
  await left()
}

export async function screening() {
  await transfers()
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
