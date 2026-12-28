/** The address as its bits: 32 for IPv4, 128 for IPv6. Undefined when it is not an IP address. */
function bitsOf(address: string) {
  // A dual-stack server may report an IPv4 client as ::ffff:203.0.113.10.
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(plain)) {
    const parts = plain.split('.').map(Number)
    return parts.every((part) => part < 256)
      ? parts.map((part) => part.toString(2).padStart(8, '0')).join('')
      : undefined
  }
  const url = `http://[${plain}]`
  if (!plain.includes(':') || !URL.canParse(url)) return undefined
  const [head, tail] = new URL(url).hostname
    .slice(1, -1)
    .split('::')
    .map((half) => (half ? half.split(':') : []))
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head
  return groups.map((group) => Number.parseInt(group, 16).toString(2).padStart(16, '0')).join('')
}

/**
 * Whether an address or range typed by an administrator includes this address. Undefined when it cannot
 * be read. Only for warning before a save: the server decides what is registered and who is let in.
 */
export function covers(network: string, address: string) {
  const [, base, size] = network.trim().match(/^([^/\s]+)(?:\/(\d{1,3}))?$/) ?? []
  const [range, own] = [bitsOf(base ?? ''), bitsOf(address)]
  if (!range || !own || Number(size ?? 0) > range.length) return undefined
  return range.length === own.length && own.startsWith(range.slice(0, Number(size ?? range.length)))
}
