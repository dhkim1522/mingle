import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  IconTile,
  Input,
  Modal,
  Notice,
  SearchField,
} from '@mingle/ui'
import { OrgTree } from '@mingle/ui/patterns/people'
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  LockKeyhole,
  Menu,
  MessagesSquare,
  Network,
  Search,
  Settings,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MyProfile } from './my-profile'
import { MemberAvatar, PhotoProvider } from './photos'
import { ApiError, type Client, live } from './api'
import { Approvals } from './business'
import type { PersonLabel } from './business-labels'
import { CompanyCalendar } from './company-calendar'
import { ShellLogo } from './company-logo'
import {
  alertFor,
  type Kept,
  Loading,
  read,
  Starting,
  submitted,
  useAction,
  useCommand,
  useDiscardGuard,
} from './controls'
import { openWindow } from './device'
import { Drive, type DriveView, myDrive } from './drive'
import { useDriveUploads } from './drive-upload'
import { useFieldErrors } from './field-errors'
import { Home } from './home'
import { Inbox, useInbox } from './inbox'
import { inboxView, Mail, type MailView, useMailCounts } from './mail'
import type { Compose } from './mail-compose'
import { useDeliveries } from './mail-sent'
import { orgScope } from './org-scope'
import { type Area, areas, barMenus, menusFor, usePhone } from './menu-order'
import { PeopleField } from './people-picker'
import { MyStatus, PresenceText } from './presence'
import { Attendance } from './staff-attendance'
import { UnreadCount } from './unread'
import { Chat, unreadTotal, useOutbox } from './workspace-chat'
import {
  autoRoomName,
  type Directory,
  groupsOf,
  type Member,
  matches,
  type Room,
  type Team,
  useRows,
} from './workspace-data'
import { TaskEditor } from './workspace-editors'
import { MemberProfile } from './workspace-profile'
import { TeamWork, type WorkDestination, type WorkViews } from './workspace-tasks'
import './workspace.css'
import './workspace-chat.css'
import './board.css'
import './inbox.css'
import { usePreferences } from './preferences'
import { showAppPush, startAppPush } from './push-client'
import { areaBefore, forgetArea } from './quiet-update'

type WorkspaceProps = {
  workViews: WorkViews
  client: Client
  session: Schema['Session']
  onLogout: () => void
  onRevoked: (changed: boolean) => void
  onAccount: (person?: Member) => void
}

export function Workspace(props: WorkspaceProps) {
  const { session } = props
  return (
    <MemberWorkspace key={`${session.membership.membershipId}:${session.permissionVersion}`} {...props} />
  )
}

const withoutPresence = (member: Member): Member => ({ ...member, presence: undefined })

