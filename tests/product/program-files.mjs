import { deflateRawSync } from 'node:zlib'

/** Synthetic headers only. None of these files can run. */
export function program() {
  const file = Buffer.alloc(600)
  file.write('MZ')
  file.writeUInt32LE(128, 60)
  file.write('PE\0\0', 128, 'latin1')
  return file
}
export function zip(files, { locked = false, stored = false } = {}) {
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
    list.push(Buffer.from('PK\u0001\u0002\u0014\u0000'), fixed, place, title)
    offset += 30 + title.length + packed.length
  }
  const entries = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.write('PK\u0005\u0006')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(entries.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, entries, end])
}
