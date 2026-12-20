import { FieldError } from '@mingle/ui'
import { useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from './api'

type Found<K extends string> = Partial<Record<K, string | false | null | undefined>>
// A code maps to the field it blames, optionally with text that says how to fix it there.
export type FieldCodes<K extends string> = Partial<Record<string, K | readonly [K, string]>>
// Thrown after a rejection was shown under its field, so the banner under the form stays empty.
export class FieldRejected extends Error {}

/**
 * The input-error rule every form shares: check everything on save, mark only the fields with a problem,
 * write the reason under each one and move focus to the first in page order. Nothing turns red while
 * typing, and editing a field clears only that field. Server rejections caused by one field go there too.
 */
export function useFieldErrors<K extends string>(scope: string) {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({})
  const focusFirst = useRef(false)
  const errorId = (key: K) => `${scope}-${key}-error`

  useLayoutEffect(() => {
    if (!focusFirst.current) return
    focusFirst.current = false
    const fields = Object.keys(errors).flatMap((key) => {
      const field = document.querySelector<HTMLElement>(`[aria-describedby~="${scope}-${key}-error"]`)
      return field ? [field] : []
    })
    fields.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    fields[0]?.focus()
  }, [errors, scope])

  function report(next: Partial<Record<K, string>>) {
    focusFirst.current = Object.keys(next).length > 0
    setErrors(next)
  }

  /** Puts a server rejection under the field it blames. False when the error is not about a field. */
  function fromApi(error: unknown, codes: FieldCodes<K>) {
    if (!(error instanceof ApiError)) return false
    const target = codes[error.code]
    if (!target) return false
    const [key, message] = typeof target === 'string' ? [target as K, error.message] : target
    report({ [key]: message } as Partial<Record<K, string>>)
    return true
  }

  function clear(key?: K) {
    if (key === undefined) return setErrors((current) => (Object.keys(current).length ? {} : current))
    setErrors((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  return {
    errors,
    /** Shows every problem at once. True when there is none, so the caller can go on saving. */
    check(found: Found<K>) {
      const next: Partial<Record<K, string>> = {}
      for (const key of Object.keys(found) as K[]) {
        const message = found[key]
        if (typeof message === 'string' && message) next[key] = message
      }
      report(next)
      return Object.keys(next).length === 0
    },
    /** Marks one field, typically after the server rejected its value. */
    show(key: K, message: string) {
      report({ [key]: message } as Partial<Record<K, string>>)
    },
    fromApi,
    /**
     * Runs a save. A rejection blamed on one field is shown under it and rethrown as FieldRejected, which
     * leaves the banner under the form empty; any other failure passes through unchanged.
     */
    async guard<T>(job: () => Promise<T>, codes: FieldCodes<K>, onField?: () => void): Promise<T> {
      try {
        return await job()
      } catch (error) {
        if (!fromApi(error, codes)) throw error
        onField?.()
        throw new FieldRejected()
      }
    },
    clear,
    has(key: K) {
      return Boolean(errors[key])
    },
    /** Props for the control: error state, the reason as its description, and clearing once edited. */
    field(key: K, describedBy?: string) {
      const invalid = Boolean(errors[key])
      const ids = [invalid ? errorId(key) : undefined, describedBy].filter(Boolean).join(' ')
      return {
        'aria-invalid': invalid || undefined,
        'aria-describedby': ids || undefined,
        onChangeCapture: () => {
          if (errors[key]) clear(key)
        },
      }
    },
    /** The reason, placed right under the control and above its help line. */
    message(key: K) {
      return <FieldError id={errorId(key)}>{errors[key]}</FieldError>
    },
  }
}
