import { Input } from '@mingle/ui'
import type { ReactNode } from 'react'
import type { FieldControl } from './field-errors'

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

export function LengthInput({
  id,
  label,
  value,
  change,
  dailyMinutes,
  field,
  error,
}: {
  id: string
  label: string
  value: Length
  change: (value: Length) => void
  /** Length of a working day. Without it a day has no fixed length, so only hours are asked. */
  dailyMinutes?: number
  field: FieldControl
  error: ReactNode
}) {
  const units: [keyof Length, string][] = [['hours', '시간']]
  if (dailyMinutes) units.unshift(['days', '일'])
  if (dailyMinutes && dailyMinutes % 60) units.push(['minutes', '분'])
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
