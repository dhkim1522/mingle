// 설치 파일의 서명이 앱에 들어 있는 공개 키·배포할 버전과 맞는지 확인하고 업데이트 정보(latest.json)를 출력한다.
// 키나 버전이 다르거나 이미 배포한 버전 이하면 실패한다. 사용: node apps/desktop/release.mjs <mingle_버전_x64-setup.exe>
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { verifySignature } from './signature.mjs'

const [path] = process.argv.slice(2)
const name = basename(path)
const version = name.match(/^mingle_(\d+\.\d+\.\d+)_x64-setup\.exe$/)?.[1]
assert.ok(version, `설치 파일 이름을 확인하세요: ${name}`)
const conf = JSON.parse(readFileSync(new URL('src-tauri/tauri.conf.json', import.meta.url), 'utf8'))
const { pubkey, endpoints } = conf.plugins.updater

const signature = readFileSync(`${path}.sig`, 'utf8').trim()
verifySignature(readFileSync(path), signature, pubkey, version)

const [endpoint] = endpoints
const response = await fetch(endpoint)
assert.ok(response.ok || response.status === 404, `배포한 버전을 확인하지 못했습니다: ${response.status}`)
if (response.ok) {
  const { version: published } = await response.json()
  const newer = version.localeCompare(published, 'en', { numeric: true }) > 0
  assert.ok(newer, `이미 배포한 ${published}보다 높은 버전이어야 합니다: ${version}`)
}
const url = new URL(name, endpoint).href
console.log(JSON.stringify({ version, platforms: { 'windows-x86_64': { url, signature } } }, null, 2))
