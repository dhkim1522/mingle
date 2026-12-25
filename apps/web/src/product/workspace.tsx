import { mark, wordmark } from '@mingle/assets'
import type { Schema } from '@mingle/contracts'
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  IconButton,
  IconTile,
  Input,
  Modal,
  Notice,
  SearchField,
  toast,
} from '@mingle/ui'
import { CompanyLogo, OrgTree } from '@mingle/ui/patterns/people'
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Columns3,
  ContactRound,
  Copy,
  ExternalLink,
  House,
  LockKeyhole,
  LogOut,
  Menu,
  MessagesSquare,
  Network,
  Search,
  Settings2,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiError, type Client, live } from './api'
import { Approvals } from './business'
import type { PersonLabel } from './business-labels'
import { CompanyCalendar } from './company-calendar'
import { useLogo } from './company-logo'
import {
  alertFor,
  Loading,
  read,
  Starting,
  submitted,
  useAction,
  useCommand,
  useDiscardGuard,
} from './controls'
import { openWindow } from './device'
import { useFieldErrors } from './field-errors'
import { Home } from './home'
import { Inbox, useInbox } from './inbox'
import { orgScope } from './org-scope'
import { PeopleField } from './people-picker'
import { MyStatus, PresenceText } from './presence'
import { Attendance, HR } from './staff'
import { Chat, useOutbox } from './workspace-chat'
import {
  autoRoomName,
  avatarTone,
  type Directory,
  groupsOf,
  type Member,
  matches,
  type Room,
  type Team,
  useRows,
} from './workspace-data'
import { TaskEditor } from './workspace-editors'
import { TeamWork, type WorkDestination, type WorkViews } from './workspace-tasks'
import './workspace.css'
import './workspace-chat.css'
import './board.css'
import './inbox.css'
import { usePreferences } from './preferences'

type WorkspaceProps = {
  workViews: WorkViews
  client: Client
  session: Schema['Session']
  onLogout: () => void
  onRevoked: () => void
  onAccount: (name?: string) => void
}

export function Workspace(props: WorkspaceProps) {
  const { session } = props
  return (
    <MemberWorkspace key={`${session.membership.membershipId}:${session.permissionVersion}`} {...props} />
  )
}

const withoutPresence = (member: Member): Member => ({ ...member, presence: undefined })

const views = [
  { id: 'home', text: '홈', icon: House },
  { id: 'chat', text: '대화', icon: MessagesSquare },
  { id: 'tasks', text: '업무', icon: Columns3 },
  { id: 'calendar', text: '일정', icon: CalendarDays },
  { id: 'directory', text: '주소록', icon: ContactRound },
  { id: 'approvals', text: '결재', icon: ClipboardCheck },
  { id: 'attendance', text: '근태·휴가', icon: Clock3 },
] as const

type Area = (typeof views)[number]['id'] | 'hr'
// The phone's bottom bar has five places. The rest are under 더보기.
const extras: readonly Area[] = ['calendar', 'directory', 'attendance', 'hr']

