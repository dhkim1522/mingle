import type { Schema } from '@mingle/contracts'
import { Button, Modal, Input, Notice, Select, Textarea } from '@mingle/ui'
import { Fragment, useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import {
  type BusinessProps,
  fieldHint,
  minutes,
  period,
  problem,
  type Readers,
  RefreshNotice,
  Route,
  unitLabels,
  useWrite,
  workLabels,
} from './business-common'
import { alertFor, read, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'
import { dayAt, instant, wallClock } from './workspace-data'

type DetailProps = BusinessProps & {
  readers: Readers
  close: () => void
  created: (id: string) => void
  previous?: Schema['Leave']
}
const weekdays = ['월', '화', '수', '목', '금', '토', '일']
function minute(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}
function clock(offset: number) {
  return String(Math.floor(offset / 60) % 24).padStart(2, '0') + ':' + String(offset % 60).padStart(2, '0')
}
function localTime(date: string, offset: number) {
  return dayAt(date, Math.floor(offset / 1440)) + 'T' + clock(offset)
}
// Rejections that blame the requested period. The start field is where people change it.
const leaveCodes = {
  INVALID_LEAVE_PERIOD: ['start', fieldHint.INVALID_LEAVE_PERIOD],
  LEAVE_OVERLAP: ['start', fieldHint.LEAVE_OVERLAP],
} as const
function partsFor(unit: Schema['LeaveUnit']) {
  return unit === 'halfDay' ? 2 : unit === 'quarterDay' ? 4 : 0
}
// These choices are conveniences. The server verifies every submitted interval.
function segments(schedule: Schema['Schedule'], parts: number) {
  const start = minute(schedule.window.start)
  const end = minute(schedule.window.end) + (schedule.window.endsNextDay ? 1440 : 0)
  const breaks = schedule.breaks.map((b) => {
    const offset = minute(b.start) < start ? 1440 : 0
    return { start: minute(b.start) + offset, end: minute(b.end) + offset + (b.endsNextDay ? 1440 : 0) }
  })
  const slots = Array.from({ length: end - start }, (_, i) => start + i).filter(
    (m) => !breaks.some((b) => m >= b.start && m < b.end),
  )
  if (!slots.length || slots.length % parts) return []
  const duration = slots.length / parts
  return Array.from({ length: parts }, (_, i) => ({
    start: slots[i * duration],
    end: slots[(i + 1) * duration - 1] + 1,
    duration,
  }))
}
// An overnight shift's last slots belong to the day the shift started.
function shiftDay(from: string, wholeDay: boolean, hours: Schema['Schedule']['window']) {
  const date = from.slice(0, 10)
  return date && !wholeDay && hours.endsNextDay && from.slice(11) < hours.start ? dayAt(date, -1) : date
}
function arrange(
  day: string,
  unit: Schema['LeaveUnit'],
  schedule: Schema['Schedule'],
  index = 0,
  lastDay = day,
) {
  const slot = segments(schedule, partsFor(unit))[index]
  return {
    from: slot ? localTime(day, slot.start) : day + 'T' + schedule.window.start,
    to: unit === 'day' ? lastDay + 'T' + schedule.window.end : slot ? localTime(day, slot.end) : '',
  }
}
/**
 * The earlier request under the current policy. A retired unit or schedule is replaced only when one is
 * left. A retired leave type never is, because it decides which balance pays.
 */
function reopen(old: Schema['LeavePeriod'], zone: string, { work, leave }: Readers['policies']) {
  const keep = <T,>(value: T, list: T[] = []) =>
    !list.includes(value) && list.length === 1 ? list[0] : value
  const unit = keep(old.unit, leave?.enabledUnits)
  const mode =
    old.workMode &&
    keep(
      old.workMode,
      work?.schedules.map((s) => s.mode),
    )
  const from = wallClock(old.startsAt, zone)
  const end = wallClock(old.endsAt, zone)
  // Read from the request itself: its schedule may be gone, and another one can end on a different day.
  const endsNextDay = end.slice(11) <= from.slice(11)
  const to = old.unit === 'day' && endsNextDay ? dayAt(end.slice(0, 10), -1) + 'T00:00' : end
  const schedule = work?.schedules.find((s) => s.mode === mode)
  const confirm = unit !== old.unit || mode !== old.workMode
  const kept = { type: old.leaveType, unit, mode, from, to, confirm }
  if (unit === old.unit) return kept
  // Part of a shift is never more than one day off, even when it ran past midnight.
  if (!schedule) return unit === 'day' ? { ...kept, to: from } : kept
  const day = mode === old.workMode ? shiftDay(from, old.unit === 'day', schedule.window) : from.slice(0, 10)
  return { type: old.leaveType, unit, mode, confirm, ...arrange(day, unit, schedule) }
}

const typeLabel = (type: NonNullable<Schema['Policies']['leave']>['leaveTypes'][number]) =>
  type.name +
  (type.paid === undefined ? '' : type.paid ? ' · 유급' : ' · 무급') +
  (type.usesBalance ? ' · 잔액 차감' : ' · 차감 없음')
const shiftLabel = ({ mode, window }: Schema['Schedule']) =>
  `${workLabels[mode]} · ${window.start} – ${window.endsNextDay ? '다음 날 ' : ''}${window.end}`

const lastDayOrder = '마지막 날을 시작일과 같거나 이후로 선택해 주세요.'
const endOrder = '종료 시간을 시작 시간보다 늦게 입력해 주세요.'
export function LeaveForm({
  client,
  session,
  readers: { policies, retryRefresh, people },
  close,
  created,
  previous,
}: DetailProps) {
  const { work, leave } = policies
  const old = previous?.period
  const zone = session.timeZone
  const [initial] = useState(() => old && reopen(old, zone, policies))
  const [selectedType, selectType] = useState(initial?.type ?? leave?.leaveTypes[0]?.code)
  const [selectedUnit, change] = useState(initial?.unit ?? leave?.enabledUnits[0])
  const [selectedMode, selectMode] = useState(initial ? initial.mode : work?.schedules[0]?.mode)
  const [confirmSlot, requireSlot] = useState(initial?.confirm ?? false)
  // A field that was picked from stays a field, so it never turns into text under the person's focus.
  const [picked, pick] = useState({ type: false, unit: false, shift: false })
  const clearedSlot = useRef<number | undefined>(undefined)
  const unit =
    selectedUnit && leave?.enabledUnits.includes(selectedUnit) ? selectedUnit : leave?.enabledUnits[0]
  const schedule = work?.schedules.find((s) => s.mode === selectedMode) ?? work?.schedules[0]
  const [from, setFrom] = useState(initial?.from ?? '')
  const [to, setTo] = useState(initial?.to ?? '')
  const [preview, setPreview] = useState<{ summary: Schema['Preview']; input: Schema['LeaveInput'] }>()
  const summaryPanel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!preview) return
    summaryPanel.current?.focus({ preventScroll: true })
    summaryPanel.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [preview])
  const send = useWrite(client)
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'type' | 'unit' | 'shift' | 'date' | 'slot' | 'start' | 'end'>('biz-leave')
  if (!work || !leave || !unit || !schedule)
    return (
      <Modal title="휴가 신청" open onOpenChange={close}>
        <Notice tone="warning">현재 근무·휴가 정책을 확인할 수 없어요. 관리자에게 문의해 주세요.</Notice>
      </Modal>
    )
  const { window: hours, mode } = schedule
  const typeOf = (code?: string) => leave.leaveTypes.find((type) => type.code === code)
  // The policy no longer offers these selections. The person picks again, never the list order.
  const missing = {
    type: !!selectedType && !typeOf(selectedType),
    unit: !!selectedUnit && selectedUnit !== unit,
    shift: !!selectedMode && selectedMode !== mode,
  }
  const retired =
    old &&
    [
      !typeOf(old.leaveType) && (previous?.leaveTypeName ?? '휴가 종류'),
      !leave.enabledUnits.includes(old.unit) && unitLabels[old.unit],
      old.workMode && !work.schedules.some((s) => s.mode === old.workMode) && workLabels[old.workMode],
    ].filter(Boolean)
  const split = partsFor(unit)
  const choices = split ? segments(schedule, split) : []
  const full = unit === 'day'
  // A single choice reads as text. A retired selection stays a field until the person picks again, and so
  // does a unit this shift cannot use, so its error has a place.
  const oneType =
    leave.leaveTypes.length === 1 && !missing.type && !picked.type ? leave.leaveTypes[0] : undefined
  const oneUnit =
    leave.enabledUnits.length === 1 && !missing.unit && !picked.unit && !(split > 0 && !choices.length)
  const oneShift = work.schedules.length === 1 && !missing.shift && !picked.shift
  const settled = [
    ...(oneType ? [['휴가 종류', typeLabel(oneType)]] : []),
    ...(oneUnit ? [['신청 단위', unitLabels[unit]]] : []),
    ...(oneShift ? [['기준 근무표', shiftLabel(schedule)]] : []),
  ]
  const wholeDay = (selectedUnit ?? unit) === 'day'
  // Without its own schedule the earlier time cannot be placed in a shift, so its calendar date stays.
  const presetDate = missing.shift ? from.slice(0, 10) : shiftDay(from, wholeDay, hours)
  const selectedSlot = presetDate
    ? choices.findIndex(
        (slot) => from === localTime(presetDate, slot.start) && to === localTime(presetDate, slot.end),
      )
    : -1
  function changePeriod(nextUnit: Schema['LeaveUnit'], nextSchedule: Schema['Schedule']) {
    clearedSlot.current = undefined
    // A slot carried over from another schedule or a retired choice is only a suggestion.
    requireSlot(
      confirmSlot ||
        missing.unit ||
        missing.shift ||
        Boolean(presetDate && partsFor(nextUnit) && nextSchedule.mode !== mode),
    )
    setPreview(undefined)
    action.setError('')
    if (!presetDate) {
      setTo('')
      return
    }
    const index = selectedSlot < 0 ? 0 : Math.floor((selectedSlot * partsFor(nextUnit)) / split)
    const lastDay = wholeDay && to ? to.slice(0, 10) : presetDate
    const next = arrange(presetDate, nextUnit, nextSchedule, index, lastDay)
    setFrom(next.from)
    setTo(next.to)
  }
  const fresh =
    preview &&
    preview.summary.leavePolicyVersion === leave.version &&
    preview.summary.workPolicyVersion === work.version
  function submit(values: FormData) {
    const firstDay = read(values, 'start')
    const lastDay = read(values, 'end')
    const startsAt = firstDay && instant(full ? `${firstDay}T${hours.start}` : firstDay, zone)
    const endsAt =
      lastDay && instant(full ? `${dayAt(lastDay, hours.endsNextDay ? 1 : 0)}T${hours.end}` : lastDay, zone)
    // Split units take the date and slot above, which fill the start and end below.
    const noDate = split > 0 && choices.length > 0 && !presetDate
    if (
      !fresh &&
      !fields.check({
        type: missing.type && '휴가 종류를 선택해 주세요.',
        shift: missing.shift && '기준 근무표를 선택해 주세요.',
        unit: missing.unit
          ? '신청 단위를 선택해 주세요.'
          : split > 0 && !choices.length && '이 근무표에서 쓸 수 있는 신청 단위를 선택해 주세요.',
        date: noDate && '근무 시작일을 선택해 주세요.',
        slot:
          confirmSlot &&
          choices.length > 0 &&
          !missing.unit &&
          !missing.shift &&
          '휴가 구간을 다시 선택해 주세요.',
        start: !noDate && !firstDay && (full ? '시작일을 선택해 주세요.' : '시작 시간을 입력해 주세요.'),
        end: noDate
          ? undefined
          : !lastDay
            ? full
              ? '마지막 날을 선택해 주세요.'
              : '종료 시간을 입력해 주세요.'
            : startsAt && endsAt && startsAt >= endsAt && (full ? lastDayOrder : endOrder),
      })
    )
      return
    void action.run(async () => {
      try {
        if (fresh && preview) {
          // Use a separate request so an interrupted draft save can still reuse
          // its original command key after checking the balance a second time.
          const summary = await client.request<Schema['Preview']>('/me/leave-preview', {
            method: 'POST',
            body: preview.input.period,
          })
          if (
            summary.workPolicyVersion !== preview.input.workPolicyVersion ||
            summary.leavePolicyVersion !== preview.input.leavePolicyVersion
          ) {
            setPreview(undefined)
            action.setError('근무 또는 휴가 정책이 바뀌었어요. 새 기준으로 예상 시간을 다시 확인해 주세요.')
            window.dispatchEvent(new Event('mingle:business'))
            return
          }
          if (
            summary.remainingAfter !== preview.summary.remainingAfter ||
            JSON.stringify(summary.balances) !== JSON.stringify(preview.summary.balances) ||
            summary.workdays !== preview.summary.workdays ||
            summary.minutesToDebit !== preview.summary.minutesToDebit ||
            summary.scheduledMinutes !== preview.summary.scheduledMinutes
          ) {
            setPreview({ ...preview, summary })
            action.setError('휴가 내역이 바뀌었어요. 신청 시간과 남은 휴가를 다시 확인해 주세요.')
            return
          }
          const result = await send<Schema['Leave']>('/me/leaves', preview.input)
          created(result.approvalId)
          return
        }
        if (!unit || !startsAt || !endsAt) {
          fields.show('start', '근무 시간 안에서 시작 시간과 종료 시간을 순서대로 입력해 주세요.')
          return
        }
        const period: Schema['LeavePeriod'] = {
          leaveType: read(values, 'type'),
          unit,
          workMode: mode,
          startsAt,
          endsAt,
        }
        const reason = read(values, 'reason')
        const summary = await client.request<Schema['Preview']>('/me/leave-preview', {
          method: 'POST',
          body: period,
        })
        if (summary.workPolicyVersion !== work?.version || summary.leavePolicyVersion !== leave?.version)
          window.dispatchEvent(new Event('mingle:business'))
        setPreview({
          summary,
          input: {
            period,
            ...(reason ? { reason } : {}),
            workPolicyVersion: summary.workPolicyVersion,
            leavePolicyVersion: summary.leavePolicyVersion,
          },
        })
      } catch (e) {
        if (fields.fromApi(e, leaveCodes)) {
          setPreview(undefined)
          return
        }
        action.setError(problem(e))
        if (e instanceof ApiError && [409, 412].includes(e.status)) {
          setPreview(undefined)
          window.dispatchEvent(new Event('mingle:business'))
        }
      }
    })
  }
  return (
    <Modal
      title="휴가 신청"
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <RefreshNotice retry={retryRefresh} />
      <form className="biz-form" onChangeCapture={guard.markEdited} onSubmit={submitted(submit)} noValidate>
        {previous && (
          <Notice>
            {previous.cancelledAt
              ? '기존 휴가는 취소됐어요. 변경할 날짜와 신청 정보를 확인하고 새 결재를 올려 주세요.'
              : '기존 신청은 그대로 두고 현재 정책으로 다시 계산해요. 파일과 결재선을 다시 확인해 주세요.'}
          </Notice>
        )}
        {!!retired?.length && (
          <Notice tone="warning">
            이전 신청의 {retired.join(', ')} 항목은 이제 쓸 수 없어요. 신청 내용을 다시 확인해 주세요.
          </Notice>
        )}
        <fieldset disabled={!!fresh || action.busy} className="biz-stack">
          {settled.length > 0 && (
            <dl className="biz-facts">
              {settled.map(([label, value]) => (
                <Fragment key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>
          )}
          {oneType && <input type="hidden" name="type" value={oneType.code} />}
          {!(oneType && oneUnit) && (
            <div className={oneType || oneUnit ? undefined : 'biz-pair'}>
              {!oneType && (
                <label htmlFor="biz-leave-type">
                  휴가 종류
                  <Select
                    id="biz-leave-type"
                    name="type"
                    value={missing.type ? '' : (selectedType ?? leave.leaveTypes[0]?.code)}
                    onChange={(e) => {
                      pick({ ...picked, type: true })
                      selectType(e.target.value)
                    }}
                    {...fields.field('type')}
                  >
                    {missing.type && (
                      <option value="" disabled>
                        휴가 종류 선택
                      </option>
                    )}
                    {leave.leaveTypes.map((type) => (
                      <option key={type.code} value={type.code}>
                        {typeLabel(type)}
                      </option>
                    ))}
                  </Select>
                  {fields.message('type')}
                </label>
              )}
              {!oneUnit && (
                <label htmlFor="biz-leave-unit">
                  신청 단위
                  <Select
                    id="biz-leave-unit"
                    value={missing.unit ? '' : unit}
                    onChange={(e) => {
                      const next = e.target.value as Schema['LeaveUnit']
                      pick({ ...picked, unit: true })
                      change(next)
                      changePeriod(next, schedule)
                    }}
                    {...fields.field('unit')}
                  >
                    {missing.unit && (
                      <option value="" disabled>
                        신청 단위 선택
                      </option>
                    )}
                    {leave.enabledUnits.map((key) => (
                      <option key={key} value={key}>
                        {unitLabels[key]}
                      </option>
                    ))}
                  </Select>
                  {fields.message('unit')}
                </label>
              )}
            </div>
          )}
          {!oneShift && (
            <label htmlFor="biz-leave-shift">
              기준 근무표
              <Select
                id="biz-leave-shift"
                value={missing.shift ? '' : mode}
                {...fields.field('shift')}
                onChange={(e) => {
                  fields.clear('shift')
                  const next = work.schedules.find((s) => s.mode === e.target.value)
                  fields.clear('unit')
                  if (!next) return
                  pick({ ...picked, shift: true })
                  selectMode(next.mode)
                  changePeriod(unit, next)
                }}
              >
                {missing.shift && (
                  <option value="" disabled>
                    근무표 선택
                  </option>
                )}
                {work.schedules.map((s) => (
                  <option key={s.mode} value={s.mode}>
                    {shiftLabel(s)}
                  </option>
                ))}
              </Select>
              {fields.message('shift')}
            </label>
          )}
          <small>
            {zone} 기준
            {work.workdays &&
              ` · 근무 요일 ${weekdays.filter((_, i) => work.workdays?.includes(i + 1)).join('·')}`}
            {schedule.breaks.length > 0 &&
              ` · 휴게 ${schedule.breaks.map((b) => b.start + '–' + b.end).join(', ')}`}
          </small>
          {split > 0 &&
            (choices.length ? (
              <div className="biz-stack">
                <small>휴게 시간 제외 · 구간당 {minutes(choices[0].duration)}</small>
                <label htmlFor="biz-leave-date">
                  근무 시작일
                  <Input
                    id="biz-leave-date"
                    type="date"
                    value={presetDate}
                    {...fields.field('date')}
                    onChange={(e) => {
                      const date = e.target.value
                      if (!date && selectedSlot >= 0) clearedSlot.current = selectedSlot
                      const slot =
                        choices[selectedSlot < 0 ? (clearedSlot.current ?? 0) : selectedSlot] ?? choices[0]
                      if (date) clearedSlot.current = undefined
                      // Preserve the shift-relative segment even for overnight leave.
                      if (selectedSlot < 0 && presetDate && date) requireSlot(true)
                      setFrom(date ? localTime(date, slot.start) : '')
                      setTo(date ? localTime(date, slot.end) : '')
                    }}
                  />
                  {fields.message('date')}
                </label>
                <div className="biz-slots">
                  {choices.map((slot, i) => (
                    <Button
                      {...(i === 0 ? fields.field('slot') : undefined)}
                      key={slot.start}
                      aria-pressed={!confirmSlot && selectedSlot === i}
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const date = presetDate
                        if (missing.shift) return fields.show('shift', '기준 근무표를 선택해 주세요.')
                        if (missing.unit) return fields.show('unit', '신청 단위를 선택해 주세요.')
                        if (!date) return fields.show('date', '근무 시작일을 먼저 선택해 주세요.')
                        fields.clear('slot')
                        requireSlot(false)
                        setFrom(localTime(date, slot.start))
                        setTo(localTime(date, slot.end))
                      }}
                    >
                      <span>{i + 1}구간</span>
                      <span>
                        {slot.start >= 1440 ? '다음 날 ' : ''}
                        {clock(slot.start)}–{slot.start < 1440 && slot.end >= 1440 ? '다음 날 ' : ''}
                        {clock(slot.end)}
                      </span>
                    </Button>
                  ))}
                </div>
                {fields.message('slot')}
              </div>
            ) : (
              <small>이 근무표에서는 쓸 수 없는 단위예요. 다른 신청 단위를 선택해 주세요.</small>
            ))}
          <div className="biz-pair">
            <label htmlFor="biz-leave-start">
              {full ? '시작일' : '시작 시간'}
              <Input
                key={`from${full}`}
                value={full ? from.slice(0, 10) : from}
                onChange={(e) => {
                  const date = e.target.value
                  requireSlot(false)
                  setFrom(full && date ? date + 'T' + hours.start : date)
                  if (full && date && (!to || date > to.slice(0, 10))) setTo(date + 'T' + hours.end)
                }}
                type={full ? 'date' : 'datetime-local'}
                id="biz-leave-start"
                name="start"
                {...fields.field('start')}
              />
              {fields.message('start')}
            </label>
            <label htmlFor="biz-leave-end">
              {full ? '마지막 날' : '종료 시간'}
              <Input
                key={`to${full}`}
                value={full ? to.slice(0, 10) : to}
                min={full ? from.slice(0, 10) : undefined}
                onChange={(e) => {
                  requireSlot(false)
                  setTo(full && e.target.value ? e.target.value + 'T' + hours.end : e.target.value)
                }}
                type={full ? 'date' : 'datetime-local'}
                id="biz-leave-end"
                name="end"
                {...fields.field('end', {
                  with: ['start'],
                  late: (ended, other) => {
                    const began = other('start')
                    return !!began && (full ? ended < began && lastDayOrder : ended <= began && endOrder)
                  },
                })}
              />
              {fields.message('end')}
            </label>
          </div>
          {full && schedule.window.endsNextDay && <small>야간 근무는 출근일을 선택해 주세요.</small>}
          {!full && !split && !!schedule.breaks.length && <small>휴게 시간은 제외돼요.</small>}
          <label htmlFor="biz-leave-reason">
            신청 사유 (선택)
            <Textarea id="biz-leave-reason" name="reason" defaultValue={previous?.reason} rows={3} />
          </label>
        </fieldset>
        {fresh && preview && (
          <div className="biz-inset" tabIndex={-1} ref={summaryPanel}>
            <p>{period(preview.input.period.startsAt, preview.input.period.endsAt, zone)}</p>
            {full && preview.summary.workdays && (
              <strong>신청 일수 · {preview.summary.workdays}근무일</strong>
            )}
            {preview.summary.scheduledMinutes !== undefined && (
              <strong>휴게 제외 신청 시간 · {minutes(preview.summary.scheduledMinutes)}</strong>
            )}
            <strong>예상 차감 시간 · {minutes(preview.summary.minutesToDebit)}</strong>
            {preview.summary.balances && preview.summary.balances.length > 1 ? (
              preview.summary.balances.map((balance) => (
                <p key={balance.fromDate}>
                  {balance.fromDate} – {dayAt(balance.untilDate, -1)}
                  <br />
                  차감 {minutes(balance.minutesToDebit)} · 승인 후 잔액 {minutes(balance.remainingAfter)}
                </p>
              ))
            ) : (
              <p>
                {preview.summary.remainingAfter === null
                  ? '잔액을 차감하지 않는 휴가예요.'
                  : `승인 후 예상 잔액 · ${minutes(preview.summary.remainingAfter)}`}
              </p>
            )}
            {policies.approval?.leaveDefault ? (
              <>
                <b>예정 결재선</b>
                <Route stages={policies.approval.leaveDefault.stages} people={people} />
                <p>초안에서 결재자를 변경할 수 있어요.</p>
              </>
            ) : (
              <p>결재자는 초안에서 선택해요.</p>
            )}
            <Notice tone="success">최종 승인 후에 차감량과 일정이 반영돼요.</Notice>
          </div>
        )}
        {preview && !fresh && (
          <Notice tone="warning">기준이 바뀌었어요. 예상 시간을 다시 확인해 주세요.</Notice>
        )}
        {alertFor(action.error)}
        <div className="mx-actions">
          {!fresh && (
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
              취소
            </Button>
          )}
          {fresh && (
            <Button
              variant="secondary"
              disabled={action.busy}
              onClick={() => {
                setPreview(undefined)
                action.setError('')
              }}
            >
              입력 수정
            </Button>
          )}
          <Button type="submit" loading={action.busy}>
            {fresh ? '초안 만들기' : '예상 시간 확인'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
