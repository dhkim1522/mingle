import { Popover } from 'radix-ui'
import {
  type ComponentProps,
  type KeyboardEvent,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Input } from './primitives'
import { halfHours, nearestHalfHour, readTime, wholeTime } from './time'

type Props = Omit<ComponentProps<'input'>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  /** HH:mm, or empty. */
  value?: string
  defaultValue?: string
  /** Gets HH:mm, or an empty string while there is no time that can be read. */
  onChange?: (value: string, input: HTMLInputElement) => void
}

/** The time in a field, whichever kind of time field it is. Undefined when what was typed is not a time. */
export const timeIn = (input: HTMLInputElement) =>
  input.dataset.time === undefined ? input.value : readTime(input.value)

/**
 * A time of day. On a touch screen it is the picker of the device. Elsewhere the digits alone are enough,
 * and a press opens a list of half hours.
 */
export function TimeInput({ onChange, ...props }: Props) {
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)
  if (touch)
    return (
      <Input
        {...props}
        type="time"
        onChange={(event) => onChange?.(event.currentTarget.value, event.currentTarget)}
      />
    )
  return <TypedTime onChange={onChange} {...props} />
}

// A press starts here and ends with its release. Leaving a field in between must not move the page.
let pressing = false
if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', () => (pressing = true), true)
  for (const type of ['mouseup', 'keydown', 'dragend'])
    document.addEventListener(type, () => (pressing = false), true)
}
/**
 * Runs the job at once, or when the button now held down is released. The target of the click is settled by
 * then, and its handlers have not run yet: nothing slips from under the pointer and saving sees the new value.
 */
function afterPress(job: () => void) {
  if (!pressing) return job()
  const done = new AbortController()
  // A native list or a drag can swallow the release, so whatever comes next counts as well.
  for (const type of ['mouseup', 'dragend', 'keydown', 'mousedown', 'change', 'pointermove'])
    document.addEventListener(
      type,
      (event) => {
        if (event.type === 'pointermove' && (event as PointerEvent).buttons) return
        done.abort()
        job()
      },
      { capture: true, signal: done.signal },
    )
}