// Browser history has only a per-mount nonce, step and screen type.
// Keep room IDs in this session's memory, outside URLs and history state.
function MemberWorkspace({ client, workViews, session, onLogout, onRevoked, onAccount }: WorkspaceProps) {
  const { openPreferences } = usePreferences()
  const phone = usePhone()
  // The page keeps one bar for both, so its buttons follow the order of the screen it is on.
  const order = menusFor(session, phone ? 'phone' : 'pc')
  const extras: Area[] = menusFor(session, 'phone').slice(barMenus)
  const active: Area[] = [...(session.menus.includes('home') ? (['home'] as const) : []), ...order]
  const [opened] = useState(() => {
    const before = areaBefore()
    return active.find((one) => one === before) ?? active[0]
  })
  const [area, displayArea] = useState(opened)
  useEffect(forgetArea, [])
  const [visit] = useState(() => crypto.randomUUID())
  const step = useRef(0)
  const roomSteps = useRef(new Map<number, string>())
  // Which mail folder, search or mail each step showed, so Back returns through them.
  const mailSteps = useRef(new Map<number, MailView>())
  // The same for the folders of the drive.
  const driveSteps = useRef(new Map<number, DriveView>())
  const pushStep = useCallback(
    (next: Area, room = false) => {
      for (const steps of [roomSteps.current, mailSteps.current, driveSteps.current])
        for (const index of steps.keys()) {
          if (index > step.current) steps.delete(index)
        }
      history.pushState({ visit, area: next, step: ++step.current, room }, '', '/app')
    },
    [visit],
  )
  const [mailView, setMailView] = useState(inboxView)
  // Also from a message shown over another screen, such as taking back a mail just sent.
  function showMail(view: MailView) {
    inbox.close()
    displayArea('mail')
    pushStep('mail')
    mailSteps.current.set(step.current, view)
    setMailView(view)
  }
  function keepMail(compose: Compose) {
    const view = mailSteps.current.get(step.current)
    if (view?.compose?.key === compose.key) mailSteps.current.set(step.current, { ...view, compose })
  }
  // A search or a mail always follows the list it was opened from.
  const leaveMail = () => history.back()
  const [driveView, setDriveView] = useState(myDrive)
  function showDrive(view: DriveView, up = false) {
    const same = (one?: DriveView) => one?.place === view.place && one.folderId === view.folderId
    if (same(driveView)) return
    // Leaving a folder for the one it was opened from goes back instead of adding another step.
    if (up && same(driveSteps.current.get(step.current - 1))) return history.back()
    pushStep('drive')
    driveSteps.current.set(step.current, view)
    setDriveView(view)
  }
  function setArea(next: Area) {
    inbox.close()
    if (next !== area) {
      pushStep(next)
      setMailView(inboxView)
      setDriveView(myDrive)
      if (next === 'drive') driveSteps.current.set(step.current, myDrive)
    }
    displayArea(next)
  }
  // A phone reaches the remaining menus here too. The rail's own button opens just the person's part.
  const [more, showMore] = useState<'menu' | 'profile'>()
  const afterMore = useRef<(() => void) | undefined>(undefined)
  function openFromMenu(next: () => void) {
    afterMore.current = next
    showMore(undefined)
  }
  function afterClose() {
    const next = afterMore.current
    afterMore.current = undefined
    next?.()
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
  // Kept across sign-ins so that the conversation left open is the one shown again.
  const roomKey = 'mingle.room.' + session.membership.membershipId
  const [target, setTarget] = useState<number>()
  const [work, setWork] = useState<WorkDestination>()
  const [approval, setApproval] = useState<string>()
  const [companyEvent, setCompanyEvent] = useState<Schema['CompanyEvent']>()
  const [team, setTeam] = useState(() => workViews.lastTeam ?? '')
  const [roomDialog, setRoomDialog] = useState<'new' | GroupRoom>()
  const [convert, setConvert] = useState<{ id?: string; line?: string }>()
  const [created, setCreated] = useState<Schema['Task']>()
  const [version, update] = useState({
    directory: 0,
    chat: 0,
    work: 0,
    notices: 0,
    presence: 0,
    groups: 0,
    mail: 0,
    drive: 0,
  })
  // Gone with this component, which is keyed by the membership and the version of its rights.
  const [kept] = useState<Kept>(() => new Map())
  const me = session.membership.membershipId
  // Whose name card is to be read again. Everyone's, unless only the status of a few has changed.
  const outdated = useRef<Set<string> | 'all'>('all')
  const statusTimer = useRef<number>(undefined)
  const statusShown = useRef(false)
  useEffect(() => () => window.clearTimeout(statusTimer.current), [])
  const refresh = useCallback(
    (type: string, event?: Schema['PresenceEvent']) => {
      if (type === 'presence.changed' && event && event.resourceId !== me) {
        // A morning brings one of these for every arrival, to everyone. Where no status is on screen they wait,
        // and opening such a screen reads them at once.
        if (outdated.current !== 'all') outdated.current.add(event.resourceId)
        statusTimer.current ??= window.setTimeout(
          () => {
            statusTimer.current = undefined
            update((v) => ({ ...v, presence: v.presence + 1 }))
          },
          statusShown.current ? 1000 : 30_000,
        )
        return
      }
      if (
        !['mail.changed', 'drive.changed', 'room.changed', 'task.changed', 'approval.changed'].includes(type)
      ) {
        outdated.current = 'all'
        window.clearTimeout(statusTimer.current)
        statusTimer.current = undefined
      }
      // Home is not there yet to hear of it, and would be drawn from before the change.
      client.forget()
      // What may be seen can have changed, also while the connection was away.
      if (['ready', 'permissions.changed', 'settings.changed', 'organization.changed'].includes(type))
        kept.clear()
      if (['ready', 'approval.changed', 'leave.changed', 'settings.changed'].includes(type))
        window.dispatchEvent(new Event('mingle:business'))
      const all = ['ready', 'permissions.changed', 'settings.changed'].includes(type)
      if (type === 'organization.changed') {
        // A folder shared with a team is open to the teams below it, which can have moved.
        update((v) => ({ ...v, directory: v.directory + 1, work: v.work + 1, drive: v.drive + 1 }))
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
      if (type === 'mail.changed' || type === 'drive.changed') {
        const part = type === 'mail.changed' ? 'mail' : 'drive'
        update((v) => ({ ...v, [part]: v[part] + 1 }))
        return
      }
      update((v) => ({
        ...v,
        notices: v.notices + 1,
        mail: v.mail + Number(all),
        drive: v.drive + Number(all),
        presence: v.presence + Number(type === 'calendar.changed' || type === 'leave.changed'),
        directory: v.directory + Number(all),
        chat: v.chat + Number(all || type === 'room.changed'),
        work: v.work + Number(all || ['task.changed', 'calendar.changed', 'leave.changed'].includes(type)),
      }))
    },
    [client, kept, me],
  )
  const deliveries = useDeliveries(client, version.mail, (id) =>
    showMail({ folder: 'sent', searching: false, id }),
  )
  const outbox = useOutbox(client, refresh, version.directory)
  const uploads = useDriveUploads(client)
  const inbox = useInbox(client, version.notices)
  const mailCounts = useMailCounts(client, version.mail)
  // Opening a second link to the same room, team or document must still resolve the target.
  const [linkVisit, visitLink] = useState(0)
  // People records live in the management app too, so an HR manager needs its entrance as well.
  const canManage = session.menus.includes('admin') || session.menus.includes('hr')
  useLayoutEffect(() => {
    const initial = opened
    const allowed = new Set(active)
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
      setMailView((known && mailSteps.current.get(step.current)) || inboxView)
      setDriveView((known && driveSteps.current.get(step.current)) || myDrive)
      const room = known && state.room ? roomSteps.current.get(step.current) : undefined
      if (next === 'chat' && (room || fromRoom || window.matchMedia('(max-width: 700px)').matches)) {
        setRoomId(room ?? '')
      }
      history.replaceState({ visit, area: next, step: step.current, room: !!room }, '', '/app')
      setWork(undefined)
      setApproval(undefined)
      setCompanyEvent(undefined)
      setTarget(undefined)
      setCreated(undefined)
      setRoomDialog(undefined)
      setConvert(undefined)
      afterMore.current = undefined
      showMore(undefined)
      displayArea(next)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [visit, opened, inbox.close])

  const adminGuard = useDiscardGuard()
  function openAdmin(correctionId?: string) {
    // Keep the conversation and any unsent attachments in this tab.
    openWindow('/admin' + (correctionId ? '#correction=' + correctionId : ''), adminGuard.request)
  }
  const settings = (tab?: '알림') => openPreferences(tab, canManage ? () => openAdmin() : undefined)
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
  // The chat still gets them for search and for a room hidden while it is open.
  const visibleRooms = useMemo(() => roomRows?.filter((room) => !room.hidden), [roomRows])
  const rooms = { ...roomList, rows: visibleRooms }
  // The open conversation reads its new messages without waiting for the room list.
  const roomSignals = useRef(new Set<(roomId: string) => void>())
  useEffect(
    () =>
      live(
        client,
        (type, event) => {
          if (type === 'push.ready') {
            // Already read elsewhere, or not for this device.
            if (event) void showAppPush(client, event.resourceId).catch(() => undefined)
          } else if (type === 'room.changed' && event?.readSeq !== undefined) {
            acknowledgeRead(event.resourceId, event.readSeq)
          } else {
            if (type === 'room.changed' && event)
              for (const signal of roomSignals.current) signal(event.resourceId)
            refresh(type, event)
          }
        },
        onRevoked,
      ),
    [client, refresh, acknowledgeRead, onRevoked],
  )
  useEffect(() => {
    // Working without notifications is better than an error nobody asked about. The next start tries again.
    void startAppPush(client).catch(() => undefined)
  }, [client])
  const readMembers = useCallback(
    async (signal: AbortSignal) => {
      const ids = outdated.current
      outdated.current = new Set()
      try {
        // Someone who just left has no card any more, and then only the whole list is right.
        const read =
          ids !== 'all' && ids.size <= 5
            ? await Promise.all(
                [...ids].map((id) => client.request<Member>('/members/' + id, { signal })),
              ).catch(() => undefined)
            : undefined
        if (!read) return await client.list<Member>('/members?limit=100', { signal })
        const fresh = new Map(read.map((member) => [member.id, member]))
        return (shown: Member[]) => [
          ...shown.map((member) => fresh.get(member.id) ?? member),
          ...read.filter(({ id }) => !shown.some((member) => member.id === id)),
        ]
      } catch (error) {
        outdated.current = 'all'
        throw error
      }
    },
    [client],
  )
  const members = useRows<Member>(
    client,
    '/members?limit=100',
    version.directory + version.presence,
    undefined,
    {
      scope: version.directory + version.groups,
      onTransientError: withoutPresence,
      read: readMembers,
    },
  )
  // A failed read only costs the names of those who left, so it never holds the workspace back.
  const inactive = useRows<PersonLabel>(
    client,
    '/inactive-members?limit=100',
    version.directory + version.groups,
    version.directory + version.groups,
  )
  // Home is drawn once the names are here. What it shows is asked for together with them, not after them.
  const firstArea = useRef(area)
  useEffect(() => {
    if (firstArea.current === 'home')
      client.begin(['/me/home', '/me/policies', '/me/shift-corrections?limit=100', '/me/shifts/current'])
  }, [client])
  const [statusOpen, openStatus] = useState(false)
  // Meetings, absences and the local workday can change without any write.
  // Refresh only while a surface showing presence is visible. My own choice
  // also has an exact deadline, which may be before the next minute boundary.
  const showPresence = Boolean(more) || statusOpen || area === 'directory' || area === 'chat'
  useEffect(() => {
    statusShown.current = showPresence
  }, [showPresence])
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
  const teams = useRows<Team>(client, '/teams', version.directory, version.directory)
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
    if (roomId && rooms.rows.some((room) => room.id === roomId)) {
      sessionStorage.setItem('mingle.lastRoom', roomScope + roomId)
      localStorage.setItem(roomKey, roomId)
    } else sessionStorage.removeItem('mingle.lastRoom')
  }, [rooms.rows, roomId, roomScope, roomKey])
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
  const unread: Partial<Record<Area, number>> = {
    chat: unreadTotal(rooms.rows),
    mail: mailCounts?.unread,
  }
  const moreUnread = extras.reduce((total, id) => total + (unread[id] ?? 0), 0)
  const unreadLabel = (count = 0) => (count > 0 ? `안 읽음 ${count}건` : undefined)
  const indicator = <UnreadCount count={inbox.count ?? 0} />
  const bell = {
    'aria-description': unreadLabel(inbox.count),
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
  /** Goes to the conversation with one person, which the server makes when there is none yet. */
  async function startDirect(person: Member) {
    const known = roomRows?.find((room) => room.kind === 'direct' && room.memberIds.includes(person.id))
    // The server brings a hidden one back to the list.
    if (known && !known.hidden) return enter(known.id)
    const body: Schema['RoomInput'] = { kind: 'direct', otherMemberIds: [person.id] }
    // A key of its own each time: a repeated one is not carried out, and two people have one conversation anyway.
    const room = await client.request<Room>('/rooms', { method: 'POST', body })
    enter(room.id)
  }
  function openArea(id: Area) {
    if (area === id) return inbox.close()
    setWork(undefined)
    setApproval(undefined)
    setCompanyEvent(undefined)
    setTarget(undefined)
    setArea(id)
  }
  function openExtra(id: Area) {
    if (id === 'calendar') openCalendar()
    // 더보기 also opens from inside a conversation, where 대화 leads back to the list.
    else if (id === 'chat' && inRoom && !inbox.open) enter('')
    else openArea(id)
  }
  const company = session.membership.tenantName
  const companyLogo = <ShellLogo client={client} logo={session.logo} company={company} />
  if (!directory && !members.error && !teams.error) return <Starting />
  return (
    <PhotoProvider client={client} people={members.rows}>
      <div className="msw" data-inbox={inbox.open}>
        <header className="msw-mobile-bar">
          {companyLogo}
          <strong title={company}>{company}</strong>
          <div className="msw-bell-anchor">
            <IconButton label="알림" className="msw-bell" {...bell}>
              <Bell size={19} />
            </IconButton>
            {indicator}
          </div>
        </header>
        <nav className="msw-rail mg-sidebar mg-navigation" aria-label="주 메뉴">
          <span className="msw-brand">
            {companyLogo}
            <strong title={company}>{company}</strong>
          </span>
          {active.map((id) => {
            const { text, icon: Icon } = areas[id]
            return (
              <Fragment key={id}>
                {id === 'approvals' && !session.menuOrder?.pc && (
                  <span className="msw-rail-line" aria-hidden />
                )}
                <button
                  type="button"
                  className={extras.includes(id) ? 'msw-extra' : undefined}
                  aria-current={!inbox.open && id === area ? 'page' : undefined}
                  aria-description={unreadLabel(unread[id])}
                  onClick={() => openArea(id)}
                >
                  <Icon size={24} />
                  {text}
                  <UnreadCount count={unread[id] ?? 0} />
                </button>
              </Fragment>
            )
          })}
          <button
            type="button"
            className="msw-more"
            data-utility=""
            aria-haspopup="dialog"
            aria-current={!inbox.open && extras.includes(area) ? 'page' : undefined}
            aria-description={unreadLabel(moreUnread)}
            onClick={() => showMore('menu')}
          >
            <Menu size={22} />
            더보기
            {moreUnread > 0 && <span aria-hidden="true" className="msw-dot" />}
          </button>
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
          <button
            type="button"
            className="msw-settings msw-account"
            aria-haspopup="dialog"
            aria-label="개인 설정"
            onClick={() => settings()}
          >
            <Settings size={22} />
            설정
          </button>
          <button
            type="button"
            className="msw-self msw-account"
            title={[self?.displayName, session.membership.tenantName].filter(Boolean).join(' · ')}
            aria-label={
              self?.displayName
                ? `내 프로필 · ${Array.from(self.displayName).slice(-2).join('')}`
                : '내 프로필'
            }
            aria-haspopup="dialog"
            onClick={() => showMore('profile')}
          >
            {self ? (
              <MemberAvatar memberId={me} name={self.displayName} size={39} />
            ) : (
              <UserRound size={22} aria-hidden />
            )}
          </button>
        </nav>
        {more === 'profile' && (
          <MyProfile
            client={client}
            timeZone={session.timeZone}
            person={self}
            revision={version.directory + version.presence}
            listed={members.error ? undefined : members.revision}
            belongs={(directory && self && groupsOf(directory, self)) || '소속 팀 없음'}
            close={() => showMore(undefined)}
            leave={openFromMenu}
            onAfterClose={afterClose}
            onStatus={() => openStatus(true)}
            onAccount={() => onAccount(self)}
            onLogout={onLogout}
            onSaved={() => refresh('presence.changed')}
          />
        )}
        {more === 'menu' && (
          <Modal
            open
            onOpenChange={() => showMore(undefined)}
            title="더보기"
            width="narrow"
            onAfterClose={afterClose}
          >
            <div className="msw-form msw-more-menu">
              <Button
                variant="ghost"
                className="msw-mine"
                onClick={() => openFromMenu(() => showMore('profile'))}
              >
                {self && <MemberAvatar memberId={me} name={self.displayName} size={40} />}
                <span>
                  <strong>{self?.displayName}</strong>
                  <small>내 프로필</small>
                </span>
                <PresenceText presence={self?.presence} timeZone={session.timeZone} />
                <ChevronRight size={18} aria-hidden />
              </Button>
              {inRoom && !inbox.open && (
                <Button
                  variant="ghost"
                  onClick={() => openFromMenu(inbox.toggle)}
                  aria-description={bell['aria-description']}
                >
                  <Bell size={18} />
                  알림
                  {indicator}
                </Button>
              )}
              {extras.map((id) => {
                const { text, icon: Icon } = areas[id]
                return (
                  <Button
                    key={id}
                    variant="ghost"
                    aria-description={unreadLabel(unread[id])}
                    onClick={() => openFromMenu(() => openExtra(id))}
                  >
                    <Icon size={18} />
                    {text}
                    <UnreadCount count={unread[id] ?? 0} />
                  </Button>
                )
              })}
              <hr />
              {canManage && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    openAdmin()
                    showMore(undefined)
                  }}
                >
                  <ExternalLink size={18} /> 관리자 시스템
                </Button>
              )}
              <Button variant="ghost" onClick={() => openFromMenu(() => settings())}>
                <Settings size={18} />
                개인 설정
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
              refresh('presence.changed')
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
                onReview={(id) => {
                  inbox.close()
                  openAdmin(id)
                }}
                openApproval={openApproval}
                openMail={(id) => showMail({ ...inboxView, id })}
                openAttendance={() => {
                  visitLink((previous) => previous + 1)
                  setArea('attendance')
                }}
                onSettings={() => settings('알림')}
              />
            )}
            <div className="msw-content">
              {area === 'home' && (
                <main className="msw-section">
                  <Home
                    client={client}
                    session={session}
                    revision={version.work + version.mail}
                    kept={kept}
                    showWork={showWork}
                    openApproval={openApproval}
                    openCalendar={openCalendar}
                    openMail={(id) => showMail({ ...inboxView, ...(id ? { id } : {}) })}
                  />
                </main>
              )}
              {area === 'approvals' && (
                <main className="msw-section">
                  <Approvals key={linkVisit} client={client} session={session} initialApprovalId={approval} />
                </main>
              )}
              {area === 'calendar' && (
                <CompanyCalendar
                  key={linkVisit}
                  directory={directory}
                  revision={version.work}
                  refresh={refresh}
                  kept={kept}
                  initial={companyEvent}
                />
              )}
              {area === 'attendance' && (
                <main className="msw-section">
                  <Attendance key={linkVisit} client={client} session={session} />
                </main>
              )}
              {area === 'mail' && (
                <Mail
                  directory={directory}
                  counts={mailCounts}
                  revision={version.mail}
                  refresh={refresh}
                  view={mailView}
                  show={showMail}
                  saved={keepMail}
                  deliveries={deliveries}
                  back={leaveMail}
                />
              )}
              {area === 'drive' && (
                <Drive
                  directory={directory}
                  uploads={uploads}
                  view={driveView}
                  show={showDrive}
                  sharing={version.drive}
                />
              )}
              {area === 'directory' && (
                <AddressBook
                  directory={directory}
                  start={startDirect}
                  startGroup={setRoomDialog}
                  myProfile={() => showMore('profile')}
                  groups={memberGroups.rows}
                  groupError={!!memberGroups.error}
                  retryGroups={retryGroups}
                />
              )}
              {area === 'chat' && (
                <Chat
                  linkVisit={linkVisit}
                  inboxOpen={inbox.open}
                  more={() => showMore('menu')}
                  outbox={outbox}
                  directory={directory}
                  rooms={rooms}
                  allRooms={roomRows ?? []}
                  acknowledgeRead={acknowledgeRead}
                  roomId={roomId}
                  lastRoom={() => localStorage.getItem(roomKey)}
                  target={target}
                  enter={enter}
                  newRoom={() => setRoomDialog('new')}
                  startDirect={startDirect}
                  myProfile={() => showMore('profile')}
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
                  description="관리자에게 권한을 요청해 주세요."
                />
              )}
            </div>
            {roomDialog && (
              <NewRoom
                directory={directory}
                groups={memberGroups.rows}
                groupError={!!memberGroups.error}
                retryGroups={retryGroups}
                preset={roomDialog === 'new' ? undefined : roomDialog}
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
    </PhotoProvider>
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
  myProfile,
  start,
  startGroup,
}: GroupList & {
  directory: Directory
  myProfile: () => void
  start: (person: Member) => Promise<void>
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
                  <button type="button" onClick={() => (member.id === me ? myProfile() : choose(member.id))}>
                    <MemberAvatar memberId={member.id} name={member.displayName} />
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
        <MemberProfile directory={directory} person={person} close={() => choose('')} chat={start} />
      )}
    </>
  )
}

function NewRoom({
  directory,
  preset,
  groups,
  groupError,
  retryGroups,
  close,
  enter,
}: GroupList & {
  directory: Directory
  preset?: GroupRoom
  close: () => void
  enter: (id: string) => void
}) {
  const [selection, setSelection] = useState<string[]>(preset?.memberIds ?? [])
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
    : !!title.trim() || selection.length > 0
  const guard = useDiscardGuard('draft', { unsaved })
  const blocked = waiting || !selected.length
  // An unnamed group shows the other participants, as the room list will.
  const autoName = autoRoomName(selected.map((m) => m.displayName))
  return (
    <Modal
      title="새 대화"
      open
      onOpenChange={() => {
        if (!action.busy) guard.request(close)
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
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close)}>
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
