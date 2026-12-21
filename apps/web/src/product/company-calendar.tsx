import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  Checkbox,
  CheckList,
  IconButton,
  IconTile,
  Input,
  Modal,
  Notice,
  Tabs,
  Toast,
} from '@mingle/ui'
import { ScheduleItem } from '@mingle/ui/patterns/work'
import {
  CalendarDays,
  CalendarHeart,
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
import { ApiError } from './api'
import { AudienceList, AudienceSummary, AudienceTree, CalendarTree } from './schedule-audience'
import './company-calendar.css'
import { useCommand, alertFor, Loading, read, stamp, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'
import {
  type Directory,
  dayAt,
  instant,
  groupsOf,
  memberLabel,
  monthAt,
  monthGrid,
  type Schedule,
  wallClock,
} from './workspace-data'
import { EventEditor } from './workspace-editors'
import { type CalendarSpan, MonthView } from './workspace-tasks'

type CompanyEvent = Schema['CompanyEvent']
type CompanyItem = Schema['CompanyCalendarItem']
type Kind = CompanyEvent['kind']
const kindLabel: Record<Kind, string> = { meeting: '외근·미팅', company: '회사 행사' }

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
      <small className="msw-audience-note">선택한 일정만 내 달력에 표시돼요.</small>
    </div>
  )
}

const selectedCount = (value: Filters) =>
  Number(value.absence) + Number(value.meeting) + Number(value.company) + value.teams.length

