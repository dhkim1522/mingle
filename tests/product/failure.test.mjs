import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const { reason } = createRequire(import.meta.url)('../../apps/server/dist/failure.js')

test('the log says what failed and where, and nothing people wrote', () => {
  const refused = Object.assign(
    new Error('Key (email)=(someone@example.com) already exists.\n    at 비밀:1:1'),
    {
      code: '23505',
      table: 'accounts',
      constraint: 'accounts_email_key',
      detail: 'someone@example.com',
    },
  )
  const line = reason(refused)
  assert.match(line, /^Error · 23505 · accounts · accounts_email_key · at .*failure\.test\.mjs:\d+/)
  assert.doesNotMatch(line, /example\.com|비밀|\n/)
  assert.doesNotMatch(line, /\/(Users|home|private|tmp)\//)

  // A mistake of ours names a property, which is what one needs to find it.
  let mistake
  try {
    undefined.id
  } catch (error) {
    mistake = error
  }
  assert.match(reason(mistake), /^TypeError · Cannot read properties of undefined \(reading 'id'\) · at /)
  // A parser quotes its input.
  try {
    JSON.parse('주민번호')
  } catch (error) {
    assert.doesNotMatch(reason(error), /주민번호/)
  }
  assert.equal(reason('문장'), 'UNKNOWN')
  assert.equal(reason(undefined), 'UNKNOWN')
})
