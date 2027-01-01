import assert from 'node:assert/strict'
import test from 'node:test'
import { splitAddresses } from '../../apps/web/src/product/web-address.ts'

const found = (text) => splitAddresses(text).filter((_, index) => index % 2)

test('글에 적힌 http와 https 주소만 찾는다', () => {
  for (const [text, ...links] of [
    ['https://a.example.com/x를 봐 주세요', 'https://a.example.com/x'],
    ['(https://a.example.com/b_(c)) 확인.', 'https://a.example.com/b_(c)'],
    ['http://a.example.com:8080/?q=1&b=%20#top, 그리고', 'http://a.example.com:8080/?q=1&b=%20#top'],
    ['https://a.example.com/w/한글 문서', 'https://a.example.com/w/한글'],
    ['https://a.example.com\nhttps://b.example.com!', 'https://a.example.com', 'https://b.example.com'],
    ['www.example.com javascript:alert(1) ftp://a.example.com data:text/html,1 mailto:a@b.example'],
  ])
    assert.deepEqual(found(text), links, text)
})

test('보이는 이름과 다른 곳으로 가는 주소는 링크로 만들지 않는다', () => {
  for (const text of [
    'https://naver.com@evil.example',
    'https://naver.com:80@evil.example/x',
    'https://n\u0430ver.com',
    'https://naver.com\u0585.example',
    'https://a_b.example/x',
    `https://${'a'.repeat(300)}.example`,
  ])
    assert.deepEqual(found(text), [], text)
})

test('글자는 하나도 바꾸지 않는다', () => {
  const text = '앞 https://a.example.com/x, 뒤 https://b.example.com 끝'
  assert.equal(splitAddresses(text).join(''), text)
  assert.deepEqual(splitAddresses('주소 없음'), ['주소 없음'])
})

test('아주 긴 글도 바로 나눈다', () => {
  const long = 120_000
  for (const text of [
    'https://a.example/' + ')'.repeat(long),
    'https://a.example/' + '.'.repeat(long) + 'x',
    'https://a.example/' + '.)'.repeat(long / 2) + 'x',
    'https://' + 'a'.repeat(long) + '@b.example',
    'https://a' + '.'.repeat(long) + '@',
    'https://a.example '.repeat(long / 18),
    'https://a'.repeat(long / 9),
  ]) {
    const from = performance.now()
    assert.equal(splitAddresses(text).join(''), text)
    const took = performance.now() - from
    assert.ok(took < 1000, `${Math.round(took)}ms`)
  }
})
