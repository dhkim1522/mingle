import type { Response } from 'express'
import { ApiFailure } from './core'

type Release = () => void
/** Who a transfer counts towards. */
export type Owner = { company: string; person: string }

/**
 * Files are held whole in memory, so the bytes held at once are capped rather than the number of requests.
 * A waiting request that fits goes ahead of a larger one, so one big file does not hold back the small ones.
 * Nobody takes all of it: a person and a company have a share each, but may always have one file under way.
 */
export class TransferBudget {
  private used = 0
  private readonly held = new Map<string, number>()
  private readonly waiting = new Set<{ bytes: number; owner?: Owner; go: (release: Release) => void }>()
  constructor(
    private readonly limit: number,
    private readonly share?: { company: number; person: number },
  ) {}

  private keys(owner?: Owner) {
    if (!owner || !this.share) return []
    return [
      { key: `company ${owner.company}`, most: this.share.company },
      { key: `person ${owner.person}`, most: this.share.person },
    ]
  }
  private add(owner: Owner | undefined, bytes: number) {
    for (const { key } of this.keys(owner)) {
      const now = (this.held.get(key) ?? 0) + bytes
      if (now) this.held.set(key, now)
      else this.held.delete(key)
    }
  }
  tryTake(bytes: number, owner?: Owner): Release | undefined {
    if (this.used + bytes > this.limit) return
    const full = this.keys(owner).some(({ key, most }) => {
      const now = this.held.get(key) ?? 0
      return now > 0 && now + bytes > most
    })
    if (full) return
    this.used += bytes
    this.add(owner, bytes)
    let held = true
    return () => {
      if (!held) return
      held = false
      this.used -= bytes
      this.add(owner, -bytes)
      for (const next of this.waiting) {
        const release = this.tryTake(next.bytes, next.owner)
        if (!release) continue
        this.waiting.delete(next)
        next.go(release)
      }
    }
  }
  /** Resolves without a release when nothing became free in time. */
  take(bytes: number, wait: number, owner?: Owner): Promise<Release | undefined> {
    const release = this.tryTake(bytes, owner)
    if (release) return Promise.resolve(release)
    return new Promise((resolve) => {
      const entry = {
        bytes,
        owner,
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

/** The longest a file may take: half a minute, and as long as it needs at 80 KB a second. The
 * largest file stays below the five minutes after which the server ends any request. */
export const transferTime = (bytes: number) => 30000 + (bytes / 81920) * 1000

/** Frees the budget once the response is over, also when the client left while this request was waiting. */
export function releaseAfter(res: Response, release: Release) {
  if (res.closed || res.destroyed) release()
  else res.once('close', release)
}

/** The transaction ends before the wait, so a waiting download does not keep a database connection. */
export class DownloadWait extends ApiFailure {
  constructor(
    public bytes: number,
    public owner: Owner,
  ) {
    super(503, 'DOWNLOAD_BUSY')
  }
}
