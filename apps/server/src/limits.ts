import type { Schema } from '@mingle/contracts'

// What the server enforces and the web says before sending. Loads nothing, so both can read it.

/** The same limit is a CHECK on attachments.bytes. */
export const maxFileBytes = 20 * 1024 * 1024
/** All files of one mail together, as Gmail and NAVER WORKS allow. */
export const maxMailFilesBytes = 25 * 1024 * 1024

/** An empty time is no number. Number('') alone would read it as midnight. */
const minute = (time: string) => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : NaN)

/**
 * A schedule in minutes from the midnight it starts after. Nothing when its times do not fit together.
 * Break times after midnight are relative to the day the shift starts, not a second shift.
 */
export function scheduleMinutes({ window, breaks: pauses }: Schema['Schedule']) {
  const start = minute(window.start)
  const end = minute(window.end) + (window.endsNextDay ? 1440 : 0)
  // Written so that a time not filled in yet, which is not a number, fits nowhere.
  if (!(end > start && end - start <= 1440)) return
  const breaks = pauses
    .map((pause) => {
      const offset = minute(pause.start) < start ? 1440 : 0
      return {
        start: minute(pause.start) + offset,
        end: minute(pause.end) + offset + (pause.endsNextDay ? 1440 : 0),
      }
    })
    .sort((a, b) => a.start - b.start)
  let last = start
  let duration = end - start
  for (const pause of breaks) {
    if (!(pause.start >= last && pause.end > pause.start && pause.end <= end)) return
    duration -= pause.end - pause.start
    last = pause.end
  }
  if (duration > 0) return { start, end, breaks, duration }
}
