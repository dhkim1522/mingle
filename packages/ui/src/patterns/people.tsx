import { type ComponentProps, useId, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronDown,
  CircleCheck,
  Clock3,
  LogOut,
  MapPin,
  Menu,
  RefreshCw,
  ShieldCheck,
  ChevronUp,
  Settings,
  UsersRound,
  WifiOff,
  X,
} from 'lucide-react'
import { mark, wordmark } from '@mingle/assets'
import { Avatar, Badge, Button } from '../primitives'
import './people.css'

export type OrgNode = {
  id: string
  name: string
  count?: number
  organizationType?: 'division' | 'team'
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
  const division = node.organizationType ? node.organizationType === 'division' : branch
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
            <ChevronDown size={18} aria-hidden />
          </button>
        )}
        <button
          type="button"
          className="mg-org-select"
          aria-pressed={node.id === selectedId}
          aria-description={node.organizationType && (division ? '본부' : '팀')}
          onClick={() => select(node.id)}
        >
          {division ? <Building2 size={18} aria-hidden /> : <UsersRound size={18} aria-hidden />}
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
  if (!nodes.length) return <p className="mg-org-empty">등록된 조직이 없어요.</p>
  return (
    <ul className="mg-org-tree" aria-label="조직도">
      {nodes.map((node) => (
        <OrgBranch key={node.id} node={node} selectedId={selectedId ?? selected} select={select} />
      ))}
    </ul>
  )
}

const decisions = {
  submitted: ['결재 요청', 'neutral'],
  pending: ['결재 대기', 'warning'],
  approved: ['승인', 'success'],
  rejected: ['반려', 'rose'],
  waiting: ['순서 대기', 'neutral'],
} as const

export type ApprovalStep = {
  name: string
  role: string
  status: keyof typeof decisions
  time?: string
}

