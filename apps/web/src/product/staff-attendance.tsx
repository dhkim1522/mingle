import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconButton, IconTile, Modal, Notice, Tabs, toast } from '@mingle/ui'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, LogIn, LogOut, WifiOff } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Leave } from './business'
import { scheduleOf, useWrite } from './business-common'
import {
  alertFor,
  Loading,
  read,
  StatusBadge,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
} from './controls'
import { useFieldErrors } from './field-errors'
import { end, start, useShiftClock } from './staff-clock'
import {
  clockedIn,
  dayName,
  duration,
  OutsideNote,
  problem,
  Readout,
  Reason,
  recorded,
  RequestCard,
  type Shift,
  type StaffProps,
  Submit,
  shiftTimes,
} from './staff-common'
import { leaveText, minutesOf, OvertimeDialog, OvertimeForm, refusedOf } from './staff-overtime'
import { reviewedBy, reviewerName, useWorkTimes } from './staff-times'
import { monthAt, wallClock } from './workspace-data'
import type { statusTile } from './status-tones'
import './staff.css'

function Clock({ sync, zone, since, note }: { sync: number; zone: string; since?: string; note?: string }) {
  const [time, tick] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const now = new Date(time + sync)
  const line = since
    ? `${wallClock(since, zone).slice(11)} 출근 · ${duration(Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60000)))} 경과`
    : note
  return (
    <div className="staff-time" data-active={!!since}>
      <span>
        {now.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long', timeZone: zone })}
      </span>
      <time dateTime={now.toISOString()}>
        {now.toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23',
          timeZone: zone,
        })}
      </time>
      {line && <div>{line}</div>}
    </div>
  )
}

// Server rejections that blame one of the correction times.
const correctionCodes = {
  INVALID_SHIFT: ['end', '퇴근 시각은 출근 시각보다 늦고 지금보다 이른 시각으로 입력해 주세요.'],
  SHIFT_OVERLAP: ['start', '다른 근무 기록과 겹쳐요. 겹치지 않는 시각으로 입력해 주세요.'],
} as const
// The same rejections when only the start is asked for.
const startCodes = {
  INVALID_SHIFT: ['start', '지금보다 이른 시각으로 입력해 주세요.'],
  SHIFT_OVERLAP: correctionCodes.SHIFT_OVERLAP,
} as const

type Request = Schema['CorrectionRequest']
export type Correctable = { shift: Shift } | { day: Schema['MissingDay'] }
type EditorProps = {
  target: Correctable
  refused?: Request
  reviewer: Schema['ShiftReviewer']
  saved: () => void
  close: () => void
} & StaffProps
const overtimeTab = '연장근무 신청'
/** A record someone picked. A day that ran over the planned hours can also be asked for as overtime. */
export function CorrectionEditor(props: EditorProps) {
  const { target, close } = props
  const guard = useDiscardGuard()
  const action = useAction()
  const shift = 'shift' in target ? target.shift : undefined
  const offer = shift?.overtimeOffer
  const [overtime, setOvertime] = useState(!!offer)
  const shared = { ...props, guard, action }
  const show = (label: string) => {
    if (action.busy || overtime === (label === overtimeTab)) return
    guard.request(() => {
      guard.reset()
      action.setError('')
      setOvertime(!overtime)
    })
  }
  return (
    <Modal
      open
      title={offer ? '근무 기록' : '근태 정정 요청'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <div className="staff-stack">
        {offer && (
          <Tabs
            label="근무 기록 메뉴"
            items={['시각 정정', overtimeTab]}
            active={overtime ? overtimeTab : '시각 정정'}
            onChange={show}
          />
        )}
        {shift && offer && overtime ? (
          <OvertimeForm {...shared} shift={shift} offer={offer} />
        ) : (
          <CorrectionForm {...shared} />
        )}
      </div>
    </Modal>
  )
}

function CorrectionForm({
  client,
  session,
  target,
  reviewer,
  saved,
  close,
  guard,
  action,
}: EditorProps & { guard: ReturnType<typeof useDiscardGuard>; action: ReturnType<typeof useAction> }) {
  const write = useWrite(client)
  const fields = useFieldErrors<'start' | 'end' | 'reason'>('staff-correction')
  const zone = session.timeZone
  const shift = 'shift' in target ? target.shift : undefined
  const missing = 'day' in target ? target.day : undefined
  const before = shift && start(shift)
  const after = shift && end(shift)
  // Work in progress has no clock-out to correct yet.
  const working = !!shift && !after && !shift.missed
  const day = missing?.date ?? wallClock(before ?? '', zone).slice(0, 10)
  const times = useWorkTimes({
    fields,
    zone,
    day,
    startsAt: before,
    endsAt: after,
    recordedAt: before,
    planned: missing
      ? { start: missing.startsAt, end: missing.endsAt }
      : { start: shift?.plannedStart, end: shift?.plannedEnd },
    ask: working ? 'start' : 'both',
  })
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        if (!fields.check({ ...times.empty, reason: !reason && '정정 사유를 입력해 주세요.' })) return
        try {
          await write(
            shift
              ? `/me/shifts/${shift.id}/correction-requests`
              : `/me/shift-days/${missing?.id}/correction-requests`,
            { requestedStart: times.start, ...(working ? {} : { requestedEnd: times.end }), reason },
            shift?.etag ?? missing?.etag,
          )
          toast.success('정정을 요청했어요.')
          saved()
        } catch (e) {
          if (!fields.fromApi(e, working ? startCodes : correctionCodes)) action.setError(problem(e))
        }
      }),
  )
  const record = !before
    ? missing?.state === 'absent'
      ? '결근'
      : '출근 누락'
    : working
      ? `${clockedIn(before, zone, false)} · 근무 중`
      : recorded(before, after ?? null, zone, false)
  return (
    <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
      <div className="staff-summary">
        <strong>{dayName(day)}</strong>
        <small>기존 기록 · {record}</small>
      </div>
      {times.inputs}
      <Reason
        label="정정 사유"
        field={fields.field('reason', { limit: 1000 })}
        error={fields.message('reason')}
      />
      <small className="mx-muted">{reviewedBy(reviewer)} 승인하면 바뀌어요.</small>
      <Submit label="정정 요청" {...action} refresh={close} cancel={() => guard.request(close)} />
    </form>
  )
}

