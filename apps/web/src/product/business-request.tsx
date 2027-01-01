import type { Schema } from '@mingle/contracts'
import {
  AttachmentRow,
  Badge,
  Button,
  ChoiceTabs,
  FilePicker,
  Input,
  Modal,
  Notice,
  Textarea,
  TimeInput,
} from '@mingle/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import {
  type Approval,
  type BusinessProps,
  fieldHint,
  leaveAmount,
  leaveDates,
  leaveDuration,
  problem,
  type Readers,
  RefreshNotice,
  type Stage,
  scheduleOf,
  unitLabels,
  useBusinessData,
  useWrite,
  workLabels,
} from './business-common'
import { alertFor, Missing, read, submitted, useAction, useDiscardGuard } from './controls'
import { type FieldControl, useFieldErrors } from './field-errors'
import { attachmentHint, Files, type RefusedFile, RefusedFiles, sortPicked, uploadAttachment } from './files'
import { ChoiceField, PeopleField, RouteEditor, type StageIssue, stageProblem } from './people-picker'
import { dayAt, dayLabel, instant, wallClock } from './workspace-data'

type DetailProps = BusinessProps & {
  readers: Readers
  close: () => void
  /** The request is with its approvers. */
  requested: (item: Approval) => void
  previous?: Schema['Leave']
  /** Move the approved `previous` to other dates instead of asking for leave like it. */
  change?: boolean
  /** The files of `previous` when it is a draft, which is then continued instead of copied. */
  files?: string[]
}
type LeaveType = NonNullable<Schema['Policies']['leave']>['leaveTypes'][number]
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
 * The earlier request under the current policy and work type. A retired unit is replaced only when one is
 * left. A retired leave type never is, because it decides which balance pays.
 */
function reopen(old: Schema['LeavePeriod'], zone: string, { work, leave }: Readers['policies']) {
  const keep = <T,>(value: T, list: T[] = []) =>
    !list.includes(value) && list.length === 1 ? list[0] : value
  const unit = keep(old.unit, leave?.enabledUnits)
  const schedule = scheduleOf(work)
  const mode = schedule?.mode
  const moved = !!old.workMode && old.workMode !== mode
  const from = wallClock(old.startsAt, zone)
  const end = wallClock(old.endsAt, zone)
  // Read from the request itself: its schedule may be gone, and another one can end on a different day.
  const endsNextDay = end.slice(11) <= from.slice(11)
  const to = old.unit === 'day' && endsNextDay ? dayAt(end.slice(0, 10), -1) + 'T00:00' : end
  const confirm = unit !== old.unit || moved
  const kept = { type: old.leaveType, unit, from, to, confirm }
  // Part of another work type's day is placed again, on the date it was asked for.
  if (unit === old.unit && !(moved && partsFor(unit))) return kept
  // Part of a shift is never more than one day off, even when it ran past midnight.
  if (!schedule) return unit === 'day' ? { ...kept, to: from } : kept
  const day = moved ? from.slice(0, 10) : shiftDay(from, old.unit === 'day', schedule.window)
  return { type: old.leaveType, unit, confirm, ...arrange(day, unit, schedule) }
}

/** While a year is typed over, the field holds 0002, 0020 and 0202 on the way. Those are not dates yet. */
const dated = (value: string) => /^[12]\d{3}-/.test(value)

const lastDayOrder = '마지막 날을 시작일과 같거나 이후로 선택해 주세요.'
const sameDates = '기존 휴가와 다른 날짜나 시간을 선택해 주세요.'
const endOrder = '종료 시간을 시작 시간보다 늦게 입력해 주세요.'
export const evidenceMissing = '증빙 파일을 첨부해 주세요.'
const requestUnits = { ...unitLabels, hour: '시간' }

/** What is left of the chosen leave. This is the only place that decides where it is shown. */
function TypeLabel({ left }: { left?: string }) {
  return <>휴가 종류 {left && <Badge>{left}</Badge>}</>
}

