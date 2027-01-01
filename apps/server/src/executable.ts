// Shared by the server and the web app, so it imports nothing and reads through a callback.
// It stops programs, also renamed ones. `findProgram` lets macro documents and locked files pass; finding malware is the scanner's job.
type Read = (start: number, end: number) => Uint8Array | Promise<Uint8Array>

const programs =
  /\.(?:exe|com|scr|pif|cpl|dll|sys|msi|msp|msc|msix|msixbundle|appx|appxbundle|application|appref-ms|bat|cmd|ps1|vbs|vbe|jse|wsf|wsh|wsc|sct|hta|chm|reg|lnk|scf|jar|apk|dmg|pkg|deb|rpm|iso|img|vhd|vhdx)[. ]*$/i
// These run or open something when opened alone. Inside a ZIP they are ordinary parts of HWPX files and sources.
const alone = /\.(?:js|mjs|url|webloc|command)[. ]*$/i
// Reading the start of every file in a huge archive would hold up the server. The names are all checked.
const openedEntries = 1000
const headBytes = 4096

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const ascii = (b: Uint8Array, start: number, end: number) => String.fromCharCode(...b.subarray(start, end))

/** The second header of a Windows program may lie past the head, so it is read from where the first one points. */
async function programHead(head: Uint8Array, size = head.length, read?: Read) {
  if (head.length < 4) return false
  const data = view(head)
  // ELF, Mach-O and Mach-O for several processors. Compiled Java starts like the last one.
  const first = data.getUint32(0)
  if ([0x7f454c46, 0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf].includes(first))
    return true
  // A text may start with "MZ", so the second header of a Windows program has to be there too.
  if (ascii(head, 0, 2) !== 'MZ' || head.length < 64) return false
  const at = data.getUint32(60, true)
  if (at + 4 > size) return false
  const mark = at + 4 <= head.length ? head.subarray(at, at + 4) : await read?.(at, at + 4)
  return !!mark && /^(?:PE\0\0|NE|LE|LX)/.test(ascii(mark, 0, 4))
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

const huge = 0xffffffff
/** Where the list of entries is. Large and streamed archives keep it in a second record (ZIP64). */
async function zipList(size: number, read: Read) {
  const from = Math.max(0, size - 65557)
  const tail = await read(from, size)
  const data = view(tail)
  let end = tail.length - 22
  while (end >= 0 && data.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return
  let last = from + end
  let length = data.getUint32(end + 12, true)
  let offset = data.getUint32(end + 16, true)
  if (last >= 76 && view(await read(last - 20, last)).getUint32(0, true) === 0x07064b50) {
    const record = view(await read(last - 76, last - 20))
    if (record.getUint32(0, true) === 0x06064b50) {
      last -= 76
      length = Number(record.getBigUint64(40, true))
      offset = Number(record.getBigUint64(48, true))
    }
  }
  // Counted back from the end, so bytes put in front of the archive do not hide it.
  const start = last - length
  if (start >= 0) return { list: await read(start, last), shift: start - offset }
}
/** An entry's place, which moves to the extra field when it does not fit. */
function entryOffset(entries: DataView, at: number, extra: number, extraEnd: number) {
  const offset = entries.getUint32(at + 42, true)
  if (offset !== huge) return offset
  for (let e = extra; e + 4 <= extraEnd; e += 4 + entries.getUint16(e + 2, true)) {
    if (entries.getUint16(e, true) !== 1) continue
    const skip = [20, 24].filter((field) => entries.getUint32(at + field, true) === huge).length * 8
    return e + 12 + skip <= extraEnd ? Number(entries.getBigUint64(e + 4 + skip, true)) : -1
  }
  return -1
}

async function programInZip(size: number, read: Read) {
  const found = await zipList(size, read)
  if (!found) return false
  const { list, shift } = found
  const entries = view(list)
  let opened = 0
  for (let at = 0; at + 46 <= list.length && entries.getUint32(at, true) === 0x02014b50; ) {
    const locked = entries.getUint16(at + 8, true) & 1
    const method = entries.getUint16(at + 10, true)
    const packed = entries.getUint32(at + 20, true)
    const nameEnd = at + 46 + entries.getUint16(at + 28, true)
    const extraEnd = nameEnd + entries.getUint16(at + 30, true)
    const local = shift + entryOffset(entries, at, nameEnd, Math.min(extraEnd, list.length))
    if (programs.test(ascii(list, at + 46, Math.min(nameEnd, list.length)))) return true
    at = extraEnd + entries.getUint16(at + 32, true)
    if (locked || !packed || (method !== 0 && method !== 8) || opened++ >= openedEntries) continue
    if (local < 0 || local + 30 > size) continue
    const header = view(await read(local, local + 30))
    const body = local + 30 + header.getUint16(26, true) + header.getUint16(28, true)
    const length = Math.min(packed, size - body)
    if (length <= 0) continue
    const bytes = await read(body, body + Math.min(length, headBytes))
    const program = method
      ? await programHead(await inflateHead(bytes))
      : await programHead(bytes, length, (start, end) => read(body + start, body + end))
    if (program) return true
  }
  return false
}

const macroNames = /\.(?:doc|dot|xls|xlt|xla|ppt|pot|pps|ppa|sld)m[. ]*$/i
const macroEntry = /(?:^|\/)vbaProject\.bin$/i
// "_VBA_PROJECT" as older Office files store the name of the part that holds macros.
const macroPart = Uint8Array.from('_VBA_PROJECT', (letter) => letter.charCodeAt(0))

function hasMacroPart(bytes: Uint8Array) {
  search: for (let at = bytes.indexOf(95); at >= 0; at = bytes.indexOf(95, at + 1)) {
    for (let n = 0; n < macroPart.length; n++)
      if (bytes[at + n * 2] !== macroPart[n] || bytes[at + n * 2 + 1] !== 0) continue search
    return true
  }
  return false
}
/** Office documents that carry macros, also renamed ones. The drive refuses them; attachments still take them. */
export async function hasMacro(name: string, size: number, read: Read): Promise<boolean> {
  if (macroNames.test(name)) return true
  const head = await read(0, Math.min(size, 4))
  if (head.length < 4) return false
  const mark = view(head).getUint32(0)
  if (mark === 0xd0cf11e0) return hasMacroPart(await read(0, size))
  if (mark !== 0x504b0304) return false
  const list = (await zipList(size, read))?.list
  if (!list) return false
  const entries = view(list)
  for (let at = 0; at + 46 <= list.length && entries.getUint32(at, true) === 0x02014b50; ) {
    const nameEnd = at + 46 + entries.getUint16(at + 28, true)
    const entry = ascii(list, at + 46, Math.min(nameEnd, list.length))
    if (macroEntry.test(entry) || macroNames.test(entry)) return true
    at = nameEnd + entries.getUint16(at + 30, true) + entries.getUint16(at + 32, true)
  }
  return false
}

/** Where a program was found: the file itself or inside the ZIP. */
export async function findProgram(
  name: string,
  size: number,
  read: Read,
): Promise<'file' | 'zip' | undefined> {
  if (programs.test(name) || alone.test(name)) return 'file'
  const head = await read(0, Math.min(size, headBytes))
  if ((await programHead(head, size, read)) || (await installer(head, size, read))) return 'file'
  if (head.length >= 4 && view(head).getUint32(0) === 0x504b0304 && (await programInZip(size, read)))
    return 'zip'
}
