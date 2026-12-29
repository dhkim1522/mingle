import { Input, TimeInput } from '@mingle/ui'
import { type ReactNode, useRef, useState } from 'react'
import type { FieldControl } from './field-errors'
import type { FieldRule } from './field-rules'
import './when-field.css'

/** "2026-12-29T09:00". While it is being filled in, the day or the time may still be missing. */
const partsOf = (value = '') => {
  const [date = '', time = ''] = value.split('T')
  return { date, time }
}
export const wholeWhen = (value: string) => {
  const { date, time } = partsOf(value)
  return !!date && !!time
}
const joined = (date: string, time: string) => (date || time ? `${date}T${time}` : '')
/** What a rule with `parts` gets, as one value. Empty until both the day and the time are there. */
const typed = (value: string) => {
  const [date, time] = value.split('\n')
  return date && time ? `${date}T${time}` : ''
}

/** A field of a day and a time. The rule sees one value and only when it is complete. */
export const whenRule = <K extends string>({ late, ...rule }: FieldRule<K> = {}): FieldRule<K> => ({
  ...rule,
  parts: true,
  late: (value, other) => {
    const at = typed(value)
    return !!at && late?.(at, (key) => typed(other(key)))
  },
})

type Side = {
  label: ReactNode
  /** What the inputs are called: "시작" gives "시작 날짜" and "시작 시간". */
  title: string
  /** The value goes into the form under this name once it is complete. Its day alone is `${name}Date`. */
  name?: string
  value?: string
  mark?: FieldControl
  /** The inputs of the field that hold a time that cannot be read. */
  misread?: number[]
  message?: ReactNode
}

/** Which inputs the error is about: an unreadable time, else what is missing, else all of them. */
function blamed({ mark, misread }: Side, values: string[]) {
  if (!mark?.['aria-invalid']) return values.map(() => false)
  if (misread?.length) return values.map((_, place) => misread.includes(place))
  return values.map((value) => !value || values.every(Boolean))
}

function WhenField({
  side,
  value,
  wrong,
  min,
  required,
  onChange,
}: {
  side: Side
  value: string
  wrong: boolean[]
  min?: string
  required?: boolean
  onChange: (value: string) => void
}) {
  const { date, time } = partsOf(value)
  const { 'aria-describedby': reason, ...mark } = side.mark ?? {}
  const control = (place: number) => ({
    ...mark,
    'aria-invalid': wrong[place] || undefined,
    'aria-describedby': wrong[place] ? reason : undefined,
    'aria-required': required,
  })
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box and legend layout
    <div className="when-field" role="group" aria-label={side.title}>
      <span className="when-label" aria-hidden>
        {side.label}
      </span>
      <div className="when-inputs">
        <Input
          type="date"
          aria-label={`${side.title} 날짜`}
          name={side.name && `${side.name}Date`}
          value={date}
          min={min}
          {...control(0)}
          onChange={(event) => onChange(joined(event.target.value, time))}
        />
        <TimeInput
          aria-label={`${side.title} 시간`}
          placeholder="시간 선택"
          value={time}
          {...control(1)}
          onChange={(next) => onChange(joined(date, next))}
        />
      </div>
      {side.name && <input type="hidden" name={side.name} value={wholeWhen(value) ? value : ''} />}
      {side.message}
    </div>
  )
}

const wall = (value: string) => Date.parse(`${value}Z`)

/**
 * A start and an end, each a day and a time. Beside each other where they fit, one under the other on a
 * phone. Without `onChange` it keeps the values itself and the form reads them by name.
 */
export function WhenPair({
  from,
  to,
  onChange,
  ordered,
  required,
  onEndMoved,
}: {
  from: Side
  to: Side
  onChange?: (from: string, to: string) => void
  /** The calendar of the end starts at the first day. */
  ordered?: boolean
  required?: boolean
  /** Given when a new start takes the end along, so the period keeps its length. Called when it did. */
  onEndMoved?: () => void
}) {
  const [own, setOwn] = useState({ start: from.value ?? '', end: to.value ?? '' })
  const { start, end } = onChange ? { start: from.value ?? '', end: to.value ?? '' } : own
  /** The last complete start. A date being typed over is empty on the way. */
  const begun = useRef(start)
  function put(nextStart: string, nextEnd: string) {
    setOwn({ start: nextStart, end: nextEnd })
    onChange?.(nextStart, nextEnd)
  }
  function begin(next: string) {
    let moved = end
    if (onEndMoved && wholeWhen(next)) {
      const length = wholeWhen(end) && wholeWhen(begun.current) ? wall(end) - wall(begun.current) : 0
      const at = length > 0 ? new Date(wall(next) + length).toISOString() : ''
      // A year of more than four digits is still being typed.
      if (!at || /^\d{4}-/.test(at)) begun.current = next
      if (/^\d{4}-/.test(at)) {
        moved = at.slice(0, 16)
        onEndMoved()
      }
    }
    put(next, moved)
  }
  const [a, b] = [partsOf(start), partsOf(end)]
  const shared = !!from.mark && from.mark['data-field'] === to.mark?.['data-field']
  const all = shared ? blamed(from, [a.date, a.time, b.date, b.time]) : []
  return (
    <div className="when-pair">
      <WhenField
        side={from}
        value={start}
        wrong={shared ? all.slice(0, 2) : blamed(from, [a.date, a.time])}
        required={required}
        onChange={begin}
      />
      <WhenField
        side={to}
        value={end}
        wrong={shared ? all.slice(2) : blamed(to, [b.date, b.time])}
        min={ordered ? a.date || undefined : undefined}
        required={required}
        onChange={(next) => put(start, next)}
      />
    </div>
  )
}
