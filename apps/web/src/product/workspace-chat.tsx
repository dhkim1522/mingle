import { Avatar, Badge, Button, EmptyState, IconButton, Modal, Notice, SearchField } from '@mingle/ui'
import { Composer, MessageBubble } from '@mingle/ui/patterns/work'
import { ArrowDown, ArrowLeft, ListPlus, MessageSquarePlus, Trash2, UsersRound } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, errorMessage, Loading, useAction } from './controls'
import {
  type Directory,
  groupsOf,
  type Member,
  type Message,
  memberLabel,
  type Room,
  type Task,
  type useRows,
  wallClock,
} from './workspace-data'

import { Files } from './files'
type Pending = {
  roomId: string
  attachmentIds?: string[]
  clientMessageId: string
  body: string
  error?: string
  retryable?: boolean
}

export function useOutbox(client: Client, refresh: (type: string) => void, connection: number) {
  const [pending, update] = useState<Pending[]>([])
  const discard = (id: string) => update((queue) => queue.filter((m) => m.clientMessageId !== id))
  async function send({ roomId, clientMessageId, body, attachmentIds }: Pending) {
    update((queue) => [
      ...queue.filter((m) => m.clientMessageId !== clientMessageId),
      { roomId, clientMessageId, body, attachmentIds },
    ])
    try {
      await client.request<Message>(`/rooms/${roomId}/messages`, {
        method: 'POST',
        key: clientMessageId,
        body: { body, clientMessageId, attachmentIds },
      })
      discard(clientMessageId)
      refresh('room.changed')
    } catch (e) {
      update((queue) =>
        queue.map((m) =>
          m.clientMessageId === clientMessageId
            ? { ...m, error: errorMessage(e), retryable: !(e instanceof ApiError) || e.status === 503 }
            : m,
        ),
      )
    }
  }
  const retry = useEffectEvent(() => {
    for (const item of pending) if (item.retryable) void send(item)
  })
  useEffect(() => {
    if (connection > 0) retry()
  }, [connection])
  return { pending, send, discard }
}

type ChatProps = {
  directory: Directory
  rooms: ReturnType<typeof useRows<Room>>
  roomId: string
  target?: number
  enter: (id: string, seq?: number) => void
  newRoom: (person?: Member) => void
  refresh: (type: string) => void
  connection: number
  convert: (id: string) => void
  created?: Task
  showTask: () => void
  outbox: ReturnType<typeof useOutbox>
}

export function Chat(props: ChatProps) {
  const { directory, rooms, roomId, enter, newRoom, outbox } = props
  const [query, search] = useState('')
  const colleagues = directory.members.filter((member) => member.id !== directory.me).slice(0, 4)
  const room = rooms.rows?.find((item) => item.id === roomId)
  const filtered =
    rooms.rows?.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  return (
    <>
      <aside className="msw-side msw-rooms" data-chosen={!!room}>
        <strong>{directory.session.membership.tenantName}</strong>
        <div className="msw-between">
          <h2>대화</h2>
          <Button variant="secondary" size="sm" onClick={() => newRoom()}>
            <MessageSquarePlus size={16} />새 대화
          </Button>
        </div>
        <SearchField label="대화방 검색" value={query} onChange={(e) => search(e.target.value)} />
        {!rooms.rows ? (
          <Loading {...rooms} />
        ) : (
          <>
            {(['group', 'direct'] as const).map((kind) => {
              const group = filtered.filter((item) => item.kind === kind)
              if (!group.length) return null
              return (
                <section key={kind}>
                  <h3>{kind === 'group' ? '그룹 대화' : '1:1 대화'}</h3>
                  {group.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      aria-pressed={item.id === roomId}
                      onClick={() => enter(item.id)}
                    >
                      {kind === 'group' ? (
                        <UsersRound size={20} />
                      ) : (
                        <Avatar name={item.name} size={31} tone="mint" />
                      )}
                      <span>{item.name}</span>
                      {item.unreadCount > 0 && <Badge>{item.unreadCount}</Badge>}
                      {outbox.pending.some((m) => m.roomId === item.id && m.error) && (
                        <Badge tone="danger">실패</Badge>
                      )}
                    </button>
                  ))}
                </section>
              )
            })}
            {!filtered.length && (
              <p>{query ? '일치하는 대화가 없어요.' : '아직 대화가 없어요. 동료와 대화를 시작해 보세요.'}</p>
            )}
          </>
        )}
      </aside>
      {room ? (
        <Conversation key={room.id} {...props} room={room} />
      ) : (
        <main className="msw-main msw-intro">
          <section className="msw-start">
            <div className="msw-welcome">
              <MessageSquarePlus size={32} />
            </div>
            <h1>동료와 대화를 시작하세요</h1>
            <p>함께 나눈 이야기를 팀 업무로 연결할 수 있어요.</p>
            <div className="msw-contacts">
              {colleagues.map((person) => {
                const direct = rooms.rows?.find(
                  (room) => room.kind === 'direct' && room.memberIds.includes(person.id),
                )
                return (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => (direct ? enter(direct.id) : newRoom(person))}
                  >
                    <Avatar name={person.displayName} tone={direct ? 'mint' : 'lilac'} size={48} />
                    <b>{person.displayName}</b>
                    <small>{groupsOf(directory, person)}</small>
                  </button>
                )
              })}
            </div>
            <Button onClick={() => newRoom()}>대화 상대 찾기</Button>
          </section>
        </main>
      )}
    </>
  )
}

