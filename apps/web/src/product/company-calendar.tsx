import type { Schema } from '@mingle/contracts'
import { Badge, Button, Checkbox, IconButton, IconTile, Input, Modal, Notice, Tabs, Toast } from '@mingle/ui'
import { ScheduleItem } from '@mingle/ui/patterns/work'
import {
  CalendarDays,
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ListFilter,
  MapPin,
  Plus,
  UsersRound,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ApiError } from './api'
import { alertFor, Loading, read, stamp, submitted, useAction, useDiscardGuard } from './controls'
import {
  type Directory,
  dayAt,
  instant,
  memberLabel,
  monthAt,
  monthGrid,
  type Schedule,
  type Team,
  wallClock,
} from './workspace-data'
import { EventEditor, useCommand } from './workspace-editors'
import { type CalendarSpan, MonthView } from './workspace-tasks'

type CompanyEvent = Schema['CompanyEvent']
type CompanyItem = Schema['CompanyCalendarItem']
type Kind = CompanyEvent['kind']
const kindLabel: Record<Kind, string> = { meeting: '외근·미팅', company: '회사 행사' }

type Filters = { absence: boolean; meeting: boolean; company: boolean; teams: string[]; mine: boolean }

// My teams and every parent organization above them, in tree order with depth.
function teamTree(directory: Directory) {
  const byId = new Map(directory.teams.map((team) => [team.id, team]))
  const allowed = new Set<string>()
  for (const team of directory.myTeams) {
    let current: Team | undefined = team
    while (current && !allowed.has(current.id)) {
      allowed.add(current.id)
      current = current.parentId ? byId.get(current.parentId) : undefined
    }
  }
  const rows: { team: Team; depth: number; descendants: string[] }[] = []
  const children = (id: string | null) =>
    directory.teams.filter(
      (team) => allowed.has(team.id) && (id ? team.parentId === id : !allowed.has(team.parentId ?? '')),
    )
  function visit(team: Team, depth: number): string[] {
    const row = { team, depth, descendants: [] as string[] }
    rows.push(row)
    for (const child of children(team.id)) row.descendants.push(child.id, ...visit(child, depth + 1))
    return row.descendants
  }
  for (const root of children(null)) visit(root, 0)
  return rows
}

function useFilters(directory: Directory, teams: string[]) {
  const key = `mingle.companyCalendar.${directory.session.membership.membershipId}`
  const [filters, setFilters] = useState<Filters>(() => {
    const fallback = { absence: true, meeting: true, company: true, teams, mine: false }
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Filters> | null
      if (!stored) return fallback
      return {
        ...fallback,
        ...stored,
        teams: (stored.teams ?? teams).filter((id) => teams.includes(id)),
      }
    } catch {
      return fallback
    }
  })
  // Remember only on/off choices and team identifiers for this login on this device.
  useEffect(() => localStorage.setItem(key, JSON.stringify(filters)), [key, filters])
  return [filters, setFilters] as const
}

