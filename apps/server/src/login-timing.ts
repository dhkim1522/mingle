import { AsyncLocalStorage } from 'node:async_hooks'
import type { Response } from 'express'
import type { Pool, PoolClient } from 'pg'
import { connectFor } from './connections'

class Timing {
  loginWaitMs = 0
  dbConnectMs = 0
  dbQueries = 0
  dbQueryMs = 0
  hashWaitMs = 0
  hashMs = 0
}

const active = new AsyncLocalStorage<Timing>()
type Phase = Exclude<keyof Timing, 'dbQueries'>

// One record per HTTP response, including transaction retries. Never collect
// request fields, SQL, arguments, result rows or raw errors.
export function traceLogin<T>(res: Response, run: () => Promise<T>) {
  if (!res.locals.loginTiming) {
    const timing = new Timing()
    res.locals.loginTiming = timing
    const cpu = process.cpuUsage()
    const emit = () => {
      res.off('finish', emit)
      res.off('close', emit)
      const { user, system } = process.cpuUsage(cpu)
      console.log(
        JSON.stringify(
          {
            event: 'login.timing',
            requestId: res.locals.requestId,
            status: res.writableFinished ? res.statusCode : 0,
            ...timing,
            totalMs: performance.now() - res.locals.startedAt,
            processCpuMs: (user + system) / 1000,
            rssMiB: process.memoryUsage.rss() / 1048576,
          },
          (_, value) => (typeof value === 'number' ? Math.round(value * 100) / 100 : value),
        ),
      )
    }
    res.setHeader('X-Request-Id', res.locals.requestId)
    res.once('finish', emit)
    res.once('close', emit)
  }
  return active.run(res.locals.loginTiming, run)
}

export function measure<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
  const timing = active.getStore()
  if (!timing) return run()
  if (phase === 'dbQueryMs') timing.dbQueries++
  const start = performance.now()
  return run().finally(() => {
    timing[phase] += performance.now() - start
  })
}

// A request-local wrapper for the promise-based queries in the login path.
// Never modify the underlying pooled client or keep it past release().
export async function connectDb(pool: Pool, company?: string): Promise<PoolClient> {
  const connect = () => (company === undefined ? pool.connect() : connectFor(pool, company))
  if (!active.getStore()) return connect()
  const client = await measure('dbConnectMs', connect)
  return new Proxy(client, {
    get(target, key) {
      if (key === 'query')
        return (...args: unknown[]) => measure('dbQueryMs', () => Reflect.apply(target.query, target, args))
      return Reflect.get(target, key)
    },
  })
}
