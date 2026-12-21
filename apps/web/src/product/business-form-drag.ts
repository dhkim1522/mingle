import { type PointerEvent as PointerInput, useEffect, useRef, useState } from 'react'
import type { FormKind } from './business-form-kinds'

/** A kind from the palette, or an item already in the form. */
export type DragSource = { kind: FormKind } | { id: string }
/** The item to insert before. Null means the end of the form. */
export type DropTarget = { before: string | null }

// Reads the cells in page order. Neighbours in one row compare by x, stacked ones by y.
function destination(root: HTMLElement, source: DragSource, x: number, y: number): DropTarget | undefined {
  const area = root.getBoundingClientRect()
  if (x < area.left || x > area.right || y < area.top || y > area.bottom) return
  for (const cell of root.querySelectorAll<HTMLElement>('[data-form-item]')) {
    const id = cell.dataset.formItem ?? ''
    if ('id' in source && source.id === id) continue
    const r = cell.getBoundingClientRect()
    const beside = cell.dataset.beside !== undefined
    if (y < r.top || (y <= r.bottom && (beside ? x < r.left + r.width / 2 : y < r.top + r.height / 2)))
      return { before: id }
  }
  return { before: null }
}

/** Pointer dragging for the form editor. Every move also has a button, so this is never the only way. */
export function useFormDrag(onDrop: (source: DragSource, target: DropTarget) => void) {
  const canvas = useRef<HTMLDivElement>(null)
  const stop = useRef<() => void>(undefined)
  const dragged = useRef(false)
  const [drag, setDrag] = useState<{ source: DragSource; target?: DropTarget }>()
  useEffect(() => () => stop.current?.(), [])
  function start(event: PointerInput<HTMLElement>, source: DragSource, label: string) {
    dragged.current = false
    const root = canvas.current
    if (!root || stop.current || !event.isPrimary || event.button !== 0) return
    const { clientX: x, clientY: y, pointerId } = event
    const { signal, abort } = (() => {
      const controller = new AbortController()
      return { signal: controller.signal, abort: () => controller.abort() }
    })()
    let ghost: HTMLElement | undefined
    let frame = 0
    let left = x
    let top = y
    let last: DropTarget | undefined
    function paint() {
      if (!ghost || !root) return
      ghost.style.transform = `translate3d(${left}px,${top}px,0)`
      const r = root.getBoundingClientRect()
      if (left >= r.left && left <= r.right)
        root.scrollBy(0, top < r.top + 36 ? -12 : top > r.bottom - 36 ? 12 : 0)
      const target = destination(root, source, left, top)
      if (last?.before !== target?.before || !last !== !target) {
        last = target
        setDrag({ source, target })
      }
      frame = requestAnimationFrame(paint)
    }
    function finish() {
      abort()
      cancelAnimationFrame(frame)
      ghost?.remove()
      setDrag(undefined)
      stop.current = undefined
      // The click that belongs to this drag comes right after it. Later ones count again.
      setTimeout(() => {
        dragged.current = false
      })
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
          dragged.current = true
          ghost = document.createElement('div')
          ghost.className = 'bfe-ghost'
          ghost.textContent = label
          ghost.setAttribute('aria-hidden', 'true')
          document.body.append(ghost)
          setDrag({ source })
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
        const target = ghost && destination(root, source, e.clientX, e.clientY)
        finish()
        if (target) onDrop(source, target)
      },
      { signal },
    )
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !ghost) return
        // Cancels the drag only. The editor stays open.
        e.preventDefault()
        e.stopPropagation()
        finish()
      },
      { signal, capture: true },
    )
    document.addEventListener('pointercancel', finish, { signal })
    window.addEventListener('blur', finish, { signal })
  }
  return {
    canvas,
    drag,
    start,
    /** True for the click that ends a drag, which must not also select or add. */
    justDragged: () => dragged.current,
  }
}
