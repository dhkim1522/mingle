import type { Schema } from '@mingle/contracts'
import { Badge, Button, Notice } from '@mingle/ui'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { minutes, modeLabels, nameOf, type PersonLabel, unitLabels } from './business-labels'
import { errorMessage, StatusBadge } from './controls'
import type { FieldControl, useFieldErrors } from './field-errors'
import type { FieldRule } from './field-rules'
import { dayAt, dayLabel, periodLabel, wallClock } from './workspace-data'

export {
  leaveAmount,
  minutes,
  modeLabels,
  nameOf,
  type PersonLabel,
  scheduleOf,
  unitLabels,
  workLabels,
} from './business-labels'

export type BusinessProps = { client: Client; session: Schema['Session'] }
export type Person = Schema['PublicMember']
/** Those who can be chosen, and the names of everyone that records may still point at. */
export async function loadPeople(client: Client, signal?: AbortSignal) {
  const [people, inactive] = await Promise.all([
    client.list<Person>('/members', { signal }),
    client.list<PersonLabel>('/inactive-members', { signal }),
  ])
  return { people, names: [...people, ...inactive] as PersonLabel[] }
}
export type Stage = Schema['StageInput']
export type Approval = Schema['Approval']
export type Delegation = Schema['Delegation']
export const kindLabels = { general: '일반 기안', leave: '휴가' }
/** What a delegation covers. The first one is chosen at the start, so that leave does not wait either. */
export const scopeLabels = { all: '전체 문서', leave: '휴가', general: '휴가 외 문서' }
export function leaveDuration(leave: Pick<Schema['Leave'], 'duration' | 'period'>) {
  if (leave.period.unit !== 'day') return unitLabels[leave.period.unit]
  if (!leave.duration) return '일 단위'
  return `${leave.duration.days}일`
}
/** What a request takes from the balance. Whole days count the working days of its own schedule. */
export function leaveDebit(leave: Pick<Schema['Leave'], 'duration' | 'period' | 'minutesToDebit'>) {
  const { duration, period, minutesToDebit } = leave
  return period.unit === 'day' && duration?.minutes === minutesToDebit
    ? `${duration.days}일`
    : minutes(minutesToDebit)
}
export const stateLabels = {
  draft: '작성 중',
  pending: '결재 중',
  approved: '승인 완료',
  rejected: '반려',
  withdrawn: '회수',
  systemClosed: '결재 종료',
} as const
export function State({ state }: { state: Approval['state'] }) {
  return <StatusBadge name={stateLabels[state]} />
}
export function period(start: string, end: string, zone: string) {
  const from = wallClock(start, zone)
  const to = wallClock(end, zone)
  const times = periodLabel(from, to)
  // On a phone the line breaks before the hours, not between them.
  return from.slice(0, 10) === to.slice(0, 10)
    ? `${dayLabel(from)} ${times.replaceAll(' ', '\u00a0')}`
    : times
}
/** The days of a whole-day leave without its hours. Shorter leave keeps them. A shared year or month is named once. */
export function leaveDates(
  { unit, startsAt, endsAt }: Pick<Schema['LeavePeriod'], 'unit' | 'startsAt' | 'endsAt'>,
  zone: string,
) {
  if (unit !== 'day') return period(startsAt, endsAt, zone)
  const from = wallClock(startsAt, zone)
  const to = wallClock(endsAt, zone)
  // A shift past midnight ends on the day after the last one asked for.
  const last = to.slice(11) <= from.slice(11) ? dayAt(to.slice(0, 10), -1) : to.slice(0, 10)
  if (from.slice(0, 10) === last) return dayLabel(from)
  let until = dayLabel(last)
  if (from.slice(0, 4) === last.slice(0, 4))
    until =
      from.slice(0, 7) === last.slice(0, 7) ? `${Number(last.slice(8))}일` : until.replace(/^\d+년 /, '')
  return `${dayLabel(from)} ~ ${until}`
}
export function swap<T>(values: T[], i: number, value: T) {
  return values.map((v, j) => (i === j ? value : v))
}
export function toggle<T>(current: T[], value: T) {
  return current.includes(value) ? current.filter((x) => x !== value) : [...current, value]
}

