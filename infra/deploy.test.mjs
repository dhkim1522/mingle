import test from 'node:test'
import assert from 'node:assert/strict'
import { deployment } from './deploy.mjs'

const config = {
  STAGING_HOOK:'https://api.render.com/deploy/srv-example?key=example',
  STAGING_ORIGIN:'https://mingle-staging-probe.onrender.com',
  TARGET_SHA:'a'.repeat(40)
}
test('request the tested commit, including when rolling back', () => {
  const {hook} = deployment(config)
  assert.equal(hook.searchParams.get('ref'),config.TARGET_SHA)
  assert.equal(hook.searchParams.get('key'),'example')
})
test('reject unexpected hosts, credentials, refs and unset configuration', () => {
  for (const bad of [
    {STAGING_HOOK:undefined}, {STAGING_HOOK:config.STAGING_HOOK.replace('.com','.com.invalid')},
    {STAGING_HOOK:config.STAGING_HOOK.replace('api.', 'user@api.')},
    {STAGING_ORIGIN:'https://other.invalid'}, {TARGET_SHA:'main'}, {TARGET_SHA:''}
  ]) assert.throws(() => deployment({...config,...bad}), /[Ss]taging/)
})
