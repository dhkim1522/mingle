import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  IconTile,
  Input,
  Modal,
  SearchField,
  Select,
  toast,
} from '@mingle/ui'
import { ScheduleItem, type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Columns3,
  Folder,
  List,
  Plus,
  RotateCcw,
  Search,
  SquareCheck,
  Users,
  UsersRound,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useBoardMoves } from './board-moves'
import {
  alertFor,
  Loading,
  MissingTeam,
  read,
  stamp,
  submitted,
  useAction,
  useCommand,
  useDiscardGuard,
} from './controls'
import { useFieldErrors } from './field-errors'
import { type Filter, FilterChips, ListFilters, optionFilter } from './list-filters'
import { PeopleMenu } from './people-picker'
import { usePreferences } from './preferences'
import { TaskBoard } from './workspace-board'
import {
  type Directory,
  dayInMonth,
  type Item,
  memberLabel,
  monthAt,
  monthGrid,
  type Project,
  periodLabel,
  type Schedule,
  type Task,
  type Team,
  useLatestEvent,
  useRows,
  wallClock,
} from './workspace-data'
import { EventEditor, TaskEditor } from './workspace-editors'
import { TaskList } from './workspace-task-list'

const taken = '이미 사용 중인 프로젝트 이름이에요. 다른 이름을 입력해 주세요.'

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
  status: TaskStatus | ''
  calendarDefault: boolean
}
export type WorkViews = { scope: string; lastTeam?: string; teams: Map<string, WorkView> }
type WorkProps = {
  memory: WorkViews
  initial?: WorkDestination
  teamId: string
  selectTeam: (id: string) => void
  directory: Directory
  sourceRevision: number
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
      <MissingTeam icon={UsersRound} session={props.directory.session} />
    </main>
  )
}

