import { Button, EmptyState, IconButton, Input, Modal, SearchField, Select, Toast } from '@mingle/ui'
import { ScheduleItem, type TaskStatus } from '@mingle/ui/patterns/work'
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Columns3,
  UsersRound,
  Folder,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { alertFor, Loading, read, submitted, useAction, useDiscardGuard } from './controls'
import {
  type Directory,
  type Item,
  monthAt,
  monthGrid,
  type Project,
  type Schedule,
  type Task,
  type Team,
  useRows,
  wallClock,
} from './workspace-data'
import { usePreferences } from './preferences'
import { useBoardMoves } from './board-moves'
import { TaskBoard } from './workspace-board'
import { EventEditor, TaskEditor, useCommand } from './workspace-editors'

export type WorkDestination = {
  teamId: string
  projectId?: string
  calendar?: boolean
  day?: string
  task?: Task
  event?: Schedule
}
type WorkView = {
  view: string
  selected: string
  query: string
  project: string
  assignee: string
  calendarDefault: boolean
}
export type WorkViews = { scope: string; lastTeam?: string; teams: Map<string, WorkView> }
type WorkProps = {
  memory: WorkViews
  initial?: WorkDestination
  teamId: string
  selectTeam: (id: string) => void
  directory: Directory
  revision: number
  refresh: (type: string) => void
  openSource: (room: string, seq: number) => void
}

export function TeamWork(props: WorkProps) {
  const { myTeams } = props.directory
  const team = myTeams.find((t) => t.id === props.teamId) ?? myTeams[0]
  const today = wallClock(new Date().toISOString(), props.directory.session.timeZone).slice(0, 10)
  return team ? (
    <TeamPanel {...props} key={team.id} team={team} today={today} />
  ) : (
    <main className="msw-main msw-intro">
      <EmptyState
        icon={UsersRound}
        title="소속 팀이 없습니다"
        description="회사 관리자에게 팀 배정을 요청하세요."
      />
    </main>
  )
}

