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
  /** Another description of the control, read after the error. */
  describedBy?: string
}

export const tooLong = (limit: number) => `${limit.toLocaleString('ko-KR')}자까지 쓸 수 있어요.`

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
    (rule.limit && value.length > rule.limit && tooLong(rule.limit)) ||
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
