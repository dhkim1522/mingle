import { Button, EmptyState } from '@mingle/ui'
import { type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { List, Search } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { isTransient } from './api'
import { errorMessage, Loading, StatusBadge } from './controls'
import { ListEnd } from './list-end'
import { MemberAvatar } from './photos'
import { dayLabel, type Directory, memberLabel, type Task, wallClock } from './workspace-data'
import './workspace-task-list.css'

type Page = { items: Task[]; nextCursor: string | null }
type Read = { path: string; items: Task[]; cursor: string | null; error?: string; more?: 'busy' | 'failed' }

/**
 * As many pages as were on screen are read again after a change, so the place in the list is kept. Only one of
 * the two runs at a time: a change drops the next page under way, and that page is asked for again after it.
 */
function useTaskPages({ client }: Directory, path: string, revision: number) {
  const [read, set] = useState<Read>()
  const [retry, setRetry] = useState(0)
  const shown = read?.path === path ? read : undefined
  const length = useRef(0)
  const round = useRef(0)
  const refreshing = useRef(false)
  useEffect(() => {
    length.current = shown?.items.length ?? 0
  }, [shown])
  const page = useCallback(
    (cursor: string | null, signal?: AbortSignal) =>
      client.request<Page>(path + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''), { signal }),
    [client, path],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change elsewhere and a retry read it again.
  useEffect(() => {
    const stop = new AbortController()
    const now = ++round.current
    const wanted = length.current
    let again: number | undefined
    refreshing.current = true
    void (async () => {
      try {
        const items: Task[] = []
        let cursor: string | null = null
        do {
          const next: Page = await page(cursor, stop.signal)
          items.push(...next.items)
          cursor = next.nextCursor
        } while (cursor && items.length < wanted)
        if (round.current !== now) return
        refreshing.current = false
        set({ path, items, cursor })
      } catch (e) {
        if (stop.signal.aborted || round.current !== now) return
        refreshing.current = false
        // What is on screen stays through a failure that passes by itself, and is read again soon.
        const passing = isTransient(e)
        if (passing) again = window.setTimeout(() => setRetry((n) => n + 1), 15_000)
        set((old) =>
          old?.path === path && old.items.length && passing
            ? { ...old, more: undefined }
            : { path, items: [], cursor: null, error: errorMessage(e) },
        )
      }
    })()
    return () => {
      stop.abort()
      window.clearTimeout(again)
    }
  }, [page, path, revision, retry])
  async function more() {
    if (!shown?.cursor || shown.more === 'busy') return
    const now = round.current
    const put = (next: Partial<Read>) =>
      set((old) => (old?.path === path && round.current === now ? { ...old, ...next } : old))
    put({ more: 'busy' })
    // The end of the list asks once more when the reading again is over.
    if (refreshing.current) return
    try {
      const after = shown.cursor
      const next = await page(after)
      // Only behind the rows it was asked for with.
      set((old) =>
        old?.path === path && round.current === now && old.cursor === after
          ? { path, items: [...old.items, ...next.items], cursor: next.nextCursor }
          : old,
      )
    } catch {
      put({ more: 'failed' })
    }
  }
  return { shown, more, reload: () => setRetry((n) => n + 1) }
}

export function TaskList({
  directory,
  teamId,
  revision,
  filters,
  filtered,
  empty,
  edit,
}: {
  directory: Directory
  teamId: string
  revision: number
  filters: { status: TaskStatus | ''; q: string; projectId: string; assigneeId: string }
  filtered: boolean
  /** Shown when the filters match nothing. */
  empty: ReactNode
  edit: (task: Task) => void
}) {
  const params = new URLSearchParams({ view: 'list', limit: '100' })
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  const { shown, more, reload } = useTaskPages(directory, `/teams/${teamId}/tasks?${params}`, revision)
  if (!shown || shown.error)
    return (
      <div className="msw-intro msw-panel-empty">
        <Loading error={shown?.error} reload={reload} />
      </div>
    )
  if (!shown.items.length)
    return (
      <div className="msw-intro msw-panel-empty">
        {filtered ? (
          <EmptyState icon={Search} title="검색 결과가 없어요">
            {empty}
          </EmptyState>
        ) : (
          <EmptyState icon={List} title="업무가 없어요" />
        )}
      </div>
    )
  const { timeZone } = directory.session
  return (
    <div className="msw-scroll msw-tasks">
      <div className="msw-task-row msw-task-names" aria-hidden>
        {['업무', '담당자', '상태', '마감일', '완료일'].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <ul aria-label="업무 목록">
        {shown.items.map((task) => {
          const assignee = task.assigneeId && memberLabel(directory, task.assigneeId)
          const day = (name: string, date?: string | null) => (
            <span className="msw-task-day" data-day={name}>
              {date && (
                <>
                  <span className="msw-sr">{name} </span>
                  <time dateTime={date}>{dayLabel(date, true)}</time>
                </>
              )}
            </span>
          )
          return (
            <li key={task.id} className="msw-task-row" data-done={task.status === 'done' || undefined}>
              <Button variant="ghost" className="msw-task-open" onClick={() => edit(task)}>
                {task.title}
              </Button>
              <span className="msw-task-who">
                {task.assigneeId && assignee && (
                  <>
                    <MemberAvatar memberId={task.assigneeId} name={assignee} size={30} />
                    <span>{assignee}</span>
                  </>
                )}
              </span>
              <span className="msw-task-state">
                <StatusBadge name={taskLabels[task.status]} />
              </span>
              {day('마감일', task.dueOn)}
              {day('완료일', task.doneAt && wallClock(task.doneAt, timeZone).slice(0, 10))}
            </li>
          )
        })}
      </ul>
      {shown.cursor && (
        <ListEnd
          cursor={shown.cursor}
          busy={shown.more === 'busy'}
          error={shown.more === 'failed'}
          load={() => void more()}
        />
      )}
    </div>
  )
}
