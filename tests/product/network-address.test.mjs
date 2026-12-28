import assert from 'node:assert/strict'
import test from 'node:test'
import { covers } from '../../apps/web/src/product/network-address.ts'

test('입력한 허용 IP에 현재 IP가 드는지 주소와 범위로 판단한다', () => {
  for (const [network, address, expected] of [
    ['203.0.113.10', '203.0.113.10', true],
    ['203.0.113.10', '203.0.113.11', false],
    [' 203.0.113.10 ', '::ffff:203.0.113.10', true],
    ['::ffff:203.0.113.10', '203.0.113.10', true],
    ['198.51.100.9/28', '198.51.100.15', true],
    ['198.51.100.9/28', '198.51.100.16', false],
    ['2001:db8:1:2::/64', '2001:db8:1:2:aaaa::1', true],
    ['2001:db8:1:2::/64', '2001:db8:1:3::1', false],
    ['2001:0DB8::1', '2001:db8:0:0:0:0:0:1', true],
    ['203.0.113.0/24', '2001:db8::1', false],
    ['203.0.113', '203.0.113.10', undefined],
    ['203.0.113.999', '203.0.113.10', undefined],
    ['203.0.113.10/33', '203.0.113.10', undefined],
    ['본사', '203.0.113.10', undefined],
    ['', '203.0.113.10', undefined],
  ])
    assert.equal(covers(network, address), expected, `${network} · ${address}`)
})
