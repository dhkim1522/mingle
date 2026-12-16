import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'

// A worktree identifier for local smoke tests, not an authentication mechanism.
export const workspace = createHash('sha256')
  .update(realpathSync(new URL('../', import.meta.url)))
  .digest('hex')
export function developmentPort(env = process.env) {
  if (!env.MINGLE_DEV_PORT) return 49840
  const port = Number(env.MINGLE_DEV_PORT)
  if (!Number.isInteger(port) || port < 49900 || port > 65531 || port % 5)
    throw Error('MINGLE_DEV_PORT는 49900~65530 사이 5의 배수로 지정하세요.')
  if (env.MINGLE_DB === 'docker' || (!env.MINGLE_DB && (env.CI === 'true' || env.GITHUB_ACTIONS === 'true')))
    throw Error('별도 포트는 로컬 PostgreSQL에서만 지원합니다.')
  return port
}

// A loopback listener works across clones and is released by the OS on exit.
export async function acquireTestLock(port, probePorts = false) {
  const lock = createServer((socket) => socket.destroy())
  lock.listen({ host: '127.0.0.1', port, exclusive: true })
  try {
    await once(lock, 'listening')
  } catch (e) {
    if (e.code === 'EADDRINUSE') throw Error('다른 제품 검사가 진행 중입니다. 종료 후 다시 실행하세요.')
    throw e
  }
  if (probePorts) {
    // Older branches do not hold this lock. Never enter teardown if their ports are occupied.
    for (const p of [port - 3, port - 2, port - 1]) {
      const probe = createServer()
      probe.listen(p, '127.0.0.1')
      try {
        await once(probe, 'listening')
      } catch {
        lock.close()
        throw Error('제품 검사 포트 사용 중 · ' + p)
      }
      probe.close()
    }
  }
  return lock
}
