import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconButton, Input, Modal, Notice, Select, Tabs } from '@mingle/ui'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ClockArrowDown,
  ClockArrowUp,
  RefreshCw,
  WifiOff,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { Leave } from './business'
import { useWrite } from './business-common'
import { alertFor, Loading, read, stamp, submitted, useAction, useDiscardGuard, useLoad } from './controls'
import {
  problem,
  Readout,
  Reason,
  RequestCard,
  type Shift,
  type StaffProps,
  Submit,
  shiftTimes,
} from './staff-common'
import { instant, monthAt, wallClock } from './workspace-data'

const locations = { office: '사무실', remote: '재택', field: '외근' }
const modes = { fixed: '고정 출퇴근', flexible: '시차·유연근무', shiftNight: '교대·야간' }
type Snapshot = Schema['CurrentShift']
type Command = { key: string; shift?: Shift; body?: Schema['ClockIn']; previous?: string }
function start(shift: Shift) {
  return shift.effectiveStartedAt ?? shift.startedAt
}
function end(shift: Shift) {
  return shift.effectiveEndedAt ?? shift.endedAt
}

function Clock({ sync, zone }: { sync: number; zone: string }) {
  const [time, tick] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const now = new Date(time + sync)
  return (
    <div className="staff-time">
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
    </div>
  )
}

