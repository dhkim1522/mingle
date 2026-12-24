import type { Schema } from '@mingle/contracts'
import { Button, Modal, Input, Notice, Select, Textarea } from '@mingle/ui'
import { useEffect, useRef, useState } from 'react'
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
  const previousStart = old ? wallClock(old.startsAt, zone) : ''
  const previousEnd = old ? wallClock(old.endsAt, zone) : ''
  const [selectedUnit, change] = useState(old?.unit)
  const [selectedMode, selectMode] = useState(old?.workMode)
  // Choices of the earlier request that the current policy no longer offers.
  const [gone, setGone] = useState(() => ({
    type: !!old && !leave?.leaveTypes.some((type) => type.code === old.leaveType),
    unit: !!old && !leave?.enabledUnits.includes(old.unit),
    shift: !!old?.workMode && !work?.schedules.some((s) => s.mode === old.workMode),
  }))
  const [confirmSlot, requireSlot] = useState(false)
  const clearedSlot = useRef<number | undefined>(undefined)
  const unit =
    selectedUnit && leave?.enabledUnits.includes(selectedUnit) ? selectedUnit : leave?.enabledUnits[0]
  const schedule = work?.schedules.find((s) => s.mode === selectedMode) ?? work?.schedules[0]
  const [from, setFrom] = useState(previousStart)
  const [to, setTo] = useState(() =>
    old?.unit === 'day' && (previousEnd.endsWith('T00:00') || schedule?.window.endsNextDay)
      ? dayAt(previousEnd.slice(0, 10), -1) + 'T00:00'
      : previousEnd,
  )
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
  // A single remaining choice needs no decision. Otherwise the person picks, never the list order.
  const pick = {
    type: gone.type,
    unit: gone.unit && leave.enabledUnits.length > 1,
    shift: gone.shift && work.schedules.length > 1,
  }
  const goneNames =
    old &&
    [
      gone.type && (previous?.leaveTypeName ?? '휴가 종류'),
      gone.unit && unitLabels[old.unit],
      gone.shift && old.workMode && workLabels[old.workMode],
    ].filter(Boolean)
  const split = partsFor(unit)
  const choices = split ? segments(schedule, split) : []
  const full = unit === 'day'
  // An overnight shift's last slots belong to the day the shift started.
  const date = from.slice(0, 10)
  const presetDate =
    date && !full && hours.endsNextDay && from.slice(11) < hours.start ? dayAt(date, -1) : date
  const selectedSlot = presetDate
    ? choices.findIndex(
        (slot) => from === localTime(presetDate, slot.start) && to === localTime(presetDate, slot.end),
      )
    : -1
  function changePeriod(nextUnit: Schema['LeaveUnit'], nextSchedule: Schema['Schedule']) {
    change(nextUnit)
    clearedSlot.current = undefined
    requireSlot(Boolean(presetDate && partsFor(nextUnit) && nextSchedule.mode !== mode))
    selectMode(nextSchedule.mode)
    setPreview(undefined)
    action.setError('')
    if (!presetDate) {
      setTo('')
      return
    }
    const nextSplit = partsFor(nextUnit)
    const index = selectedSlot < 0 ? 0 : Math.floor((selectedSlot * nextSplit) / split)
    const slot = nextSplit ? segments(nextSchedule, nextSplit)[index] : undefined
    const nextHours = nextSchedule.window
    setFrom(slot ? localTime(presetDate, slot.start) : presetDate + 'T' + nextHours.start)
    if (nextUnit === 'day') {
      const lastDay = full && to ? to.slice(0, 10) : presetDate
      setTo(lastDay + 'T' + nextHours.end)
    } else {
      setTo(slot ? localTime(presetDate, slot.end) : '')
    }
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
        type: pick.type && !read(values, 'type') && '휴가 종류를 선택해 주세요.',
        shift: pick.shift && '기준 근무표를 선택해 주세요.',
        unit: pick.unit
          ? '신청 단위를 선택해 주세요.'
          : split > 0 && !choices.length && '이 근무표에서 쓸 수 있는 신청 단위를 선택해 주세요.',
        date: noDate && '근무 시작일을 선택해 주세요.',
        slot: confirmSlot && '휴가 구간을 다시 선택해 주세요.',
        start: !noDate && !firstDay && (full ? '시작일을 선택해 주세요.' : '시작 시간을 입력해 주세요.'),
        end: noDate
          ? undefined
          : !lastDay
            ? full
              ? '마지막 날을 선택해 주세요.'
              : '종료 시간을 입력해 주세요.'
            : startsAt &&
              endsAt &&
              startsAt >= endsAt &&
              (full
                ? '마지막 날을 시작일과 같거나 이후로 선택해 주세요.'
                : '종료 시간을 시작 시간보다 늦게 입력해 주세요.'),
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
        {!!goneNames?.length && (
          <Notice tone="warning">
            이전 신청의 {goneNames.join(', ')} 항목은 이제 쓸 수 없어요. 신청 내용을 다시 확인해 주세요.
          </Notice>
        )}
        <fieldset disabled={!!fresh || action.busy} className="biz-stack">
          <div className="biz-pair">
            <label htmlFor="biz-leave-type">
              휴가 종류
              <Select
                id="biz-leave-type"
                name="type"
                defaultValue={gone.type ? '' : old?.leaveType}
                {...fields.field('type')}
              >
                {gone.type && (
                  <option value="" disabled>
                    휴가 종류 선택
                  </option>
                )}
                {leave.leaveTypes.map((type) => (
                  <option key={type.code} value={type.code}>
                    {type.name}
                    {type.paid !== undefined && (type.paid ? ' · 유급' : ' · 무급')}
                    {type.usesBalance ? ' · 잔액 차감' : ' · 차감 없음'}
                  </option>
                ))}
              </Select>
              {fields.message('type')}
            </label>
            <label htmlFor="biz-leave-unit">
              신청 단위
              <Select
                id="biz-leave-unit"
                value={pick.unit ? '' : unit}
                onChange={(e) => {
                  setGone({ ...gone, unit: false })
                  changePeriod(e.target.value as Schema['LeaveUnit'], schedule)
                }}
                {...fields.field('unit')}
              >
                {pick.unit && (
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
          </div>
          <label htmlFor="biz-leave-shift">
            기준 근무표
            <Select
              id="biz-leave-shift"
              value={pick.shift ? '' : mode}
              {...fields.field('shift')}
              onChange={(e) => {
                setGone({ ...gone, shift: false })
                fields.clear('shift')
                const next = work.schedules.find((s) => s.mode === e.target.value)
                fields.clear('unit')
                if (next) changePeriod(unit, next)
              }}
            >
              {pick.shift && (
                <option value="" disabled>
                  근무표 선택
                </option>
              )}
              {work.schedules.map((s) => (
                <option key={s.mode} value={s.mode}>
                  {workLabels[s.mode]} · {s.window.start} – {s.window.endsNextDay ? '다음 날 ' : ''}
                  {s.window.end}
                </option>
              ))}
            </Select>
            {fields.message('shift')}
          </label>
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
                {...fields.field('end')}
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