export function ApprovalLine({ steps }: { steps: readonly ApprovalStep[] }) {
  if (!steps.length) return <p className="mg-org-empty">결재자가 지정되지 않았어요.</p>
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
    tone: 'neutral',
    title: '현장에서 업무를 시작해요',
    hint: '오늘 근무할 장소를 확인해 주세요.',
    icon: Clock3,
    action: '출근 기록',
    alternate: '연결이 끊겼을 때',
  },
  working: {
    label: '근무 중',
    tone: 'success',
    title: '오늘도 수고했어요',
    hint: '근무를 마치면 퇴근을 눌러 주세요.',
    icon: MapPin,
    action: '퇴근 기록',
    alternate: '출근 전 예시로',
  },
  done: {
    label: '퇴근 완료',
    tone: 'neutral',
    title: '오늘의 기록을 확인해 주세요',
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
    <section className="mg-attendance" aria-label="내 근무" data-status={state}>
      <div aria-live="polite" aria-atomic="true">
        <div className="mg-attendance-label">
          <h2>내 근무</h2>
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

/**
 * The company's square icon. The whole logo fits inside, so a wide one is never cut.
 * `src` is undefined while the logo loads, and null shows the Mingle mark for a
 * company without one. The box keeps its size, so nothing moves when the image arrives.
 */
export function CompanyLogo({ src, company }: { src?: string | null; company: string }) {
  return (
    <span className="mg-company-logo" data-empty={src === null || undefined}>
      {src === null ? <img src={mark} alt="Mingle" /> : src && <img src={src} alt={company + ' 로고'} />}
    </span>
  )
}
export type ManagementItem = { id: string; label: string; icon?: ReactNode; utility?: boolean }
export type ManagementLayoutProps = {
  bodyElement?: 'main' | 'section'
  variant: 'admin' | 'platform'
  profile?: string
  /** The colour this person has on every screen. */
  profileTone?: ComponentProps<typeof Avatar>['tone']
  /** The company role beside the name. */
  role?: '최고관리자' | '관리자' | '인사 담당자'
  scope: string
  /** The company icon beside its name. The Mingle mark stands in without one. */
  logo?: ReactNode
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
  logo,
  profile,
  profileTone = 'lilac',
  role: companyRole = '관리자',
  items,
  activeId,
  onSelect,
  onExit,
  children,
}: ManagementLayoutProps) {
  const [open, setOpen] = useState<'profile' | 'menu'>()
  const toggle = useRef<HTMLButtonElement>(null)
  const avatar = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const owner = variant === 'platform'
  const title = '관리자 시스템'
  const role = owner ? '플랫폼 운영' : companyRole
  const user = profile || (owner ? '플랫폼 운영자' : role)
  const close = () => {
    if (open) (open === 'profile' ? avatar : toggle).current?.focus()
    setOpen(undefined)
  }
  const choose = (id: string) => {
    close()
    onSelect(id)
  }
  const utilities = items.filter((item) => item.utility)
  const settings = utilities.find((item) => item.id === 'preferences')
  const pages = items.filter((item) => !item.utility)
  // Someone with a single menu, such as an HR manager, keeps it in the phone's bottom bar.
  const primary = owner
    ? ['list', 'audit', 'company']
    : pages.length > 1
      ? ['home', 'members', 'attendance', 'approval']
      : pages.map((item) => item.id)
  const itemButton = ({ id, label, icon, utility }: ManagementItem, shortcut = false) => (
    <button
      type="button"
      key={id}
      data-utility={utility || undefined}
      className={
        shortcut ? 'mg-management-shortcut' : primary.includes(id) ? undefined : 'mg-management-extra'
      }
      aria-current={activeId === id ? 'page' : undefined}
      aria-label={shortcut ? '개인 설정' : undefined}
      onClick={() => choose(id)}
    >
      {shortcut ? <Settings size={20} /> : icon}
      {shortcut ? '개인 설정' : label}
    </button>
  )
  return (
    <div className="mg-management" data-variant={variant}>
      <aside
        className="mg-sidebar"
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !open) return
          e.preventDefault()
          close()
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(undefined)
        }}
      >
        {owner ? (
          <>
            <div className="mg-management-brand">
              <img src={wordmark} className="mg-wordmark" alt="Mingle" width={119} />
              <img src={mark} className="mg-mark" alt="Mingle" width={31} height={31} />
              <strong>{role}</strong>
            </div>
            <div className="mg-management-scope">
              <ShieldCheck size={20} aria-hidden />
              <div>{role}</div>
            </div>
          </>
        ) : (
          <div className="mg-management-company">
            {logo ?? <CompanyLogo src={null} company={scope} />}
            <div>
              <strong title={scope}>{scope}</strong>
              <small>{title}</small>
            </div>
          </div>
        )}
        <nav className="mg-navigation" aria-label={title}>
          {pages.map((item) => itemButton(item))}
          {settings && itemButton(settings, true)}
        </nav>
        <button
          className="mg-profile"
          type="button"
          aria-label={user + (owner ? '' : ' ' + role) + ' 내 프로필'}
          aria-expanded={open === 'profile'}
          aria-controls={menuId}
          ref={avatar}
          onClick={() => setOpen(open === 'profile' ? undefined : 'profile')}
        >
          <span
            className="mg-avatar"
            data-tone={profileTone}
            data-initial={owner ? '운영' : Array.from(user).slice(-2).join('')}
            aria-hidden
          />
          <span>
            {user} {!owner && <small>{role}</small>}
          </span>
          <ChevronUp size={17} />
        </button>
        <button
          type="button"
          className="mg-management-toggle"
          data-current={!primary.includes(activeId) || undefined}
          ref={toggle}
          aria-label={open === 'menu' ? '메뉴 닫기' : '메뉴 열기'}
          aria-expanded={open === 'menu'}
          aria-controls={menuId}
          onClick={() => setOpen(open === 'menu' ? undefined : 'menu')}
        >
          {open === 'menu' ? <X size={19} /> : <Menu size={19} />}
        </button>
        <div id={menuId} className="mg-profile-options" hidden={!open}>
          {open === 'menu' && pages.map((item) => itemButton(item))}
          {utilities.map((item) => itemButton(item))}
          <button
            type="button"
            className="mg-management-exit"
            onClick={() => {
              close()
              onExit()
            }}
          >
            {owner ? <LogOut size={18} aria-hidden /> : <ArrowLeft size={18} aria-hidden />}
            {owner ? '로그아웃' : '그룹웨어로 돌아가기'}
          </button>
        </div>
      </aside>
      <Body className="mg-management-body" aria-label={title + ' 본문'}>
        {children}
      </Body>
    </div>
  )
}
