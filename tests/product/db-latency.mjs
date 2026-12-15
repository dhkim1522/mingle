// Preloaded only by the disposable performance server. Delay delivery of each
// real PostgreSQL result, including the callback API used by the login limiter.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'

assert.equal(process.env.MINGLE_INSTANCE, 'test')
const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const { Client } = server('pg')
const query = Client.prototype.query
const latency = 25
Client.prototype.query = function (...args) {
  if (typeof args.at(-1) === 'function') {
    const callback = args.pop()
    return query.call(this, ...args, (...result) => setTimeout(callback, latency, ...result))
  }
  return query.apply(this, args).then(async (result) => {
    await wait(latency)
    return result
  })
}