/** Follows the period as it is chosen. The server decides; a failure to reach it stays quiet until sending. */
function useEstimate(
  client: Client,
  period: Schema['LeaveEstimate'] | undefined,
  refused: (e: unknown) => void,
) {
  const key = period && JSON.stringify(period)
  const [result, set] = useState<{ key: string; summary?: Schema['Preview'] }>()
  const report = useRef(refused)
  report.current = refused
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(() => {
      void client
        .request<Schema['Preview']>('/me/leave-preview', { method: 'POST', body: JSON.parse(key), signal })
        .then((summary) => {
          if (!signal.aborted) set({ key, summary })
        })
        .catch((e) => {
          if (signal.aborted) return
          set({ key })
          if (e instanceof ApiError && e.status < 500 && e.status !== 429) report.current(e)
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [client, key])
  return {
    current: result && result.key === key ? result : undefined,
    show: (summary: Schema['Preview']) => key && set({ key, summary }),
  }
}

function slotLabel(slot: { start: number; end: number }, half?: string) {
  const day = (at: number) => (at >= 1440 ? '다음 날 ' : '')
  const from = day(slot.start)
  return `${half ? half + ' ' : ''}${from}${clock(slot.start)} ~ ${from ? '' : day(slot.end)}${clock(slot.end)}`
}

export function LeaveForm({
  client,
  session,
  readers: { policies, retryRefresh, people, names, teams },
  close,
  requested,
  previous,
  change: moving,
  files: draftFiles,
}: DetailProps) {
  const { work, leave, approval } = policies
  const old = previous?.period
  const zone = session.timeZone
  // A change that never went through is continued as a change. An approved one is a leave of its own.
  const replaced = moving ? previous : previous?.state === 'approved' ? undefined : previous?.replaces
  // Those with days to spend come first, then the ones only asked for.
  const types = leave?.leaveTypes.toSorted((a, b) => Number(b.usesBalance) - Number(a.usesBalance)) ?? []
  const [initial] = useState(() => old && reopen(old, zone, policies))
  const [selectedType, selectType] = useState(initial?.type ?? types[0]?.code)
  const [selectedUnit, change] = useState(initial?.unit ?? leave?.enabledUnits[0])
  const [confirmSlot, requireSlot] = useState(initial?.confirm ?? false)
  // A field that was picked from stays a field, so it never turns into text under the person's focus.
  const [picked, pick] = useState({ type: false, unit: false })
  // The part of the day chosen before its date, or kept while the date is empty.
  const [waitingSlot, keepSlot] = useState(0)
  const unit =
    selectedUnit && leave?.enabledUnits.includes(selectedUnit) ? selectedUnit : leave?.enabledUnits[0]
  const schedule = scheduleOf(work)
  // Hourly leave stays within one shift, so its day is asked once. Any of the three may still be empty.
  const [hour, setHour] = useState(() => ({
    date: initial?.from && schedule ? shiftDay(initial.from, false, schedule.window) : '',
    start: initial?.from.slice(11) ?? '',
    end: initial?.to.slice(11) ?? '',
  }))
  const [from, setFrom] = useState(initial?.from ?? '')
  const [to, setTo] = useState(initial?.to ?? '')
  const [files, setFiles] = useState<{ key: string; file: File }[]>([])
  const [refused, setRefused] = useState<RefusedFile[]>([])
  const [stored, setStored] = useState(draftFiles ?? [])
  const [manual, setStages] = useState<Stage[]>()
  const [refs, setRefs] = useState<string[]>([])
  const [routeIssue, setRouteIssue] = useState<StageIssue>()
  // One request is one document. What was already saved is continued on the next try.
  const draft = useRef(draftFiles && previous?.approvalId)
  const unsure = useRef<Schema['LeaveInput']>(undefined)
  const save = useWrite(client)
  const send = useWrite(client)
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<
    'type' | 'unit' | 'date' | 'slot' | 'start' | 'end' | 'reason' | 'file' | 'route'
  >('biz-leave')
  const balances = useBusinessData(
    useCallback(
      (signal: AbortSignal) => client.list<Schema['Balance']>('/me/leave-balances', { signal }),
      [client],
    ),
  )
  const split = unit ? partsFor(unit) : 0
  const choices = split && schedule ? segments(schedule, split) : []
  const full = unit === 'day'
  const typeOf = (code?: string) => types.find((type) => type.code === code)
  const chosen: LeaveType | undefined = typeOf(selectedType)
  // The policy no longer offers these selections. The person picks again, never the list order.
  const missing = { type: !!selectedType && !chosen, unit: !!selectedUnit && selectedUnit !== unit }
  const ordered = full ? from.slice(0, 10) <= to.slice(0, 10) : from < to
  const startsAt =
    dated(from) && schedule && instant(full ? `${from.slice(0, 10)}T${schedule.window.start}` : from, zone)
  const endsAt =
    dated(to) &&
    schedule &&
    instant(
      full ? `${dayAt(to.slice(0, 10), schedule.window.endsNextDay ? 1 : 0)}T${schedule.window.end}` : to,
      zone,
    )
  const ready =
    chosen &&
    unit &&
    schedule &&
    !missing.unit &&
    !(split && confirmSlot) &&
    ordered &&
    (!split || choices.length > 0)
  const period: Schema['LeavePeriod'] | undefined =
    ready && startsAt && endsAt
      ? { leaveType: chosen.code, unit, workMode: schedule.mode, startsAt, endsAt }
      : undefined
  const unmoved =
    !!replaced &&
    !!period &&
    period.unit === replaced.period.unit &&
    Date.parse(period.startsAt) === Date.parse(replaced.period.startsAt) &&
    Date.parse(period.endsAt) === Date.parse(replaced.period.endsAt)
  const asked = period && !unmoved ? { ...period, ...(replaced && { replacesId: replaced.id }) } : undefined
  const dateField = full ? 'start' : 'date'
  const leaveCodes = {
    INVALID_LEAVE_PERIOD: [dateField, fieldHint.INVALID_LEAVE_PERIOD],
    INSUFFICIENT_BALANCE: [dateField, fieldHint.INSUFFICIENT_BALANCE],
    LEAVE_OVERLAP: [dateField, fieldHint.LEAVE_OVERLAP],
  } as const
  const estimate = useEstimate(client, asked, (e) => {
    const code = e instanceof ApiError ? e.code : ''
    if (code in leaveCodes) fields.mark(dateField, leaveCodes[code as keyof typeof leaveCodes][1])
    else action.setError(problem(e))
  })
  const title = replaced ? '휴가 날짜 변경' : '휴가 신청'
  if (!work || !leave || !unit || !schedule || !approval)
    return (
      <Modal title={title} open onOpenChange={close}>
        {work && leave && unit && schedule ? (
          <Missing session={session} section="approval">
            결재 정책이 없어 결재를 요청할 수 없어요.
          </Missing>
        ) : (
          <Notice tone="warning">현재 근무·휴가 정책을 확인할 수 없어요. 관리자에게 문의해 주세요.</Notice>
        )}
      </Modal>
    )
  // A change keeps the type it was approved for.
  if (replaced && !chosen)
    return (
      <Modal title={title} open onOpenChange={close}>
        <Notice tone="warning">
          이제 쓰지 않는 휴가 종류예요. 날짜를 바꾸려면 휴가를 취소하고 다시 신청해 주세요.
        </Notice>
      </Modal>
    )
  const { window: hours, mode } = schedule
  const { enabledModes: modes } = approval
  const me = session.membership.membershipId
  const stages = manual ?? approval.leaveDefault?.stages ?? []
  const candidates = people.filter((person) => person.id !== me)
  const available = candidates.filter((person) => !stages.some((s) => s.approverIds.includes(person.id)))
  const references = modes.includes('reference')
    ? refs.filter((id) => available.some((person) => person.id === id))
    : []
  const directory = { people, names, teams, session }
  const evidence = chosen?.evidence ?? 'none'
  const today = wallClock(new Date().toISOString(), zone).slice(0, 10)
  const account = balances.data?.find((row) => {
    const day = from.slice(0, 10) || today
    return chosen?.usesBalance && row.leaveType === chosen.code && row.fromDate <= day && day < row.untilDate
  })
  const dailyMinutes = account?.dailyMinutes
  const remaining = account && leaveAmount(account.remainingMinutes, dailyMinutes)
  const left = remaining && `${remaining} 남음`
  const retired =
    old &&
    [
      !typeOf(old.leaveType) && (previous?.leaveTypeName ?? '휴가 종류'),
      !leave.enabledUnits.includes(old.unit) && unitLabels[old.unit],
      old.workMode && old.workMode !== mode && workLabels[old.workMode],
    ].filter(Boolean)
  // A single choice reads as text. A retired selection stays a field until the person picks again, and so
  // does a unit this shift cannot use, so its error has a place.
  const oneType = types.length === 1 && !missing.type && !picked.type ? types[0] : undefined
  const oneUnit =
    leave.enabledUnits.length === 1 && !missing.unit && !picked.unit && !(split > 0 && !choices.length)
  const settled = replaced
    ? []
    : [
        ...(oneType ? [['휴가 종류', oneType.name]] : []),
        ...(oneType && remaining ? [[`남은 ${oneType.name}`, remaining]] : []),
        ...(oneUnit ? [['신청 단위', requestUnits[unit]]] : []),
      ]
  // Moving whole days asks for days only.
  const unitKept = replaced?.period.unit === 'day' && !missing.unit && !picked.unit
  const wholeDay = (selectedUnit ?? unit) === 'day'
  const presetDate = shiftDay(from, wholeDay, hours)
  const selectedSlot = presetDate
    ? choices.findIndex(
        (slot) => from === localTime(presetDate, slot.start) && to === localTime(presetDate, slot.end),
      )
    : waitingSlot
  const halves = split === 2 && choices[0]?.start < 720 && choices[1]?.end > 720 && !hours.endsNextDay
  /** What the server said about the last period no longer holds for a new one. */
  function edited() {
    guard.markEdited()
    fields.clear(dateField)
    action.setError('')
  }
  const changePeriod = (nextUnit: Schema['LeaveUnit']) => {
    // A slot carried over from a retired choice is only a suggestion.
    requireSlot(confirmSlot || missing.unit)
    const index = selectedSlot < 0 || !split ? 0 : Math.floor((selectedSlot * partsFor(nextUnit)) / split)
    keepSlot(index)
    const day = presetDate || (unit === 'hour' ? hour.date : '')
    if (!day) {
      setTo('')
      if (nextUnit === 'hour') setHour({ date: '', start: '', end: '' })
      return
    }
    const lastDay = wholeDay && to ? to.slice(0, 10) : day
    const next = arrange(day, nextUnit, schedule, index, lastDay)
    if (nextUnit === 'hour') setHour({ date: day, start: next.from.slice(11), end: '' })
    setFrom(next.from)
    setTo(next.to)
  }
  /** In a shift past midnight, the hours before it starts are those of the next morning. */
  const inShift = (time: string) => (hours.endsNextDay && time < hours.start ? 1 : 0) + 'T' + time
  const nextDay = (time: string) => !!time && inShift(time).startsWith('1') && ' · 다음 날'
  function setHours(next: Partial<typeof hour>) {
    const now = { ...hour, ...next }
    const at = (time: string) =>
      now.date && time ? dayAt(now.date, Number(inShift(time)[0])) + 'T' + time : ''
    edited()
    requireSlot(false)
    setHour(now)
    setFrom(at(now.start))
    setTo(at(now.end))
  }
  function place(date: string, index: number) {
    const slot = choices[index] ?? choices[0]
    keepSlot(index)
    setFrom(date && slot ? localTime(date, slot.start) : '')
    setTo(date && slot ? localTime(date, slot.end) : '')
  }
  async function attach(chosenFiles: File[]) {
    const { valid, refused: problems } = await sortPicked(chosenFiles)
    guard.markEdited()
    setRefused((now) => [...now, ...problems])
    if (!valid.length) return
    fields.clear('file')
    setFiles((now) => [...now, ...valid.map((file) => ({ key: crypto.randomUUID(), file }))])
  }
  function submit(values: FormData) {
    const reason = read(values, 'reason')
    const noDate = split > 0 ? choices.length > 0 && !dated(presetDate) : !full && !dated(hour.date)
    const issue = stageProblem(stages, modes, candidates)
    setRouteIssue(issue)
    const valid = fields.check({
      type: missing.type && '휴가 종류를 선택해 주세요.',
      unit: missing.unit
        ? '신청 단위를 선택해 주세요.'
        : split > 0 && !choices.length && '이 근무표에서 쓸 수 있는 신청 단위를 선택해 주세요.',
      date: noDate ? '날짜를 선택해 주세요.' : !full && unmoved && sameDates,
      slot: confirmSlot && choices.length > 0 && !missing.unit && '휴가 시간을 다시 선택해 주세요.',
      start: full
        ? !dated(from)
          ? '시작일을 선택해 주세요.'
          : unmoved && sameDates
        : !split && !hour.start && '시작 시간을 입력해 주세요.',
      end: full
        ? !dated(to)
          ? '마지막 날을 선택해 주세요.'
          : dated(from) && !ordered && lastDayOrder
        : !split &&
          (!hour.end
            ? '종료 시간을 입력해 주세요.'
            : !!hour.start && inShift(hour.end) <= inShift(hour.start) && endOrder),
      reason: !!replaced && !reason && '변경 사유를 입력해 주세요.',
      file: evidence === 'required' && !files.length && !stored.length && evidenceMissing,
      route: issue?.message,
    })
    if (!valid || !asked) return
    void action.run(async () => {
      try {
        await request(asked, reason)
      } catch (e) {
        const code = e instanceof ApiError ? e.code : ''
        if (fields.fromApi(e, leaveCodes)) return
        if (code === 'REQUIRED_MISSING') return fields.show('file', evidenceMissing)
        if (code === 'INVALID_ROUTE' || code === 'APPROVER_UNAVAILABLE') {
          setRouteIssue(undefined)
          fields.show('route', fieldHint[code])
        } else action.setError(problem(e))
        if (e instanceof ApiError && [409, 412].includes(e.status))
          window.dispatchEvent(new Event('mingle:business'))
      }
    })
  }
  /** Saves the request, adds its files and hands it to the approvers. Each step can be tried again. */
  async function request(asked: Schema['LeaveEstimate'], reason: string) {
    const { replacesId, ...period } = asked
    // The answer to an earlier try was lost. The same command tells whether its draft exists.
    if (unsure.current) {
      try {
        draft.current = (await save<Schema['Leave']>('/me/leaves', unsure.current)).approvalId
      } catch (e) {
        if (!(e instanceof ApiError) || e.status >= 500) throw e
      }
      unsure.current = undefined
    }
    if (draft.current) {
      const item = await client.request<Approval>(`/approvals/${draft.current}`)
      // The approvers already have it: only the answer was lost.
      if (item.state !== 'draft') return requested(item)
    }
    const summary = await client.request<Schema['Preview']>('/me/leave-preview', {
      method: 'POST',
      body: asked,
    })
    const { workPolicyVersion, leavePolicyVersion } = summary
    if (workPolicyVersion !== work?.version || leavePolicyVersion !== leave?.version) {
      window.dispatchEvent(new Event('mingle:business'))
      action.setError(problem(new ApiError(409, 'POLICY_CHANGED')))
      return
    }
    const seen = estimate.current?.summary
    estimate.show(summary)
    if (seen && JSON.stringify(seen) !== JSON.stringify(summary)) {
      action.setError('휴가 내역이 바뀌었어요. 신청 시간과 남은 휴가를 다시 확인해 주세요.')
      return
    }
    let kept = stored
    const input: Schema['LeaveInput'] = {
      period,
      ...(reason ? { reason } : {}),
      ...(replacesId ? { replacesId } : {}),
      workPolicyVersion,
      leavePolicyVersion,
      ...(draft.current ? { draft: { approvalId: draft.current, attachmentIds: kept } } : {}),
    }
    if (!draft.current) unsure.current = input
    let id: string
    try {
      id = (await save<Schema['Leave']>('/me/leaves', input)).approvalId
      unsure.current = undefined
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) unsure.current = undefined
      throw e
    }
    draft.current = id
    for (const { key, file } of evidence === 'none' ? [] : files) {
      const { item, error } = await uploadAttachment(client, { parentType: 'approval', parentId: id }, file)
      if (error !== undefined)
        return fields.show('file', `첨부하지 못한 파일이 있어요 · ${file.name} (${error})`)
      kept = [...kept, item.id]
      setStored(kept)
      setFiles((now) => now.filter((one) => one.key !== key))
    }
    const { etag } = await client.request<Approval>(`/approvals/${id}`)
    const body: Schema['Submit'] = {
      policyVersion: approval?.version ?? 0,
      stages,
      ...(references.length ? { referenceIds: references } : {}),
    }
    requested(await send<Approval>(`/approvals/${id}/submit`, body, etag))
  }
  const summary = estimate.current?.summary
  // A move that takes the same leave has nothing new to say.
  const counting = !replaced && period && !estimate.current
  const debitShown = !replaced || summary?.minutesToDebit !== replaced.minutesToDebit
  const facts = (summary?.balances ?? []).map((balance) => {
    const perDay = full && summary?.scheduledMinutes ? summary.scheduledMinutes / (summary.workdays ?? 1) : 0
    return {
      from: balance.fromDate,
      period: `${dayLabel(balance.fromDate, true)} ~ ${dayLabel(dayAt(balance.untilDate, -1), true)}`,
      debit: leaveAmount(balance.minutesToDebit, perDay),
      left: leaveAmount(balance.remainingAfter, dailyMinutes),
    }
  })
  return (
    <Modal
      title={title}
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <RefreshNotice retry={retryRefresh} />
      <form className="biz-form" onChangeCapture={guard.markEdited} onSubmit={submitted(submit)} noValidate>
        {previous && !draftFiles && !replaced && (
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
        <fieldset disabled={action.busy} className="biz-stack">
          {settled.length > 0 && (
            <dl className="mx-facts biz-inset">
              {settled.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {replaced && (
            <dl className="mx-facts biz-inset">
              <div>
                <dt>기존 휴가</dt>
                <dd>
                  {leaveDates(replaced.period, zone)} · {chosen?.name} {leaveDuration(replaced)}
                </dd>
              </div>
            </dl>
          )}
          {!oneType && !replaced && (
            <div>
              <ChoiceField
                label={<TypeLabel left={left} />}
                name="휴가 종류"
                placeholder="휴가 종류 선택"
                options={types.map(({ code, name }) => ({ id: code, name }))}
                value={chosen?.code}
                onChange={(code) => {
                  edited()
                  pick({ ...picked, type: true })
                  fields.clear('type')
                  fields.clear('file')
                  selectType(code)
                }}
                {...markProps(fields.field('type'))}
              />
              {fields.message('type')}
            </div>
          )}
          {!oneUnit && !unitKept && (
            <ChoiceTabs
              label="신청 단위"
              items={leave.enabledUnits.map((key) => [key, requestUnits[key]] as const)}
              value={missing.unit ? undefined : unit}
              onChange={(next) => {
                edited()
                pick({ ...picked, unit: true })
                fields.clear()
                change(next)
                changePeriod(next)
              }}
              error={fields.message('unit')}
              {...markProps(fields.field('unit'))}
            />
          )}
          {split > 0 && !choices.length && (
            <small>이 근무표에서는 쓸 수 없는 단위예요. 다른 신청 단위를 선택해 주세요.</small>
          )}
          {split > 0 && choices.length > 0 && (
            <>
              <label htmlFor="biz-leave-date">
                날짜
                <Input
                  id="biz-leave-date"
                  type="date"
                  value={presetDate}
                  {...fields.field('date')}
                  onChange={(e) => {
                    edited()
                    // Preserve the shift-relative segment even for overnight leave.
                    if (selectedSlot < 0 && presetDate && e.target.value) requireSlot(true)
                    place(e.target.value, Math.max(0, selectedSlot))
                  }}
                />
                {fields.message('date')}
              </label>
              <ChoiceTabs
                label="시간"
                long
                items={choices.map(
                  (slot, i) =>
                    [String(i), slotLabel(slot, halves ? ['오전', '오후'][i] : undefined)] as const,
                )}
                value={confirmSlot || missing.unit ? undefined : String(selectedSlot)}
                onChange={(index) => {
                  edited()
                  if (missing.unit) return fields.show('unit', '신청 단위를 선택해 주세요.')
                  fields.clear('slot')
                  requireSlot(false)
                  place(presetDate, Number(index))
                }}
                error={fields.message('slot')}
                {...markProps(fields.field('slot'))}
              />
            </>
          )}
          {unit === 'hour' && (
            <>
              <label htmlFor="biz-leave-date">
                날짜
                <Input
                  id="biz-leave-date"
                  type="date"
                  value={hour.date}
                  {...fields.field('date')}
                  onChange={(e) => setHours({ date: e.target.value })}
                />
                {fields.message('date')}
              </label>
              <div className="biz-pair biz-hours">
                <label htmlFor="biz-leave-start">
                  시작 시간
                  {nextDay(hour.start)}
                  <TimeInput
                    id="biz-leave-start"
                    value={hour.start}
                    {...fields.field('start')}
                    onChange={(start) => setHours({ start })}
                  />
                  {fields.message('start')}
                </label>
                <label htmlFor="biz-leave-end">
                  종료 시간
                  {nextDay(hour.end)}
                  <TimeInput
                    id="biz-leave-end"
                    value={hour.end}
                    {...fields.field('end', {
                      with: ['start'],
                      late: (ended, other) => {
                        const began = other('start')
                        return !!began && inShift(ended) <= inShift(began) && endOrder
                      },
                    })}
                    onChange={(end) => setHours({ end })}
                  />
                  {fields.message('end')}
                </label>
              </div>
            </>
          )}
          {full && (
            <div className="biz-pair">
              <label htmlFor="biz-leave-start">
                시작일
                <Input
                  value={from.slice(0, 10)}
                  onChange={(e) => {
                    const date = e.target.value
                    edited()
                    requireSlot(false)
                    setFrom(date && date + 'T' + hours.start)
                    if (date && (!to || date > to.slice(0, 10))) setTo(date + 'T' + hours.end)
                  }}
                  type="date"
                  id="biz-leave-start"
                  {...fields.field('start')}
                />
                {fields.message('start')}
              </label>
              <label htmlFor="biz-leave-end">
                마지막 날
                <Input
                  value={to.slice(0, 10)}
                  min={from.slice(0, 10)}
                  onChange={(e) => {
                    edited()
                    requireSlot(false)
                    setTo(e.target.value && e.target.value + 'T' + hours.end)
                  }}
                  type="date"
                  id="biz-leave-end"
                  {...fields.field('end', {
                    with: ['start'],
                    late: (ended, other) => {
                      const began = other('start')
                      return !!began && ended < began && lastDayOrder
                    },
                  })}
                />
                {fields.message('end')}
              </label>
            </div>
          )}
          {hours.endsNextDay && <small>야간 근무는 출근일을 선택해 주세요.</small>}
          {chosen?.usesBalance && debitShown && (counting || facts.length > 0) && (
            <dl
              className="mx-facts biz-inset biz-leave-facts"
              aria-live="polite"
              aria-busy={counting || undefined}
            >
              {facts.length > 1 ? (
                facts.map((fact) => (
                  <div key={fact.from}>
                    <dt>{fact.period}</dt>
                    <dd>
                      차감 {fact.debit} · {fact.left} 남음
                    </dd>
                  </div>
                ))
              ) : (
                <>
                  <div>
                    <dt>차감</dt>
                    <dd>{facts[0]?.debit ?? '…'}</dd>
                  </div>
                  <div>
                    <dt>승인 후 남는 {chosen.name}</dt>
                    <dd>{facts[0]?.left ?? '…'}</dd>
                  </div>
                </>
              )}
            </dl>
          )}
          <label htmlFor="biz-leave-reason">
            {replaced ? '변경 사유' : '신청 사유 (선택)'}
            <Textarea
              id="biz-leave-reason"
              className="biz-leave-reason"
              name="reason"
              defaultValue={moving ? undefined : previous?.reason}
              rows={1}
              {...(replaced && fields.field('reason', { limit: 500 }))}
            />
            {fields.message('reason')}
          </label>
          {(evidence !== 'none' || stored.length > 0) && (
            <div className="mg-pick-field">
              <span className="mg-pick-label">증빙 파일{evidence === 'optional' && ' (선택)'}</span>
              {evidence !== 'none' && (
                <FilePicker
                  hint={attachmentHint}
                  multiple
                  disabled={action.busy}
                  invalid={fields.has('file')}
                  describedBy={fields.field('file')['aria-describedby']}
                  onFiles={(chosenFiles) => void attach(chosenFiles)}
                />
              )}
              <Files
                client={client}
                ids={stored}
                block
                onRemove={(id) => {
                  guard.markEdited()
                  setStored(stored.filter((one) => one !== id))
                }}
              />
              {evidence !== 'none' && files.length + refused.length > 0 && (
                <div className="mg-attachment-list">
                  {files.map(({ key, file }) => (
                    <AttachmentRow
                      key={key}
                      name={file.name}
                      sizeBytes={file.size}
                      onRemove={() => setFiles(files.filter((one) => one.key !== key))}
                    />
                  ))}
                  <RefusedFiles
                    files={refused}
                    onRemove={(key) => setRefused(refused.filter((one) => one.key !== key))}
                  />
                </div>
              )}
              {fields.message('file')}
            </div>
          )}
          <RouteEditor
            directory={directory}
            enabled={modes}
            people={candidates}
            stages={stages}
            onChange={(next) => {
              guard.markEdited()
              fields.clear('route')
              setStages(next)
            }}
            invalid={
              fields.has('route')
                ? { field: fields.field('route'), message: fields.message('route'), issue: routeIssue }
                : undefined
            }
          />
          {manual && !!approval.leaveDefault?.stages.length && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                fields.clear('route')
                setStages(undefined)
              }}
            >
              추천 결재선 복원
            </Button>
          )}
          {modes.includes('reference') && (
            <PeopleField
              label="참조자 (선택)"
              name="참조자"
              multiple
              directory={directory}
              candidates={available}
              value={references}
              onChange={setRefs}
            />
          )}
        </fieldset>
        {replaced && <small>승인 전까지 기존 휴가가 유지돼요.</small>}
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            {replaced ? '변경 요청' : '결재 요청'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
/** The error state only: these controls report a choice, not typing. */
const markProps = (field: FieldControl) => ({
  'data-field': field['data-field'],
  'aria-invalid': field['aria-invalid'],
  'aria-describedby': field['aria-describedby'],
})
