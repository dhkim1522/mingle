import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconTile, Notice, toast } from '@mingle/ui'
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  LogIn,
  LogOut,
  type LucideIcon,
  SquareCheck,
  WifiOff,
} from 'lucide-react'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { serverNow } from './api'
import { scheduleOf } from './business-labels'
import {
  alertFor,
  errorMessage,
  type Kept,
  Loading,
  Missing,
  StatusBadge,
  useAction,
  useLoad,
  useReturnRefresh,
} from './controls'
import { dayProgress, daysBetween, dayWorked } from './home-day'
import { mailTime } from './mail'
import { CorrectionEditor } from './staff-attendance'
import { closedState, end, start, useShiftClock } from './staff-clock'
import { OutsideNote, type Shift, type StaffProps, shiftTimes } from './staff-common'
import { ShiftGapsDialog, ShiftReviewDialog, weekLabel } from './staff-gaps'
import { leaveDates } from './business-common'
import { dayLabel, periodLabel, type Schedule, type Task, wallClock } from './workspace-data'
import type { WorkDestination } from './workspace-tasks'
import './staff.css'
import './home.css'

type HomeData = Schema['Home']
type HomeEvent = Schema['HomeEvent']
type Clock = ReturnType<typeof useShiftClock>
const shown = 5

function Row({
  mark,
  title,
  note,
  end,
  past,
  ...props
}: { mark?: ReactNode; title: string; note: string; end?: ReactNode; past?: boolean } & Pick<
  ComponentProps<'button'>,
  'onClick' | 'disabled'
>) {
  return (
    <Button variant="ghost" className="home-row" data-past={past || undefined} {...props}>
      {mark}
      <span className="home-text">
        <strong>{title}</strong>
        <small>{note}</small>
      </span>
      {end}
      <ChevronRight size={16} />
    </Button>
  )
}

function Nothing({ icon, tone, children }: { icon: LucideIcon; tone: 'lilac' | 'blue'; children: string }) {
  return (
    <div className="home-nothing">
      <IconTile icon={icon} tone={tone} />
      {children}
    </div>
  )
}

