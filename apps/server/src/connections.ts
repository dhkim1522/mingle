import type { Pool, PoolClient } from 'pg'
import { ApiFailure } from './core'

type Share = { used: number; waiting: Set<() => void> }
const shares = new WeakMap<Pool, Map<string, Share>>()

/**
 * A connection for work that belongs to one company. All companies share the pool, and work that waits for a
 * lock keeps its connection, so one company gets no more than two thirds of them. The rest of its work waits
 * here, for as long as anybody waits for a connection.
 */
export async function connectFor(pool: Pool, company: string): Promise<PoolClient> {
  const { max, connectionTimeoutMillis } = pool.options ?? {}
  if (!max) return pool.connect()
  const companies = shares.get(pool) ?? new Map<string, Share>()
  shares.set(pool, companies)
  const share = companies.get(company) ?? { used: 0, waiting: new Set() }
  companies.set(company, share)
  if (share.used < Math.max(1, Math.floor((max * 2) / 3))) share.used++
  else await turn(share, connectionTimeoutMillis || 8000)
  const free = () => {
    // The place goes to the one waiting longest, so nobody who comes later takes it.
    const [next] = share.waiting
    if (next) return next()
    share.used--
    if (!share.used) companies.delete(company)
  }
  try {
    const db = await pool.connect()
    const release = db.release
    // The pool sets a new one each time it hands the connection out.
    db.release = (error) => {
      release.call(db, error)
      free()
    }
    return db
  } catch (error) {
    free()
    throw error
  }
}
function turn({ waiting }: Share, limit: number) {
  return new Promise<void>((resolve, reject) => {
    const go = () => {
      clearTimeout(timer)
      waiting.delete(go)
      resolve()
    }
    const timer = setTimeout(() => {
      waiting.delete(go)
      reject(new ApiFailure(503, 'UNAVAILABLE'))
    }, limit)
    waiting.add(go)
  })
}

/** A few companies at a time, each at most once, so a slow push service delays only the company that waits for it. */
export function companyQueue(atOnce: number, work: (company: string) => Promise<void>) {
  const waiting = new Set<string>()
  const running = new Map<string, Promise<void>>()
  function next() {
    for (const company of waiting) {
      if (running.size >= atOnce) return
      waiting.delete(company)
      const run = work(company).finally(() => {
        running.delete(company)
        next()
      })
      running.set(company, run)
    }
  }
  return {
    add(companies: string[]) {
      for (const company of companies) if (!running.has(company)) waiting.add(company)
      next()
    },
    /** Starts nothing more and waits for what is under way. */
    async stop() {
      waiting.clear()
      await Promise.all(running.values())
    },
  }
}
