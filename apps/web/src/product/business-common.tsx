import type { Schema } from '@mingle/contracts'
import { Badge, Button, Checkbox, IconButton, Notice, SearchField, Select } from '@mingle/ui'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { errorMessage } from './controls'
import type { useFieldErrors } from './field-errors'
import { wallClock } from './workspace-data'

export type BusinessProps = { client: Client; session: Schema['Session'] }
export type Person = Schema['PublicMember']
export type Stage = Schema['StageInput']
export type Approval = Schema['Approval']
export type Delegation = Schema['Delegation']
export const kindLabels = { general: '일반 기안', leave: '휴가', all: '전체 문서' }
export const unitLabels = { day: '하루', halfDay: '반차', quarterDay: '반반차', hour: '시간 단위' }
export function leaveDuration(leave: Pick<Schema['Leave'], 'duration' | 'period'>) {
  if (leave.period.unit !== 'day') return unitLabels[leave.period.unit]
  if (!leave.duration) return '일 단위'
  return `${leave.duration.days}근무일 · ${minutes(leave.duration.minutes)}`
}
export const workLabels = { fixed: '고정 출퇴근', flexible: '시차·유연근무', shiftNight: '교대·야간' }
export const modeLabels = {
  sequential: '순차 결재',
  parallel: '병렬 합의',
  reference: '참조·열람',
  delegation: '대결·위임',
  amountRoute: '금액별 결재선',
}
export const stateLabels = {
  draft: '작성 중',
  pending: '결재 중',
  approved: '승인 완료',
  rejected: '반려',
  withdrawn: '회수',
  systemClosed: '결재 종료',
}
const stateTones = {
  draft: 'neutral',
  pending: 'accent',
  approved: 'success',
  rejected: 'rose',
  withdrawn: 'neutral',
  systemClosed: 'warning',
} as const
export function State({ state }: { state: Approval['state'] }) {
  return <Badge tone={stateTones[state]}>{stateLabels[state]}</Badge>
}
export function nameOf(people: Person[], id: string) {
  return people.find((person) => person.id === id)?.displayName ?? '이전 구성원'
}
export function personLabel(person: Person) {
  return [person.displayName, person.title, person.workEmail].filter(Boolean).join(' · ')
}
export function period(start: string, end: string, zone: string) {
  const from = wallClock(start, zone).replace('T', ' ')
  const to = wallClock(end, zone).replace('T', ' ')
  return `${from} – ${from.slice(0, 10) === to.slice(0, 10) ? to.slice(11) : to}`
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
  LEAVE_OVERLAP: '다른 휴가와 기간이 겹쳐요. 기존 신청과 날짜를 확인해 주세요.',
  POLICY_CONFLICT: '적용일이나 대상 팀이 다른 정책과 겹쳐요. 겸임 구성원과 예약 발행을 확인해 주세요.',
}
const hints: Record<string, string> = {
  HIRE_DATE_REQUIRED: '입사일을 기준으로 계산하는 휴가예요. 인사 담당자에게 입사일 등록을 요청해 주세요.',
  DRAFT_RECOVERY_PENDING: '자동 저장된 수정 내용이 있어요. 초안 편집에서 확인하고 저장하거나 버려 주세요.',
  DELEGATION_OVERLAP: '이미 같은 기간에 적용되는 위임이 있어요. 범위나 날짜를 변경해 주세요.',
  NO_CHANGES: '최신 기준과 같아 발행할 내용이 없어요.',
  FORM_CHANGED: '양식이 변경됐어요. 초안을 열어 최신 양식을 확인해 주세요.',
  FORM_INACTIVE: '이 양식은 사용이 중지됐어요. 초안을 편집해 다른 양식을 골라 주세요.',
  FORM_OWNER_REQUIRED: '결재 양식은 담당자만 고칠 수 있어요.',
  FORM_OWNER_UNAVAILABLE: '활성 상태인 관리자만 담당자로 정할 수 있어요. 다시 골라 주세요.',
  REQUIRED_MISSING: '초안에서 필수 항목을 입력해 주세요.',
  POLICY_REQUIRED: '적용 중인 정책이 없어요. 회사 관리자에게 설정을 요청해 주세요.',
  POLICY_CHANGED: '적용 정책이 바뀌었어요. 입력을 확인하고 다시 검토해 주세요.',
  INSUFFICIENT_BALANCE: '해당 기간의 휴가 잔액이 부족해요. 사용 기간과 잔액을 확인해 주세요.',
  ALREADY_DECIDED: '이미 처리된 결재예요. 최신 결재선을 확인해 주세요.',
  ...fieldHint,
}
export function problem(e: unknown) {
  return e instanceof ApiError ? (hints[e.code] ?? errorMessage(e)) : errorMessage(e)
}
/** What useFieldErrors().field gives a control. */
export type FieldProps = {
  'aria-invalid'?: boolean
  'aria-describedby'?: string
  onChangeCapture?: () => void
}
/** A field error to show inside a shared control: the props for the blamed element and the reason. */
export type FieldMark = { field: FieldProps; message: ReactNode }
/** A form's field errors keyed by free-form names, for forms whose fields come from data. */
export type FieldErrors = ReturnType<typeof useFieldErrors<string>>
/** Field props and the reason under it, for a child component that draws the control. */
export const markOf = (fields: FieldErrors, key: string): FieldMark => ({
  field: fields.field(key),
  message: fields.message(key),
})