function TeamPanel({
  directory,
  sourceRevision,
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
        status: '' as const,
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
      status: saved?.status ?? '',
    }
  })
  const [view, show] = useState(snapshot.view)
  const [selected, move] = useState(snapshot.selected)
  const [project, filterProject] = useState(snapshot.project)
  const [query, search] = useState(snapshot.query)
  const [expanded, setExpanded] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchBox = useRef<HTMLInputElement>(null)
  const searchToggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (searchOpen) searchBox.current?.focus()
  }, [searchOpen])
  const [chosen, filterAssignee] = useState(snapshot.assignee)
  const [state, filterStatus] = useState<TaskStatus | ''>(snapshot.status)
  const people = directory.members.filter((m) => m.teamIds.includes(team.id))
  const assignee = chosen && people.some((p) => p.id === chosen) ? chosen : ''
  useEffect(() => {
    memory.lastTeam = team.id
    memory.teams.set(team.id, { view, selected, project, assignee, status: state, query, calendarDefault })
  }, [memory, team.id, view, selected, project, assignee, state, query, calendarDefault])
  const [task, edit] = useState<Task | 'new' | undefined>(start?.task)
  const [initialStatus, setInitialStatus] = useState<TaskStatus>('todo')
  const [event, schedule] = useState<Schedule | 'new' | undefined>(start?.event)
  const [creatingProject, create] = useState<Project | 'new'>()
  const [showHistory, history] = useState(false)
  const editingProject = creatingProject === 'new' ? undefined : creatingProject
  const [projectName, setProjectName] = useState('')
  const projectGuard = useDiscardGuard('draft', {
    unsaved: !!creatingProject && projectName.trim() !== (editingProject?.name ?? ''),
  })
  const first = monthAt(selected, 0)
  const { from, to, dates } = monthGrid(first)
  const params = new URLSearchParams()
  if (project) params.set('projectId', project)
  if (assignee) params.set('assigneeId', assignee)
  const base = `/teams/${team.id}`
  const projects = useRows<Project>(client, `${base}/projects`, revision)
  const board = view === '보드'
  const list = view === '목록'
  const calendar = !board && !list
  // The board leaves out what was finished long ago, and says how many tasks there are with it.
  const [whole, count] = useState<{ total?: number; older?: boolean }>({})
  const boardPath = `${base}/tasks?view=board`
  const readBoard = useCallback(
    (signal: AbortSignal) =>
      client.list<Task>(boardPath, { signal }, (page) => {
        if (!signal.aborted) count(page as typeof whole)
      }),
    [client, boardPath],
  )
  const tasks = useRows<Task>(client, boardPath, revision, undefined, { read: readBoard })
  const changes = useBoardMoves(directory, tasks.rows, refresh)
  params.set('from', from)
  params.set('to', to)
  params.set('includeCancelled', 'true')
  const items = useRows<Item>(client, calendar ? `${base}/calendar?${params}` : '', revision)
  const openedEvent = event === 'new' ? undefined : event
  const currentEvent = items.rows?.find((item) => item.type === 'event' && item.event.id === openedEvent?.id)
  const latestEvent = useLatestEvent(client, openedEvent, {
    path: '/events',
    listed: currentEvent?.type === 'event' ? currentEvent.event : undefined,
    read: calendar && items.revision === revision && (items.rows ?? items.error),
    close: () => schedule(undefined),
  })
  const cancelled =
    items.rows?.flatMap((item) => (item.type === 'event' && item.event.cancelledAt ? [item.event] : [])) ?? []
  const selectedProject = projects.rows?.find((p) => p.id === project)
  const nameKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  const duplicate = projects.rows?.find(
    (p) => !p.archived && p.id !== editingProject?.id && nameKey(p.name) === nameKey(projectName),
  )
  const action = useAction()
  const fields = useFieldErrors<'name'>('msw-project')
  const command = useCommand()
  const term = query.trim().toLocaleLowerCase()
  // The list asks the server, once the typing pauses.
  const [sought, seek] = useState(term.slice(0, 100))
  useEffect(() => {
    const wait = window.setTimeout(() => seek(term.slice(0, 100)), 250)
    return () => window.clearTimeout(wait)
  }, [term])
  const match = (task: Task) => [task.title, task.description].join(' ').toLocaleLowerCase().includes(term)
  // Projects and the view below them are read apart. When both fail, one message and one press cover both.
  const shown = calendar ? items : tasks
  const unread = !(calendar ? items.rows : changes.rows)
  const failure = {
    error: (unread && shown.error) || projects.error,
    reload() {
      if (projects.error) projects.reload()
      if (shown.error) shown.reload()
    },
  }
  const results = changes.rows?.filter(
    (t) => (!project || t.projectId === project) && (!assignee || t.assigneeId === assignee) && match(t),
  )
  const filtered = !!project || !!assignee || !!term || (list && !!state)
  function clear() {
    search('')
    seek('')
    filterProject('')
    filterAssignee('')
    filterStatus('')
  }
  const filters: Filter[] = [
    {
      label: '담당자 필터',
      title: '담당자',
      name: assignee ? memberLabel(directory, assignee) : '모든 담당자',
      on: !!assignee,
      clear: () => filterAssignee(''),
      menu: (trigger) => (
        <PeopleMenu
          name="담당자 필터"
          none="모든 담당자"
          directory={{ ...directory, people: directory.members }}
          candidates={people}
          value={assignee ? [assignee] : []}
          onChange={([id = '']) => filterAssignee(id)}
          trigger={trigger}
        />
      ),
    },
  ]
  // The columns of the board are the statuses, so only the list is narrowed by them.
  if (list)
    filters.unshift(
      optionFilter<TaskStatus | ''>({
        label: '상태 필터',
        title: '상태',
        value: state,
        options: [
          { value: '', name: '모든 상태' },
          ...(Object.keys(taskLabels) as TaskStatus[]).map((value) => ({
            value,
            name: taskLabels[value],
            status: taskLabels[value],
          })),
        ],
        onChange: filterStatus,
      }),
    )
  const lead = session.leadTeamIds.includes(team.id)
  function add(status: TaskStatus = 'todo') {
    setInitialStatus(status)
    edit('new')
  }
  function newProject() {
    setProjectName('')
    action.setError('')
    fields.clear()
    create('new')
  }
  function viewProject(id: string) {
    search('')
    filterProject(id)
    filterAssignee('')
    action.setError('')
    fields.clear()
    create(undefined)
  }
  function closeProject() {
    if (!action.busy)
      projectGuard.request(() => {
        create(undefined)
        action.setError('')
        fields.clear()
      })
  }
  function saveProject(body: { name: string } | { archived: boolean }) {
    void action.run(async () => {
      const path = editingProject ? `/projects/${editingProject.id}` : `${base}/projects`
      const row = await fields.guard(
        () =>
          client.request<Project>(path, {
            method: editingProject ? 'PATCH' : 'POST',
            body,
            etag: editingProject?.etag,
            key: command(path, body, editingProject?.etag),
          }),
        { DUPLICATE_PROJECT: ['name', taken] },
        projects.reload,
      )
      viewProject(row.id)
      refresh('task.changed')
      toast.success(
        !editingProject
          ? '프로젝트를 만들었어요.'
          : 'name' in body
            ? '프로젝트 이름을 변경했어요.'
            : row.archived
              ? '프로젝트를 보관했어요.'
              : '프로젝트를 복원했어요.',
      )
    })
  }
  return (
    <>
      <aside className="msw-side msw-teams">
        <h2>업무</h2>
        <div className="msw-mobile-team">
          <Button aria-expanded={expanded} variant="secondary" onClick={() => setExpanded(!expanded)}>
            <Folder size={17} />
            팀·프로젝트
          </Button>
          {lead && (
            <Button variant="ghost" onClick={newProject}>
              <Plus size={17} />새 프로젝트
            </Button>
          )}
        </div>
        <Select
          compact
          className="msw-team-choice"
          data-open={expanded}
          aria-label="업무 팀"
          value={team.id}
          onChange={(e) => selectTeam(e.target.value)}
        >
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
            {team.id === t.id && tasks.rows && <small>{whole.total ?? tasks.rows.length}</small>}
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
            <span>
              {p.archived ? '보관 · ' : ''}
              {p.name}
            </span>
          </button>
        ))}
        {lead && (
          <button className="msw-new-project" type="button" onClick={newProject}>
            <Plus size={16} />새 프로젝트
          </button>
        )}
      </aside>
      <main className="msw-main msw-team-panel">
        <header className="msw-top">
          <h1 title={team.name}>{team.name}</h1>
          <div className="msw-row">
            {!calendar ? (
              <Button onClick={() => add()}>
                <Plus size={18} />새 업무
              </Button>
            ) : (
              <Button onClick={() => schedule('new')}>
                <Plus size={18} />새 일정
              </Button>
            )}
          </div>
        </header>
        <div
          className="msw-filters"
          data-expanded={expanded}
          data-query={!!query || searchOpen}
          data-project={!!project}
          data-list={list || undefined}
        >
          <fieldset className="mg-tabs" aria-label="업무 보기">
            {(
              [
                ['보드', Columns3],
                ['목록', List],
                ['캘린더', CalendarDays],
              ] as const
            ).map(([name, Icon]) => (
              <button type="button" key={name} aria-pressed={view === name} onClick={() => show(name)}>
                <Icon size={16} />
                {name}
              </button>
            ))}
          </fieldset>
          <IconButton
            ref={searchToggle}
            className="msw-search-toggle"
            label="업무 검색"
            aria-expanded={!!query || searchOpen}
            onClick={() => {
              if (query) searchBox.current?.focus()
              else setSearchOpen(!searchOpen)
            }}
          >
            <Search size={19} />
          </IconButton>
          <SearchField
            ref={searchBox}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchToggle.current?.offsetWidth && !query) {
                e.preventDefault()
                setSearchOpen(false)
                searchToggle.current.focus()
              }
            }}
            label="업무 제목 또는 설명 검색"
            placeholder="업무 검색"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Select
            compact
            className="msw-project-filter"
            aria-label="프로젝트 필터"
            value={project}
            disabled={!projects.rows}
            onChange={(e) => filterProject(e.target.value)}
          >
            <option value="">모든 프로젝트</option>
            {projects.rows?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.archived ? '보관 · ' : ''}
                {p.name}
              </option>
            ))}
          </Select>
          <ListFilters filters={filters} />
          <IconButton label="필터 초기화" className="msw-reset" disabled={!filtered} onClick={clear}>
            <RotateCcw size={16} />
          </IconButton>
        </div>
        <FilterChips filters={filters} />
        {((selectedProject && lead) || cancelled.length > 0) && (
          <div className="msw-lifecycle">
            {selectedProject && lead && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setProjectName(selectedProject.name)
                  action.setError('')
                  create(selectedProject)
                }}
              >
                프로젝트 관리
              </Button>
            )}
            {cancelled.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => history(true)}>
                취소 이력 {cancelled.length}건
              </Button>
            )}
          </div>
        )}
        {!unread && projects.error && <Loading {...projects} />}
        {!creatingProject && alertFor(action.error)}
        {list ? (
          <TaskList
            directory={directory}
            teamId={team.id}
            revision={revision}
            filters={{ status: state, q: sought, projectId: project, assigneeId: assignee }}
            filtered={filtered}
            edit={edit}
            empty={
              <Button variant="secondary" onClick={clear}>
                모든 업무 보기
              </Button>
            }
          />
        ) : board ? (
          !results ? (
            <div className="msw-intro msw-panel-empty">
              <Loading {...failure} />
            </div>
          ) : (assignee || term) && !results.length && !whole.older ? (
            <div className="msw-intro msw-panel-empty">
              <EmptyState icon={Search} title="검색 결과가 없어요">
                <Button variant="secondary" onClick={clear}>
                  모든 업무 보기
                </Button>
              </EmptyState>
            </div>
          ) : !results.length && !project && !whole.older ? (
            <div className="msw-intro msw-panel-empty">
              <EmptyState
                icon={Columns3}
                title="업무가 없어요"
                description={team.name + '의 첫 업무를 만들어 보세요.'}
              />
            </div>
          ) : (
            <TaskBoard
              directory={directory}
              today={today}
              results={results}
              projects={projects.rows ?? []}
              changes={changes}
              create={add}
              edit={edit}
              older={
                whole.older
                  ? () => {
                      filterStatus('done')
                      show('목록')
                    }
                  : undefined
              }
            />
          )
        ) : (
          <div className="msw-scroll msw-calendar">
            <div className="msw-month">
              <IconButton label="이전 달" onClick={() => move(dayInMonth(first, -1, today))}>
                <ChevronLeft size={18} />
              </IconButton>
              <h2>
                {first.slice(0, 4)}년 {Number(first.slice(5, 7))}월
              </h2>
              <IconButton label="다음 달" onClick={() => move(dayInMonth(first, 1, today))}>
                <ChevronRight size={18} />
              </IconButton>
              <Button variant="secondary" size="sm" onClick={() => move(today)}>
                오늘
              </Button>
              <div className="msw-key">
                <Badge>업무</Badge>
                <Badge tone="blue">일정</Badge>
                <Badge tone="warning">부재</Badge>
              </div>
              {filtered && <small>필터는 업무에만 적용돼요.</small>}
            </div>
            {items.rows ? (
              <Calendar
                directory={directory}
                selected={selected}
                select={move}
                items={items.rows.filter((item) =>
                  item.type === 'event' ? !item.event.cancelledAt : item.type !== 'task' || match(item.task),
                )}
                dates={dates}
                today={today}
                month={first.slice(0, 7)}
                zone={session.timeZone}
                edit={edit}
                schedule={schedule}
              />
            ) : (
              <Loading {...failure} />
            )}
          </div>
        )}
        {task && (
          <TaskEditor
            directory={directory}
            revision={revision}
            sourceRevision={sourceRevision}
            initialTeam={team.id}
            task={task === 'new' ? undefined : task}
            initialStatus={initialStatus}
            projectId={selectedProject?.archived ? undefined : project}
            assigneeId={assignee}
            close={() => edit(undefined)}
            openSource={openSource}
            saved={() => {
              // The filters and the date stay as they were, even when the task no longer fits them.
              edit(undefined)
              refresh('task.changed')
              toast.success('업무를 저장했어요.')
            }}
          />
        )}
        {event && (
          <EventEditor
            directory={directory}
            teamId={team.id}
            day={selected}
            event={latestEvent}
            close={() => schedule(undefined)}
            saved={(item) => {
              move(wallClock(item.startsAt, session.timeZone).slice(0, 10))
              schedule(undefined)
              refresh('calendar.changed')
              toast.success(item.cancelledAt ? '일정을 취소했어요.' : '일정을 저장했어요.')
            }}
          />
        )}
        {showHistory && (
          <Modal title="일정 취소 이력" open onOpenChange={() => history(false)}>
            <div className="msw-form">
              {cancelled.map((item) => (
                <Button
                  key={item.id}
                  variant="secondary"
                  onClick={() => {
                    history(false)
                    schedule(item)
                  }}
                >
                  {stamp(item.startsAt, session.timeZone)} · {item.title}
                </Button>
              ))}
            </div>
          </Modal>
        )}
        {creatingProject && (
          <Modal title={editingProject ? '프로젝트 관리' : '새 프로젝트'} open onOpenChange={closeProject}>
            {projectGuard.dialog}
            <form
              className="msw-form"
              noValidate
              onSubmit={submitted((values) => {
                const name = read(values, 'name')
                const valid = fields.check({
                  name: !name
                    ? '프로젝트 이름을 입력해 주세요.'
                    : duplicate
                      ? taken
                      : name === editingProject?.name && '지금과 다른 이름을 입력해 주세요.',
                })
                if (valid) saveProject({ name })
              })}
            >
              <div className="msw-row">
                <IconTile icon={Users} />
                <span>
                  <b>{team.name}</b>
                  <small>{session.membership.tenantName}</small>
                </span>
              </div>
              <label htmlFor="msw-project-name">
                프로젝트 이름
                <Input
                  id="msw-project-name"
                  name="name"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  {...fields.field('name')}
                />
                {fields.message('name')}
              </label>
              {alertFor(action.error)}
              {duplicate && fields.has('name') && (
                <div className="mx-row">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={action.busy}
                    onClick={() => viewProject(duplicate.id)}
                  >
                    열기
                  </Button>
                </div>
              )}
              {!editingProject && <small>{`${team.name} 구성원 ${people.length}명에게 공개`}</small>}
              {editingProject && (
                <>
                  <p>
                    {editingProject.archived
                      ? '복원하면 새 업무를 다시 추가할 수 있어요.'
                      : '보관 후에도 기존 업무는 유지돼요. 새 업무는 복원 후 추가할 수 있어요.'}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={action.busy || projectName.trim() !== editingProject.name}
                    onClick={() => {
                      if (editingProject.archived && duplicate)
                        fields.show(
                          'name',
                          '같은 이름의 프로젝트가 있어 복원할 수 없어요. 이름을 변경한 뒤 복원해 주세요.',
                        )
                      else saveProject({ archived: !editingProject.archived })
                    }}
                  >
                    {editingProject.archived ? '프로젝트 복원' : '프로젝트 보관'}
                  </Button>
                </>
              )}
              <div className="mx-actions">
                <Button variant="secondary" onClick={closeProject} disabled={action.busy}>
                  취소
                </Button>
                <Button loading={action.busy} type="submit">
                  {editingProject ? '변경' : '만들기'}
                </Button>
              </div>
            </form>
          </Modal>
        )}
      </main>
    </>
  )
}

