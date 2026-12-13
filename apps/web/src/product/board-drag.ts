import { type PointerEvent as PointerInput, useEffect, useRef, useState } from 'react'
import { columns, type Target } from './board-moves'
import type { Task } from './workspace-data'

// Ignore the source when computing the next neighbour. The top and bottom
// halves of the same card therefore yield different insertion positions.
function destination(board: HTMLElement, source: string, x: number, y: number): Target | undefined {
  const bounds = board.getBoundingClientRect()
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return
  for (const status of columns) {
    const column = board.querySelector<HTMLElement>(`[data-column="${status}"]`)
    if (!column) continue
    const rect = column.getBoundingClientRect()
    if (x < rect.left - 6 || x > rect.right + 6 || y < rect.top || y > rect.bottom) continue
    for (const card of column.querySelectorAll<HTMLElement>('[data-card]')) {
      if (card.dataset.card === source) continue
      const r = card.getBoundingClientRect()
      if (y < r.top + r.height / 2) return { status, beforeTaskId: card.dataset.card! }
    }
    return { status, beforeTaskId: null }
  }
}

export function useBoardDrag(onDrop: (item: Task, target: Target) => void) {
  const board = useRef<HTMLDivElement>(null)
  const stop = useRef<() => void>(undefined)
  const [drag, setDrag] = useState<{ source: string; target?: Target }>()
  useEffect(() => () => stop.current?.(), [])
  function start(event: PointerInput<HTMLFieldSetElement>, item: Task) {
    const root = board.current
    const node = event.target as Element
    if (!root || stop.current || !event.isPrimary || event.button !== 0 || node.closest('.mg-task-status'))
      return
    // On touch screens a swipe over the card scrolls the board. Only the grip moves a card.
    if (event.pointerType !== 'mouse' && !node.closest('[data-grip]')) return
    const card = event.currentTarget
    const { clientX: x, clientY: y, pointerId } = event
    const controller = new AbortController()
    const { signal } = controller
    let ghost: HTMLElement | undefined
    let frame = 0
    let left = x,
      top = y
    let last: Target | undefined
    function paint() {
      if (!ghost || !root) return
      ghost.style.transform = `translate3d(${left - x}px,${top - y}px,0) rotate(1.5deg)`
      const r = root.getBoundingClientRect()
      const step = (v: number, min: number, max: number) => (v < min + 36 ? -12 : v > max - 36 ? 12 : 0)
      const dx = step(left, r.left, r.right)
      const dy = step(top, r.top, r.bottom)
      if (dx || dy) root.scrollBy(dx, dy)
      const target = destination(root, item.id, left, top)
      if (last?.status !== target?.status || last?.beforeTaskId !== target?.beforeTaskId) {
        last = target
        setDrag({ source: item.id, target })
      }
      frame = requestAnimationFrame(paint)
    }
    function finish() {
      controller.abort()
      cancelAnimationFrame(frame)
      ghost?.remove()
      setDrag(undefined)
      stop.current = undefined
    }
    stop.current = finish
    document.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== pointerId) return
        left = e.clientX
        top = e.clientY
        if (!ghost) {
          if (Math.hypot(left - x, top - y) < 5) return
          const rect = card.getBoundingClientRect()
          ghost = document.createElement('div')
          ghost.className = 'msw-drag-preview'
          ghost.textContent = item.title
          Object.assign(ghost.style, {
            left: rect.left + 'px',
            top: Math.max(rect.top, y - 28) + 'px',
            width: rect.width + 'px',
          })
          document.body.append(ghost)
          root.setPointerCapture(pointerId)
          setDrag({ source: item.id })
          paint()
        }
        e.preventDefault()
      },
      { signal },
    )
    document.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== pointerId) return
        const target = ghost && destination(root, item.id, e.clientX, e.clientY)
        finish()
        if (target) onDrop(item, target)
      },
      { signal },
    )
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') finish()
      },
      { signal },
    )
    document.addEventListener('pointercancel', finish, { signal })
    root.addEventListener(
      'lostpointercapture',
      (e) => {
        if (e.target === root) finish()
      },
      { signal },
    )
    window.addEventListener('blur', finish, { signal })
  }
  return { board, drag, start }
}