// A retry after a lost response retains its key only for this exact command.
export function useWrite(client: Client) {
  const previous = useRef<{ signature: string; key: string }>(undefined)
  return async <T,>(
    path: string,
    body?: unknown,
    etag?: string,
    method: 'POST' | 'PATCH' | 'PUT' = 'POST',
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
          다시 불러오기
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
        const [people, policies, delegations] = await Promise.all([
          client.list<Person>('/members', { signal }),
          client.request<Schema['Policies']>('/me/policies', { signal }),
          client.list<Delegation>('/me/delegations', { signal }),
        ])
        return { people, policies, delegations }
      },
      [client],
    ),
    { keepEditor: true },
  )
  return { ...result, data: result.data && { ...result.data, retryRefresh: result.retryRefresh } }
}
export type Readers = NonNullable<ReturnType<typeof useReaders>['data']>

export function PeoplePicker({
  people,
  ids,
  onChange,
  title,
  invalid,
}: {
  people: Person[]
  ids: string[]
  onChange: (ids: string[]) => void
  title: string
  invalid?: FieldMark
}) {
  const [query, setQuery] = useState('')
  const visible = people.filter(
    (person) =>
      ids.includes(person.id) || personLabel(person).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <fieldset className="biz-picker">
      <legend>
        {title} · {ids.length}명
      </legend>
      {people.length > 6 && (
        <SearchField label={`${title} 검색`} value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      <div>
        {visible.map((person, index) => (
          <Checkbox
            {...(index === 0 ? invalid?.field : undefined)}
            checked={ids.includes(person.id)}
            key={person.id}
            label={personLabel(person)}
            onChange={() => onChange(toggle(ids, person.id))}
          />
        ))}
        {ids
          .filter((id) => !people.some((person) => person.id === id))
          .map((id) => (
            <Checkbox
              key={id}
              label="선택할 수 없는 구성원 · 선택 해제 필요"
              checked
              onChange={() => onChange(toggle(ids, id))}
            />
          ))}
        {!visible.length && <p>선택할 수 있는 구성원이 없어요.</p>}
      </div>
      {invalid?.message}
    </fieldset>
  )
}

/** The first problem of a route. `stage` is missing when no stage was added; `mode` blames its method. */
export type StageIssue = { stage?: number; mode?: boolean; message: string }
export function stageProblem(
  stages: Stage[],
  enabled: Schema['ApprovalMode'][],
  people: Person[],
): StageIssue | undefined {
  if (!stages.length) return { message: '결재 단계를 한 개 이상 추가해 주세요.' }
  for (const [stage, { mode, approverIds }] of stages.entries()) {
    if (!enabled.includes(mode)) return { stage, mode: true, message: '허용된 결재 방식을 선택해 주세요.' }
    if (approverIds.some((id) => !people.some((person) => person.id === id)))
      return { stage, message: '선택할 수 없는 구성원을 빼고 다시 선택해 주세요.' }
    if (mode === 'sequential' && !approverIds.length) return { stage, message: '결재자를 선택해 주세요.' }
    if (mode === 'parallel' && approverIds.length < 2)
      return { stage, message: '병렬 합의에는 합의자를 두 명 이상 선택해 주세요.' }
  }
}

type StageProps = {
  people: Person[]
  enabled: Schema['ApprovalMode'][]
  stages: Stage[]
  onChange: (stages: Stage[]) => void
  /** Marks the stage the issue blames, or the add button when there is no stage. */
  invalid?: FieldMark & { issue?: StageIssue }
}
export function emptyStage(enabled: Schema['ApprovalMode'][]): Stage {
  return { mode: enabled.includes('sequential') ? 'sequential' : 'parallel', approverIds: [] }
}
export function StageBuilder({ people, enabled, stages, onChange, invalid }: StageProps) {
  const at = invalid && (invalid.issue?.stage ?? (stages.length ? 0 : undefined))
  const mark = (index: number | undefined, mode = false) =>
    invalid && at === index && !!invalid.issue?.mode === mode ? invalid : undefined
  function move(index: number, offset: number) {
    const next = [...stages]
    const [stage] = next.splice(index, 1)
    if (stage) {
      next.splice(index + offset, 0, stage)
      onChange(next)
    }
  }
  const options = (['sequential', 'parallel'] as const).filter((mode) => enabled.includes(mode))
  if (!options.length)
    return <Notice tone="warning">순차 결재 또는 병렬 합의를 허용해야 결재선을 작성할 수 있어요.</Notice>
  return (
    <div className="biz-stack">
      {stages.map((stage, index) => {
        const step = `${index + 1}단계`
        return (
          <div className="biz-inset" key={step}>
            <div className="biz-between">
              <b>{step}</b>
              <div className="biz-inline">
                <IconButton label={`${step} 앞으로`} disabled={!index} onClick={() => move(index, -1)}>
                  <ArrowUp size={16} />
                </IconButton>
                <IconButton
                  label={`${step} 뒤로`}
                  disabled={index === stages.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} />
                </IconButton>
                <IconButton
                  label={`${step} 삭제`}
                  onClick={() => onChange(stages.filter((s) => s !== stage))}
                >
                  <Trash2 size={16} />
                </IconButton>
              </div>
            </div>
            <Select
              {...mark(index, true)?.field}
              aria-label={`${step} 결재 방식`}
              value={stage.mode}
              onChange={(e) =>
                onChange(swap(stages, index, { mode: e.target.value as Stage['mode'], approverIds: [] }))
              }
            >
              {!enabled.includes(stage.mode) && (
                <option value={stage.mode} disabled>
                  방식 변경 필요
                </option>
              )}
              {options.map((mode) => (
                <option key={mode} value={mode}>
                  {modeLabels[mode]}
                </option>
              ))}
            </Select>
            {mark(index, true)?.message}
            {stage.mode === 'sequential' ? (
              <Select
                {...mark(index)?.field}
                aria-label={`${step} 결재자`}
                value={stage.approverIds[0] ?? ''}
                onChange={(e) =>
                  onChange(
                    swap(stages, index, {
                      mode: stage.mode,
                      approverIds: e.target.value ? [e.target.value] : [],
                    }),
                  )
                }
              >
                <option value="">결재자를 선택해 주세요</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {personLabel(person)}
                  </option>
                ))}
              </Select>
            ) : (
              <PeoplePicker
                invalid={mark(index)}
                title={`${step} 합의자`}
                people={people}
                ids={stage.approverIds}
                onChange={(approverIds) => onChange(swap(stages, index, { mode: stage.mode, approverIds }))}
              />
            )}
            {stage.mode === 'sequential' && mark(index)?.message}
          </div>
        )
      })}
      <Button
        {...mark(undefined)?.field}
        size="sm"
        variant="secondary"
        onClick={() => onChange([...stages, emptyStage(enabled)])}
      >
        <Plus size={16} />
        결재 단계 추가
      </Button>
      {mark(undefined)?.message}
    </div>
  )
}
export function Route({ people, stages, refs = [] }: { people: Person[]; stages: Stage[]; refs?: string[] }) {
  return (
    <div className="biz-stack">
      {stages.map((stage, index) => (
        <p key={stage.mode + (index + 1)}>
          <Badge tone="neutral">
            {index + 1} · {modeLabels[stage.mode]}
          </Badge>{' '}
          {stage.approverIds.map((id) => nameOf(people, id)).join(', ')}
        </p>
      ))}
      {refs.length > 0 && <p>참조 · {refs.map((id) => nameOf(people, id)).join(', ')}</p>}
    </div>
  )
}
