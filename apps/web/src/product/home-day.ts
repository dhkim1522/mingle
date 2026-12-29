import type { Schema } from '@mingle/contracts'

type Schedule = Schema['Schedule']
type Day = {
  schedule: Schedule
  now: string
  planned?: { from: string; to: string }
  workdays?: number[]
  daysOff?: string[]
  onLeave?: boolean
  /** Afternoon leave ended the hours before the schedule does. */
  over?: boolean
}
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

/** The scheduled hours a moment belongs to. */
function hoursAt({ window }: Schedule, moment: string) {
  let from = at(moment.slice(0, 10), window.start)
  let to = at(moment.slice(0, 10), window.end)
  if (window.endsNextDay) {
    // After midnight a night shift still belongs to the day it started on.
    if (Date.parse(`${moment}Z`) < to) from -= day
    else to += day
  }
  return { from, to }
}

/**
 * How far today's work has come. Every time is a wall time in the company zone ("2026-12-15T09:00").
 * `planned` is when the shift in progress starts and ends, as the server counts it.
 */
export function dayProgress({ schedule, now, planned, workdays, daysOff, onLeave, over }: Day) {
  const { flexStartFrom, flexStartTo } = schedule
  const current = Date.parse(`${now}Z`)
  const { from, to } = planned
    ? { from: Date.parse(`${planned.from}Z`), to: Date.parse(`${planned.to}Z`) }
    : hoursAt(schedule, now)
  const workday = new Date(from).getUTCDay() || 7
  const closed = daysOff?.includes(new Date(from).toISOString().slice(0, 10))
  const ends = { from: time(from), to: time(to) }
  if (planned) {
    const done = Math.min(1, Math.max(0, (current - from) / (to - from)))
    const left = to - current
    return { ...ends, done, text: left >= 0 ? `퇴근까지 ${span(left)}` : `퇴근 시각 ${span(-left)} 지남` }
  }
  const text = onLeave
    ? '오늘은 휴가예요'
    : closed || (workdays && !workdays.includes(workday))
      ? '근무일이 아니에요'
      : over || current >= to
        ? '근무 시간이 끝났어요'
        : flexStartFrom
          ? `출근 ${flexStartFrom} ~ ${flexStartTo}`
          : current <= from
            ? `시작까지 ${span(from - current)}`
            : `시작 시각 ${span(current - from)} 지남`
  return { ...ends, done: 0, text }
}

/** A finished day: its own times, and the time worked without the breaks. Unknown hours leave the time out. */
export function dayWorked({ schedule, since, until }: { schedule?: Schedule; since: string; until: string }) {
  const start = Date.parse(`${since}Z`)
  const finish = Date.parse(`${until}Z`)
  const ends = { from: time(start), to: time(finish), done: 1 }
  if (!schedule) return { ...ends, text: '' }
  const date = new Date(hoursAt(schedule, since).from).toISOString().slice(0, 10)
  let worked = finish - start
  for (const pause of schedule.breaks) {
    const from = at(date, pause.start) + (pause.start < schedule.window.start ? day : 0)
    let to = at(date, pause.end)
    if (to <= from) to += day
    worked -= Math.max(0, Math.min(to, finish) - Math.max(from, start))
  }
  return { ...ends, text: `${span(worked)} 근무` }
}
