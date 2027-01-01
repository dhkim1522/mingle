import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  Checkbox,
  CheckList,
  IconButton,
  IconTile,
  Input,
  TimeInput,
  Modal,
  Notice,
  Tabs,
  toast,
  UpdateInfo,
} from '@mingle/ui'
import { ScheduleItem } from '@mingle/ui/patterns/work'
import {
  CalendarDays,
  CalendarHeart,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListFilter,
  Network,
  Plus,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, isTransient } from './api'
import { useEditConflict } from './edit-conflict'
import { type EditPart, each } from './edit-merge'
import { AudienceList, AudienceSummary, AudienceTree, CalendarTree } from './schedule-audience'
import './company-calendar.css'
import {
  alertFor,
  EditButton,
  errorMessage,
  type Kept,
  Loading,
  read,
  stamp,
  submitted,
  useAction,
  useCommand,
  useDiscardGuard,
} from './controls'
import { useFieldErrors } from './field-errors'
import { endAfter, keepLength } from './field-rules'
import { PeopleField } from './people-picker'
import {
  type Directory,
  dayAt,
  dayInMonth,
  instant,
  memberLabel,
  monthAt,
  monthGrid,
  periodLabel,
  type Schedule,
  updateInfo,
  useLatestEvent,
  wallClock,
} from './workspace-data'
import { EventEditor } from './workspace-editors'
import { type CalendarSpan, MonthView } from './workspace-tasks'

type CompanyEvent = Schema['CompanyEvent']
type Month = Pick<Schema['CompanyCalendar'], 'items' | 'holidays'>
type CompanyItem = Schema['CompanyCalendarItem']
type Kind = CompanyEvent['kind']
const eventParts: EditPart<CompanyEvent>[] = [
  ...each<CompanyEvent>('title', 'location', 'attendeeIds', 'audienceTeamIds'),
  { keys: ['startsAt', 'endsAt', 'allDay'], carries: ['timeZone'] },
]
const kindLabel: Record<Kind, string> = { meeting: '외근·미팅', company: '회사 행사' }

const recentKey = (directory: Directory) =>
  `mingle.companyCalendar.audience.${directory.session.membership.tenantId}.${directory.me}`
function rememberAudience(directory: Directory, ids: string[]) {
  try {
    localStorage.setItem(recentKey(directory), JSON.stringify(ids))
  } catch {
    // Storage may be unavailable in a private browser window.
  }
}
/** My teams, then the audience I last shared an event with from this device. Nothing is chosen for me. */
function quickAudiences(directory: Directory, tree: AudienceTree) {
  const quick = directory.myTeams.map((team) => ({ label: `내 팀 · ${team.name}`, ids: [team.id] }))
  let recent: unknown
  try {
    recent = JSON.parse(localStorage.getItem(recentKey(directory)) ?? 'null')
  } catch {
    recent = null
  }
  if (!Array.isArray(recent)) return quick
  const ids = recent.filter((id) => typeof id === 'string')
  const { summary, valid } = tree.describe(ids)
  if (!valid || (ids.length === 1 && quick.some((one) => one.ids[0] === ids[0]))) return quick
  const label = summary[0] + (summary.length > 1 ? ` 외 ${summary.length - 1}` : '')
  return [...quick, { label: `최근 · ${label}`, ids }]
}

type Filters = { absence: boolean; meeting: boolean; company: boolean; teams: string[]; mine: boolean }

function useFilters(directory: Directory, teams: string[]) {
  const key = `mingle.companyCalendar.${directory.session.membership.tenantId}.${directory.me}`
  const [filters, setFilters] = useState<Filters>(() => {
    const fallback = { absence: true, meeting: true, company: true, teams, mine: false }
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Filters> | null
      if (!stored) return fallback
      return {
        absence: stored.absence !== false,
        meeting: stored.meeting !== false,
        company: stored.company !== false,
        mine: stored.mine === true,
        teams: teams.filter((id) => stored.teams?.includes(id) ?? true),
      }
    } catch {
      return fallback
    }
  })
  // Remember only on/off choices and team identifiers for this login on this device.
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(filters))
    } catch {
      // Storage may be unavailable in a private browser window.
    }
  }, [key, filters])
  return [filters, setFilters] as const
}