// Rejections caused by one part of a form. Each form maps these codes to the field they blame.
export const fieldHint = {
  INVALID_SCHEDULE: '근무 시간과 휴게 시간, 유연근무 범위를 확인해 주세요.',
  INVALID_ROUTE: '결재 순서와 대상자를 확인해 주세요. 작성자·참조자는 결재할 수 없어요.',
  INVALID_LEAVE_PERIOD: '근무일과 휴게 시간을 확인해 주세요. 선택한 휴가 단위에 맞는 근무 시간이어야 해요.',
  APPROVER_UNAVAILABLE: '결재자 또는 참조자의 소속이 바뀌었어요. 구성원을 다시 선택해 주세요.',
  INSUFFICIENT_BALANCE: '남은 휴가가 부족해요. 승인 대기 중인 휴가도 포함해 계산해요.',
  LEAVE_OVERLAP: '다른 휴가와 기간이 겹쳐요. 기존 신청과 날짜를 확인해 주세요.',
  POLICY_CONFLICT: '겸직 구성원에게 조직 정책이 두 개 이상 적용돼요. 대상 조직을 다시 선택해 주세요.',
  POLICY_DATE_PAST: '오늘 또는 이후 날짜를 선택해 주세요.',
}
const hints: Record<string, string> = {
  HIRE_DATE_REQUIRED: '입사일을 기준으로 계산하는 휴가예요. 인사 담당자에게 입사일 등록을 요청해 주세요.',
  DRAFT_RECOVERY_PENDING: '자동 저장된 수정 내용이 있어요. 초안 편집에서 확인하고 저장하거나 버려 주세요.',
  LEAVE_NOT_CHANGEABLE: '기존 휴가가 이미 시작됐거나 취소돼 날짜를 바꿀 수 없어요.',
  LEAVE_CHANGE_PENDING: '이미 날짜 변경을 요청한 휴가예요. 결재 결과를 확인해 주세요.',
  DELEGATION_OVERLAP: '이미 같은 기간에 적용되는 위임이 있어요. 범위나 날짜를 변경해 주세요.',
  NO_CHANGES: '최신 기준과 같아 발행할 내용이 없어요.',
  FORM_CHANGED: '양식이 변경됐어요. 초안을 열어 최신 양식을 확인해 주세요.',
  ROUTE_CHANGED: '결재선이 바뀌었어요. 다시 확인해 주세요.',
  FORM_INACTIVE: '이 양식은 사용이 중지됐어요. 초안을 편집해 다른 양식을 골라 주세요.',
  FORM_OWNER_REQUIRED: '결재 양식은 담당자만 고칠 수 있어요.',
  FORM_OWNER_UNAVAILABLE: '활성 상태인 관리자만 담당자로 정할 수 있어요. 다시 골라 주세요.',
  REQUIRED_MISSING: '초안에서 필수 항목을 입력해 주세요.',
  POLICY_REQUIRED: '적용 중인 정책이 없어요. 관리자에게 설정을 요청해 주세요.',
  POLICY_CHANGED: '적용 정책이 바뀌었어요. 입력을 확인하고 다시 검토해 주세요.',
  DELEGATION_EXPIRED: '위임이 끝나 대신 결재할 수 없어요.',
  LIMIT_REACHED: '결재 양식은 100개까지 만들 수 있어요.',
  ALREADY_DECIDED: '이미 처리된 결재예요. 최신 결재선을 확인해 주세요.',
  ...fieldHint,
}
export function problem(e: unknown) {
  return e instanceof ApiError ? (hints[e.code] ?? errorMessage(e)) : errorMessage(e)
}
/** Whoever approves reads about the applicant's leave, not their own. */
export function decisionProblem(e: unknown) {
  if (e instanceof ApiError && e.code === 'INSUFFICIENT_BALANCE') return '신청자의 남은 휴가가 부족해요.'
  return problem(e)
}
/** A field error to show inside a shared control: the props for the blamed element and the reason. */
export type FieldMark = { field: FieldControl; message: ReactNode }
/** A form's field errors keyed by free-form names, for forms whose fields come from data. */
export type FieldErrors = ReturnType<typeof useFieldErrors<string>>
/** Field props and the reason under it, for a child component that draws the control. */
export const markOf = (fields: FieldErrors, key: string, rule?: FieldRule): FieldMark => ({
  field: fields.field(key, rule),
  message: fields.message(key),
})

