// Copy every stored file from one file store to the other and prove both hold the same bytes.
// Nothing is deleted or overwritten, so the command can be repeated until it passes.
//   node infra/storage-copy.mjs          copies what is missing, then compares
//   node infra/storage-copy.mjs check    compares only
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'

const require = createRequire(import.meta.url)
const parallel = 4
const known = /^assets\/[\w-]+\/[\w-]+$/
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const unescape = (text) =>
  text.replace(
    /&(amp|lt|gt|quot|apos|#x?[0-9a-f]+);/gi,
    (_, code) =>
      ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[code] ??
      String.fromCodePoint(Number(code.replace(/^#x/i, '0x').replace('#', ''))),
  )

async function request(store, path, init = {}) {
  const res = await store.signer.fetch(store.url + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
    ...init,
  })
  const body = Buffer.from(await res.arrayBuffer())
  // The status is enough to act on. The body may carry the address and key name.
  if (!res.ok) throw Error(`${init.method ?? 'GET'} 응답 ${res.status}`)
  return body
}

export async function list(store) {
  const files = new Map()
  let token
  do {
    const query = new URLSearchParams({ 'list-type': '2', 'max-keys': '1000', prefix: 'assets/' })
    if (token) query.set('continuation-token', token)
    const xml = (await request(store, '?' + query)).toString('utf8')
    if (!xml.includes('<ListBucketResult')) throw Error('파일 목록을 읽지 못했습니다.')
    for (const [, entry] of xml.matchAll(/<Contents>(.*?)<\/Contents>/gs)) {
      const key = unescape(entry.match(/<Key>(.*?)<\/Key>/s)?.[1] ?? '')
      if (!known.test(key)) throw Error('알 수 없는 이름의 파일이 있습니다.')
      files.set(key, Number(entry.match(/<Size>(\d+)<\/Size>/)?.[1]))
    }
    const next = xml.match(/<NextContinuationToken>(.*?)<\/NextContinuationToken>/s)?.[1]
    // A listing cut short would look like a complete, smaller store.
    if (/<IsTruncated>true</.test(xml) && !next) throw Error('파일 목록이 중간에 끊겼습니다.')
    token = /<IsTruncated>true</.test(xml) ? unescape(next) : undefined
  } while (token)
  return files
}

/** @returns counts, and the keys whose bytes differ or could not be read. */
export async function copy(from, to, write = true) {
  if (from.url === to.url) throw Error('원본과 대상이 같습니다.')
  const [source, target] = await Promise.all([list(from), list(to)])
  const result = { files: source.size, bytes: 0, copied: [], same: 0, missing: [], failed: [] }
  const queue = [...source.keys()]
  const work = async () => {
    for (let key = queue.shift(); key; key = queue.shift()) {
      try {
        if (!target.has(key) && !write) {
          result.missing.push(key)
          continue
        }
        const bytes = await request(from, '/' + key)
        if (!target.has(key))
          await request(to, '/' + key, {
            method: 'PUT',
            body: bytes,
            headers: { 'Content-Type': 'application/octet-stream' },
          })
        if (hash(await request(to, '/' + key)) !== hash(bytes)) throw Error('내용이 다릅니다.')
        result.bytes += bytes.length
        if (target.has(key)) result.same++
        else result.copied.push(key)
      } catch (error) {
        result.failed.push([key, error.message])
      }
    }
  }
  await Promise.all(Array.from({ length: parallel }, work))
  result.extra = [...target.keys()].filter((key) => !source.has(key))
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2]
  if (mode && mode !== 'check') throw Error('사용법: node infra/storage-copy.mjs [check]')
  const { storageTarget } = require('../apps/server/dist/storage-target.js')
  const folder = new URL('../apps/server/.local/pilot/', import.meta.url)
  const store = (name) => storageTarget(parseEnv(readFileSync(fileURLToPath(new URL(name, folder)), 'utf8')))
  const result = await copy(store('storage-from.env'), store('storage-to.env'), mode !== 'check')
  console.log(
    `원본 ${result.files}개 · 새로 복사 ${result.copied.length}개 · 이미 같음 ${result.same}개 · 대조한 크기 ${(result.bytes / 1e6).toFixed(1)}MB`,
  )
  // On the last copy, a file deleted after the switch comes back from the source and is named here.
  for (const key of result.copied) console.log('새로 복사 ' + key)
  // Before the switch these are files deleted since the last copy, afterwards also new uploads.
  for (const key of result.extra) console.log('대상에만 있음 ' + key)
  for (const key of result.missing) console.log('대상에 없음 ' + key)
  for (const [key, reason] of result.failed) console.log(`실패 ${key}: ${reason}`)
  if (result.missing.length || result.failed.length) process.exitCode = 1
  else console.log('원본의 모든 파일이 대상에 같은 내용으로 있습니다.')
}
