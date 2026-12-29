import type { Schema } from '@mingle/contracts'
import { Modal, TimeInput, toast } from '@mingle/ui'
import { type ReactNode, useCallback, useState } from 'react'
import { ApiError } from './api'
import { useWrite } from './business-common'
import { Loading, read, submitted, useAction, useDiscardGuard, useLoad } from './controls'
import { useFieldErrors } from './field-errors'
import { end, start } from './staff-clock'
import {
  DateField,
  dayName,
  problem,
  Reason,
  type Shift,
  type StaffProps,
  Submit,
  shiftTimes,
} from './staff-common'
import { reviewedBy } from './staff-times'
import { dayAt, instant, wallClock } from './workspace-data'

/** The approved leave that explains why a day ended before the planned time. */
export function leaveText({ unit, leaveTypeName }: NonNullable<Shift['leave']>, from: string, until: string) {
  if (unit === 'day') return leaveTypeName
  if (unit === 'hour') return '시간 휴가'
  if (unit === 'quarterDay') return '반반차'
  // Night work has no morning and afternoon.
  return from.slice(0, 10) === until.slice(0, 10) && from.slice(11) < '12:00' ? '오후 반차' : '반차'
}

type Request = Schema['CorrectionRequest']
/** The work day a request is about. One from a blocked clock-in knows only when that was. */
export const dayOf = (r: Request, zone: string) =>
  r.missingDate ?? wallClock(r.originalStart ?? r.blockedAt ?? r.requestedStart, zone).slice(0, 10)
/** What was asked for, and only the part still `within` the record if that has changed since. */
export function minutesOf({ requestedStart, requestedEnd }: Request, within?: Shift['overtimeOffer']) {
  if (!requestedEnd) return 0
  const from = Math.max(Date.parse(requestedStart), Date.parse(within?.startsAt ?? requestedStart))
  const until = Math.min(Date.parse(requestedEnd), Date.parse(within?.endsAt ?? requestedEnd))
  return Math.max(0, (until - from) / 60_000)
}
/** The last overtime request of a day that can be asked for again, when it was turned down. Newest come first. */
export function refusedOf(requests: Request[], shift: Shift) {
  const askable = shift.overtimeOffer || shift.autoEndsAt
  const last = askable ? requests.find((r) => r.overtime && r.shiftId === shift.id) : undefined
  return last?.status === 'rejected' ? last : undefined
}

