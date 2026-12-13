import type { Schema } from '@mingle/contracts'
import { Badge, Button, Drawer, Input, Notice, Select, Textarea } from '@mingle/ui'
import { type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { MessageSquareText } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { alertFor, Loading, read, stamp, submitted, useAction, useDiscardGuard } from './controls'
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

// A lost response can be retried from the same form. A changed body,
// destination or version is a distinct user action.
export function useCommand() {
  const previous = useRef<{ signature: string; key: string }>(undefined)
  return (path: string, body: unknown, etag?: string) => {
    const signature = JSON.stringify([path, body, etag])
    if (previous.current?.signature !== signature) previous.current = { signature, key: crypto.randomUUID() }
    return previous.current.key
  }
}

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
  const [latest, setLatest] = useState<Task>()
  const editable = !!destination && (!task || canEdit(directory, latest ?? task))
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const [start, setStart] = useState(task?.startOn ?? '')
  const [hidden, hide] = useState(false)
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
  }, [client, task?.sourceMessageId, task?.id, session.menus, revision])
  function submit(form: FormData) {
    void action.run(async () => {
      if (!editable) return
      const attributes: Schema['TaskCreate'] = {
        title: read(form, 'title'),
        description: read(form, 'description'),
        projectId: read(form, 'project') || null,
        assigneeId: read(form, 'assignee') || null,
        startOn: start || null,
        dueOn: read(form, 'due') || null,
      }
      if (!attributes.title) {
        action.setError('업무 제목을 입력해 주세요.')
        return
      }
      const path = task ? `/tasks/${task.id}` : `/teams/${teamId}/tasks`
      const body = task
        ? changed({ ...attributes, status: read(form, 'status') }, task)
        : sourceId
          ? { ...attributes, sourceMessageId: sourceId, confirmedTeamId: teamId }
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
    <Drawer
      title={task ? '업무 상세' : sourceId ? '업무 만들기' : '새 업무'}
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="msw-form" onChangeCapture={guard.markEdited} onSubmit={submitted(submit)}>
        {task && (
          <div className="msw-between">
            <span>작성자 · {memberLabel(directory, task.createdBy)}</span>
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
        {sourceId && <Notice>원문과 첨부는 복사되지 않아요. 팀에 공유할 내용만 직접 작성해 주세요.</Notice>}
        {!editable && <Badge tone="neutral">읽기 전용</Badge>}
        <fieldset className="msw-fields" disabled={!editable || action.busy}>
          <label htmlFor="msw-title">
            업무 제목
            <Input
              id="msw-title"
              required
              name="title"
              defaultValue={task?.title}
              placeholder="예) 신청 완료 메일 제목 수정"
            />
          </label>
          <label htmlFor="msw-description">
            설명
            <Textarea
              name="description"
              id="msw-description"
              rows={3}
              defaultValue={task?.description}
              placeholder="참고 링크나 완료 기준 (선택)"
            />
          </label>
          {!sourceId && (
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
          )}
          <label htmlFor="msw-target">
            공개할 팀
            <Select
              disabled={!sourceId}
              id="msw-target"
              required
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
            >
              {myTeams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </label>
          <div className="msw-pair" key={teamId}>
            <label htmlFor="msw-assignee">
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
            {!projects.rows ? (
              <Loading {...projects} />
            ) : (
              <label htmlFor="msw-project">
                프로젝트
                <Select id="msw-project" name="project" defaultValue={task?.projectId ?? projectId ?? ''}>
                  <option value="">미지정</option>
                  {projects.rows.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
          <div className="msw-pair">
            <label htmlFor="msw-start">
              시작일
              <Input type="date" id="msw-start" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label htmlFor="msw-due">
              마감일
              <Input
                type="date"
                id="msw-due"
                name="due"
                required={!!start}
                min={start}
                defaultValue={task?.dueOn ?? dueOn ?? ''}
              />
            </label>
          </div>
        </fieldset>
        {!task && destination && (
          <Notice tone="neutral">
            {destination.name} 구성원 {people.length}명에게 공개돼요.
          </Notice>
        )}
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
          <Button type="submit" loading={action.busy} disabled={!projects.rows}>
            {latest
              ? '확인 후 다시 저장'
              : task
                ? '변경 저장'
                : sourceId
                  ? '팀에 공유하고 만들기'
                  : '업무 만들기'}
          </Button>
        )}
      </form>
    </Drawer>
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
  const editable = !event || canEdit(directory, latest ?? event)
  const command = useCommand()
  const guard = useDiscardGuard()
  const action = useAction()
  const start = event ? wallClock(event.startsAt, zone) : `${day}T09:00`
  const end = event ? wallClock(event.endsAt, zone) : `${day}T10:00`
  function submit(form: FormData) {
    void action.run(async () => {
      if (!editable) return
      const title = read(form, 'title')
      const startsAt =
        event && read(form, 'start') === start ? event.startsAt : instant(read(form, 'start'), zone)
      const endsAt = event && read(form, 'end') === end ? event.endsAt : instant(read(form, 'end'), zone)
      if (!title) {
        action.setError('일정 제목을 입력해 주세요.')
        return
      }
      if (!startsAt || !endsAt || Date.parse(startsAt) >= Date.parse(endsAt)) {
        action.setError('종료 시각은 시작 시각보다 늦어야 합니다.')
        return
      }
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
    <Drawer
      title={event ? '일정 상세' : '새 일정'}
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="msw-form" onChangeCapture={guard.markEdited} onSubmit={submitted(submit)}>
        <p>
          {directory.teams.find((team) => team.id === teamId)?.name} · {zone}
        </p>
        {!editable && <Badge tone="neutral">읽기 전용</Badge>}
        <fieldset className="msw-fields" disabled={!editable || action.busy}>
          <label htmlFor="msw-event-title">
            일정 제목
            <Input id="msw-event-title" required name="title" defaultValue={event?.title} />
          </label>
          <label htmlFor="msw-event-start">
            시작
            <Input type="datetime-local" id="msw-event-start" required name="start" defaultValue={start} />
          </label>
          <label htmlFor="msw-event-end">
            종료
            <Input type="datetime-local" id="msw-event-end" required name="end" defaultValue={end} />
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
              <p>다시 저장하면 내가 수정한 항목만 바뀝니다.</p>
            </div>
          </Notice>
        )}
        {alertFor(action.error)}
        {editable && (
          <Button type="submit" loading={action.busy}>
            {latest ? '확인 후 다시 저장' : event ? '변경 저장' : '일정 등록'}
          </Button>
        )}
      </form>
    </Drawer>
  )
}
