import type { Schema } from '@mingle/contracts'
import { Avatar, Badge, Button, Modal } from '@mingle/ui'
import { ChevronRight, UserRoundPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { alertFor, useAction, useCommand } from './controls'
import { PeopleField } from './people-picker'
import { avatarTone, type Directory, type Member, memberLabel, type Room } from './workspace-data'
import { Profile, useLeave } from './workspace-profile'

// One dialog with two steps. Anyone in the room may invite colleagues of the
// same company; the server rechecks the company and decides the join point.
export function People({
  directory,
  room,
  close,
  enter,
  refresh,
  chat,
  myStatus,
}: {
  directory: Directory
  room: Room
  close: () => void
  enter: (roomId: string) => void
  refresh: () => void
  chat: (person: Member) => void
  myStatus: () => void
}) {
  const { me } = directory
  const [step, setStep] = useState<'list' | 'invite' | 'profile'>('list')
  const [chosen, choose] = useState('')
  const { leave, onAfterClose } = useLeave(close)
  const [selection, setSelection] = useState<string[]>([])
  const action = useAction()
  const command = useCommand()
  const fresh = new Set(room.newMemberIds ?? [])
  // The step's own button disappears on each switch, so move focus with it:
  // into the search, or the field itself where a keyboard would cover the names, and back to '참여자 초대' on return.
  const opener = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const row = useRef<HTMLButtonElement>(null)
  const profile = useRef<HTMLDivElement>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    const from = shown.current
    shown.current = step
    const first = matchMedia('(pointer: coarse)').matches ? 'button' : 'input[type="search"]'
    const targets = {
      list: from === 'profile' ? row.current : opener.current,
      invite: form.current?.querySelector<HTMLElement>(first),
      profile: profile.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>('.mg-modal-back'),
    }
    targets[step]?.focus()
  }, [step])
  const person = step === 'profile' && directory.members.find((member) => member.id === chosen)
  if (person)
    return (
      <Modal
        open
        width="narrow"
        title="구성원 프로필"
        back={{ label: '뒤로', onClick: () => setStep('list') }}
        onOpenChange={close}
        onAfterClose={onAfterClose}
      >
        <div ref={profile}>
          <Profile
            directory={directory}
            person={person}
            chat={room.kind === 'direct' ? undefined : chat}
            myStatus={myStatus}
            leave={leave}
          />
        </div>
      </Modal>
    )
  if (step !== 'invite')
    return (
      <Modal open title="대화 참여자" onOpenChange={close}>
        <div className="msw-form msw-people">
          <button type="button" ref={opener} className="msw-invite-open" onClick={() => setStep('invite')}>
            <span aria-hidden>
              <UserRoundPlus size={19} />
            </span>
            참여자 초대
          </button>
          {room.memberIds.map((id) => {
            const person = directory.members.find((member) => member.id === id)
            const line = (
              <>
                <Avatar
                  name={memberLabel(directory, id)}
                  tone={avatarTone(id)}
                  onDuty={person?.presence?.onDuty}
                />
                <span>{memberLabel(directory, id)}</span>
                {id === me && <Badge>나</Badge>}
                {fresh.has(id) && <Badge tone="blue">새 참여자</Badge>}
              </>
            )
            // Someone who left has no profile to open.
            if (!person)
              return (
                <div key={id} className="msw-participant">
                  {line}
                </div>
              )
            return (
              <Button
                key={id}
                variant="ghost"
                ref={id === chosen ? row : undefined}
                className="msw-participant"
                onClick={() => {
                  choose(id)
                  setStep('profile')
                }}
              >
                {line}
                <ChevronRight size={16} aria-hidden />
              </Button>
            )
          })}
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
