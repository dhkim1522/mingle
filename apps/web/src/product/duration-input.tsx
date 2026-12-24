import { Input } from '@mingle/ui'
import { type ReactNode, useState } from 'react'
import type { FieldControl } from './field-errors'
import type { FieldRule } from './field-rules'

/** A length of leave as it is typed: working days, hours and, where the day needs them, minutes. */
export type Length = { days: string; hours: string; minutes: string }
export const noLength: Length = { days: '', hours: '', minutes: '' }

/** Whole minutes, undefined when nothing was typed and NaN when it is not a length. */
export function lengthMinutes(length: Length, dailyMinutes = 0) {
  const parts = [length.days, length.hours, length.minutes].map((part) => part.trim())
  if (!parts.some(Boolean)) return undefined
  if (parts.some((part) => part && !/^(\d+\.?\d*|\.\d+)$/.test(part))) return Number.NaN
  const [days, hours, minutes] = parts.map(Number)
  const total = Number((days * dailyMinutes + hours * 60 + minutes).toFixed(6))
  return Number.isSafeInteger(total) ? total : Number.NaN
}
export const lengthRule: FieldRule<never> = {
  parts: true,
  now: (value) =>
    value.split('\n').some((part) => !/^\d*\.?\d*$/.test(part.trim())) && '숫자로 입력해 주세요. 예) 4',
}

/** Working days and hours in saved minutes. Minutes stay apart when hours cannot show them exactly. */
function lengthOf(total: number | undefined, dailyMinutes: number | undefined, byMinute: boolean): Length {
  if (total === undefined || !Number.isFinite(total)) return noLength
  const days = dailyMinutes ? Math.floor(total / dailyMinutes) : 0
  const rest = total - days * (dailyMinutes ?? 0)
  return {
    days: String(days),
    hours: String(byMinute ? Math.floor(rest / 60) : rest / 60),
    minutes: byMinute ? String(rest % 60) : '',
  }
}

export function LengthInput({
  id,
  label,
  value,
  change,
  dailyMinutes,
  byMinute = !!dailyMinutes && dailyMinutes % 60 > 0,
  field,
  error,
}: {
  id: string
  label: string
  value: Length
  change: (value: Length) => void
  /** Length of a working day. Without it a day has no fixed length, so only hours are asked. */
  dailyMinutes?: number
  byMinute?: boolean
  field: FieldControl
  error: ReactNode
}) {
  const units: [keyof Length, string][] = [['hours', '시간']]
  if (dailyMinutes) units.unshift(['days', '일'])
  if (byMinute) units.push(['minutes', '분'])
  return (
    <label htmlFor={`${id}-${units[0][0]}`}>
      {label}
      <span className="mx-units">
        {units.map(([unit, name]) => (
          <span key={unit}>
            <Input
              {...field}
              id={`${id}-${unit}`}
              aria-label={`${label} ${name}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={value[unit]}
              onChange={(e) => change({ ...value, [unit]: e.target.value })}
            />
            <i>{name}</i>
          </span>
        ))}
      </span>
      {error}
    </label>
  )
}

/** The same input for a length kept as whole minutes. An empty one counts as `blank`. */
export function MinutesInput({
  minutes,
  change,
  blank = Number.NaN,
  ...props
}: Omit<Parameters<typeof LengthInput>[0], 'value' | 'change' | 'byMinute'> & {
  minutes?: number
  change: (minutes: number) => void
  blank?: number
}) {
  const { dailyMinutes } = props
  const [byMinute] = useState(
    () => (!!dailyMinutes && dailyMinutes % 60 > 0) || (Number.isFinite(minutes) && (minutes ?? 0) % 30 > 0),
  )
  const [typed, setTyped] = useState(() => lengthOf(minutes, dailyMinutes, byMinute))
  // What was typed stays as it is until the length is changed from outside, such as by undoing the edit.
  const own = Object.is(lengthMinutes(typed, dailyMinutes) ?? blank, minutes ?? Number.NaN)
  return (
    <LengthInput
      {...props}
      byMinute={byMinute}
      value={own ? typed : lengthOf(minutes, dailyMinutes, byMinute)}
      change={(value) => {
        setTyped(value)
        change(lengthMinutes(value, dailyMinutes) ?? blank)
      }}
    />
  )
}
