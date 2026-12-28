import type { Schema } from '@mingle/contracts'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ApiError, type Client, isTransient } from './api'
import { errorMessage } from './controls'
import { blank, type Content, type Start } from './mail-start'

type Draft = Schema['MailDraft']
type Saving = { mark: number; body: unknown; etag?: string; key: string }
/** A mail as it stands in this tab. Kept whole when it could not be saved, so it can be opened again. */
export type Unsaved = Start & { id?: string; etag?: string; pending?: Saving }
/** 'failed' is tried again by itself; 'refused' waits for a change, because the same text is refused again. */
type State = 'ready' | 'saving' | 'failed' | 'refused' | 'conflict' | 'gone'
const stateAfter = (problem: unknown): State => {
  if (!(problem instanceof ApiError) || isTransient(problem)) return 'failed'
  return problem.status === 412 ? 'conflict' : problem.status === 404 ? 'gone' : 'refused'
}

const inputOf = ({ to, cc, bcc, subject, body }: Content) => {
  const people = (list: Content['to']) => list.map(({ address, name }) => ({ address, name }))
  return { to: people(to), cc: people(cc), bcc: people(bcc), subject, body }
}
const contentOf = ({ to, cc, bcc, subject, body }: Draft): Content => ({ to, cc, bcc, subject, body })

/** One mail being written. Changes are saved shortly after typing stops, on the version this tab has read:
 * when another tab saved in between, nothing is overwritten and the screen says so. */
