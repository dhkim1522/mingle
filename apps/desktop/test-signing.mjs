// 임시 키로만 쓰는 시험용 서명이다. 배포할 때와 같은 Tauri CLI를 부른다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
const password = 'temporary'

function signer(...args) {
  // 실제 서명 키가 환경 변수에 있어도 쓰지 않는다.
  const { TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, ...env } = process.env
  const result = spawnSync(process.execPath, [cli, 'signer', ...args], { encoding: 'utf8', env })
  assert.equal(result.status, 0, result.stderr)
}

/** 임시 키를 만들고 앱 설정에 넣을 공개 키를 돌려준다. */
export function createKey(key) {
  signer('generate', '--ci', '-w', key, '-p', password)
  return readFileSync(`${key}.pub`, 'utf8').trim()
}

/** 파일의 서명을 돌려준다. 버전을 주지 않으면 버전 없는 서명이다. */
export function sign(key, file, version) {
  signer('sign', '-f', key, '-p', password, ...(version ? ['--app-version', version] : []), file)
  return readFileSync(`${file}.sig`, 'utf8').trim()
}