function Punch({ clock, session, now }: { clock: Clock; session: Schema['Session']; now: string }) {
  const zone = session.timeZone
  const { action, checked } = clock
  if (!clock.data)
    return (
      <section className="staff-panel" aria-label="오늘의 근무">
        <Loading error={clock.error} reload={clock.reload} />
      </section>
    )
  const { closed, data, entering, finished, leaving, refused, uncertain, waiting } = clock
  const { snapshot, work } = data
  const { active, activeHours: hours } = snapshot
  const kept = active ?? finished
  const schedule = waiting && !active ? undefined : scheduleOf(work, kept)
  const wall = (value: string) => wallClock(value, zone)
  const progress =
    finished && !active && !waiting
      ? dayWorked({ schedule, since: wall(start(finished)), until: wall(end(finished) ?? start(finished)) })
      : schedule &&
        (!active || hours) &&
        dayProgress({
          schedule,
          now,
          planned: hours && { from: wall(hours.startsAt), to: wall(hours.endsAt) },
          workdays: work?.workdays,
          daysOff: work?.daysOff,
          onLeave: closed === 'leave',
          over: closed === 'ended',
        })
  const pressable = leaving || (entering && !waiting && !finished)
  const title = active
    ? `${wallClock(start(active), zone).slice(11)} 출근`
    : waiting
      ? waiting.requestedEnd
        ? shiftTimes(waiting.requestedStart, waiting.requestedEnd, zone, false)
        : `${wallClock(waiting.requestedStart, zone).slice(11)} 출근`
      : '오늘의 근무'
  const state = uncertain
    ? action.busy
      ? '처리 중…'
      : '확인 필요'
    : active
      ? '근무 중'
      : waiting
        ? '승인 대기'
        : finished
          ? '퇴근 완료'
          : closed
            ? closedState(snapshot.auto)
            : '출근 전'
  return (
    <section className="staff-panel" aria-label="오늘의 근무">
      <div className="home-punch">
        <div className="home-shift">
          <IconTile icon={Clock3} />
          <div className="home-text">
            <h2>
              {title}
              {state && <StatusBadge name={state} />}
            </h2>
          </div>
        </div>
        {progress && (
          <div className="home-meter">
            <i aria-hidden="true">
              <i style={{ width: `${progress.done * 100}%` }} />
            </i>
            <div>
              <small>{progress.from}</small>
              <strong>{progress.text}</strong>
              <small>{progress.to}</small>
            </div>
          </div>
        )}
        {uncertain ? (
          <Button loading={action.busy} onClick={clock.retry}>
            {checked ? '다시 기록' : '다시 확인'}
          </Button>
        ) : (
          pressable && (
            <Button loading={action.busy} disabled={clock.reloading || clock.guarded} onClick={clock.record}>
              {leaving ? <LogOut size={17} /> : <LogIn size={17} />}
              {leaving ? '퇴근하기' : '출근하기'}
            </Button>
          )
        )}
      </div>
      {uncertain && (
        <Notice tone="warning" icon={WifiOff}>
          {checked
            ? '저장된 기록이 없어요. 다시 기록해 주세요.'
            : '응답을 받지 못해 저장 여부를 알 수 없어요.'}
        </Notice>
      )}
      {!work && !leaving && !waiting && !finished && (
        <Missing session={session} section="attendance">
          적용할 근무 정책이 없어요.
        </Missing>
      )}
      {action.error && alertFor('근무 기록을 저장하지 못했어요. ' + action.error)}
      {refused && pressable && !uncertain && <OutsideNote key={refused.press} leaving={leaving} />}
    </section>
  )
}

function approvalNote(item: HomeData['approvals'][number], zone: string) {
  const parts = ['결재', item.authorName]
  if (item.leaveUnit && item.leaveStartsAt && item.leaveEndsAt)
    parts.push(
      leaveDates({ unit: item.leaveUnit, startsAt: item.leaveStartsAt, endsAt: item.leaveEndsAt }, zone),
    )
  else if (item.amountKrw !== undefined) parts.push(`${item.amountKrw.toLocaleString('ko-KR')}원`)
  return parts.join(' · ')
}

