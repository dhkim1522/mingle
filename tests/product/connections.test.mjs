import assert from 'node:assert/strict'
import test from 'node:test'

const { connectFor } = await import('../../apps/server/dist/connections.js')

test('한 회사는 연결의 3분의 2까지만 쓰고, 나머지는 온 순서대로 기다린다', async () => {
  let open = 0
  const pool = {
    options: { max: 6, connectionTimeoutMillis: 60 },
    async connect() {
      open++
      return { release: () => open-- }
    },
  }
  const sand = await Promise.all(Array.from({ length: 4 }, () => connectFor(pool, 'sand')))
  const order = []
  const fifth = connectFor(pool, 'sand').then((db) => {
    order.push(5)
    return db
  })
  const sixth = connectFor(pool, 'sand').then((db) => {
    order.push(6)
    return db
  })
  const moon = await connectFor(pool, 'moon')
  assert.equal(open, 5)
  sand[0].release()
  const next = await fifth
  assert.deepEqual([order, open], [[5], 5])
  sand[1].release()
  await sixth
  assert.deepEqual(order, [5, 6])
  await assert.rejects(connectFor(pool, 'sand'), { code: 'UNAVAILABLE', status: 503 })
  for (const db of [sand[2], sand[3], next, await sixth, moon]) db.release()
  assert.equal(open, 0)

  // A connection that can not be had gives its place back.
  const { connect } = pool
  pool.connect = () => Promise.reject(Error('down'))
  for (let i = 0; i < 6; i++) await assert.rejects(connectFor(pool, 'sand'), /down/)
  pool.connect = connect
  const again = await Promise.all(Array.from({ length: 4 }, () => connectFor(pool, 'sand')))
  assert.equal(again.length, 4)
})
