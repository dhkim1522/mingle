import { ApiError } from './api'

// One rule for first setup, link reset and account security. The server repeats every check.
export type PasswordIssue = { field: 'newPassword' | 'confirm'; message: string }

const short = '8자 이상 입력해 주세요.'
const common = '너무 흔한 비밀번호예요. 다른 비밀번호를 입력해 주세요.'
const mismatch = '새 비밀번호가 서로 달라요.'

export function checkNewPassword(value: string, confirm: unknown): PasswordIssue | undefined {
  if ([...value].length < 8) return { field: 'newPassword', message: short }
  if (value !== confirm) return { field: 'confirm', message: mismatch }
}

export function passwordIssue(error: unknown, reused: string): PasswordIssue | undefined {
  if (!(error instanceof ApiError)) return
  const message = {
    PASSWORD_TOO_SHORT: short,
    PASSWORD_COMMON: common,
    PASSWORD_REJECTED: common,
    PASSWORD_REUSED: reused,
  }[error.code]
  return message ? { field: 'newPassword', message } : undefined
}

export function focusField(form: HTMLFormElement | null, name: string) {
  const field = form?.elements.namedItem(name)
  if (field instanceof HTMLInputElement) requestAnimationFrame(() => field.focus())
}

export function fieldName(target: EventTarget) {
  return target instanceof HTMLInputElement ? target.name : ''
}
