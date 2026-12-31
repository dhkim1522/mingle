// Preloaded only by the disposable functional server. While the file named below exists, everything the
// server waits for outside the database stands still: stored files, domain lookups and password hashes.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, sep } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

assert.equal(process.env.MINGLE_INSTANCE, 'test')
const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
const hold = join(server('./dist/config.js').localDirectory('test'), 'hold-outside')
async function still(what) {
  if (!existsSync(hold)) return
  appendFileSync(hold, what + '\n')
  while (existsSync(hold)) await pause(20)
}
const files = server('node:fs/promises')
for (const name of ['readFile', 'writeFile']) {
  const real = files[name]
  files[name] = async (path, ...rest) => {
    if (String(path).includes(sep + 'assets' + sep)) await still(name)
    return real(path, ...rest)
  }
}
const crypto = server('node:crypto')
const { scrypt } = crypto
crypto.scrypt = (...args) => void still('scrypt').then(() => scrypt(...args))
server('node:dns/promises').Resolver.prototype.resolveTxt = async () => {
  await still('resolveTxt')
  return []
}
