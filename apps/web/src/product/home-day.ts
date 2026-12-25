import type { Schema } from '@mingle/contracts'

type Schedule = Schema['Schedule']
type Day = { schedule: Schedule; now: string; since?: string; workdays?: number[] }
const minute = 60_000
const day = 24 * 60 * minute
const at = (date: string, time: string) => Date.parse(`${date}T${time}Z`)
const time = (value: number) => new Date(value).toISOString().slice(11, 16)
const span = (ms: number) => {
  const n = Math.floor(ms / minute)
  return [n >= 60 ? `${Math.floor(n / 60)}시간` : '', n % 60 || !n ? `${n % 60}분` : '']
    .filter(Boolean)
    .join(' ')
}

/** Whole days from one date to a later one. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / day)

/**
 * How far today's work has come. Every time is a wall time in the company zone ("2026-12-15T09:00").
 * `since` is the clock-in of the shift in progress.
 */
export function dayProgress({ schedule, now, since, workdays }: Day) {
  const { window, flexStartFrom, flexStartTo } = schedule
  const current = Date.parse(`${now}Z`)
  const pivot = since ?? now
  let from = at(pivot.slice(0, 10), window.start)
  let to = at(pivot.slice(0, 10), window.end)
  if (window.endsNextDay) {
    // After midnight a night shift still belongs to the day it started on.
    if (Date.parse(`${pivot}Z`) < to) from -= day
    else to += day
  }
  const workday = new Date(from).getUTCDay() || 7
  if (since && flexStartFrom) {
    // Flexible hours keep their length and move with the clock-in.
    const length = to - from
    from = Date.parse(`${since}Z`)
    to = from + length
  }
  const ends = { from: time(from), to: time(to) }
  if (since) {
    const done = Math.min(1, Math.max(0, (current - from) / (to - from)))
    const left = to - current
    return { ...ends, done, text: left >= 0 ? `퇴근까지 ${span(left)}` : `퇴근 시각 ${span(-left)} 지남` }
  }
  const text =
    workdays && !workdays.includes(workday)
      ? '근무일이 아니에요'
      : current >= to
        ? '근무 시간이 끝났어요'
        : flexStartFrom
          ? `출근 ${flexStartFrom} ~ ${flexStartTo}`
          : current <= from
            ? `시작까지 ${span(from - current)}`
            : `시작 시각 ${span(current - from)} 지남`
  return { ...ends, done: 0, text }
}
