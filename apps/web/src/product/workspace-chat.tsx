import { kit } from '@mingle/assets'
import type { Schema } from '@mingle/contracts'
import {
  Button,
  EmptyState,
  FilePicker,
  IconButton,
  IconTile,
  Modal,
  Notice,
  SearchField,
  Tabs,
  toast,
  toastSpace,
} from '@mingle/ui'
import { Composer } from '@mingle/ui/patterns/work'
import {
  ArrowDown,
  ArrowLeft,
  BellOff,
  CircleAlert,
  Clock3,
  Ellipsis,
  Forward,
  Hash,
  Info,
  ListPlus,
  LockKeyhole,
  Megaphone,
  MessagesSquare,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Reply,
  Scan,
  Search,
  SquarePen,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { ApiError, type Client } from './api'
import { CaptureEditor, captureName, captureThumb, prepareCapture, snapshotScreen } from './capture'
import { AttachedMessage } from './chat-images'
import { alertFor, errorMessage, Loading, StatusBadge, useAction, useCommand, useNarrow } from './controls'
import { useFileDrop } from './file-drop'
import { attachmentHint, Files, type RefusedFile, RefusedFiles, sortPicked, uploadAttachment } from './files'
import { LinkedText } from './linked-text'
import { MemberAvatar } from './photos'
import { usePreferences } from './preferences'
import { holdPage } from './quiet-update'
import { UnreadCount } from './unread'
import {
  autoRoomName,
  type Directory,
  groupsOf,
  isOnDuty,
  type Member,
  type Message,
  memberLabel,
  type Room,
  type Task,
  useRefreshQueue,
  type useRows,
  wallClock,
} from './workspace-data'
import { ForwardDialog } from './workspace-forward'
import { People } from './workspace-invite'
import {
  callable,
  callsEveryone,
  EVERYONE_CONFIRM_FROM,
  MentionPicker,
  MentionText,
  mentionsMe,
} from './workspace-mention'
import { NoticeBar, type NoticePanel, RoomNotices } from './workspace-notice'
import { MemberProfile } from './workspace-profile'
import {
  type RoomDialog,
  RoomDialogs,
  RoomMenu,
  useRoomHidden,
  useRoomPreferences,
} from './workspace-room-menu'
import { ChatSearch, Excerpt, MessageSearch, type RoomHit } from './workspace-search'
import type { WorkDestination } from './workspace-tasks'

type Draft = { id: string; body: string; ids: string[]; scanning?: boolean; replyToSeq?: number }
// 캡처 첨부의 축소 이미지. 서버 파일은 다른 첨부와 같고, 미리보기만 이 탭에 둔다.
const captureThumbs = new Map<string, string>()
type EditSession = { id: string; seq: number; original: string; source: string; key: string }
type Pending = {
  roomId: string
  attachmentIds?: string[]
  replyToSeq?: number
  clientMessageId: string
  body: string
  onSaved: (message: Message) => void
  error?: string
  retryable?: boolean
  checking?: boolean
}

export function useOutbox(client: Client, refresh: (type: string) => void, connection: number) {
  const [pending, update] = useState<Pending[]>([])
  // Session-only state. The workspace unmounts on logout or permission change.
  const [drafts, modify] = useState(new Map<string, Draft>())
  function save(roomId: string, draft: Draft, update: (current: Draft) => Draft) {
    modify((all) => {
      const next = new Map(all)
      const current = next.get(roomId)
      if (current && current.id !== draft.id) return all
      next.set(roomId, update(current ?? draft))
      return next
    })
  }
  // What was typed over a message and not saved, by message. Editing that message again brings it back.
  const [edits] = useState(() => new Map<string, { source: string; text: string }>())
  // It has no field on the screen once the conversation is closed, so nothing else tells that it is there.
  useEffect(() => holdPage(() => [...edits.values()].some(({ source, text }) => text !== source)), [edits])
  const running = useRef(new Set<string>())
  const resumed = useRef(0)
  const discard = (id: string) => update((queue) => queue.filter((m) => m.clientMessageId !== id))
  function send(item: Pending) {
    update((queue) => [...queue, item])
  }
  function retry(id?: string) {
    update((queue) =>
      queue.map((m) =>
        m.retryable && (!id || m.clientMessageId === id) ? { ...m, error: undefined, checking: true } : m,
      ),
    )
  }
  useEffect(() => {
    function resume() {
      resumed.current++
      retry()
    }
    if (connection > 0) resume()
    window.addEventListener('online', resume)
    return () => window.removeEventListener('online', resume)
  }, [connection])
  const dirty =
    pending.length > 0 ||
    [...drafts.values()].some((d) => d.body.trim() || d.ids.length || d.scanning || d.replyToSeq)
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    // Per-room FIFO. A failed head blocks only its own conversation. The
    // message ID is also the idempotency key, including on every retry.
    async function process(item: Pending) {
      const { roomId, clientMessageId, body, attachmentIds, replyToSeq } = item
      const url = `/rooms/${roomId}/messages`
      const started = resumed.current
      function patch(change: Partial<Pending>) {
        update((queue) => queue.map((m) => (m.clientMessageId === clientMessageId ? { ...m, ...change } : m)))
      }
      const confirmed = async () => {
        const page = await client.request<{ items: Message[] }>(
          url + '?clientMessageId=' + encodeURIComponent(clientMessageId),
        )
        return page.items[0]
      }
      const finish = (message: Message) => {
        item.onSaved(message)
        discard(clientMessageId)
        refresh('room.changed')
      }
      try {
        if (item.checking) {
          const saved = await confirmed()
          if (saved) return finish(saved)
          patch({ checking: false })
        }
        const saved = await client.request<Message>(url, {
          method: 'POST',
          key: clientMessageId,
          body: { body, clientMessageId, attachmentIds, replyToSeq },
        })
        finish(saved)
      } catch (error) {
        const retryable = !(error instanceof ApiError) || error.status >= 500 || error.status === 429
        if (retryable) {
          patch({ checking: true })
          if (navigator.onLine) {
            const saved = await confirmed().catch(() => undefined)
            if (saved) return finish(saved)
          }
          // An online event can race a failed fetch. Don't wait for another one.
          if (started !== resumed.current && navigator.onLine) {
            patch({ checking: true, error: undefined })
            return
          }
        }
        patch({
          checking: false,
          retryable,
          error: retryable ? '연결되면 전송 여부를 확인하고 다시 시도해요.' : errorMessage(error),
        })
      } finally {
        running.current.delete(roomId)
      }
    }
    const seen = new Set<string>()
    for (const item of pending) {
      if (seen.has(item.roomId)) continue
      seen.add(item.roomId)
      if (item.error || running.current.has(item.roomId)) continue
      running.current.add(item.roomId)
      void process(item)
    }
  }, [pending, client, refresh])
  return { pending, send, retry, discard, drafts, save, edits }
}

type RoomSignals = RefObject<Set<(roomId: string) => void>>
type ChatProps = {
  inboxOpen: boolean
  linkVisit: number
  more: () => void
  directory: Directory
  rooms: ReturnType<typeof useRows<Room>>
  // Also has the direct rooms I hid: kept out of the list, found again by search.
  allRooms: Room[]
  acknowledgeRead: (roomId: string, seq: number) => void
  roomId: string
  lastRoom: () => string | null
  target?: number
  enter: (id: string, seq?: number) => void
  newRoom: () => void
  startDirect: (person: Member) => Promise<void>
  myProfile: () => void
  refresh: (type: string) => void
  connection: number
  signals: RoomSignals
  convert: (message: { id: string; line: string }) => void
  created?: Task
  showTask: () => void
  showWork: (destination: WorkDestination) => void
  outbox: ReturnType<typeof useOutbox>
}

/** A conversation that is not to notify stays off the menu and quiet in the list, unless it calls this person. */
const isQuiet = (room: Room) => room.alerts === 'off' && !room.mentioned
export const unreadTotal = (rooms: Room[] | undefined) =>
  rooms?.reduce((total, room) => total + (isQuiet(room) ? 0 : room.unreadCount), 0) ?? 0

function partner(room: Room, me: string) {
  return room.memberIds.find((memberId) => memberId !== me) ?? me
}

const partnerOf = (directory: Directory, room: Room) =>
  directory.members.find((member) => member.id === partner(room, directory.me))

function groupsOfPartner(directory: Directory, room: Room) {
  const person = partnerOf(directory, room)
  return person ? groupsOf(directory, person) : ''
}

function RoomSummary({
  directory,
  room,
  keyword = '',
  hit,
  state,
}: {
  directory: Directory
  room: Room
  keyword?: string
  hit?: RoomHit
  /** Labels for what this person left unsent. */
  state?: ReactNode
}) {
  const { session } = directory
  const preview =
    room.preview && 'deleted' in room.preview
      ? { excerpt: '삭제된 메시지예요.', at: undefined }
      : room.preview
  const local = preview?.at && wallClock(preview.at, session.timeZone)
  const today = local && wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  // The avatar beside this text is hidden from screen readers.
  const onDuty = room.kind === 'direct' && partnerOf(directory, room)?.presence?.onDuty
  return (
    <span className="msw-room-copy">
      <span>
        <span className="msw-room-name">
          <b>{keyword ? <Excerpt text={room.name} keyword={keyword} /> : room.name}</b>
          {state}
        </span>
        {onDuty && <span className="msw-sr">근무 중</span>}
        <span className="msw-room-marks">
          {room.alerts === 'off' && <BellOff size={14} role="img" aria-label="알림 꺼짐" />}
          {room.pinned && <Pin size={14} role="img" aria-label="고정됨" />}
          {room.mentioned && (
            <span className="msw-room-at" role="img" aria-label="나를 멘션한 메시지">
              @
            </span>
          )}
          {local && (
            <time dateTime={preview?.at}>
              {local.slice(0, 10) === today ? local.slice(11) : local.slice(5, 10).replace('-', '.')}
            </time>
          )}
        </span>
      </span>
      <span>
        {hit ? (
          <>
            <small>
              <Excerpt text={hit.excerpt} keyword={keyword} />
            </small>
            <small className="msw-room-count">{hit.count}건</small>
          </>
        ) : (
          <>
            <small>{preview?.excerpt}</small>
            <UnreadCount count={room.unreadCount} quiet={isQuiet(room)} />
          </>
        )}
      </span>
    </span>
  )
}