// This hook lives under a keyed room. One append notification needs only
// the unread tail. Deletions keep the sequence unchanged, so reconcile the
// complete history on ambiguous updates, reconnects and skipped revisions.
function useMessages(client: Client, room: Room, revision: number, connection: number) {
  const snapshot = useRef<{ rows: Message[]; revision: number; connection: number }>(undefined)
  const [rows, setRows] = useState<Message[]>()
  const [error, fail] = useState('')
  const [retry, again] = useState(0)
  useEffect(() => {
    const current = snapshot.current
    const last = current?.rows.at(-1)?.seq ?? 0
    const append =
      current && current.revision + 1 === revision && current.connection === connection && room.lastSeq > last
    const controller = new AbortController()
    const { signal } = controller
    void client
      .list<Message>(`/rooms/${room.id}/messages?afterSeq=${append ? last : 0}`, { signal })
      .then((page) => {
        if (signal.aborted) return
        const result = append ? [...current.rows, ...page] : page
        snapshot.current = { rows: result, connection, revision }
        setRows(result)
        fail('')
      })
      .catch((e) => {
        if (signal.aborted) return
        snapshot.current = undefined
        setRows(undefined)
        fail(errorMessage(e))
      })
    return () => controller.abort()
  }, [client, room.id, room.lastSeq, revision, connection, retry])
  return { rows, error, reload: () => again((n) => n + 1) }
}