function Calendar({
  directory,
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
  directory: Directory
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
  const spans = items.map((item, index): CalendarSpan => {
    if (item.type === 'task') {
      const { task } = item
      return {
        from: task.startOn ?? task.dueOn ?? '',
        through: task.dueOn ?? '',
        id: task.id,
        kind: task.status === 'done' ? 'done' : 'task',
        agenda: (
          <button type="button" onClick={() => edit(task)}>
            <IconTile icon={SquareCheck} tone={task.status === 'done' ? 'mint' : 'lilac'} />
            <span>
              <b>{task.title}</b>
              <small>
                {[
                  task.status === 'done' ? '완료' : task.dueOn === selected ? '마감' : '업무',
                  task.assigneeId && memberLabel(directory, task.assigneeId),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ),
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
    const period = periodLabel(start, end)
    // Subtract a millisecond because midnight belongs to the following day.
    const through = wallClock(new Date(Date.parse(value.endsAt) - 1).toISOString(), zone).slice(0, 10)
    return {
      from: start.slice(0, 10),
      through,
      kind: item.type,
      agenda:
        item.type === 'event' ? (
          <button type="button" onClick={() => schedule(item.event)}>
            <IconTile icon={CalendarDays} tone="blue" />
            <span>
              <b>{item.event.title}</b>
              <small>{period}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ) : (
          <div>
            <IconTile icon={Clock3} tone="peach" />
            <span>
              <b>{item.name} 부재</b>
              <small>{period}</small>
            </span>
          </div>
        ),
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
  return (
    <MonthView
      spans={spans}
      selected={selected}
      select={select}
      dates={dates}
      today={today}
      month={month}
      empty="업무나 일정이 없어요"
    />
  )
}

export type CalendarSpan = {
  id: string
  from: string
  through: string
  kind: string
  agenda: ReactNode
  entry: ReactNode
}

// The month grid and day agenda shared by the team calendar and the company calendar.
export function MonthView({
  spans,
  selected,
  select,
  dates,
  today,
  month,
  empty,
}: {
  spans: CalendarSpan[]
  selected: string
  select: (date: string) => void
  dates: string[]
  today: string
  month: string
  empty: string
}) {
  const days = dates.map((date) => {
    const entries = spans.filter((span) => span.from <= date && date <= span.through)
    return { date, entries, holidays: entries.filter((entry) => entry.kind === 'holiday').length }
  })
  const agendaRef = useRef<HTMLDivElement>(null)
  function pickDay(date: string) {
    select(date)
    requestAnimationFrame(() => {
      const list = agendaRef.current
      const calendar = list?.closest('.msw-calendar')
      if (!list?.offsetHeight || !calendar) return
      const first = list.querySelector('.msw-agenda-line, .mg-empty') ?? list
      const delta = first.getBoundingClientRect().bottom - calendar.getBoundingClientRect().bottom
      if (delta > 0) calendar.scrollTop += delta + 8
    })
  }
  const agenda = days.find((day) => day.date === selected)?.entries ?? []
  return (
    <>
      <div className="msw-grid">
        {['일', '월', '화', '수', '목', '금', '토'].map((day) => (
          <b key={day}>{day}</b>
        ))}
        {days.map(({ date, entries, holidays }) => (
          <section
            key={date}
            data-selected={date === selected}
            data-faded={!date.startsWith(month)}
            data-holiday={holidays > 0 || undefined}
            aria-label={date}
          >
            <button
              type="button"
              className="msw-pick-day"
              aria-pressed={date === selected}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => pickDay(date)}
            >
              <span className="msw-sr">
                {date.slice(0, 4)}년 {Number(date.slice(5, 7))}월{' '}
              </span>
              <span className="msw-date">{Number(date.slice(8))}</span>
              <span className="msw-sr">
                일{holidays > 0 && ' · 휴일'} · {entries.length - holidays}건
              </span>
              {!!entries.length && (
                <span className="msw-event-dots" aria-hidden>
                  {[...new Set(entries.map((entry) => entry.kind))].map((kind) => (
                    <i key={kind} data-kind={kind} />
                  ))}
                </span>
              )}
            </button>

            {entries.map((span) => (
              <div key={span.id}>{span.entry}</div>
            ))}
          </section>
        ))}
      </div>
      <div className="msw-agenda" ref={agendaRef}>
        <strong>
          {new Intl.DateTimeFormat('ko-KR', {
            month: 'long',
            day: 'numeric',
            weekday: 'long',
            timeZone: 'UTC',
          }).format(new Date(selected))}
        </strong>
        {agenda.length ? (
          agenda.map((span) => (
            <div className="msw-agenda-line" key={span.id}>
              {span.agenda}
            </div>
          ))
        ) : (
          <EmptyState icon={CalendarDays} title={empty} />
        )}
      </div>
    </>
  )
}
