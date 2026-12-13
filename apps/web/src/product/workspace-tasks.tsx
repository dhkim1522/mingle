import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Input,
  Modal,
  SearchField,
  Select,
  Tabs,
  Toast,
} from '@mingle/ui'
import { ScheduleItem, TaskCard, type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { CalendarPlus, ChevronLeft, ChevronRight, FolderPlus, Plus } from 'lucide-react'
import { useState } from 'react'
import { alertFor, Loading, read, submitted, useAction } from './controls'
import {
  canEdit,
  type Directory,
  type Item,
  memberLabel,
  monthAt,
  monthGrid,
  type Project,
  type Schedule,
  type Task,
  type Team,
  useRows,
  wallClock,
} from './workspace-data'
import { EventEditor, TaskEditor, useCommand } from './workspace-editors'

export type WorkDestination = {
  teamId: string
  projectId?: string
  calendar?: boolean
  day?: string
  task?: Task
  event?: Schedule
}
type WorkProps = {
  initial?: WorkDestination
  teamId: string
  selectTeam: (id: string) => void
  directory: Directory
  revision: number
  refresh: (type: string) => void
  openSource: (room: string, seq: number) => void
}

export function TeamWork(props: WorkProps) {
  const { myTeams, session } = props.directory
  const { teamId: selected, selectTeam: choose } = props
  const team = myTeams.find((team) => team.id === selected) ?? myTeams[0]
  return (
    <>
      <aside className="msw-side msw-teams">
        <strong>{session.membership.tenantName}</strong>
        <h2>팀 업무</h2>
        {team && (
          <Select aria-label="업무 팀" value={team.id} onChange={(e) => choose(e.target.value)}>
            {myTeams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        )}
        {myTeams.map((t) => (
          <button key={t.id} type="button" aria-pressed={t === team} onClick={() => choose(t.id)}>
            <span>{t.name}</span>
            {session.leadTeamIds.includes(t.id) && <Badge tone="neutral">팀장</Badge>}
          </button>
        ))}
      </aside>
      {team ? (
        <TeamPanel {...props} key={team.id} team={team} />
      ) : (
        <main className="msw-main msw-intro">
          <EmptyState title="소속 팀이 없어요" description="고객사 관리자에게 팀 배정을 요청하세요." />
        </main>
      )}
    </>
  )
}

function TeamPanel({ directory, revision, team, refresh, openSource, initial }: WorkProps & { team: Team }) {
  const { client, session } = directory
  const start = initial?.teamId === team.id ? initial : undefined
  const [view, show] = useState(start?.calendar ? '캘린더' : '보드')
  const [project, filterProject] = useState(start?.projectId ?? '')
  const [query, search] = useState('')
  const [assignee, filterAssignee] = useState('')
  const [task, edit] = useState<Task | 'new' | undefined>(start?.task)
  const [event, schedule] = useState<Schedule | 'new' | undefined>(start?.event)
  const [creatingProject, create] = useState(false)
  const [toast, notify] = useState('')
  const today = wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  const [selected, move] = useState(start?.day ?? today)
  const first = monthAt(selected, 0)
  const { from, to, dates } = monthGrid(first)
  const params = new URLSearchParams()
  if (project) params.set('projectId', project)
  if (assignee) params.set('assigneeId', assignee)
  const base = `/teams/${team.id}`
  const projects = useRows<Project>(client, `${base}/projects`, revision)
  const board = view === '보드'
  const tasks = useRows<Task>(
    client,
    board ? `${base}/tasks${params.size ? `?${params}` : ''}` : '',
    revision,
  )
  params.set('from', from)
  params.set('to', to)
  const items = useRows<Item>(client, board ? '' : `${base}/calendar?${params}`, revision)
  const people = directory.members.filter((m) => m.teamIds.includes(team.id))
  const action = useAction()
  const command = useCommand()
  const term = query.trim().toLocaleLowerCase()
  const match = (task: Task) => [task.title, task.description].join(' ').toLocaleLowerCase().includes(term)
  const results = tasks.rows?.filter(match)
  const filtered = !!project || !!assignee || !!term
  function clear() {
    search('')
    filterProject('')
    filterAssignee('')
  }
  function changeStatus(item: Task, status: TaskStatus, beforeTaskId?: string | null) {
    if (action.busy || !canEdit(directory, item)) return
    void action.run(async () => {
      try {
        await client.request(`/tasks/${item.id}`, {
          method: 'PATCH',
          body: { status, beforeTaskId },
          etag: item.etag,
        })
      } finally {
        refresh('task.changed')
      }
    })
  }
  return (
    <main className="msw-main">
      <header className="msw-top">
        <h1>{team.name}</h1>
        <Tabs label="업무 보기" items={['보드', '캘린더']} active={view} onChange={show} />
        <div className="msw-row">
          {session.leadTeamIds.includes(team.id) && (
            <Button
              variant="ghost"
              onClick={() => {
                action.setError('')
                create(true)
              }}
            >
              <FolderPlus size={17} />새 프로젝트
            </Button>
          )}
          {!board && (
            <Button variant="secondary" onClick={() => schedule('new')}>
              <CalendarPlus size={17} />새 일정
            </Button>
          )}
          <Button onClick={() => edit('new')}>
            <Plus size={17} />새 업무
          </Button>
        </div>
      </header>
      <div className="msw-filters">
        <SearchField
          label="업무 제목 또는 설명 검색"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {projects.rows ? (
          <Select aria-label="프로젝트 필터" value={project} onChange={(e) => filterProject(e.target.value)}>
            <option value="">모든 프로젝트</option>
            {projects.rows.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
        ) : (
          <Loading {...projects} />
        )}
        <Select aria-label="담당자 필터" value={assignee} onChange={(e) => filterAssignee(e.target.value)}>
          <option value="">모든 담당자</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName}
            </option>
          ))}
        </Select>
        {filtered && (
          <Button size="sm" variant="ghost" onClick={clear}>
            필터 초기화
          </Button>
        )}
        {!board && <small>필터는 업무에만 적용돼요.</small>}
      </div>
      {!creatingProject && alertFor(action.error)}
      {board ? (
        <div className="msw-board msw-scroll">
          {!results ? (
            <Loading {...tasks} />
          ) : results.length === 0 ? (
            <EmptyState
              title={filtered ? '조건에 맞는 업무가 없어요' : '아직 등록된 업무가 없어요'}
              description={
                filtered ? '검색어를 바꾸거나 필터를 초기화하세요.' : '팀과 함께할 첫 업무를 만들어 보세요.'
              }
            >
              <Button onClick={() => (filtered ? clear() : edit('new'))}>
                {filtered ? '모든 업무 보기' : '첫 업무 만들기'}
              </Button>
            </EmptyState>
          ) : (
            (Object.keys(taskLabels) as TaskStatus[]).map((status) => {
              const group = results.filter((item) => item.status === status)
              return (
                <section
                  key={status}
                  aria-label={taskLabels[status]}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    const drag = tasks.rows?.find(
                      (t) => t.id === e.dataTransfer.getData('application/x-mingle-task'),
                    )
                    const marker = (e.target as HTMLElement).closest<HTMLElement>('[data-card]')?.dataset.card
                    if (drag && drag.id !== marker) changeStatus(drag, status, marker ?? null)
                  }}
                >
                  <h2>
                    {taskLabels[status]}{' '}
                    <Badge tone={status === 'done' ? 'success' : 'neutral'}>{group.length}</Badge>
                  </h2>
                  {group.map((item) => {
                    const editable = canEdit(directory, item) && !action.busy
                    return (
                      <div key={item.id} data-card={item.id}>
                        <TaskCard
                          title={item.title}
                          status={item.status}
                          dueDate={item.dueOn ?? undefined}
                          project={projects.rows?.find((p) => p.id === item.projectId)?.name}
                          assignee={item.assigneeId ? memberLabel(directory, item.assigneeId) : undefined}
                          onOpen={() => edit(item)}
                          onStatusChange={editable ? (next) => changeStatus(item, next) : undefined}
                          onDragStart={
                            editable
                              ? (e) => {
                                  e.dataTransfer.effectAllowed = 'move'
                                  e.dataTransfer.setData('application/x-mingle-task', item.id)
                                }
                              : undefined
                          }
                        />
                      </div>
                    )
                  })}
                </section>
              )
            })
          )}
        </div>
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
            <small>{session.timeZone} · 마감일 없는 업무는 보드에서 확인하세요.</small>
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
          projectId={project}
          assigneeId={assignee}
          dueOn={!board && task === 'new' ? selected : undefined}
          close={() => edit(undefined)}
          openSource={openSource}
          saved={(item) => {
            if ((assignee && assignee !== item.assigneeId) || (project && project !== item.projectId)) clear()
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
          description={`${team.name} 업무를 프로젝트별로 모아 보세요.`}
          open
          onOpenChange={() => {
            if (!action.busy) {
              create(false)
              action.setError('')
            }
          }}
        >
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
              <Input id="msw-project-name" required name="name" />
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
              aria-label={`${date.slice(0, 4)}년 ${Number(date.slice(5, 7))}월 ${Number(date.slice(8))} 일 · ${entries.length}건`}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => select(date)}
            >
              {Number(date.slice(8))}
              {!!entries.length && <span />}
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
          <p>이 날은 업무와 일정이 없어요.</p>
        )}
      </div>
    </div>
  )
}
