import type { Schema } from '@mingle/contracts'
import { Badge, Button, Input, Modal, Notice, Select, Textarea, UpdateInfo } from '@mingle/ui'
import { type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { CalendarDays, ChevronDown, ChevronUp, MessageSquareText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { alertFor, Loading, read, stamp, submitted, useAction, useCommand, useDiscardGuard } from './controls'
import { useEditConflict } from './edit-conflict'
import { type EditPart, each } from './edit-merge'
import { useFieldErrors } from './field-errors'
import { endAfter, keepLength } from './field-rules'
import { PeopleField } from './people-picker'
import {
  canEdit,
  type Directory,
  dayLabel,
  instant,
  type Message,
  memberLabel,
  type Project,
  type Schedule,
  type Task,
  updateInfo,
  useRows,
  wallClock,
} from './workspace-data'

type EditorProps = { directory: Directory; close: () => void }
type TaskProps = EditorProps & {
  revision: number
  sourceRevision: number
  initialTeam: string
  dueOn?: string
  projectId?: string
  assigneeId?: string
  task?: Task
  initialStatus?: TaskStatus
  sourceId?: string
  /** First line of the chat message this task starts from. */
  sourceLine?: string
  openSource: (id: string, seq: number) => void
  saved: (task: Task) => void
}
const taskParts = [
  ...each<Task>('title', 'description', 'status', 'assigneeId', 'projectId'),
  { keys: ['startOn', 'dueOn'] } satisfies EditPart<Task>,
]
const eventParts = [...each<Schedule>('title'), { keys: ['startsAt', 'endsAt'] } satisfies EditPart<Schedule>]
const states = Object.keys(taskLabels) as TaskStatus[]

export function TaskEditor({
  directory,
  revision,
  sourceRevision,
  initialTeam,
  dueOn,
  projectId,
  assigneeId,
  task,
  initialStatus,
  sourceId,
  sourceLine,
  openSource,
  close,
  saved,
}: TaskProps) {
  const { myTeams, client, session } = directory
  const [teamId, setTeamId] = useState(task?.teamId ?? initialTeam)
  const destination = myTeams.find((team) => team.id === teamId)
  const people = directory.members.filter((person) => person.teamIds.includes(teamId))
  const audience = destination && `${destination.name} 구성원 ${people.length}명에게 공개`
  const projects = useRows<Project>(client, destination ? `/teams/${teamId}/projects` : '', revision)
  const [project, selectProject] = useState(task?.projectId ?? projectId ?? '')
  const [kept, keepProject] = useState(task?.projectId)
  // Controlled, so a member list that changes meanwhile never leaves the browser on the first choice.
  const [assignee, assign] = useState(task ? (task.assigneeId ?? '') : (assigneeId ?? ''))
  const reassignmentBlocked =
    !!project &&
    project !== kept &&
    !!projects.rows &&
    !projects.rows.some((p) => p.id === project && !p.archived)
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const [start, setStart] = useState(task?.startOn ?? '')
  const [due, setDue] = useState(task ? (task.dueOn ?? '') : (dueOn ?? ''))
  const [titled, setTitled] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const conflict = useEditConflict(task, {
    parts: taskParts,
    reload: () => client.request<Task>(`/tasks/${task?.id}`),
    editable: (latest) => canEdit(directory, latest),
    adopt: (values) => {
      selectProject(values.projectId ?? '')
      keepProject(values.projectId)
      assign(values.assigneeId ?? '')
      setStart(values.startOn ?? '')
      setDue(values.dueOn ?? '')
    },
  })
  const { values } = conflict
  const editable = !!destination && (!conflict.current || canEdit(directory, conflict.current))
  const [hidden, hide] = useState(false)
  const sourced = !!task?.sourceMessageId && session.menus.includes('chat') && !hidden
  const fields = useFieldErrors<'title' | 'project' | 'due'>('msw-task')
  // Creating shows only what most tasks need. Values filled in from the board start in view.
  const [detailed, setDetailed] = useState(!!projectId || (!!initialStatus && initialStatus !== 'todo'))
  // A folded field never holds the reason for a problem, and stays open once that is solved.
  const troubled = !!projects.error || fields.has('project') || (fields.has('due') && !!start)
  if (troubled && !detailed) setDetailed(true)
  // A message may disappear while its task is being edited. Keep the
  // user's draft but remove the link immediately when access is revoked.
  useEffect(() => {
    if (!task?.sourceMessageId || !session.menus.includes('chat')) return
    const controller = new AbortController()
    const { signal } = controller
    void client
      .request<Task>(`/tasks/${task.id}`, { signal })
      .then((fresh) => {
        if (!signal.aborted) hide(!fresh.sourceMessageId)
      })
      .catch(() => {
        if (!signal.aborted) hide(true)
      })
    return () => controller.abort()
  }, [client, task?.sourceMessageId, task?.id, session.menus, revision, sourceRevision])
  function submit(form: FormData) {
    if (!editable || !projects.rows) return
    const valid = fields.check({
      title: !read(form, 'title') && '업무 제목을 입력해 주세요.',
      project: reassignmentBlocked && '선택한 프로젝트가 보관됐어요. 프로젝트를 다시 선택해 주세요.',
      due: !!start && !due && '시작일을 정했다면 마감일도 선택해 주세요.',
    })
    if (!valid) return
    void action.run(async () => {
      const attributes: Schema['TaskCreate'] = {
        title: read(form, 'title'),
        description: read(form, 'description'),
        projectId: project || null,
        assigneeId: assignee || null,
        startOn: start || null,
        dueOn: due || null,
      }
      const status = read(form, 'status') as TaskStatus
      if (task) {
        const path = `/tasks/${task.id}`
        const result = await conflict.save({ ...task, ...attributes, status }, (body, etag) =>
          client.request<Task>(path, { method: 'PATCH', body, etag, key: command(path, body, etag) }),
        )
        if (result === 'unchanged') close()
        else if (result === 'stopped') guard.reset()
        else saved(result.item)
        return
      }
      const path = `/teams/${teamId}/tasks`
      const body = sourceId
        ? { ...attributes, status, sourceMessageId: sourceId, confirmedTeamId: teamId }
        : { ...attributes, status }
      saved(await client.request<Task>(path, { method: 'POST', body, key: command(path, body) }))
    })
  }
  function goToMessage() {
    void action.run(async () => {
      if (!task) return
      try {
        const source = await client.request<Message>(`/tasks/${task.id}/source`)
        if (source.deleted) hide(true)
        else openSource(source.roomId, source.seq)
      } catch (e) {
        if (e instanceof ApiError && [403, 404].includes(e.status)) hide(true)
        else throw e
      }
    })
  }
  const titleField = (
    <label htmlFor="msw-title">
      업무 제목
      <Input
        ref={titleInput}
        id="msw-title"
        name="title"
        defaultValue={values?.title}
        onChange={(e) => setTitled(!!e.target.value.trim())}
        {...fields.field('title')}
      />
      {fields.message('title')}
    </label>
  )
  const statusField = (
    <label htmlFor="msw-status">
      상태
      <Select id="msw-status" name="status" defaultValue={values?.status ?? initialStatus ?? 'todo'}>
        {states.map((key) => (
          <option key={key} value={key}>
            {taskLabels[key]}
          </option>
        ))}
      </Select>
    </label>
  )
  const assigneeField = (
    <PeopleField
      label="담당자"
      name="담당자"
      none="미지정"
      directory={{ ...directory, people: directory.members }}
      candidates={people}
      value={assignee ? [assignee] : []}
      onChange={([id = '']) => assign(id)}
    />
  )
  const projectField = !projects.rows ? (
    <Loading {...projects} />
  ) : (
    <label htmlFor="msw-project">
      프로젝트
      <Select
        id="msw-project"
        name="project"
        value={project}
        onChange={(e) => selectProject(e.target.value)}
        {...fields.field('project')}
      >
        <option value="">미지정</option>
        {projects.rows
          .filter((p) => !p.archived || p.id === task?.projectId || p.id === project)
          .map((project) => (
            <option key={project.id} value={project.id}>
              {project.archived ? `보관 · ${project.name}` : project.name}
            </option>
          ))}
      </Select>
      {fields.message('project')}
    </label>
  )
  const startField = (
    <label htmlFor="msw-start">
      시작일
      <Input
        type="date"
        id="msw-start"
        value={start}
        onChange={(e) => {
          const next = e.target.value
          setStart(next)
          // The due date can never be earlier, so it follows only when it would be.
          if (next && due < next) setDue(next)
          fields.clear('due')
        }}
      />
    </label>
  )
  const dueField = (
    <label htmlFor="msw-due">
      마감일
      <Input
        type="date"
        id="msw-due"
        name="due"
        value={due}
        onChange={(e) => setDue(e.target.value)}
        {...fields.field('due', {
          late: (value) => !!start && value < start && '마감일은 시작일과 같거나 늦은 날짜로 선택해 주세요.',
        })}
      />
      {fields.message('due')}
    </label>
  )
  const descriptionField = (
    <label htmlFor="msw-description">
      {task ? '설명 (선택)' : '설명'}
      <Textarea name="description" id="msw-description" rows={3} defaultValue={values?.description} />
    </label>
  )
  return (
    <Modal
      title={task ? '업무 상세' : '새 업무'}
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form
        className="msw-form msw-task-form"
        onChangeCapture={guard.markEdited}
        noValidate
        onSubmit={submitted(submit)}
      >
        {task && (audience || sourced) && (
          <div className="msw-between">
            <span>{audience}</span>
            {sourced && (
              <Button
                variant="secondary"
                size="sm"
                disabled={action.busy}
                onClick={() => guard.request(goToMessage)}
              >
                <MessageSquareText size={16} />
                원문 열기
              </Button>
            )}
          </div>
        )}
        {!editable && <Badge tone="neutral">읽기 전용</Badge>}
        <fieldset key={conflict.base?.etag} className="msw-fields" disabled={!editable || action.busy}>
          {task ? (
            <>
              {titleField}
              {descriptionField}
              <div className="msw-pair">
                {statusField}
                {assigneeField}
              </div>
              {projectField}
              <div className="msw-pair">
                {startField}
                {dueField}
              </div>
            </>
          ) : (
            <>
              {titleField}
              {sourceLine && !titled && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="msw-first-line"
                  onClick={() => {
                    if (!titleInput.current) return
                    titleInput.current.value = sourceLine
                    titleInput.current.focus()
                    setTitled(true)
                    fields.clear('title')
                    guard.markEdited()
                  }}
                >
                  <span>메시지 첫 줄 사용 · {sourceLine}</span>
                </Button>
              )}
              <div className="msw-pair">
                {assigneeField}
                {dueField}
              </div>
              {sourceId && !(destination && myTeams.length === 1) && (
                <label htmlFor="msw-target">
                  공개할 팀
                  <Select
                    id="msw-target"
                    value={teamId}
                    onChange={(e) => {
                      selectProject('')
                      assign('')
                      fields.clear('project')
                      setTeamId(e.target.value)
                    }}
                  >
                    {myTeams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              {audience && <small>{audience}</small>}
              <Button
                variant="ghost"
                className="msw-more-fields"
                aria-expanded={detailed}
                aria-controls="msw-task-more"
                onClick={() => setDetailed(!detailed)}
              >
                {detailed ? <ChevronUp size={17} aria-hidden /> : <ChevronDown size={17} aria-hidden />}
                상세 설정
              </Button>
              {/* Stays in the form while folded, so what was typed is kept and saved. */}
              <div id="msw-task-more" className="msw-fields" hidden={!detailed}>
                {descriptionField}
                {projectField}
                <div className="msw-pair">
                  {statusField}
                  {startField}
                </div>
              </div>
            </>
          )}
        </fieldset>
        {alertFor(action.error)}
        {conflict.current && (
          <UpdateInfo {...updateInfo(directory, conflict.current)} timeZone={session.timeZone} />
        )}
        {editable && (
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
              취소
            </Button>
            <Button type="submit" loading={action.busy} disabled={!projects.rows}>
              {task ? '저장' : sourceId ? '팀에 공유' : '만들기'}
            </Button>
          </div>
        )}
      </form>
    </Modal>
  )
}

export function EventEditor({
  directory,
  teamId,
  day,
  event: latest,
  saved,
  close,
}: EditorProps & {
  teamId: string
  day: string
  /** Followed while it is only read. Editing starts from the version shown then and keeps to it. */
  event?: Schedule
  saved: (event: Schedule) => void
}) {
  const { client } = directory
  const [confirming, confirmCancel] = useState(false)
  const [editing, edit] = useState(!latest)
  const [editedFrom, startFrom] = useState(latest)
  const event = editing ? editedFrom : latest
  const teamName = directory.teams.find((team) => team.id === teamId)?.name
  const canSave = (item: Schedule) => !item.cancelledAt && canEdit(directory, item)
  const conflict = useEditConflict(event, {
    parts: eventParts,
    reload: () => client.request<Schedule>(`/events/${event?.id}`),
    editable: canSave,
  })
  const { current, values } = editing ? conflict : { current: latest, values: latest }
  const zone = values?.timeZone ?? directory.session.timeZone
  const editable = !current || canSave(current)
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'title' | 'start' | 'end'>('msw-event')
  const endInput = useRef<HTMLInputElement>(null)
  function cancel() {
    if (!event || !editable) return
    void action.run(async () => {
      const path = `/events/${event.id}/cancel`
      try {
        const result = await conflict.act((etag) =>
          client.request<Schedule>(path, { method: 'POST', etag, key: command(path, null, etag) }),
        )
        if (result) saved(result.item)
        else guard.reset()
      } finally {
        confirmCancel(false)
      }
    })
  }
  const start = values ? wallClock(values.startsAt, zone) : `${day}T09:00`
  const end = values ? wallClock(values.endsAt, zone) : `${day}T10:00`
  function submit(form: FormData) {
    if (!editable) return
    const title = read(form, 'title')
    const startsAt =
      values && read(form, 'start') === start ? values.startsAt : instant(read(form, 'start'), zone)
    const endsAt = values && read(form, 'end') === end ? values.endsAt : instant(read(form, 'end'), zone)
    const valid = fields.check({
      title: !title && '일정 제목을 입력해 주세요.',
      start: !startsAt && '시작 시간을 선택해 주세요.',
      end: !endsAt && '종료 시간을 선택해 주세요.',
    })
    if (!valid || !startsAt || !endsAt) return
    void action.run(async () => {
      const attributes: Schema['EventInput'] = { title, startsAt, endsAt, timeZone: zone }
      if (event) {
        const path = `/events/${event.id}`
        const result = await conflict.save({ ...event, ...attributes }, (body, etag) =>
          client.request<Schedule>(path, { method: 'PATCH', body, etag, key: command(path, body, etag) }),
        )
        if (result === 'unchanged') close()
        else if (result === 'stopped') guard.reset()
        else saved(result.item)
        return
      }
      const path = `/teams/${teamId}/events`
      saved(
        await client.request<Schedule>(path, {
          method: 'POST',
          body: attributes,
          key: command(path, attributes),
        }),
      )
    })
  }
  return (
    <Modal
      title={event ? '일정 상세' : '새 일정'}
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      {confirming && current && (
        <Modal
          open
          title="일정을 취소할까요?"
          description="저장하지 않은 수정 내용은 사라지고 팀원에게 취소 알림을 보내요. 취소 이력은 캘린더에서 볼 수 있어요."
          onOpenChange={() => {
            if (!action.busy) confirmCancel(false)
          }}
        >
          <div className="msw-form">
            <strong>{current.title}</strong>
            <p>
              {stamp(current.startsAt, zone)} ~ {stamp(current.endsAt, zone)}
            </p>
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
        className="msw-form"
        onChangeCapture={guard.markEdited}
        noValidate
        onSubmit={submitted((values) => {
          if (editing) submit(values)
        })}
      >
        <div className="msw-event-summary">
          <CalendarDays size={17} />
          {teamName}
        </div>
        {current?.cancelledAt && current.cancelledBy ? (
          <Notice tone="warning">
            취소된 일정 · {memberLabel(directory, current.cancelledBy)} · {stamp(current.cancelledAt, zone)}
          </Notice>
        ) : (
          !editable && <Badge tone="neutral">읽기 전용</Badge>
        )}
        {!editing && event ? (
          <>
            <Textarea
              rows={1}
              className="msw-event-name"
              aria-label="일정 제목"
              value={event.title}
              readOnly
            />
            <div className="msw-event-info">
              <p>
                <span>날짜</span>
                <b>
                  {new Intl.DateTimeFormat('ko-KR', { timeZone: zone, dateStyle: 'full' }).format(
                    new Date(event.startsAt),
                  )}
                </b>
              </p>
              <p>
                <span>시간</span>
                <b>
                  {start.slice(11)} ~ {start.slice(0, 10) !== end.slice(0, 10) && `${dayLabel(end)} `}
                  {end.slice(11)}
                </b>
              </p>
              <p>
                <span>소속 팀</span>
                <b>{teamName}</b>
              </p>
            </div>
            <UpdateInfo {...updateInfo(directory, current ?? event)} timeZone={zone} />
            <div className="mx-actions">
              <Button variant="secondary" type="button" aria-label="일정 상세 닫기" onClick={close}>
                닫기
              </Button>
              {editable && (
                <Button
                  type="button"
                  onClick={() => {
                    startFrom(event)
                    conflict.restart(event)
                    edit(true)
                  }}
                >
                  일정 수정
                </Button>
              )}
            </div>
          </>
        ) : (
          <>
            <fieldset key={conflict.base?.etag} className="msw-fields" disabled={!editable || action.busy}>
              <label htmlFor="msw-event-title">
                일정 제목
                <Input
                  id="msw-event-title"
                  name="title"
                  defaultValue={values?.title}
                  {...fields.field('title')}
                />
                {fields.message('title')}
              </label>
              <label htmlFor="msw-event-start">
                시작
                <Input
                  type="datetime-local"
                  id="msw-event-start"
                  name="start"
                  defaultValue={start}
                  onChange={(e) => {
                    if (keepLength(e.currentTarget, endInput.current)) fields.clear('end')
                  }}
                  {...fields.field('start')}
                />
                {fields.message('start')}
              </label>
              <label htmlFor="msw-event-end">
                종료
                <Input
                  ref={endInput}
                  type="datetime-local"
                  id="msw-event-end"
                  name="end"
                  defaultValue={end}
                  {...fields.field('end', endAfter('start', '종료 시간은 시작 시간보다 늦게 선택해 주세요.'))}
                />
                {fields.message('end')}
              </label>
            </fieldset>
            {alertFor(action.error)}
            {editable && (
              <>
                {event && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={action.busy}
                    onClick={() => confirmCancel(true)}
                  >
                    일정 취소
                  </Button>
                )}
                <div className="mx-actions">
                  <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
                    취소
                  </Button>
                  <Button type="submit" loading={action.busy}>
                    {event ? '저장' : '등록'}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </form>
    </Modal>
  )
}
