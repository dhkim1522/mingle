// Shared by the server and the web app, so it imports nothing and reads through a callback.
// It stops programs, also renamed ones. Macro documents and locked files pass; finding malware is the scanner's job.
type Read = (start: number, end: number) => Uint8Array | Promise<Uint8Array>

const programs =
  /\.(?:exe|com|scr|pif|cpl|dll|sys|msi|msp|msix|appx|bat|cmd|ps1|vbs|vbe|jse|wsf|wsh|hta|lnk|jar|apk|dmg|pkg)[. ]*$/i
// Reading the start of every file in a huge archive would hold up the server. The names are all checked.
const openedEntries = 1000
const headBytes = 4096

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const ascii = (b: Uint8Array, start: number, end: number) => String.fromCharCode(...b.subarray(start, end))

function programHead(head: Uint8Array) {
  if (head.length < 4) return false
  const data = view(head)
  // ELF and Mach-O
  if ([0x7f454c46, 0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(data.getUint32(0))) return true
  // A text may start with "MZ", so the second header of a Windows program has to be there too.
  if (ascii(head, 0, 2) !== 'MZ' || head.length < 64) return false
  const at = data.getUint32(60, true)
  return at + 4 <= head.length && /^(?:PE\0\0|NE|LE|LX)/.test(ascii(head, at, at + 4))
}

/** Installers share their container with older Office and HWP files. The root entry tells them apart. */
async function installer(head: Uint8Array, size: number, read: Read) {
  if (head.length < 512 || view(head).getUint32(0) !== 0xd0cf11e0) return false
  const at = (view(head).getUint32(48, true) + 1) * 2 ** view(head).getUint16(30, true) + 80
  if (at + 16 > size) return false
  const id = await read(at, at + 16)
  return /^8[46]100c0000000000c000000000000046$/.test(
    Array.from(id, (n) => n.toString(16).padStart(2, '0')).join(''),
  )
}

async function inflateHead(bytes: Uint8Array) {
  const stream = new DecompressionStream('deflate-raw')
  const reader = stream.readable.getReader()
  const writer = stream.writable.getWriter()
  const first = reader.read()
  // The input is cut short on purpose. Only its first output is needed.
  writer.write(new Uint8Array(bytes)).catch(() => {})
  writer.close().catch(() => {})
  try {
    return (await first).value ?? new Uint8Array()
  } catch {
    return new Uint8Array()
  } finally {
    reader.cancel().catch(() => {})
  }
}

async function programInZip(size: number, read: Read) {
  const from = Math.max(0, size - 65557)
  const tail = await read(from, size)
  const data = view(tail)
  let end = tail.length - 22
  while (end >= 0 && data.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return false
  const length = data.getUint32(end + 12, true)
  const start = from + end - length
  if (start < 0) return false
  const shift = start - data.getUint32(end + 16, true)
  const list = await read(start, start + length)
  const entries = view(list)
  let opened = 0
  for (let at = 0; at + 46 <= list.length && entries.getUint32(at, true) === 0x02014b50; ) {
    const locked = entries.getUint16(at + 8, true) & 1
    const method = entries.getUint16(at + 10, true)
    const packed = entries.getUint32(at + 20, true)
    const nameEnd = at + 46 + entries.getUint16(at + 28, true)
    const local = shift + entries.getUint32(at + 42, true)
    if (programs.test(ascii(list, at + 46, Math.min(nameEnd, list.length)))) return true
    at = nameEnd + entries.getUint16(at + 30, true) + entries.getUint16(at + 32, true)
    if (locked || !packed || (method !== 0 && method !== 8) || opened++ >= openedEntries) continue
    if (local < 0 || local + 30 > size) continue
    const header = view(await read(local, local + 30))
    const body = local + 30 + header.getUint16(26, true) + header.getUint16(28, true)
    const bytes = await read(body, Math.min(size, body + Math.min(packed, headBytes)))
    if (programHead(method ? await inflateHead(bytes) : bytes)) return true
  }
  return false
}

/** Where a program was found: the file itself or inside the ZIP. */
export async function findProgram(
  name: string,
  size: number,
  read: Read,
): Promise<'file' | 'zip' | undefined> {
  if (programs.test(name)) return 'file'
  const head = await read(0, Math.min(size, headBytes))
  if (programHead(head) || (await installer(head, size, read))) return 'file'
  if (head.length >= 4 && view(head).getUint32(0) === 0x504b0304 && (await programInZip(size, read)))
    return 'zip'
}