// A retry after a lost response retains its key only for this exact command.
export function useWrite(client: Client) {
  const previous = useRef<{ signature: string; key: string }>(undefined)
  return async <T,>(
    path: string,
    body?: unknown,
    etag?: string,
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'POST',
  ) => {
    const signature = JSON.stringify([method, path, body, etag])
    if (previous.current?.signature !== signature) previous.current = { signature, key: crypto.randomUUID() }
    const request = previous.current
    const result = await client.request<T>(path, { method, body, etag, key: request.key })
    if (previous.current === request) previous.current = undefined
    return result
  }
}

export function RefreshNotice({ retry }: { retry?: () => void }) {
  if (!retry) return null
  return (
    <Notice tone="warning">
      <div className="biz-between">
        <span>최신 정보를 불러오지 못했어요. 이전 내용을 표시해요.</span>
        <Button size="sm" variant="secondary" onClick={retry}>
          다시 시도
        </Button>
      </div>
    </Notice>
  )
}

// Keep editors mounted only after transient refresh failures of the same resource.
// Never retain a prior resource or data from a rejected authorization.
export function useBusinessData<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  { live = true, keepEditor = false } = {},
) {
  const [snapshot, set] = useState<{ loader: typeof loader; data?: T; error?: string }>()
  const [tick, increment] = useState(0)
  const reload = useCallback(() => increment((n) => n + 1), [])
  useEffect(() => {
    if (!live) return
    const visible = () => {
      if (!document.hidden) reload()
    }
    window.addEventListener('mingle:business', reload)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('mingle:business', reload)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [reload, live])
  useEffect(() => {
    const handler = new AbortController()
    const { signal } = handler
    void loader(signal)
      .then((data) => {
        if (!signal.aborted) set({ loader, data })
      })
      .catch((e) => {
        if (signal.aborted) return
        const transient =
          e instanceof ApiError
            ? e.status >= 500 || e.status === 408 || e.status === 429
            : e instanceof TypeError
        set((last) => ({
          loader,
          error: problem(e),
          data: keepEditor && transient && last?.loader === loader ? last.data : undefined,
        }))
      })
    return () => handler.abort()
  }, [loader, tick, keepEditor])
  // Shows what a save returned right away, then confirms it with a new read.
  const replace = useCallback(
    (data: T) => {
      set({ loader, data })
      reload()
    },
    [loader, reload],
  )
  const latest = snapshot?.loader === loader ? snapshot : undefined
  return {
    data: latest?.data,
    error: latest?.error,
    reload,
    replace,
    retryRefresh: latest?.error && latest.data !== undefined ? reload : undefined,
  }
}

export function useReaders(client: Client) {
  const result = useBusinessData(
    useCallback(
      async (signal: AbortSignal) => {
        const [{ people, names }, teams, policies, delegations] = await Promise.all([
          loadPeople(client, signal),
          client.list<Schema['Team']>('/teams', { signal }),
          client.request<Schema['Policies']>('/me/policies', { signal }),
          client.list<Delegation>('/me/delegations', { signal }),
        ])
        return { people, names, teams, policies, delegations }
      },
      [client],
    ),
    { keepEditor: true },
  )
  return { ...result, data: result.data && { ...result.data, retryRefresh: result.retryRefresh } }
}
export type Readers = NonNullable<ReturnType<typeof useReaders>['data']>

export function Route({
  names,
  stages,
  refs = [],
}: {
  names: PersonLabel[]
  stages: Stage[]
  refs?: string[]
}) {
  return (
    <dl className="mx-facts biz-inset">
      {stages.map((stage, index) => (
        <div key={stage.mode + (index + 1)}>
          <dt>{stages.length > 1 ? `${index + 1}단계` : '결재자'}</dt>
          <dd>
            {stage.mode === 'parallel' && <Badge tone="neutral">{modeLabels[stage.mode]}</Badge>}{' '}
            {stage.approverIds.map((id) => nameOf(names, id)).join(', ')}
          </dd>
        </div>
      ))}
      {refs.length > 0 && (
        <div>
          <dt>참조자</dt>
          <dd>{refs.map((id) => nameOf(names, id)).join(', ')}</dd>
        </div>
      )}
    </dl>
  )
}
