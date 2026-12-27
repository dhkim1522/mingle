import { deflateRawSync } from 'node:zlib'

/** Synthetic headers only. None of these files can run. */
export function program(at = 128) {
  const file = Buffer.alloc(at + 472)
  file.write('MZ')
  file.writeUInt32LE(at, 60)
  file.write('PE\0\0', at, 'latin1')
  return file
}
const wide = (...values) => {
  const out = Buffer.alloc(values.length * 8)
  for (const [n, value] of values.entries()) out.writeBigUInt64LE(BigInt(value), n * 8)
  return out
}
/** `large` writes the ZIP64 form, which archivers also use for small streamed files. */
export function zip(files, { locked = false, stored = false, large = false } = {}) {
  const parts = []
  const list = []
  let offset = 0
  for (const [name, body] of files) {
    const title = Buffer.from(name)
    const packed = stored ? body : deflateRawSync(body)
    const fixed = Buffer.alloc(26)
    fixed.writeUInt16LE(20, 0)
    fixed.writeUInt16LE(locked ? 1 : 0, 2)
    fixed.writeUInt16LE(stored ? 0 : 8, 4)
    fixed.writeUInt32LE(packed.length, 14)
    fixed.writeUInt32LE(body.length, 18)
    fixed.writeUInt16LE(title.length, 22)
    parts.push(Buffer.from('PK\u0003\u0004'), fixed, title, packed)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(offset, 10)
    let extra = Buffer.alloc(0)
    const listed = Buffer.from(fixed)
    if (large) {
      extra = Buffer.concat([Buffer.from([1, 0, 24, 0]), wide(body.length, packed.length, offset)])
      listed.fill(255, 14, 22)
      listed.writeUInt16LE(extra.length, 24)
      place.fill(255, 10, 14)
    }
    list.push(Buffer.from('PK\u0001\u0002\u0014\u0000'), listed, place, title, extra)
    offset += 30 + title.length + packed.length
  }
  const entries = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.write('PK\u0005\u0006')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(entries.length, 12)
  end.writeUInt32LE(offset, 16)
  if (!large) return Buffer.concat([...parts, entries, end])
  end.fill(255, 8, 20)
  const record = Buffer.concat([
    Buffer.from('PK\u0006\u0006'),
    wide(44),
    Buffer.alloc(12),
    wide(files.length, files.length, entries.length, offset),
  ])
  const locator = Buffer.concat([
    Buffer.from('PK\u0006\u0007'),
    Buffer.alloc(4),
    wide(offset + entries.length),
    Buffer.from([1, 0, 0, 0]),
  ])
  return Buffer.concat([...parts, entries, record, locator, end])
}
