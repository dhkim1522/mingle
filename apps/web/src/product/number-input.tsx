import { Input } from '@mingle/ui'
import type { ComponentProps } from 'react'
import type { FieldRule } from './field-rules'

type Kind = 'amount' | 'number'
/** The figure in what was typed or pasted: spaces, commas and a trailing 원 only dress it. */
export const plainNumber = (kind: Kind, value: string) =>
  value.replace(kind === 'amount' ? /[\s,]|원\s*$/g : /[\s,]/g, '')
/**
 * Puts the thousands separators in. Anything that could change the meaning, such as a minus sign or a
 * decimal point in an amount, stays as typed so the field can say what is wrong.
 */
export function groupNumber(kind: Kind, value: string) {
  const [, sign, whole, rest] =
    plainNumber(kind, value).match(kind === 'amount' ? /^()(\d+)()$/ : /^(-?)(\d+)(\.\d*)?$/) ?? []
  if (!whole) return value
  return sign + whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',') + (rest ?? '')
}

export const amountIssue = '0 이상의 원 단위 숫자로 입력해 주세요. 예) 150000'
export const amountRule: FieldRule<never> = {
  now: (value) => {
    const text = plainNumber('amount', value)
    return (!/^\d*$/.test(text) || !Number.isSafeInteger(Number(text))) && amountIssue
  },
}
export const numberIssue = '숫자로 입력해 주세요. 예) 3.5'
export const numberRule: FieldRule<never> = {
  now: (value) => !/^-?\d*\.?\d*$/.test(plainNumber('number', value)) && numberIssue,
  late: (value) => {
    const text = plainNumber('number', value)
    return (!/\d/.test(text) || !Number.isFinite(Number(text))) && numberIssue
  },
}

/** A figure that groups its thousands as it is typed. The caret stays before the same digits. */
export function NumberInput({
  kind,
  change,
  ...props
}: Omit<ComponentProps<typeof Input>, 'onChange' | 'type'> & {
  kind: Kind
  change?: (value: string) => void
}) {
  function tidy(input: HTMLInputElement) {
    const { value } = input
    const next = groupNumber(kind, value)
    if (next !== value) {
      const digits = (text: string) => text.replace(/[^\d.]/g, '').length
      const after = digits(value.slice(input.selectionStart ?? value.length))
      let caret = next.length
      while (caret > 0 && digits(next.slice(caret)) < after) caret--
      input.value = next
      input.setSelectionRange(caret, caret)
    }
    change?.(next)
  }
  return (
    <Input
      autoComplete="off"
      inputMode={kind === 'amount' ? 'numeric' : 'decimal'}
      {...props}
      onChange={(e) =>
        (e.nativeEvent as InputEvent).isComposing ? change?.(e.currentTarget.value) : tidy(e.currentTarget)
      }
      onCompositionEnd={(e) => tidy(e.currentTarget)}
    />
  )
}
