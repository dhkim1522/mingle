import type { Schema } from '@mingle/contracts'
import { Badge, Button, Input, Modal, Notice, Select, Textarea } from '@mingle/ui'
import { type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { CalendarDays, MessageSquareText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { alertFor, Loading, read, stamp, submitted, useAction, useCommand, useDiscardGuard } from './controls'
import { useEditConflict } from './edit-conflict'
import { type EditPart, part } from './edit-merge'
import { useFieldErrors } from './field-errors'
import { endAfter, keepLength } from './field-rules'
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
  useRows,
  wallClock,
  zoneLabel,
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
  /** `merged` says whose change was saved together with mine. */
  saved: (task: Task, merged?: string) => void
}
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
  const day = (value?: string | null) => (value ? dayLabel(value) : '미정')
  const parts: EditPart<Task>[] = [
    part('title', '업무 제목', (item) => item.title),
    part('description', '설명', (item) => item.description || '없음'),
    part('status', '상태', (item) => taskLabels[item.status]),
    part('assigneeId', '담당자', (item) =>
      item.assigneeId ? memberLabel(directory, item.assigneeId) : '미지정',
    ),
    part('projectId', '프로젝트', (item) =>
      item.projectId
        ? (projects.rows?.find((p) => p.id === item.projectId)?.name ?? '보관된 프로젝트')
        : '미지정',
    ),
    {
      keys: ['startOn', 'dueOn'],
      fields: [
        { id: 'startOn', label: '시작일', text: (item) => day(item.startOn) },
        { id: 'dueOn', label: '마감일', text: (item) => day(item.dueOn) },
      ],
    },
  ]
  const conflict = useEditConflict('msw-task', task, {
    parts,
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
  const fields = useFieldErrors<'title' | 'project' | 'due'>('msw-task')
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
        else if (result !== 'stopped') saved(result.item, result.merged)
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
        {conflict.notice}
        {task && (
          <div className="msw-between">
            <span>
              {destination && `${audience} · `}작성자 {memberLabel(directory, task.createdBy)}
            </span>
            {task.sourceMessageId && session.menus.includes('chat') && !hidden && (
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
          {destination && !task && (
            <small>
              {sourceId
                ? `${destination.name}에 공유 · 제목과 설명에 적은 내용만 ${destination.name}에 보여요.`
                : audience}
            </small>
          )}
          <label htmlFor="msw-title">
            업무 제목
            <Input
              ref={titleInput}
              id="msw-title"
              name="title"
              defaultValue={values?.title}
              onChange={(e) => setTitled(!!e.target.value.trim())}
              {...conflict.field('title', fields.field('title'))}
            />
            {fields.message('title')}
            {conflict.note('title')}
          </label>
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
              <span>메시지 첫 줄 넣기 · {sourceLine}</span>
            </Button>
          )}
          <label htmlFor="msw-description">
            설명 (선택)
            <Textarea
              name="description"
              id="msw-description"
              rows={3}
              defaultValue={values?.description}
              {...conflict.field('description')}
            />
            {conflict.note('description')}
          </label>
          <div className="msw-pair">
            <label htmlFor="msw-status">
              상태
              <Select
                id="msw-status"
                name="status"
                defaultValue={values?.status ?? initialStatus ?? 'todo'}
                {...conflict.field('status')}
              >
                {states.map((key) => (
                  <option key={key} value={key}>
                    {taskLabels[key]}
                  </option>
                ))}
              </Select>
              {conflict.note('status')}
            </label>
            <label htmlFor="msw-assignee">
              담당자
              <Select
                id="msw-assignee"
                name="assignee"
                value={assignee}
                onChange={(e) => assign(e.target.value)}
                {...conflict.field('assigneeId')}
              >
                <option value="">미지정</option>
                {assignee && !people.some((p) => p.id === assignee) && (
                  <option value={assignee}>이전 구성원</option>
                )}
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName}
                  </option>
                ))}
              </Select>
              {conflict.note('assigneeId')}
            </label>
          </div>
          {!projects.rows ? (
            <Loading {...projects} />
          ) : (
            <label htmlFor="msw-project">
              프로젝트
              <Select
                id="msw-project"
                name="project"
                value={project}
                onChange={(e) => selectProject(e.target.value)}
                {...conflict.field('projectId', fields.field('project'))}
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
              {conflict.note('projectId')}
            </label>
          )}
          <div className="msw-pair">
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
                {...conflict.field('startOn')}
              />
              {conflict.note('startOn')}
            </label>
            <label htmlFor="msw-due">
              마감일
              <Input
                type="date"
                id="msw-due"
                name="due"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                {...conflict.field(
                  'dueOn',
                  fields.field('due', {
                    late: (value) =>
                      !!start && value < start && '마감일은 시작일과 같거나 늦은 날짜로 선택해 주세요.',
                  }),
                )}
              />
              {fields.message('due')}
              {conflict.note('dueOn')}
            </label>
          </div>
        </fieldset>
        {alertFor(action.error)}
        {editable && (
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
              취소
            </Button>
            <Button type="submit" loading={action.busy} disabled={!projects.rows}>
              {conflict.active ? '다시 저장' : task ? '저장' : sourceId ? '팀에 공유' : '만들기'}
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
  event,
  saved,
  close,
}: EditorProps & {
  teamId: string
  day: string
  event?: Schedule
  saved: (event: Schedule, merged?: string) => void
}) {
  const { client } = directory
  const [confirming, confirmCancel] = useState(false)
  const [editing, edit] = useState(!event)
  const teamName = directory.teams.find((team) => team.id === teamId)?.name
  const canSave = (item: Schedule) => !item.cancelledAt && canEdit(directory, item)
  const moment = (iso: string) => {
    const local = wallClock(iso, zone)
    return `${dayLabel(local)} ${local.slice(11)}`
  }
  const conflict = useEditConflict('msw-event', event, {
    parts: [
      part<Schedule>('title', '일정 제목', (item) => item.title),
      {
        keys: ['startsAt', 'endsAt'],
        fields: [
          { id: 'startsAt', label: '시작 시간', text: (item) => moment(item.startsAt) },
          { id: 'endsAt', label: '종료 시간', text: (item) => moment(item.endsAt) },
        ],
      },
    ],
    reload: () => client.request<Schedule>(`/events/${event?.id}`),
    editable: canSave,
  })
  const { current, values } = conflict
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
        else if (result !== 'stopped') saved(result.item, result.merged)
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
        {conflict.notice}
        <div className="msw-event-summary">
          <CalendarDays size={17} />
          {teamName} · {zoneLabel(zone)}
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
            <div className="mx-actions">
              <Button variant="secondary" type="button" aria-label="일정 상세 닫기" onClick={close}>
                닫기
              </Button>
              {editable && (
                <Button type="button" onClick={() => edit(true)}>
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
                  {...conflict.field('title', fields.field('title'))}
                />
                {fields.message('title')}
                {conflict.note('title')}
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
                  {...conflict.field('startsAt', fields.field('start'))}
                />
                {fields.message('start')}
                {conflict.note('startsAt')}
              </label>
              <label htmlFor="msw-event-end">
                종료
                <Input
                  ref={endInput}
                  type="datetime-local"
                  id="msw-event-end"
                  name="end"
                  defaultValue={end}
                  {...conflict.field(
                    'endsAt',
                    fields.field('end', endAfter('start', '종료 시간은 시작 시간보다 늦게 선택해 주세요.')),
                  )}
                />
                {fields.message('end')}
                {conflict.note('endsAt')}
              </label>
            </fieldset>
            {alertFor(action.error)}
            {editable && (
              <>
                {event && !conflict.active && (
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
                    {conflict.active ? '다시 저장' : event ? '저장' : '등록'}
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
