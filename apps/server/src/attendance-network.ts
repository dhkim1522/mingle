import { BlockList, isIP } from 'node:net'
import type { Schema } from '@mingle/contracts'
import { type Access, change, check, clean, fail, ok, tag, type Reply } from './core'

type Network = { name: string; address: string }
type Rules = { enabled: boolean; networks: Network[]; version: number }

// A dual-stack listener reports IPv4 clients as ::ffff:203.0.113.10.
const plain = (address: string) => address.replace(/^::ffff:(?=\d+\.)/i, '')
const family = (address: string) => (isIP(address) === 6 ? 'ipv6' : 'ipv4')

function covers(network: string, address: string) {
  if (!isIP(address)) return false
  const [base, bits] = network.split('/')
  const list = new BlockList()
  if (bits === undefined) list.addAddress(base, family(base))
  else list.addSubnet(base, Number(bits), family(base))
  return list.check(address, family(address))
}

const internal = new BlockList()
for (const [base, bits] of [
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  internal.addSubnet(base, bits, 'ipv4')
internal.addAddress('::1', 'ipv6')
internal.addSubnet('fc00::', 7, 'ipv6')
internal.addSubnet('fe80::', 10, 'ipv6')

// Mapped and unassigned IPv6 ranges could cover every IPv4 address.
const global = new BlockList()
global.addSubnet('2000::', 3, 'ipv6')

// Returns the first address of the range, so the same range cannot be registered twice.
function canonical(input: string) {
  const parts = input.trim().match(/^([^/%\s]+)(?:\/(\d{1,3}))?$/) ?? fail(422, 'INVALID_NETWORK')
  const address = plain(parts[1])
  const kind = isIP(address)
  if (!kind) fail(422, 'INVALID_NETWORK')
  const size = kind === 4 ? 32 : 128
  const bits = parts[2] === undefined ? size : Number(parts[2])
  if (bits > size) fail(422, 'INVALID_NETWORK')
  if (internal.check(address, family(address))) fail(422, 'INTERNAL_NETWORK')
  if (kind === 4) {
    const first = Number(address.split('.')[0])
    if (first === 0 || first > 223) fail(422, 'INVALID_NETWORK')
    if (bits < 24) fail(422, 'WIDE_NETWORK')
  } else if (bits < 48 || !global.check(address, 'ipv6')) fail(422, 'INVALID_NETWORK')
  const groups =
    kind === 4
      ? address.split('.').map(Number)
      : new URL(`http://[${address}]`).hostname
          .slice(1, -1)
          .split('::')
          .map((half) => (half ? half.split(':').map((group) => Number.parseInt(group, 16)) : []))
          .reduce((head, tail) => [...head, ...Array<number>(8 - head.length - tail.length).fill(0), ...tail])
  const width = kind === 4 ? 8 : 16
  const base = groups.map((group, index) => {
    const kept = Math.min(width, Math.max(0, bits - index * width))
    return group & (((1 << kept) - 1) << (width - kept))
  })
  const start =
    kind === 4
      ? base.join('.')
      : new URL(`http://[${base.map((group) => group.toString(16)).join(':')}]`).hostname.slice(1, -1)
  return bits === size ? start : `${start}/${bits}`
}

async function rules(ctx: Access): Promise<Rules> {
  const { rows } = await ctx.db.query<Rules>(
    'SELECT enabled,networks,version FROM attendance_networks WHERE tenant_id=$1',
    [ctx.tenant],
  )
  return rows[0] ?? { enabled: false, networks: [], version: 1 }
}

/** True when the company limits clock-ins and clock-outs and this connection is not a registered one. */
export async function outsideOffice(ctx: Access) {
  const { enabled, networks } = await rules(ctx)
  const address = plain(ctx.source)
  return enabled && !networks.some((network) => covers(network.address, address))
}

export async function attendanceNetwork(ctx: Access): Promise<Schema['AttendanceNetwork']> {
  const { enabled, networks, version } = await rules(ctx)
  const currentAddress = plain(ctx.source)
  return {
    version,
    etag: tag(version),
    enabled,
    networks: networks.map(({ name, address }) => ({
      name,
      address,
      current: covers(address, currentAddress),
    })),
    currentAddress,
  }
}

const summary = ({ enabled, networks }: Pick<Rules, 'enabled' | 'networks'>) =>
  [enabled ? '켬' : '끔', ...networks.map(({ name, address }) => `${name} ${address}`)].join(' · ')

export async function editAttendanceNetwork(ctx: Access): Promise<Reply> {
  const old = await rules(ctx)
  check(ctx, old.version)
  const input = ctx.body as Schema['AttendanceNetworkInput']
  const networks = input.networks.map(({ name, address }) => ({
    name: clean(name, 50),
    address: canonical(address),
  }))
  if (new Set(networks.map(({ address }) => address)).size < networks.length) fail(422, 'DUPLICATE_NETWORK')
  if (input.enabled && !networks.length) fail(422, 'INVALID_INPUT')

  const details: [Schema['AdminChange']['action'], Schema['ChangeDetail']][] = []
  if (input.undo) {
    const before = summary(old)
    const after = summary({ enabled: input.enabled, networks })
    if (before !== after) details.push(['updated', { kind: 'undo', before, after }])
  } else {
    // The form changes one entry at a time: match by address, then treat a leftover pair as an edit.
    const removed = old.networks.filter((was) => !networks.some((now) => now.address === was.address))
    const added = networks.filter((now) => !old.networks.some((was) => was.address === now.address))
    const label = ({ name, address }: Network) => `${name} · ${address}`
    for (const now of networks) {
      const was = old.networks.find((item) => item.address === now.address)
      if (was && was.name !== now.name)
        details.push(['updated', { kind: 'network', name: now.name, before: label(was), after: label(now) }])
    }
    if (added.length === 1 && removed.length === 1) {
      const [now, was] = [added[0], removed[0]]
      details.push(['updated', { kind: 'network', name: now.name, before: label(was), after: label(now) }])
    } else {
      for (const { name, address } of added)
        details.push(['created', { kind: 'network', name, before: null, after: address }])
      for (const { name, address } of removed)
        details.push(['deleted', { kind: 'network', name, before: address, after: null }])
    }
    if (old.enabled !== input.enabled)
      details.push([
        'updated',
        { kind: 'enabled', before: old.enabled ? '켬' : '끔', after: input.enabled ? '켬' : '끔' },
      ])
  }
  if (!details.length) return ok(await attendanceNetwork(ctx))
  await ctx.db.query(
    `INSERT INTO attendance_networks(tenant_id,enabled,networks,version) VALUES($1,$2,$3,$4)
    ON CONFLICT (tenant_id) DO UPDATE SET enabled=$2,networks=$3,version=$4`,
    [ctx.tenant, input.enabled, JSON.stringify(networks), old.version + 1],
  )
  for (const [action, detail] of details)
    await change(ctx, 'attendanceNetwork', action, old.version + 1, undefined, detail)
  return ok(await attendanceNetwork(ctx))
}
