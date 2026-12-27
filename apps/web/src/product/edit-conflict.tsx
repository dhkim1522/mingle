import { useState } from 'react'
import { ApiError } from './api'
import { changes, type EditPart, merge, type Versioned } from './edit-merge'

const attempts = 3
const stale = (error: unknown) => error instanceof ApiError && error.status === 412

/**
 * The simultaneous-edit rule every editor shares: only what I changed is saved, on top of the newest
 * version and without asking. Where both changed the same value, the last save stays. The form may
 * continue from a newer version, so key its uncontrolled fields by `base.etag`, take their defaults from
 * `values` and put controlled ones back in `adopt`.
 */
export function useEditConflict<T extends Versioned>(
  original: T | undefined,
  {
    parts,
    reload,
    editable = () => true,
    adopt,
  }: {
    parts: EditPart<T>[]
    reload: () => Promise<T>
    editable?: (latest: T) => boolean
    adopt?: (values: T) => void
  },
) {
  // `current` can be ahead of `base` when only an action on the whole item noticed a newer version.
  const [state, setState] = useState<{ base?: T; current?: T; values?: T }>({
    base: original,
    current: original,
    values: original,
  })
  const { base, current, values } = state

  function settle(latest: T, next: T) {
    setState({ base: latest, current: latest, values: next })
    adopt?.(next)
  }

  return {
    base,
    current,
    values,
    /** Starts over from a newer version, before anything was edited. */
    restart: (latest: T) => settle(latest, latest),
    /**
     * 'stopped' means the item can no longer be edited, and the form shows what is really saved.
     * 'unchanged' means there was nothing to save.
     */
    async save<R>(mine: T, send: (body: Partial<T>, etag: string) => Promise<R>) {
      if (!base) throw new Error('Nothing to compare with')
      let from = base
      let next = mine
      for (let attempt = 1; ; attempt++) {
        const body = changes(parts, from, next)
        if (!Object.keys(body).length) return from === original ? 'unchanged' : { item: from }
        try {
          return { item: await send(body, from.etag) }
        } catch (error) {
          if (!stale(error)) {
            // The merged request may have reached the server. Repeat exactly that one on the next try.
            if (from !== base) settle(from, next)
            throw error
          }
          const latest = await reload()
          if (!editable(latest)) {
            settle(latest, latest)
            return 'stopped'
          }
          next = merge(parts, { base: from, mine: next, latest })
          from = latest
          if (attempt < attempts) continue
          settle(latest, next)
          throw error
        }
      }
    },
    /** An action on the whole item, such as cancelling it. Never repeated without asking again. */
    async act<R>(send: (etag: string) => Promise<R>) {
      if (!base || !current) throw new Error('Nothing to act on')
      try {
        return { item: await send(current.etag) }
      } catch (error) {
        if (!stale(error)) throw error
        const latest = await reload()
        if (!editable(latest)) {
          settle(latest, latest)
          return
        }
        setState({ ...state, current: latest })
        throw error
      }
    },
  }
}
