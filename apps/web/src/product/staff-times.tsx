import type { Schema } from '@mingle/contracts'
import { TimeInput } from '@mingle/ui'
import { useState } from 'react'
import type { useFieldErrors } from './field-errors'
import { workTimes } from './shift-times'
import { dayAt, dayLabel, instant, wallClock } from './workspace-data'

type Fields = ReturnType<typeof useFieldErrors<'start' | 'end' | 'reason'>>
type Known = {
  /** Times to start from. An untouched one keeps its seconds. */
  startsAt?: string | null
  endsAt?: string | null
  /** The clock-in on record, if there is one, and the hours planned for its day. */
  recordedAt?: string | null
  planned?: { start?: string; end?: string }
}

export const reviewerName = ({ role, name }: Schema['ShiftReviewer']) =>
  role === 'lead' ? `${name ? `${name} ` : ''}조직장` : role === 'hr' ? '인사 담당자' : '최고관리자'
export const reviewedBy = (reviewer: Schema['ShiftReviewer']) =>
  reviewerName(reviewer) + (reviewer.role === 'lead' ? '이' : '가')

/** Clock-in and clock-out of one work day. Only the times are typed; the day follows from them. */
export function useWorkTimes({
  fields,
  zone,
  day,
  startsAt,
  endsAt,
  recordedAt,
  planned,
  ask = 'both',
  labels = { start: '출근 시각', end: '퇴근 시각' },
}: {
  fields: Fields
  zone: string
  day: string
  ask?: 'both' | 'start' | 'end'
  labels?: { start: string; end: string }
} & Known) {
  const known = (at?: string | null) => (at ? wallClock(at, zone) : '')
  const [typed, type] = useState({ start: known(startsAt).slice(11), end: known(endsAt).slice(11) })
  const moment = (wall: string, at?: string | null) =>
    at && wall === known(at) ? at : wall ? instant(wall, zone) : undefined
  const resolve = (start: string, end: string) => {
    const wall = workTimes(day, start, end, {
      recorded: known(recordedAt) || undefined,
      planned:
        planned?.start && planned.end ? { start: known(planned.start), end: known(planned.end) } : undefined,
    })
    return { start: moment(wall.start, startsAt), end: moment(wall.end, endsAt), wall }
  }
  const { wall: shown } = resolve(typed.start, ask === 'start' ? '' : typed.end)
  // Only a time that falls on another day than the one on screen says which.
  const other = (key: 'start' | 'end') => {
    const date = shown[key].slice(0, 10)
    if (!date || date === day) return ''
    return ` · ${date === dayAt(day, 1) ? '다음 날' : dayLabel(date)}`
  }
  const time = (key: 'start' | 'end', label: string) => (
    <label htmlFor={`staff-${key}`}>
      {label}
      {other(key)}
      <TimeInput
        id={`staff-${key}`}
        name={key}
        value={typed[key]}
        onChange={(value) => type((now) => ({ ...now, [key]: value }))}
        {...fields.field(
          key,
          key === 'end'
            ? {
                with: ['start'],
                late: (value, field) => {
                  const { start, end } = resolve(ask === 'end' ? typed.start : field('start'), value)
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
    start: resolve(typed.start, '').start,
    end: resolve(typed.start, typed.end).end,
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