// Browser history has only a per-mount nonce, step and screen type.
// Keep room IDs in this session's memory, outside URLs and history state.
function MemberWorkspace({ client, workViews, session, onLogout, onRevoked, onAccount }: WorkspaceProps) {
  const { openPreferences } = usePreferences()
  const active = views.filter((view) => session.menus.includes(view.id))
  const [area, displayArea] = useState<Area>(active[0]?.id)
  const [visit] = useState(() => crypto.randomUUID())
  const step = useRef(0)
  const roomSteps = useRef(new Map<number, string>())
  const pushStep = useCallback(
    (next: Area, room = false) => {
      for (const index of roomSteps.current.keys()) {
        if (index > step.current) roomSteps.current.delete(index)
      }
      history.pushState({ visit, area: next, step: ++step.current, room }, '', '/app')
    },
    [visit],
  )
  function setArea(next: Area) {
    inbox.close()
    if (next !== area) pushStep(next)
    displayArea(next)
  }
  const [more, showMore] = useState(false)
  const afterMore = useRef<(() => void) | undefined>(undefined)
  function openFromMenu(next: () => void) {
    afterMore.current = next
    showMore(false)
  }
  const roomScope = JSON.stringify([
    session.membership.membershipId,
    session.permissionVersion,
    session.expiresAt,
  ])
  const [roomId, setRoomId] = useState(() => {
    const stored = sessionStorage.getItem('mingle.lastRoom')
    return stored?.startsWith(roomScope) ? stored.slice(roomScope.length) : ''
  })
  const [target, setTarget] = useState<number>()
  const [work, setWork] = useState<WorkDestination>()
  const [approval, setApproval] = useState<string>()
  const [companyEvent, setCompanyEvent] = useState<Schema['CompanyEvent']>()
  const [team, setTeam] = useState(() => workViews.lastTeam ?? '')
  const [roomDialog, setRoomDialog] = useState<Member | 'new' | GroupRoom>()
  const [convert, setConvert] = useState<{ id?: string; line?: string }>()
  const [created, setCreated] = useState<Schema['Task']>()
  const [version, update] = useState({ directory: 0, chat: 0, work: 0, notices: 0, presence: 0, groups: 0 })
  const refresh = useCallback((type: string) => {
    if (['ready', 'approval.changed', 'leave.changed', 'settings.changed'].includes(type))
      window.dispatchEvent(new Event('mingle:business'))
    const all = ['ready', 'permissions.changed', 'settings.changed'].includes(type)
    if (type === 'organization.changed') {
      update((v) => ({ ...v, directory: v.directory + 1, work: v.work + 1 }))
      return
    }
    if (type === 'presence.changed' || type === 'groups.changed') {
      update((v) => ({
        ...v,
        presence: v.presence + 1,
        groups: v.groups + Number(type === 'groups.changed'),
      }))
      return
    }
    update((v) => ({
      ...v,
      notices: v.notices + 1,
      presence: v.presence + Number(type === 'calendar.changed' || type === 'leave.changed'),
      directory: v.directory + Number(all),
      chat: v.chat + Number(all || type === 'room.changed'),
      work: v.work + Number(all || ['task.changed', 'calendar.changed', 'leave.changed'].includes(type)),
    }))
  }, [])
  const outbox = useOutbox(client, refresh, version.directory)
  const inbox = useInbox(client, version.notices)
  // Opening a second link to the same room, team or document must still resolve the target.
  const [linkVisit, visitLink] = useState(0)
  const [correction, setCorrection] = useState<string>()
  const canReview = session.menus.includes('hr')
  const canManage = session.menus.includes('admin')
  useLayoutEffect(() => {
    const initial = active[0]?.id
    const allowed = new Set<Area>(active.map((v) => v.id))
    if (canReview) allowed.add('hr')
    history.replaceState({ visit, area: initial, step: 0 }, '', '/app')
    const restore = ({ state }: PopStateEvent) => {
      const known = state?.visit === visit && allowed.has(state.area) && Number.isInteger(state.step)
      if (known && state.step === step.current) return
      const dialog = Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"]')).at(-1)
      if (known && dialog) {
        // Preserve the current editor, including its own unsaved-changes confirmation.
        history.go(step.current - state.step)
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        return
      }
      inbox.close()
      const next = known ? state.area : initial
      const fromRoom = roomSteps.current.has(step.current)
      step.current = known ? state.step : 0
      const room = known && state.room ? roomSteps.current.get(step.current) : undefined
      if (next === 'chat' && (room || fromRoom || window.matchMedia('(max-width: 700px)').matches)) {
        setRoomId(room ?? '')
      }
      history.replaceState({ visit, area: next, step: step.current, room: !!room }, '', '/app')
      setWork(undefined)
      setApproval(undefined)
      setCompanyEvent(undefined)
      setCorrection(undefined)
      setTarget(undefined)
      setCreated(undefined)
      setRoomDialog(undefined)
      setConvert(undefined)
      afterMore.current = undefined
      showMore(false)
      displayArea(next)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [visit, inbox.close])

  function openHR(id?: string) {
    if (!canReview) return
    setCorrection(id)
    setArea('hr')
  }
  const adminGuard = useDiscardGuard()
  function openAdmin() {
    // Keep the conversation and any unsent attachments in this tab.
    openWindow('/admin', adminGuard.request)
  }
  const roomList = useRows<Room>(
    client,
    session.menus.includes('chat') ? '/rooms' : '',
    version.chat,
    version.directory,
  )
  const latestRooms = useRef(roomList.rows)
  useLayoutEffect(() => {
    latestRooms.current = roomList.rows
  }, [roomList.rows])

  // Apply read confirmations in this session without fetching the whole list.
  // A partial read may need a server count because own and deleted messages don't count.
  const [readCursors, setReadCursors] = useState(new Map<string, number>())
  const acknowledgeRead = useCallback(
    (roomId: string, seq: number) => {
      const room = latestRooms.current?.find((item) => item.id === roomId)
      if (!room || seq <= room.readSeq) return
      if (seq < room.lastSeq) {
        refresh('room.changed')
        return
      }
      setReadCursors((previous) => {
        if ((previous.get(roomId) ?? 0) >= seq) return previous
        return new Map(previous).set(roomId, seq)
      })
    },
    [refresh],
  )
  const roomRows = useMemo(
    () =>
      roomList.rows?.map((room) => {
        const seq = readCursors.get(room.id) ?? 0
        return seq > room.readSeq && seq >= room.lastSeq ? { ...room, readSeq: seq, unreadCount: 0 } : room
      }),
    [roomList.rows, readCursors],
  )
  // Hidden direct rooms stay out of the list, unread total and forward targets.
  // The chat keeps them for search and for a room hidden while it is open.
  const hiddenRooms = useMemo(() => roomRows?.filter((room) => room.hidden) ?? [], [roomRows])
  const visibleRooms = useMemo(() => roomRows?.filter((room) => !room.hidden), [roomRows])
  const rooms = { ...roomList, rows: visibleRooms }
  // The open conversation reads its new messages without waiting for the room list.
  const roomSignals = useRef(new Set<(roomId: string) => void>())
  useEffect(
    () =>
      live(
        client,
        (type, event) => {
          if (type === 'room.changed' && event?.readSeq !== undefined) {
            acknowledgeRead(event.resourceId, event.readSeq)
          } else {
            if (type === 'room.changed' && event)
              for (const signal of roomSignals.current) signal(event.resourceId)
            refresh(type)
          }
        },
        onRevoked,
      ),
    [client, refresh, acknowledgeRead, onRevoked],
  )
  const members = useRows<Member>(
    client,
    '/members?limit=100',
    version.directory + version.presence,
    undefined,
    {
      scope: version.directory + version.groups,
      onTransientError: withoutPresence,
    },
  )
  // A failed read only costs the names of those who left, so it never holds the workspace back.
  const inactive = useRows<PersonLabel>(
    client,
    '/inactive-members?limit=100',
    version.directory + version.groups,
    version.directory + version.groups,
  )
  const me = session.membership.membershipId
  const [statusOpen, openStatus] = useState(false)
  // Meetings, absences and the local workday can change without any write.
  // Refresh only while a surface showing presence is visible. My own choice
  // also has an exact deadline, which may be before the next minute boundary.
  const showPresence = more || statusOpen || area === 'directory' || area === 'chat'
  useEffect(() => {
    if (!showPresence) return
    let timer: number
    function schedule() {
      window.clearTimeout(timer)
      if (document.hidden) return
      const now = Date.now()
      let next = 60_000 - (now % 60_000)
      const until = members.rows?.find((person) => person.id === me)?.presence?.until
      const delay = until ? Date.parse(until) - now : 0
      if (delay > 0) next = Math.min(next, delay)
      timer = window.setTimeout(() => {
        refresh('presence.changed')
        schedule()
      }, next + 250)
    }
    function visibility() {
      if (!document.hidden) refresh('presence.changed')
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [showPresence, members.rows, me, refresh])
  useEffect(() => {
    if (showPresence) refresh('presence.changed')
  }, [showPresence, refresh])
  const teams = useRows<Team>(client, '/teams', version.directory)
  const memberGroups = useRows<Schema['PublicMemberGroup']>(
    client,
    area === 'directory' ? '/groups' : '',
    version.directory + version.groups,
  )
  const retryGroups = () => refresh('groups.changed')
  // Persist only the room pointer for this tab and active login. Do not
  // restore drafts, messages or a room outside the current room list.
  useEffect(() => {
    if (!rooms.rows) return
    if (roomId && rooms.rows.some((room) => room.id === roomId))
      sessionStorage.setItem('mingle.lastRoom', roomScope + roomId)
    else sessionStorage.removeItem('mingle.lastRoom')
  }, [rooms.rows, roomId, roomScope])
  // The mobile list and room occupy the same space. A restored room needs
  // a list entry as well, including when rotating from a desktop layout.
  const inRoom = area === 'chat' && roomId && rooms.rows?.some((room) => room.id === roomId)
  useLayoutEffect(() => {
    if (!inRoom) return
    const mobile = window.matchMedia('(max-width: 700px)')
    function sync() {
      if (!mobile.matches || history.state?.visit !== visit) return
      if (!history.state.room) pushStep('chat', true)
      roomSteps.current.set(step.current, roomId)
    }
    sync()
    mobile.addEventListener('change', sync)
    return () => mobile.removeEventListener('change', sync)
  }, [inRoom, roomId, visit, pushStep])
  const self = members.rows?.find((person) => person.id === me)
  const directory =
    members.rows && teams.rows && (inactive.rows || inactive.error)
      ? {
          client,
          session,
          members: members.rows,
          names: [...members.rows, ...(inactive.rows ?? [])],
          teams: teams.rows,
          me,
          myTeams: teams.rows
            .filter((team) => self?.teamIds.includes(team.id))
            .sort(
              (a, b) =>
                Number(session.leadTeamIds.includes(b.id)) - Number(session.leadTeamIds.includes(a.id)),
            ),
        }
      : undefined
  const unread = rooms.rows?.reduce((n, room) => n + room.unreadCount, 0)
  const indicator = inbox.count ? (
    <span className="msw-count" aria-hidden="true" data-count={inbox.count > 99 ? '99+' : inbox.count} />
  ) : null
  const bell = {
    'aria-description': inbox.count ? `안 읽음 ${inbox.count}건` : undefined,
    'aria-expanded': inbox.open,
    onClick: inbox.toggle,
  }
  function showWork(next: WorkDestination) {
    visitLink((previous) => previous + 1)
    setTeam(next.teamId)
    setWork(next)
    setArea('tasks')
  }
  function openApproval(id: string) {
    visitLink((previous) => previous + 1)
    setApproval(id)
    setArea('approvals')
  }
  function openCalendar(event?: Schema['CompanyEvent']) {
    visitLink((previous) => previous + 1)
    setCompanyEvent(event)
    setArea('calendar')
  }
  function enter(id: string, seq?: number) {
    if (area === 'chat' && id === roomId && target === seq) {
      inbox.close()
      return
    }
    if (!id && history.state?.visit === visit && history.state.room) {
      history.back()
      return
    }
    setArea('chat')
    setRoomId(id)
    setTarget(seq)
    setCreated(undefined)
    if (id) refresh('room.changed')
  }
  const logoSrc = useLogo(client, session.logo)
  const companyLogo = session.logo && logoSrc !== null && (
    <CompanyLogo
      src={logoSrc}
      company={session.membership.tenantName}
      width={session.logo.width}
      height={session.logo.height}
    />
  )
  if (!directory && !members.error && !teams.error) return <Starting />
  return (
    <div className="msw" data-inbox={inbox.open}>
      <header className="msw-mobile-bar">
        <img src={mark} width={31} height={31} alt="Mingle" />
        <strong title={session.membership.tenantName}>
          {companyLogo}
          <span>{session.membership.tenantName}</span>
        </strong>
        <div className="msw-bell-anchor">
          <IconButton label="알림" className="msw-bell" {...bell}>
            <Bell size={19} />
          </IconButton>
          {indicator}
        </div>
      </header>
      <nav className="msw-rail mg-sidebar mg-navigation" aria-label="주 메뉴">
        {companyLogo ? (
          // A company with its own logo reads its own name below it instead of the Mingle lettering.
          <span className="msw-brand">
            {companyLogo}
            <strong title={session.membership.tenantName}>{session.membership.tenantName}</strong>
          </span>
        ) : (
          <span className="msw-brand" role="img" aria-label="Mingle">
            <img src={mark} width={31} height={31} alt="" />
            <span style={{ maskImage: `url("${wordmark}")` }} />
          </span>
        )}
        {views.map(({ id, text, icon: Icon }) => (
          <Fragment key={id}>
            {id === 'directory' && (
              <button
                type="button"
                className="msw-account msw-bell"
                aria-label="알림"
                aria-current={inbox.open ? 'page' : undefined}
                {...bell}
              >
                <Bell size={22} />
                알림{indicator}
              </button>
            )}
            {session.menus.includes(id) && (
              <button
                type="button"
                className={extras.includes(id) ? 'msw-extra' : undefined}
                aria-current={!inbox.open && id === area ? 'page' : undefined}
                onClick={() => {
                  if (area === id) return inbox.close()
                  setWork(undefined)
                  setApproval(undefined)
                  setCompanyEvent(undefined)
                  setTarget(undefined)
                  setArea(id)
                }}
              >
                <Icon size={24} />
                {text}
                {id === 'chat' && !!unread && <span aria-hidden="true" className="msw-dot" />}
              </button>
            )}
          </Fragment>
        ))}
        <button
          type="button"
          className="msw-more"
          data-utility=""
          aria-haspopup="dialog"
          aria-current={!inbox.open && extras.includes(area) ? 'page' : undefined}
          onClick={() => showMore(true)}
        >
          <Menu size={22} />
          더보기
        </button>
        {canReview && (
          <button
            className="msw-extra"
            type="button"
            aria-current={!inbox.open && area === 'hr' ? 'page' : undefined}
            onClick={() => openHR()}
          >
            <BriefcaseBusiness size={22} />
            인사 관리
          </button>
        )}
        {canManage && (
          <button
            className="msw-account msw-admin"
            type="button"
            onClick={openAdmin}
            title="관리자 시스템 새 탭에서 열기"
          >
            <Building2 size={22} />
            관리자
          </button>
        )}
        <button
          type="button"
          className="msw-settings msw-account"
          aria-haspopup="dialog"
          aria-label="개인 설정"
          onClick={() => openPreferences()}
        >
          <Settings2 size={22} />
          설정
        </button>
        <button
          type="button"
          className="msw-self msw-account"
          title={[self?.displayName, session.membership.tenantName].filter(Boolean).join(' · ')}
          aria-label={
            self?.displayName ? `내 프로필 · ${Array.from(self.displayName).slice(-2).join('')}` : '내 프로필'
          }
          aria-haspopup="dialog"
          onClick={() => showMore(true)}
        >
          {self ? (
            <Avatar name={self.displayName} tone={avatarTone(me)} size={39} />
          ) : (
            <UserRound size={22} aria-hidden />
          )}
        </button>
      </nav>
      {more && (
        <Modal
          open
          onOpenChange={showMore}
          title="더보기"
          width="narrow"
          onAfterClose={() => {
            const next = afterMore.current
            afterMore.current = undefined
            next?.()
          }}
        >
          <div className="msw-form">
            <Button
              variant="ghost"
              className="msw-mine"
              aria-description="내 상태 바꾸기"
              onClick={() => openFromMenu(() => openStatus(true))}
            >
              {self && <Avatar name={self.displayName} tone={avatarTone(me)} size={40} />}
              <span>
                <span>
                  <strong>{self?.displayName}</strong>
                  <small>{session.membership.tenantName}</small>
                </span>
                {self?.presence ? (
                  <PresenceText presence={self.presence} timeZone={session.timeZone} until />
                ) : (
                  <small>상태 설정</small>
                )}
              </span>
              <ChevronRight size={18} aria-hidden />
            </Button>
            {inRoom && !inbox.open && (
              <Button
                variant="secondary"
                onClick={() => openFromMenu(inbox.toggle)}
                aria-description={bell['aria-description']}
              >
                <Bell size={18} />
                알림
              </Button>
            )}
            {active.some((view) => view.id === 'calendar') && (
              <Button variant="secondary" onClick={() => openFromMenu(() => openCalendar())}>
                <CalendarDays size={18} />
                일정
              </Button>
            )}
            {active.some((view) => view.id === 'directory') && (
              <Button variant="secondary" onClick={() => openFromMenu(() => setArea('directory'))}>
                <ContactRound size={18} />
                주소록
              </Button>
            )}
            {active.some((view) => view.id === 'attendance') && (
              <Button variant="secondary" onClick={() => openFromMenu(() => setArea('attendance'))}>
                <Clock3 size={18} />
                근태·휴가
              </Button>
            )}
            {canReview && (
              <Button variant="secondary" onClick={() => openFromMenu(() => openHR())}>
                <BriefcaseBusiness size={18} /> 인사 관리
              </Button>
            )}
            {canManage && (
              <Button
                variant="secondary"
                onClick={() => {
                  openAdmin()
                  showMore(false)
                }}
              >
                <ExternalLink size={18} /> 관리자 시스템
              </Button>
            )}
            <Button variant="secondary" onClick={() => openFromMenu(openPreferences)}>
              <Settings2 size={18} />
              개인 설정
            </Button>
            <Button variant="secondary" onClick={() => openFromMenu(() => onAccount(self?.displayName))}>
              <UserRound size={18} />내 계정
            </Button>
            <Button variant="ghost" onClick={() => openFromMenu(onLogout)}>
              <LogOut size={18} />
              로그아웃
            </Button>
          </div>
        </Modal>
      )}
      {statusOpen && (
        <MyStatus
          client={client}
          timeZone={session.timeZone}
          revision={version.presence + version.directory}
          close={() => openStatus(false)}
          saved={() => {
            openStatus(false)
            update((v) => ({ ...v, presence: v.presence + 1 }))
          }}
        />
      )}
      {adminGuard.dialog}
      {!directory ? (
        <main className="msw-padded">
          <Loading error={members.error || teams.error} reload={() => refresh('ready')} />
        </main>
      ) : (
        <>
          {inbox.open && (
            <Inbox
              directory={directory}
              revision={version.notices}
              data={inbox}
              openRoom={(id, seq) => {
                visitLink((previous) => previous + 1)
                enter(id, seq)
              }}
              showWork={showWork}
              onReview={openHR}
              openApproval={openApproval}
            />
          )}
          <div className="msw-content">
            {area === 'home' && (
              <main className="msw-section">
                <Home
                  client={client}
                  session={session}
                  revision={version.work}
                  showWork={showWork}
                  openApproval={openApproval}
                  openCalendar={openCalendar}
                />
              </main>
            )}
            {area === 'approvals' && (
              <main className="msw-section">
                <Approvals key={linkVisit} client={client} session={session} initialApprovalId={approval} />
              </main>
            )}
            {area === 'hr' && canReview && (
              <main className="msw-section">
                <HR client={client} session={session} correctionId={correction} />
              </main>
            )}
            {area === 'calendar' && (
              <CompanyCalendar
                key={linkVisit}
                directory={directory}
                revision={version.work}
                refresh={refresh}
                initial={companyEvent}
              />
            )}
            {area === 'attendance' && (
              <main className="msw-section">
                <Attendance client={client} session={session} />
              </main>
            )}
            {area === 'directory' && (
              <AddressBook
                directory={directory}
                start={setRoomDialog}
                startGroup={setRoomDialog}
                myStatus={() => openStatus(true)}
                groups={memberGroups.rows}
                groupError={!!memberGroups.error}
                retryGroups={retryGroups}
              />
            )}
            {area === 'chat' && (
              <Chat
                linkVisit={linkVisit}
                inboxOpen={inbox.open}
                more={() => showMore(true)}
                outbox={outbox}
                directory={directory}
                rooms={rooms}
                hiddenRooms={hiddenRooms}
                acknowledgeRead={acknowledgeRead}
                roomId={roomId}
                target={target}
                enter={enter}
                newRoom={(person) => setRoomDialog(person ?? 'new')}
                connection={version.directory}
                signals={roomSignals}
                refresh={refresh}
                convert={setConvert}
                created={created}
                showTask={() => setConvert({})}
                showWork={showWork}
              />
            )}
            {area === 'tasks' && (
              <TeamWork
                key={linkVisit}
                memory={workViews}
                directory={directory}
                revision={version.work}
                sourceRevision={version.chat}
                refresh={refresh}
                openSource={enter}
                initial={work}
                teamId={team}
                selectTeam={(id) => {
                  setWork(undefined)
                  setTeam(id)
                }}
              />
            )}
            {!area && (
              <EmptyState
                icon={LockKeyhole}
                title="사용할 수 있는 메뉴가 없어요"
                description="회사 관리자에게 권한을 요청해 주세요."
              />
            )}
          </div>
          {roomDialog && (
            <NewRoom
              directory={directory}
              initial={roomDialog === 'new' || 'memberIds' in roomDialog ? undefined : roomDialog}
              groups={memberGroups.rows}
              groupError={!!memberGroups.error}
              retryGroups={retryGroups}
              preset={roomDialog !== 'new' && 'memberIds' in roomDialog ? roomDialog : undefined}
              close={() => setRoomDialog(undefined)}
              enter={(id) => {
                setRoomDialog(undefined)
                enter(id)
              }}
            />
          )}
          {convert && (
            <TaskEditor
              directory={directory}
              revision={version.work}
              sourceRevision={version.chat}
              initialTeam={directory.myTeams[0]?.id ?? ''}
              task={convert.id ? undefined : created}
              sourceId={convert.id}
              sourceLine={convert.line}
              close={() => setConvert(undefined)}
              openSource={(room, seq) => {
                setConvert(undefined)
                enter(room, seq)
              }}
              saved={(task) => {
                setCreated(task)
                setConvert(undefined)
                refresh('task.changed')
              }}
            />
          )}
        </>
      )}
    </div>
  )
}

type GroupRoom = Pick<Schema['PublicMemberGroup'], 'id' | 'version' | 'name' | 'memberIds'>
type GroupList = {
  groups?: Schema['PublicMemberGroup'][]
  groupError: boolean
  retryGroups: () => void
}

function GroupFailure({ retry }: { retry: () => void }) {
  return (
    <div className="msw-group-failure">
      <span role="alert">그룹을 불러오지 못했어요.</span>
      <Button variant="secondary" onClick={retry}>
        다시 시도
      </Button>
    </div>
  )
}

function AddressBook({
  directory,
  groups,
  groupError,
  retryGroups,
  myStatus,
  start,
  startGroup,
}: GroupList & {
  directory: Directory
  myStatus: () => void
  start: (person: Member) => void
  startGroup: (preset: GroupRoom) => void
}) {
  const { teams, members, session, me } = directory
  const [teamId, selectTeam] = useState('')
  const [groupId, selectGroup] = useState('')
  const [query, search] = useState('')
  // Narrow screens keep the tree in one line until it is needed.
  const [unfolded, unfold] = useState(false)
  const fold = useRef<HTMLButtonElement>(null)
  const select = (next: { team?: string; group?: string }) => {
    selectTeam(next.team ?? '')
    selectGroup(next.group ?? '')
    search('')
    unfold(false)
    fold.current?.focus()
  }
  const group = groups?.find((item) => item.id === groupId)
  const others = group ? members.filter((m) => m.id !== me && group.memberIds.includes(m.id)) : []
  const chat = session.menus.includes('chat')
  const [selected, choose] = useState('')
  const person = members.find((m) => m.id === selected)
  const next = useRef<() => void>(undefined)
  const leave = (then: () => void) => {
    next.current = then
    choose('')
  }
  const scope = orgScope(teams, members)
  // A search always covers the whole company; clearing it brings the chosen team back.
  const searching = !!query.trim()
  const shown = searching ? undefined : group
  const team = teams.find((item) => item.id === teamId)
  const { main, extra } = searching
    ? { main: members.filter((m) => matches(directory, m, query)), extra: [] }
    : group
      ? { main: members.filter((m) => group.memberIds.includes(m.id)), extra: [] }
      : team
        ? scope.members(team.id)
        : { main: members, extra: [] }
  const visible = [...main, ...extra]
  return (
    <>
      <main className="msw-section">
        <div className="msw-page">
          <header className="msw-top">
            <h1>주소록</h1>
          </header>
          <div className="msw-address">
            <aside className="msw-org" data-open={unfolded}>
              <Button
                ref={fold}
                variant="ghost"
                className="msw-org-fold"
                aria-expanded={unfolded}
                onClick={() => unfold(!unfolded)}
              >
                <IconTile icon={Network} size="section" />
                <strong>{(!searching && (group ?? team)?.name) || session.membership.tenantName}</strong>
                <ChevronDown size={18} aria-hidden />
              </Button>
              <h2>
                <IconTile icon={Network} size="section" />
                조직도
              </h2>
              <OrgTree
                nodes={[
                  {
                    id: '',
                    name: session.membership.tenantName,
                    count: members.length,
                    children: scope.nodes(null),
                  },
                ]}
                selectedId={group || searching ? 'none' : teamId}
                onSelect={(id) => select({ team: id })}
              />
              {(!groups || groups.length > 0) && (
                <>
                  <h2 className="msw-org-groups">
                    <IconTile icon={UsersRound} tone="mint" size="section" />
                    그룹
                  </h2>
                  {groupError ? (
                    <GroupFailure retry={retryGroups} />
                  ) : !groups ? (
                    <Loading />
                  ) : (
                    <ul className="mg-org-tree" aria-label="그룹">
                      {groups.map((item) => (
                        <li key={item.id}>
                          <div className="mg-org-row" data-selected={item.id === shown?.id}>
                            <button
                              type="button"
                              className="mg-org-select"
                              aria-pressed={item.id === shown?.id}
                              onClick={() => select({ group: item.id })}
                            >
                              <span>
                                {item.name} · {item.memberIds.length}명
                              </span>
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </aside>
            <section className="msw-directory">
              <div className="msw-between msw-address-head">
                <div className="msw-row">
                  <strong>{searching ? '검색 결과' : (group?.name ?? team?.name ?? '전체 구성원')}</strong>
                  <Badge>{main.length}명</Badge>
                </div>
                {shown && chat && (
                  <Button
                    disabled={!others.length}
                    aria-describedby={others.length ? undefined : 'msw-group-alone'}
                    onClick={() =>
                      startGroup({
                        id: shown.id,
                        version: shown.version,
                        name: shown.name,
                        memberIds: others.map((m) => m.id),
                      })
                    }
                  >
                    <MessagesSquare size={16} />
                    {others.length === 1 ? '1:1 대화' : '그룹 대화'}
                  </Button>
                )}
                <SearchField
                  label="이름, 팀, 이메일 검색"
                  placeholder="이름, 팀, 이메일 검색"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
              {shown?.description && <p className="msw-group-note">{shown.description}</p>}
              {shown && chat && !others.length && (
                <p className="msw-group-note" id="msw-group-alone">
                  대화할 다른 구성원이 아직 그룹에 없어요.
                </p>
              )}
              {visible.map((member) => (
                <div className="msw-person" key={member.id}>
                  <button type="button" onClick={() => choose(member.id)}>
                    <Avatar name={member.displayName} tone={avatarTone(member.id)} />
                    <span>
                      <b>{member.displayName}</b>
                      {shown?.leaderId === member.id && <Badge>그룹장</Badge>}
                      {extra.includes(member) && <Badge>겸직</Badge>}
                      <small>
                        {[groupsOf(directory, member) || '소속 팀 없음', member.title]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                  </button>
                  <PresenceText presence={member.presence} timeZone={session.timeZone} message={false} />
                  <ChevronRight size={16} aria-hidden />
                </div>
              ))}
              {!visible.length && (
                <EmptyState
                  icon={searching ? Search : UsersRound}
                  title={
                    searching
                      ? '검색 결과가 없어요'
                      : group
                        ? '이 그룹에 표시할 구성원이 없어요'
                        : '이 팀에 등록된 구성원이 없어요'
                  }
                />
              )}
            </section>
          </div>
        </div>
      </main>
      {person && (
        <Modal
          width="narrow"
          title="구성원 프로필"
          open
          onOpenChange={() => choose('')}
          onAfterClose={() => {
            const then = next.current
            next.current = undefined
            then?.()
          }}
        >
          <div className="msw-form">
            <div className="msw-profile">
              <Avatar name={person.displayName} tone={avatarTone(person.id)} size={75} />
              <h2>{person.displayName}</h2>
              {person.title && <p>{person.title}</p>}
            </div>
            <div className="msw-profile-data">
              {person.presence && (
                <p>
                  <span>상태</span>
                  <PresenceText presence={person.presence} timeZone={session.timeZone} />
                </p>
              )}
              <p>
                <span>소속</span>
                <b>{groupsOf(directory, person) || '소속 팀 없음'}</b>
              </p>
              {person.workEmail && (
                <p>
                  <span>이메일</span>
                  <Contact
                    label="이메일"
                    value={person.workEmail}
                    href={`mailto:${encodeURIComponent(person.workEmail).replace('%40', '@')}`}
                  />
                </p>
              )}
              {person.workPhone && (
                <p>
                  <span>연락처</span>
                  <Contact
                    label="연락처"
                    value={person.workPhone}
                    href={`tel:${person.workPhone.replace(/[^\d+]/g, '')}`}
                  />
                </p>
              )}
            </div>
            {(person.id === me || chat) && (
              <div className="mx-actions">
                {person.id === me ? (
                  <Button variant="secondary" onClick={() => leave(myStatus)}>
                    내 상태 변경
                  </Button>
                ) : (
                  <Button onClick={() => leave(() => start(person))}>1:1 대화</Button>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

function Contact({ label, value, href }: { label: string; value: string; href: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`${label}${label === '이메일' ? '을' : '를'} 복사했어요`)
    } catch {
      toast.error(`${label}${label === '이메일' ? '을' : '를'} 선택해 직접 복사해 주세요.`)
    }
  }
  return (
    <span className="msw-contact">
      <a className="msw-link" href={href}>
        {value}
      </a>
      <IconButton label={`${label} 복사`} onClick={copy}>
        <Copy size={16} />
      </IconButton>
    </span>
  )
}

function NewRoom({
  directory,
  initial,
  preset,
  groups,
  groupError,
  retryGroups,
  close,
  enter,
}: GroupList & {
  directory: Directory
  initial?: Member
  preset?: GroupRoom
  close: () => void
  enter: (id: string) => void
}) {
  const [selection, setSelection] = useState<string[]>(preset?.memberIds ?? (initial ? [initial.id] : []))
  const action = useAction()
  const command = useCommand()
  const source = preset && groups?.find((item) => item.id === preset.id)
  const [excluded, setExcluded] = useState<string[]>([])
  const [rejected, setRejected] = useState<typeof groups>()
  const [review, setReview] = useState(false)
  const [editedName, setEditedName] = useState(false)
  const eligible = new Set(source?.memberIds)
  const members = directory.members.filter((m) => m.id !== directory.me && (!preset || eligible.has(m.id)))
  const changed =
    preset &&
    source &&
    (review ||
      source.version !== preset.version ||
      members.length !== preset.memberIds.length ||
      preset.memberIds.some((id) => !eligible.has(id)))
  const missing = !!preset && !!groups && !source
  const waiting = !!preset && (!source || rejected === groups)

  const fields = useFieldErrors<'name'>('msw-room')
  const [groupName, setGroupName] = useState(preset?.name ?? '')
  const guard = useDiscardGuard()
  const title = editedName ? groupName : (source?.name ?? groupName)
  // Store explicit exclusions separately from a server snapshot. A membership
  // refresh must never silently restore a person the caller unchecked.
  const selectedIds = new Set(preset ? excluded : selection)
  const selected = members.filter((m) => !!preset !== selectedIds.has(m.id))
  // The number of people decides the kind: one is a direct room, more a group.
  const group = selected.length > 1
  const picked = new Set(selected.map((m) => m.id))
  const unsaved = preset
    ? (editedName && title !== source?.name) || excluded.length > 0
    : !!title.trim() || selection.length > (initial ? 1 : 0)
  const blocked = waiting || !selected.length
  // An unnamed group shows the other participants, as the room list will.
  const autoName = autoRoomName(selected.map((m) => m.displayName))
  return (
    <Modal
      title="새 대화"
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close, unsaved)
      }}
    >
      {guard.dialog}
      <form
        className={group ? 'msw-form msw-people-first msw-named' : 'msw-form msw-people-first'}
        onSubmit={submitted((values) =>
          action.run(async () => {
            if (blocked || !fields.check({})) return
            const otherMemberIds = selected.map((m) => m.id)
            const name = read(values, 'name')
            const body: Schema['RoomInput'] = group
              ? { kind: 'group', otherMemberIds, ...(name ? { name } : {}) }
              : { kind: 'direct', otherMemberIds }
            if (source) body.sourceGroup = { id: source.id, version: source.version }
            try {
              const room = await directory.client.request<Room>('/rooms', {
                method: 'POST',
                body,
                key: command('/rooms', body),
              })
              enter(room.id)
            } catch (error) {
              if (!preset || !(error instanceof ApiError) || error.code !== 'GROUP_CHANGED') throw error
              setRejected(groups)
              setReview(true)
              retryGroups()
            }
          }),
        )}
      >
        {preset &&
          (groupError ? (
            <GroupFailure retry={retryGroups} />
          ) : missing ? (
            <Notice tone="danger">그룹이 삭제됐어요. 주소록에서 다른 그룹을 선택해 주세요.</Notice>
          ) : waiting ? (
            <Loading />
          ) : (
            changed && (
              <Notice tone="warning">그룹 구성원이 바뀌었어요. 초대할 사람을 다시 확인해 주세요.</Notice>
            )
          ))}
        {(!waiting || members.length > 0) && (
          <PeopleField
            inline
            multiple
            label={preset ? '초대할 구성원' : '대화 상대'}
            name={preset ? '초대할 구성원' : '대화 상대'}
            placeholder="대화 상대를 선택해 주세요"
            disabled={action.busy}
            directory={{ ...directory, people: directory.members }}
            candidates={members}
            value={preset ? selected.map((m) => m.id) : selection.filter((id) => picked.has(id))}
            onChange={(ids) =>
              preset
                ? setExcluded(members.filter((m) => !ids.includes(m.id)).map((m) => m.id))
                : setSelection(ids)
            }
          />
        )}
        {group && (
          <label htmlFor="msw-room-name">
            대화방 이름 (선택)
            <Input
              value={title}
              onChange={(e) => {
                setEditedName(true)
                setGroupName(e.target.value)
              }}
              name="name"
              id="msw-room-name"
              autoComplete="off"
              placeholder={autoName}
              {...fields.field('name', { limit: 100 })}
            />
            {fields.message('name')}
          </label>
        )}
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close, unsaved)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy} disabled={blocked}>
            {changed || !selected.length ? '대화 시작' : group ? '그룹 대화 시작' : '1:1 대화 시작'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