export type OvertimeProps = StaffProps & {
  shift: Shift
  offer: NonNullable<Shift['overtimeOffer']>
  refused?: Request
  reviewer: Schema['ShiftReviewer']
  saved: () => void
  close: () => void
  /** The date field, where the day can still be changed. It stands in for the name of the day. */
  pick?: ReactNode
}
/** Everything but the reason is filled in, and after a refusal that is too. The times can only be made shorter. */
export function OvertimeForm({
  client,
  session,
  shift,
  offer,
  refused,
  reviewer,
  saved,
  close,
  pick,
  action,
  guard,
}: OvertimeProps & { action: ReturnType<typeof useAction>; guard: ReturnType<typeof useDiscardGuard> }) {
  const write = useWrite(client)
  const fields = useFieldErrors<'start' | 'end' | 'reason'>('staff-overtime')
  const zone = session.timeZone
  const day = wallClock(start(shift), zone).slice(0, 10)
  const from = wallClock(offer.startsAt, zone)
  const until = wallClock(offer.endsAt, zone)
  const [typed, type] = useState(() => {
    // Times asked for against an older record may no longer fit this one.
    const again =
      refused?.requestedEnd &&
      Date.parse(refused.originalStart ?? '') === Date.parse(start(shift)) &&
      Date.parse(refused.originalEnd ?? '') === Date.parse(end(shift) ?? '') &&
      Date.parse(refused.requestedStart) >= Date.parse(offer.startsAt) &&
      Date.parse(refused.requestedEnd) <= Date.parse(offer.endsAt)
        ? [wallClock(refused.requestedStart, zone), wallClock(refused.requestedEnd, zone)]
        : [from, until]
    return { start: again[0].slice(11), end: again[1].slice(11) }
  })
  // Only one day puts a typed time inside the offered hours. A full day apart, the start takes the first.
  const wall = (key: 'start' | 'end', time: string) => {
    const days = [from.slice(0, 10), dayAt(from.slice(0, 10), 1)]
    const inside = days.map((date) => `${date}T${time}`).filter((at) => time && at >= from && at <= until)
    return key === 'start' ? inside[0] : inside[inside.length - 1]
  }
  const other = (at: string) => (at.slice(0, 10) === day ? '' : '다음 날 ')
  const outside = `${other(from)}${from.slice(11)}부터 ${other(until)}${until.slice(11)}까지만 신청할 수 있어요.`
  const time = (key: 'start' | 'end', label: string) => (
    <label htmlFor={`overtime-${key}`}>
      {label}
      {other(wall(key, typed[key]) ?? day) && ' · 다음 날'}
      <TimeInput
        id={`overtime-${key}`}
        name={key}
        value={typed[key]}
        onChange={(value) => type((now) => ({ ...now, [key]: value }))}
        {...fields.field(key, {
          ...(key === 'end' ? { with: ['start'] as const } : {}),
          late: (value, field) => {
            const at = wall(key, value)
            if (!at) return outside
            const first = key === 'end' && wall('start', field('start'))
            return first && first >= at && '종료 시각은 시작 시각보다 늦게 입력해 주세요.'
          },
        })}
      />
      {fields.message(key)}
    </label>
  )
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        const valid = fields.check({
          start: !typed.start && '시작 시각을 입력해 주세요.',
          end: !typed.end && '종료 시각을 입력해 주세요.',
          reason: !reason && '사유를 입력해 주세요.',
        })
        if (!valid) return
        try {
          await write(
            `/me/shifts/${shift.id}/overtime-requests`,
            {
              startsAt: instant(wall('start', typed.start), zone),
              endsAt: instant(wall('end', typed.end), zone),
              reason,
            },
            shift.etag,
          )
          toast.success('연장근무를 신청했어요.')
          saved()
        } catch (e) {
          if (!fields.fromApi(e, { OUTSIDE_OVERTIME: ['end', outside] })) action.setError(problem(e, true))
        }
      }),
  )
  return (
    <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
      {pick}
      <div className="staff-summary">
        {!pick && <strong>{dayName(day)}</strong>}
        <small>근무 {shiftTimes(start(shift), end(shift) ?? null, zone, false)}</small>
        {offer.plannedStart && offer.plannedEnd && (
          <small>예정 {shiftTimes(offer.plannedStart, offer.plannedEnd, zone, false)}</small>
        )}
      </div>
      {refused?.decisionReason && (
        <div className="staff-summary">
          <strong>반려 사유</strong>
          <small className="staff-plain">{refused.decisionReason}</small>
        </div>
      )}
      <div className="staff-pair staff-times">
        {time('start', '시작')}
        {time('end', '종료')}
      </div>
      <Reason
        label="사유"
        value={refused?.reason}
        field={fields.field('reason', { limit: 1000 })}
        error={fields.message('reason')}
      />
      <small className="mx-muted">{reviewedBy(reviewer)} 승인하면 연장근무로 기록돼요.</small>
      <Submit label="신청" {...action} refresh={close} cancel={() => guard.request(close)} />
    </form>
  )
}

/** Opened right after clocking out. An earlier day has the same form in its record. */
export function OvertimeDialog(props: OvertimeProps) {
  const guard = useDiscardGuard()
  const action = useAction()
  return (
    <Modal
      open
      title="연장근무 신청"
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(props.close)
      }}
    >
      {guard.dialog}
      <OvertimeForm {...props} action={action} guard={guard} />
    </Modal>
  )
}

type DayProps = StaffProps & {
  /** The day to start from. Empty leaves the choice open. */
  day: string
  today: string
  requests: Request[]
  reviewer: Schema['ShiftReviewer']
  saved: () => void
  close: () => void
}
const codes = {
  CONFLICT: ['date', '이 날은 연장근무를 신청할 수 없어요. 다른 날을 선택해 주세요.'],
  INVALID_SHIFT: ['end', '종료 시각은 지금보다 이른 시각으로 입력해 주세요.'],
  OUTSIDE_OVERTIME: ['start', '근무 시간과 겹쳐요. 근무 시간 밖의 시각으로 입력해 주세요.'],
  SHIFT_OVERLAP: ['start', '다른 근무 기록이나 신청과 겹쳐요. 겹치지 않는 시각으로 입력해 주세요.'],
} as const
/**
 * Overtime where the clock-out records itself. No record shows how long someone stayed, so they pick the day and
 * type the hours. `fixed` keeps the day whose record was opened.
 */
