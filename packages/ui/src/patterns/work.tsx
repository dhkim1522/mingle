import { CalendarDays, Check, ChevronDown, CircleCheck, Ellipsis, SendHorizontal, Smile } from 'lucide-react'
import { type DragEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Avatar, Badge, IconButton } from '../primitives'
import './work.css'

export type TaskStatus = 'todo' | 'doing' | 'done'
type Tone = 'lilac' | 'mint' | 'peach' | 'blue' | 'rose'
export const taskLabels = {
  todo: '할 일',
  doing: '진행 중',
  done: '완료',
} as const satisfies Record<TaskStatus, string>

export function Mention({ name }: { name: string }) {
  return <strong className="mg-mention">@{name}</strong>
}

export interface MessageBubbleProps {
  author: string
  /** 비우면 말풍선 없이 media만 보인다. */
  children?: ReactNode
  /** 말풍선 아래, 시각 위에 두는 이미지 */
  media?: ReactNode
  time: ReactNode
  mine?: boolean
  tone?: Tone
  /** 보낸 사람이 지금 근무 중이면 아바타에 초록 점을 붙인다. */
  onDuty?: boolean
  /** 이름 아바타 대신 보일 아바타. 프로필 사진을 보일 때 넘긴다. */
  avatar?: ReactNode
  actions?: ReactNode
}

export function MessageBubble({
  author,
  time,
  mine,
  tone,
  onDuty,
  avatar,
  children,
  media,
  actions,
}: MessageBubbleProps) {
  return (
    <article className="mg-bubble" data-mine={mine || undefined} aria-label={mine ? '내 메시지' : author}>
      {!mine && (avatar ?? <Avatar name={author} tone={tone} onDuty={onDuty} />)}
      <div className="mg-bubble-main">
        <div className="mg-bubble-line">
          {!mine && <b className="mg-bubble-author">{author}</b>}
          {children != null && children !== false && <div className="mg-bubble-body">{children}</div>}
          {media}
          {typeof time === 'string' ? <time>{time}</time> : time}
        </div>
        {actions}
      </div>
    </article>
  )
}

export interface ComposerProps {
  onSend: (value: string) => void
  draftText?: string
  onDraftChange?: (value: string) => void
  placeholder?: string
  tools?: ReactNode
  /** 이모지 버튼 다음에 두는 도구 */
  trailingTools?: ReactNode
  quote?: ReactNode
  disabled?: boolean
  canSendEmpty?: boolean
  requireModifier?: boolean
  /** Shows a labelled confirm button instead of the send icon, e.g. while editing. */
  submitLabel?: string
  /** Called on Esc when the emoji picker is closed, e.g. to cancel editing. */
  onCancel?: () => void
}

export function Composer({
  onSend,
  draftText,
  onDraftChange,
  placeholder = '메시지 보내기',
  disabled = false,
  tools,
  trailingTools,
  quote,
  canSendEmpty = false,
  requireModifier = false,
  submitLabel,
  onCancel,
}: ComposerProps) {
  const [local, setLocal] = useState('')
  const text = draftText ?? local
  function setText(value: string) {
    if (draftText === undefined) setLocal(value)
    onDraftChange?.(value)
  }
  const [emojis, setEmojis] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  useLayoutEffect(() => {
    const node = field.current
    if (!node || CSS.supports('field-sizing', 'content')) return
    node.style.height = 'auto'
    node.style.height = node.scrollHeight + 'px'
  }, [text])
  const ready = !disabled && (text.trim() !== '' || canSendEmpty)

  function send() {
    if (!ready || composing.current) return
    setText('')
    onSend(text.trim())
    setEmojis(false)
    field.current?.focus()
  }

  function insertEmoji(symbol: string) {
    const node = field.current
    if (!node) return
    const cursor = node.selectionStart
    setText(text.slice(0, cursor) + symbol + text.slice(node.selectionEnd))
    setEmojis(false)
    node.focus()
    requestAnimationFrame(() => node.setSelectionRange(cursor + symbol.length, cursor + symbol.length))
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Delegate Esc from the input and emoji buttons.
    <div
      className="mg-composer"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && emojis) {
          e.preventDefault()
          e.stopPropagation()
          setEmojis(false)
          field.current?.focus()
        } else if (e.key === 'Escape' && onCancel && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setEmojis(false)
      }}
    >
      {quote}
      <textarea
        ref={field}
        rows={1}
        value={text}
        disabled={disabled}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
        }}
        onKeyDown={(e) => {
          if (
            e.key !== 'Enter' ||
            e.shiftKey ||
            (requireModifier && !e.ctrlKey && !e.metaKey) ||
            e.nativeEvent.isComposing ||
            composing.current ||
            e.nativeEvent.keyCode === 229
          )
            return
          e.preventDefault()
          send()
        }}
      />
      <div className="mg-composer-bar">
        {tools}
        <IconButton
          label="이모지"
          aria-expanded={emojis}
          disabled={disabled}
          onClick={() => setEmojis(!emojis)}
        >
          <Smile size={19} />
        </IconButton>
        {emojis && (
          <fieldset aria-label="이모지 선택" className="mg-composer-emoji">
            {['🙂', '👍', '👏', '🎉', '🙏', '💜'].map((symbol) => (
              <button type="button" key={symbol} onClick={() => insertEmoji(symbol)}>
                {symbol}
              </button>
            ))}
          </fieldset>
        )}
        {trailingTools}
        {submitLabel ? (
          <button type="button" className="mg-composer-send" data-label="" disabled={!ready} onClick={send}>
            <Check size={18} aria-hidden />
            {submitLabel}
          </button>
        ) : (
          <button
            type="button"
            className="mg-composer-send"
            aria-label="메시지 전송"
            disabled={!ready}
            onClick={send}
          >
            <SendHorizontal size={18} />
          </button>
        )}
      </div>
    </div>
  )
}

