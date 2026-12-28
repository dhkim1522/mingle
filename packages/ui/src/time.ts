/** Said when a typed time cannot be read, wherever a time is asked. */
export const timeIssue = '시각을 09:30처럼 입력해 주세요.'
/** Characters that can never be part of a time. */
export const notTime = (text: string) => /[^\d:\s]/.test(text)

/**
 * The time in what was typed, as HH:mm: 9, 930, 0930 and 9:30 all count. Empty for empty text and
 * undefined when it is not a time of day.
 */
export function readTime(text: string) {
  const typed = text.trim()
  if (!typed) return ''
  const [, hour, minute = '0'] = typed.match(/^(\d{1,2})(?::?(\d{2}))?$/) ?? []
  if (!hour || Number(hour) > 23 || Number(minute) > 59) return
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
}

/** Whether nothing more can follow. 123 is 01:23, but may still become 12:30. */
export const wholeTime = (text: string) => /^\s*(\d{4}|\d{1,2}:\d{2})\s*$/.test(text)

/** Every half hour of a day. */
export const halfHours = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
)
/** The half hour closest to a time, as its place in the list. */
export function nearestHalfHour(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return Math.min(47, Math.round((hour * 60 + minute) / 30))
}