export function DayOvertimeForm({
  fixed = false,
  ...props
}: DayProps & {
  fixed?: boolean
  action: ReturnType<typeof useAction>
  guard: ReturnType<typeof useDiscardGuard>
}) {
  const { client, session, day, today, requests, reviewer, saved, close, action, guard } = props
  const write = useWrite(client)
  const zone = session.timeZone
  const fields = useFieldErrors<'date' | 'start' | 'end' | 'reason'>('staff-day-overtime')
  const [date, choose] = useState(day)
  const [typed, type] = useState<{ start?: string; end?: string }>({})
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) =>
        date
          ? (await client.list<Shift>(`/me/shifts?from=${date}&to=${dayAt(date, 1)}`, { signal })).filter(end)
          : [],
      [client, date],
    ),
  )
  const shift = data?.[0]
  const asked = requests.filter((r) => dayOf(r, zone) === date)
  const latest = asked.find((r) => r.overtime)
  const refused = latest?.status === 'rejected' ? latest : undefined
  const known = (at?: string | null) => (at ? wallClock(at, zone).slice(11) : '')
  const shown = {
    start: typed.start ?? known(refused?.requestedStart ?? (shift && end(shift))),
    end: typed.end ?? known(refused?.requestedEnd),
  }
  // Hours that pass midnight end on the next day. After night work they may begin there too.
  const ended = shift && wallClock(end(shift) ?? '', zone)
  const begins = (time: string) =>
    shift && ended && ended.slice(0, 10) > date && time >= ended.slice(11) && time < known(start(shift))
      ? dayAt(date, 1)
      : date
  const wall = (key: 'start' | 'end', time: string, from: string = shown.start) => {
    const first = begins(key === 'start' ? time : from)
    return `${key === 'end' && time <= from ? dayAt(first, 1) : first}T${time}`
  }
  const pick = fixed ? undefined : (
    <DateField
      label="날짜"
      name="overtime-date"
      value={date}
      max={today}
      onChange={(value) => {
        type(({ end }) => ({ end }))
        choose(value)
      }}
      field={fields.field('date', {
        late: (value) =>
          value > today
            ? '오늘까지의 날짜를 선택해 주세요.'
            : requests.some((r) => r.status === 'pending' && dayOf(r, zone) === value) &&
              '승인을 기다리는 요청이 있어요. 다른 날을 선택해 주세요.',
      })}
      error={fields.message('date')}
    />
  )
  const time = (key: 'start' | 'end', label: string) => (
    <label htmlFor={`overtime-${key}`}>
      {label}
      {date && shown[key] && wall(key, shown[key]).slice(0, 10) !== date && ' · 다음 날'}
      <TimeInput
        id={`overtime-${key}`}
        name={key}
        value={shown[key]}
        onChange={(value) => type((now) => ({ ...now, [key]: value }))}
        {...fields.field(
          key,
          key === 'start'
            ? {}
            : {
                with: ['start'],
                late: (value, field) => {
                  const from = field('start')
                  if (!date || !from || !value) return false
                  if (from === value) return '종료 시각은 시작 시각보다 늦게 입력해 주세요.'
                  return (
                    Date.parse(instant(wall('end', value, from), zone) ?? '') > Date.now() &&
                    codes.INVALID_SHIFT[1]
                  )
                },
              },
        )}
      />
      {fields.message(key)}
    </label>
  )
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        const valid = fields.check({
          date: !date && '날짜를 선택해 주세요.',
          start: !shown.start && '시작 시각을 입력해 주세요.',
          end: !shown.end && '종료 시각을 입력해 주세요.',
          reason: !reason && '사유를 입력해 주세요.',
        })
        if (!valid) return
        try {
          await write('/me/overtime-requests', {
            date,
            startsAt: instant(wall('start', shown.start), zone),
            endsAt: instant(wall('end', shown.end), zone),
            reason,
          })
          toast.success('연장근무를 신청했어요.')
          saved()
        } catch (e) {
          if (fixed && e instanceof ApiError && e.code === 'CONFLICT') action.setError(problem(e, true))
          else if (!fields.fromApi(e, codes)) action.setError(problem(e, true))
        }
      }),
  )
  // A day off worked with both buttons has its own hours to choose from.
  if (shift?.overtimeOffer)
    return <OvertimeForm {...props} pick={pick} shift={shift} offer={shift.overtimeOffer} refused={refused} />
  return (
    <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
      {pick}
      {error ? (
        <Loading error={error} reload={reload} />
      ) : (
        (fixed || shift) && (
          <div className="staff-summary">
            {fixed && <strong>{dayName(date)}</strong>}
            {shift && <small>근무 {shiftTimes(start(shift), end(shift) ?? null, zone, false)}</small>}
          </div>
        )
      )}
      {refused?.decisionReason && (
        <div className="staff-summary">
          <strong>반려 사유</strong>
          <small className="staff-plain">{refused.decisionReason}</small>
        </div>
      )}
      <div className="staff-pair staff-times">
        {time('start', '시작')}
        {time('end', '종료')}
      </div>
      <Reason
        key={refused?.id}
        label="사유"
        value={refused?.reason}
        field={fields.field('reason', { limit: 1000 })}
        error={fields.message('reason')}
      />
      <small className="mx-muted">{reviewedBy(reviewer)} 승인하면 연장근무로 기록돼요.</small>
      <Submit label="신청" {...action} refresh={close} cancel={() => guard.request(close)} />
    </form>
  )
}

export function DayOvertimeDialog(props: DayProps) {
  const guard = useDiscardGuard()
  const action = useAction()
  return (
    <Modal
      open
      title="연장근무 신청"
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(props.close)
      }}
    >
      {guard.dialog}
      <DayOvertimeForm {...props} action={action} guard={guard} />
    </Modal>
  )
}