function Conversation({
  directory,
  room,
  connection,
  rooms,
  refresh,
  target,
  enter,
  created,
  convert,
  showTask,
  outbox,
}: ChatProps & { room: Room }) {
  const { client, session, me } = directory
  const messages = useMessages(client, room, rooms.revision, connection)
  const scroll = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const jumped = useRef<number>(undefined)
  const [below, setBelow] = useState(false)
  const [participants, showPeople] = useState(false)
  const [removing, remove] = useState<string>()
  const deletion = useAction()
  const [draftId, resetDraft] = useState(() => crypto.randomUUID())
  const [fileIds, setFiles] = useState<string[]>([])
  const [scanning, setScanning] = useState(false)
  const pending = outbox.pending.filter((m) => m.roomId === room.id)
  const last = messages.rows?.at(-1)?.seq ?? 0
  const read = useRef(room.readSeq)
  const [readError, report] = useState('')
  const mark = useCallback(() => {
    if (!pinned.current || document.hidden || last <= Math.max(read.current, room.readSeq)) return
    read.current = last
    report('')
    void client
      .request(`/rooms/${room.id}/read`, { method: 'PUT', body: { seq: last } })
      .then(() => refresh('room.changed'))
      .catch((e) => {
        if (read.current === last) {
          read.current = room.readSeq
          report(errorMessage(e))
        }
      })
  }, [client, last, refresh, room.id, room.readSeq])
  useEffect(() => {
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [mark])
  function position() {
    const box = scroll.current
    if (!box) return
    pinned.current = box.scrollHeight - box.clientHeight - box.scrollTop <= 24
    setBelow(!pinned.current)
    mark()
  }
  function latest() {
    const box = scroll.current
    if (box) box.scrollTop = box.scrollHeight
    position()
  }
  useLayoutEffect(() => {
    const box = scroll.current
    if (!box || !messages.rows) return
    if (target && target !== jumped.current) {
      const entry = box.querySelector<HTMLElement>(`[data-seq="${target}"]`)
      if (!entry) return
      jumped.current = target
      entry.scrollIntoView({ block: 'center' })
      pinned.current = box.scrollHeight - box.clientHeight - box.scrollTop <= 24
      setBelow(!pinned.current)
    } else if (pinned.current) box.scrollTop = box.scrollHeight
    else setBelow(true)
    mark()
  }, [messages.rows, target, mark])
  const canCreate = session.menus.includes('tasks') && directory.myTeams.length > 0
  const dated = messages.rows?.map((message) => ({
    message,
    local: message.deleted ? '' : wallClock(message.createdAt, session.timeZone),
  }))
  return (
    <main className="msw-main msw-conversation">
      <header className="msw-top">
        <div className="msw-row">
          <IconButton className="msw-back" label="대화 목록" onClick={() => enter('')}>
            <ArrowLeft size={20} />
          </IconButton>
          <h1>{room.name}</h1>
        </div>
        <Button size="sm" variant="ghost" onClick={() => showPeople(true)}>
          <UsersRound size={18} />
          참여자 {room.memberIds.length}명
        </Button>
      </header>
      <div className="msw-scroll msw-history" ref={scroll} onScroll={position}>
        {!dated ? (
          <Loading {...messages} />
        ) : !dated.length ? (
          <EmptyState title="아직 메시지가 없어요" description="첫 인사를 보내 보세요." />
        ) : (
          dated.map(({ message: m, local }, i) => {
            if (m.deleted)
              return (
                <p key={m.seq} className="msw-removed">
                  삭제된 메시지입니다.
                </p>
              )
            const mine = m.senderId === me
            return (
              <div key={m.seq} data-seq={m.seq} data-source={target === m.seq}>
                {local.slice(0, 10) !== dated[i - 1]?.local.slice(0, 10) && (
                  <div className="msw-day">{local.slice(0, 10)}</div>
                )}
                <MessageBubble
                  author={memberLabel(directory, m.senderId)}
                  mine={mine}
                  time={local.slice(11)}
                  actions={
                    <div className="msw-tools">
                      {canCreate && (
                        <Button size="sm" variant="ghost" onClick={() => convert(m.id)}>
                          <ListPlus size={16} />
                          업무 만들기
                        </Button>
                      )}
                      {mine && (
                        <IconButton
                          label="메시지 삭제"
                          onClick={() => {
                            deletion.setError('')
                            remove(m.id)
                          }}
                        >
                          <Trash2 size={15} />
                        </IconButton>
                      )}
                    </div>
                  }
                >
                  {m.body}
                </MessageBubble>
                {m.attachmentIds?.length ? <Files client={directory.client} ids={m.attachmentIds} /> : null}
              </div>
            )
          })
        )}
      </div>
      <footer>
        {below && (
          <Button variant="secondary" size="sm" onClick={latest}>
            <ArrowDown size={15} />
            최신 메시지
          </Button>
        )}
        {created && (
          <Notice tone="success">
            <span>
              {created.title} · 팀에 공유했어요.{' '}
              <Button size="sm" variant="ghost" onClick={showTask}>
                업무 보기
              </Button>
            </span>
          </Notice>
        )}
        {pending.map((entry) => (
          <Notice key={entry.clientMessageId} tone={entry.error ? 'danger' : 'neutral'}>
            <div className="msw-pending">
              {entry.body}
              <p>{entry.error ? `전송 실패 · ${entry.error}` : '전송 중…'}</p>
              {entry.error && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => outbox.send(entry)}>
                    다시 보내기
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => outbox.discard(entry.clientMessageId)}>
                    대기열에서 지우기
                  </Button>
                </>
              )}
            </div>
          </Notice>
        ))}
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
        <Files
          client={directory.client}
          ids={fileIds}
          onBusy={setScanning}
          upload={
            fileIds.length < 5
              ? { parentType: 'messageDraft', roomId: room.id, clientMessageId: draftId }
              : undefined
          }
          onUploaded={(file) => setFiles((old) => [...old, file.id])}
          onRemove={(id) => setFiles((old) => old.filter((f) => f !== id))}
        />
        <Composer
          disabled={!messages.rows || scanning}
          onSend={(body) => {
            latest()
            void outbox.send({ body, roomId: room.id, clientMessageId: draftId, attachmentIds: fileIds })
            resetDraft(crypto.randomUUID())
            setFiles([])
          }}
        />
      </footer>
      {participants && (
        <Modal open title="대화 참여자" onOpenChange={() => showPeople(false)}>
          <div className="msw-form">
            {room.memberIds.map((id) => (
              <div key={id} className="msw-row">
                <Avatar name={memberLabel(directory, id)} />
                {memberLabel(directory, id)}
                {id === me && <Badge>나</Badge>}
              </div>
            ))}
          </div>
        </Modal>
      )}
      {removing && (
        <Modal
          title="메시지를 삭제할까요?"
          description="모든 참여자의 대화에서 메시지가 사라져요. 연결된 업무에 직접 작성한 내용은 남아요."
          open
          onOpenChange={() => {
            if (!deletion.busy) remove(undefined)
          }}
        >
          <div className="msw-form">
            {alertFor(deletion.error)}
            <Button
              loading={deletion.busy}
              variant="danger"
              onClick={() =>
                deletion.run(async () => {
                  await client.request(`/rooms/${room.id}/messages/${removing}`, { method: 'DELETE' })
                  remove(undefined)
                  refresh('room.changed')
                })
              }
            >
              삭제하기
            </Button>
          </div>
        </Modal>
      )}
    </main>
  )
}
