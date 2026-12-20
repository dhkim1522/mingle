import type { Schema } from '@mingle/contracts'
import { Badge, Button, Input, Modal, Notice, Select, Textarea } from '@mingle/ui'
import { type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { CalendarDays, MessageSquareText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError } from './api'
import { alertFor, Loading, read, stamp, submitted, useAction, useCommand, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'
import {
  canEdit,
  type Directory,
  instant,
  type Message,
  memberLabel,
  type Project,
  type Schedule,
  type Task,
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
  openSource: (id: string, seq: number) => void
  saved: (task: Task) => void
}
const states = Object.keys(taskLabels) as TaskStatus[]

function changed(input: Record<string, unknown>, original: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(input).filter(([field, value]) => {
      const before = original[field] ?? (field === 'description' ? '' : null)
      return value !== before
    }),
  )
}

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
  openSource,
  close,
  saved,
}: TaskProps) {
  const { myTeams, client, session } = directory
  const [teamId, setTeamId] = useState(task?.teamId ?? initialTeam)
  const destination = myTeams.find((team) => team.id === teamId)
  const people = directory.members.filter((person) => person.teamIds.includes(teamId))
  const projects = useRows<Project>(client, destination ? `/teams/${teamId}/projects` : '', revision)
  const [project, selectProject] = useState(task?.projectId ?? projectId ?? '')
  const reassignmentBlocked =
    !!project &&
    project !== task?.projectId &&
    !!projects.rows &&
    !projects.rows.some((p) => p.id === project && !p.archived)
  const [latest, setLatest] = useState<Task>()
  const editable = !!destination && (!task || canEdit(directory, latest ?? task))
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const [start, setStart] = useState(task?.startOn ?? '')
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
    const due = read(form, 'due')
    const valid = fields.check({
      title: !read(form, 'title') && '업무 제목을 입력해 주세요.',
      project: reassignmentBlocked && '선택한 프로젝트가 보관됐어요. 프로젝트를 다시 선택해 주세요.',
      due:
        !!start &&
        (!due
          ? '시작일을 정했다면 마감일도 선택해 주세요.'
          : due < start && '마감일은 시작일과 같거나 늦은 날짜로 선택해 주세요.'),
    })
    if (!valid) return
    void action.run(async () => {
      const attributes: Schema['TaskCreate'] = {
        title: read(form, 'title'),
        description: read(form, 'description'),
        projectId: project || null,
        assigneeId: read(form, 'assignee') || null,
        startOn: start || null,
        dueOn: due || null,
      }
      const path = task ? `/tasks/${task.id}` : `/teams/${teamId}/tasks`
      const body = task
        ? changed({ ...attributes, status: read(form, 'status') }, task)
        : sourceId
          ? {
              ...attributes,
              status: read(form, 'status'),
              sourceMessageId: sourceId,
              confirmedTeamId: teamId,
            }
          : { ...attributes, status: read(form, 'status') }
      if (!Object.keys(body).length) {
        close()
        return
      }
      const etag = latest?.etag ?? task?.etag
      try {
        saved(
          await client.request<Task>(path, {
            method: task ? 'PATCH' : 'POST',
            body,
            etag,
            key: command(path, body, etag),
          }),
        )
      } catch (e) {
        if (task && e instanceof ApiError && e.status === 412) setLatest(await client.request<Task>(path))
        else throw e
      }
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
      title={task ? '업무 상세' : sourceId ? '대화에서 업무 만들기' : '새 업무'}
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
        {task && (
          <div className="msw-between">
            <span>
              {destination && destination.name + ' · '}작성자 {memberLabel(directory, task.createdBy)}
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
        <fieldset className="msw-fields" disabled={!editable || action.busy}>
          {sourceId && (
            <label htmlFor="msw-target">
              공개할 팀
              <Select
                id="msw-target"
                value={teamId}
                onChange={(e) => {
                  selectProject('')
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
          {destination && (
            <Notice tone="success">
              공개 대상 · {destination.name} 구성원 {people.length}명
              {sourceId && '에게 공개해요. 대화 원문과 첨부 파일은 복사하지 않아요.'}
            </Notice>
          )}
          <label htmlFor="msw-title">
            업무 제목
            <Input id="msw-title" name="title" defaultValue={task?.title} {...fields.field('title')} />
            {fields.message('title')}
          </label>
          <label htmlFor="msw-description">
            설명 (선택)
            <Textarea name="description" id="msw-description" rows={3} defaultValue={task?.description} />
          </label>
          <div className="msw-pair">
            <label htmlFor="msw-status">
              상태
              <Select id="msw-status" name="status" defaultValue={task?.status ?? initialStatus ?? 'todo'}>
                {states.map((key) => (
                  <option key={key} value={key}>
                    {taskLabels[key]}
                  </option>
                ))}
              </Select>
            </label>
            <label key={teamId} htmlFor="msw-assignee">
              담당자
              <Select id="msw-assignee" name="assignee" defaultValue={task?.assigneeId ?? assigneeId ?? ''}>
                <option value="">미지정</option>
                {task?.assigneeId && !people.some((p) => p.id === task.assigneeId) && (
                  <option value={task.assigneeId}>이전 구성원</option>
                )}
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.displayName}
                  </option>
                ))}
              </Select>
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
          )}
          <div className="msw-pair">
            <label htmlFor="msw-start">
              시작일
              <Input
                type="date"
                id="msw-start"
                value={start}
                onChange={(e) => {
                  setStart(e.target.value)
                  fields.clear('due')
                }}
              />
            </label>
            <label htmlFor="msw-due">
              마감일
              <Input
                type="date"
                id="msw-due"
                name="due"
                defaultValue={task?.dueOn ?? dueOn ?? ''}
                {...fields.field('due')}
              />
              {fields.message('due')}
            </label>
          </div>
        </fieldset>
        {latest && (
          <Notice tone="warning">
            <div className="msw-conflict">
              <b>다른 사람이 먼저 수정했어요</b>
              <p>현재 제목 · {latest.title}</p>
              <p>설명 · {latest.description || '없음'}</p>
              <p>
                {taskLabels[latest.status]} ·{' '}
                {latest.assigneeId ? memberLabel(directory, latest.assigneeId) : '담당자 미지정'} ·{' '}
                {projects.rows?.find((p) => p.id === latest.projectId)?.name || '프로젝트 미지정'}
              </p>
              <p>
                시작일 {latest.startOn || '미정'} · 마감일 {latest.dueOn || '미정'}
              </p>
              {editable && <p>다시 저장하면 내가 수정한 항목만 바뀝니다.</p>}
            </div>
          </Notice>
        )}
        {alertFor(action.error)}
        {editable && (
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
              취소
            </Button>
            <Button type="submit" loading={action.busy} disabled={!projects.rows}>
              {latest
                ? '확인 후 다시 저장'
                : task
                  ? '변경 저장'
                  : sourceId
                    ? '팀에 공유하고 만들기'
                    : '업무 만들기'}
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
  saved: (event: Schedule) => void
}) {
  const zone = event?.timeZone ?? directory.session.timeZone
  const [latest, setLatest] = useState<Schedule>()
  const [confirming, confirmCancel] = useState(false)
  const [editing, edit] = useState(!event)
  const teamName = directory.teams.find((team) => team.id === teamId)?.name
  const current = latest ?? event
  const editable = !current || (!current.cancelledAt && canEdit(directory, current))
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const fields = useFieldErrors<'title' | 'start' | 'end'>('msw-event')
  function cancel() {
    if (!event || !editable) return
    void action.run(async () => {
      const path = `/events/${event.id}/cancel`
      try {
        saved(
          await directory.client.request<Schedule>(path, {
            method: 'POST',
            etag: event.etag,
            key: command(path, null, event.etag),
          }),
        )
      } catch (error) {
        if (error instanceof ApiError && error.status === 412) {
          setLatest(await directory.client.request<Schedule>(`/events/${event.id}`))
        } else throw error
      } finally {
        confirmCancel(false)
      }
    })
  }
  const start = event ? wallClock(event.startsAt, zone) : `${day}T09:00`
  const end = event ? wallClock(event.endsAt, zone) : `${day}T10:00`
  function submit(form: FormData) {
    if (!editable) return
    const title = read(form, 'title')
    const startsAt =
      event && read(form, 'start') === start ? event.startsAt : instant(read(form, 'start'), zone)
    const endsAt = event && read(form, 'end') === end ? event.endsAt : instant(read(form, 'end'), zone)
    const valid = fields.check({
      title: !title && '일정 제목을 입력해 주세요.',
      start: !startsAt && '시작 시각을 선택해 주세요.',
      end: !endsAt
        ? '종료 시각을 선택해 주세요.'
        : !!startsAt &&
          Date.parse(startsAt) >= Date.parse(endsAt) &&
          '종료 시각은 시작 시각보다 늦게 선택해 주세요.',
    })
    if (!valid || !startsAt || !endsAt) return
    void action.run(async () => {
      const path = event ? `/events/${event.id}` : `/teams/${teamId}/events`
      const attributes: Schema['EventInput'] = { title, startsAt, endsAt, timeZone: zone }
      const body = event ? changed(attributes, event) : attributes
      if (!Object.keys(body).length) {
        close()
        return
      }
      const etag = latest?.etag ?? event?.etag
      try {
        saved(
          await directory.client.request<Schedule>(path, {
            method: event ? 'PATCH' : 'POST',
            body,
            etag,
            key: command(path, body, etag),
          }),
        )
      } catch (e) {
        if (event && e instanceof ApiError && e.status === 412)
          setLatest(await directory.client.request<Schedule>(path))
        else throw e
      }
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
      {confirming && event && (
        <Modal
          open
          title="일정을 취소할까요?"
          description="저장하지 않은 수정 내용은 사라지고 팀원에게 취소 알림을 보냅니다. 취소 이력은 캘린더에서 볼 수 있어요."
          onOpenChange={() => {
            if (!action.busy) confirmCancel(false)
          }}
        >
          <div className="msw-form">
            <strong>{event.title}</strong>
            <p>
              {stamp(event.startsAt, zone)} ~ {stamp(event.endsAt, zone)}
            </p>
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
        noValidate
        onSubmit={submitted((values) => {
          if (editing) submit(values)
        })}
      >
        <div className="msw-event-summary">
          <CalendarDays size={17} />
          {teamName} · {zone}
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
                  {start.slice(11)} ~{' '}
                  {start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end.replace('T', ' ')}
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
            <fieldset className="msw-fields" disabled={!editable || action.busy}>
              <label htmlFor="msw-event-title">
                일정 제목
                <Input
                  id="msw-event-title"
                  name="title"
                  defaultValue={event?.title}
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
                  onChange={() => fields.clear('end')}
                  {...fields.field('start')}
                />
                {fields.message('start')}
              </label>
              <label htmlFor="msw-event-end">
                종료
                <Input
                  type="datetime-local"
                  id="msw-event-end"
                  name="end"
                  defaultValue={end}
                  {...fields.field('end')}
                />
                {fields.message('end')}
              </label>
            </fieldset>
            {latest && (
              <Notice tone="warning">
                <div className="msw-conflict">
                  <b>다른 사람이 먼저 수정했어요</b>
                  <p>{latest.title}</p>
                  <p>
                    {stamp(latest.startsAt, zone)} ~ {stamp(latest.endsAt, zone)}
                  </p>
                  {editable && <p>다시 저장하면 내가 수정한 항목만 바뀝니다.</p>}
                </div>
              </Notice>
            )}
            {alertFor(action.error)}
            {editable && (
              <>
                <div className="mx-actions">
                  <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
                    취소
                  </Button>
                  <Button type="submit" loading={action.busy}>
                    {latest ? '확인 후 다시 저장' : event ? '변경 저장' : '일정 등록'}
                  </Button>
                </div>
                {event && !latest && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={action.busy}
                    onClick={() => confirmCancel(true)}
                  >
                    일정 취소
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </form>
    </Modal>
  )
}
