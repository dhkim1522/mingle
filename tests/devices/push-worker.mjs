import { fork } from 'node:child_process'
import fs, { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = fileURLToPath(import.meta.url)
// Outside the repository. Without both files the phones get no push, and the checks that need one are left out.
const key = join(homedir(), '.config/mingle/firebase-admin.json')
const settings = join(homedir(), '.config/mingle/google-services.json')
/** What the Android app needs to receive a push, or nothing when this machine cannot send one. */
export const androidPush = () => (existsSync(key) && existsSync(settings) ? settings : undefined)

/**
 * The test server never sends a push by itself. This sends what is waiting for one company, when a check says so,
 * and so decides what happens before. It runs in a process of its own with the settings of the test server.
 */
export function pushWorker(closing) {
  let worker
  let ended
  let turn = Promise.resolve()
  closing.push(async () => {
    if (!worker || worker.exitCode !== null) return
    worker.disconnect()
    await ended
  })
  return (tenant) => {
    turn = turn
      .catch(() => {})
      .then(async () => {
        if (!worker) {
          worker = fork(file, { env: { ...process.env, MINGLE_INSTANCE: 'test' } })
          ended = once(worker, 'exit').then(([code]) => [`보내는 프로세스가 끝남 (${code})`])
        }
        // It may also end without an answer.
        const answer = Promise.race([once(worker, 'message'), ended])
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
  if (androidPush()) {
    // Only this process reads the real key. The test server keeps the one that was made up for the run.
    const read = fs.readFileSync
    fs.readFileSync = (path, ...rest) => read(String(path).endsWith('firebase.json') ? key : path, ...rest)
    const { firebase } = server('./dist/phone-push')
    // It reads the file once and keeps what it found.
    if (!firebase()) throw Error('Firebase 키를 읽지 못함')
    fs.readFileSync = read
  }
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