// Scroll room added under a toast does not count as unread distance.
const toBottom = (box: HTMLElement) => box.scrollHeight - box.clientHeight - box.scrollTop - toastSpace()

// Narrower windows have no space beside the messages, so the results cover them.
// Keep in step with .msw-room[data-finding] in workspace-chat.css.
const FIND_COVERS = '(max-width:1120px)'

export function Chat(props: ChatProps) {
  const { directory, rooms, allRooms, roomId, enter, newRoom, outbox } = props
  const [query, search] = useState('')
  const [filter, choose] = useState('전체')
  const [visit, revisit] = useState(0)
  const [menuError, setMenuError] = useState('')
  const narrow = useNarrow()
  const savePreferences = useRoomPreferences(directory.client, rooms.reload, setMenuError)
  const [roomDialog, setRoomDialog] = useState<{ room: Room; dialog: RoomDialog }>()
  const openRoomDialog = (room: Room, dialog: RoomDialog) => setRoomDialog({ room, dialog })
  const setHidden = useRoomHidden(directory.client, rooms.reload, setMenuError)
  // An open room stays open after hiding; only its list entry goes away.
  async function hide(item: Room) {
    setMenuError('')
    if (await setHidden(item, true))
      toast.success('대화를 숨겼어요.', {
        action: { label: '되돌리기', onClick: () => void setHidden(item, false) },
      })
  }
  // Opening a hidden room from search puts it back in the list.
  function reveal(id: string) {
    const hidden = allRooms.find((item) => item.id === id && item.hidden)
    if (hidden) void setHidden(hidden, false)
  }
  const keyword = query.trim()
  function jump(id: string, seq: number) {
    // Re-open the same match even after scrolling away to the latest message.
    revisit((n) => n + 1)
    enter(id, seq)
  }
  const alone = directory.members.every((member) => member.id === directory.me)
  const searchInput = useRef<HTMLInputElement>(null)
  const room = allRooms.find((item) => item.id === roomId)
  const list = useRef<HTMLDivElement>(null)
  const listTop = useRef(0)
  useLayoutEffect(() => {
    if (!room && list.current) {
      list.current.scrollTop = listTop.current
    }
  }, [room])
  // Searching the open conversation. Another room closes it; the text lives only in memory.
  const [find, setFind] = useState({ roomId: '', open: false, text: '' })
  const findInput = useRef<HTMLInputElement>(null)
  const findButton = useRef<HTMLButtonElement>(null)
  const finding = find.open && find.roomId === roomId
  const findText = find.text.trim()
  useEffect(() => {
    setFind((current) => (current.roomId === roomId ? current : { roomId, open: false, text: '' }))
  }, [roomId])
  // Results that cover the messages step aside for a message or room opened from anywhere.
  function uncover() {
    if (window.matchMedia(FIND_COVERS).matches) setFind((current) => ({ ...current, open: false }))
  }
  const spot = `${props.target ?? ''}:${visit}:${props.linkVisit}`
  const [shownSpot, setShownSpot] = useState(spot)
  if (spot !== shownSpot) {
    setShownSpot(spot)
    uncover()
  }
  function closeFind() {
    setFind({ roomId, open: false, text: '' })
    findButton.current?.focus({ preventScroll: true })
  }
  function toggleFind() {
    if (finding) return closeFind()
    // Focus inside the tap itself, or a phone keeps its keyboard closed.
    flushSync(() => setFind((current) => ({ ...current, roomId, open: true })))
    findInput.current?.focus({ preventScroll: true })
  }
  // A new direct room opens only if nothing else was opened while it was being made.
  const latest = useRef(0)
  const starting = useRef<{ person: string; turn: number }>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: moving anywhere, or leaving the chat, ends the wait.
  useEffect(
    () => () => {
      latest.current++
    },
    [roomId, spot],
  )
  function leaveWait() {
    latest.current++
    setMenuError('')
  }
  function openRoom(id: string) {
    leaveWait()
    reveal(id)
    uncover()
    enter(id)
  }
  // Several matches continue in that conversation's own search; a single one opens right away.
  function openHit({ roomId: id, count, seq }: RoomHit) {
    leaveWait()
    reveal(id)
    if (count === 1) return jump(id, seq)
    setFind({ roomId: id, open: true, text: keyword })
    // These results are what was asked for, so entering must not make them step aside.
    setShownSpot(`:${visit}:${props.linkVisit}`)
    enter(id)
  }
  const command = useCommand()
  async function openPerson(person: Member) {
    const direct = allRooms.find((item) => item.kind === 'direct' && item.memberIds.includes(person.id))
    if (direct) return openRoom(direct.id)
    // A second tap on the same colleague waits for the first.
    if (starting.current?.person === person.id && starting.current.turn === latest.current) return
    leaveWait()
    const turn = latest.current
    starting.current = { person: person.id, turn }
    const body: Schema['RoomInput'] = { kind: 'direct', otherMemberIds: [person.id] }
    try {
      const created = await directory.client.request<Room>('/rooms', {
        method: 'POST',
        body,
        key: command('/rooms', body),
      })
      if (turn !== latest.current) return rooms.reload()
      uncover()
      enter(created.id)
    } catch (error) {
      if (turn === latest.current) setMenuError(errorMessage(error))
    } finally {
      if (starting.current?.turn === turn) starting.current = undefined
    }
  }
  const next = rooms.rows?.find((item) => item.unreadCount > 0)
  // With nothing left to read, a wide screen shows the conversation opened last instead of an empty half.
  // After leaving or hiding it, the most recent one takes its place. A search under way stays on screen.
  const last = props.lastRoom()
  // The list still has the conversation just left until it is loaded again.
  const [gone, setGone] = useState('')
  const staying = rooms.rows?.filter((item) => item.id !== gone)
  const recent =
    !narrow && !roomId && !next && !keyword
      ? (staying?.find((item) => item.id === last) ?? staying?.[0])?.id
      : undefined
  // biome-ignore lint/correctness/useExhaustiveDependencies: enter changes with every render.
  useEffect(() => {
    if (recent) enter(recent)
  }, [recent])
  const first = alone ? (
    <h1>등록된 동료가 없어요</h1>
  ) : (
    <>
      <h1>대화를 시작해 볼까요?</h1>
      <Button onClick={() => newRoom()}>
        <Plus size={16} aria-hidden />새 대화
      </Button>
    </>
  )
  const filtered = rooms.rows?.filter((item) => filter === '전체' || item.unreadCount > 0) ?? []
  function roomRow(item: Room, hit?: RoomHit) {
    const draft = outbox.drafts.get(item.id)
    const writing =
      item.id !== roomId && draft && (draft.body.trim() || draft.replyToSeq || draft.ids.length > 0)
    const failed = outbox.pending.some((m) => m.roomId === item.id && m.error)
    const kind = item.kind
    return (
      <RoomMenu
        key={item.id}
        room={item}
        narrow={narrow}
        save={savePreferences}
        open={openRoomDialog}
        hide={hide}
      >
        <button
          type="button"
          aria-keyshortcuts={narrow ? undefined : 'Shift+F10'}
          aria-pressed={item.id === roomId}
          data-unread={item.unreadCount > 0 && !isQuiet(item)}
          title={item.name}
          aria-description={item.unreadCount > 0 ? `안 읽음 ${item.unreadCount}건` : undefined}
          onClick={() => (hit ? openHit(hit) : openRoom(item.id))}
        >
          {kind === 'group' ? (
            <IconTile icon={Hash} />
          ) : (
            <span aria-hidden>
              <MemberAvatar
                memberId={partner(item, directory.me)}
                name={item.name}
                onDuty={partnerOf(directory, item)?.presence?.onDuty}
              />
            </span>
          )}
          <RoomSummary
            key={`${item.id}:${item.version}:${item.lastSeq}`}
            keyword={keyword}
            hit={hit}
            directory={directory}
            room={item}
            state={
              <>
                {writing && <StatusBadge name="작성 중" />}
                {failed && <StatusBadge name="전송 대기" />}
              </>
            }
          />
        </button>
      </RoomMenu>
    )
  }
  return (
    <>
      <aside className="msw-side msw-rooms" data-chosen={!!room}>
        <div className="msw-between">
          <h2>대화</h2>
          <IconButton label="새 대화" onClick={() => newRoom()}>
            <SquarePen size={19} />
          </IconButton>
        </div>
        <SearchField
          ref={searchInput}
          label="구성원·대화방·메시지 검색"
          maxLength={100}
          value={query}
          autoComplete="off"
          onChange={(e) => {
            search(e.target.value)
            setMenuError('')
          }}
          clear={() => {
            search('')
            setMenuError('')
            searchInput.current?.focus()
          }}
        />
        {!keyword && (
          <Tabs
            label="대화 읽음 상태"
            items={['전체', '안 읽음']}
            counts={{ '안 읽음': unreadTotal(rooms.rows) }}
            active={filter}
            onChange={(value) => {
              choose(value)
              if (value === '안 읽음' && next) enter('')
            }}
          />
        )}
        <div
          className="msw-room-list"
          ref={list}
          onScroll={(e) => {
            if (e.currentTarget.clientHeight) listTop.current = e.currentTarget.scrollTop
          }}
        >
          {!rooms.rows ? (
            <Loading {...rooms} />
          ) : (
            <>
              {rooms.error && !room && <RoomRefreshNotice rooms={rooms} />}
              {menuError && (
                <Notice tone="danger">
                  <span>{menuError}</span>
                  <IconButton label="안내 닫기" onClick={() => setMenuError('')}>
                    <X size={16} />
                  </IconButton>
                </Notice>
              )}
              {keyword ? (
                <ChatSearch
                  key={JSON.stringify([directory.me, props.connection, keyword])}
                  directory={directory}
                  rooms={allRooms}
                  keyword={keyword}
                  revision={rooms.revision}
                  openPerson={openPerson}
                  row={roomRow}
                />
              ) : (
                <>
                  {(['pinned', 'group', 'direct'] as const).map((section) => {
                    // Pinned rooms move to their own section above both kinds.
                    const group = filtered.filter((item) =>
                      section === 'pinned' ? item.pinned : !item.pinned && item.kind === section,
                    )
                    if (!group.length) return null
                    return (
                      <section key={section}>
                        <h3>
                          {section === 'pinned' ? '고정' : section === 'group' ? '그룹 대화' : '1:1 대화'}
                        </h3>
                        {group.map((item) => roomRow(item))}
                      </section>
                    )
                  })}
                  {!filtered.length &&
                    (narrow && !rooms.rows.length ? (
                      <div className="msw-first">{first}</div>
                    ) : (
                      <p>{filter !== '전체' ? '안 읽은 메시지가 없어요.' : '참여한 대화방이 없어요.'}</p>
                    ))}
                </>
              )}
            </>
          )}
        </div>
        {roomDialog && (
          <RoomDialogs
            client={directory.client}
            room={rooms.rows?.find((item) => item.id === roomDialog.room.id) ?? roomDialog.room}
            dialog={roomDialog.dialog}
            me={directory.me}
            autoName={autoRoomName(
              (rooms.rows?.find((item) => item.id === roomDialog.room.id) ?? roomDialog.room).memberIds
                .filter((id) => id !== directory.me)
                .map((id) => memberLabel(directory, id))
                .sort(),
            )}
            save={savePreferences}
            open={openRoomDialog}
            hide={hide}
            close={() => setRoomDialog(undefined)}
            changed={rooms.reload}
            left={(id) => {
              setGone(id)
              if (id === roomId) enter('')
              rooms.reload()
            }}
          />
        )}
      </aside>
      {room ? (
        // The panel stays outside Conversation, which remounts for every jump to a message.
        <div className="msw-room" data-finding={finding}>
          <Conversation
            finding={finding}
            toggleFind={toggleFind}
            findButton={findButton}
            key={`${room.id}:${spot}`}
            {...props}
            room={room}
            jump={jump}
          />
          {finding && (
            <aside
              className="msw-find msw-rooms"
              aria-label="이 대화에서 검색"
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
                e.preventDefault()
                closeFind()
              }}
            >
              <div className="msw-find-bar">
                <SearchField
                  ref={findInput}
                  label="이 대화에서 검색"
                  maxLength={100}
                  value={find.text}
                  autoComplete="off"
                  onChange={(e) => setFind({ roomId, open: true, text: e.target.value })}
                />
                <IconButton label="검색 닫기" onClick={closeFind}>
                  <X size={19} />
                </IconButton>
              </div>
              {findText && (
                <MessageSearch
                  key={JSON.stringify([directory.me, props.connection, room.id, findText])}
                  directory={directory}
                  roomId={room.id}
                  keyword={findText}
                  revision={rooms.revision}
                  jump={jump}
                  selected={props.target}
                />
              )}
            </aside>
          )}
        </div>
      ) : (
        <main className="msw-main msw-intro">
          {rooms.rows && (next || !rooms.rows.length) && (
            <section className="msw-start">
              <img src={kit} alt="" width={245} />
              {next ? (
                <>
                  <h1>안 읽은 대화가 있어요</h1>
                  <Button onClick={() => enter(next.id)}>
                    <MessagesSquare size={17} />새 메시지 읽기
                  </Button>
                </>
              ) : (
                first
              )}
            </section>
          )}
        </main>
      )}
    </>
  )
}

