import { Notice } from '@mingle/ui'
import { useState } from 'react'
import { ApiError } from './api'
import {
  changes,
  conflictMessage,
  credited,
  type EditMark,
  type EditPart,
  markText,
  merge,
  mergedMessage,
  type Versioned,
} from './edit-merge'
import './edit-conflict.css'

const attempts = 3
const stale = (error: unknown) => error instanceof ApiError && error.status === 412

/**
 * The simultaneous-edit rule every editor shares. A save that lost the race reads the newest version:
 * edits to different fields are merged and saved again, overlapping ones stop and are marked. The form
 * then continues from that version, so key its uncontrolled fields by `base.etag`, take their defaults
 * from `values` and put controlled ones back in `adopt`.
 */
export function useEditConflict<T extends Versioned>(
  scope: string,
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
  // `current` can be ahead of `base` when only an action on the whole item noticed a newer version, and
  // `base` ahead of `seen` when a merge has not been saved yet and so was never announced.
  const [state, setState] = useState<{
    base?: T
    current?: T
    seen?: T
    values?: T
    marks: EditMark[]
  }>({ base: original, current: original, seen: original, values: original, marks: [] })
  const { base, current, seen, values, marks } = state
  const find = (id: string) => marks.find((mark) => mark.id === id)
  const noteId = (id: string) => `${scope}-${id}-saved`

  function settle(latest: T, next: T, found: EditMark[]) {
    setState({
      base: latest,
      current: latest,
      seen: found.length ? latest : seen,
      values: next,
      marks: found,
    })
    adopt?.(next)
  }

  return {
    base,
    current,
    values,
    /** True while the user still has to look at a marked field. */
    active: marks.length > 0,
    /** 'stopped' leaves the form open on the newest version; 'unchanged' means there was nothing to save. */
    async save<R>(mine: T, send: (body: Partial<T>, etag: string) => Promise<R>) {
      if (!base || !seen) throw new Error('Nothing to compare with')
      let from = base
      let next = mine
      for (let attempt = 1; ; attempt++) {
        const body = changes(parts, from, next)
        if (!Object.keys(body).length) return from === original ? 'unchanged' : { item: from }
        try {
          const item = await send(body, from.etag)
          return { item, merged: from.version === seen.version ? undefined : mergedMessage(from) }
        } catch (error) {
          if (!stale(error)) {
            // The merged request may have reached the server. Repeat exactly that one on the next try.
            if (from !== base) settle(from, next, [])
            throw error
          }
          const latest = credited(seen, await reload())
          const open = editable(latest)
          const result = merge(parts, { base: from, mine: next, latest, locked: !open })
          from = latest
          next = result.values
          if (open && !result.marks.length && attempt < attempts) continue
          settle(latest, next, result.marks)
          if (open && !result.marks.length) throw error
          return 'stopped'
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
          settle(latest, latest, [])
          return
        }
        setState({ ...state, current: latest })
        throw error
      }
    },
    /**
     * `save` for forms that never merge by themselves: 'stopped' after any change by someone else, all of
     * them marked. Repeats on its own only when nothing in the form differs from the version I started with.
     */
    async review<R>(mine: T, send: (etag: string) => Promise<R>) {
      if (!base || !seen) throw new Error('Nothing to compare with')
      let from = base
      for (let attempt = 1; ; attempt++) {
        try {
          return { item: await send(from.etag) }
        } catch (error) {
          if (!stale(error)) {
            // As in `save`: the next try has to repeat exactly this request.
            if (from !== base) settle(from, mine, [])
            throw error
          }
          const latest = credited(seen, await reload())
          const { values, marks } = merge(parts, { base, mine, latest, every: true })
          if (marks.length || attempt >= attempts) settle(latest, values, marks)
          if (marks.length) return 'stopped'
          if (attempt >= attempts) throw error
          from = latest
        }
      }
    },
    marked: (id: string) => (find(id) ? true : undefined),
    /** Adds the overlap to a control's own props, such as those of `useFieldErrors().field`. */
    field(id: string, props: { 'aria-describedby'?: string } = {}, place = '') {
      if (!find(id)) return props
      const describedBy = [props['aria-describedby'], noteId(id) + place].filter(Boolean).join(' ')
      return { ...props, 'data-conflict': true, 'aria-describedby': describedBy }
    },
    /** The other value, right under the control and its error. `place` tells apart a second copy. */
    note(id: string, place = '') {
      const mark = find(id)
      return (
        mark &&
        base && (
          <small className="edit-saved" id={noteId(id) + place}>
            {markText(mark, base)}
          </small>
        )
      )
    },
    /** First in the form, so it stays in sight above the fields. */
    notice: marks.length > 0 && base && (
      <div className="edit-notice">
        <Notice tone="warning">
          <span>{conflictMessage(marks, base)}</span>
        </Notice>
      </div>
    ),
  }
}
