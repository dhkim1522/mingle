import type { Schema } from '@mingle/contracts'
import { Avatar, Badge, Button, IconButton, Modal, SearchField } from '@mingle/ui'
import { UserRoundPlus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { alertFor, useAction, useCommand } from './controls'
import { avatarTone, type Directory, groupsOf, matches, memberLabel, type Room } from './workspace-data'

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
  const [query, search] = useState('')
  const [selection, setSelection] = useState<string[]>([])
  const action = useAction()
  const command = useCommand()
  const fresh = new Set(room.newMemberIds ?? [])
  // The step's own button disappears on each switch, so move focus with it:
  // into the search field, and back to '참여자 초대' on return.
  const opener = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const shown = useRef(step)
  useEffect(() => {
    if (shown.current === step) return
    shown.current = step
    ;(step === 'invite' ? field : opener).current?.focus()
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
            </div>
          ))}
        </div>
      </Modal>
    )
  const candidates = directory.members.filter((m) => !room.memberIds.includes(m.id))
  const selected = candidates.filter((m) => selection.includes(m.id))
  const results = candidates.filter((m) => matches(directory, m, query))
  const toggle = (id: string, on: boolean) =>
    setSelection((ids) => (on ? [...ids, id] : ids.filter((item) => item !== id)))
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
        className="msw-form msw-invite"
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
        <SearchField
          ref={field}
          label="동료 검색"
          placeholder="이름이나 팀으로 검색"
          value={query}
          autoComplete="off"
          onChange={(e) => search(e.target.value)}
        />
        {selected.length > 0 && (
          <ul className="msw-chips" aria-label="선택한 동료">
            {selected.map((m) => (
              <li key={m.id}>
                {m.displayName}
                <IconButton label={`${m.displayName} 선택 해제`} onClick={() => toggle(m.id, false)}>
                  <X size={14} />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        <fieldset className="msw-fields msw-pick" aria-label="초대할 동료">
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
                  type="checkbox"
                  value={member.id}
                  aria-label={[member.displayName, details].filter(Boolean).join(' · ')}
                  checked={selection.includes(member.id)}
                  onChange={(e) => toggle(member.id, e.target.checked)}
                />
              </label>
            )
          })}
          {!results.length && <p>{query ? '찾는 동료가 없어요.' : '초대할 수 있는 동료가 없어요.'}</p>}
        </fieldset>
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