function RoomRefreshNotice({ rooms }: { rooms: ChatProps['rooms'] }) {
  return (
    <div className="msw-room-refresh">
      <Notice tone="warning">
        <span>{rooms.loading ? '대화 목록을 다시 불러오고 있어요.' : '대화 목록을 갱신하지 못했어요.'}</span>
        <Button size="sm" variant="secondary" disabled={rooms.loading} onClick={rooms.reload}>
          {rooms.loading ? '불러오는 중…' : '다시 시도'}
        </Button>
      </Notice>
    </div>
  )
}

// Only a change fully explained by new sequences can append to the current
// window. Existing message changes and reconnects revalidate the whole window.
const windowSize = 60
type History = {
  rows: Message[]
  after: number
  through: number
  connection: number
  version?: number
  last: number
}
function useMessages(client: Client, room: Room, connection: number, signals: RoomSignals, target?: number) {
  const [{ after, until }, setRange] = useState(() => {
    const focus = target ?? (room.unreadCount > 0 ? room.readSeq + 1 : room.lastSeq)
    const old = focus <= room.lastSeq - windowSize
    const start = Math.max(0, (old ? focus : room.lastSeq) - (old ? 10 : windowSize))
    return { after: start, until: old ? start + windowSize : undefined }
  })
  const through = Math.min(until ?? room.lastSeq, room.lastSeq)
  const snapshot = useRef<History>(undefined)
  const [state, setState] = useState<History>()
  const [error, fail] = useState('')
  const [retry, again] = useState(0)
  const { id, lastSeq } = room
  const version = room.messageVersion ?? room.version
  const enqueue = useRefreshQueue(
    client,
    JSON.stringify([id, after, until, retry, version === undefined ? null : version - lastSeq]),
    connection,
  )
  const read = useCallback(
    async (cursor: number, limit: number, signal: AbortSignal) =>
      (
        await client.request<{ items: Message[] }>(
          `/rooms/${id}/messages?afterSeq=${cursor}&limit=${limit}&includeOwnIds=true`,
          { signal },
        )
      ).items,
    [client, id],
  )
  // Read the tail as soon as the room changes. The room list still decides
  // whether it may be appended, and anything missing is requested as usual.
  // A reconnect drops a read that may have stalled with the old connection.
  type Tail = { after: number; pending: boolean; items?: Promise<Message[] | undefined> }
  const ahead = useRef<Tail>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new connection cancels the read
  useEffect(() => {
    const rooms = signals.current
    const stop = new AbortController()
    const start = (roomId: string) => {
      const current = snapshot.current
      if (roomId !== id || !current || current.through < current.last || ahead.current?.pending) return
      const tail: Tail = { after: current.through, pending: true }
      tail.items = read(current.through, windowSize, stop.signal)
        .catch(() => undefined)
        .finally(() => {
          tail.pending = false
        })
      ahead.current = tail
    }
    rooms.add(start)
    return () => {
      rooms.delete(start)
      stop.abort()
      ahead.current = undefined
    }
  }, [id, read, signals, connection])
  useEffect(() => {
    void enqueue(async (signal) => {
      const current = snapshot.current
      const unchanged =
        current &&
        current.version !== undefined &&
        version !== undefined &&
        current.connection === connection &&
        lastSeq >= current.last &&
        version - current.version === lastSeq - current.last
      const append = unchanged && current.after === after && through >= current.through
      const prepend = unchanged && current.after > after && through === current.through
      try {
        const page: Message[] = []
        const end = prepend ? current.after : through
        let cursor = append ? current.through : after
        const fits = (m: Message) => m.seq > cursor && m.seq <= end
        if (append && cursor < end && ahead.current?.after === cursor) {
          const items = (await ahead.current.items)?.filter(fits) ?? []
          if (signal.aborted) return
          page.push(...items)
          cursor = items.at(-1)?.seq ?? cursor
        }
        while (cursor < end) {
          const batch = (await read(cursor, Math.min(100, end - cursor), signal)).filter(fits)
          const last = batch.at(-1)?.seq
          if (!last) break
          page.push(...batch)
          cursor = last
        }
        if (signal.aborted) return
        const rows = append ? [...current.rows, ...page] : prepend ? [...page, ...current.rows] : page
        const result = { rows, after, through, connection, version, last: lastSeq }
        snapshot.current = result
        setState(result)
        fail('')
      } catch (e) {
        if (signal.aborted) return
        snapshot.current = undefined
        setState(undefined)
        fail(errorMessage(e))
      }
    })
  }, [read, version, lastSeq, after, until, through, connection, retry, enqueue])
  const rows = state?.rows
  const busy = state?.after !== after || state?.through !== through
  return {
    rows,
    error,
    busy,
    reload: () => again((n) => n + 1),
    older:
      after > 0 && rows?.[0]?.seq === after + 1
        ? () => setRange({ after: Math.max(0, after - windowSize), until })
        : undefined,
    newer:
      through < lastSeq
        ? () => setRange({ after, until: through + windowSize >= lastSeq ? undefined : through + windowSize })
        : undefined,
    latest: () => setRange({ after: Math.max(0, lastSeq - windowSize), until: undefined }),
  }
}

