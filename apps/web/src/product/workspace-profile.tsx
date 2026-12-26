import { Avatar, Button, Modal } from '@mingle/ui'
import { useRef } from 'react'
import { CopyButton } from './controls'
import { PresenceText } from './presence'
import { avatarTone, type Directory, groupsOf, type Member } from './workspace-data'

type ProfileProps = {
  directory: Directory
  person: Member
  /** Leave out where this conversation is already open. */
  chat?: (person: Member) => void
  myStatus: () => void
}

// What colleagues may see of a member, opened from the address book and chats.
// This is the only place that names a colleague's state.
export function MemberProfile({ close, ...profile }: ProfileProps & { close: () => void }) {
  const { leave, onAfterClose } = useLeave(close)
  return (
    <Modal width="narrow" title="구성원 프로필" open onOpenChange={close} onAfterClose={onAfterClose}>
      <Profile {...profile} leave={leave} />
    </Modal>
  )
}

// The next dialog opens once this one is gone, so that focus moves to it.
export function useLeave(close: () => void) {
  const next = useRef<() => void>(undefined)
  return {
    leave: (then: () => void) => {
      next.current = then
      close()
    },
    onAfterClose: () => {
      const then = next.current
      next.current = undefined
      then?.()
    },
  }
}

/** The content alone, for a dialog that has other steps. */
export function Profile({
  directory,
  person,
  chat,
  myStatus,
  leave,
}: ProfileProps & { leave: (then: () => void) => void }) {
  const { session, me } = directory
  const talk = session.menus.includes('chat') ? chat : undefined
  return (
    <div className="msw-form">
      <div className="msw-profile">
        <Avatar
          name={person.displayName}
          tone={avatarTone(person.id)}
          size={75}
          onDuty={person.presence?.onDuty}
        />
        <h2>{person.displayName}</h2>
        {person.title && <p>{person.title}</p>}
      </div>
      <div className="msw-profile-data">
        {person.presence && (
          <p>
            <span>상태</span>
            <PresenceText presence={person.presence} timeZone={session.timeZone} />
          </p>
        )}
        <p>
          <span>소속</span>
          <b>{groupsOf(directory, person) || '소속 팀 없음'}</b>
        </p>
        {person.workEmail && (
          <p>
            <span>이메일</span>
            <Contact
              label="이메일"
              value={person.workEmail}
              href={`mailto:${encodeURIComponent(person.workEmail).replace('%40', '@')}`}
            />
          </p>
        )}
        {person.workPhone && (
          <p>
            <span>연락처</span>
            <Contact
              label="연락처"
              value={person.workPhone}
              href={`tel:${person.workPhone.replace(/[^\d+]/g, '')}`}
            />
          </p>
        )}
      </div>
      {(person.id === me || talk) && (
        <div className="mx-actions">
          {person.id === me ? (
            <Button variant="secondary" onClick={() => leave(myStatus)}>
              내 상태 변경
            </Button>
          ) : (
            <Button onClick={() => leave(() => talk?.(person))}>1:1 대화</Button>
          )}
        </div>
      )}
    </div>
  )
}

function Contact({ label, value, href }: { label: string; value: string; href: string }) {
  return (
    <span className="msw-contact">
      <a className="msw-link" href={href}>
        {value}
      </a>
      <CopyButton label={label} object={label + (label === '이메일' ? '을' : '를')} value={value} />
    </span>
  )
}
