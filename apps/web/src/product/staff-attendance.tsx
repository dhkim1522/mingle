import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  IconTile,
  Input,
  Modal,
  Notice,
  Select,
  toast,
} from '@mingle/ui'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  LogIn,
  LogOut,
  PencilLine,
  WifiOff,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Leave } from './business'
import { useWrite } from './business-common'
import { alertFor, Loading, read, stamp, submitted, useAction, useDiscardGuard, useLoad } from './controls'
import { useFieldErrors } from './field-errors'
import { type FieldRule } from './field-rules'
import { end, locations, modes, start, useShiftClock } from './staff-clock'
import {
  duration,
  noClockOut,
  problem,
  Readout,
  Reason,
  RequestCard,
  type Shift,
  type StaffProps,
  Submit,
  shiftTimes,
} from './staff-common'
import { instant, monthAt, wallClock, zoneLabel } from './workspace-data'

function Clock({ sync, zone, since, note }: { sync: number; zone: string; since?: string; note?: string }) {
  const [time, tick] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const now = new Date(time + sync)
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
      <div>
        {since
          ? `${wallClock(since, zone).slice(11)} 출근 · ${duration(Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60000)))} 경과`
          : (note ?? zoneLabel(zone))}
      </div>
    </div>
  )
}

// Server rejections that blame one of the correction times.
const correctionCodes = {
  INVALID_SHIFT: ['end', '퇴근 시각은 출근 시각보다 늦고 지금보다 이른 시각으로 입력해 주세요.'],
  SHIFT_OVERLAP: ['start', '다른 근무 기록과 겹쳐요. 겹치지 않는 시각으로 입력해 주세요.'],
} as const

export function CorrectionEditor({
  client,
  session,
  shift,
  saved,
  close,
}: { shift: Shift; saved: () => void; close: () => void } & StaffProps) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'start' | 'end' | 'reason'>('staff-correction')
  const zone = session.timeZone
  const before = start(shift),
    after = end(shift)
  const original = (value: string, iso: string | null) =>
    iso && value === wallClock(iso, zone) ? iso : instant(value, zone)
  const ending: FieldRule<'start'> = {
    with: ['start'],
    late: (value, other) => {
      const from = Date.parse(original(other('start'), before) ?? '')
      const until = Date.parse(original(value, after) ?? '')
      if (from >= until) return '퇴근 시각은 출근 시각보다 늦게 입력해 주세요.'
      return until > Date.now() && '퇴근 시각은 지금보다 이른 시각으로 입력해 주세요.'
    },
  }
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const requestedStart = original(read(values, 'start'), before)
        const requestedEnd = original(read(values, 'end'), after)
        const reason = read(values, 'reason')
        const valid = fields.check({
          start: !requestedStart && '출근 시각을 입력해 주세요.',
          end: !requestedEnd && '퇴근 시각을 입력해 주세요.',
          reason: !reason && '정정 사유를 입력해 주세요.',
        })
        if (!valid || !requestedStart || !requestedEnd) return
        try {
          await write(
            '/me/shifts/' + shift.id + '/correction-requests',
            { requestedStart, requestedEnd, reason },
            shift.etag,
          )
          saved()
        } catch (e) {
          if (!fields.fromApi(e, correctionCodes)) action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title="근태 정정 요청"
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <div className="staff-summary">
          <strong>현재 기록 · 근무 정책 {shift.workPolicyVersion}</strong>
          <small>
            {shiftTimes(before, after, zone, true, shift.missed ? noClockOut : undefined)} · {zoneLabel(zone)}
          </small>
        </div>
        <div className="staff-pair">
          <label htmlFor="staff-begin">
            출근 시각
            <Input
              type="datetime-local"
              id="staff-begin"
              name="start"
              defaultValue={wallClock(before, zone)}
              {...fields.field('start')}
            />
            {fields.message('start')}
          </label>
          <label htmlFor="staff-finish">
            퇴근 시각
            <Input
              type="datetime-local"
              id="staff-finish"
              name="end"
              defaultValue={after ? wallClock(after, zone) : ''}
              {...fields.field('end', ending)}
            />
            {fields.message('end')}
          </label>
        </div>
        <Reason
          label="정정 사유"
          field={fields.field('reason', { limit: 1000 })}
          error={fields.message('reason')}
        />
        <small className="mx-muted">인사 담당자가 승인하면 바뀌어요.</small>
        <Submit label="요청 완료" {...action} refresh={close} cancel={() => guard.request(close)} />
      </form>
    </Modal>
  )
}