function TeamPanel({
  directory,
  revision,
  team,
  refresh,
  openSource,
  initial,
  selectTeam,
  today,
  memory,
}: WorkProps & {
  team: Team
  today: string
}) {
  const { client, session } = directory
  const start = initial?.teamId === team.id ? initial : undefined
  // Explicit links from a message or notification must not inherit filters that hide their target.
  const { options } = usePreferences()
  // The saved default applies when reopening. A settings preview must not overwrite this visit.
  const [calendarDefault] = useState(options.calendar)
  const [snapshot] = useState(() => {
    if (start)
      return {
        view: start.calendar ? '캘린더' : '보드',
        selected: start.day ?? today,
        project: start.projectId ?? '',
        query: '',
        assignee: '',
      }
    const saved = memory.teams.get(team.id)
    const previous =
      saved ??
      (memory.lastTeam && directory.myTeams.some((t) => t.id === memory.lastTeam)
        ? memory.teams.get(memory.lastTeam)
        : undefined)
    return {
      view:
        previous?.calendarDefault === calendarDefault ? previous.view : calendarDefault ? '캘린더' : '보드',
      selected: previous?.selected ?? today,
      project: saved?.project ?? '',
      query: saved?.query ?? '',
      assignee: saved?.assignee ?? '',
    }
  })
  const [view, show] = useState(snapshot.view)
  const [selected, move] = useState(snapshot.selected)
  const [project, filterProject] = useState(snapshot.project)
  const [query, search] = useState(snapshot.query)
  const [chosen, filterAssignee] = useState(snapshot.assignee)
  const people = directory.members.filter((m) => m.teamIds.includes(team.id))
  const assignee = chosen && people.some((p) => p.id === chosen) ? chosen : ''
  useEffect(() => {
    memory.lastTeam = team.id
    memory.teams.set(team.id, { view, selected, project, assignee, query, calendarDefault })
  }, [memory, team.id, view, selected, project, assignee, query, calendarDefault])
  const [task, edit] = useState<Task | 'new' | undefined>(start?.task)
  const [initialStatus, setInitialStatus] = useState<TaskStatus>('todo')
  const [event, schedule] = useState<Schedule | 'new' | undefined>(start?.event)
  const [creatingProject, create] = useState(false)
  const [projectName, setProjectName] = useState('')
  const projectGuard = useDiscardGuard()
  const [toast, notify] = useState('')
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => notify(''), 3000)
    return () => clearTimeout(timer)
  }, [toast])
  const first = monthAt(selected, 0)
  const { from, to, dates } = monthGrid(first)
  const params = new URLSearchParams()
  if (project) params.set('projectId', project)
  if (assignee) params.set('assigneeId', assignee)
  const base = `/teams/${team.id}`
  const projects = useRows<Project>(client, `${base}/projects`, revision)
  const board = view === '보드'
  const tasks = useRows<Task>(client, `${base}/tasks`, revision)
  const changes = useBoardMoves(directory, tasks.rows, refresh)
  params.set('from', from)
  params.set('to', to)
  const items = useRows<Item>(client, board ? '' : `${base}/calendar?${params}`, revision)
  const action = useAction()
  const command = useCommand()
  const term = query.trim().toLocaleLowerCase()
  const match = (task: Task) => [task.title, task.description].join(' ').toLocaleLowerCase().includes(term)
  const results = changes.rows?.filter(
    (t) => (!project || t.projectId === project) && (!assignee || t.assigneeId === assignee) && match(t),
  )
  const filtered = !!project || !!assignee || !!term
  function clear() {
    search('')
    filterProject('')
    filterAssignee('')
  }
  const lead = session.leadTeamIds.includes(team.id)
  function add(status: TaskStatus = 'todo') {
    setInitialStatus(status)
    edit('new')
  }
  function newProject() {
    setProjectName('')
    action.setError('')
    create(true)
  }
  return (
    <>
      <aside className="msw-side msw-teams">
        <strong>{session.membership.tenantName}</strong>
        <h2>업무</h2>
        <Select aria-label="업무 팀" value={team.id} onChange={(e) => selectTeam(e.target.value)}>
          {directory.myTeams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <h3>내 팀</h3>
        {directory.myTeams.map((t) => (
          <button
            type="button"
            key={t.id}
            aria-pressed={team.id === t.id}
            onClick={() => {
              if (team.id !== t.id) selectTeam(t.id)
            }}
          >
            <UsersRound size={18} />
            <span>{t.name}</span>
            {team.id === t.id && tasks.rows && <small>{tasks.rows.length}</small>}
          </button>
        ))}
        {(lead || !!projects.rows?.length) && <h3>프로젝트</h3>}
        {projects.rows?.map((p) => (
          <button
            type="button"
            key={p.id}
            aria-pressed={project === p.id}
            onClick={() => filterProject(p.id === project ? '' : p.id)}
          >
            <Folder size={18} />
            <span>{p.name}</span>
          </button>
        ))}
        {lead && (
          <button type="button" onClick={newProject}>
            <Plus size={16} />새 프로젝트
          </button>
        )}
      </aside>
      <main className="msw-main msw-team-panel">
        <header className="msw-top">
          <h1>
            <UsersRound size={22} />
            {team.name}
          </h1>
          <div className="msw-row">
            {lead && (
              <Button className="msw-compact-project" size="sm" variant="ghost" onClick={newProject}>
                <Plus size={16} />새 프로젝트
              </Button>
            )}
            {!board && (
              <Button variant="secondary" onClick={() => schedule('new')}>
                <CalendarPlus size={18} />새 일정
              </Button>
            )}
            <Button onClick={() => add()}>
              <Plus size={18} />새 업무
            </Button>
          </div>
        </header>
        <div className="msw-filters">
          <fieldset className="mg-tabs" aria-label="업무 보기">
            <button type="button" aria-pressed={board} onClick={() => show('보드')}>
              <Columns3 size={16} />
              보드
            </button>
            <button type="button" aria-pressed={!board} onClick={() => show('캘린더')}>
              <CalendarDays size={16} />
              캘린더
            </button>
          </fieldset>
          <SearchField
            label="업무 제목 또는 설명 검색"
            placeholder="업무 검색"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Select
            className="msw-project-filter"
            aria-label="프로젝트 필터"
            value={project}
            disabled={!projects.rows}
            onChange={(e) => filterProject(e.target.value)}
          >
            <option value="">모든 프로젝트</option>
            {projects.rows?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select aria-label="담당자 필터" value={assignee} onChange={(e) => filterAssignee(e.target.value)}>
            <option value="">모든 담당자</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </Select>
          <IconButton label="필터 초기화" className="msw-reset" disabled={!filtered} onClick={clear}>
            <RotateCcw size={16} />
          </IconButton>
        </div>
        {projects.error && <Loading {...projects} />}
        {!creatingProject && alertFor(action.error)}
        {board ? (
          !results ? (
            <Loading {...tasks} />
          ) : (assignee || term) && !results.length ? (
            <div className="msw-intro msw-panel-empty">
              <EmptyState icon={Search} title="조건에 맞는 업무가 없어요">
                <Button variant="secondary" onClick={clear}>
                  모든 업무 보기
                </Button>
              </EmptyState>
            </div>
          ) : (
            <TaskBoard
              directory={directory}
              results={results}
              projects={projects.rows ?? []}
              changes={changes}
              create={add}
              edit={edit}
            />
          )
        ) : (
          <>
            <div className="msw-month">
              <IconButton label="이전 달" onClick={() => move(monthAt(first, -1))}>
                <ChevronLeft size={18} />
              </IconButton>
              <h2>
                {first.slice(0, 4)}년 {Number(first.slice(5, 7))}월
              </h2>
              <IconButton label="다음 달" onClick={() => move(monthAt(first, 1))}>
                <ChevronRight size={18} />
              </IconButton>
              <Button variant="secondary" size="sm" onClick={() => move(today)}>
                오늘
              </Button>
              <small>
                {session.timeZone}
                {filtered && ' · 필터는 업무에만 적용됩니다.'}
              </small>
            </div>
            {items.rows ? (
              <Calendar
                selected={selected}
                select={move}
                items={items.rows.filter((item) => item.type !== 'task' || match(item.task))}
                dates={dates}
                today={today}
                month={first.slice(0, 7)}
                zone={session.timeZone}
                edit={edit}
                schedule={schedule}
              />
            ) : (
              <Loading {...items} />
            )}
          </>
        )}
        {task && (
          <TaskEditor
            directory={directory}
            revision={revision}
            initialTeam={team.id}
            task={task === 'new' ? undefined : task}
            initialStatus={initialStatus}
            projectId={project}
            assigneeId={assignee}
            dueOn={!board && task === 'new' ? selected : undefined}
            close={() => edit(undefined)}
            openSource={openSource}
            saved={(item) => {
              if ((assignee && assignee !== item.assigneeId) || (project && project !== item.projectId))
                clear()
              if (!match(item)) search('')
              if (!board && item.dueOn) move(item.dueOn)
              if (!board && !item.dueOn) show('보드')
              edit(undefined)
              refresh('task.changed')
              notify('업무를 저장했어요.')
            }}
          />
        )}
        {event && (
          <EventEditor
            directory={directory}
            teamId={team.id}
            day={selected}
            event={event === 'new' ? undefined : event}
            close={() => schedule(undefined)}
            saved={(item) => {
              move(wallClock(item.startsAt, session.timeZone).slice(0, 10))
              schedule(undefined)
              refresh('calendar.changed')
              notify('일정을 저장했어요.')
            }}
          />
        )}
        {creatingProject && (
          <Modal
            title="새 프로젝트"
            open
            onOpenChange={() => {
              if (!action.busy)
                projectGuard.request(() => {
                  create(false)
                  action.setError('')
                }, !!projectName.trim())
            }}
          >
            {projectGuard.dialog}
            <form
              className="msw-form"
              onSubmit={submitted((values) =>
                action.run(async () => {
                  const path = `${base}/projects`
                  const body = { name: read(values, 'name') }
                  const row = await client.request<Project>(path, {
                    method: 'POST',
                    body,
                    key: command(path, body),
                  })
                  create(false)
                  search('')
                  filterProject(row.id)
                  filterAssignee('')
                  refresh('task.changed')
                  notify('프로젝트를 만들었어요.')
                }),
              )}
            >
              <label htmlFor="msw-project-name">
                프로젝트 이름
                <Input
                  id="msw-project-name"
                  required
                  name="name"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </label>
              {alertFor(action.error)}
              <Button loading={action.busy} type="submit">
                프로젝트 만들기
              </Button>
            </form>
          </Modal>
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

function Calendar({
  items,
  selected,
  select,
  dates,
  today,
  month,
  zone,
  edit,
  schedule,
}: {
  items: Item[]
  selected: string
  select: (date: string) => void
  dates: string[]
  today: string
  month: string
  zone: string
  edit: (task: Task) => void
  schedule: (event: Schedule) => void
}) {
  const spans = items.map((item, index) => {
    if (item.type === 'task') {
      const { task } = item
      return {
        from: task.startOn ?? task.dueOn ?? '',
        through: task.dueOn ?? '',
        id: task.id,
        entry: (
          <ScheduleItem
            title={task.title}
            kind="task"
            done={task.status === 'done'}
            onClick={() => edit(task)}
          />
        ),
      }
    }
    const value = item.type === 'event' ? item.event : item
    const start = wallClock(value.startsAt, zone)
    const end = wallClock(value.endsAt, zone)
    const period =
      start.slice(0, 10) === end.slice(0, 10)
        ? `${start.slice(11)}–${end.slice(11)}`
        : `${start.slice(5).replace('T', ' ')}–${end.slice(5).replace('T', ' ')}`
    // Subtract a millisecond because midnight belongs to the following day.
    const through = wallClock(new Date(Date.parse(value.endsAt) - 1).toISOString(), zone).slice(0, 10)
    return {
      from: start.slice(0, 10),
      through,
      id: item.type === 'event' ? item.event.id : `absence-${index}`,
      entry:
        item.type === 'event' ? (
          <ScheduleItem
            title={`${start.slice(11)} ${item.event.title}`}
            kind="event"
            onClick={() => schedule(item.event)}
          />
        ) : (
          <ScheduleItem title={`${item.name} 부재 · ${period}`} kind="absence" />
        ),
    }
  })
  const days = dates.map((date) => ({
    date,
    entries: spans.filter((span) => span.from <= date && date <= span.through),
  }))
  const agenda = days.find((day) => day.date === selected)?.entries ?? []
  return (
    <div className="msw-scroll msw-calendar">
      <div className="msw-grid">
        {['월', '화', '수', '목', '금', '토', '일'].map((day) => (
          <b key={day}>{day}</b>
        ))}
        {days.map(({ date, entries }) => (
          <section
            key={date}
            data-selected={date === selected}
            data-faded={!date.startsWith(month)}
            aria-label={date}
          >
            <button
              type="button"
              className="msw-pick-day"
              aria-pressed={date === selected}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => select(date)}
            >
              <span className="msw-sr">
                {date.slice(0, 4)}년 {Number(date.slice(5, 7))}월{' '}
              </span>
              {Number(date.slice(8))}
              <span className="msw-sr">일 · {entries.length}건</span>
              {!!entries.length && <span className="msw-event-dot" aria-hidden />}
            </button>

            {entries.map((span) => (
              <div key={span.id}>{span.entry}</div>
            ))}
          </section>
        ))}
      </div>
      <div className="msw-agenda">
        <strong>
          {Number(selected.slice(5, 7))}월 {Number(selected.slice(8))}일
        </strong>
        {agenda.length ? (
          agenda.map((span) => <div key={span.id}>{span.entry}</div>)
        ) : (
          <p>등록된 업무나 일정이 없어요.</p>
        )}
      </div>
    </div>
  )
}
