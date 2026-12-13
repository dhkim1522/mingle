import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const [origin, expected, mode = 'ready'] = process.argv.slice(2)
const base = new URL(origin)
assert(base.protocol === 'https:' && base.origin === origin && expected)
assert(['ready','outage'].includes(mode))
const outage = mode === 'outage'
async function check() {
  for (const path of ['/health/live','/health/ready','/','/docs/design/review.html','/.env']) {
    const result = await fetch(origin + path, { signal:AbortSignal.timeout(5000), redirect:'error' })
    if (!path.startsWith('/health/')) {
      assert.equal(result.status,404)
      continue
    }
    const down = outage && path.endsWith('/ready')
    assert.equal(result.status, down ? 503 : 200)
    assert.deepEqual(await result.json(), { status:down ? 'unavailable' : 'ok', release:expected })
  }
  await new Promise((resolve,reject) => {
    const ws = new WebSocket('wss://' + base.host + '/health/ws')
    const timer = setTimeout(() => { ws.close(); reject(Error('WSS timeout')) }, 5000)
    ws.onmessage = e => {
      clearTimeout(timer)
      if (e.data === 'ready') resolve()
      else reject(Error('Unexpected WS payload'))
    }
    ws.onerror = () => { clearTimeout(timer); reject(Error('WSS unavailable')) }
  })
}
const max = base.hostname === 'localhost' ? 12 : 75
for (let attempt=1; attempt<=max; attempt++) {
  try {
    await check()
    console.log('PASS HTTPS, WSS, release, private paths and ' + mode + ' state')
    break
  } catch (err) {
    if (attempt===max) throw err
    if (attempt===2) console.warn('Waiting for expected release and dependency status')
    await sleep(base.hostname === 'localhost' ? 1000 : 5000)
  }
}