/** One pressable line about a person's work: an icon, two lines of text and a mark at the end. */
export function WorkRow({
  tone,
  title,
  note,
  end,
  ...button
}: {
  tone: ReturnType<typeof statusTile>
  title: string
  note: ReactNode
  end: ReactNode
  onClick: () => void
}) {
  return (
    <button type="button" className="staff-row" {...button}>
      <IconTile icon={Clock3} tone={tone} />
      <span className="staff-grow">
        <strong>{title}</strong>
        <small>{note}</small>
      </span>
      <span className="staff-inline">{end}</span>
    </button>
  )
}

function Record({
  date,
  note,
  original,
  tone = 'gray',
  mark,
  opens = '정정 요청',
  open,
}: {
  date: string
  note: ReactNode
  original?: string
  tone?: 'gray' | 'mint'
  mark?: ReactNode
  opens?: string
  open: () => void
}) {
  return (
    <WorkRow
      tone={tone}
      title={date}
      note={
        <>
          {note}
          {original && <span className="staff-original">원본 · {original}</span>}
        </>
      }
      onClick={open}
      end={
        <>
          {mark}
          <ChevronRight size={16} />
          <span className="msw-sr">{opens}</span>
        </>
      }
    />
  )
}

/** The work day a request is about. One from a blocked clock-in knows only when that was. */
const dayOf = (r: Request, zone: string) =>
  r.missingDate ?? wallClock(r.originalStart ?? r.blockedAt ?? r.requestedStart, zone).slice(0, 10)
const waitingName = (request: Request) => (request.overtime ? '승인 대기' : '정정 검토 중')
/** What someone asked for about one day, while it waits for an answer. */
function WaitingRequest({
  request: r,
  reviewer,
  zone,
  close,
}: {
  request: Request
  reviewer: Schema['ShiftReviewer']
  zone: string
  close: () => void
}) {
  const day = dayOf(r, zone)
  // A time asked for on another day than the record has to say so.
  const moved = wallClock(r.requestedStart, zone).slice(0, 10) !== day
  const asked = r.requestedEnd
    ? shiftTimes(r.requestedStart, r.requestedEnd, zone, moved)
    : clockedIn(r.requestedStart, zone, moved)
  const before = !r.originalStart
    ? r.missingDate
      ? '출근 누락'
      : '출근 기록 없음'
    : r.requestedEnd
      ? recorded(r.originalStart, r.originalEnd, zone, false)
      : clockedIn(r.originalStart, zone, false)
  return (
    <Modal
      open
      title={r.overtime ? '연장근무 신청' : '근태 정정 요청'}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <div className="staff-stack">
        <div className="staff-row">
          <strong>{dayName(day)}</strong>
          <StatusBadge name={waitingName(r)} />
        </div>
        <Readout
          items={[
            ...((r.overtime
              ? [
                  ['신청 시각', asked],
                  ['연장 시간', duration(minutesOf(r))],
                  ['사유', r.reason],
                ]
              : [
                  ['기존 기록', before],
                  ['정정 요청', asked],
                  ['정정 사유', r.reason],
                ]) as [string, ReactNode][]),
            ['승인할 사람', reviewerName(reviewer)],
          ]}
        />
      </div>
    </Modal>
  )
}

