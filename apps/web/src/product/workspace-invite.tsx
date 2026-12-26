import type { Schema } from '@mingle/contracts'
import { Avatar, Badge, Button, Modal } from '@mingle/ui'
import { UserRoundPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { alertFor, useAction, useCommand } from './controls'
import { PeopleField } from './people-picker'
import { PresenceText } from './presence'
import { avatarTone, type Directory, memberLabel, type Room } from './workspace-data'

// One dialog with two steps. Anyone in the room may invite colleagues of the
// same company; the server rechecks the company and decides the join point.
export function People({
  directory,
  room,
  close,
  enter,
  refresh,
}: {
  directory: Directory
  room: Room
  close: () => void
  enter: (roomId: string) => void
  refresh: () => void
}) {
  const { me } = directory
  const [step, setStep] = useState<'list' | 'invite'>('list')
  const [selection, setSelection] = useState<string[]>([])
  const action = useAction()
  const command = useCommand()
  const fresh = new Set(room.newMemberIds ?? [])
  // The step's own button disappears on each switch, so move focus with it:
  // into the search, or the field itself where a keyboard would cover the names, and back to '참여자 초대' on return.
  const opener = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    const first = matchMedia('(pointer: coarse)').matches ? 'button' : 'input[type="search"]'
    const next = step === 'invite' ? form.current?.querySelector<HTMLElement>(first) : opener.current
    next?.focus()
  }, [step])
  if (step === 'list')
    return (
      <Modal open title="대화 참여자" onOpenChange={close}>
        <div className="msw-form msw-people">
          <button type="button" ref={opener} className="msw-invite-open" onClick={() => setStep('invite')}>
            <span aria-hidden>
              <UserRoundPlus size={19} />
            </span>
            참여자 초대
          </button>
          {room.memberIds.map((id) => (
            <div key={id} className="msw-row">
              <Avatar name={memberLabel(directory, id)} tone={avatarTone(id)} />
              {memberLabel(directory, id)}
              {id === me && <Badge>나</Badge>}
              {fresh.has(id) && <Badge tone="blue">새 참여자</Badge>}
              <PresenceText
                presence={directory.members.find((member) => member.id === id)?.presence}
                timeZone={directory.session.timeZone}
                message={false}
              />
            </div>
          ))}
        </div>
      </Modal>
    )
  const candidates = directory.members.filter((m) => !room.memberIds.includes(m.id))
  const selected = candidates.filter((m) => selection.includes(m.id))
  return (
    <Modal
      open
      title="참여자 초대"
      back={{
        label: '뒤로',
        onClick: () => {
          if (!action.busy) setStep('list')
        },
      }}
      onOpenChange={() => {
        if (!action.busy) close()
      }}
    >
      <form
        ref={form}
        className="msw-form msw-people-first"
        onSubmit={(e) => {
          e.preventDefault()
          if (!selected.length) return
          void action.run(async () => {
            const body: Schema['RoomInvite'] = { memberIds: selected.map((m) => m.id) }
            const path = `/rooms/${room.id}/members`
            const next = await directory.client.request<Room>(path, {
              method: 'POST',
              body,
              key: command(path, body),
            })
            refresh()
            close()
            if (next.id !== room.id) enter(next.id)
          })
        }}
      >
        <PeopleField
          inline
          multiple
          label="초대할 동료"
          name="초대할 동료"
          placeholder="동료를 선택해 주세요"
          disabled={action.busy}
          directory={{ ...directory, people: directory.members }}
          candidates={candidates}
          value={selection.filter((id) => candidates.some((m) => m.id === id))}
          onChange={setSelection}
        />
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            취소
          </Button>
          <Button type="submit" loading={action.busy} disabled={!selected.length}>
            {selected.length ? `${selected.length}명 초대` : '초대'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
