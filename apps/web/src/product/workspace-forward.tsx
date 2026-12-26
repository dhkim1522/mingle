import { Button, Modal } from '@mingle/ui'
import { useState } from 'react'
import { alertFor, useAction, useCommand } from './controls'
import { PeopleField } from './people-picker'
import './workspace-forward.css'
import { type Directory, type Message, memberLabel, type Room } from './workspace-data'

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
  const [roomIds, setRoomIds] = useState<string[]>([])
  const [memberIds, setMemberIds] = useState<string[]>([])
  const action = useAction()
  const command = useCommand()
  const groups = rooms.filter((item) => item.kind === 'group' && item.id !== room.id)
  const people = directory.members.filter((member) => member.id !== directory.me)
  const count = roomIds.length + memberIds.length
  return (
    <Modal
      title="메시지 전달"
      open
      onOpenChange={() => {
        if (!action.busy) close()
      }}
    >
      <form
        className="msw-form msw-people-first"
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
        <PeopleField
          inline
          multiple
          label="전달할 곳"
          name="전달할 곳"
          placeholder="대화방이나 동료를 선택해 주세요"
          disabled={action.busy}
          directory={{ ...directory, people: directory.members }}
          candidates={people}
          max={LIMIT}
          value={memberIds}
          onChange={setMemberIds}
          rooms={{ rooms: groups, value: roomIds, max: LIMIT, onChange: setRoomIds }}
        />
        {roomIds.length >= LIMIT && (
          <small className="msw-pick-limit">대화방은 20곳까지 고를 수 있어요.</small>
        )}
        {memberIds.length >= LIMIT && (
          <small className="msw-pick-limit">동료는 20명까지 고를 수 있어요.</small>
        )}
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
