import { timeIn } from '@mingle/ui'

type Issue = string | false | null | undefined

/** What is wrong with a value, and when to say so. An empty value is reported only on save. */
export type FieldRule<K extends string = string> = {
  /** Longest value the server accepts. A longer one stays as typed and is reported while typing. */
  limit?: number
  /** Reported while typing: characters that can never be part of a right value. */
  now?: (value: string) => Issue
  /** Reported once the field is left: unfinished, badly formed, or out of order with another field. */
  late?: (value: string, other: (key: K) => string) => Issue
  /** Fields that `late` compares with. Leaving or fixing one of them checks this field again. */
  with?: readonly K[]
  /** The field is typed in several inputs. The rule gets all their values, one per line. */
  parts?: boolean
  /** Another description of the control, read after the error. */
  describedBy?: string
}

export const tooLong = (limit: number) => `${limit.toLocaleString('ko-KR')}자까지 쓸 수 있어요.`
/** Counted as the server does: whole characters, without the spaces around the text. */
export const exceeds = (value: string, limit: number) => [...value.trim()].length > limit

/** The one thing to say about this value, or undefined. `left` adds the rules that wait for the end. */
export function broken<K extends string>(
  rule: FieldRule<K> | undefined,
  value: string,
  left: boolean,
  other: (key: K) => string = () => '',
) {
  if (!rule || !value.trim()) return
  return (
    rule.now?.(value) ||
    (rule.limit && exceeds(value, rule.limit) && tooLong(rule.limit)) ||
    (left && rule.late?.(value, other)) ||
    undefined
  )
}

export const companyCode: FieldRule<never> = {
  now: (value) => {
    const code = value.trim().toLowerCase()
    if (/[^a-z0-9-]/.test(code)) return '영문 소문자·숫자·하이픈(-)만 쓸 수 있어요.'
    if (!/^[a-z]/.test(code)) return '영문 소문자로 시작해 주세요.'
    return code.length > 32 && tooLong(32)
  },
  late: (value) =>
    value.trim().length < 3
      ? '3자 이상 입력해 주세요.'
      : value.trim().endsWith('-') && '하이픈은 끝에 둘 수 없어요.',
}

/** An ID as typed or pasted: a whole address of this company keeps only the part before the @. */
export function cleanAccountId(value: string, domain: string) {
  const id = value.replace(/\s/g, '').toLowerCase()
  return id.endsWith('@' + domain.toLowerCase()) ? id.slice(0, -domain.length - 1) : id
}
/** A domain copied from the address bar, without the scheme, the path and the capitals. */
export const cleanDomain = (value: string) =>
  value
    .replace(/\s/g, '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '')
const dots = '마침표는 연달아 쓰거나 끝에 둘 수 없어요.'
export const accountId = (domain: string): FieldRule<never> => ({
  now: (value) => {
    const id = cleanAccountId(value, domain)
    if (!id) return
    if (/[^a-z0-9_.-]/.test(id)) return '영문·숫자와 _ - . 만 쓸 수 있어요.'
    if (!/^[a-z0-9]/.test(id)) return '영문이나 숫자로 시작해 주세요.'
    return id.length > 48 ? tooLong(48) : id.includes('..') && dots
  },
  late: (value) => cleanAccountId(value, domain).endsWith('.') && dots,
})

export const emailAddress: FieldRule<never> = {
  limit: 254,
  late: (value) =>
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) &&
    '이메일 주소 형식으로 입력해 주세요. 예) name@example.com',
}

/** The end of a period, checked against the field that holds its start. `same` also allows an equal end. */
export const endAfter = <K extends string>(start: K, message: string, same = false): FieldRule<K> => ({
  with: [start],
  late: (value, other) => {
    const from = other(start)
    return !!from && (same ? value < from : value <= from) && message
  },
})

type Length = { start: string; end: string; length: number }
const lengths = new WeakMap<HTMLInputElement, Length>()
const wall = (value: string) => {
  const [date, time] = value.includes(':') ? ['1970-01-01', ...value.split('T')].slice(-2) : [value, '00:00']
  return Date.parse(`${date}T${time}Z`)
}
/**
 * Moves the end with its start, so the period keeps the length it had. Works on uncontrolled inputs of one
 * kind (date, time or both). A time stays within its day. True when the end was changed.
 */
export function keepLength(start: HTMLInputElement, end?: HTMLInputElement | null) {
  const began = timeIn(start) ?? ''
  const from = wall(began)
  if (Number.isNaN(from)) return false
  const known = lengths.get(start)
  const shown = (end && timeIn(end)) ?? ''
  // While the end is still the one set here, its first length counts: 23:59 may have cut it short.
  const length =
    known?.end && known.end === shown ? known.length : wall(shown) - wall(known?.start ?? start.defaultValue)
  const moves = !!end && length >= 0 && (length > 0 || start.type === 'date')
  let next = shown
  if (moves) {
    const iso = new Date(from + length).toISOString()
    if (began.includes(':') && !began.includes('T'))
      next = iso.startsWith('1970-01-01') ? iso.slice(11, 16) : '23:59'
    else next = iso.slice(0, start.type === 'date' ? 10 : 16)
    end.value = next
  }
  lengths.set(start, { start: began, end: moves ? next : '', length })
  return moves
}
