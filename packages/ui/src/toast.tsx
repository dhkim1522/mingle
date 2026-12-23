import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react'

export type ToastTone = 'info' | 'success' | 'warning' | 'danger'
export type ToastAction = { label: string; onClick: () => void }
export type ToastOptions = {
  /** A second sentence that needs more reading time. */
  description?: string
  action?: ToastAction
  /** Stays until its button or close is pressed, like a failure. */
  keep?: boolean
}
/** `shownAt` changes when the same result comes again; the id, and so the focus, stays. */
type Entry = ToastOptions & { id: number; shownAt: number; tone: ToastTone; text: string }

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleX }
export function Toast({
  tone = 'success',
  children,
  action,
  onClose,
}: {
  tone?: ToastTone
  children: ReactNode
  action?: ToastAction
  onClose: () => void
}) {
  const Icon = icons[tone]
  return (
    <div className="mg-toast" data-tone={tone} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon size={18} aria-hidden />
      <span>{children}</span>
      {action && (
        <button type="button" className="mg-toast-action" onClick={action.onClick}>
          {action.label}
        </button>
      )}
      <button type="button" className="mg-toast-close" aria-label="알림 닫기" onClick={onClose}>
        <X size={16} />
      </button>
    </div>
  )
}

const limit = 3
let entries: readonly Entry[] = []
let hosts = 0
let count = 0
const listeners = new Set<() => void>()
function update(next: readonly Entry[]) {
  entries = next
  for (const notify of listeners) notify()
}
const dismiss = (id: number) => update(entries.filter((item) => item.id !== id))
function show(tone: ToastTone, text: string, options: ToastOptions = {}) {
  // Without a signed-in screen there is nobody this result belongs to.
  if (!hosts || !text) return
  const entry = { ...options, tone, text, id: ++count, shownAt: count }
  const same = entries.findIndex(
    (item) => item.tone === tone && item.text === text && item.description === options.description,
  )
  if (same >= 0) return update(entries.with(same, { ...entry, id: entries[same].id }))
  const next = [...entries, entry]
  if (next.length > limit) {
    // A finished result gives way before a failure, but the newest one is always shown.
    const oldest = entries.findIndex((item) => duration(item))
    next.splice(oldest < 0 ? 0 : oldest, 1)
  }
  update(next)
}
/** Reports a finished action from anywhere. The tone alone decides the look and timing. */
export const toast = {
  info: (text: string, options?: ToastOptions) => show('info', text, options),
  success: (text: string, options?: ToastOptions) => show('success', text, options),
  warning: (text: string, options?: ToastOptions) => show('warning', text, options),
  error: (text: string, options?: ToastOptions) => show('danger', text, options),
}
function duration({ tone, action, description, keep }: Entry) {
  if (keep || tone === 'danger') return
  return tone === 'warning' || action || description ? 6000 : 3000
}

function TimedToast({ entry }: { entry: Entry }) {
  const [hovered, hover] = useState(false)
  const [focused, focus] = useState(false)
  const held = hovered || focused
  const time = duration(entry)
  useEffect(() => {
    if (held || !time) return
    const timer = window.setTimeout(() => dismiss(entry.id), time)
    return () => clearTimeout(timer)
  }, [held, time, entry.id, entry.shownAt])
  const { action } = entry
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 읽는 동안 시간만 멈추고 조작은 안쪽 버튼이 한다.
    <div
      className="mg-toast-slot"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') hover(true)
      }}
      onPointerLeave={() => hover(false)}
      onFocus={() => focus(true)}
      onBlur={() => focus(false)}
    >
      <Toast
        tone={entry.tone}
        onClose={() => dismiss(entry.id)}
        action={
          action && {
            label: action.label,
            onClick: () => {
              dismiss(entry.id)
              action.onClick()
            },
          }
        }
      >
        {/* A new node is read out again when the same result repeats. */}
        <span key={entry.shownAt}>
          {entry.text}
          {entry.description && ' ' + entry.description}
        </span>
      </Toast>
    </div>
  )
}