export function CompanyCalendar({
  directory,
  revision,
  refresh,
}: {
  directory: Directory
  revision: number
  refresh: (type: string) => void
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
  const [selected, select] = useState(today)
  const [editing, edit] = useState<CompanyEvent | 'new'>()
  const [teamEvent, openTeamEvent] = useState<Schedule>()
  const [toast, notify] = useState('')
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => notify(''), 3000)
    return () => clearTimeout(timer)
  }, [toast])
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
    error?: string
  }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    client
      .request<Schema['CompanyCalendar']>(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setState({ path, revision, items: result.items })
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ path, revision, error: error instanceof Error ? error.message : '불러오지 못했어요.' })
      })
    return () => controller.abort()
  }, [client, path, revision, retry])
  useEffect(() => {
    function revalidate() {
      if (!document.hidden) setRetry((n) => n + 1)
    }
    document.addEventListener('visibilitychange', revalidate)
    return () => document.removeEventListener('visibilitychange', revalidate)
  }, [])
  const loaded = state?.path === path ? state : undefined
  // Revoke an open detail as soon as a refreshed response no longer includes
  // it. Never keep an inaccessible event readable behind an error.
  const currentEvent =
    editing && editing !== 'new'
      ? loaded?.items?.find((item) => item.type === 'company' && item.event.id === editing.id)
      : undefined
  const liveEvent = currentEvent?.type === 'company' ? currentEvent.event : undefined
  const lostAccess = editing && editing !== 'new' && loaded?.revision === revision && !liveEvent
  useEffect(() => {
    if (lostAccess) {
      edit(undefined)
      notify('일정이 변경되었거나 더 이상 볼 수 없어요.')
    }
  }, [lostAccess])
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
    const period = allDay
      ? '하루 종일'
      : start.slice(0, 10) === end.slice(0, 10)
        ? `${start.slice(11)}–${end.slice(11)}`
        : `${start.slice(5).replace('T', ' ')}–${end.slice(5).replace('T', ' ')}`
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
  const filterList = (value: Filters, change: (next: Filters) => void) => (
    <FilterList tree={tree} value={value} change={change} />
  )
  return (
    <>
      <main className="msw-main msw-team-panel msw-company-calendar">
        <header className="msw-top">
          <div>
            <h1>회사 캘린더</h1>
          </div>
          <Button onClick={() => edit('new')}>
            <Plus size={18} />
            일정 등록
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
              <IconButton label="이전 달" onClick={() => select(monthAt(first, -1))}>
                <ChevronLeft size={18} />
              </IconButton>
              <h2>
                {first.slice(0, 4)}년 {Number(first.slice(5, 7))}월
              </h2>
              <IconButton label="다음 달" onClick={() => select(monthAt(first, 1))}>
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
              <small>{zone === 'Asia/Seoul' ? '서울 시간' : zone}</small>
            </div>
            {loaded?.items ? (
              <MonthView
                spans={spans}
                selected={selected}
                select={select}
                dates={dates}
                today={today}
                month={first.slice(0, 7)}
                empty="등록된 일정이 없어요."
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
        {editing && !lostAccess && (
          <CompanyEventEditor
            key={liveEvent && !liveEvent.editable ? liveEvent.etag : undefined}
            directory={directory}
            admin={admin}
            day={selected}
            event={editing === 'new' ? undefined : liveEvent && !liveEvent.editable ? liveEvent : editing}
            live={liveEvent}
            expired={() => {
              edit(undefined)
              refresh('calendar.changed')
              notify('일정을 더 이상 볼 수 없어요.')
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
              setState((previous) =>
                previous?.items
                  ? {
                      ...previous,
                      items: previous.items
                        .filter((item) => item.type !== 'company' || item.event.id !== removeId)
                        .map((item) =>
                          event && item.type === 'company' && item.event.id === event.id
                            ? { ...item, event }
                            : item,
                        ),
                    }
                  : previous,
              )
              if (event) select(wallClock(event.startsAt, zone).slice(0, 10))
              edit(undefined)
              refresh('calendar.changed')
              notify(event?.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
            }}
          />
        )}
        {teamEvent && filters.teams.includes(teamEvent.teamId) && (
          <EventEditor
            directory={directory}
            teamId={teamEvent.teamId}
            day={selected}
            event={teamEvent}
            close={() => openTeamEvent(undefined)}
            saved={(event) => {
              openTeamEvent(undefined)
              refresh('calendar.changed')
              notify(event?.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
            }}
          />
        )}
        {toast && (
          <div className="msw-toast">
            <Toast onClose={() => notify('')}>{toast}</Toast>
          </div>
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
  live,
  expired,
  close,
  saved,
}: {
  directory: Directory
  admin: boolean
  day: string
  event?: CompanyEvent
  live?: CompanyEvent
  expired: () => void
  close: () => void
  saved: (event: CompanyEvent | undefined) => void
}) {
  const { client, me } = directory
  const zone = directory.session.timeZone
  const tree = useMemo(() => new AudienceTree(directory.teams), [directory.teams])
  const [targets, setTargets] = useState(event?.audienceTeamIds ?? [])
  const [pending, setPending] = useState<string[] | undefined>(() =>
    !event && window.matchMedia('(max-width: 900px)').matches ? [] : undefined,
  )
  const [initial, setInitial] = useState(pending !== undefined)
  const selection = useMemo(() => tree.describe(targets), [tree, targets])
  const { valid, summary } = selection
  const draft = useMemo(() => pending && tree.describe(pending), [tree, pending])
  const [conflict, setLatest] = useState<CompanyEvent>()
  const latest = live && live.version > (conflict?.version ?? event?.version ?? 0) ? live : conflict
  const current = latest ?? event
  const [audienceVersion, setAudienceVersion] = useState(event?.etag)
  // A conflict may narrow disclosure. Never submit an old audience as part
  // of retrying an unrelated title or time change.
  if (latest && latest.etag !== audienceVersion) {
    setAudienceVersion(latest.etag)
    setTargets(latest.audienceTeamIds)
    setPending(undefined)
  }
  const editable = !current || current.editable
  const [kind, setKind] = useState<Kind>(event?.kind ?? 'meeting')
  const [allDay, setAllDay] = useState(event?.allDay ?? false)
  const [attendees, setAttendees] = useState<string[]>(event?.attendeeIds ?? [])
  const [confirming, confirmCancel] = useState(false)
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'audience' | 'title' | 'date' | 'last' | 'start' | 'end'>('msw-company')
  const audienceCard = useRef<HTMLElement>(null)
  function choose(ids: string[]) {
    setTargets(ids)
    fields.clear('audience')
  }
  const start = event ? wallClock(event.startsAt, zone) : `${day}T09:00`
  const end = event ? wallClock(event.endsAt, zone) : `${day}T10:00`
  const lastDay = event?.allDay
    ? wallClock(new Date(Date.parse(event.endsAt) - 1).toISOString(), zone).slice(0, 10)
    : start.slice(0, 10)
  const people = directory.members.filter((member) => member.id !== (event?.createdBy ?? me))
  async function send(path: string, init: { method: 'POST' | 'PATCH'; body?: unknown }) {
    const etag = latest?.etag ?? event?.etag
    try {
      saved(
        await client.request<CompanyEvent | undefined>(path, {
          ...init,
          etag,
          key: command(path, init.body ?? null, etag),
        }),
      )
    } catch (error) {
      if (event && error instanceof ApiError && error.status === 404) return expired()
      if (event && error instanceof ApiError && error.status === 412) {
        try {
          setLatest(await client.request<CompanyEvent>(`/company/events/${event.id}`))
        } catch (fetchError) {
          if (fetchError instanceof ApiError && fetchError.status === 404) return expired()
          throw fetchError
        }
      } else throw error
    }
  }
  function submit(form: FormData) {
    if (!editable) return
    const title = read(form, 'title')
    const date = read(form, 'date')
    const from = read(form, 'start')
    const to = read(form, 'end')
    const startsAt = !date
      ? undefined
      : allDay
        ? instant(`${date}T00:00`, zone)
        : from
          ? instant(`${date}T${from}`, zone)
          : undefined
    const endsAt = !date
      ? undefined
      : allDay
        ? instant(`${dayAt(read(form, 'last') || date, 1)}T00:00`, zone)
        : to
          ? instant(`${date}T${to}`, zone)
          : undefined
    const reversed = !!startsAt && !!endsAt && Date.parse(startsAt) >= Date.parse(endsAt)
    const audience =
      !valid &&
      (!targets.length
        ? '공개 대상을 선택해 주세요.'
        : targets.length > 500
          ? '조직은 500개까지 선택할 수 있어요. 공개 대상을 줄여 주세요.'
          : '조직이 변경됐어요. 공개 대상을 다시 선택해 주세요.')
    const checked = fields.check({
      audience,
      title: !title && '제목을 입력해 주세요.',
      date: !date && (allDay ? '시작 날짜를 선택해 주세요.' : '날짜를 선택해 주세요.'),
      last: allDay && reversed && '끝 날짜는 시작 날짜와 같거나 늦은 날짜로 선택해 주세요.',
      start:
        !allDay &&
        (!from
          ? '시작 시간을 선택해 주세요.'
          : !!date && !startsAt && '이 시간대에 없는 시각이에요. 다른 시간을 선택해 주세요.'),
      end:
        !allDay &&
        (!to
          ? '끝 시간을 선택해 주세요.'
          : date && !endsAt
            ? '이 시간대에 없는 시각이에요. 다른 시간을 선택해 주세요.'
            : reversed && '끝 시간은 시작 시간보다 늦게 선택해 주세요.'),
    })
    if (!checked || !startsAt || !endsAt) {
      // On a wide screen the organization list beside the form is the field; the change button is hidden.
      if (audience)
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
        timeZone: zone,
      }
      if (event) {
        const body: Schema['CompanyEventPatch'] = { ...attributes }
        await send(`/company/events/${event.id}`, { method: 'PATCH', body })
      } else {
        const body: Schema['CompanyEventInput'] = { kind, ...attributes }
        await send('/company/events', { method: 'POST', body })
      }
    })
  }
  function cancel() {
    if (!event) return
    void action.run(async () => {
      try {
        await send(`/company/events/${event.id}/cancel`, { method: 'POST' })
      } finally {
        confirmCancel(false)
      }
    })
  }
  const title = event ? (editable ? '일정 수정' : '일정 상세') : admin ? '일정 등록' : '외근·미팅 등록'
  const audiencePicker = pending && draft && (
    <Modal
      title="일정 공개 대상"
      open
      width="narrow"
      onOpenChange={() => {
        if (initial) close()
        else setPending(undefined)
      }}
    >
      <div className="msw-form">
        <AudienceList tree={tree} selection={draft} value={pending} change={setPending} />
        <div className="mx-actions">
          <Button variant="secondary" onClick={() => setPending([])}>
            초기화
          </Button>
          <Button
            disabled={!draft.valid}
            onClick={() => {
              choose(pending)
              setPending(undefined)
              setInitial(false)
              guard.markEdited()
            }}
          >
            선택 적용
          </Button>
        </div>
      </div>
    </Modal>
  )
  if (initial) return audiencePicker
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
      {confirming && event && (
        <Modal
          open
          title="일정을 취소할까요?"
          description="회사 캘린더에서 사라지고 취소 이력은 보관돼요."
          onOpenChange={() => {
            if (!action.busy) confirmCancel(false)
          }}
        >
          <div className="msw-form">
            <strong>{event.title}</strong>
            <div className="mx-row">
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
            selection={selection}
            value={targets}
            disabled={!editable || action.busy}
            change={choose}
            error={{ id: 'msw-company-audience-list-error', message: fields.errors.audience }}
          />
        </aside>
        <div className="msw-form msw-event-card">
          {event ? (
            <div className="msw-event-summary">
              <CalendarDays size={17} />
              {kindLabel[event.kind]} · {memberLabel(directory, event.createdBy)} 등록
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
                setAllDay(value === 'company')
              }}
            />
          ) : null}
          {current?.cancelledAt && current.cancelledBy && (
            <Notice tone="warning">
              취소된 일정 · {memberLabel(directory, current.cancelledBy)} · {stamp(current.cancelledAt, zone)}
            </Notice>
          )}
          {!editable && !current?.cancelledAt && <Badge tone="neutral">읽기 전용</Badge>}
          <fieldset className="msw-fields" disabled={!editable || action.busy}>
            <label htmlFor="msw-company-title">
              제목
              <Input
                id="msw-company-title"
                name="title"
                maxLength={100}
                defaultValue={event?.title}
                {...fields.field('title')}
              />
              {fields.message('title')}
            </label>
            <div className="msw-between">
              <Checkbox
                label="하루 종일"
                checked={allDay}
                onChange={(e) => {
                  setAllDay(e.target.checked)
                  fields.clear('last')
                  fields.clear('start')
                  fields.clear('end')
                }}
              />
              <small>{zone === 'Asia/Seoul' ? '서울 시간' : zone}</small>
            </div>
            <div className="msw-two">
              <label htmlFor="msw-company-date">
                {allDay ? '시작 날짜' : '날짜'}
                <Input
                  type="date"
                  id="msw-company-date"
                  name="date"
                  defaultValue={start.slice(0, 10)}
                  onChange={() => fields.clear('last')}
                  {...fields.field('date')}
                />
                {fields.message('date')}
              </label>
              {allDay && (
                <label htmlFor="msw-company-last">
                  끝 날짜
                  <Input
                    type="date"
                    id="msw-company-last"
                    name="last"
                    defaultValue={lastDay}
                    {...fields.field('last')}
                  />
                  {fields.message('last')}
                </label>
              )}
            </div>
            {!allDay && (
              <div className="msw-two">
                <label htmlFor="msw-company-start">
                  시작 시간
                  <Input
                    type="time"
                    id="msw-company-start"
                    name="start"
                    defaultValue={start.slice(11)}
                    onChange={(e) => {
                      if (e.currentTarget.form && read(new FormData(e.currentTarget.form), 'end'))
                        fields.clear('end')
                    }}
                    {...fields.field('start')}
                  />
                  {fields.message('start')}
                </label>
                <label htmlFor="msw-company-end">
                  끝 시간
                  <Input
                    type="time"
                    id="msw-company-end"
                    name="end"
                    defaultValue={end.slice(11)}
                    {...fields.field('end')}
                  />
                  {fields.message('end')}
                </label>
              </div>
            )}
            <label htmlFor="msw-company-location">
              장소
              <Input
                id="msw-company-location"
                name="location"
                maxLength={100}
                defaultValue={event?.location}
              />
            </label>
            <details className="msw-attendees">
              <summary>
                참석자 ·{' '}
                {attendees.length ? attendees.map((id) => memberLabel(directory, id)).join(', ') : '선택'}
              </summary>
              <div>
                {people.map((person) => (
                  <Checkbox
                    key={person.id}
                    label={[person.displayName, groupsOf(directory, person), person.title]
                      .filter(Boolean)
                      .join(' · ')}
                    checked={attendees.includes(person.id)}
                    disabled={attendees.length >= 100 && !attendees.includes(person.id)}
                    onChange={(e) =>
                      setAttendees(
                        e.target.checked
                          ? [...attendees, person.id]
                          : attendees.filter((id) => id !== person.id),
                      )
                    }
                  />
                ))}
              </div>
            </details>
          </fieldset>
          <div
            className="msw-public-summary"
            data-reason={fields.has('audience') && summary.length === 0 ? 'replaces-prompt' : undefined}
          >
            <div className="msw-between">
              <b>공개 대상</b>
              {editable && (
                <Button
                  className="msw-change-targets"
                  variant="secondary"
                  size="sm"
                  disabled={action.busy}
                  onClick={() => setPending(targets)}
                  {...fields.field('audience')}
                >
                  변경
                </Button>
              )}
            </div>
            {/* Narrow screens only: the reason replaces the empty-selection prompt rather than repeating it. */}
            <div className="msw-public-names">
              <AudienceSummary names={summary} editable={editable} />
            </div>
            {fields.message('audience')}
            <small>등록하면 선택한 조직의 구성원이 이 일정을 볼 수 있어요.</small>
          </div>
          {latest && (
            <Notice tone="warning">
              <div className="msw-conflict">
                <b>다른 사람이 먼저 수정했어요</b>
                <p>{latest.title}</p>
                {editable && <p>다시 저장하면 지금 입력한 내용으로 바뀌어요.</p>}
              </div>
            </Notice>
          )}
          {alertFor(action.error)}
          <div className={event ? 'mx-actions' : 'msw-register-actions'}>
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
              {editable ? '취소' : '닫기'}
            </Button>
            {editable && (
              <Button type="submit" loading={action.busy}>
                {latest ? '다시 저장' : event ? '저장' : '등록'}
              </Button>
            )}
          </div>
          {event && editable && !latest && (
            <Button
              type="button"
              variant="secondary"
              disabled={action.busy}
              onClick={() => confirmCancel(true)}
            >
              일정 취소
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