type TimelineProps = StaffProps & {
  initial: string
  revision: string
  requests: Request[]
  view: (request: Request) => void
  correct: (item: Correctable) => void
}
function Timeline({ client, session, initial, revision, requests, view, correct }: TimelineProps) {
  const [month, move] = useState(initial)
  const next = monthAt(month, 1)
  const pending = requests.filter((r) => r.status === 'pending')
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const range = `?from=${month}&to=${next}`
        const [shifts, days] = await Promise.all([
          client.list<Shift>('/me/shifts' + range, { signal }),
          client.list<Schema['MissingDay']>('/me/shift-days' + range, { signal }),
        ])
        const at = (row: Shift | Schema['MissingDay']) => ('date' in row ? row.startsAt : start(row))
        return [...shifts, ...days].sort((a, b) => Date.parse(at(b)) - Date.parse(at(a)))
      },
      [client, month, next],
    ),
    { keepOnReload: true, revision },
  )
  return (
    <section className="staff-panel staff-records">
      <div className="staff-row">
        <h2>근무 기록</h2>
        <div className="staff-inline">
          <IconButton label="이전 달" onClick={() => move(monthAt(month, -1))}>
            <ChevronLeft size={18} />
          </IconButton>
          <b>
            {month.slice(0, 4)}년 {Number(month.slice(5, 7))}월
          </b>
          <IconButton label="다음 달" disabled={next > initial} onClick={() => move(next)}>
            <ChevronRight size={18} />
          </IconButton>
        </div>
      </div>
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : !data.length ? (
        <EmptyState icon={Clock3} title="근무 기록이 없어요" />
      ) : (
        <>
          <div className="staff-list">
            {data.map((row) => {
              const zone = session.timeZone
              if ('date' in row) {
                const waiting =
                  row.state === 'requested'
                    ? pending.find((r) => !r.shiftId && dayOf(r, zone) === row.date)
                    : undefined
                return (
                  <Record
                    key={row.id}
                    date={dayName(row.date)}
                    note={row.reason ?? '출근 기록 없음'}
                    mark={
                      <StatusBadge
                        name={
                          row.state === 'requested'
                            ? '정정 검토 중'
                            : row.state === 'absent'
                              ? '결근'
                              : '출근 누락'
                        }
                      />
                    }
                    {...(row.state === 'requested'
                      ? { opens: '요청 내용', open: () => waiting && view(waiting) }
                      : { open: () => correct({ day: row }) })}
                  />
                )
              }
              const from = start(row)
              const until = end(row)
              const waiting = pending.find((r) => r.shiftId === row.id)
              // Approved time stays on the day even when asking for more was turned down.
              const refused = row.overtime ? undefined : refusedOf(requests, row)
              const over = row.overtime?.minutes ?? (refused && minutesOf(refused, row.overtimeOffer))
              return (
                <Record
                  key={row.id}
                  date={dayName(wallClock(from, zone))}
                  note={
                    <>
                      {row.missed ? clockedIn(from, zone, false) : shiftTimes(from, until, zone, false)}
                      {row.leave &&
                        until &&
                        ` · ${leaveText(row.leave, wallClock(from, zone), wallClock(until, zone))}`}
                      {!!over && (
                        <>
                          {' '}
                          <span className="staff-over">+{duration(over)}</span>
                        </>
                      )}
                      <span className="msw-sr"> · 근무 정책 {row.workPolicyVersion}</span>
                    </>
                  }
                  original={
                    row.correctionId &&
                    (row.endedAt || !(until || row.missed)
                      ? shiftTimes(row.startedAt, row.endedAt, zone)
                      : recorded(row.startedAt, null, zone))
                  }
                  tone={!row.missed && (!until || row.correctionId) ? 'mint' : 'gray'}
                  mark={
                    waiting ? (
                      <StatusBadge name={waitingName(waiting)} />
                    ) : row.missed ? (
                      <StatusBadge name="퇴근 누락" />
                    ) : refused ? (
                      <StatusBadge name="반려" />
                    ) : (
                      row.leftEarly && <StatusBadge name="조퇴" />
                    )
                  }
                  {...(waiting
                    ? { opens: '요청 내용', open: () => view(waiting) }
                    : { open: () => correct({ shift: row }) })}
                />
              )
            })}
          </div>
          <small>근무 기록을 선택하면 정정을 요청할 수 있어요.</small>
        </>
      )}
    </section>
  )
}

