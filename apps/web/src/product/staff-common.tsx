import type { Schema } from '@mingle/contracts'
import { Button, Input, Textarea } from '@mingle/ui'
import { WifiOff } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, errorMessage, StatusBadge, stamp } from './controls'
import { MemberAvatar } from './photos'
import { dayAt, dayLabel, wallClock } from './workspace-data'

export type StaffProps = { client: Client; session: Schema['Session'] }
export type Person = { id: string; name: string; teams: string; record?: Schema['HRRecord'] }
export type MemberProps = StaffProps & { person: Person; actorName: (id: string) => string }
export type Correction = Schema['CorrectionRequest']
export type Shift = Schema['Shift']

export const formerMember = '이전 구성원'
const messages: Record<string, string> = {
  FLEX_WINDOW: '유연근무 출근 가능 시간이 아니에요. 허용된 출근 시간대를 확인해 주세요.',
  POLICY_CHANGED: '근무 정책이 바뀌었어요. 최신 근무 시간을 다시 확인해 주세요.',
  SHIFT_OVERLAP: '이미 기록된 근무와 겹쳐요. 최근 근무와 입력 시각을 확인해 주세요.',
  SHIFT_CHANGED: '요청 후 근무 기록이 바뀌었어요. 반려 사유를 남기고 정정 요청을 다시 받아 주세요.',
  INVALID_SHIFT: '출근과 퇴근 시각의 순서를 확인해 주세요. 미래 시각은 기록할 수 없어요.',
  SHIFT_REQUESTED: '승인을 기다리는 출근 요청이 있어요. 퇴근할 때는 퇴근하기를 눌러 주세요.',
  WORKDAY_OVER: '근무 시간이 끝나 출근을 기록할 수 없어요. 최신 근무를 확인해 주세요.',
  SHIFT_CLOSED: '이미 종료된 근무예요. 현재 근무를 다시 확인해 주세요.',
  CONTRACT_PENDING: '파일이 빠진 계약이 있어요. 먼저 해당 계약에 파일을 등록해 주세요.',
  CONTRACT_CLOSED: '이미 파일을 등록한 계약이에요. 최신 계약을 확인해 주세요.',
  NO_CHANGES: '변경된 내용이 없어요. 수정할 항목을 확인해 주세요.',
  CARRY_CONFLICT: '이월 기한과 이미 처리한 이월 기록을 확인해 주세요.',
  INVALID_LEAVE_PERIOD: '대상 기간과 이월 가능 여부를 확인해 주세요.',
  CONFLICT: '이미 등록된 정보이거나 현재 상태에서 처리할 수 없어요. 최신 내용을 확인해 주세요.',
}
// The same codes where the request is overtime, not a correction.
const overtimeMessages: Record<string, string> = {
  SHIFT_CHANGED: '요청 후 근무 기록이 바뀌었어요. 반려 사유를 남기고 연장근무 신청을 다시 받아 주세요.',
  INVALID_SHIFT: '시작과 종료 시각의 순서를 확인해 주세요.',
}
// Rejections that one field causes are shown under that field instead (see each form's codes).
export function problem(e: unknown, overtime = false) {
  return (
    (e instanceof ApiError && ((overtime && overtimeMessages[e.code]) || messages[e.code])) || errorMessage(e)
  )
}
/** Why nothing was recorded, under the button just pressed. Give each press its own key to announce it again. */
export function OutsideNote({ leaving }: { leaving: boolean }) {
  const note = useRef<HTMLDivElement>(null)
  useEffect(() => {
    note.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [])
  return (
    <div className="staff-outside" role="alert" ref={note}>
      <WifiOff size={18} aria-hidden />
      {leaving ? '허용 IP에서만 퇴근할 수 있어요.' : '허용 IP에서만 출근할 수 있어요.'}
    </div>
  )
}
export function duration(value: number) {
  const n = Math.abs(value)
  return (
    (value < 0 ? '−' : '') +
    [n >= 60 ? Math.floor(n / 60).toLocaleString('ko-KR') + '시간' : '', n % 60 || !n ? (n % 60) + '분' : '']
      .filter(Boolean)
      .join(' ')
  )
}
export function dates(from: string, until: string, compact = false) {
  const last = dayAt(until, -1)
  return dayLabel(from, true) + ' ~ ' + dayLabel(last, !compact || from.slice(0, 4) !== last.slice(0, 4))
}
export const noClockOut = '퇴근 기록 없음'
export function shiftTimes(start: string, end: string | null, zone: string, dated = true, open = '근무 중') {
  const a = wallClock(start, zone)
  const b = end && wallClock(end, zone)
  const full = !!b && a.slice(0, 4) !== b.slice(0, 4)
  return (
    (dated ? dayLabel(a, full) + ' ' : '') +
    a.slice(11) +
    ' ~ ' +
    (b ? (a.slice(0, 10) === b.slice(0, 10) ? '' : dayLabel(b, full) + ' ') + b.slice(11) : open)
  )
}
/** "12월 14일 월요일" for a calendar day. */
export const dayName = (date: string) =>
  new Date(date.slice(0, 10)).toLocaleDateString('ko-KR', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    timeZone: 'UTC',
  })
// A request without a clock-out shows the clock-in alone.
export const clockedIn = (at: string, zone: string, dated = true) => {
  const local = wallClock(at, zone)
  return `${dated ? dayLabel(local) + ' ' : ''}${local.slice(11)} 출근`
}
/** A past record. Without a clock-out it reads as the gap it is. */
export const recorded = (start: string, end: string | null, zone: string, dated = true) =>
  end ? shiftTimes(start, end, zone, dated) : `${clockedIn(start, zone, dated)} · 퇴근 누락`

