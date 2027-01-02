import type { Schema } from '@mingle/contracts'

type Schedule = Schema['Schedule']
type Day = {
  schedule: Schedule
  now: string
  /** The shift in progress: its clock-in, and its planned hours as the server counts them. */
  active?: { since: string; from: string; to: string }
  workdays?: number[]
  daysOff?: string[]
}
const minute = 60_000
const day = 24 * 60 * minute
const at = (date: string, time: string) => Date.parse(`${date}T${time}Z`)
const time = (value: number) => new Date(value).toISOString().slice(11, 16)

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
 * The bar of today's work. Every time is a wall time in the company zone ("2026-12-15T09:00"). Hours set
 * beforehand show their start and end. Flexible hours and a day off have none, so only the clock-in shows.
 */
export function dayProgress({ schedule, now, active, workdays, daysOff }: Day) {
  const current = Date.parse(`${now}Z`)
  const { from, to } = active
    ? { from: Date.parse(`${active.from}Z`), to: Date.parse(`${active.to}Z`) }
    : hoursAt(schedule, now)
  const off =
    (!!workdays && !workdays.includes(new Date(from).getUTCDay() || 7)) ||
    !!daysOff?.includes(new Date(from).toISOString().slice(0, 10))
  const set = !off && schedule.mode !== 'flexible'
  // Work on a day off fills the bar over as long as a usual day.
  const since = active && off ? Date.parse(`${active.since}Z`) : from
  return {
    from: set || active ? time(since) : '',
    to: set ? time(to) : '',
    done: active ? Math.min(1, Math.max(0, (current - since) / (to - from))) : 0,
  }
}
