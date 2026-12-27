import type { Schema } from '@mingle/contracts'

// Labels and formats shared by the policy screens and the pure code under unit tests.
export const unitLabels = { day: '하루', halfDay: '반차', quarterDay: '반반차', hour: '시간 단위' }
export const workLabels = { fixed: '고정 출퇴근', flexible: '시차·유연근무', shiftNight: '교대·야간' }
export const dayNames = ['월', '화', '수', '목', '금', '토', '일']
export const evidenceLabels: Record<Schema['LeaveEvidence'], string> = {
  none: '받지 않음',
  optional: '선택',
  required: '필수',
}
export const grantLabels = { manual: '수동 부여', periodic: '정기 부여', none: '부여 안 함' }
export const modeLabels = {
  sequential: '순차 결재',
  parallel: '병렬 합의',
  reference: '참조·열람',
  delegation: '대결·위임',
  amountRoute: '금액별 결재선',
}
type Work = Pick<Schema['WorkRules'], 'enabledModes' | 'schedules'> & { version?: number }
/**
 * The hours a person works by: those of the shift given, else the company's. A company has one work type,
 * so a policy that still holds several counts as its first. A shift under an older policy has none here.
 */
export function scheduleOf(
  work?: Work | null,
  shift?: Pick<Schema['Shift'], 'mode' | 'workPolicyVersion'> | null,
) {
  if (shift && shift.workPolicyVersion !== work?.version) return undefined
  const mode = shift?.mode ?? work?.enabledModes[0]
  return work?.schedules.find((schedule) => schedule.mode === mode)
}
export type PersonLabel = { id: string; displayName: string }
/** Pass the names of everyone, those who left included. Lists to choose from hold active members only. */
export function nameOf(names: PersonLabel[], id: string) {
  return names.find((person) => person.id === id)?.displayName ?? '이전 구성원'
}
/** An amount of leave: whole working days, then what is left. Without a working day's length, hours only. */
export function leaveAmount(value: number, dailyMinutes?: number) {
  if (!dailyMinutes) return minutes(value)
  const total = Math.abs(value)
  const days = Math.floor(total / dailyMinutes)
  const rest = total % dailyMinutes
  const amount = [days || !rest ? `${days.toLocaleString('ko-KR')}일` : '', rest ? minutes(rest) : ''].filter(
    Boolean,
  )
  return (value < 0 ? '−' : '') + amount.join(' ')
}
export function minutes(value: number) {
  const n = Math.abs(value)
  const amount = [
    n >= 60 ? `${Math.floor(n / 60).toLocaleString('ko-KR')}시간` : '',
    n % 60 || !n ? `${n % 60}분` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return value < 0 ? `−${amount}` : amount
}