export function Readout({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="staff-facts">
      {items.map(([label, v]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
/** Props a form passes so a field shows its own error: `fields.field(key)` and `fields.message(key)`. */
export type FieldProps = { field?: object; error?: ReactNode }
export function Reason({
  label = '변경 사유',
  optional = false,
  placeholder,
  value,
  field,
  error,
}: {
  label?: string
  placeholder?: string
  value?: string
  optional?: boolean
} & FieldProps) {
  return (
    <label htmlFor="staff-reason">
      {label}
      {optional ? ' (선택)' : ''}
      <Textarea
        id="staff-reason"
        name="reason"
        rows={3}
        placeholder={placeholder}
        defaultValue={value}
        {...field}
      />
      {error}
    </label>
  )
}
export function DateField({
  label,
  name,
  value,
  max,
  onChange,
  field,
  error,
}: {
  label: string
  name: string
  value?: string | null
  max?: string
  onChange?: (value: string) => void
} & FieldProps) {
  return (
    <label htmlFor={'staff-' + name}>
      {label}
      <Input
        id={'staff-' + name}
        name={name}
        type="date"
        max={max}
        defaultValue={value ?? ''}
        onChange={onChange && ((event) => onChange(event.target.value))}
        {...field}
      />
      {error}
    </label>
  )
}
export function Submit({
  label,
  error,
  busy,
  refresh,
  cancel,
  danger = false,
  disabled = false,
}: {
  label: string
  error: string
  busy: boolean
  refresh?: () => void
  cancel: () => void
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <>
      {alertFor(error)}
      {error && refresh && (
        <Button variant="secondary" onClick={refresh}>
          최신 정보 보기
        </Button>
      )}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={cancel}>
          취소
        </Button>
        <Button type="submit" disabled={disabled} variant={danger ? 'danger' : 'primary'} loading={busy}>
          {label}
        </Button>
      </div>
    </>
  )
}
/** What is recorded now beside what is asked for. */
export function RequestTimes({
  request: r,
  zone,
  dated = true,
}: {
  request: Correction
  zone: string
  dated?: boolean
}) {
  // Beside one day, a time asked for on another day has to say so.
  const recordedDay = r.missingDate ?? wallClock(r.originalStart ?? r.requestedStart, zone).slice(0, 10)
  const moved = wallClock(r.requestedStart, zone).slice(0, 10) !== recordedDay
  if (r.overtime && r.requestedEnd) {
    const minutes = (Date.parse(r.requestedEnd) - Date.parse(r.requestedStart)) / 60_000
    return (
      <div className="staff-pair">
        <div className="staff-summary">
          <strong>근무 기록</strong>
          <span>
            {r.originalStart
              ? shiftTimes(r.originalStart, r.originalEnd, zone, dated)
              : `${dated ? `${dayLabel(recordedDay)} ` : ''}출근 기록 없음`}
          </span>
        </div>
        <div className="staff-summary staff-proposed">
          <strong>연장근무</strong>
          <span>
            {shiftTimes(r.requestedStart, r.requestedEnd, zone, dated || moved)} · {duration(minutes)}
          </span>
        </div>
      </div>
    )
  }
  const day = dated ? `${dayLabel(r.missingDate ?? wallClock(r.requestedStart, zone))} ` : ''
  return (
    <div className="staff-pair">
      <div className="staff-summary">
        <strong>기존 기록</strong>
        {r.originalStart ? (
          <span>
            {r.requestedEnd
              ? recorded(r.originalStart, r.originalEnd, zone, dated)
              : clockedIn(r.originalStart, zone, dated)}
          </span>
        ) : (
          <>
            <span>{day + (r.missingDate ? '출근 누락' : '출근 기록 없음')}</span>
            {r.blockedAt && <small>{wallClock(r.blockedAt, zone).slice(11)}에 회사 밖이라 막힘</small>}
          </>
        )}
      </div>
      <div className="staff-summary staff-proposed">
        <strong>정정 요청</strong>
        <span>
          {r.requestedEnd
            ? shiftTimes(r.requestedStart, r.requestedEnd, zone, dated || moved)
            : clockedIn(r.requestedStart, zone, (dated || moved) && !r.blockedAt)}
        </span>
      </div>
    </div>
  )
}
export function RequestCard({
  request,
  zone,
  person,
  actorName,
  children,
}: {
  request: Correction
  zone: string
  person?: string
  actorName?: (id: string) => string
  children?: ReactNode
}) {
  const r = request
  return (
    <article className="staff-panel staff-request">
      <div className="staff-row">
        <div className="staff-inline">
          {person && <MemberAvatar memberId={r.memberId} name={person} tone="blue" />}
          <strong>{person ?? (r.overtime ? '연장근무 신청' : '근무 시각 정정')}</strong>
        </div>
        <StatusBadge
          name={({ pending: '검토 대기', approved: '승인', rejected: '반려' } as const)[r.status]}
        />
      </div>
      <RequestTimes request={r} zone={zone} />
      <div className="staff-stack staff-tight">
        <b>{r.overtime ? '사유' : '정정 사유'}</b>
        <p className="staff-reason">{r.reason}</p>
      </div>
      {r.decisionReason && (
        <p className="staff-note">
          {r.status === 'rejected' ? '반려 사유' : '처리 의견'} · {r.decisionReason}
        </p>
      )}
      <small>
        신청 {stamp(r.requestedAt, zone)}
        {r.decidedAt ? ' · 처리 ' + stamp(r.decidedAt, zone) : ''}
        {r.decidedBy && actorName && ' · ' + actorName(r.decidedBy)}
      </small>
      {children}
    </article>
  )
}
