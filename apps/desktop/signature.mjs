import assert from 'node:assert/strict'
import { createHash, createPublicKey, verify } from 'node:crypto'

// minisign 형식: 둘째 줄이 알고리즘 2바이트 · 키 번호 8바이트 · 공개 키 또는 서명이다.
const lines = (encoded) => Buffer.from(encoded, 'base64').toString('utf8').split('\n')
const bytes = (line) => Buffer.from(line ?? '', 'base64')

/** 설치 파일이 앱의 공개 키와 맞고, 서명할 때 적은 버전이 배포할 버전과 같은지 앱과 같은 순서로 확인한다. */
export function verifySignature(installer, signature, pubkey, version) {
  const [, signed, comment, whole] = lines(signature)
  const sign = bytes(signed)
  const publicKey = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: bytes(lines(pubkey)[1]).subarray(10).toString('base64url') },
    format: 'jwk',
  })
  assert.equal(sign.subarray(0, 2).toString(), 'ED', '서명 형식이 다릅니다')
  const digest = createHash('blake2b512').update(installer).digest()
  assert.ok(verify(null, digest, publicKey, sign.subarray(10)), '앱의 공개 키와 서명 키가 다릅니다')

  // 셋째 줄의 버전은 넷째 줄 서명이 보호한다. 이 서명까지 맞아야 버전을 믿을 수 있다.
  const note = comment.replace(/^trusted comment: /, '')
  const protectedBytes = Buffer.concat([sign.subarray(10), Buffer.from(note)])
  assert.ok(verify(null, protectedBytes, publicKey, bytes(whole)), '서명에 적힌 정보가 바뀌었습니다')
  const found = note.split('\t').find((field) => field.startsWith('version:'))
  assert.ok(found, '서명에 버전이 없습니다. --app-version으로 서명하세요')
  assert.equal(found.slice('version:'.length), version, '서명한 버전과 배포할 버전이 다릅니다')
}
