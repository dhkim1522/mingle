import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { verifySignature } from './signature.mjs'
import { createKey, sign } from './test-signing.mjs'

const folder = mkdtempSync(join(tmpdir(), 'mingle-signature-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const file = join(folder, 'mingle_1.2.3_x64-setup.exe')
writeFileSync(file, 'installer')
const installer = readFileSync(file)
const key = join(folder, 'key')
const pubkey = createKey(key)
const signature = sign(key, file, '1.2.3')

test('서명한 버전과 배포할 버전이 같으면 통과한다', () => {
  verifySignature(installer, signature, pubkey, '1.2.3')
})

test('버전이 다르거나 없는 서명은 거부한다', () => {
  assert.throws(() => verifySignature(installer, signature, pubkey, '1.2.4'), /배포할 버전이 다릅니다/)
  assert.throws(() => verifySignature(installer, sign(key, file), pubkey, '1.2.3'), /버전이 없습니다/)
})

test('서명 뒤 버전만 고치면 거부한다', () => {
  const text = Buffer.from(signature, 'base64').toString('utf8')
  assert.match(text, /\tversion:1\.2\.3\n/)
  const changed = Buffer.from(text.replace('version:1.2.3', 'version:1.2.4')).toString('base64')
  assert.throws(() => verifySignature(installer, changed, pubkey, '1.2.4'), /정보가 바뀌었습니다/)
})

test('다른 키나 다른 파일의 서명은 거부한다', () => {
  const other = createKey(join(folder, 'other'))
  assert.throws(() => verifySignature(installer, signature, other, '1.2.3'), /서명 키가 다릅니다/)
  assert.throws(
    () => verifySignature(Buffer.from('changed'), signature, pubkey, '1.2.3'),
    /서명 키가 다릅니다/,
  )
})

test('앱도 버전 없는 서명을 거부하도록 설정한다', () => {
  const conf = JSON.parse(readFileSync(new URL('src-tauri/tauri.conf.json', import.meta.url), 'utf8'))
  assert.equal(conf.plugins.updater.requireSignedVersion, true)
})