function FilterList({
  tree,
  value,
  change,
}: {
  tree: CalendarTree
  value: Filters
  change: (next: Filters) => void
}) {
  const shared = [
    ['absence', '부재', 'peach'],
    ['meeting', '외근·미팅', 'blue'],
    ['company', '회사 행사', 'mint'],
  ] as const
  const items = tree.items(value.teams)
  return (
    <div className="msw-cal-filters">
      <fieldset>
        <legend>공용 캘린더</legend>
        <CheckList
          items={shared.map(([id, label, dot]) => ({ id, label, dot, checked: value[id] }))}
          onChange={(id, checked) => change({ ...value, [id]: checked })}
        />
      </fieldset>
      <fieldset>
        <legend>조직 캘린더</legend>
        {items.length ? (
          <CheckList
            items={items}
            onChange={(id, checked) => change({ ...value, teams: tree.toggle(value.teams, id, checked) })}
          />
        ) : (
          <small>소속된 팀이 없어요.</small>
        )}
      </fieldset>
      <fieldset>
        <legend>구성원</legend>
        <CheckList
          items={[{ id: 'mine', label: '내 일정만', checked: value.mine, icon: UserRound }]}
          onChange={(_, mine) => change({ ...value, mine })}
        />
      </fieldset>
    </div>
  )
}

const selectedCount = (value: Filters) =>
  Number(value.absence) + Number(value.meeting) + Number(value.company) + value.teams.length

