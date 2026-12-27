import { useEffect, useRef, useState } from 'react'
import { type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { ApiError } from './api'
import { canEdit, type Directory, type Task } from './workspace-data'

export const columns = Object.keys(taskLabels) as TaskStatus[]
export type Target = { status: TaskStatus; beforeTaskId: string | null }
type Move = { item: Task; target: Target; saved?: Task }

const attempts = 3

// A move changes the column and order only, so it goes on top of whatever others
// saved meanwhile. When the card it was dropped above has left the column, it goes
// to the bottom. Anything else, or losing every try, is for the caller to report.
async function save({ client }: Directory, id: string, target: Target, etag: string) {
  const path = `/tasks/${id}`
  let body = target
  let stale = 0
  for (;;) {
    try {
      return await client.request<Task>(path, { method: 'PATCH', body, etag })
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0
      if (status === 412 && ++stale < attempts) etag = (await client.request<Task>(path)).etag
      else if (status === 422 && body.beforeTaskId) body = { ...body, beforeTaskId: null }
      else throw e
    }
  }
}

// A socket notification and the PATCH response can arrive in either order.
// Keep the drop visible until a list at least as recent as its receipt arrives.
function preview(rows: Task[], changes: Move[]) {
  if (!changes.length) return rows
  const next = [...rows]
  for (const { item, target, saved } of changes) {
    const i = next.findIndex((t) => t.id === item.id)
    if (i < 0 || (saved && next[i].version >= saved.version)) continue
    const [old] = next.splice(i, 1)
    const anchor = next.findIndex((t) => t.id === target.beforeTaskId && t.status === target.status)
    next.splice(anchor < 0 ? next.length : anchor, 0, saved ?? { ...old, status: target.status })
  }
  return next
}

export function useBoardMoves(
  directory: Directory,
  rows: Task[] | undefined,
  refresh: (type: string) => void,
) {
  const [changes, setChanges] = useState<Move[]>([])
  const [problem, report] = useState('')
  const [announcement, announce] = useState('')
  const queue = useRef<Move[]>([])
  const busy = useRef(false)
  useEffect(() => {
    if (!rows) return
    setChanges((list) =>
      list.length
        ? list.filter((m) => !m.saved || rows.some((t) => t.id === m.item.id && t.version < m.saved!.version))
        : list,
    )
  }, [rows])

  // Persist in gesture order. In particular a second move can refer to the
  // first move's new rank or require its returned version.
  async function flush() {
    if (busy.current) return
    busy.current = true
    const versions = new Map<string, Task>()
    try {
      while (queue.current.length) {
        const op = queue.current[0]
        const { item, target } = op
        const previous = versions.get(item.id)
        const etag = previous && previous.version > item.version ? previous.etag : item.etag
        try {
          const saved = await save(directory, item.id, target, etag)
          versions.set(item.id, saved)
          setChanges((list) => list.map((m) => (m === op ? { ...m, saved } : m)))
          queue.current.shift()
          announce(`${saved.title} · ${taskLabels[saved.status]}에 저장됨`)
        } catch (e) {
          queue.current = queue.current.filter((m) => m.item.id !== item.id)
          setChanges((list) => list.filter((m) => m.item.id !== item.id || m.saved))
          report(
            e instanceof ApiError && e.status === 412
              ? '다른 사람이 이 업무를 수정했어요. 최신 내용을 확인하고 다시 옮겨 주세요.'
              : e instanceof ApiError && e.status === 403
                ? '업무를 옮길 권한이 없어요.'
                : '이동 결과를 확인할 수 없어요. 새로고침 후 위치를 확인해 주세요.',
          )
        }
      }
    } finally {
      busy.current = false
      refresh('task.changed')
    }
  }
  function move(item: Task, target: Target) {
    if (!canEdit(directory, item) || item.id === target.beforeTaskId) return
    const op = { item, target }
    report('')
    queue.current.push(op)
    setChanges((list) => [...list, op])
    void flush()
  }
  return {
    rows: rows && preview(rows, changes),
    move,
    problem,
    report,
    announcement,
    pending: new Set(changes.filter((m) => !m.saved).map((m) => m.item.id)),
  }
}
