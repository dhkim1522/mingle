import { useId, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronDown,
  CircleCheck,
  Clock3,
  MapPin,
  Menu,
  RefreshCw,
  ShieldCheck,
  UsersRound,
  WifiOff,
  X,
} from 'lucide-react'
import { mark } from '@mingle/assets'
import { Avatar, Badge, Button } from '../primitives'
import './people.css'

export type OrgNode = {
  id: string
  name: string
  count?: number
  children?: readonly OrgNode[]
}

export type OrgTreeProps = {
  nodes: readonly OrgNode[]
  selectedId?: string
  onSelect?: (id: string) => void
}

function OrgBranch({
  node,
  selectedId,
  select,
}: {
  node: OrgNode
  selectedId?: string
  select: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(true)
  const childrenId = useId()
  const branch = Boolean(node.children?.length)
  return (
    <li>
      <div className="mg-org-row" data-selected={node.id === selectedId}>
        {branch && (
          <button
            type="button"
            className="mg-org-expand"
            aria-expanded={expanded}
            aria-controls={childrenId}
            aria-label={node.name + (expanded ? ' 접기' : ' 펼치기')}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDown size={17} aria-hidden />
          </button>
        )}
        <button
          type="button"
          className="mg-org-select"
          aria-pressed={node.id === selectedId}
          onClick={() => select(node.id)}
        >
          {branch ? <Building2 size={17} aria-hidden /> : <UsersRound size={17} aria-hidden />}
          <span>{node.name}</span>
          {node.count !== undefined && <small>{node.count}명</small>}
        </button>
      </div>
      {branch && (
        <ul hidden={!expanded} id={childrenId}>
          {node.children?.map((child) => (
            <OrgBranch key={child.id} node={child} selectedId={selectedId} select={select} />
          ))}
        </ul>
      )}
    </li>
  )
}

/** Nested disclosure lists keep every visible team keyboard reachable. */
export function OrgTree({ nodes, selectedId, onSelect }: OrgTreeProps) {
  const [selected, setSelected] = useState<string>()
  const select = (id: string) => {
    setSelected(id)
    onSelect?.(id)
  }
  if (!nodes.length) return <p className="mg-org-empty">등록된 조직이 없습니다.</p>
  return (
    <ul className="mg-org-tree" aria-label="조직도">
      {nodes.map((node) => (
        <OrgBranch key={node.id} node={node} selectedId={selectedId ?? selected} select={select} />
      ))}
    </ul>
  )
}

const decisions = {
  submitted: ['상신', 'neutral'],
  pending: ['결재 대기', 'accent'],
  approved: ['승인', 'success'],
  rejected: ['반려', 'danger'],
  waiting: ['순서 대기', 'neutral'],
} as const

export type ApprovalStep = {
  name: string
  role: string
  status: keyof typeof decisions
  time?: string
}

export function ApprovalLine({ steps }: { steps: readonly ApprovalStep[] }) {
  if (!steps.length) return <p className="mg-org-empty">결재자가 지정되지 않았습니다.</p>
  return (
    <ol className="mg-approval-line" aria-label="결재 순서">
      {steps.map(({ name, role, status, time }, i) => {
        const [label, tone] = decisions[status]
        return (
          <li key={name + role + (time ?? '')} aria-current={status === 'pending' ? 'step' : undefined}>
            <Avatar name={name} size={36} tone={i % 2 ? 'peach' : 'lilac'} />
            <span className="mg-approval-person">
              <strong>{name}</strong>
              <span>{role}</span>
            </span>
            {time && <span className="mg-approval-time">{time}</span>}
            <Badge tone={tone}>{label}</Badge>
          </li>
        )
      })}
    </ol>
  )
}

const attendanceStates = {
  before: {
    label: '출근 전',
    tone: 'accent',
    title: '현장에서 업무를 시작해요',
    hint: '오늘 근무할 장소를 확인해 주세요.',
    icon: Clock3,
    action: '출근 기록하기',
    alternate: '연결이 끊겼을 때',
  },
  working: {
    label: '근무 중',
    tone: 'success',
    title: '오늘도 수고했어요',
    hint: '근무를 마치면 퇴근을 눌러 주세요.',
    icon: MapPin,
    action: '퇴근 기록하기',
    alternate: '출근 전 예시로',
  },
  done: {
    label: '퇴근 완료',
    tone: 'success',
    title: '오늘의 기록을 확인하세요',
    hint: '출근과 퇴근 시각을 모두 기록했어요.',
    icon: CircleCheck,
    action: '내 기록 확인',
    alternate: '출근 전 예시로',
  },
  checking: {
    label: '기록 확인 중',
    tone: 'warning',
    title: '저장 여부를 확인하고 있어요',
    hint: '연결이 끊겼어요. 결과를 확인할 때까지 다시 출근할 필요가 없어요.',
    icon: WifiOff,
    action: '연결 후 기록 확인',
    alternate: '출근 전 예시로',
  },
} as const

export type AttendanceCardProps = {
  state: keyof typeof attendanceStates
  date?: string
  time?: string
  start?: string
  end?: string
  location?: string
  onAction?: () => void
  onAlternate?: () => void
}

export function AttendanceCard({
  state,
  date,
  time,
  start,
  end,
  location,
  onAction,
  onAlternate,
}: AttendanceCardProps) {
  const details = attendanceStates[state]
  const Icon = details.icon
  return (
    <section className="mg-attendance" aria-label="내 근태" data-status={state}>
      <div aria-live="polite" aria-atomic="true">
        <div className="mg-attendance-label">
          <h2>내 근태</h2>
          <Badge tone={details.tone}>{details.label}</Badge>
        </div>
        <div className="mg-attendance-clock">
          {date && <span>{date}</span>}
          {time && <strong>{time}</strong>}
          <b>
            <Icon size={18} aria-hidden />
            {details.title}
          </b>
        </div>
        <p>{details.hint}</p>
        <dl>
          {location && (
            <div>
              <dt>근무 형태</dt>
              <dd>{location}</dd>
            </div>
          )}
          <div>
            <dt>출근</dt>
            <dd>{state === 'checking' ? '확인 중' : (start ?? '기록 전')}</dd>
          </div>
          <div>
            <dt>퇴근</dt>
            <dd>{end ?? '기록 전'}</dd>
          </div>
        </dl>
      </div>
      {(onAction || onAlternate) && (
        <div className="mg-attendance-actions">
          {onAction && (
            <Button type="button" size="lg" onClick={onAction}>
              {state === 'checking' ? (
                <RefreshCw size={18} aria-hidden />
              ) : (
                <ArrowRight size={18} aria-hidden />
              )}
              {details.action}
            </Button>
          )}
          {onAlternate && (
            <Button type="button" variant="ghost" onClick={onAlternate}>
              {details.alternate}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

export type ManagementItem = { id: string; label: string; icon?: ReactNode; utility?: boolean }
export type ManagementLayoutProps = {
  bodyElement?: 'main' | 'section'
  variant: 'admin' | 'platform'
  scope: string
  items: readonly ManagementItem[]
  activeId: string
  onSelect: (id: string) => void
  onExit: () => void
  children: ReactNode
}

export function ManagementLayout({
  bodyElement: Body = 'section',
  variant,
  scope,
  items,
  activeId,
  onSelect,
  onExit,
  children,
}: ManagementLayoutProps) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const owner = variant === 'platform'
  const title = owner ? '플랫폼 운영' : '고객사 관리'
  const close = () => {
    if (open) toggle.current?.focus()
    setOpen(false)
  }
  return (
    <div className="mg-management" data-variant={variant}>
      <aside
        className="mg-sidebar"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
      >
        <div className="mg-management-brand">
          <img src={mark} alt="" width={36} height={36} />
          <strong>{title}</strong>
          <button
            type="button"
            className="mg-management-toggle"
            ref={toggle}
            aria-label={open ? '메뉴 닫기' : '메뉴 열기'}
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen(!open)}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
        <nav className="mg-navigation" id={menuId} data-open={open} aria-label={title}>
          <div className="mg-management-scope">
            {owner ? <ShieldCheck size={20} aria-hidden /> : <Building2 size={20} aria-hidden />}
            {scope}
          </div>
          {items.map(({ id, label, icon, utility }) => (
            <button
              type="button"
              key={id}
              data-utility={utility || undefined}
              aria-current={activeId === id ? 'page' : undefined}
              onClick={() => {
                close()
                onSelect(id)
              }}
            >
              {icon}
              {label}
            </button>
          ))}
          <button type="button" className="mg-management-exit" onClick={onExit}>
            <ArrowLeft size={18} aria-hidden />
            {owner ? '운영 종료' : '업무 공간으로'}
          </button>
        </nav>
      </aside>
      <Body className="mg-management-body" aria-label={title + ' 본문'}>
        {children}
      </Body>
    </div>
  )
}