export function BlockedEditor({
  client,
  session,
  blockedAt,
  saved,
  close,
}: { blockedAt: string; saved: () => void; close: () => void } & StaffProps) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'start' | 'reason'>('staff-blocked')
  const zone = session.timeZone
  const [day, time] = wallClock(blockedAt, zone).split('T')
  const moment = (value: string) => (value === time ? blockedAt : value && instant(`${day}T${value}`, zone))
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const value = read(values, 'start')
        const reason = read(values, 'reason')
        const requestedStart = moment(value)
        const valid = fields.check({
          start: !requestedStart && '출근 시각을 08:52처럼 입력해 주세요.',
          reason: !reason && '정정 사유를 입력해 주세요.',
        })
        if (!valid) return
        try {
          await write('/me/shift-corrections', { requestedStart, reason })
          saved()
        } catch (e) {
          const codes = {
            INVALID_SHIFT: ['start', '지금보다 이른 시각으로 입력해 주세요.'],
            SHIFT_OVERLAP: correctionCodes.SHIFT_OVERLAP,
          } as const
          if (!fields.fromApi(e, codes)) action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title="근태 정정 요청"
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <div className="staff-summary">
          <strong>
            {new Date(blockedAt).toLocaleDateString('ko-KR', {
              month: 'long',
              day: 'numeric',
              weekday: 'long',
              timeZone: zone,
            })}
          </strong>
          <small>출근 기록 없음 · {time}에 막힘</small>
        </div>
        <label htmlFor="staff-blocked-start">
          출근 시각
          <Input
            type="time"
            id="staff-blocked-start"
            name="start"
            defaultValue={time}
            {...fields.field('start', {
              late: (value) =>
                Date.parse(moment(value) ?? '') > Date.now() && '지금보다 이른 시각으로 입력해 주세요.',
            })}
          />
          {fields.message('start')}
        </label>
        <Reason
          label="정정 사유"
          placeholder="예) 사무실 와이파이가 끊겼어요."
          field={fields.field('reason', { limit: 1000 })}
          error={fields.message('reason')}
        />
        <small className="mx-muted">인사 담당자가 승인하면 출근으로 기록돼요.</small>
        <Submit label="정정 요청" {...action} refresh={close} cancel={() => guard.request(close)} />
      </form>
    </Modal>
  )
}