function TypedTime({ value, defaultValue, onChange, ref, className = '', ...props }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [first] = useState(value ?? defaultValue ?? '')
  // The value the form knows. What is being typed stays as it is until the form brings another one.
  const known = useRef(first)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(first)
  /** The row reached with the arrow keys. Enter takes only this one, never the row that is merely close. */
  const [active, setActive] = useState<number>()
  useImperativeHandle(ref, () => input.current as HTMLInputElement, [])
  useLayoutEffect(() => {
    if (value === undefined || value === known.current || !input.current) return
    known.current = value
    input.current.value = value
    setText(value)
  }, [value])

  function tell(next: string) {
    if (next === known.current || !input.current) return
    known.current = next
    onChange?.(next, input.current)
  }
  /** Writes into the field as typing would, so the form, its rules and its unsaved mark all notice. */
  function write(next: string) {
    const field = input.current
    if (!field || field.value === next) return
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, next)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  /** Puts what was typed into HH:mm. Text that is not a time stays, and the form gets an empty value. */
  function settle() {
    const time = readTime(input.current?.value ?? '')
    if (time !== undefined) write(time)
    tell(time ?? '')
    return time !== undefined
  }
  // The form may have been drawn again between the press and its release.
  const latest = useRef(settle)
  useLayoutEffect(() => {
    latest.current = settle
  })
  function show() {
    if (open || props.readOnly || props.disabled) return
    setText(input.current?.value ?? '')
    setActive(undefined)
    setOpen(true)
  }
  function pick(index: number) {
    write(halfHours[index])
    setOpen(false)
  }

  const time = readTime(text)
  const near = time ? nearestHalfHour(time) : undefined
  const shown = active ?? near
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || props.readOnly) return
    if (event.key === 'Enter') {
      if (open && active !== undefined) {
        event.preventDefault()
        pick(active)
        return
      }
      // With the list closed, or with something to correct, Enter goes on to submit the form.
      if (settle() && open) event.preventDefault()
      setOpen(false)
    } else if (event.key === 'Tab') setOpen(false)
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return show()
      const down = event.key === 'ArrowDown'
      setActive((at) => {
        if (at !== undefined) return Math.max(0, Math.min(47, at + (down ? 1 : -1)))
        if (!time || near === undefined) return nearestHalfHour('09:00')
        // From 20:10 the next row is 20:30 and the one before is 20:00.
        if (halfHours[near] !== time && halfHours[near] > time === down) return near
        return Math.max(0, Math.min(47, near + (down ? 1 : -1)))
      })
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <input
          autoComplete="off"
          spellCheck={false}
          {...props}
          ref={input}
          data-time=""
          type="text"
          inputMode="numeric"
          role="combobox"
          aria-autocomplete="none"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={open && active !== undefined ? `${id}-${active}` : undefined}
          className={'mg-field ' + className}
          defaultValue={first}
          onChange={(event) => {
            const typed = event.currentTarget.value
            setText(typed)
            setActive(undefined)
            const read = readTime(typed)
            if (read === '' || (read && wholeTime(typed))) tell(read)
          }}
          onMouseDown={(event) => {
            props.onMouseDown?.(event)
            if (open || props.readOnly || event.button) return
            // Otherwise Chrome drops the selection made on this press when the text was already selected.
            event.preventDefault()
            event.currentTarget.focus()
          }}
          onClick={(event) => {
            props.onClick?.(event)
            const field = event.currentTarget
            if (open) {
              // A second press on the arrow closes the list; one on the text places the caret.
              if (event.nativeEvent.offsetX > field.clientWidth - 32) setOpen(false)
              return
            }
            show()
            // The next digits replace the whole time.
            field.select()
          }}
          onKeyDown={(event) => {
            props.onKeyDown?.(event)
            onKeyDown(event)
          }}
          onBlurCapture={(event) => {
            // Another window took the focus: typing goes on when this one is back. The list closes by itself,
            // after a dialog around it has seen that the press outside was meant for the list.
            if (document.activeElement !== event.currentTarget) afterPress(() => latest.current())
            // The rules of the form look at the field after it was put in order.
            props.onBlurCapture?.(event)
          }}
        />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          id={`${id}-list`}
          role="listbox"
          aria-label="시각"
          className="mg-pick-menu mg-time-menu"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          // The field keeps the focus the whole time.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (event.target === input.current) event.preventDefault()
          }}
          // A dialog stops scrolling outside itself, and the list is outside it in the document.
          onWheel={(event) => event.stopPropagation()}
        >
          <HalfHours id={id} time={time} shown={shown} pick={pick} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function HalfHours({
  id,
  time,
  shown,
  pick,
}: {
  id: string
  time?: string
  shown?: number
  pick: (index: number) => void
}) {
  const start = useRef<HTMLButtonElement>(null)
  const opened = useRef(false)
  useLayoutEffect(() => {
    const box = start.current?.parentElement
    const row = box?.children[shown ?? nearestHalfHour('09:00')]
    if (!box || !(row instanceof HTMLElement)) return
    // Scrolls only the list, never the page or the dialog around the field.
    const top = row.offsetTop
    if (!opened.current) box.scrollTop = top - 2 * row.offsetHeight
    else if (shown !== undefined) {
      const bottom = top + row.offsetHeight
      if (top < box.scrollTop) box.scrollTop = top
      else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight
    }
    opened.current = true
  }, [shown])
  return halfHours.map((half, index) => (
    <button
      type="button"
      role="option"
      tabIndex={-1}
      key={half}
      ref={index ? undefined : start}
      id={`${id}-${index}`}
      aria-selected={half === time}
      data-near={index === shown || undefined}
      onClick={() => pick(index)}
    >
      {half}
    </button>
  ))
}
