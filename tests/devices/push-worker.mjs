import { fork } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const file = fileURLToPath(import.meta.url)

/**
 * The test server never sends a push by itself. This sends what is waiting for one company, when a check says so,
 * and so decides what happens before. It runs in a process of its own with the settings of the test server.
 */
export function pushWorker(closing) {
  let worker
  let turn = Promise.resolve()
  closing.push(async () => {
    if (!worker || worker.exitCode !== null) return
    const ended = once(worker, 'exit')
    worker.disconnect()
    await ended
  })
  return (tenant) => {
    turn = turn
      .catch(() => {})
      .then(async () => {
        worker ??= fork(file, { env: { ...process.env, MINGLE_INSTANCE: 'test' } })
        // It may also end without an answer.
        const answer = Promise.race([
          once(worker, 'message'),
          once(worker, 'exit').then(([code]) => [`보내는 프로세스가 끝남 (${code})`]),
        ])
        worker.send(tenant)
        const [failed] = await answer
        if (failed) throw Error('푸시를 보내지 못함: ' + failed)
      })
    return turn
  }
}

if (process.send && process.argv[1] === file) {
  const server = createRequire(new URL('../../apps/server/package.json', import.meta.url))
  const { runtimeDb } = server('./dist/config')
  const { processNotifications } = server('./dist/notification-worker')
  const pool = new (server('pg').Pool)(runtimeDb())
  const noBrowser = () => {
    throw Error('브라우저의 푸시는 이 시험에 없음')
  }
  process.on('message', async (tenant) => {
    const failed = await processNotifications(pool, tenant, noBrowser, false).then(
      () => null,
      (error) => error.message,
    )
    process.send(failed)
  })
  process.on('disconnect', () => pool.end())
}
