import { Button, IconButton } from '@mingle/ui'
import { TaskCard, type TaskStatus, taskLabels } from '@mingle/ui/patterns/work'
import { CircleCheck, CircleDashed, CircleDot, GripVertical, Plus, X } from 'lucide-react'
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import { StatusBadge } from './controls'
import { MemberAvatar } from './photos'
import { useBoardDrag } from './board-drag'
import { columns, type Target, type useBoardMoves } from './board-moves'
import { daysBetween } from './home-day'
import { canEdit, type Directory, memberLabel, type Project, type Task } from './workspace-data'
import { statusTile } from './status-tones'

type BoardProps = {
  directory: Directory
  /** The company's date, for tasks past their due date. */
  today: string
  projects: Project[]
  results: Task[]
  changes: ReturnType<typeof useBoardMoves>
  create: (status: TaskStatus) => void
  edit: (item: Task) => void
  /** Set when tasks finished too long ago for the board are left out. */
  older?: () => void
}
const stages = { todo: CircleDashed, doing: CircleDot, done: CircleCheck }

export function TaskBoard({ directory, today, projects, results, changes, create, edit, older }: BoardProps) {
  const groups = columns.map((status) => results.filter((item) => item.status === status))
  const focus = useRef<{ id: string; select: boolean }>(undefined)
  function move(item: Task, target: Target, select = false) {
    if (item.status === target.status) {
      const group = groups[columns.indexOf(item.status)]
      const i = group.findIndex((t) => t.id === item.id)
      if (i < 0 || (group[i + 1]?.id ?? null) === target.beforeTaskId) return
    }
    focus.current = { id: item.id, select }
    changes.move(item, target)
  }
  const { board, drag, start } = useBoardDrag(move)
  const [requested, requestEdit] = useState<string>()
  // A card's optimistic status has the old ETag until its last move is saved.
  // Only defer the detail view for that card. Keep the rest of the board usable.
  useLayoutEffect(() => {
    if (!requested) return
    const item = results.find((t) => t.id === requested)
    if (item && changes.pending.has(requested)) return
    requestEdit(undefined)
    if (item && !changes.problem && !document.querySelector('[role="dialog"]')) edit(item)
  }, [requested, results, changes.pending, changes.problem, edit])
  useLayoutEffect(() => {
    const next = focus.current
    if (!next) return
    focus.current = undefined
    const card = board.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(next.id)}"]`)
    // iPhone takes a focused list for an open one and spends the next touch on closing it.
    if (!next.select || !matchMedia('(pointer: coarse)').matches)
      card
        ?.querySelector<HTMLElement>(next.select ? '.mg-task-status select' : '.mg-task-title')
        ?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
  function keyboard(e: KeyboardEvent, item: Task, index: number, group: Task[]) {
    if (!e.altKey || !(e.target as Element).closest('.mg-task-title')) return
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    const col = columns.indexOf(item.status)
    const target = columns[col + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)]
    if (target && target !== item.status) move(item, { status: target, beforeTaskId: null })
    else if (e.key === 'ArrowUp' && index > 0)
      move(item, { status: item.status, beforeTaskId: group[index - 1].id })
    else if (e.key === 'ArrowDown' && index < group.length - 1)
      move(item, { status: item.status, beforeTaskId: group[index + 2]?.id ?? null })
  }
  return (
    <>
      <span className="msw-sr" role="status">
        {changes.announcement}
      </span>
      {changes.problem && (
        <div role="alert" className="msw-move-error">
          {changes.problem}
          <IconButton label="오류 닫기" onClick={() => changes.report('')}>
            <X size={16} />
          </IconButton>
        </div>
      )}
      <div className="msw-board msw-scroll" ref={board} data-dragging={!!drag || undefined}>
        {columns.map((status, col) => {
          const group = groups[col]
          const name = taskLabels[status]
          const Icon = stages[status]
          const tone = statusTile(name)
          const destination = drag?.target?.status === status
          return (
            <section
              key={status}
              data-column={status}
              data-tone={tone}
              aria-label={name}
              data-over={destination || undefined}
            >
              <div className="msw-column-heading">
                <h2>
                  <Icon size={18} />
                  {name}
                  <StatusBadge name={name}>{group.length}</StatusBadge>
                </h2>
                <IconButton label={name + '에 업무 추가'} onClick={() => create(status)}>
                  <Plus size={18} />
                </IconButton>
              </div>
              {group.map((item, index) => {
                const editable = canEdit(directory, item)
                const project = projects.findIndex((p) => p.id === item.projectId)
                return (
                  <fieldset
                    aria-label={item.title}
                    key={item.id}
                    data-card={item.id}
                    data-moving={drag?.source === item.id || undefined}
                    data-before={drag?.target?.beforeTaskId === item.id || undefined}
                    data-editable={editable || undefined}
                    aria-busy={changes.pending.has(item.id) || undefined}
                    onPointerDown={editable ? (e) => start(e, item) : undefined}
                    onKeyDown={editable ? (e) => keyboard(e, item, index, group) : undefined}
                  >
                    {editable && (
                      <span data-grip="" aria-hidden>
                        <GripVertical size={18} />
                      </span>
                    )}
                    <TaskCard
                      title={item.title}
                      status={item.status}
                      dueDate={item.dueOn ?? undefined}
                      daysLate={
                        item.dueOn && item.status !== 'done' ? daysBetween(item.dueOn, today) : undefined
                      }
                      project={projects[project]?.name}
                      assignee={item.assigneeId ? memberLabel(directory, item.assigneeId) : undefined}
                      avatar={
                        item.assigneeId && (
                          <MemberAvatar
                            memberId={item.assigneeId}
                            name={memberLabel(directory, item.assigneeId)}
                            size={30}
                          />
                        )
                      }
                      onOpen={() => {
                        if (changes.pending.has(item.id)) requestEdit(item.id)
                        else {
                          requestEdit(undefined)
                          edit(item)
                        }
                      }}
                      readOnly={!editable}
                      onStatusChange={
                        editable
                          ? (next) => move(item, { status: next, beforeTaskId: null }, true)
                          : undefined
                      }
                    />
                  </fieldset>
                )
              })}
              {/* The bottom of the column, where a card dropped below the others goes. */}
              <span
                aria-hidden
                className="msw-column-end"
                data-before={(destination && drag?.target?.beforeTaskId === null) || undefined}
              />
              {status === 'done' && older && (
                <Button variant="secondary" onClick={older}>
                  완료 업무 모두 보기
                </Button>
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}
