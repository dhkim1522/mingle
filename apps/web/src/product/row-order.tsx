import { Button } from '@mingle/ui'
import { GripVertical } from 'lucide-react'
import { type PointerEvent as PointerInput, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import './row-order.css'

function scroller(node: HTMLElement) {
  let parent = node.parentElement
  while (parent) {
    if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY))
      return parent
    parent = parent.parentElement
  }
  return document.scrollingElement ?? document.documentElement
}

// A heading between two rows has no data-row and is stepped over.
function beside(row: Element | null | undefined, by: -1 | 1) {
  let next = row
  do next = by < 0 ? next?.previousElementSibling : next?.nextElementSibling
  while (next && !next.hasAttribute('data-row'))
  return next
}

/**
 * Puts the rows of one list in order by dragging a grip, or with the arrow keys while it has focus.
 * The caller keeps the order: move swaps a row with its neighbour and returns false at either end,
 * place says where a row is now, and snapshot returns how to undo a drag that is cancelled.
 */
export function useRowOrder({
  busy,
  move,
  place,
  snapshot,
}: {
  busy: boolean
  move: (id: string, by: -1 | 1) => boolean
  place: (id: string) => string
  snapshot: () => () => void
}) {
  const [held, hold] = useState<string>()
  const [said, say] = useState('')
  const root = useRef<HTMLUListElement>(null)
  const refocus = useRef<string>(undefined)
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  const row = (id: string) => root.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)
  // Moving a row in the page drops its focus. Give it back to the same grip.
  useLayoutEffect(() => {
    if (!refocus.current) return
    row(refocus.current)?.querySelector<HTMLElement>('.ma-order-grip')?.focus()
    refocus.current = undefined
  })
  function step(id: string, by: -1 | 1) {
    if (busy || !move(id, by)) return
    refocus.current = id
    say(place(id))
  }
  function start(event: PointerInput<HTMLElement>, id: string) {
    if (busy || stop.current || !event.isPrimary || event.button !== 0 || !root.current) return
    const { pointerId } = event
    const from = place(id)
    const restore = snapshot()
    const area = scroller(root.current)
    const controller = new AbortController()
    const { signal } = controller
    let y = event.clientY
    let rest = y
    let frame = 0
    // The row moves as soon as the pointer passes the middle of its neighbour.
    function follow() {
      for (;;) {
        const node = row(id)
        const middle = (peer?: Element | null) => {
          const rect = peer?.getBoundingClientRect()
          return rect && rect.top + rect.height / 2
        }
        const above = middle(beside(node, -1))
        const below = middle(beside(node, 1))
        const by = above !== undefined && y < above ? -1 : below !== undefined && y > below ? 1 : 0
        if (!by) return
        let done = false
        flushSync(() => {
          done = move(id, by)
        })
        if (!done) return
      }
    }
    // Holding still at the edge scrolls nothing, and the page stops where the row can go no further.
    function scroll() {
      const page = area === document.scrollingElement
      const rect = area.getBoundingClientRect()
      const top = page ? 0 : Math.max(0, rect.top)
      const bottom = page ? innerHeight : Math.min(innerHeight, rect.bottom)
      const edge = y < top + 48 ? -1 : y > bottom - 48 ? 1 : 0
      // The least far the pointer has been towards this edge.
      rest = !edge ? y : edge > 0 ? Math.min(rest, y) : Math.max(rest, y)
      const peers = row(id)?.parentElement
      if (peers && (y - rest) * edge >= 8) {
        // At the top level the buttons below the list come into view too.
        const end = peers === root.current ? peers.parentElement : peers
        const left =
          edge > 0
            ? (end ?? peers).getBoundingClientRect().bottom - bottom
            : top - peers.getBoundingClientRect().top
        const was = area.scrollTop
        if (left > 0) area.scrollBy(0, edge * Math.min(10, left))
        if (area.scrollTop !== was) follow()
      }
      frame = requestAnimationFrame(scroll)
    }
    function finish(cancel = false) {
      controller.abort()
      cancelAnimationFrame(frame)
      stop.current = undefined
      hold(undefined)
      if (cancel) restore()
    }
    const cancel = () => finish(true)
    function drop() {
      finish()
      if (place(id) !== from) say(place(id))
    }
    stop.current = () => finish()
    hold(id)
    frame = requestAnimationFrame(scroll)
    document.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== pointerId) return
        e.preventDefault()
        y = e.clientY
        follow()
      },
      { signal },
    )
    document.addEventListener('pointerup', (e) => e.pointerId === pointerId && drop(), { signal })
    document.addEventListener('pointercancel', (e) => e.pointerId === pointerId && cancel(), { signal })
    window.addEventListener('blur', cancel, { signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        cancel()
      },
      { signal, capture: true },
    )
  }
  return {
    say,
    /** Ends a drag where it is, before saving. */
    settle: () => stop.current?.(),
    list: { className: 'ma-order', ref: root, 'data-dragging': !!held || undefined },
    row: (id: string) => ({ 'data-row': id, 'data-held': held === id || undefined }),
    // No tooltip here: it would cover the names the row moves past.
    grip: (id: string, name: string) => (
      <Button
        variant="ghost"
        className="ma-order-grip"
        aria-label={name + ' 끌어서 옮기기'}
        aria-keyshortcuts="ArrowUp ArrowDown"
        onPointerDown={(event) => start(event, id)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          if (!stop.current) step(id, event.key === 'ArrowUp' ? -1 : 1)
        }}
      >
        <GripVertical size={17} aria-hidden />
      </Button>
    ),
    status: (
      <span className="msw-sr" role="status">
        {said}
      </span>
    ),
  }
}