export function CompanyCalendar({
  directory,
  revision,
  refresh,
  kept,
  initial,
}: {
  directory: Directory
  revision: number
  kept: Kept
  refresh: (type: string) => void
  /** Opens on this event's day with its detail, for a link from home. */
  initial?: CompanyEvent
}) {
  const { client, session, me } = directory
  const zone = session.timeZone
  const admin = session.menus.includes('admin')
  const today = wallClock(new Date().toISOString(), zone).slice(0, 10)
  const tree = useMemo(
    () => new CalendarTree(directory.teams, directory.myTeams),
    [directory.teams, directory.myTeams],
  )
  const [stored, setFilters] = useFilters(
    directory,
    directory.myTeams.map((team) => team.id),
  )
  const filters = { ...stored, teams: tree.eligible(stored.teams) }
  const [sheet, setSheet] = useState<Filters>()
  const [selected, select] = useState(initial ? wallClock(initial.startsAt, zone).slice(0, 10) : today)
  const [editing, edit] = useState<CompanyEvent | 'new' | undefined>(initial)
  const [teamEvent, openTeamEvent] = useState<Schedule>()
  const first = monthAt(selected, 0)
  const { from, to, dates } = monthGrid(first)
  const params = new URLSearchParams({ from, to })
  const teamIds = [...filters.teams].sort()
  if (teamIds.length) params.set('teamIds', teamIds.join(','))
  const path = `/company/calendar?${params}`
  const [state, setState] = useState<{
    path: string
    revision: number
    items?: CompanyItem[]
    holidays?: Schema['DayOff'][]
    error?: string
  }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    client
      .request<Schema['CompanyCalendar']>(path, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return
        const { items, holidays } = result
        kept.set(path, { items, holidays } satisfies Month)
        setState({ path, revision, items, holidays })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        if (!isTransient(error)) kept.delete(path)
        setState({ path, revision, error: errorMessage(error) })
      })
    return () => controller.abort()
  }, [client, path, revision, retry, kept])
  useEffect(() => {
    function revalidate() {
      if (!document.hidden) setRetry((n) => n + 1)
    }
    document.addEventListener('visibilitychange', revalidate)
    return () => document.removeEventListener('visibilitychange', revalidate)
  }, [])
  // The path names the month and the calendars, so each choice starts from its own last answer.
  const before = kept.get(path) as Month | undefined
  const loaded = state?.path === path ? state : before && { path, revision: -1, error: undefined, ...before }
  const finished = loaded?.revision === revision && loaded
  // Revoke an open detail once a refreshed response no longer includes the event
  // and the event itself turns out to be cancelled or closed to me.
  const opened = editing === 'new' ? undefined : editing
  const currentEvent = loaded?.items?.find((item) => item.type === 'company' && item.event.id === opened?.id)
  const latestEvent = useLatestEvent(client, opened, {
    path: '/company/events',
    listed: currentEvent?.type === 'company' ? currentEvent.event : undefined,
    read: finished,
    ended: (event) => !!event.cancelledAt,
    close: () => edit(undefined),
  })
  const currentTeamEvent = loaded?.items?.find(
    (item) => item.type === 'team' && item.event.id === teamEvent?.id,
  )
  const latestTeamEvent = useLatestEvent(client, teamEvent, {
    path: '/events',
    listed: currentTeamEvent?.type === 'team' ? currentTeamEvent.event : undefined,
    read: finished,
    close: () => openTeamEvent(undefined),
  })
  const mine = (item: CompanyItem) =>
    item.type === 'absence'
      ? item.memberId === me
      : item.event.createdBy === me || (item.type === 'company' && item.event.attendeeIds.includes(me))
  const visible = (loaded?.items ?? []).filter((item) => {
    if (filters.mine && !mine(item)) return false
    if (item.type === 'absence') return filters.absence
    if (item.type === 'team') return filters.teams.includes(item.event.teamId)
    return filters[item.event.kind]
  })
  const spans = visible.map((item, index): CalendarSpan => {
    const value = item.type === 'absence' ? item : item.event
    const start = wallClock(value.startsAt, zone)
    const end = wallClock(value.endsAt, zone)
    const through = wallClock(new Date(Date.parse(value.endsAt) - 1).toISOString(), zone).slice(0, 10)
    const allDay =
      item.type === 'company'
        ? item.event.allDay
        : item.type === 'absence' && start.endsWith('T00:00') && end.endsWith('T00:00')
    const period = allDay ? '하루 종일' : periodLabel(start, end)
    if (item.type === 'absence') {
      return {
        id: `absence-${index}`,
        from: start.slice(0, 10),
        through,
        kind: 'absence',
        agenda: (
          <div>
            <IconTile icon={Clock3} tone="peach" />
            <span>
              <b>{item.name} 부재</b>
              <small>부재 · {period}</small>
            </span>
          </div>
        ),
        entry: <ScheduleItem title={`${item.name} 부재`} kind="absence" />,
      }
    }
    if (item.type === 'team') {
      const team = directory.teams.find((t) => t.id === item.event.teamId)?.name ?? '팀'
      return {
        id: `team-${item.event.id}`,
        from: start.slice(0, 10),
        through,
        kind: 'team',
        agenda: (
          <button type="button" onClick={() => openTeamEvent(item.event)}>
            <IconTile icon={UsersRound} tone="lilac" />
            <span>
              <b>{item.event.title}</b>
              <small>
                {team} · {period}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ),
        entry: (
          <ScheduleItem
            title={`${start.slice(11)} ${item.event.title}`}
            kind="team"
            onClick={() => openTeamEvent(item.event)}
          />
        ),
      }
    }
    const { event } = item
    const detail = [kindLabel[event.kind], period, event.location].filter(Boolean).join(' · ')
    return {
      id: event.id,
      from: start.slice(0, 10),
      through,
      kind: event.kind,
      agenda: (
        <button type="button" onClick={() => edit(event)}>
          <IconTile
            icon={event.kind === 'company' ? CalendarHeart : CalendarDays}
            tone={event.kind === 'company' ? 'mint' : 'blue'}
          />
          <span>
            <b>{event.title}</b>
            <small>{detail}</small>
          </span>
          <ChevronRight size={16} />
        </button>
      ),
      entry: (
        <ScheduleItem
          title={event.allDay ? event.title : `${start.slice(11)} ${event.title}`}
          kind={event.kind}
          onClick={() => edit(event)}
        />
      ),
    }
  })
  // Days the company is closed come first and stay whatever calendars are chosen.
  const holidays = (loaded?.holidays ?? []).map(
    ({ date, name }, index): CalendarSpan => ({
      id: `holiday-${index}`,
      from: date,
      through: date,
      kind: 'holiday',
      agenda: (
        <div>
          <IconTile icon={CalendarOff} tone="rose" />
          <span>
            <b>{name}</b>
            <small>휴일</small>
          </span>
        </div>
      ),
      entry: <ScheduleItem title={name} kind="holiday" />,
    }),
  )
  const filterList = (value: Filters, change: (next: Filters) => void) => (
    <FilterList tree={tree} value={value} change={change} />
  )
  return (
    <>
      <main className="msw-main msw-team-panel msw-company-calendar">
        <header className="msw-top">
          <div>
            <h1>일정</h1>
          </div>
          <Button onClick={() => edit('new')}>
            <Plus size={18} />새 일정
          </Button>
        </header>
        <div className="msw-schedule-body">
          <aside className="msw-cal-side" aria-label="캘린더 선택">
            <h2>
              <IconTile icon={ListFilter} tone="lilac" size="section" /> 캘린더
            </h2>
            {filterList(filters, setFilters)}
          </aside>
          <div className="msw-scroll msw-calendar">
            <div className="msw-month">
              <IconButton label="이전 달" onClick={() => select(dayInMonth(first, -1, today))}>
                <ChevronLeft size={18} />
              </IconButton>
              <h2>
                {first.slice(0, 4)}년 {Number(first.slice(5, 7))}월
              </h2>
              <IconButton label="다음 달" onClick={() => select(dayInMonth(first, 1, today))}>
                <ChevronRight size={18} />
              </IconButton>
              <Button variant="secondary" size="sm" onClick={() => select(today)}>
                오늘
              </Button>
              <Button
                className="msw-cal-pick"
                variant="secondary"
                size="sm"
                aria-haspopup="dialog"
                onClick={() => setSheet(filters)}
              >
                <ListFilter size={16} />
                캘린더 선택 · {selectedCount(filters)}
              </Button>
              <div className="msw-key">
                <Badge tone="warning">부재</Badge>
                <Badge tone="blue">외근·미팅</Badge>
                <Badge tone="success">회사 행사</Badge>
                {!!filters.teams.length && <Badge>팀 일정</Badge>}
              </div>
            </div>
            {loaded?.items ? (
              <MonthView
                spans={[...holidays, ...spans]}
                selected={selected}
                select={select}
                dates={dates}
                today={today}
                month={first.slice(0, 7)}
                empty="일정이 없어요"
              />
            ) : (
              <Loading error={loaded?.error} reload={() => setRetry((n) => n + 1)} />
            )}
          </div>
        </div>
        {sheet && (
          <Modal title="캘린더 선택" width="narrow" open onOpenChange={() => setSheet(undefined)}>
            <div className="msw-form">
              {filterList(sheet, setSheet)}
              <div className="mx-actions">
                <Button
                  variant="secondary"
                  onClick={() =>
                    setSheet({ absence: false, meeting: false, company: false, teams: [], mine: false })
                  }
                >
                  모두 해제
                </Button>
                <Button
                  onClick={() => {
                    setFilters(sheet)
                    setSheet(undefined)
                  }}
                >
                  적용
                </Button>
              </div>
            </div>
          </Modal>
        )}
        {editing && (
          <CompanyEventEditor
            key={latestEvent && !latestEvent.editable ? latestEvent.etag : undefined}
            directory={directory}
            admin={admin}
            day={selected}
            event={latestEvent && !latestEvent.editable ? latestEvent : opened}
            expired={() => {
              edit(undefined)
              refresh('calendar.changed')
              toast.info('일정을 더 이상 볼 수 없어요.')
            }}
            close={() => edit(undefined)}
            saved={(event) => {
              // An immediate reopen must not restore the old audience while the
              // month is being fetched again.
              // A 204 means the editor is outside the new audience.
              const removeId = event?.cancelledAt
                ? event.id
                : !event && editing !== 'new'
                  ? editing.id
                  : undefined
              for (const key of kept.keys()) if (key.startsWith('/company/calendar')) kept.delete(key)
              setState((previous) => {
                const shown = previous?.path === path ? previous : loaded
                return shown?.items
                  ? {
                      ...shown,
                      items: shown.items
                        .filter((item) => item.type !== 'company' || item.event.id !== removeId)
                        .map((item) =>
                          event && item.type === 'company' && item.event.id === event.id
                            ? { ...item, event }
                            : item,
                        ),
                    }
                  : previous
              })
              if (event) select(wallClock(event.startsAt, zone).slice(0, 10))
              edit(undefined)
              refresh('calendar.changed')
              toast.success(event?.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
            }}
          />
        )}
        {latestTeamEvent && filters.teams.includes(latestTeamEvent.teamId) && (
          <EventEditor
            directory={directory}
            teamId={latestTeamEvent.teamId}
            day={selected}
            event={latestTeamEvent}
            close={() => openTeamEvent(undefined)}
            saved={(event) => {
              openTeamEvent(undefined)
              refresh('calendar.changed')
              toast.success(event?.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
            }}
          />
        )}
      </main>
    </>
  )
}

function CompanyEventEditor({
  directory,
  admin,
  day,
  event,
  expired,
  close,
  saved,
}: {
  directory: Directory
  admin: boolean
  day: string
  event?: CompanyEvent
  expired: () => void
  close: () => void
  saved: (event: CompanyEvent | undefined) => void
}) {
  const { client, me } = directory
  const companyZone = directory.session.timeZone
  // The inputs keep the wall clock they were filled with, even when the company moves while this is open.
  const [zone] = useState(companyZone)
  const tree = useMemo(() => new AudienceTree(directory.teams), [directory.teams])
  const quick = useMemo(() => quickAudiences(directory, tree), [directory, tree])
  const [targets, setTargets] = useState(event?.audienceTeamIds ?? [])
  const [pending, setPending] = useState<string[]>()
  const selection = useMemo(() => tree.describe(targets), [tree, targets])
  const { valid, summary } = selection
  const draft = useMemo(() => pending && tree.describe(pending), [tree, pending])
  const [kind, setKind] = useState<Kind>(event?.kind ?? 'meeting')
  const [allDay, setAllDay] = useState(event?.allDay ?? false)
  const [attendees, setAttendees] = useState<string[]>(event?.attendeeIds ?? [])
  const [confirming, confirmCancel] = useState(false)
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'audience' | 'title' | 'date' | 'last' | 'start' | 'end' | 'location'>(
    'msw-company',
  )
  const dateInput = useRef<HTMLInputElement>(null)
  const lastInput = useRef<HTMLInputElement>(null)
  const endInput = useRef<HTMLInputElement>(null)
  // The day picked before the end date appears, so an all-day event starts out as that one day.
  const [picked, pick] = useState('')
  const audienceCard = useRef<HTMLElement>(null)
  function choose(ids: string[]) {
    setTargets(ids)
    fields.clear('audience')
  }
  const local = (iso: string) => wallClock(iso, zone)
  // An all-day event ends at midnight after its last day.
  const lastDate = (item: Pick<CompanyEvent, 'endsAt'>) =>
    local(new Date(Date.parse(item.endsAt) - 1).toISOString()).slice(0, 10)
  const conflict = useEditConflict(event, {
    parts: eventParts,
    reload: () => client.request<CompanyEvent>(`/company/events/${event?.id}`),
    editable: (latest) => latest.editable,
    adopt: (next) => {
      setAllDay(next.allDay)
      setAttendees(next.attendeeIds)
      setTargets(next.audienceTeamIds)
      setPending(undefined)
      pick('')
    },
  })
  const { current, values } = conflict
  const editable = !current || current.editable
  const start = values ? local(values.startsAt) : `${day}T09:00`
  const end = values ? local(values.endsAt) : `${day}T10:00`
  const lastDay = values?.allDay ? lastDate(values) : start.slice(0, 10)
  // Past midnight the end is an earlier time of day than the start. It counts as later while both are as saved.
  const nights =
    values && !values.allDay
      ? Math.round((Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 864e5)
      : 0
  const overnight = (from?: string, to?: string) =>
    nights > 0 && from === start.slice(11) && to === end.slice(11)
  const endOrder = endAfter('start', '종료 시간은 시작 시간보다 늦게 선택해 주세요.')
  function wholeDay(next: boolean) {
    pick(dateInput.current?.value ?? '')
    setAllDay(next)
  }
  const people = directory.members.filter((member) => member.id !== (event?.createdBy ?? me))
  // Being invited does not open the event. Its creator always sees it.
  const unseen =
    editable && valid
      ? attendees.flatMap((id) => {
          const member = people.find((one) => one.id === id)
          return member && !tree.reaches(targets, member.teamIds) ? [`${memberLabel(directory, id)}님`] : []
        })
      : []
  /** The event can disappear for me at any step: while saving, cancelling or reading the newest version. */
  async function reachable(job: () => Promise<void>) {
    try {
      await job()
    } catch (error) {
      if (event && error instanceof ApiError && error.status === 404) expired()
      else throw error
    }
  }
  function submit(form: FormData) {
    if (!editable) return
    const title = read(form, 'title')
    const date = read(form, 'date')
    const from = read(form, 'start')
    const to = read(form, 'end')
    const last = read(form, 'last')
    // Keep the saved instants unless a time was edited: the form shows them to the minute. Edited ones are
    // saved in the company's zone, where an all-day event has to start and end at midnight.
    const kept =
      values &&
      allDay === values.allDay &&
      date === start.slice(0, 10) &&
      (allDay ? last === lastDay : from === start.slice(11) && to === end.slice(11))
        ? values
        : undefined
    const pickedStart = !date
      ? undefined
      : allDay
        ? instant(`${date}T00:00`, companyZone)
        : from
          ? instant(`${date}T${from}`, zone)
          : undefined
    const pickedEnd = !date
      ? undefined
      : allDay
        ? instant(`${dayAt(last || date, 1)}T00:00`, companyZone)
        : to
          ? instant(`${overnight(from, to) ? dayAt(date, nights) : date}T${to}`, zone)
          : undefined
    const startsAt = kept?.startsAt ?? pickedStart
    const endsAt = kept?.endsAt ?? pickedEnd
    const audienceError =
      !valid &&
      (!targets.length
        ? '공개 대상을 선택해 주세요.'
        : targets.length > 500
          ? '조직은 500개까지 선택할 수 있어요. 공개 대상을 줄여 주세요.'
          : '조직이 변경됐어요. 공개 대상을 다시 선택해 주세요.')
    const checked = fields.check({
      audience: audienceError,
      title: !title && '제목을 입력해 주세요.',
      date: !date && (allDay ? '시작 날짜를 선택해 주세요.' : '날짜를 선택해 주세요.'),
      start:
        !allDay &&
        (!from
          ? '시작 시간을 선택해 주세요.'
          : !!date && !startsAt && '이 시간대에 없는 시각이에요. 다른 시간을 선택해 주세요.'),
      end:
        !allDay &&
        (!to
          ? '종료 시간을 선택해 주세요.'
          : !!date && !endsAt && '이 시간대에 없는 시각이에요. 다른 시간을 선택해 주세요.'),
    })
    if (!checked || !startsAt || !endsAt) {
      // On a wide screen the organization list beside the form is the field; the change button is hidden.
      if (audienceError)
        requestAnimationFrame(() =>
          audienceCard.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus(),
        )
      return
    }
    void action.run(async () => {
      const attributes = {
        title,
        startsAt,
        endsAt,
        allDay,
        location: read(form, 'location'),
        attendeeIds: attendees,
        audienceTeamIds: targets,
        timeZone: kept?.timeZone ?? companyZone,
      }
      if (!event) {
        const path = '/company/events'
        const body: Schema['CompanyEventInput'] = { kind, ...attributes }
        const created = await client.request<CompanyEvent>(path, {
          method: 'POST',
          body,
          key: command(path, body),
        })
        rememberAudience(directory, targets)
        saved(created)
        return
      }
      const path = `/company/events/${event.id}`
      await reachable(async () => {
        // A 204 leaves no item: the new audience no longer includes me.
        const result = await conflict.save({ ...event, ...attributes }, (body, etag) =>
          client.request<CompanyEvent | undefined>(path, {
            method: 'PATCH',
            body,
            etag,
            key: command(path, body, etag),
          }),
        )
        if (result === 'unchanged') close()
        else if (result === 'stopped') guard.reset()
        else saved(result.item)
      })
    })
  }
  function cancel() {
    if (!event) return
    const path = `/company/events/${event.id}/cancel`
    void action.run(async () => {
      try {
        await reachable(async () => {
          const result = await conflict.act((etag) =>
            client.request<CompanyEvent | undefined>(path, {
              method: 'POST',
              etag,
              key: command(path, null, etag),
            }),
          )
          if (result) saved(result.item)
          else guard.reset()
        })
      } finally {
        confirmCancel(false)
      }
    })
  }
  const title = event ? (editable ? '일정 수정' : '일정 상세') : '새 일정'
  const audiencePicker = pending && draft && (
    <Modal title="일정 공개 대상" open width="narrow" onOpenChange={() => setPending(undefined)}>
      <div className="msw-form">
        <AudienceList tree={tree} selection={draft} value={pending} change={setPending} quick={quick} />
        <div className="mx-actions">
          <Button variant="secondary" onClick={() => setPending([])}>
            초기화
          </Button>
          <Button
            disabled={!draft.valid}
            onClick={() => {
              choose(pending)
              setPending(undefined)
              guard.markEdited()
            }}
          >
            적용
          </Button>
        </div>
      </div>
    </Modal>
  )
  return (
    <Modal
      title={title}
      width="narrow"
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      {audiencePicker}
      {confirming && current && (
        <Modal
          open
          title="일정을 취소할까요?"
          description="일정에서 사라지고 되돌릴 수 없어요."
          onOpenChange={() => {
            if (!action.busy) confirmCancel(false)
          }}
        >
          <div className="msw-form">
            <strong>{current.title}</strong>
            <div className="mx-actions">
              <Button variant="secondary" disabled={action.busy} onClick={() => confirmCancel(false)}>
                돌아가기
              </Button>
              <Button variant="danger" loading={action.busy} onClick={cancel}>
                취소 확정
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <form
        className="msw-form msw-schedule-editor"
        onChangeCapture={guard.markEdited}
        noValidate
        onSubmit={submitted((values) => submit(values))}
      >
        <aside className="msw-audience-card" ref={audienceCard}>
          <h3>
            <IconTile icon={Network} tone="lilac" size="section" />
            일정 공개 대상
          </h3>
          <AudienceList
            tree={tree}
            quick={editable ? quick : undefined}
            selection={selection}
            value={targets}
            disabled={!editable || action.busy}
            change={(ids) => {
              choose(ids)
              // A quick choice is a button, so the form sees no change event.
              guard.markEdited()
            }}
            error={{ id: 'msw-company-audience-list-error', message: fields.errors.audience }}
          />
        </aside>
        <div className="msw-form msw-event-card">
          {event ? (
            <div className="msw-event-summary">
              <CalendarDays size={17} />
              {kindLabel[event.kind]}
            </div>
          ) : admin ? (
            <Tabs
              label="일정 종류"
              items={['외근·미팅', '회사 행사']}
              active={kindLabel[kind]}
              onChange={(next) => {
                const value = next === '회사 행사' ? 'company' : 'meeting'
                guard.markEdited()
                setKind(value)
                wholeDay(value === 'company')
              }}
            />
          ) : null}
          {current?.cancelledAt && current.cancelledBy && (
            <Notice tone="warning">
              취소된 일정 · {memberLabel(directory, current.cancelledBy)} · {stamp(current.cancelledAt, zone)}
            </Notice>
          )}
          {!editable && !current?.cancelledAt && <Badge tone="neutral">읽기 전용</Badge>}
          <fieldset key={conflict.base?.etag} className="msw-fields" disabled={!editable || action.busy}>
            <label htmlFor="msw-company-title">
              제목
              <Input
                id="msw-company-title"
                name="title"
                defaultValue={values?.title}
                {...fields.field('title', { limit: 100 })}
              />
              {fields.message('title')}
            </label>
            <Checkbox
              label="하루 종일"
              checked={allDay}
              onChange={(e) => {
                wholeDay(e.target.checked)
                fields.clear('last')
                fields.clear('start')
                fields.clear('end')
              }}
            />
            <div className="msw-two">
              <label htmlFor="msw-company-date">
                {allDay ? '시작 날짜' : '날짜'}
                <Input
                  ref={dateInput}
                  type="date"
                  id="msw-company-date"
                  name="date"
                  defaultValue={start.slice(0, 10)}
                  onChange={(e) => {
                    if (keepLength(e.currentTarget, lastInput.current)) fields.clear('last')
                  }}
                  {...fields.field('date')}
                />
                {fields.message('date')}
              </label>
              {allDay && (
                <label htmlFor="msw-company-last">
                  끝 날짜
                  <Input
                    ref={lastInput}
                    type="date"
                    id="msw-company-last"
                    name="last"
                    defaultValue={picked && picked !== start.slice(0, 10) ? picked : lastDay}
                    {...fields.field(
                      'last',
                      endAfter('date', '끝 날짜는 시작 날짜와 같거나 늦은 날짜로 선택해 주세요.', true),
                    )}
                  />
                  {fields.message('last')}
                </label>
              )}
            </div>
            {!allDay && (
              <div className="msw-two">
                <label htmlFor="msw-company-start">
                  시작 시간
                  <TimeInput
                    id="msw-company-start"
                    name="start"
                    defaultValue={start.slice(11)}
                    onChange={(_, start) => {
                      if (keepLength(start, endInput.current)) fields.clear('end')
                    }}
                    {...fields.field('start')}
                  />
                  {fields.message('start')}
                </label>
                <label htmlFor="msw-company-end">
                  종료 시간
                  <TimeInput
                    ref={endInput}
                    id="msw-company-end"
                    name="end"
                    defaultValue={end.slice(11)}
                    {...fields.field('end', {
                      ...endOrder,
                      late: (value, other) =>
                        !overnight(other('start'), value) && (endOrder.late?.(value, other) ?? false),
                    })}
                  />
                  {fields.message('end')}
                </label>
              </div>
            )}
            <label htmlFor="msw-company-location">
              장소 (선택)
              <Input
                id="msw-company-location"
                name="location"
                defaultValue={values?.location}
                {...fields.field('location', { limit: 100 })}
              />
              {fields.message('location')}
            </label>
            <PeopleField
              label="참석자 (선택)"
              name="참석자"
              multiple
              directory={{ ...directory, people: directory.members }}
              candidates={people}
              value={attendees}
              max={100}
              onChange={setAttendees}
            />
            <small className="msw-unseen" role="status">
              {unseen.length > 0 && `${unseen.join(', ')}은 공개 대상이 아니어서 이 일정을 볼 수 없어요.`}
            </small>
          </fieldset>
          <div
            className="msw-public-summary"
            data-reason={fields.has('audience') && summary.length === 0 ? 'replaces-prompt' : undefined}
          >
            <div className="msw-between">
              <b>공개 대상</b>
              {editable && (
                <EditButton
                  label="공개 대상 변경"
                  className="msw-change-targets"
                  disabled={action.busy}
                  onClick={() => setPending(targets)}
                  {...fields.field('audience')}
                />
              )}
            </div>
            {/* Narrow screens only: the reason replaces the empty-selection prompt rather than repeating it. */}
            <div className="msw-public-names">
              <AudienceSummary names={summary} editable={editable} />
            </div>
            {fields.message('audience')}
          </div>
          {alertFor(action.error)}
          {event && editable && (
            <Button
              type="button"
              variant="secondary"
              disabled={action.busy}
              onClick={() => confirmCancel(true)}
            >
              일정 취소
            </Button>
          )}
          {current && <UpdateInfo {...updateInfo(directory, current)} timeZone={zone} />}
          <div className={event ? 'mx-actions' : 'mx-actions msw-register-actions'}>
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
              {editable ? '취소' : '닫기'}
            </Button>
            {editable && (
              <Button type="submit" loading={action.busy}>
                {event ? '저장' : '등록'}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  )
}
