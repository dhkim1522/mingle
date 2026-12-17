import { Avatar, Button, IconButton, IconTile, Modal, SearchField } from '@mingle/ui'
import { ChevronDown, ChevronUp, Hash, Megaphone } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { alertFor, useAction, useCommand } from './controls'
import './workspace-notice.css'
import {
  avatarTone,
  type Directory,
  groupsOf,
  type Message,
  matches,
  memberLabel,
  type Room,
  wallClock,
} from './workspace-data'

type RoomNotice = NonNullable<Room['notice']>
type Text = Extract<Message, { deleted: false }>

function day(local: string) {
  return `${Number(local.slice(5, 7))}월 ${Number(local.slice(8, 10))}일`
}
function clock(local: string) {
  const hour = Number(local.slice(11, 13))
  return (hour < 12 ? '오전 ' : '오후 ') + (hour % 12 || 12) + local.slice(13)
}

// Folding away is personal and per device. A different notice shows again.
const hiddenKey = (me: string, roomId: string) => `mingle.notice.hidden:${me}:${roomId}`
const noticeId = (notice: RoomNotice) => `${notice.seq}:${notice.setAt}`
function hiddenNotice(me: string, roomId: string) {
  try {
    return localStorage.getItem(hiddenKey(me, roomId))
  } catch {
    return null
  }
}
function storeHidden(me: string, roomId: string, value?: string) {
  try {
    if (value) localStorage.setItem(hiddenKey(me, roomId), value)
    else localStorage.removeItem(hiddenKey(me, roomId))
  } catch {
    // Private browsing may refuse storage. Folding still applies for this visit.
  }
}