export function useDraft(
  client: Client,
  { draft, start }: { draft?: string; start?: Unsaved },
  revision: number,
  events: { created: (id: string) => void; lost: (left: Unsaved) => void },
) {
  const [content, setContent] = useState(start?.content ?? blank)
  const [files, setFiles] = useState(start?.files ?? [])
  const [quote, setQuote] = useState(start?.quote)
  const [loaded, setLoaded] = useState(!draft)
  const [error, report] = useState('')
  const [state, setState] = useState<State>('ready')
  const [reason, explain] = useState('')
  const [savedAt, setSavedAt] = useState<string>()
  const [attempt, retry] = useState(0)
  const id = useRef(draft ?? start?.id)
  const etag = useRef(start?.etag)
  const pending = useRef(start?.pending)
  const latest = useRef(content)
  // Counts the changes made here and how many of them the server has.
  const edits = useRef(start?.id || start?.pending ? 1 : 0)
  const stored = useRef(0)
  const refused = useRef(-1)
  const saving = useRef<Promise<void>>(undefined)
  const finished = useRef(false)

  function take(next: Draft) {
    etag.current = next.etag
    latest.current = contentOf(next)
    stored.current = edits.current
    setContent(latest.current)
    setFiles(next.files)
    // It never changes, so it comes only with the first answer.
    if (next.quote !== undefined) setQuote(next.quote)
    setSavedAt(next.savedAt)
    setLoaded(true)
    setState('ready')
  }
  async function push() {
    while (edits.current !== stored.current) {
      setState('saving')
      // A request whose answer was lost goes out again unchanged, so it is never taken for a second one.
      pending.current ??= {
        mark: edits.current,
        body: id.current
          ? inputOf(latest.current)
          : { ...inputOf(latest.current), quote: start?.quote, filesFrom: start?.filesFrom },
        etag: etag.current,
        key: crypto.randomUUID(),
      }
      const { mark, body, key, etag: match } = pending.current
      const creating = !id.current
      try {
        const next = await client.request<Draft>(creating ? '/mail/drafts' : '/mail/drafts/' + id.current, {
          method: creating ? 'POST' : 'PUT',
          body,
          etag: match,
          key,
        })
        id.current = next.id
        etag.current = next.etag
        stored.current = mark
        pending.current = undefined
        setSavedAt(next.savedAt)
        if (creating) {
          setFiles(next.files)
          events.created(next.id)
        }
      } catch (problem) {
        if (!isTransient(problem)) pending.current = undefined
        const next = stateAfter(problem)
        // An earlier try made the mail and another tab has changed it since. This text becomes its own mail.
        if (creating && next === 'conflict') continue
        // Only what was sent is refused: what was changed meanwhile may be fine.
        if (next === 'refused' && edits.current !== mark) continue
        if (next === 'refused') {
          refused.current = mark
          explain(errorMessage(problem))
        }
        setState(next)
        throw problem
      }
    }
    setState('ready')
  }
  /** Resolves once the server has everything written so far. */
  function save() {
    saving.current ??= push().finally(() => {
      saving.current = undefined
    })
    return saving.current
  }
  function edit(change: Partial<Content>) {
    latest.current = { ...latest.current, ...change }
    edits.current++
    setContent(latest.current)
  }
  /** Makes sure the mail exists on the server, also when nothing was typed yet. */
  async function ensure() {
    if (!id.current) edits.current++
    await save()
    return id.current as string
  }
  const stuck = state === 'conflict' || state === 'gone'
  const dirty = () => edits.current !== stored.current && !finished.current
  const autosave = useEffectEvent(() => {
    if (dirty() && !stuck && edits.current !== refused.current) void save().catch(() => {})
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: every change starts the wait again.
  useEffect(() => {
    const timer = window.setTimeout(autosave, 800)
    return () => window.clearTimeout(timer)
  }, [content])
  useEffect(() => {
    if (state !== 'failed') return
    const timer = window.setInterval(autosave, 5000)
    window.addEventListener('online', autosave)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', autosave)
    }
  }, [state])
  const closing = useEffectEvent((event: BeforeUnloadEvent) => {
    autosave()
    if (dirty()) event.preventDefault()
  })
  const left = useEffectEvent(() => {
    if (!dirty() || stuck) return
    void save().catch((problem) => {
      if (['conflict', 'gone'].includes(stateAfter(problem)) || (problem as Error).name === 'AbortError')
        return
      events.lost({
        ...start,
        content: latest.current,
        files,
        quote,
        id: id.current,
        etag: etag.current,
        pending: pending.current,
      })
    })
  })
  useEffect(() => {
    const hidden = () => document.hidden && autosave()
    window.addEventListener('beforeunload', closing)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('beforeunload', closing)
      document.removeEventListener('visibilitychange', hidden)
      left()
    }
  }, [])

  // Another tab's version replaces this one only while nothing unsaved is here.
  const refreshed = useEffectEvent(async (signal: AbortSignal) => {
    if (!id.current || finished.current || saving.current || (loaded && dirty())) return
    const before = etag.current
    const same = () =>
      !signal.aborted &&
      !finished.current &&
      !saving.current &&
      etag.current === before &&
      !(loaded && dirty())
    try {
      const known = loaded ? '?quote=false' : ''
      const next = await client.request<Draft>('/mail/drafts/' + id.current + known, { signal })
      if (!same()) return
      if (next.etag !== before) take(next)
      else setFiles(next.files)
    } catch (problem) {
      if (!same()) return
      if (problem instanceof ApiError && problem.status === 404) setState('gone')
      else if (!loaded) report(errorMessage(problem))
    }
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: a live change or a retry reads the draft again.
  useEffect(() => {
    const controller = new AbortController()
    void refreshed(controller.signal)
    return () => controller.abort()
  }, [revision, attempt])

  return {
    content,
    files,
    quote,
    loaded,
    error,
    state,
    /** Why the server does not take this mail as it is. */
    reason: state === 'refused' ? reason : '',
    savedAt,
    edit,
    save,
    ensure,
    setFiles,
    reload: () => {
      report('')
      retry((n) => n + 1)
    },
    /** Gives up what was typed here for what the other tab saved. */
    async takeLatest() {
      pending.current = undefined
      take(await client.request<Draft>(`/mail/drafts/${id.current}?quote=false`))
    },
    id: () => id.current,
    etag: () => etag.current,
    /** Sent or thrown away: nothing here has to be saved any more. */
    finish(done = true) {
      finished.current = done
    },
    touched: () => edits.current > 0 || !!id.current,
  }
}