const visible = (element: Element) => {
  const { width, height } = element.getBoundingClientRect()
  return width > 0 && height > 0
}
const gap = 10
const reach = 160
/** Extra scroll room, in px, that the visible toasts currently ask for. */
export const toastSpace = () =>
  Number.parseFloat(document.documentElement.style.getPropertyValue('--toast-space')) || 0

/**
 * The one place toasts appear. Mount it inside the signed-in tree so leaving
 * the account or company also drops what was on screen.
 */
export function Toaster({
  above = '',
  area = 'main',
}: {
  /** Fixed controls near the bottom edge that a toast must never cover. */
  above?: string
  /** The work area a toast is centered on. */
  area?: string
}) {
  const list = useSyncExternalStore(
    useCallback((listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }, []),
    () => entries,
  )
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    hosts++
    return () => {
      hosts--
      if (!hosts) update([])
    }
  }, [])
  const place = useEffectEvent(() => {
    const box = host.current
    if (!box) return
    const root = document.documentElement
    const viewport = window.visualViewport
    const height = root.clientHeight
    const bottom = viewport ? Math.min(height, viewport.offsetTop + viewport.height) : height
    const dialog = [...document.querySelectorAll('.mg-modal')].findLast(visible)
    const main = dialog ? undefined : [...document.querySelectorAll(area)].findLast(visible)
    const bounds = main?.getBoundingClientRect() ?? { left: 0, right: root.clientWidth }
    // With its keyboard open, iOS measures elements from the part still on screen, but keeps
    // fixed ones on the full page. The region's own place gives the difference between the two.
    const placed = Number.parseFloat(getComputedStyle(box).bottom) || 0
    const shift = height - placed - box.getBoundingClientRect().bottom
    const scope = dialog ?? document
    const obstacles = above ? [...scope.querySelectorAll(above)].filter(visible) : []
    const top = obstacles
      .map((element) => {
        const { top, bottom, left, right } = element.getBoundingClientRect()
        return { top: top + shift, bottom: bottom + shift, left, right }
      })
      .filter(
        (rect) =>
          rect.right > bounds.left &&
          rect.left < bounds.right &&
          rect.top > height / 4 &&
          rect.top < bottom &&
          rect.bottom > bottom - reach,
      )
      .reduce((least, rect) => Math.min(least, rect.top), Infinity)
    const edge = root.clientWidth <= 700 ? 16 : 28
    const offset = Math.round(height - (top < Infinity ? top - gap : bottom - edge))
    const set = (element: HTMLElement, name: string, value: string) => {
      if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value)
    }
    set(box, '--toast-bottom', offset + 'px')
    set(box, '--toast-center', Math.round((bounds.left + bounds.right) / 2) + 'px')
    set(box, '--toast-width', Math.round(bounds.right - bounds.left - 32) + 'px')
    set(root, '--toast-space', box.offsetHeight + edge + gap + 'px')
    root.dataset.toast = ''
  })
  const shown = list.length > 0
  useLayoutEffect(() => {
    if (shown) place()
  }, [list, shown])
  useEffect(() => {
    if (!shown) return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => place())
    }
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, { childList: true, subtree: true, attributeFilter: ['class', 'style'] })
    const view = window.visualViewport
    window.addEventListener('resize', schedule)
    // Fixed controls inside a dialog move with its own scroll.
    window.addEventListener('scroll', schedule, true)
    view?.addEventListener('resize', schedule)
    view?.addEventListener('scroll', schedule)
    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
      view?.removeEventListener('resize', schedule)
      view?.removeEventListener('scroll', schedule)
      document.documentElement.style.removeProperty('--toast-space')
      delete document.documentElement.dataset.toast
    }
  }, [shown])
  // aria-live also keeps the region readable while a dialog hides the rest of the page.
  return (
    <div className="mg-toaster" aria-live="polite" ref={host}>
      {list.map((entry) => (
        <TimedToast key={entry.id} entry={entry} />
      ))}
    </div>
  )
}
