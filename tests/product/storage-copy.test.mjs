import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { copy, list } from '../../infra/storage-copy.mjs'

const { storageTarget } = createRequire(import.meta.url)('../../apps/server/dist/storage-target.js')
const keys = { S3_ACCESS_KEY_ID: 'made-up', S3_SECRET_ACCESS_KEY: 'made-up' }
const supabase = {
  ...keys,
  S3_ENDPOINT: 'https://example.storage.supabase.co/storage/v1/s3',
  S3_REGION: 'ap-southeast-1',
}
const r2 = { ...keys, S3_ENDPOINT: `https://${'a'.repeat(32)}.r2.cloudflarestorage.com`, S3_REGION: 'x' }

// Both stores in memory, answering the signed requests the real ones would receive.
function stores(t, page = 1000) {
  const held = { from: new Map(), to: new Map() }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (req) => {
    const url = new URL(req.url)
    const files = url.hostname.endsWith('.supabase.co') ? held.from : held.to
    const key = decodeURIComponent(url.pathname.split('/mingle-files')[1]).slice(1)
    assert.match(req.headers.get('authorization'), /^AWS4-HMAC-SHA256 /)
    calls.push([req.method, url.hostname, key])
    if (req.method === 'PUT') {
      files.set(key, Buffer.from(await req.arrayBuffer()))
      return new Response()
    }
    if (key) return files.has(key) ? new Response(files.get(key)) : new Response('', { status: 404 })
    const start = Number(url.searchParams.get('continuation-token')?.split('&')[1] ?? 0)
    const rows = [...files].slice(start, start + page)
    const more = start + page < files.size
    return new Response(
      `<ListBucketResult><IsTruncated>${more}</IsTruncated>${rows
        .map(([name, body]) => `<Contents><Key>${name}</Key><Size>${body.length}</Size></Contents>`)
        .join('')}${
        more ? `<NextContinuationToken>n&amp;${start + page}</NextContinuationToken>` : ''
      }</ListBucketResult>`,
    )
  })
  return { ...held, calls, a: storageTarget(supabase), b: storageTarget(r2) }
}

test('저장소 주소는 Supabase 프로젝트와 R2 계정만 받는다', () => {
  assert.equal(storageTarget(supabase).url, 'https://example.storage.supabase.co/storage/v1/s3/mingle-files')
  const target = storageTarget(r2)
  assert.equal(target.url, `https://${'a'.repeat(32)}.r2.cloudflarestorage.com/mingle-files`)
  assert.equal(target.signer.region, 'auto')
  assert.equal(storageTarget({ ...r2, S3_REGION: undefined }).signer.region, 'auto')
  for (const endpoint of [
    'http://example.supabase.co/storage/v1/s3',
    'https://example.supabase.co/other',
    'https://supabase.co.example.com/storage/v1/s3',
    r2.S3_ENDPOINT.replace('https', 'http'),
    r2.S3_ENDPOINT + '/other-bucket',
    r2.S3_ENDPOINT + ':8443',
    r2.S3_ENDPOINT + '.example.com',
    'https://short.r2.cloudflarestorage.com',
  ])
    assert.throws(() => storageTarget({ ...r2, S3_ENDPOINT: endpoint }), /S3_ENDPOINT/, endpoint)
  assert.throws(() => storageTarget({ ...supabase, S3_REGION: '' }), /S3_REGION/)
})

test('나눠 온 목록을 끝까지 읽어 빠진 파일만 복사하고, 다시 실행하면 쓰지 않는다', async (t) => {
  const { from, to, calls, a, b } = stores(t, 2)
  for (let n = 0; n < 5; n++) from.set(`assets/sand/file-${n}`, Buffer.from('내용' + n))
  to.set('assets/sand/file-0', Buffer.from('내용0'))
  to.set('assets/sand/newer', Buffer.from('전환 뒤 올린 파일'))
  assert.equal((await list(a)).size, 5)

  const before = await copy(a, b, false)
  assert.equal(before.missing.length, 4)
  assert.equal(to.size, 2)

  const first = await copy(a, b)
  assert.deepEqual([first.files, first.copied.length, first.same], [5, 4, 1])
  assert.deepEqual([first.failed, first.missing], [[], []])
  assert.deepEqual(first.extra, ['assets/sand/newer'])
  for (const [key, bytes] of from) assert.deepEqual(to.get(key), bytes)
  assert.equal(to.get('assets/sand/newer').toString(), '전환 뒤 올린 파일')

  calls.length = 0
  assert.equal((await copy(a, b)).same, 5)
  assert.ok(calls.every(([method]) => method === 'GET'))
})

test('내용이 다른 파일은 덮어쓰지 않고 실패로 알린다', async (t) => {
  const { from, to, a, b } = stores(t)
  from.set('assets/sand/one', Buffer.from('원본'))
  to.set('assets/sand/one', Buffer.from('다름'))
  const result = await copy(a, b)
  assert.deepEqual(result.failed, [['assets/sand/one', '내용이 다릅니다.']])
  assert.equal(to.get('assets/sand/one').toString(), '다름')
  await assert.rejects(copy(a, a), /같습니다/)
})