const calendarDay = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full', timeZone: 'UTC' })
// Mirrors the server's EDIT_WINDOW_HOURS for both edit and delete. The server remains the authority.
const EDIT_WINDOW = 24 * 60 * 60 * 1000

const timeLabel = (local: string) => local.slice(11)

// An unsent message stays where it was written. A failed one opens its
// choices from the icon beside it; later ones wait behind it.
function PendingMessage({
  client,
  onResize,
  entry,
  author,
  status,
  retry,
  discard,
  edit,
  focusComposer,
}: {
  client: Client
  onResize: () => void
  entry: Pending
  author: string
  status: string
  retry: () => void
  discard: () => void
  /** Returns false when it asked first, so the confirmation keeps the focus. */
  edit?: () => boolean
  focusComposer: () => void
}) {
  const after = useRef<() => unknown>(undefined)
  const failed = !!entry.error
  return (
    <div className="msw-outgoing" data-state={failed ? 'failed' : 'waiting'}>
      <AttachedMessage
        client={client}
        ids={entry.attachmentIds}
        automatic={entry.body === fileBody(entry.attachmentIds)}
        onResize={onResize}
        mine
        author={author}
        time={
          failed ? (
            <span className="msw-send-error" role="alert">
              {entry.error}
            </span>
          ) : (
            <span className="msw-sending" role="status">
              <Clock3 size={15} aria-hidden />
              <span className="msw-sr">{status}</span>
            </span>
          )
        }
        actions={
          failed && (
            <div className="msw-message-actions">
              <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger
                  type="button"
                  className="mg-icon msw-send-failed"
                  aria-label="전송 실패, 메뉴 열기"
                >
                  <CircleAlert size={20} />
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    className="msw-message-menu"
                    onCloseAutoFocus={(e) => {
                      // A choice that removes this icon moves focus to the composer.
                      const next = after.current
                      after.current = undefined
                      if (!next) return
                      if (next() === false) return
                      e.preventDefault()
                      focusComposer()
                    }}
                    sideOffset={4}
                    collisionPadding={8}
                    align="start"
                  >
                    {entry.retryable && (
                      <DropdownMenu.Item onSelect={() => (after.current = retry)}>
                        <RefreshCw size={16} />
                        다시 보내기
                      </DropdownMenu.Item>
                    )}
                    {edit && (
                      <DropdownMenu.Item onSelect={() => (after.current = edit)}>
                        <Pencil size={16} />
                        수정
                      </DropdownMenu.Item>
                    )}
                    <DropdownMenu.Item className="msw-menu-danger" onSelect={() => (after.current = discard)}>
                      <Trash2 size={16} />
                      삭제
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>
          )
        }
      >
        <LinkedText text={entry.body} />
      </AttachedMessage>
    </div>
  )
}

/** How many files one message holds. */
const attachmentCount = 5
const fileBody = (ids: string[] = []) => `첨부파일 ${ids.length}개`

function MessageEditor({
  directory,
  room,
  original,
  source,
  typed,
  keep,
  requireModifier,
  cancel,
  save,
}: {
  directory: Directory
  room: Room
  original: string
  source: string
  typed?: string
  keep: (text: string) => void
  requireModifier: boolean
  cancel: () => void
  save: (body: string, key: string) => Promise<void>
}) {
  const action = useAction()
  const [text, change] = useState(typed ?? original)
  function setText(next: string) {
    change(next)
    keep(next)
  }
  const attempt = useRef<{ body: string; key: string } | undefined>(undefined)
  function close() {
    if (!action.busy) cancel()
  }
  function submit(body: string) {
    if (body === original) {
      close()
      return
    }
    void action.run(async () => {
      // A lost response can leave the save committed. Retry the same command.
      const previous = attempt.current
      const key = previous?.body === body ? previous.key : crypto.randomUUID()
      attempt.current = { body, key }
      try {
        await save(body, key)
      } catch (error) {
        setText(body)
        throw error
      }
    })
  }
  return (
    <>
      {alertFor(action.error)}
      <MentionPicker directory={directory} room={room} text={text} setText={setText}>
        <Composer
          quote={
            <div className="msw-answer">
              <div role="status">
                <b className="msw-row">
                  <Pencil size={15} aria-hidden />
                  메시지 수정
                </b>
                <span>{source}</span>
              </div>
              <IconButton label="수정 취소" onClick={close}>
                <X size={18} />
              </IconButton>
            </div>
          }
          placeholder="수정할 내용"
          requireModifier={requireModifier}
          submitLabel="저장"
          onCancel={close}
          tools={
            <>
              <IconButton
                label="파일 첨부"
                aria-description="메시지 수정 중에는 첨부를 변경할 수 없어요."
                disabled
              >
                <Paperclip size={20} />
              </IconButton>
              {text.trim() || action.busy ? (
                <small className="msw-edit-hint">Esc 키로 취소</small>
              ) : (
                <small className="msw-edit-hint" data-error="true" role="status">
                  내용을 입력해 주세요. 지우려면 메시지 삭제를 이용해요.
                </small>
              )}
            </>
          }
          disabled={action.busy}
          draftText={text}
          onDraftChange={setText}
          onSend={submit}
        />
      </MentionPicker>
    </>
  )
}