function FilterList({
  tree,
  value,
  change,
}: {
  tree: ReturnType<typeof teamTree>
  value: Filters
  change: (next: Filters) => void
}) {
  const shared = [
    ['absence', '부재', 'peach', '휴가 승인 시 자동'],
    ['meeting', '외근·미팅', 'blue', ''],
    ['company', '회사 행사', 'mint', ''],
  ] as const
  return (
    <div className="msw-cal-filters">
      <fieldset>
        <legend>공용 캘린더</legend>
        {shared.map(([id, label, tone, hint]) => (
          <div key={id} className="msw-cal-check" data-tone={tone}>
            <Checkbox
              label={label}
              checked={value[id]}
              onChange={(e) => change({ ...value, [id]: e.target.checked })}
            />
            {hint && <small>{hint}</small>}
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend>내 본부·팀 캘린더</legend>
        {tree.map(({ team, depth, descendants }) => (
          <div key={team.id} className="msw-cal-check" data-tone="lilac" style={{ paddingLeft: depth * 22 }}>
            <Checkbox
              label={team.name}
              checked={value.teams.includes(team.id)}
              onChange={(e) => {
                const ids = [team.id, ...descendants]
                const teams = e.target.checked
                  ? [...new Set([...value.teams, ...ids])]
                  : value.teams.filter((id) => !ids.includes(id))
                change({ ...value, teams })
              }}
            />
          </div>
        ))}
        <small>{tree.length ? '내가 속한 본부와 팀만 보여요.' : '소속된 팀이 없어요.'}</small>
      </fieldset>
      <fieldset>
        <legend>구성원</legend>
        <div className="msw-cal-check" data-tone="gray">
          <Checkbox
            label="내 일정만"
            checked={value.mine}
            onChange={(e) => change({ ...value, mine: e.target.checked })}
          />
        </div>
      </fieldset>
    </div>
  )
}

const selectedCount = (value: Filters) =>
  Number(value.absence) +
  Number(value.meeting) +
  Number(value.company) +
  value.teams.length +
  Number(value.mine)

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
  const tree = useMemo(() => teamTree(directory), [directory])
  const [filters, setFilters] = useFilters(
    directory,
    tree.map((row) => row.team.id),
  )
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
  const [state, setState] = useState<{ path: string; items?: CompanyItem[]; error?: string }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    client
      .request<Schema['CompanyCalendar']>(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setState({ path, items: result.items })
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ path, error: error instanceof Error ? error.message : '불러오지 못했어요.' })
      })
    return () => controller.abort()
  }, [client, path, revision, retry])
  const loaded = state?.path === path ? state : undefined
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
    const allDay = item.type === 'company' && item.event.allDay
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
      <aside className="msw-side msw-cal-side" aria-label="캘린더 선택">
        <h2>
          <ListFilter size={20} /> 캘린더
        </h2>
        {filterList(filters, setFilters)}
      </aside>
      <main className="msw-main msw-team-panel msw-company-calendar">
        <header className="msw-top">
          <div>
            <h1>회사 캘린더</h1>
            <p className="msw-cal-intro">보고 싶은 캘린더를 골라 함께 볼 수 있어요.</p>
          </div>
          <Button onClick={() => edit('new')}>
            <Plus size={18} />
            일정 등록
          </Button>
        </header>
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
            <small>{zone}</small>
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
            directory={directory}
            admin={admin}
            day={selected}
            event={editing === 'new' ? undefined : editing}
            close={() => edit(undefined)}
            saved={(event) => {
              select(wallClock(event.startsAt, zone).slice(0, 10))
              edit(undefined)
              refresh('calendar.changed')
              notify(event.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
            }}
          />
        )}
        {teamEvent && (
          <EventEditor
            directory={directory}
            teamId={teamEvent.teamId}
            day={selected}
            event={teamEvent}
            close={() => openTeamEvent(undefined)}
            saved={(event) => {
              openTeamEvent(undefined)
              refresh('calendar.changed')
              notify(event.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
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
  close,
  saved,
}: {
  directory: Directory
  admin: boolean
  day: string
  event?: CompanyEvent
  close: () => void
  saved: (event: CompanyEvent) => void
}) {
  const { client, me } = directory
  const zone = event?.timeZone ?? directory.session.timeZone
  const [latest, setLatest] = useState<CompanyEvent>()
  const current = latest ?? event
  const editable = !current || current.editable
  const [kind, setKind] = useState<Kind>(event?.kind ?? 'meeting')
  const [allDay, setAllDay] = useState(event?.allDay ?? false)
  const [attendees, setAttendees] = useState<string[]>(event?.attendeeIds ?? [])
  const [confirming, confirmCancel] = useState(false)
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const start = event ? wallClock(event.startsAt, zone) : `${day}T09:00`
  const end = event ? wallClock(event.endsAt, zone) : `${day}T10:00`
  const lastDay = event?.allDay
    ? wallClock(new Date(Date.parse(event.endsAt) - 1).toISOString(), zone).slice(0, 10)
    : start.slice(0, 10)
  const people = directory.members.filter((member) => member.id !== me)
  async function send(path: string, init: { method: 'POST' | 'PATCH'; body?: unknown }) {
    const etag = latest?.etag ?? event?.etag
    try {
      saved(
        await client.request<CompanyEvent>(path, {
          ...init,
          etag,
          key: command(path, init.body ?? null, etag),
        }),
      )
    } catch (error) {
      if (event && error instanceof ApiError && error.status === 412)
        setLatest(await client.request<CompanyEvent>(`/company/events/${event.id}`))
      else throw error
    }
  }
  function submit(form: FormData) {
    void action.run(async () => {
      if (!editable) return
      const title = read(form, 'title')
      const date = read(form, 'date')
      if (!title) return action.setError('일정 제목을 입력해 주세요.')
      const startsAt = allDay
        ? instant(`${date}T00:00`, zone)
        : instant(`${date}T${read(form, 'start')}`, zone)
      const endsAt = allDay
        ? instant(`${dayAt(read(form, 'last') || date, 1)}T00:00`, zone)
        : instant(`${date}T${read(form, 'end')}`, zone)
      if (!startsAt || !endsAt || Date.parse(startsAt) >= Date.parse(endsAt))
        return action.setError('끝나는 시각은 시작 시각보다 늦어야 해요.')
      const attributes = {
        title,
        startsAt,
        endsAt,
        allDay,
        location: read(form, 'location'),
        attendeeIds: attendees,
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
  const title = event ? (editable ? '일정 수정' : '일정 상세') : '일정 등록'
  return (
    <Modal
      title={title}
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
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
        className="msw-form"
        onChangeCapture={guard.markEdited}
        onSubmit={submitted((values) => submit(values))}
      >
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
              setKind(value)
              setAllDay(value === 'company')
            }}
          />
        ) : (
          <div className="msw-event-summary">
            <CalendarDays size={17} />
            외근·미팅 · 회사 행사는 관리자가 등록해요.
          </div>
        )}
        {current?.cancelledAt && current.cancelledBy && (
          <Notice tone="warning">
            취소된 일정 · {memberLabel(directory, current.cancelledBy)} · {stamp(current.cancelledAt, zone)}
          </Notice>
        )}
        {!editable && !current?.cancelledAt && <Badge tone="neutral">읽기 전용</Badge>}
        <fieldset className="msw-fields" disabled={!editable || action.busy}>
          <label htmlFor="msw-company-title">
            제목
            <Input id="msw-company-title" name="title" required maxLength={100} defaultValue={event?.title} />
          </label>
          <Checkbox label="하루 종일" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          <div className="msw-two">
            <label htmlFor="msw-company-date">
              {allDay ? '시작 날짜' : '날짜'}
              <Input
                type="date"
                id="msw-company-date"
                name="date"
                required
                defaultValue={start.slice(0, 10)}
              />
            </label>
            {allDay && (
              <label htmlFor="msw-company-last">
                끝 날짜
                <Input type="date" id="msw-company-last" name="last" defaultValue={lastDay} />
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
                  required
                  defaultValue={start.slice(11)}
                />
              </label>
              <label htmlFor="msw-company-end">
                끝 시간
                <Input type="time" id="msw-company-end" name="end" required defaultValue={end.slice(11)} />
              </label>
            </div>
          )}
          <label htmlFor="msw-company-location">
            <span>
              <MapPin size={15} /> 장소
            </span>
            <Input id="msw-company-location" name="location" maxLength={100} defaultValue={event?.location} />
          </label>
          <fieldset className="msw-attendees">
            <legend>참석자 · {attendees.length}명</legend>
            <div>
              {people.map((person) => (
                <Checkbox
                  key={person.id}
                  label={person.displayName}
                  checked={attendees.includes(person.id)}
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
          </fieldset>
        </fieldset>
        <Notice tone="warning">
          부재는 승인된 휴가에서 자동으로 표시돼요. 휴가 종류와 사유는 보이지 않아요.
        </Notice>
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
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
            {editable ? '취소' : '닫기'}
          </Button>
          {editable && (
            <Button type="submit" loading={action.busy}>
              {latest ? '확인 후 다시 저장' : event ? '변경 저장' : '등록'}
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
      </form>
    </Modal>
  )
}
