import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('the bundled Supabase CA is the reviewed public certificate and is still valid', () => {
  const pem = readFileSync(new URL('./probe/supabase-root-2021.crt', import.meta.url), 'utf8')
  assert.match(pem.trim(), /^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/)
  const ca = new X509Certificate(pem)
  assert.equal(ca.ca, true)
  assert.equal(ca.fingerprint256, '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA')
  assert.ok(ca.validFromDate <= new Date())
  assert.ok(ca.validToDate.getTime() > Date.now() + 30 * 86400000, 'renew Supabase CA before expiry')
})
