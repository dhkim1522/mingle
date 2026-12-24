import type { FieldCodes } from './field-errors'
import type { FieldRule } from './field-rules'

// One rule for first setup, link reset and account security. The server repeats every check.
export type PasswordField = 'newPassword' | 'confirm'

const short = '8자 이상 입력해 주세요.'
const common = '너무 흔한 비밀번호예요. 다른 비밀번호를 입력해 주세요.'
const mismatch = '새 비밀번호가 서로 달라요.'

/** For useFieldErrors().field: a short password or a different confirmation shows once the field is left. */
export const passwordFieldRules: Record<PasswordField, FieldRule<PasswordField>> = {
  newPassword: { limit: 128, late: (value) => [...value].length < 8 && short },
  confirm: {
    limit: 128,
    with: ['newPassword'],
    late: (value, other) => !!other('newPassword') && value !== other('newPassword') && mismatch,
  },
}

/** Every problem with a new password and its confirmation, for useFieldErrors().check. */
export function checkNewPassword(value: string, confirm: unknown, reused?: string | false) {
  return {
    newPassword: !value ? '새 비밀번호를 입력해 주세요.' : [...value].length < 8 ? short : reused,
    confirm: !confirm
      ? '새 비밀번호를 한 번 더 입력해 주세요.'
      : value && value !== confirm
        ? mismatch
        : undefined,
  }
}

/** Server rejections of a new password, shown under the new password field. */
export function passwordCodes(reused: string): FieldCodes<PasswordField> {
  return {
    PASSWORD_TOO_SHORT: ['newPassword', short],
    PASSWORD_COMMON: ['newPassword', common],
    PASSWORD_REJECTED: ['newPassword', common],
    PASSWORD_REUSED: ['newPassword', reused],
  }
}