function Hours(props: StaffProps & { visible: boolean }) {
  const { session } = props
  const [correction, correct] = useState<Correctable>()
  const [another, prepare] = useState(false)
  const [overtime, ask] = useState<Shift>()
  const [viewed, view] = useState<string>()
  const clock = useShiftClock({
    ...props,
    editing: !!correction || !!overtime,
    settledToo: () => prepare(false),
  })
  const { action, checked, refresh, reload, settled } = clock
  const errorNote = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!action.error || action.busy || !props.visible) return
    const node = errorNote.current
    node?.focus({ preventScroll: true })
    node?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [action.error, action.busy, props.visible])
  if (!clock.data)
    return (
      <div className="staff-content">
        <Loading error={clock.error} reload={reload} />
      </div>
    )
  const { data, today, waiting, leaving, refused, finished, uncertain } = clock
  const { work, snapshot, requests } = data
  // An overtime request shows on its own day instead.
  const corrections = requests.filter((r) => !r.overtime)
  // Answered while it was open: the day itself now shows the result.
  const shown = requests.find((r) => r.id === viewed && r.status === 'pending')
  const active = snapshot.active
  const zone = session.timeZone
  const schedule = scheduleOf(work, active)
  const requestTimes =
    waiting &&
    wallClock(waiting.requestedStart, zone).slice(11) +
      (waiting.requestedEnd
        ? ' ~ ' + wallClock(waiting.requestedEnd, zone).slice(11) + ' 근무 요청'
        : ' 출근 요청')
  return (
    <div className="staff-content">
      <div className="staff-attendance">
        <section className="staff-panel staff-clock">
          <div className="staff-row">
            <h2 className="staff-heading">
              <IconTile icon={Clock3} size="section" />
              오늘의 근무
            </h2>
            <div className="staff-inline">
              <StatusBadge
                name={
                  uncertain
                    ? action.busy
                      ? '처리 중…'
                      : '확인 필요'
                    : active
                      ? '근무 중'
                      : waiting && !another
                        ? '승인 대기'
                        : finished
                          ? '퇴근 완료'
                          : '출근 전'
                }
              />
            </div>
          </div>
          <Clock
            sync={data.sync}
            zone={zone}
            since={active ? start(active) : undefined}
            note={another ? undefined : requestTimes}
          />
          {uncertain ? (
            <div className="staff-form">
              {action.error && (
                <div ref={errorNote} tabIndex={-1}>
                  {alertFor(action.error)}
                </div>
              )}
              <Notice tone="warning">
                <WifiOff size={18} />{' '}
                {checked
                  ? '저장된 기록이 없어요. 다시 기록해 주세요.'
                  : '응답을 받지 못해 저장 여부를 알 수 없어요.'}
              </Notice>
              <Button loading={action.busy} onClick={clock.retry}>
                {checked ? '다시 기록' : '다시 확인'}
              </Button>
              {checked && (
                <Button variant="ghost" disabled={action.busy} onClick={clock.abandon}>
                  최신 정보 보기
                </Button>
              )}
            </div>
          ) : (
            <>
              {!active && !waiting && finished && (
                <Readout
                  items={[
                    ['출근', stamp(start(finished), zone)],
                    ['퇴근', stamp(end(finished) ?? finished.startedAt, zone)],
                    ...(finished.overtime
                      ? [
                          [
                            '연장근무',
                            <span key="overtime" className="staff-over-day">
                              <span className="staff-over">+{duration(finished.overtime.minutes)}</span>
                              {finished.overtime.status === 'pending' && <StatusBadge name="승인 대기" />}
                            </span>,
                          ] as [string, ReactNode],
                        ]
                      : []),
                  ]}
                />
              )}
              {!active && !another && (
                <div className="staff-after">
                  {!waiting && finished?.overtimeOffer && (
                    <Button variant="secondary" onClick={() => ask(finished)}>
                      연장근무 신청
                    </Button>
                  )}
                  {(waiting ? !!waiting.requestedEnd : finished) && work && (
                    <Button variant="secondary" onClick={() => prepare(true)}>
                      추가 근무 기록
                    </Button>
                  )}
                </div>
              )}
              {(active || another || (waiting ? !waiting.requestedEnd : !finished)) &&
                (active || work ? (
                  <div className="staff-form">
                    {schedule && (
                      <p className="staff-note">
                        <CalendarDays size={18} /> {schedule.window.start} ~{' '}
                        {schedule.window.endsNextDay ? '다음 날 ' : ''}
                        {schedule.window.end}
                        {schedule.flexStartFrom &&
                          ' · 출근 ' + schedule.flexStartFrom + ' ~ ' + schedule.flexStartTo}
                        {!!schedule.breaks.length &&
                          ' · 휴게 ' + schedule.breaks.map((b) => b.start + ' ~ ' + b.end).join(', ')}
                      </p>
                    )}
                  </div>
                ) : (
                  <Notice tone="warning">적용할 근무 정책이 없어요. 관리자에게 설정을 요청해 주세요.</Notice>
                ))}
              {action.error && (
                <div tabIndex={-1} ref={errorNote}>
                  {alertFor('근무 기록을 저장하지 못했어요. ' + action.error)}
                </div>
              )}
              {(leaving || (work && (another || (!waiting && !finished)))) && (
                <>
                  <Button loading={action.busy} disabled={clock.reloading} onClick={clock.record}>
                    {leaving ? <LogOut size={17} /> : <LogIn size={17} />}
                    {leaving ? '퇴근하기' : '출근하기'}
                  </Button>
                  {refused && <OutsideNote key={refused.press} leaving={leaving} />}
                </>
              )}
              {(finished || waiting) && !active && another && (
                <Button
                  variant="ghost"
                  disabled={action.busy}
                  onClick={() => {
                    prepare(false)
                    clock.dismiss()
                  }}
                >
                  취소
                </Button>
              )}
            </>
          )}
        </section>
        <div className="staff-stack">
          <Timeline
            {...props}
            initial={today.slice(0, 7) + '-01'}
            revision={snapshot.serverTime}
            requests={requests}
            view={(request) => view(request.id)}
            correct={correct}
          />
          {!!corrections.length && (
            <section className="staff-stack">
              <h2 className="staff-heading">
                내 정정 요청 <Badge tone="neutral">{corrections.length}건</Badge>
              </h2>
              {corrections.map((r) => (
                <RequestCard key={r.id} request={r} zone={zone} />
              ))}
            </section>
          )}
        </div>
      </div>
      {correction && (
        <CorrectionEditor
          {...props}
          target={correction}
          refused={'shift' in correction ? refusedOf(requests, correction.shift) : undefined}
          reviewer={snapshot.reviewer}
          close={() => {
            correct(undefined)
            refresh()
          }}
          saved={() => {
            correct(undefined)
            settled()
          }}
        />
      )}
      {shown && (
        <WaitingRequest
          request={shown}
          reviewer={snapshot.reviewer}
          zone={zone}
          close={() => view(undefined)}
        />
      )}
      {overtime?.overtimeOffer && (
        <OvertimeDialog
          {...props}
          shift={overtime}
          offer={overtime.overtimeOffer}
          refused={refusedOf(requests, overtime)}
          reviewer={snapshot.reviewer}
          close={() => {
            ask(undefined)
            refresh()
          }}
          saved={() => {
            ask(undefined)
            settled()
          }}
        />
      )}
    </div>
  )
}
export function Attendance(props: StaffProps) {
  const [tab, select] = useState('내 근무')
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  return (
    <div className="msw-page staff-root">
      <header className="msw-top staff-header">
        <h1>근태</h1>
        <div className="staff-inline" ref={setToolbar} />
      </header>
      <fieldset className="mg-tabs" aria-label="근태 메뉴">
        <button type="button" aria-pressed={tab === '내 근무'} onClick={() => select('내 근무')}>
          <Clock3 size={16} />내 근무
        </button>
        <button type="button" aria-pressed={tab === '내 휴가'} onClick={() => select('내 휴가')}>
          <CalendarDays size={16} />내 휴가
        </button>
      </fieldset>
      <div hidden={tab !== '내 근무'}>
        <Hours {...props} visible={tab === '내 근무'} />
      </div>
      {tab === '내 휴가' && <Leave {...props} toolbar={toolbar} />}
    </div>
  )
}