export function RoomNoticeBar({
  directory,
  room,
  notice,
  jump,
  refresh,
}: {
  directory: Directory
  room: Room
  notice: RoomNotice
  jump: (seq: number) => void
  refresh: () => void
}) {
  const { me, session, client } = directory
  const id = noticeId(notice)
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(() => hiddenNotice(me, room.id))
  const action = useAction()
  const command = useCommand()
  const sender = memberLabel(directory, notice.senderId)
  const sent = wallClock(notice.sentAt, session.timeZone)
  const set = wallClock(notice.setAt, session.timeZone)
  // A long notice scrolls inside the panel; only then does it take keyboard focus.
  const body = useRef<HTMLDivElement>(null)
  const [scrollable, setScrollable] = useState(false)
  useLayoutEffect(() => {
    const node = body.current
    if (!node) return
    const measure = () => setScrollable(node.scrollHeight > node.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [open, hidden])
  if (hidden === id)
    return (
      <IconButton
        className="msw-notice-restore"
        label="공지 다시 보기"
        onClick={() => {
          storeHidden(me, room.id)
          setHidden(null)
          setOpen(true)
        }}
      >
        <Megaphone size={19} />
      </IconButton>
    )
  if (!open)
    return (
      <div className="msw-notice">
        <button
          type="button"
          className="msw-notice-summary"
          onClick={() => (notice.reachable ? jump(notice.seq) : setOpen(true))}
        >
          <span className="msw-notice-icon" aria-hidden>
            <Megaphone size={18} />
          </span>
          <span className="msw-notice-copy">
            <b>{notice.body}</b>
            <small>
              공지 · {sender} · {day(sent)}
            </small>
          </span>
          {notice.reachable && <span className="msw-sr"> 메시지로 이동</span>}
        </button>
        <IconButton label="공지 펼치기" aria-expanded={false} onClick={() => setOpen(true)}>
          <ChevronDown size={18} />
        </IconButton>
      </div>
    )
  return (
    <section className="msw-notice" data-open="true" aria-label="공지">
      <div className="msw-notice-head">
        <span className="msw-notice-icon" aria-hidden>
          <Megaphone size={18} />
        </span>
        <b>공지</b>
        <IconButton label="공지 접기" aria-expanded onClick={() => setOpen(false)}>
          <ChevronUp size={18} />
        </IconButton>
      </div>
      <div ref={body} className="msw-notice-body" tabIndex={scrollable ? 0 : undefined}>
        {notice.body}
      </div>
      <small>
        {sender}의 메시지 · {day(sent)} {clock(sent)}
        <br />
        {memberLabel(directory, notice.setBy)}님이 {day(set)} {clock(set)}에 공지로 등록
      </small>
      {alertFor(action.error)}
      <div className="msw-notice-actions">
        {notice.reachable && (
          <Button variant="secondary" onClick={() => jump(notice.seq)}>
            메시지로 이동
          </Button>
        )}
        <Button
          variant="secondary"
          onClick={() => {
            storeHidden(me, room.id, id)
            setHidden(id)
            setOpen(false)
          }}
        >
          접어두기
        </Button>
        {notice.setBy === me && (
          <Button
            variant="secondary"
            loading={action.busy}
            onClick={() =>
              action.run(async () => {
                const path = `/rooms/${room.id}/notice?seq=${notice.seq}`
                await client.request(path, { method: 'DELETE', key: command(path, null) })
                refresh()
              })
            }
          >
            공지 내리기
          </Button>
        )}
      </div>
    </section>
  )
}

export function ForwardDialog({
  directory,
  rooms,
  room,
  message,
  close,
  done,
}: {
  directory: Directory
  rooms: Room[]
  room: Room
  message: Text
  close: () => void
  done: (count: number) => void
}) {
  const [query, search] = useState('')
  const [roomIds, setRoomIds] = useState<string[]>([])
  const [memberIds, setMemberIds] = useState<string[]>([])
  const action = useAction()
  const command = useCommand()
  const keyword = query.trim().toLowerCase()
  const groups = rooms.filter(
    (item) =>
      item.kind === 'group' &&
      item.id !== room.id &&
      (item.name.toLowerCase().includes(keyword) || roomIds.includes(item.id)),
  )
  const people = directory.members.filter(
    (member) =>
      member.id !== directory.me && (matches(directory, member, query) || memberIds.includes(member.id)),
  )
  const count = roomIds.length + memberIds.length
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...list, id] : list.filter((value) => value !== id)
  return (
    <Modal
      title="메시지 전달"
      open
      onOpenChange={() => {
        if (!action.busy) close()
      }}
    >
      <form
        className="msw-form msw-forward"
        onSubmit={(event) => {
          event.preventDefault()
          if (!count) return
          void action.run(async () => {
            const path = `/rooms/${room.id}/messages/${message.id}/forwards`
            const body = { roomIds, memberIds }
            const result = await directory.client.request<{ roomIds: string[] }>(path, {
              method: 'POST',
              body,
              key: command(path, body),
            })
            done(result.roomIds.length)
          })
        }}
      >
        <div className="msw-forward-source">
          <small>{memberLabel(directory, message.senderId)}의 메시지</small>
          <span>{message.body}</span>
        </div>
        <SearchField
          label="대화방 또는 이름 검색"
          value={query}
          maxLength={100}
          onChange={(e) => search(e.target.value)}
        />
        <fieldset disabled={action.busy} className="msw-fields msw-pick" aria-label="전달할 곳">
          {groups.length > 0 && <small className="msw-pick-head">최근 대화</small>}
          {groups.map((item) => (
            <label className="mg-check" key={item.id}>
              <IconTile icon={Hash} />
              <span>
                <b>{item.name}</b>
                <small>그룹 대화 · {item.memberIds.length}명</small>
              </span>
              <input
                type="checkbox"
                aria-label={`${item.name} · 그룹 대화`}
                checked={roomIds.includes(item.id)}
                onChange={(e) => setRoomIds(toggle(roomIds, item.id, e.target.checked))}
              />
            </label>
          ))}
          {people.length > 0 && <small className="msw-pick-head">동료</small>}
          {people.map((member) => {
            const details = [groupsOf(directory, member), member.title].filter(Boolean).join(' · ')
            return (
              <label className="mg-check" key={member.id}>
                <Avatar name={member.displayName} tone={avatarTone(member.id)} />
                <span>
                  <b>{member.displayName}</b>
                  {details && <small>{details}</small>}
                </span>
                <input
                  type="checkbox"
                  aria-label={[member.displayName, details].filter(Boolean).join(' · ')}
                  checked={memberIds.includes(member.id)}
                  onChange={(e) => setMemberIds(toggle(memberIds, member.id, e.target.checked))}
                />
              </label>
            )
          })}
          {!groups.length && !people.length && (
            <p>
              {keyword ? '일치하는 대화방이나 동료가 없어요.' : '전달할 수 있는 대화방이나 동료가 없어요.'}
            </p>
          )}
        </fieldset>
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            취소
          </Button>
          <Button type="submit" loading={action.busy} disabled={!count}>
            {count ? `${count}곳에 전달` : '전달'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
