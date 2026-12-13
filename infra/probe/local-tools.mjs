import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { local, storage } from './service.mjs'

assert(local, 'This tool can only run on the local stack')
const [task, id] = process.argv.slice(2)
const ok = async (method, key, body) => {
  const result = await storage(method, key, body)
  if (!result.ok) throw Error(method + ' failed: ' + result.status)
  return result
}
switch (task) {
  case 'init': {
    const response = await storage('HEAD')
    if (response.status === 404) await ok('PUT')
    else assert(response.ok, 'Bucket unavailable')
    break
  }
  case 'mail': {
    // Mailpit exists only on the internal Docker network. No external SMTP relay.
    const subject = 'Mingle infra ' + randomUUID()
    const send = await fetch('http://mail:8025/api/v1/send', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ From:{Email:'probe@mingle.invalid'},
        To:[{Email:'qa@mingle.invalid'}], Subject:subject, Text:'Local delivery check' }),
      signal:AbortSignal.timeout(5000)
    })
    assert(send.ok, 'Mail capture failed')
    const inbox = await fetch('http://mail:8025/api/v1/messages', {signal:AbortSignal.timeout(5000)})
    assert((await inbox.json()).messages.some(message => message.Subject === subject))
    console.log('PASS local mail capture')
    break
  }
  case 'backup':
  case 'restore': {
    assert(/^[a-f0-9]{24}$/.test(id))
    const key = 'drills/' + id + '/' + task
    let data = Buffer.from('Mingle ' + id)
    if (task === 'restore') {
      const chunks = []
      for await (const chunk of process.stdin) chunks.push(chunk)
      const input = Buffer.concat(chunks)
      assert.deepEqual(input, data)
      data = input
    }
    await ok('PUT', key, data)
    try {
      const file = Buffer.from(await (await ok('GET',key)).arrayBuffer())
      assert.deepEqual(file, data)
      assert([401,403,404].includes((await storage('GET',key,undefined,true)).status),
        'Anonymous object access allowed')
      if (task === 'backup') process.stdout.write(file)
    } finally {
      await ok('DELETE', key)
    }
    break
  }
  default: throw Error('Unknown task')
}
