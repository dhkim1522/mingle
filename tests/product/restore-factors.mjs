import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from '../../apps/server/dist/config.js'
import { seal } from '../../apps/server/dist/core.js'
import { recover } from '../../apps/server/dist/totp.js'

// Fresh process, disposable test server key only. Confirm that the independent
// key can open each restored envelope without emitting a credential or an OTP.
assert.equal(test, true)
const factors = JSON.parse(readFileSync(0, 'utf8'))
assert.ok(factors.some((row) => row.surface === 'platform'))
assert.ok(factors.some((row) => row.surface === 'app'))
for (const { id, surface, totp_secret } of factors) {
  const binding = seal('account-factor', surface, id)
  assert.throws(() => recover(totp_secret, seal('account-factor', surface, id + '-other')))
  const key = recover(totp_secret, binding)
  const size = key.length
  key.fill(0)
  assert.equal(size, 20)
}
