import { FieldError, notTime, timeIn, timeIssue } from '@mingle/ui'
import { type FormEvent, useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { broken, type FieldRule } from './field-rules'

type Found<K extends string> = Partial<Record<K, string | false | null | undefined>>
// A code maps to the field it blames, optionally with text that says how to fix it there.
export type FieldCodes<K extends string> = Partial<Record<string, K | readonly [K, string]>>
// Thrown after a rejection was shown under its field, so the banner under the form stays empty.
export class FieldRejected extends Error {}

// What the pointer went down on, until its click. Safari does not tell a blur where focus goes next.
let pressed: 'button' | 'other' | undefined
if (typeof document !== 'undefined') {
  const on = (type: string, handler: (event: Event) => void) => document.addEventListener(type, handler, true)
  on('pointerdown', ({ target }) => {
    pressed = target instanceof Element && target.closest('button, a, [role="button"]') ? 'button' : 'other'
  })
  for (const type of ['click', 'keydown'])
    on(type, () => {
      pressed = undefined
    })
}

/**
 * The input-error rule every form shares. A field's rule says what turns it red while typing (`now`,
 * `limit`) and what waits until the field is left (`late`). Saving checks everything, marks only the
 * fields with a problem and moves focus to the first in page order. An error goes away as soon as the
 * value is right. Server rejections caused by one field go there too, and leave once it is edited.
 */
export function useFieldErrors<K extends string>(scope: string) {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({})
  /** Which inputs of a field hold a time that cannot be read, by their place on the page. */
  const [misread, setMisread] = useState<Partial<Record<K, string>>>({})
  const [edited, setEdited] = useState<{ key: K }>()
  const focusFirst = useRef(false)
  const rejected = useRef(new Set<string>())
  const rules = new Map<K, FieldRule<K>>()
  const errorId = (key: K) => `${scope}-${key}-error`
  const inputsOf = (key: K) => [
    ...document.querySelectorAll<HTMLInputElement>(`[data-field="${scope}-${key}"]`),
  ]
  const typedIn = (key: K) => {
    const values = inputsOf(key).map((input) => timeIn(input) ?? '')
    return rules.get(key)?.parts ? values.join('\n') : (values[0] ?? '')
  }
  /** Whether a time was typed that cannot be read. While typing, only for what can never become one. */
  const unread = (key: K, left: boolean) =>
    inputsOf(key).flatMap((input, place) =>
      input.dataset.time !== undefined && (left ? timeIn(input) === undefined : notTime(input.value))
        ? [place]
        : [],
    )
  const problem = (key: K, value: string, left: boolean) =>
    misreadAt(key, left) ? timeIssue : broken(rules.get(key), value, left, typedIn)
  /** Notes the inputs to mark. True when there is one. */
  function misreadAt(key: K, left: boolean) {
    const places = unread(key, left).join()
    setMisread((current) => ((current[key] ?? '') === places ? current : { ...current, [key]: places }))
    return !!places
  }
  const paired = (key: K) => [...rules].filter(([, rule]) => rule.with?.includes(key)).map(([other]) => other)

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
    rejected.current.clear()
    focusFirst.current = Object.keys(next).length > 0
    setErrors(next)
  }
  // Marks one field after a rejection that only the server, or the current form, knows about.
  function reject(key: K, message: string) {
    report({ [key]: message } as Partial<Record<K, string>>)
    rejected.current.add(key)
  }
  function put(key: K, message?: string) {
    if (message) setErrors((current) => (current[key] === message ? current : { ...current, [key]: message }))
    else clear(key)
  }

  function type(key: K, value: string) {
    const waiting = errors[key] && !rejected.current.delete(key)
    put(key, problem(key, value, !!waiting))
    if (paired(key).some((other) => errors[other])) setEdited({ key })
  }
  // Runs after the edit is rendered, so a rule that reads the form's state sees the new value.
  useLayoutEffect(() => {
    if (!edited) return
    for (const other of paired(edited.key))
      if (errors[other] && !rejected.current.has(other) && typedIn(other))
        put(other, problem(other, typedIn(other), true))
    // biome-ignore lint/correctness/useExhaustiveDependencies: only an edit of a paired field starts this
  }, [edited])

  function leave(key: K) {
    for (const one of [key, ...paired(key)]) {
      const message = problem(one, typedIn(one), true)
      // Another reason that is already there stays, except that an unreadable time comes first.
      if (message && (!errors[one] || message === timeIssue)) put(one, message)
    }
  }
  const latest = useRef(leave)
  useLayoutEffect(() => {
    latest.current = leave
  })

  /** Puts a server rejection under the field it blames. False when the error is not about a field. */
  function fromApi(error: unknown, codes: FieldCodes<K>) {
    if (!(error instanceof ApiError)) return false
    const target = codes[error.code]
    if (!target) return false
    const [key, message] = typeof target === 'string' ? [target as K, error.message] : target
    reject(key, message)
    return true
  }

  function clear(key?: K) {
    if (key === undefined) rejected.current.clear()
    else rejected.current.delete(key)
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
    /**
     * Shows every problem at once: what the caller found, then what each field's own rule finds.
     * True when there is none, so the caller can go on saving.
     */
    check(found: Found<K>) {
      const next: Partial<Record<K, string>> = {}
      for (const key of Object.keys(found) as K[]) {
        const message = misreadAt(key, true) ? timeIssue : found[key]
        if (typeof message === 'string' && message) next[key] = message
      }
      for (const key of rules.keys()) {
        const message = !next[key] && problem(key, typedIn(key), true)
        if (message) next[key] = message
      }
      report(next)
      return Object.keys(next).length === 0
    },
    /** Marks one field, typically after the server rejected its value. */
    show: reject,
    /** The same mark for a check that ran by itself, so focus stays where the person is working. */
    mark(key: K, message: string) {
      put(key, message)
      rejected.current.add(key)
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
    /** The inputs of a field that caused its error by holding no time, counted from 0. */
    misread(key: K) {
      return errors[key] === timeIssue && misread[key] ? misread[key].split(',').map(Number) : []
    },
    /** Props for the control: its rule, the error state and the reason as its description. */
    field(key: K, rule: FieldRule<K> = {}) {
      rules.set(key, rule)
      const invalid = Boolean(errors[key])
      const ids = [invalid ? errorId(key) : undefined, rule.describedBy].filter(Boolean).join(' ')
      return {
        'data-field': `${scope}-${key}`,
        'aria-invalid': invalid || undefined,
        'aria-describedby': ids || undefined,
        onChangeCapture: (event: FormEvent<HTMLElement>) =>
          type(
            key,
            rule.parts || (event.target as HTMLElement).dataset.time !== undefined
              ? typedIn(key)
              : ((event.target as HTMLInputElement).value ?? ''),
          ),
        onBlurCapture: ({ target }: { target: EventTarget }) => {
          // Another window took the focus, or a button is being pressed: saving checks everything anyway.
          if (pressed === 'button' || document.activeElement === target) return
          if (!pressed) return leave(key)
          // An error line pushes down what is below it, so it waits until the click has landed there.
          const show = () => setTimeout(() => latest.current(key))
          document.addEventListener('mouseup', show, { once: true, capture: true })
        },
      }
    },
    /** The reason, placed right under the control. */
    message(key: K) {
      return <FieldError id={errorId(key)}>{errors[key]}</FieldError>
    },
  }
}

/** What `field()` returns, for components that receive it from the form. */
export type FieldControl = Partial<ReturnType<ReturnType<typeof useFieldErrors>['field']>>
