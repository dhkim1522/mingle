import type { Response } from 'express'
import { ApiFailure } from './core'

type Release = () => void

/**
 * Files are held whole in memory, so the bytes held at once are capped rather than the number of requests.
 * A waiting request that fits goes ahead of a larger one, so one big file does not hold back the small ones.
 */
export class TransferBudget {
  private used = 0
  private readonly waiting = new Set<{ bytes: number; go: (release: Release) => void }>()
  constructor(private readonly limit: number) {}

  tryTake(bytes: number): Release | undefined {
    if (this.used + bytes > this.limit) return
    this.used += bytes
    let held = true
    return () => {
      if (!held) return
      held = false
      this.used -= bytes
      for (const next of this.waiting) {
        const release = this.tryTake(next.bytes)
        if (!release) continue
        this.waiting.delete(next)
        next.go(release)
      }
    }
  }
  /** Resolves without a release when nothing became free in time. */
  take(bytes: number, wait: number): Promise<Release | undefined> {
    const release = this.tryTake(bytes)
    if (release) return Promise.resolve(release)
    return new Promise((resolve) => {
      const entry = {
        bytes,
        go: (free: Release) => {
          clearTimeout(timer)
          resolve(free)
        },
      }
      const timer = setTimeout(() => {
        this.waiting.delete(entry)
        resolve(undefined)
      }, wait)
      this.waiting.add(entry)
    })
  }
}

/** Frees the budget once the response is over, also when the client left while this request was waiting. */
export function releaseAfter(res: Response, release: Release) {
  if (res.closed || res.destroyed) release()
  else res.once('close', release)
}

/** The transaction ends before the wait, so a waiting download does not keep a database connection. */
export class DownloadWait extends ApiFailure {
  constructor(public bytes: number) {
    super(503, 'DOWNLOAD_BUSY')
  }
}
