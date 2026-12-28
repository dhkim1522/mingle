import type { Schema } from '@mingle/contracts'
import { Input } from '@mingle/ui'
import { useState } from 'react'
import type { useFieldErrors } from './field-errors'
import { workTimes } from './shift-times'
import { instant, wallClock } from './workspace-data'

type Fields = ReturnType<typeof useFieldErrors<'start' | 'end' | 'reason'>>
type Known = {
  /** Recorded times. An untouched one keeps its seconds. */
  startsAt?: string | null
  endsAt?: string | null
}

export const reviewedBy = ({ role, name }: Schema['ShiftReviewer']) =>
  role === 'lead' ? `${name ? `${name} ` : ''}조직장이` : role === 'hr' ? '인사 담당자가' : '최고관리자가'

/** Clock-in and clock-out of one work day. Only the times are typed; the day follows from them. */
export function useWorkTimes({
  fields,
  zone,
  day,
  nightEnd,
  startsAt,
  endsAt,
  ask = 'both',
  labels = { start: '출근 시각', end: '퇴근 시각' },
}: {
  fields: Fields
  zone: string
  day: string
  nightEnd?: string
  ask?: 'both' | 'start' | 'end'
  labels?: { start: string; end: string }
} & Known) {
  const known = (at?: string | null) => (at ? wallClock(at, zone) : '')
  const [typed, type] = useState({ start: known(startsAt).slice(11), end: known(endsAt).slice(11) })
  const moment = (wall: string, at?: string | null) =>
    at && wall === known(at) ? at : wall ? instant(wall, zone) : undefined
  const resolve = (start: string, end: string) => {
    const wall = workTimes(day, start, end, nightEnd)
    return { start: moment(wall.start, startsAt), end: moment(wall.end, endsAt), nextDay: wall.nextDay }
  }
  const { nextDay } = resolve(typed.start, ask === 'start' ? '' : typed.end)
  const time = (key: 'start' | 'end', label: string) => (
    <label htmlFor={`staff-${key}`}>
      {label}
      {key === 'end' && nextDay && ' · 다음 날'}
      <Input
        type="time"
        id={`staff-${key}`}
        name={key}
        value={typed[key]}
        onChange={(event) => type({ ...typed, [key]: event.target.value })}
        {...fields.field(
          key,
          key === 'end'
            ? {
                with: ['start'],
                late: (value, other) => {
                  const { start, end } = resolve(ask === 'end' ? typed.start : other('start'), value)
                  if (!start || !end) return false
                  if (Date.parse(start) >= Date.parse(end))
                    return '퇴근 시각은 출근 시각보다 늦게 입력해 주세요.'
                  return Date.parse(end) > Date.now() && '퇴근 시각은 지금보다 이른 시각으로 입력해 주세요.'
                },
              }
            : {
                late: (value) =>
                  Date.parse(resolve(value, '').start ?? '') > Date.now() &&
                  '지금보다 이른 시각으로 입력해 주세요.',
              },
        )}
      />
      {fields.message(key)}
    </label>
  )
  return {
    ...resolve(typed.start, typed.end),
    start: resolve(typed.start, '').start,
    /** What to report as missing when saving. */
    empty: {
      start: ask !== 'end' && !typed.start && '출근 시각을 입력해 주세요.',
      end: ask !== 'start' && !typed.end && '퇴근 시각을 입력해 주세요.',
    },
    inputs:
      ask === 'both' ? (
        <div className="staff-pair staff-times">
          {time('start', labels.start)}
          {time('end', labels.end)}
        </div>
      ) : (
        time(ask, labels[ask])
      ),
  }
}