type TimelineProps = StaffProps & {
  initial: string
  revision: string
  pending: string[]
  correct: (item: Shift) => void
}
function Timeline({ client, session, initial, revision, pending, correct }: TimelineProps) {
  const [month, move] = useState(initial)
  const next = monthAt(month, 1)
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Shift>('/me/shifts?from=' + month + '&to=' + next, { signal }),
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
              const waiting = pending.includes(row.id)
              const from = start(row)
              const until = end(row)
              const zone = session.timeZone
              const date = new Date(from).toLocaleDateString('ko-KR', {
                month: 'long',
                day: 'numeric',
                weekday: 'long',
                timeZone: zone,
              })
              return (
                <button
                  type="button"
                  key={row.id}
                  className="staff-row"
                  disabled={waiting}
                  onClick={() => correct(row)}
                >
                  <IconTile
                    icon={Clock3}
                    tone={row.missed ? 'peach' : !until || row.correctionId ? 'mint' : 'gray'}
                  />
                  <span className="staff-grow">
                    <strong>{date}</strong>
                    <small>
                      {shiftTimes(from, until, zone, false, row.missed ? noClockOut : undefined)} ·{' '}
                      {locations[row.location]}
                      <span className="msw-sr"> · 근무 정책 {row.workPolicyVersion}</span>
                    </small>
                    {row.correctionId && (
                      <small>원본 · {shiftTimes(row.startedAt, row.endedAt, zone, true, noClockOut)}</small>
                    )}
                  </span>
                  <span className="staff-inline">
                    {waiting ? (
                      <Badge tone="warning">정정 검토 중</Badge>
                    ) : (
                      <>
                        <Badge tone="neutral">{modes[row.mode]}</Badge>
                        <span className="msw-sr">정정 요청</span>
                        <ChevronRight size={16} />
                      </>
                    )}
                  </span>
                </button>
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
  const [mode, choose] = useState<Schema['WorkMode']>()
  const [location, place] = useState<Schema['Location']>()
  const [correction, correct] = useState<Shift>()
  const [another, prepare] = useState(false)
  const [asking, ask] = useState(false)
  const clock = useShiftClock({
    ...props,
    editing: !!correction || asking,
    settledToo: () => prepare(false),
  })
  const { action, blocks, checked, refresh, reload, settled } = clock
  const errorNote = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!action.error || action.busy || !props.visible) return
    const node = errorNote.current
    node?.focus({ preventScroll: true })
    node?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [action.error, action.busy, props.visible])
  const blockedNote = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (blocks) blockedNote.current?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [blocks])
  if (!clock.data)
    return (
      <div className="staff-content">
        <Loading error={clock.error} reload={reload} />
      </div>
    )
  const { data, today, waiting, finished, uncertain } = clock
  const { work, snapshot, requests } = data
  const active = snapshot.active
  const zone = session.timeZone
  const enabledMode = mode && work?.enabledModes.includes(mode) ? mode : work?.enabledModes[0]
  const oneMode = work?.enabledModes.length === 1 ? work.enabledModes[0] : undefined
  const oneLocation = work?.enabledLocations.length === 1 ? work.enabledLocations[0] : undefined
  const enabledLocation =
    location && work?.enabledLocations.includes(location) ? location : work?.enabledLocations[0]
  // Show the shift's recorded choices while clocked in. A new policy must never rewrite those values.
  const schedule =
    !active || active.workPolicyVersion === work?.version
      ? work?.schedules.find((s) => s.mode === (active?.mode ?? enabledMode))
      : undefined
  const blocked = !active && !waiting && enabledLocation === 'office' ? snapshot.blockedAt : undefined
  const requestTimes =
    waiting &&
    wallClock(waiting.requestedStart, zone).slice(11) +
      (waiting.requestedEnd
        ? ' ~ ' + wallClock(waiting.requestedEnd, zone).slice(11) + ' 근무 요청'
        : ' 출근 요청')
  const record = () => clock.record({ mode: enabledMode, location: enabledLocation })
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
              <Badge tone={uncertain || (waiting && !another) ? 'warning' : active ? 'success' : 'accent'}>
                {uncertain
                  ? action.busy
                    ? '처리 중…'
                    : '확인 필요'
                  : active
                    ? '근무 중'
                    : waiting && !another
                      ? '승인 대기'
                      : finished
                        ? '퇴근 완료'
                        : '출근 전'}
              </Badge>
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
                    ['근무 형태', modes[finished.mode] + ' · ' + locations[finished.location]],
                    ['출근', stamp(start(finished), zone)],
                    ['퇴근', stamp(end(finished) ?? finished.startedAt, zone)],
                  ]}
                />
              )}
              {!active && (waiting ? !!waiting.requestedEnd : finished) && work && !another && (
                <Button variant="secondary" onClick={() => prepare(true)}>
                  새 근무 시작
                </Button>
              )}
              {(active || another || (waiting ? !waiting.requestedEnd : !finished)) &&
                (active || work ? (
                  <div className="staff-form">
                    {active ? (
                      <Readout
                        items={[['근무 형태', modes[active.mode] + ' · ' + locations[active.location]]]}
                      />
                    ) : (
                      work && (
                        <>
                          {/* A single allowed value is not a choice, so it reads like a recorded shift. */}
                          {(oneMode || oneLocation) && (
                            <Readout
                              items={
                                oneMode && oneLocation
                                  ? [['근무 형태', modes[oneMode] + ' · ' + locations[oneLocation]]]
                                  : oneMode
                                    ? [['근무 형태', modes[oneMode]]]
                                    : [['근무 장소', oneLocation && locations[oneLocation]]]
                              }
                            />
                          )}
                          {!(oneMode && oneLocation) && (
                            <div className={oneMode || oneLocation ? undefined : 'staff-pair'}>
                              {!oneMode && (
                                <label htmlFor="staff-mode">
                                  근무 형태
                                  <Select
                                    id="staff-mode"
                                    value={enabledMode}
                                    disabled={!!waiting && !another}
                                    onChange={(e) => choose(e.target.value as Schema['WorkMode'])}
                                  >
                                    {work.enabledModes.map((v) => (
                                      <option key={v} value={v}>
                                        {modes[v]}
                                      </option>
                                    ))}
                                  </Select>
                                </label>
                              )}
                              {!oneLocation && (
                                <label htmlFor="staff-location">
                                  근무 장소
                                  <Select
                                    id="staff-location"
                                    value={enabledLocation}
                                    disabled={!!waiting && !another}
                                    onChange={(e) => place(e.target.value as Schema['Location'])}
                                  >
                                    {work.enabledLocations.map((v) => (
                                      <option key={v} value={v}>
                                        {locations[v]}
                                      </option>
                                    ))}
                                  </Select>
                                </label>
                              )}
                            </div>
                          )}
                        </>
                      )
                    )}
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
                  <Notice tone="warning">
                    적용할 근무 정책이 없어요. 회사 관리자에게 설정을 요청해 주세요.
                  </Notice>
                ))}
              {action.error && (
                <div tabIndex={-1} ref={errorNote}>
                  {alertFor('근무 기록을 저장하지 못했어요. ' + action.error)}
                </div>
              )}
              {blocked && (!finished || another) && (
                <div className="staff-stack" ref={blockedNote}>
                  <Notice tone="danger" icon={WifiOff}>
                    <span>
                      <b>회사 인터넷에 연결해야 출근할 수 있어요.</b>
                      <br />
                      회사 와이파이나 사무실 인터넷에 연결한 뒤 다시 눌러 주세요.
                    </span>
                  </Notice>
                  <Button variant="secondary" onClick={() => ask(true)}>
                    <PencilLine size={17} />
                    정정 요청
                  </Button>
                </div>
              )}
              {(active ||
                (waiting && !waiting.requestedEnd) ||
                (work && (another || (!waiting && !finished)))) && (
                <Button loading={action.busy} disabled={clock.reloading} onClick={record}>
                  {active || (waiting && !another) ? <LogOut size={17} /> : <LogIn size={17} />}
                  {active || (waiting && !another) ? '퇴근 기록' : '출근 기록'}
                </Button>
              )}
              {(finished || waiting) && !active && another && (
                <Button variant="ghost" disabled={action.busy} onClick={() => prepare(false)}>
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
            pending={requests.filter((r) => r.status === 'pending').flatMap((r) => r.shiftId ?? [])}
            correct={correct}
          />
          {!!requests.length && (
            <section className="staff-stack">
              <h2 className="staff-heading">
                내 정정 요청 <Badge tone="neutral">{requests.length}건</Badge>
              </h2>
              {requests.map((r) => (
                <RequestCard key={r.id} request={r} zone={zone} />
              ))}
            </section>
          )}
        </div>
      </div>
      {asking && snapshot.blockedAt && (
        <BlockedEditor
          {...props}
          blockedAt={snapshot.blockedAt}
          close={() => {
            ask(false)
            refresh()
          }}
          saved={() => {
            ask(false)
            settled()
            toast.success('인사 담당자에게 정정을 요청했어요.')
          }}
        />
      )}
      {correction && (
        <CorrectionEditor
          {...props}
          shift={correction}
          close={() => {
            correct(undefined)
            refresh()
          }}
          saved={() => {
            correct(undefined)
            settled()
            toast.success('인사 담당자에게 근무 시각 정정을 요청했어요.')
          }}
        />
      )}
    </div>
  )
}
export function Attendance(props: StaffProps) {
  const [tab, select] = useState('내 근태')
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  return (
    <div className="msw-page staff-root">
      <header className="msw-top staff-header">
        <h1>근태·휴가</h1>
        <div className="staff-inline" ref={setToolbar} />
      </header>
      <fieldset className="mg-tabs" aria-label="근태·휴가 메뉴">
        <button type="button" aria-pressed={tab === '내 근태'} onClick={() => select('내 근태')}>
          <Clock3 size={16} />내 근태
        </button>
        <button type="button" aria-pressed={tab === '내 휴가'} onClick={() => select('내 휴가')}>
          <CalendarDays size={16} />내 휴가
        </button>
      </fieldset>
      <div hidden={tab !== '내 근태'}>
        <Hours {...props} visible={tab === '내 근태'} />
      </div>
      {tab === '내 휴가' && <Leave {...props} toolbar={toolbar} />}
    </div>
  )
}
