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
  SearchField,
  Tabs,
} from '@mingle/ui'
import { type OrgNode, OrgTree } from '@mingle/ui/patterns/people'
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Columns3,
  ContactRound,
  ExternalLink,
  LockKeyhole,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  Network,
  Search,
  Settings2,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Client, live } from './api'
import { Approvals } from './business'
import { alertFor, Loading, read, Starting, submitted, useAction, useDiscardGuard } from './controls'
import { Inbox, useInbox } from './inbox'
import { Attendance, HR } from './staff'
import { Chat, useOutbox } from './workspace-chat'
import {
  avatarTone,
  type Directory,
  groupsOf,
  type Member,
  matches,
  type Room,
  type Team,
  useRows,
} from './workspace-data'
import { TaskEditor, useCommand } from './workspace-editors'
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

const views = [
  { id: 'chat', text: '대화', icon: MessagesSquare },
  { id: 'tasks', text: '업무', icon: Columns3 },
  { id: 'directory', text: '주소록', icon: ContactRound },
  { id: 'approvals', text: '결재', icon: ClipboardCheck },
  { id: 'attendance', text: '근태·휴가', icon: Clock3 },
] as const

type Area = (typeof views)[number]['id'] | 'hr'

// Browser history has only a per-mount nonce, step and screen type.
// Keep room IDs in this session's memory, outside URLs and history state.
function MemberWorkspace({ client, workViews, session, onLogout, onRevoked, onAccount }: WorkspaceProps) {
  const { openPreferences, options } = usePreferences()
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
  function setArea(next: Area, retainInbox = false) {
    if (!retainInbox) inbox.close()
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
  const [team, setTeam] = useState(() => workViews.lastTeam ?? '')
  const [roomDialog, setRoomDialog] = useState<Member | 'new'>()
  const [convert, setConvert] = useState<string>()
  const [created, setCreated] = useState<Schema['Task']>()
  const [version, update] = useState({ directory: 0, chat: 0, work: 0, notices: 0 })
  const refresh = useCallback((type: string) => {
    if (['ready', 'approval.changed', 'leave.changed', 'settings.changed'].includes(type))
      window.dispatchEvent(new Event('mingle:business'))
    const all = ['ready', 'permissions.changed', 'settings.changed'].includes(type)
    update((v) => ({
      notices: v.notices + 1,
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
  function openAdmin() {
    // Keep the conversation and any unsent attachments in this tab.
    window.open('/admin', '_blank', 'noopener,noreferrer')
  }
  const members = useRows<Member>(client, '/members?limit=100', version.directory)
  const teams = useRows<Team>(client, '/teams', version.directory)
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
  const rooms = { ...roomList, rows: roomRows }
  useEffect(
    () =>
      live(
        client,
        (type, event) => {
          if (type === 'room.changed' && event?.readSeq !== undefined) {
            acknowledgeRead(event.resourceId, event.readSeq)
          } else refresh(type)
        },
        onRevoked,
      ),
    [client, refresh, acknowledgeRead, onRevoked],
  )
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
  const me = session.membership.membershipId
  const self = members.rows?.find((person) => person.id === me)
  const directory =
    members.rows && teams.rows
      ? {
          client,
          session,
          members: members.rows,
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
  function showWork(next: WorkDestination, fromInbox = false) {
    visitLink((previous) => previous + 1)
    setTeam(next.teamId)
    setWork(next)
    setArea('tasks', fromInbox && !!(next.task || next.event))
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
  if (!directory && !members.error && !teams.error) return <Starting />
  return (
    <div className="msw" data-inbox={inbox.open}>
      <header className="msw-mobile-bar">
        <img src={mark} width={31} height={31} alt="Mingle" />
        <strong title={session.membership.tenantName}>{session.membership.tenantName}</strong>
        <div className="msw-bell-anchor">
          <IconButton label="알림" className="msw-bell" {...bell}>
            <Bell size={19} />
          </IconButton>
          {indicator}
        </div>
      </header>
      <nav className="msw-rail mg-sidebar mg-navigation" aria-label="주 메뉴">
        <span className="msw-brand" role="img" aria-label="Mingle">
          <img src={mark} width={31} height={31} alt="" />
          <span style={{ maskImage: `url("${wordmark}")` }} />
        </span>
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
                className={id === 'attendance' ? 'msw-extra' : undefined}
                aria-current={!inbox.open && id === area ? 'page' : undefined}
                onClick={() => {
                  if (area === id) return inbox.close()
                  setWork(undefined)
                  setApproval(undefined)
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
          aria-current={!inbox.open && (area === 'hr' || area === 'attendance') ? 'page' : undefined}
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
            <div className="mx-inline">
              {self && <Avatar name={self.displayName} tone={avatarTone(me)} size={40} />}
              <strong>{self?.displayName}</strong>
              {session.membership.tenantName}
            </div>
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
              showWork={(next) => showWork(next, true)}
              onReview={openHR}
              openApproval={(id) => {
                visitLink((previous) => previous + 1)
                setApproval(id)
                setArea('approvals', true)
              }}
            />
          )}
          <div className="msw-content" inert={inbox.covered}>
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
            {area === 'attendance' && (
              <main className="msw-section">
                <Attendance client={client} session={session} />
              </main>
            )}
            {area === 'directory' && (
              <AddressBook directory={directory} start={(person) => setRoomDialog(person)} />
            )}
            {area === 'chat' && (
              <Chat
                linkVisit={linkVisit}
                inboxOpen={inbox.open}
                more={() => showMore(true)}
                outbox={outbox}
                directory={directory}
                rooms={rooms}
                acknowledgeRead={acknowledgeRead}
                roomId={roomId}
                target={target}
                enter={enter}
                newRoom={(person) => setRoomDialog(person ?? 'new')}
                connection={version.directory}
                refresh={refresh}
                convert={setConvert}
                created={created}
                showTask={() => setConvert('')}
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
              initial={roomDialog === 'new' ? undefined : roomDialog}
              close={() => setRoomDialog(undefined)}
              enter={(id) => {
                setRoomDialog(undefined)
                enter(id)
              }}
            />
          )}
          {convert !== undefined && (
            <TaskEditor
              directory={directory}
              revision={version.work}
              sourceRevision={version.chat}
              initialTeam={directory.myTeams[0]?.id ?? ''}
              task={convert ? undefined : created}
              sourceId={convert || undefined}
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

function AddressBook({ directory, start }: { directory: Directory; start: (person: Member) => void }) {
  const { teams, members, session, me } = directory
  const [teamId, select] = useState('')
  const [query, search] = useState('')
  const [selected, choose] = useState('')
  const person = members.find((m) => m.id === selected)
  const direct = useRef<Member | undefined>(undefined)
  function branch(parent: string | null): OrgNode[] {
    return teams
      .filter((team) => team.parentId === parent)
      .map((team) => ({
        id: team.id,
        name: team.name,
        count: members.filter((person) => person.teamIds.includes(team.id)).length,
        children: branch(team.id),
      }))
  }
  const visible = members.filter(
    (m) => (!teamId || m.teamIds.includes(teamId)) && matches(directory, m, query),
  )
  return (
    <>
      <main className="msw-section">
        <div className="msw-page">
          <header className="msw-top">
            <h1>주소록</h1>
            <SearchField
              label="이름, 팀, 이메일 검색"
              placeholder="이름 또는 팀 검색"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </header>
          <div className="msw-address">
            <aside className="msw-org">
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
                    children: branch(null),
                  },
                ]}
                selectedId={teamId}
                onSelect={select}
              />
            </aside>
            <section className="msw-directory">
              <div className="msw-between">
                <strong>{teams.find((item) => item.id === teamId)?.name ?? '전체 구성원'}</strong>
                <Badge>{visible.length}명</Badge>
              </div>
              {visible.map((member) => (
                <div className="msw-person" key={member.id}>
                  <button type="button" onClick={() => choose(member.id)}>
                    <Avatar name={member.displayName} tone={avatarTone(member.id)} />
                    <span>
                      <b>{member.displayName}</b>
                      {member.id === me && <Badge>나</Badge>}
                      <small>
                        {[groupsOf(directory, member) || '소속 팀 없음', member.title]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                  </button>
                  {member.id !== me && session.menus.includes('chat') && (
                    <IconButton
                      label="1:1 대화"
                      aria-description={member.displayName}
                      onClick={() => start(member)}
                    >
                      <MessageCircle size={19} />
                    </IconButton>
                  )}
                  <ChevronRight size={16} aria-hidden />
                </div>
              ))}
              {!visible.length && (
                <EmptyState
                  icon={query ? Search : UsersRound}
                  title={query ? '검색 결과가 없습니다' : '이 팀에 등록된 구성원이 없습니다'}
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
            const next = direct.current
            direct.current = undefined
            if (next) start(next)
          }}
        >
          <div className="msw-form">
            <div className="msw-profile">
              <Avatar name={person.displayName} tone={avatarTone(person.id)} size={75} />
              <h2>{person.displayName}</h2>
              <p>
                {[groupsOf(directory, person) || '소속 팀 없음', person.title].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="msw-profile-data">
              <p>
                <span>소속</span>
                <b>
                  {[session.membership.tenantName, groupsOf(directory, person)].filter(Boolean).join(' · ')}
                </b>
              </p>
              {person.workEmail && (
                <p>
                  <span>이메일</span>
                  <a
                    className="msw-link"
                    href={`mailto:${encodeURIComponent(person.workEmail).replace('%40', '@')}`}
                  >
                    {person.workEmail}
                  </a>
                </p>
              )}
              {person.workPhone && (
                <p>
                  <span>연락처</span>
                  <a className="msw-link" href={`tel:${person.workPhone.replace(/[^\d+]/g, '')}`}>
                    {person.workPhone}
                  </a>
                </p>
              )}
            </div>
            <div className="mx-actions">
              <Button variant="secondary" onClick={() => choose('')}>
                닫기
              </Button>
              {person.id !== me && session.menus.includes('chat') && (
                <Button
                  onClick={() => {
                    direct.current = person
                    choose('')
                  }}
                >
                  1:1 대화
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

function NewRoom({
  directory,
  initial,
  close,
  enter,
}: {
  directory: Directory
  initial?: Member
  close: () => void
  enter: (id: string) => void
}) {
  const [tab, setTab] = useState('1:1 대화')
  const [selection, setSelection] = useState<string[]>(initial ? [initial.id] : [])
  const [query, search] = useState('')
  const action = useAction()
  const command = useCommand()
  const group = tab === '그룹 대화'
  const [groupName, setGroupName] = useState('')
  const guard = useDiscardGuard()
  const unsaved = group && (!!groupName.trim() || selection.length > 0)
  const members = directory.members.filter((m) => m.id !== directory.me)
  const selected = members.filter((m) => selection.includes(m.id))
  const results = members.filter((m) => matches(directory, m, query) || selection.includes(m.id))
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
        className="msw-form"
        onSubmit={submitted((values) =>
          action.run(async () => {
            const otherMemberIds = selected.map((m) => m.id)
            const body: Schema['RoomInput'] = group
              ? { kind: 'group', name: read(values, 'name'), otherMemberIds }
              : { kind: 'direct', otherMemberIds }
            const room = await directory.client.request<Room>('/rooms', {
              method: 'POST',
              body,
              key: command('/rooms', body),
            })
            enter(room.id)
          }),
        )}
      >
        <Tabs
          label="대화 종류"
          items={['1:1 대화', '그룹 대화']}
          active={tab}
          onChange={(value) => {
            if (value !== tab) {
              guard.request(() => {
                setTab(value)
                setGroupName('')
                setSelection([])
                action.setError('')
              }, unsaved)
            }
          }}
        />
        {group && (
          <label htmlFor="msw-room-name">
            대화방 이름
            <Input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              required
              name="name"
              id="msw-room-name"
              pattern=".*\S.*"
            />
          </label>
        )}
        <SearchField
          label="구성원 검색"
          placeholder="이름 또는 팀 검색"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <fieldset className="msw-fields msw-pick" aria-label={group ? '초대할 구성원' : '대화 상대'}>
          {results.map((member) => {
            const details = [groupsOf(directory, member), member.title].filter(Boolean).join(' · ')
            return (
              <label className="mg-check" key={member.id}>
                <Avatar name={member.displayName} tone={avatarTone(member.id)} />
                <span>
                  <b>{member.displayName}</b>
                  {details && <small>{details}</small>}
                </span>
                <input
                  type={group ? 'checkbox' : 'radio'}
                  name="recipient"
                  value={member.id}
                  aria-label={[member.displayName, details].filter(Boolean).join(' · ')}
                  checked={selection.includes(member.id)}
                  onChange={(e) =>
                    setSelection(
                      !group
                        ? [member.id]
                        : e.target.checked
                          ? [...selection, member.id]
                          : selection.filter((id) => id !== member.id),
                    )
                  }
                />
              </label>
            )
          })}
          {!results.length && <p>{query ? '검색 결과가 없습니다.' : '대화할 수 있는 구성원이 없어요.'}</p>}
        </fieldset>
        {group && (
          <small role="status">
            {selected.length}명 선택{selected.length < 2 && ' · 최소 2명'}
          </small>
        )}
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(close, unsaved)}>
            취소
          </Button>
          <Button type="submit" loading={action.busy} disabled={selected.length < (group ? 2 : 1)}>
            대화 시작
          </Button>
        </div>
      </form>
    </Modal>
  )
}