export interface TaskCardProps {
  title: string
  project?: string
  assignee?: string
  dueDate?: string
  /** 마감이 지난 날수. 끝난 업무에는 넘기지 않는다. */
  daysLate?: number
  status: TaskStatus
  tone?: Tone
  /** 이름 아바타 대신 보일 담당자 아바타(30px). 프로필 사진을 보일 때 넘긴다. */
  avatar?: ReactNode
  selected?: boolean
  showStatus?: boolean
  readOnly?: boolean
  onOpen?: () => void
  onStatusChange?: (status: TaskStatus) => void
  onDragStart?: (event: DragEvent<HTMLElement>) => void
}

export function TaskCard({
  title,
  project,
  assignee,
  dueDate,
  daysLate = 0,
  status,
  tone,
  avatar,
  selected,
  showStatus,
  readOnly,
  onOpen,
  onStatusChange,
  onDragStart,
}: TaskCardProps) {
  const [year, month, day] = dueDate?.split('-') ?? []
  const DateIcon = status === 'done' ? CircleCheck : CalendarDays
  return (
    <article
      className="mg-task-card"
      data-selected={selected || undefined}
      draggable={!!onDragStart}
      onDragStart={onDragStart}
    >
      <div className="mg-task-head">
        {onOpen ? (
          <button type="button" className="mg-task-title" onClick={onOpen}>
            {title}
          </button>
        ) : (
          <strong className="mg-task-title">{title}</strong>
        )}
        {readOnly && (
          <span className="mg-task-locked" title="작성자, 담당자와 조직장만 수정할 수 있어요">
            읽기 전용
          </span>
        )}
        {onStatusChange && (
          <label className="mg-task-status" title={`현재 ${taskLabels[status]} · 상태 변경`}>
            {showStatus ? (
              <>
                {taskLabels[status]} <ChevronDown size={14} aria-hidden />
              </>
            ) : (
              <Ellipsis size={18} aria-hidden />
            )}
            <select
              aria-label={`${title} 상태 변경`}
              value={status}
              onChange={(event) => onStatusChange(event.currentTarget.value as TaskStatus)}
            >
              {(Object.keys(taskLabels) as TaskStatus[]).map((value) => (
                <option key={value} value={value}>
                  {taskLabels[value]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {project && <span className="mg-task-project">{project}</span>}
      <div className="mg-task-meta">
        <DateIcon size={16} aria-label={taskLabels[status]} />
        <div className="mg-task-date">
          {month && day ? (
            <time dateTime={dueDate}>
              {year}년 {Number(month)}월{'\u00a0'}
              {Number(day)}일
            </time>
          ) : (
            '날짜 미정'
          )}
          {daysLate > 0 && <Badge tone="rose">{daysLate}일 지남</Badge>}
        </div>
        {assignee && (
          <span title={assignee}>{avatar ?? <Avatar name={assignee} tone={tone} size={30} />}</span>
        )}
      </div>
    </article>
  )
}

export interface ScheduleItemProps {
  title: string
  kind: 'task' | 'event' | 'absence' | 'meeting' | 'company' | 'team' | 'holiday'
  done?: boolean
  onClick?: () => void
}

export function ScheduleItem({ title, kind, done, onClick }: ScheduleItemProps) {
  const label = {
    task: done ? '완료한 업무' : '업무',
    event: '일정',
    absence: '부재',
    meeting: '외근·미팅',
    company: '회사 행사',
    team: '팀 일정',
    holiday: '휴일',
  }[kind]
  const props = {
    className: 'mg-schedule-item',
    'data-kind': done && kind === 'task' ? 'done' : kind,
    title: `${label} · ${title}`,
  }
  return onClick ? (
    <button {...props} type="button" aria-label={props.title} onClick={onClick}>
      {title}
    </button>
  ) : (
    <span {...props}>{title}</span>
  )
}