function CorrectionEditor({
  client,
  session,
  shift,
  saved,
  close,
}: { shift: Shift; saved: () => void; close: () => void } & StaffProps) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const zone = session.timeZone
  const before = start(shift),
    after = end(shift)
  const original = (value: string, iso: string | null) =>
    iso && value === wallClock(iso, zone) ? iso : instant(value, zone)
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const requestedStart = original(read(values, 'start'), before)
        const requestedEnd = original(read(values, 'end'), after)
        const reason = read(values, 'reason')
        if (!requestedStart || !requestedEnd || Date.parse(requestedStart) >= Date.parse(requestedEnd)) {
          action.setError('퇴근 시각은 출근 시각보다 늦어야 합니다.')
          return
        }
        if (!reason) {
          action.setError('정정 사유를 입력하세요.')
          return
        }
        try {
          await write(
            '/me/shifts/' + shift.id + '/correction-requests',
            { requestedStart, requestedEnd, reason },
            shift.etag,
          )
          saved()
        } catch (e) {
          action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title="근무 시각 정정 요청"
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" onChangeCapture={guard.markEdited} onSubmit={submit}>
        <small>인사 담당자가 승인하면 반영됩니다. 원래 기록도 보관합니다.</small>
        <small>
          현재 기록 · {shiftTimes(before, after, zone)} ({zone})
        </small>
        <label htmlFor="staff-begin">
          출근 시각
          <Input
            type="datetime-local"
            id="staff-begin"
            name="start"
            defaultValue={wallClock(before, zone)}
            required
          />
        </label>
        <label htmlFor="staff-finish">
          퇴근 시각
          <Input
            type="datetime-local"
            id="staff-finish"
            name="end"
            defaultValue={after ? wallClock(after, zone) : ''}
            required
          />
        </label>
        <Reason label="정정 사유" />
        <Submit label="정정 요청 보내기" {...action} refresh={close} />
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
    <section className="staff-panel">
      <div className="staff-row">
        <h3>근무 기록</h3>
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
        <EmptyState icon={Clock3} title="선택한 달에 근무 기록이 없습니다" />
      ) : (
        <div className="staff-list">
          {data.map((row) => (
            <div key={row.id} className="staff-row">
              <div className="staff-grow">
                <strong>{shiftTimes(start(row), end(row), session.timeZone)}</strong>
                <small>
                  {modes[row.mode]} · {locations[row.location]} · 근무 정책 {row.workPolicyVersion}
                </small>
                {row.correctionId && (
                  <small>원본 · {shiftTimes(row.startedAt, row.endedAt, session.timeZone)}</small>
                )}
              </div>
              {pending.includes(row.id) ? (
                <Badge tone="warning">정정 검토 중</Badge>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => correct(row)}>
                  정정 요청
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Hours(props: StaffProps & { visible: boolean }) {
  const { client, session } = props
  const { data, error, reload, reloading } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [policies, requests, snapshot] = await Promise.all([
          client.request<Schema['Policies']>('/me/policies', { signal }),
          client.list<Schema['CorrectionRequest']>('/me/shift-corrections', { signal }),
          client.request<Snapshot>('/me/shifts/current', { signal }),
        ])
        return { work: policies.work, requests, snapshot, sync: Date.parse(snapshot.serverTime) - Date.now() }
      },
      [client],
    ),
    { keepOnReload: true },
  )
  const action = useAction()
  const [mode, choose] = useState<Schema['WorkMode']>()
  const [location, place] = useState<Schema['Location']>()
  const [uncertain, hold] = useState<Command>()
  const [checked, verify] = useState(false)
  const [feedback, notify] = useState('')
  const [correction, correct] = useState<Shift>()
  const [another, prepare] = useState(false)
  const errorNote = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!action.error || action.busy || !props.visible) return
    const node = errorNote.current
    node?.focus({ preventScroll: true })
    node?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [action.error, action.busy, props.visible])
  // The hours panel stays mounted under the leave tab. Fetch a fresh snapshot on return.
  const previousVisible = useRef(props.visible)
  useEffect(() => {
    const refreshIfReady = () => {
      if (document.hidden || !props.visible || correction || uncertain || action.busy) return
      notify('')
      reload()
    }
    if (!previousVisible.current && props.visible) refreshIfReady()
    previousVisible.current = props.visible
    window.addEventListener('mingle:business', refreshIfReady)
    window.addEventListener('online', refreshIfReady)
    document.addEventListener('visibilitychange', refreshIfReady)
    return () => {
      window.removeEventListener('mingle:business', refreshIfReady)
      window.removeEventListener('online', refreshIfReady)
      document.removeEventListener('visibilitychange', refreshIfReady)
    }
  }, [reload, correction, uncertain, action.busy, props.visible])
  const refresh = () => {
    action.setError('')
    notify('')
    reload()
  }
  if (!data)
    return (
      <div className="staff-content">
        <Loading error={error} reload={reload} />
      </div>
    )
  const { work, snapshot, requests } = data
  const active = snapshot.active
  const last = snapshot.latestCompleted
  const zone = session.timeZone
  const today = wallClock(snapshot.serverTime, zone).slice(0, 10)
  const finished = last && wallClock(end(last) ?? start(last), zone).startsWith(today) ? last : null
  const current = active ?? finished
  const enabledMode = mode && work?.enabledModes.includes(mode) ? mode : work?.enabledModes[0]
  const enabledLocation =
    location && work?.enabledLocations.includes(location) ? location : work?.enabledLocations[0]
  const schedule = work?.schedules.find((s) => s.mode === enabledMode)
  const saved = (message: string) => {
    hold(undefined)
    prepare(false)
    verify(false)
    notify(message)
    reload()
  }
  async function send(command: Command) {
    verify(false)
    notify('')
    const { key, shift, body } = command
    try {
      const result = await client.request<Shift>(shift ? '/me/shifts/' + shift.id + '/end' : '/me/shifts', {
        method: 'POST',
        key,
        body,
        etag: shift?.etag,
      })
      saved(
        (shift ? '퇴근' : '출근') +
          '을 기록했어요. ' +
          stamp(shift ? (end(result) ?? result.startedAt) : result.startedAt, zone),
      )
    } catch (e) {
      if (!(e instanceof ApiError) || e.status >= 500) {
        hold(command)
      } else {
        hold(undefined)
        action.setError(problem(e))
        reload()
      }
    }
  }
  async function reconcile(command: Command) {
    const result = await client.request<Snapshot>('/me/shifts/current')
    const resolved = command.shift
      ? !!end(await client.request<Shift>('/me/shifts/' + command.shift.id))
      : !!result.active || result.latestCompleted?.id !== command.previous
    if (resolved) saved('서버에 저장된 근무 기록을 확인했어요.')
    else verify(true)
  }
  function record() {
    const key = crypto.randomUUID()
    if (active) void action.run(() => send({ key, shift: active }))
    else if (work && enabledMode && enabledLocation)
      void action.run(() =>
        send({
          key,
          previous: last?.id,
          body: { mode: enabledMode, location: enabledLocation, workPolicyVersion: work.version },
        }),
      )
  }
  return (
    <div className="staff-content">
      <div className="staff-row">
        <div>
          <h2>오늘의 근무</h2>
          <p className="staff-muted">
            {session.membership.tenantName} · 서버 시간 기준 ({zone})
          </p>
        </div>
        <IconButton
          label="근태 새로고침"
          onClick={refresh}
          disabled={action.busy || reloading || !!uncertain}
        >
          <RefreshCw size={18} />
        </IconButton>
      </div>
      {feedback && <Notice tone="success">{feedback}</Notice>}
      <div className="staff-attendance">
        <section className="staff-panel staff-clock">
          <div className="staff-row">
            <h3>
              <Clock3 size={20} /> 출퇴근
            </h3>
            <Badge tone={uncertain ? 'warning' : active ? 'success' : 'accent'}>
              {uncertain
                ? action.busy
                  ? '처리 중'
                  : '확인 필요'
                : active
                  ? '근무 중'
                  : finished
                    ? '퇴근 완료'
                    : '출근 전'}
            </Badge>
          </div>
          <Clock sync={data.sync} zone={zone} />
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
              <Button
                loading={action.busy}
                onClick={() => void action.run(() => (checked ? send(uncertain) : reconcile(uncertain)))}
              >
                {checked ? (uncertain.shift ? '퇴근 다시 기록' : '출근 다시 기록') : '저장 여부 확인'}
              </Button>
              {checked && (
                <Button
                  variant="ghost"
                  disabled={action.busy}
                  onClick={() => {
                    hold(undefined)
                    refresh()
                  }}
                >
                  기록 다시 불러오기
                </Button>
              )}
            </div>
          ) : (
            <>
              {current && (
                <Readout
                  items={[
                    ['근무 형태', modes[current.mode] + ' · ' + locations[current.location]],
                    ['출근', stamp(start(current), zone)],
                    ['퇴근', end(current) ? stamp(end(current) ?? '', zone) : '기록 전'],
                  ]}
                />
              )}
              {!active && finished && work && !another && (
                <Button variant="secondary" onClick={() => prepare(true)}>
                  새 근무 시작
                </Button>
              )}
              {!active &&
                (!finished || another) &&
                (work ? (
                  <div className="staff-form">
                    <div className="staff-pair">
                      <label htmlFor="staff-mode">
                        근무 형태
                        <Select
                          id="staff-mode"
                          value={enabledMode}
                          onChange={(e) => choose(e.target.value as Schema['WorkMode'])}
                        >
                          {work.enabledModes.map((v) => (
                            <option key={v} value={v}>
                              {modes[v]}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label htmlFor="staff-location">
                        근무 장소
                        <Select
                          id="staff-location"
                          value={enabledLocation}
                          onChange={(e) => place(e.target.value as Schema['Location'])}
                        >
                          {work.enabledLocations.map((v) => (
                            <option key={v} value={v}>
                              {locations[v]}
                            </option>
                          ))}
                        </Select>
                      </label>
                    </div>
                    {schedule && (
                      <p className="staff-note">
                        <CalendarDays size={18} /> {schedule.window.start} –{' '}
                        {schedule.window.endsNextDay ? '다음 날 ' : ''}
                        {schedule.window.end}
                        {schedule.flexStartFrom &&
                          ' · 출근 ' + schedule.flexStartFrom + ' – ' + schedule.flexStartTo}
                        {!!schedule.breaks.length &&
                          ' · 휴게 ' + schedule.breaks.map((b) => b.start + ' – ' + b.end).join(', ')}
                      </p>
                    )}
                  </div>
                ) : (
                  <Notice tone="warning">
                    적용할 근무 정책이 없어요. 회사 관리자에게 설정을 요청하세요.
                  </Notice>
                ))}
              {action.error && (
                <div tabIndex={-1} ref={errorNote}>
                  {alertFor('근무 기록을 저장하지 못했어요. ' + action.error)}
                </div>
              )}
              {(active || (work && (!finished || another))) && (
                <Button size="lg" loading={action.busy} disabled={reloading} onClick={record}>
                  {active ? <ClockArrowUp size={18} /> : <ClockArrowDown size={18} />}
                  {active ? '퇴근 기록하기' : '출근 기록하기'}
                </Button>
              )}
              {finished && !active && another && (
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
            pending={requests.filter((r) => r.status === 'pending').map((r) => r.shiftId)}
            correct={correct}
          />
          {!!requests.length && (
            <section className="staff-stack">
              <h3>내 정정 요청 · {requests.length}건</h3>
              {requests.map((r) => (
                <RequestCard key={r.id} request={r} zone={zone} />
              ))}
            </section>
          )}
        </div>
      </div>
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
            saved('인사 담당자에게 근무 시각 정정을 요청했어요.')
          }}
        />
      )}
    </div>
  )
}
export function Attendance(props: StaffProps) {
  const [tab, select] = useState('내 근태')
  return (
    <div className="staff-root">
      <div className="staff-header">
        <h1>근태·휴가</h1>
        <Tabs label="근태·휴가 메뉴" items={['내 근태', '휴가']} active={tab} onChange={select} />
      </div>
      <div hidden={tab !== '내 근태'}>
        <Hours {...props} visible={tab === '내 근태'} />
      </div>
      {tab === '휴가' && <Leave {...props} />}
    </div>
  )
}
