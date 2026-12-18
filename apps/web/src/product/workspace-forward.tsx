import { Avatar, Button, IconTile, Modal, SearchField } from '@mingle/ui'
import { Hash } from 'lucide-react'
import { useState } from 'react'
import { alertFor, useAction, useCommand } from './controls'
import './workspace-forward.css'
import {
  avatarTone,
  type Directory,
  groupsOf,
  type Message,
  matches,
  memberLabel,
  type Room,
} from './workspace-data'

type Text = Extract<Message, { deleted: false }>

// The server accepts at most this many rooms and colleagues each.
const LIMIT = 20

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
  const roomsFull = roomIds.length >= LIMIT
  const peopleFull = memberIds.length >= LIMIT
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
          {groups.length > 0 && <small className="msw-pick-head">대화방</small>}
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
                disabled={roomsFull && !roomIds.includes(item.id)}
                onChange={(e) => setRoomIds(toggle(roomIds, item.id, e.target.checked))}
              />
            </label>
          ))}
          {roomsFull && groups.length > 0 && (
            <small className="msw-pick-limit">대화방은 20곳까지 고를 수 있어요.</small>
          )}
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
                  disabled={peopleFull && !memberIds.includes(member.id)}
                  onChange={(e) => setMemberIds(toggle(memberIds, member.id, e.target.checked))}
                />
              </label>
            )
          })}
          {peopleFull && people.length > 0 && (
            <small className="msw-pick-limit">동료는 20명까지 고를 수 있어요.</small>
          )}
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
