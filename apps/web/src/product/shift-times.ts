const dayAfter = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10)

/**
 * Wall times typed for one work day. An end before the start is on the next day. `nightEnd` is when that day's
 * night shift ends, so a start before it is also after midnight.
 */
export function workTimes(day: string, start: string, end: string, nightEnd = '') {
  const first = start < nightEnd ? dayAfter(day) : day
  const last = end < start ? dayAfter(first) : first
  return { start: start && `${first}T${start}`, end: end && `${last}T${end}`, nextDay: !!end && last > day }
}