export function Home({
  client,
  session,
  revision,
  kept,
  showWork,
  openApproval,
  openCalendar,
  openMail,
}: StaffProps & {
  revision: number
  kept: Kept
  showWork: (next: WorkDestination) => void
  openApproval: (id: string) => void
  openCalendar: (event?: Schema['CompanyEvent']) => void
  openMail: (id?: string) => void
}) {
  const zone = session.timeZone
  const [correction, correct] = useState<Shift>()
  const [reviewing, review] = useState<Schema['ShiftReview']>()
  const [gaps, showGaps] = useState(false)
  const [all, showAll] = useState(false)
  // Yesterday's tasks and hours say nothing about today, so only what was read today is shown again.
  const [opened] = useState(() => wallClock(new Date(serverNow()).toISOString(), zone).slice(0, 10))
  const clock = useShiftClock({
    client,
    session,
    editing: !!correction,
    kept: { views: kept, key: 'clock ' + opened },
  })
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const home = await client.request<HomeData>('/me/home', { signal })
        return { ...home, ahead: Date.parse(home.serverTime) - Date.now() }
      },
      [client],
    ),
    {
      keepOnReload: true,
      keepOnError: true,
      revision: String(revision),
      kept: { views: kept, key: 'home ' + opened },
    },
  )
  useReturnRefresh(reload)
  useEffect(() => {
    window.addEventListener('mingle:business', reload)
    return () => window.removeEventListener('mingle:business', reload)
  }, [reload])
  // Server time, so a wrong device clock neither shifts the bar nor the date.
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 15_000)
    return () => clearInterval(timer)
  }, [])
  const instant = new Date(Date.now() + (data?.ahead ?? 0))
  const now = wallClock(instant.toISOString(), zone)
  const today = now.slice(0, 10)
  const outdated = !!data && data.today < today
  useEffect(() => {
    if (outdated) reload()
  }, [outdated, reload])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (all) list.current?.querySelectorAll<HTMLElement>('.home-row')[shown]?.focus({ preventScroll: true })
  }, [all])
  const opening = useAction()
  const follow = (job: () => Promise<void>) =>
    void opening.run(() => job().catch((e) => void toast.error(errorMessage(e))))
  const openEvent = (item: HomeEvent) =>
    follow(async () => {
      const { teamId } = item
      if (item.type === 'company' || !teamId)
        return openCalendar(await client.request<Schema['CompanyEvent']>(`/company/events/${item.id}`))
      const event = await client.request<Schedule>(`/events/${item.id}`)
      showWork({ teamId, event, calendar: true, day: wallClock(event.startsAt, zone).slice(0, 10) })
    })

  const missed = clock.data?.snapshot.missed ?? []
  const waited = (at: string) => {
    const age = daysBetween(wallClock(at, zone), today)
    return <small>{age > 1 ? `${age}일 전` : age === 1 ? '어제' : '오늘'} 요청</small>
  }
  const rows = data && [
    ...(data.shiftGaps
      ? [
          <Row
            key="gaps"
            mark={<IconTile icon={Clock3} tone="peach" />}
            title="지난주 출퇴근 누락"
            note={`근태 · ${weekLabel(data.shiftGaps.from, data.shiftGaps.through)}`}
            end={<small>{data.shiftGaps.people}명</small>}
            onClick={() => showGaps(true)}
          />,
        ]
      : []),
    ...missed.map((shift) => {
      const from = wallClock(start(shift), zone)
      const day = daysBetween(from, today) === 1 ? '어제' : dayLabel(from)
      return (
        <Row
          key={shift.id}
          mark={<IconTile icon={Clock3} tone="peach" />}
          title={`${day} 퇴근 시각 입력`}
          note={`근태 · ${dayLabel(from)} ${from.slice(11)} 출근`}
          onClick={() => correct(shift)}
        />
      )
    }),
    ...data.tasks.map((task) => {
      const late = daysBetween(task.dueOn, today)
      return (
        <Row
          key={task.id}
          mark={<IconTile icon={SquareCheck} />}
          title={task.title}
          note={['업무', task.projectName].filter(Boolean).join(' · ')}
          end={late > 0 ? <StatusBadge name="N일 지남">{late}일 지남</StatusBadge> : <small>오늘까지</small>}
          onClick={() =>
            follow(async () =>
              showWork({ teamId: task.teamId, task: await client.request<Task>(`/tasks/${task.id}`) }),
            )
          }
        />
      )
    }),
    ...data.approvals.map((item) => (
      <Row
        key={item.id}
        mark={<IconTile icon={ClipboardCheck} tone="mint" />}
        title={item.title}
        note={approvalNote(item, zone)}
        end={waited(item.submittedAt)}
        onClick={() => openApproval(item.id)}
      />
    )),
    ...data.shiftReviews.map((item) => {
      const { id, missingDate, originalStart, requestedStart, requestedAt } = item.request
      return (
        <Row
          key={id}
          mark={<IconTile icon={Clock3} tone="peach" />}
          title={item.request.overtime ? '연장근무 신청' : '근태 정정 요청'}
          note={`근태 · ${item.displayName} · ${dayLabel(missingDate ?? wallClock(originalStart ?? requestedStart, zone))}`}
          end={waited(requestedAt)}
          onClick={() => review(item)}
        />
      )
    }),
  ]
  const ready = (data || error) && (clock.data || clock.error)
  return (
    <div className="msw-page home">
      <header className="msw-top">
        <h1>홈</h1>
        <time dateTime={today}>
          {instant.toLocaleDateString('ko-KR', {
            month: 'long',
            day: 'numeric',
            weekday: 'long',
            timeZone: zone,
          })}
        </time>
      </header>
      {!ready ? (
        <Loading />
      ) : (
        <>
          <Punch clock={clock} session={session} now={now} />
          {!data || !rows ? (
            <Loading error={error} reload={reload} />
          ) : (
            <div className="home-columns" data-mail={!!data.mail || undefined}>
              <section className="staff-panel" aria-labelledby="home-todo">
                <div className="home-head">
                  <h2 id="home-todo">할 일</h2>
                  {!!rows.length && <Badge tone="neutral">{rows.length}건</Badge>}
                </div>
                {rows.length ? (
                  <div className="home-list" ref={list}>
                    {all ? rows : rows.slice(0, shown)}
                  </div>
                ) : (
                  <Nothing icon={SquareCheck} tone="lilac">
                    할 일이 없어요
                  </Nothing>
                )}
                {!all && rows.length > shown && (
                  <Button variant="secondary" onClick={() => showAll(true)}>
                    {rows.length - shown}건 더 보기
                    <ChevronDown size={17} />
                  </Button>
                )}
              </section>
              <div className="home-side">
                <section className="staff-panel" aria-labelledby="home-events">
                  <div className="home-head">
                    <h2 id="home-events">오늘 일정</h2>
                    {!!data.events.length && <Badge tone="neutral">{data.events.length}건</Badge>}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="오늘 일정 전체 보기"
                      onClick={() => openCalendar()}
                    >
                      전체 보기
                      <ArrowRight size={16} />
                    </Button>
                  </div>
                  {data.events.length ? (
                    <div className="home-list">
                      {data.events.map((item) => (
                        <Row
                          key={item.id}
                          mark={<i className="home-bar" aria-hidden="true" />}
                          title={item.title}
                          note={[
                            item.allDay
                              ? '하루 종일'
                              : periodLabel(wallClock(item.startsAt, zone), wallClock(item.endsAt, zone)),
                            item.place,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          past={Date.parse(item.endsAt) <= instant.getTime()}
                          onClick={() => openEvent(item)}
                        />
                      ))}
                    </div>
                  ) : (
                    <Nothing icon={CalendarDays} tone="blue">
                      오늘 일정이 없어요
                    </Nothing>
                  )}
                </section>
                {data.mail && (
                  <section className="staff-panel" aria-labelledby="home-mail">
                    <div className="home-head">
                      <h2 id="home-mail">새 메일</h2>
                      <Badge tone="neutral">{data.mail.unread}건</Badge>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="새 메일 전체 보기"
                        onClick={() => openMail()}
                      >
                        전체 보기
                        <ArrowRight size={16} />
                      </Button>
                    </div>
                    <div className="home-list">
                      {data.mail.items.map((item) => (
                        <Row
                          key={item.id}
                          title={item.subject || '제목 없음'}
                          note={item.fromName}
                          end={<small>{mailTime(item.at, zone)}</small>}
                          onClick={() => openMail(item.id)}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {reviewing && (
        <ShiftReviewDialog
          client={client}
          session={session}
          review={reviewing}
          done={() => {
            review(undefined)
            reload()
          }}
        />
      )}
      {gaps && (
        <ShiftGapsDialog
          client={client}
          session={session}
          close={() => {
            showGaps(false)
            reload()
          }}
        />
      )}
      {correction && clock.data && (
        <CorrectionEditor
          client={client}
          session={session}
          target={{ shift: correction }}
          reviewer={clock.data.snapshot.reviewer}
          close={() => {
            correct(undefined)
            clock.refresh()
          }}
          saved={() => {
            correct(undefined)
            clock.settled()
          }}
        />
      )}
    </div>
  )
}
