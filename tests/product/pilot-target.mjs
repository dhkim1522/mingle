import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pilotSettings } from '../../apps/server/dist/config.js'

const render = 'https://mingle-staging-probe.onrender.com'

// Never accept an arbitrary destination for the existing pilot credentials.
// The candidate's pinned origin and its dedicated fixtures live together.
export function pilotTarget(expected, target = 'render', read = readFileSync) {
  assert.ok(['render', 'candidate'].includes(target), 'Choose render or candidate')
  assert.match(expected ?? '', /^[0-9a-f]{40}$/)
  const folder = 'apps/server/.local/' + (target === 'render' ? 'pilot' : 'candidate')
  const origin = target === 'render' ? render : read(folder + '/origin.txt', 'utf8').trim()
  if (target === 'candidate') assert.ok(origin !== render, 'Use an isolated candidate')
  const { release } = pilotSettings({ MINGLE_PUBLIC_ORIGIN: origin, MINGLE_RELEASE_SHA: expected })
  return {
    origin,
    keys: () => JSON.parse(read(folder + '/accounts.json', 'utf8')),
    async verify() {
      const ready = await fetch(origin + '/health/ready', {
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
        cache: 'no-store',
      })
      assert.equal(ready.status, 200)
      const info = await ready.json()
      assert.equal(info.ready, true)
      assert.equal(info.release, release)
    },
  }
}
