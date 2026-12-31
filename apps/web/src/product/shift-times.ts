const hour = 3_600_000
const later = (at: string, days: number) =>
  new Date(Date.parse(at.slice(0, 10)) + days * 24 * hour).toISOString().slice(0, 10) + at.slice(10)
const time = (wall: string) => Date.parse(`${wall}Z`)
const apart = (a: string, b: string) => Math.abs(time(a) - time(b))

type Hours = { start: string; end: string }
type Known = {
  /** The clock-in on record. */
  recorded?: string
  /** The hours planned for the day of the record. */
  planned?: Hours
}

/** A record made after midnight belongs to the night shift that began the evening before. */
function plannedNear(planned: Hours, recorded?: string): Hours {
  const before = { start: later(planned.start, -1), end: later(planned.end, -1) }
  const night = planned.end.slice(0, 10) > planned.start.slice(0, 10)
  return night && recorded && apart(before.start, recorded) < apart(planned.start, recorded)
    ? before
    : planned
}

/**
 * The day of a typed clock-in. It is the day on screen unless the day before or after puts the time closer to
 * the planned hours or the record: 22:00 typed for a 00:30 record is the evening before. Six hours at most from
 * them, so a far-off time stays on its own day. Without a record only the planned night can move it.
 */
function startDay(day: string, start: string, { recorded, planned }: Known) {
  const hours = planned && plannedNear(planned, recorded)
  const distance = (date: string) => {
    const wall = `${date}T${start}`
    const inside = hours && wall >= hours.start && wall < hours.end
    return Math.min(
      recorded ? apart(wall, recorded) : Number.POSITIVE_INFINITY,
      hours ? (inside ? 0 : apart(wall, hours.start)) : Number.POSITIVE_INFINITY,
    )
  }
  const limit = recorded ? 6 * hour : 0
  return [later(day, -1), later(day, 1)].reduce(
    (best, date) => (distance(date) <= limit && distance(date) < distance(best) ? date : best),
    day,
  )
}

/**
 * Wall times typed for one work day, with the days they fall on. Every form that asks for times alone uses this.
 * An end before the start is on the day after it, so nothing lasts longer than a day.
 */
export function workTimes(day: string, start: string, end: string, known: Known = {}) {
  const first = start ? startDay(day, start, known) : day
  const last = end < start ? later(first, 1) : first
  return { start: start && `${first}T${start}`, end: end && `${last}T${end}` }
}

/**
 * Whether a clock left open since `shown` is out of date at `now`, both company wall times: the date has changed,
 * or the hours of the next day have opened. The server opens hours that start by 02:00 two hours ahead.
 */
export function clockMoved(shown: string, now: string, start = '') {
  if (now.slice(0, 10) !== shown.slice(0, 10)) return now > shown
  if (!start || start > '02:00') return false
  const opens = `${22 + Number(start.slice(0, 2))}${start.slice(2)}`
  return shown.slice(11) < opens && now.slice(11) >= opens
}