function Conversation({
  directory,
  inboxOpen,
  room,
  rooms,
  acknowledgeRead,
  connection,
  signals,
  refresh,
  target,
  enter,
  startDirect,
  myProfile,
  created,
  convert,
  showTask,
  showWork,
  outbox,
  jump,
  more,
  finding,
  toggleFind,
  findButton,
}: ChatProps & {
  finding: boolean
  toggleFind: () => void
  findButton: RefObject<HTMLButtonElement | null>
  room: Room
  jump: (id: string, seq: number) => void
}) {
  const { client, session, me } = directory
  const { options } = usePreferences()
  const messages = useMessages(client, room, connection, signals, target)
  const [firstUnread] = useState(room.unreadCount > 0 ? room.readSeq + 1 : undefined)
  const anchor = useRef<{ seq: number; top: number }>(undefined)
  const scroll = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  // A browser may clamp scrollTop and fire scroll before ResizeObserver runs.
  // Remember a message, not just a pixel offset that depends on line wrapping.
  const reading = useRef<{ node: HTMLElement; offset: number }>(undefined)
  const viewport = useRef({ width: 0, height: 0 })
  const restored = useRef<number>(undefined)
  const lastTop = useRef(0)
  const [below, setBelow] = useState(false)
  const newer = useRef(false)
  useLayoutEffect(() => {
    newer.current = !!messages.newer
  }, [messages.newer])
  function remember(box: HTMLElement) {
    reading.current = undefined
    // At the beginning, preserve scrollTop zero and let the responsive padding change.
    if (pinned.current || box.scrollTop <= 0) return
    const top = box.getBoundingClientRect().top
    const children = box.children
    let low = 0
    let high = children.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (children[mid].getBoundingClientRect().bottom <= top) low = mid + 1
      else high = mid
    }
    const node = children[low] as HTMLElement | undefined
    if (node?.dataset.seq) reading.current = { node, offset: node.getBoundingClientRect().top - top }
  }
  // Keep the reader's place when the window or a message above changes height.
  function settle(resized = false) {
    const box = scroll.current
    if (!box) return
    // The scroll event comes a frame late. A reader who has just moved must not be pulled back.
    // A browser that clamps scrollTop also lowers it, but always leaves it at the bottom.
    const same = box.clientWidth === viewport.current.width && box.clientHeight === viewport.current.height
    const up = box.scrollTop < lastTop.current && toBottom(box) > 24
    const down = !pinned.current && box.scrollTop > lastTop.current
    if (same && (up || down)) {
      pinned.current = down && !newer.current && toBottom(box) <= 24
      remember(box)
    }
    viewport.current = { width: box.clientWidth, height: box.clientHeight }
    const prior = reading.current
    if (pinned.current) box.scrollTop = box.scrollHeight
    else if (prior && box.contains(prior.node)) {
      const rect = prior.node.getBoundingClientRect()
      const offset = Math.max(prior.offset, 1 - rect.height)
      const before = box.scrollTop
      box.scrollTop += rect.top - box.getBoundingClientRect().top - offset
      if (box.scrollTop !== before) restored.current = box.scrollTop
    }
    // While editing, keep the highlighted bubble in view when the width or composer changes.
    // An image arriving must not do this: the reader may have scrolled up to look at something.
    if (resized)
      box.querySelector('[data-editing="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    lastTop.current = box.scrollTop
    // position() skips the scroll a resize causes, so recheck 최신 메시지 against the
    // restored position. Reading stays where it was; only the button follows the 24px rule.
    if (!pinned.current) setBelow(newer.current || toBottom(box) > 24)
  }
  useLayoutEffect(() => {
    const box = scroll.current
    if (!box) return
    const resize = new ResizeObserver(() => settle(true))
    resize.observe(box)
    return () => resize.disconnect()
  }, [])
  const jumped = useRef<number>(undefined)
  const [participants, showPeople] = useState(false)
  const [profile, showProfile] = useState<Member>()
  const [removing, remove] = useState<string>()
  const [forwarding, forward] = useState<Extract<Message, { deleted: false }>>()
  const [noticePanel, showNotice] = useState<NoticePanel>()
  const narrow = useNarrow()
  const deletion = useAction()
  const afterMenu = useRef<(() => void) | undefined>(undefined)
  // Editing reuses the composer. The unsent draft stays in the outbox and returns on cancel.
  const { edits: typedEdits } = outbox
  const [editing, setEditing] = useState<EditSession>()
  const activeEdit = useRef<EditSession | undefined>(undefined)
  const [messageError, setMessageError] = useState('')
  const [replacing, setReplacing] = useState<Pending>()
  const [edited, setEdited] = useState<Map<string, Extract<Message, { deleted: false }>>>(() => new Map())
  const [blank] = useState<Draft>(() => ({ id: crypto.randomUUID(), body: '', ids: [] }))
  const draft = outbox.drafts.get(room.id) ?? blank
  const { id: draftId, ids: fileIds, replyToSeq } = draft
  const footer = useRef<HTMLElement>(null)
  const original = messages.rows?.find((row) => row.seq === replyToSeq)
  // Drafts keep only a sequence number. If the source has scrolled outside the
  // window, retrieve it again rather than keeping a stale copy after deletion.
  const [attempt, retrySource] = useState(0)
  const [outside, setOutside] = useState<{ seq: number; message?: Message; error?: string }>()
  useEffect(() => {
    if (!replyToSeq || original) {
      setOutside(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    void client
      .request<{ items: Message[] }>(`/rooms/${room.id}/messages?afterSeq=${replyToSeq - 1}&limit=1`, {
        signal,
      })
      .then(({ items }) => {
        if (!signal.aborted)
          setOutside({ seq: replyToSeq, message: items.find((item) => item.seq === replyToSeq) })
      })
      .catch((e) => {
        if (!signal.aborted) setOutside({ seq: replyToSeq, error: errorMessage(e) })
      })
    return () => controller.abort()
  }, [replyToSeq, original, client, room.id, room.version, connection, attempt])
  const external = outside?.seq === replyToSeq ? outside : undefined
  const source = original ?? external?.message
  // Posting from a message copies its text right away; the notice line shows the result.
  async function postNotice(messageId: string) {
    try {
      await client.request(`/rooms/${room.id}/notices`, { method: 'POST', body: { messageId } })
      toast.success('공지로 등록했어요.')
      refresh('room.changed')
    } catch (error) {
      toast.error(errorMessage(error), {
        action: { label: '다시 시도', onClick: () => void postNotice(messageId) },
      })
    }
  }
  // A rejected message was never stored, so its id is free again. Reusing it keeps the
  // uploaded files, and an upload still running for the old draft drops its result.
  function restore(entry: Pending) {
    setOutside(undefined)
    outbox.save(room.id, draft, () => ({
      id: entry.clientMessageId,
      body: entry.body === fileBody(entry.attachmentIds) ? '' : entry.body,
      ids: entry.attachmentIds ?? [],
      replyToSeq: entry.replyToSeq,
    }))
    outbox.discard(entry.clientMessageId)
  }
  function reply(seq?: number) {
    setOutside(undefined)
    // The reply takes the composer. What was typed stays with the message and returns on the next edit.
    if (activeEdit.current) flushSync(leaveEdit)
    outbox.save(room.id, draft, (current) => ({ ...current, replyToSeq: seq }))
    requestAnimationFrame(() => footer.current?.querySelector('textarea')?.focus({ preventScroll: true }))
  }
  function focusComposer() {
    requestAnimationFrame(() => footer.current?.querySelector('textarea')?.focus({ preventScroll: true }))
  }
  /** Text typed before the message changed elsewhere would undo that change, so it is not offered again. */
  function typedFor(target: EditSession) {
    const kept = typedEdits.get(target.id)
    return kept?.source === target.source ? kept.text : undefined
  }
  function leaveEdit() {
    activeEdit.current = undefined
    setEditing(undefined)
  }
  function startEdit(message: Extract<Message, { deleted: false }>) {
    setMessageError('')
    // 글 없이 보낸 첨부의 ‘첨부파일 N개’는 쓴 글이 아니므로 빈 칸에서 시작한다.
    const original = message.body === fileBody(message.attachmentIds) ? '' : message.body
    const session = {
      id: message.id,
      seq: message.seq,
      original,
      source: message.body,
      key: crypto.randomUUID(),
    }
    activeEdit.current = session
    // On a slow device the next frame can come before React swaps the input.
    flushSync(() => setEditing(session))
    focusComposer()
    // The edit banner grows the composer. Keep the highlighted bubble visible above it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        scroll.current
          ?.querySelector(`[data-seq="${message.seq}"]`)
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      ),
    )
  }
  const editedRow = editing && messages.rows?.find((row) => row.seq === editing.seq)
  useEffect(() => {
    if (!editedRow?.deleted) return
    if (activeEdit.current) typedEdits.delete(activeEdit.current.id)
    activeEdit.current = undefined
    setEditing(undefined)
    setMessageError('삭제된 메시지는 수정할 수 없어요.')
  }, [editedRow?.deleted, typedEdits])
  function closeEdit(target: EditSession, error = '') {
    typedEdits.delete(target.id)
    if (activeEdit.current !== target) return
    flushSync(() => {
      leaveEdit()
      setMessageError(error)
    })
    focusComposer()
  }
  async function saveEdit(target: EditSession, body: string, key: string) {
    try {
      const message = await client.request<Message>(`/rooms/${room.id}/messages/${target.id}`, {
        method: 'PATCH',
        body: { body },
        key,
      })
      if (!message.deleted)
        setEdited((items) => {
          const previous = items.get(message.id)?.editedAt
          if (previous && (!message.editedAt || previous >= message.editedAt)) return items
          return new Map(items).set(message.id, message)
        })
      closeEdit(target)
      refresh('room.changed')
    } catch (e) {
      if (!(e instanceof ApiError) || ![403, 404, 409].includes(e.status)) throw e
      closeEdit(target, e.message)
      refresh('room.changed')
    }
  }
  function setFiles(update: (ids: string[]) => string[]) {
    outbox.save(room.id, draft, (current) => ({ ...current, ids: update(current.ids) }))
  }
  const scanning = draft.scanning ?? false
  const canAttach = fileIds.length < attachmentCount && !scanning
  const [refused, setRefused] = useState<RefusedFile[]>([])
  // 작성창을 쓸 수 없으면(불러오기 전, 파일 확인 중, 답장 원문을 볼 수 없음) 캡처도 잠근다.
  const composerOff = !messages.rows || scanning || (!!replyToSeq && (!source || source.deleted))
  const [capture, setCapture] = useState<{
    canvas: HTMLCanvasElement
    scale: number
    initial?: { x: number; y: number; w: number; h: number }
  }>()
  const [preparing, setPreparing] = useState(false)
  const [captureError, setCaptureError] = useState('')
  const captureButton = useRef<HTMLButtonElement>(null)
  // 큰 방에서 @모두가 든 메시지를 보내기 전에 묻는 동안 보낼 본문을 둔다.
  const [asking, ask] = useState<string>()
  async function startCapture(keyboard: boolean) {
    if (preparing || !canAttach || composerOff) return
    setCaptureError('')
    setPreparing(true)
    try {
      const shot = await snapshotScreen()
      // 키보드로 열면 메시지 목록을 미리 골라 두고, 화살표로 옮기거나 크기를 바꾼다.
      const box = keyboard ? scroll.current?.getBoundingClientRect() : undefined
      const inset = 4
      const initial = box && {
        x: Math.max(inset, box.left),
        y: Math.max(inset, box.top),
        w: Math.min(window.innerWidth - inset, box.right) - Math.max(inset, box.left),
        h: Math.min(window.innerHeight - inset, box.bottom) - Math.max(inset, box.top),
      }
      setCapture({
        canvas: shot.canvas,
        scale: shot.scale,
        initial: initial && initial.w >= 16 && initial.h >= 16 ? initial : undefined,
      })
    } catch {
      setCaptureError('화면을 준비하지 못했어요. 다시 시도해 주세요.')
    } finally {
      setPreparing(false)
    }
  }
  /** 고르거나 놓거나 붙여넣은 파일을 하나씩 올린다. 첨부하지 못한 파일은 이유와 함께 남긴다. */
  async function attach(picked: File[]) {
    const parent = { parentType: 'messageDraft' as const, roomId: room.id, clientMessageId: draftId }
    const refuse = (file: File, problem: string) =>
      setRefused((old) => [
        ...old,
        { key: crypto.randomUUID(), name: file.name, sizeBytes: file.size, problem },
      ])
    outbox.save(room.id, draft, (current) => ({ ...current, scanning: true }))
    try {
      const sorted = await sortPicked(picked)
      setRefused((old) => [...old, ...sorted.refused])
      const free = attachmentCount - fileIds.length
      for (const file of sorted.valid.slice(0, free)) {
        const { item, error } = await uploadAttachment(client, parent, file)
        if (item) setFiles((old) => [...old, item.id])
        else refuse(file, error.replace(/\.$/, ''))
      }
      for (const file of sorted.valid.slice(free)) refuse(file, `${attachmentCount}개까지 첨부할 수 있어요`)
    } finally {
      outbox.save(room.id, draft, (current) => ({ ...current, scanning: false }))
    }
  }
  const drop = useFileDrop(editing || composerOff ? undefined : (files) => void attach(files))
  // 올리기에 성공해야 편집 창을 닫는다. 실패하면 편집 창과 그린 표시를 그대로 두고 다시 시도한다.
  async function attachCapture(blob: Blob, cancelled: () => boolean) {
    const roomId = room.id
    const parent = { parentType: 'messageDraft' as const, roomId, clientMessageId: draftId }
    outbox.save(roomId, draft, (current) => ({ ...current, scanning: true }))
    try {
      const result = await uploadAttachment(
        client,
        parent,
        new File([blob], captureName(), { type: 'image/png' }),
      )
      if (cancelled() || result.error !== undefined) return false
      const thumb = await captureThumb(blob)
      // 축소 이미지를 만드는 사이에 취소했어도 첨부하지 않는다.
      if (cancelled()) return false
      captureThumbs.set(result.item.id, thumb)
      outbox.save(roomId, draft, (current) => ({ ...current, ids: [...current.ids, result.item.id] }))
      setCapture(undefined)
      return true
    } finally {
      outbox.save(roomId, draft, (current) => ({ ...current, scanning: false }))
      // 검사 중에는 버튼이 잠겨 초점을 잃는다. 다른 곳으로 옮기지 않았다면 캡처 버튼으로 돌려준다.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) captureButton.current?.focus({ preventScroll: true })
      })
    }
  }
  function write(body: string) {
    // 준비 실패 문구는 입력을 시작하면 지운다. 다시 시도하거나 대화방을 옮겨도 사라진다.
    setCaptureError('')
    outbox.save(room.id, draft, (current) => ({ ...current, body }))
  }
  const everyone = callable(directory, room)
  const wouldCallEveryone = (body: string) =>
    room.kind === 'group' &&
    // 확인 창의 N과 같은 기준으로 센다(주소록에 있는 참여자와 나).
    everyone.length + 1 >= EVERYONE_CONFIRM_FROM &&
    callsEveryone(
      body,
      everyone.map((member) => memberLabel(directory, member.id)),
    )
  function deliver(body: string) {
    latest()
    outbox.send({
      onSaved: (message) => setReceipts((items) => [...items, message]),
      body: body || fileBody(fileIds),
      roomId: room.id,
      clientMessageId: draftId,
      attachmentIds: fileIds,
      replyToSeq,
    })
    for (const id of fileIds) captureThumbs.delete(id)
    setRefused([])
    const fresh = { id: crypto.randomUUID(), body: '', ids: [] }
    outbox.save(room.id, draft, () => fresh)
  }
  // The POST and the socket-driven history may finish in either order.
  // Keep acknowledgements only in this mounted conversation until history catches up.
  const last = messages.rows?.at(-1)?.seq ?? 0
  const [receipts, setReceipts] = useState<Message[]>([])
  useEffect(() => {
    if (receipts.some((m) => m.seq <= last)) setReceipts((items) => items.filter((m) => m.seq > last))
  }, [last, receipts])
  const saved = receipts.filter((m) => !m.deleted && m.seq > last)
  const echoed = new Set(
    messages.rows?.flatMap((m) =>
      !m.deleted && m.senderId === me && m.clientMessageId ? [m.clientMessageId] : [],
    ),
  )
  const pending = outbox.pending.filter((m) => m.roomId === room.id && !echoed.has(m.clientMessageId))
  // 응답과 확인 요청을 모두 놓친 메시지가 기록에 이미 있으면 보낸 것이다. 화면에서만 숨기면 뒤 메시지를 계속 막는다.
  const settled = outbox.pending.find((m) => m.error && echoed.has(m.clientMessageId))?.clientMessageId
  useEffect(() => {
    if (settled) outbox.discard(settled)
  }, [settled])
  const outgoing = saved.length + pending.length
  const read = useRef(room.readSeq)
  const [readError, report] = useState('')
  const mark = useCallback(() => {
    if (inboxOpen || !pinned.current || document.hidden || last <= Math.max(read.current, room.readSeq))
      return
    // Messages under the search results have not been seen yet.
    if (finding && window.matchMedia(FIND_COVERS).matches) return
    read.current = last
    report('')
    void client
      .request<{ seq: number }>(`/rooms/${room.id}/read`, { method: 'PUT', body: { seq: last } })
      .then(({ seq }) => acknowledgeRead(room.id, seq))
      .catch((e) => {
        if (read.current === last) {
          read.current = room.readSeq
          report(errorMessage(e))
        }
      })
  }, [client, inboxOpen, finding, last, acknowledgeRead, room.id, room.readSeq])
  useEffect(() => {
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [mark])
  function position(explicit = false) {
    const box = scroll.current
    if (!box) return
    lastTop.current = box.scrollTop
    const { width, height } = viewport.current
    if (
      !explicit &&
      (box.clientWidth !== width || box.clientHeight !== height || box.scrollTop === restored.current)
    )
      return
    restored.current = undefined
    pinned.current = !messages.newer && toBottom(box) <= 24
    setBelow(!pinned.current)
    remember(box)
    mark()
  }
  function latest() {
    const box = scroll.current
    if (messages.newer) {
      pinned.current = true
      anchor.current = undefined
      messages.latest()
    } else {
      if (box) box.scrollTop = box.scrollHeight
      position(true)
    }
  }
  useLayoutEffect(() => {
    const box = scroll.current
    if (!box || !messages.rows) return
    const focus = target ?? firstUnread
    const prior = anchor.current
    if (prior && messages.rows[0]?.seq < prior.seq) {
      const entry = box.querySelector<HTMLElement>(`[data-seq="${prior.seq}"]`)
      if (entry) box.scrollTop += entry.getBoundingClientRect().top - prior.top
      anchor.current = undefined
    } else if (focus && !jumped.current) {
      const entry = box.querySelector<HTMLElement>(`[data-seq="${focus}"]`)
      jumped.current = focus
      if (entry) {
        if (target) entry.focus({ preventScroll: true })
        // Only move the conversation, never its header or the application shell.
        const rect = entry.getBoundingClientRect()
        const offset = target ? Math.max(0, (box.clientHeight - rect.height) / 2) : 0
        box.scrollTop += rect.top - box.getBoundingClientRect().top - offset
      } else box.scrollTop = box.scrollHeight
      pinned.current = !messages.newer && toBottom(box) <= 24
      setBelow(!pinned.current)
    } else if (pinned.current) {
      box.scrollTop = box.scrollHeight
      setBelow(false)
    } else setBelow(true)
    lastTop.current = box.scrollTop
    if (pinned.current || prior || !reading.current?.node.isConnected) remember(box)
    mark()
  }, [messages.rows, target, firstUnread, !!messages.newer, mark, outgoing, !!pending[0]?.error])
  const announcedThrough = useRef(room.lastSeq)
  const [announcement, announce] = useState<{ seq: number; text: string }>()
  useEffect(() => {
    if (last <= announcedThrough.current || !messages.rows) return
    const incoming = messages.rows.filter(
      (m) => m.seq > announcedThrough.current && !m.deleted && m.senderId !== me,
    )
    announcedThrough.current = last
    if (document.hidden || incoming.length === 0) return
    const first = incoming[0]
    announce({
      seq: last,
      text:
        incoming.length === 1 && !first.deleted
          ? `${memberLabel(directory, first.senderId)}님의 새 메시지가 도착했어요.`
          : `새 메시지 ${incoming.length}건이 도착했어요.`,
    })
  }, [directory, last, me, messages.rows])
  const canCreate = session.menus.includes('tasks') && directory.myTeams.length > 0
  // Someone who left has no profile to open.
  const counterpart = room.kind === 'direct' ? partnerOf(directory, room) : undefined
  let lastDay = ''
  const dated = messages.rows?.map((message) => {
    const local = message.deleted ? '' : wallClock(message.createdAt, session.timeZone)
    const day = local.slice(0, 10)
    // A deleted message has no date, so it neither starts a day nor ends one.
    const opensDay = !!day && day !== lastDay
    if (day) lastDay = day
    return { message, local, opensDay }
  })
  return (
    <main className="msw-main msw-conversation" {...drop.area}>
      <header className="msw-top">
        <div className="msw-row">
          <IconButton className="msw-back" label="대화 목록" onClick={() => enter('')}>
            <ArrowLeft size={20} />
          </IconButton>
          {room.kind === 'group' && (
            <span className="msw-room-hash">
              <IconTile icon={Hash} />
            </span>
          )}
          <div className="msw-room-heading">
            <h1 title={room.name} data-direct={room.kind === 'direct'}>
              {counterpart ? (
                <Button
                  variant="ghost"
                  className="msw-counterpart"
                  aria-haspopup="dialog"
                  aria-description={
                    counterpart.presence?.onDuty ? '근무 중, 구성원 프로필 열기' : '구성원 프로필 열기'
                  }
                  onClick={() => showProfile(counterpart)}
                >
                  <span aria-hidden>
                    <MemberAvatar
                      memberId={counterpart.id}
                      name={room.name}
                      onDuty={counterpart.presence?.onDuty}
                    />
                  </span>
                  <span>{room.name}</span>
                </Button>
              ) : room.kind === 'direct' ? (
                <span className="msw-counterpart">
                  <span aria-hidden>
                    <MemberAvatar memberId={partner(room, me)} name={room.name} />
                  </span>
                  <span>{room.name}</span>
                </span>
              ) : (
                room.name
              )}
            </h1>
          </div>
        </div>
        <div className="msw-header-tools">
          <span aria-hidden>
            {room.kind === 'group' ? `참여자 ${room.memberIds.length}명` : groupsOfPartner(directory, room)}
          </span>
          <IconButton label="이 대화에서 검색" ref={findButton} aria-expanded={finding} onClick={toggleFind}>
            <Search size={19} />
          </IconButton>
          <IconButton label={`참여자 ${room.memberIds.length}명`} onClick={() => showPeople(true)}>
            <UsersRound size={19} />
          </IconButton>
          <IconButton label="대화방 정보" aria-haspopup="dialog" onClick={() => showNotice({ kind: 'info' })}>
            <Info size={19} />
          </IconButton>
          <IconButton className="msw-back" label="더보기" aria-haspopup="dialog" onClick={more}>
            <Ellipsis size={19} />
          </IconButton>
        </div>
      </header>
      {room.notice && <NoticeBar notice={room.notice} open={() => showNotice({ kind: 'info' })} />}
      {rooms.error && <RoomRefreshNotice rooms={rooms} />}
      <div className="msw-sr" role="status" aria-atomic="true">
        {announcement && <span key={announcement.seq}>{announcement.text}</span>}
      </div>
      <div className="msw-thread">
        {drop.cover}
        <div className="msw-scroll msw-history" data-pinned={!below} ref={scroll} onScroll={() => position()}>
          {dated && messages.older && (
            <div className="msw-history-control">
              <Button
                disabled={messages.busy}
                size="sm"
                variant="secondary"
                onClick={() => {
                  const entry = scroll.current?.querySelector<HTMLElement>('[data-seq]')
                  if (entry)
                    anchor.current = {
                      seq: Number(entry.dataset.seq),
                      top: entry.getBoundingClientRect().top,
                    }
                  pinned.current = false
                  messages.older?.()
                }}
              >
                이전 메시지
              </Button>
            </div>
          )}
          {!dated ? (
            <Loading {...messages} />
          ) : !dated.length && !outgoing ? (
            <EmptyState icon={MessagesSquare} title="메시지가 없어요" />
          ) : (
            dated.map(({ message: m, local, opensDay }) => {
              if (m.deleted)
                return (
                  <p key={m.seq} data-seq={m.seq} tabIndex={-1} className="msw-removed">
                    삭제된 메시지예요.
                  </p>
                )
              const day = opensDay && (
                <div className="msw-day">
                  <time dateTime={local.slice(0, 10)}>
                    {calendarDay.format(new Date(local.slice(0, 10)))}
                  </time>
                </div>
              )
              if (m.system)
                return (
                  <div key={m.seq} tabIndex={-1} data-seq={m.seq} data-source={target === m.seq}>
                    {day}
                    {firstUnread === m.seq && <div className="msw-divider">여기부터 새 메시지</div>}
                    <p className="msw-system">{m.body}</p>
                  </div>
                )
              const mine = m.senderId === me
              const pendingEdit = edited.get(m.id)
              const shown =
                pendingEdit?.editedAt && (!m.editedAt || m.editedAt < pendingEdit.editedAt) ? pendingEdit : m
              // The label a file-only message carries is not something anyone wrote.
              const automatic = !!m.attachmentIds?.length && shown.body === fileBody(m.attachmentIds)
              const text = automatic ? '' : shown.body.trim()
              const changeable = mine && Date.now() - Date.parse(m.createdAt) < EDIT_WINDOW
              return (
                <div
                  key={m.seq}
                  tabIndex={-1}
                  data-seq={m.seq}
                  data-source={target === m.seq}
                  data-editing={editing?.id === m.id || undefined}
                  data-mine={mine}
                  data-mentioned={mentionsMe(shown, me) || undefined}
                >
                  {day}
                  {firstUnread === m.seq && <div className="msw-divider">여기부터 새 메시지</div>}
                  <AttachedMessage
                    client={directory.client}
                    ids={m.attachmentIds}
                    automatic={automatic}
                    onResize={settle}
                    quote={
                      m.replyTo ? (
                        // A quote of a message from before I joined shows its
                        // preview, but the source itself stays closed.
                        <button
                          type="button"
                          className="msw-quote"
                          onClick={() => {
                            if (m.replyBeforeJoin) toast.info('참여 이전 메시지라 이동할 수 없어요.')
                            else if (m.replyTo) jump(room.id, m.replyTo.seq)
                          }}
                        >
                          <b>
                            <Reply size={14} aria-hidden />
                            {memberLabel(directory, m.replyTo.senderId)}
                            {!m.replyBeforeJoin && <span className="msw-sr"> 원문으로 이동</span>}
                          </b>
                          <span>{m.replyTo.excerpt}</span>
                          {m.replyTo.attachmentCount && <small>첨부 {m.replyTo.attachmentCount}개</small>}
                        </button>
                      ) : m.replyTo === null && m.replyBeforeJoin ? (
                        <span className="msw-quote msw-quote-locked">
                          <LockKeyhole size={14} aria-hidden />
                          참여 이전 메시지라 볼 수 없어요
                        </span>
                      ) : m.replyTo === null ? (
                        <span className="msw-quote">원문을 볼 수 없어요.</span>
                      ) : null
                    }
                    author={memberLabel(directory, m.senderId)}
                    mine={mine}
                    avatar={
                      <MemberAvatar
                        memberId={m.senderId}
                        name={memberLabel(directory, m.senderId)}
                        onDuty={isOnDuty(directory, m.senderId)}
                      />
                    }
                    time={shown.editedAt ? `${timeLabel(local)} · 수정됨` : timeLabel(local)}
                    actions={
                      <div className="msw-message-actions">
                        <DropdownMenu.Root modal={false}>
                          <DropdownMenu.Trigger
                            type="button"
                            className="mg-icon msw-message-trigger"
                            aria-label="메시지 메뉴"
                          >
                            <Ellipsis size={18} />
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.Content
                              className="msw-message-menu"
                              onCloseAutoFocus={() => {
                                // Let Radix return focus to the message before opening a dialog.
                                const next = afterMenu.current
                                afterMenu.current = undefined
                                if (next) queueMicrotask(next)
                              }}
                              sideOffset={4}
                              collisionPadding={8}
                              align={mine ? 'start' : 'end'}
                            >
                              <DropdownMenu.Item
                                onSelect={() => {
                                  afterMenu.current = () => reply(m.seq)
                                }}
                              >
                                <Reply size={18} />
                                답장
                              </DropdownMenu.Item>
                              {!m.attachmentIds?.length && (
                                <DropdownMenu.Item
                                  onSelect={() => {
                                    afterMenu.current = () => forward(shown)
                                  }}
                                >
                                  <Forward size={18} />
                                  전달
                                </DropdownMenu.Item>
                              )}
                              {text !== '' && (
                                <DropdownMenu.Item onSelect={() => void postNotice(m.id)}>
                                  <Megaphone size={18} />
                                  공지로 등록
                                </DropdownMenu.Item>
                              )}
                              {canCreate && (
                                <DropdownMenu.Item
                                  onSelect={() => {
                                    const line = text.split('\n', 1)[0]
                                    afterMenu.current = () => convert({ id: m.id, line })
                                  }}
                                >
                                  <ListPlus size={18} />
                                  업무 만들기
                                </DropdownMenu.Item>
                              )}
                              {changeable && (
                                <DropdownMenu.Item
                                  onSelect={() => {
                                    afterMenu.current = () => startEdit(shown)
                                  }}
                                >
                                  <Pencil size={16} />
                                  메시지 수정
                                </DropdownMenu.Item>
                              )}
                              {changeable && (
                                <DropdownMenu.Item
                                  onSelect={() => {
                                    afterMenu.current = () => {
                                      deletion.setError('')
                                      remove(m.id)
                                    }
                                  }}
                                >
                                  <Trash2 size={16} />
                                  메시지 삭제
                                </DropdownMenu.Item>
                              )}
                            </DropdownMenu.Content>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Root>
                      </div>
                    }
                  >
                    {m.forwarded && (
                      <span className="msw-forwarded">
                        <Forward size={14} aria-hidden />
                        전달된 메시지
                      </span>
                    )}
                    <MentionText
                      directory={directory}
                      body={shown.body}
                      ids={shown.mentionIds}
                      all={shown.mentionAll}
                    />
                  </AttachedMessage>
                </div>
              )
            })
          )}
          {dated &&
            !messages.newer &&
            saved.map(
              (m) =>
                !m.deleted && (
                  <div key={m.id} className="msw-outgoing">
                    <AttachedMessage
                      client={client}
                      ids={m.attachmentIds}
                      automatic={!!m.attachmentIds?.length && m.body === fileBody(m.attachmentIds)}
                      onResize={settle}
                      mine
                      author={memberLabel(directory, me)}
                      time={timeLabel(wallClock(m.createdAt, session.timeZone))}
                    >
                      <LinkedText text={m.body} />
                    </AttachedMessage>
                  </div>
                ),
            )}
          {dated &&
            !messages.newer &&
            pending.map((entry) => (
              <PendingMessage
                key={entry.clientMessageId}
                client={client}
                onResize={settle}
                entry={entry}
                author={memberLabel(directory, me)}
                status={entry !== pending[0] ? '전송 대기 중' : entry.checking ? '전송 확인 중' : '전송 중'}
                retry={() => outbox.retry(entry.clientMessageId)}
                discard={() => outbox.discard(entry.clientMessageId)}
                edit={
                  entry.error && !entry.retryable
                    ? () => {
                        if (draft.body.trim() || fileIds.length || replyToSeq || scanning) {
                          setReplacing(entry)
                          return false
                        }
                        restore(entry)
                        return true
                      }
                    : undefined
                }
                focusComposer={() =>
                  requestAnimationFrame(() =>
                    footer.current?.querySelector('textarea')?.focus({ preventScroll: true }),
                  )
                }
              />
            ))}
          {dated && messages.newer && (
            <div className="msw-history-control">
              <Button variant="secondary" size="sm" disabled={messages.busy} onClick={messages.newer}>
                다음 메시지
              </Button>
            </div>
          )}
        </div>
        {below && (
          <Button className="msw-latest" variant="secondary" size="sm" onClick={latest}>
            <ArrowDown size={16} />
            최신 메시지
          </Button>
        )}
      </div>
      <footer ref={footer}>
        {created && (
          <Notice tone="success">
            <span>
              {created.title} · 업무 등록 완료{' '}
              <Button size="sm" variant="ghost" onClick={showTask}>
                업무 보기
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  showWork({ teamId: created.teamId, projectId: created.projectId ?? undefined })
                }
              >
                보드에서 보기
              </Button>
              {created.dueOn && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    showWork({ teamId: created.teamId, calendar: true, day: created.dueOn ?? undefined })
                  }
                >
                  캘린더에서 보기
                </Button>
              )}
            </span>
          </Notice>
        )}
        {messageError && (
          <Notice tone="danger">
            <span>
              {messageError}{' '}
              <IconButton label="안내 닫기" onClick={() => setMessageError('')}>
                <X size={16} />
              </IconButton>
            </span>
          </Notice>
        )}
        {readError && (
          <Notice tone="warning">
            <span>
              읽음 표시 실패 · {readError}{' '}
              <Button size="sm" onClick={mark}>
                다시 시도
              </Button>
            </span>
          </Notice>
        )}
        {!editing && fileIds.length + refused.length > 0 && (
          <div className="msw-attach-chips">
            {fileIds
              .filter((id) => captureThumbs.has(id))
              .map((id) => (
                <span key={id} className="msw-capture-chip">
                  {captureThumbs.get(id) ? <img src={captureThumbs.get(id)} alt="" /> : null}
                  <b>캡처 이미지</b>
                  <IconButton
                    label="캡처 이미지 첨부 제거"
                    onClick={() => {
                      captureThumbs.delete(id)
                      setFiles((old) => old.filter((f) => f !== id))
                    }}
                  >
                    <X size={16} />
                  </IconButton>
                </span>
              ))}
            <Files
              client={client}
              ids={fileIds.filter((id) => !captureThumbs.has(id))}
              onRemove={(id) => setFiles((old) => old.filter((f) => f !== id))}
            />
            {refused.length > 0 && (
              <div className="mf-files">
                <RefusedFiles
                  files={refused}
                  compact
                  onRemove={(key) => setRefused((old) => old.filter((f) => f.key !== key))}
                />
              </div>
            )}
          </div>
        )}
        {editing ? (
          <MessageEditor
            directory={directory}
            room={room}
            key={editing.key}
            original={editing.original}
            source={editing.source}
            typed={typedFor(editing)}
            keep={(text) => typedEdits.set(editing.id, { source: editing.source, text })}
            requireModifier={options.modifier}
            cancel={() => closeEdit(editing)}
            save={(body, key) => saveEdit(editing, body, key)}
          />
        ) : (
          <MentionPicker directory={directory} room={room} text={draft.body} setText={write}>
            <Composer
              quote={
                replyToSeq && (
                  <div className="msw-answer">
                    <div role="status">
                      {source && !source.deleted ? (
                        <>
                          <b>{memberLabel(directory, source.senderId)}님에게 답장</b>
                          <span>{source.body}</span>
                        </>
                      ) : external?.error ? (
                        <button
                          type="button"
                          onClick={() => {
                            setOutside(undefined)
                            retrySource((n) => n + 1)
                          }}
                        >
                          다시 시도
                        </button>
                      ) : source || external ? (
                        '원문을 볼 수 없어요. 답장을 취소해 주세요.'
                      ) : (
                        '원문 확인 중…'
                      )}
                    </div>
                    <IconButton label="답장 취소" onClick={() => reply()}>
                      <X size={18} />
                    </IconButton>
                  </div>
                )
              }
              requireModifier={options.modifier}
              tools={
                <>
                  <div className="msw-attach" title="파일 첨부 (최대 20MB)">
                    {canAttach ? (
                      <FilePicker
                        hint={attachmentHint}
                        multiple
                        compact
                        disabled={composerOff}
                        onFiles={(files) => void attach(files)}
                      />
                    ) : (
                      <IconButton
                        label={scanning ? '파일 확인 중' : `첨부 한도 ${attachmentCount}개`}
                        disabled
                      >
                        <Paperclip size={20} />
                      </IconButton>
                    )}
                  </div>
                  {scanning ? <small role="status">파일 확인 중…</small> : null}
                  {captureError ? (
                    <small role="alert" className="msw-capture-error">
                      {captureError}
                    </small>
                  ) : null}
                </>
              }
              trailingTools={
                <IconButton
                  ref={captureButton}
                  className={preparing ? 'msw-capture-busy' : undefined}
                  label={preparing ? '화면 준비 중' : '영역 캡처'}
                  aria-description={
                    fileIds.length >= attachmentCount ? '첨부는 5개까지 넣을 수 있어요.' : undefined
                  }
                  aria-busy={preparing || undefined}
                  disabled={!canAttach || preparing || composerOff}
                  onPointerEnter={prepareCapture}
                  onFocus={prepareCapture}
                  onClick={(e) => void startCapture(e.detail === 0)}
                >
                  {preparing ? <span className="msw-capture-spinner" aria-hidden /> : <Scan size={20} />}
                </IconButton>
              }
              canSendEmpty={!!fileIds.length}
              disabled={composerOff}
              draftText={draft.body}
              onDraftChange={write}
              onSend={(body) => {
                if (body && wouldCallEveryone(body)) {
                  // The composer has emptied the field. Keep the text until the answer.
                  outbox.save(room.id, draft, (current) => ({ ...current, body }))
                  ask(body)
                } else deliver(body)
              }}
            />
          </MentionPicker>
        )}
      </footer>
      {asking !== undefined && (
        <Modal
          title={`${everyone.length}명 모두에게 알릴까요?`}
          description="이 대화방 참여자 전원에게 알림이 가요."
          width="narrow"
          open
          onOpenChange={() => ask(undefined)}
        >
          <div className="mx-actions">
            <Button variant="secondary" onClick={() => ask(undefined)}>
              취소
            </Button>
            <Button
              onClick={() => {
                deliver(asking)
                ask(undefined)
              }}
            >
              보내기
            </Button>
          </div>
        </Modal>
      )}
      {replacing && (
        <Modal
          title="쓰던 내용을 변경할까요?"
          description="작성창의 글과 첨부를 지우고 보내지 못한 메시지를 불러와요."
          width="narrow"
          open
          onOpenChange={() => setReplacing(undefined)}
        >
          <div className="mx-actions">
            <Button variant="secondary" onClick={() => setReplacing(undefined)}>
              취소
            </Button>
            <Button
              onClick={() => {
                restore(replacing)
                setReplacing(undefined)
                focusComposer()
              }}
            >
              변경
            </Button>
          </div>
        </Modal>
      )}
      {capture && (
        <CaptureEditor
          base={capture.canvas}
          scale={capture.scale}
          onCancel={() => {
            setCapture(undefined)
          }}
          returnFocus={() => captureButton.current}
          initial={capture.initial}
          onConfirm={attachCapture}
        />
      )}
      {participants && (
        <People
          directory={directory}
          room={room}
          close={() => showPeople(false)}
          enter={enter}
          refresh={() => refresh('room.changed')}
          open={(person) => (person.id === me ? myProfile() : showProfile(person))}
        />
      )}
      {profile && (
        <MemberProfile
          directory={directory}
          person={directory.members.find((member) => member.id === profile.id) ?? profile}
          close={() => showProfile(undefined)}
          // This conversation is already open, so closing the profile is enough.
          chat={(person) => (person.id === counterpart?.id ? undefined : startDirect(person))}
        />
      )}
      {noticePanel && (
        <RoomNotices
          directory={directory}
          room={room}
          panel={noticePanel}
          narrow={narrow}
          show={showNotice}
          done={(text) => {
            showNotice(undefined)
            toast.success(text)
            refresh('room.changed')
          }}
        />
      )}
      {forwarding && rooms.rows && (
        <ForwardDialog
          directory={directory}
          rooms={rooms.rows}
          room={room}
          message={forwarding}
          close={() => forward(undefined)}
          done={(count) => {
            forward(undefined)
            announce({ seq: Date.now(), text: `${count}곳에 전달했어요.` })
            refresh('room.changed')
          }}
        />
      )}
      {removing && (
        <Modal
          title="메시지를 삭제할까요?"
          description="모든 참여자의 대화에서 삭제돼요. 이 메시지로 만든 업무는 그대로 남아요."
          open
          onOpenChange={() => {
            if (!deletion.busy) remove(undefined)
          }}
        >
          <div className="msw-form">
            {alertFor(deletion.error)}
            <div className="mx-actions">
              <Button variant="secondary" disabled={deletion.busy} onClick={() => remove(undefined)}>
                취소
              </Button>
              <Button
                loading={deletion.busy}
                variant="danger"
                onClick={() =>
                  deletion.run(async () => {
                    try {
                      await client.request(`/rooms/${room.id}/messages/${removing}`, { method: 'DELETE' })
                    } catch (e) {
                      // The window closed while the dialog was open. Like an expired edit,
                      // the message stays and the reason shows above the composer.
                      if (!(e instanceof ApiError) || e.code !== 'DELETE_EXPIRED') throw e
                      setMessageError(e.message)
                    }
                    remove(undefined)
                    refresh('room.changed')
                  })
                }
              >
                삭제
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  )
}
