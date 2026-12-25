import type { Schema } from '@mingle/contracts'
import { Avatar } from '@mingle/ui'
import { Mention } from '@mingle/ui/patterns/work'
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { isAwayFromTalk, PresenceText } from './presence'
import { avatarTone, type Directory, groupsOf, memberLabel } from './workspace-data'
import './workspace-mention.css'

type Room = Schema['Room']
type Candidate = { id: string; name: string; detail: string; presence?: Schema['Presence'] }
const EVERYONE = '모두'
// 참여자 수가 이만큼 이상인 방에서는 @모두를 보내기 전에 한 번 묻는다.
export const EVERYONE_CONFIRM_FROM = 10

// Only people in the directory can be called; the server ignores anyone else,
// so former members are neither offered nor counted in @모두.
export function callable(directory: Directory, room: Room) {
  return room.memberIds.flatMap((id) => {
    const member = id === directory.me ? undefined : directory.members.find((m) => m.id === id)
    return member ? [member] : []
  })
}

// Same rule as the server: an @ at the start or after a space, and a
// participant whose name starts with 모두 wins over @모두.
export function callsEveryone(body: string, names: string[]) {
  for (let at = body.indexOf('@'); at >= 0; at = body.indexOf('@', at + 1)) {
    if (at > 0 && !/\s/.test(body[at - 1])) continue
    const rest = body.slice(at + 1)
    if (rest.startsWith(EVERYONE) && !names.some((name) => name && rest.startsWith(name))) return true
  }
  return false
}

// The word being typed right after an @ at the caret: "@박" → "박". An @ inside
// a word (a@b) or a gap after it closes the list.
function typedMention(text: string, caret: number) {
  const at = text.lastIndexOf('@', caret - 1)
  if (at < 0 || (at > 0 && !/\s/.test(text[at - 1]))) return undefined
  const query = text.slice(at + 1, caret)
  if (/\s/.test(query) || query.length > 20) return undefined
  return { at, query }
}

function highlight(name: string, query: string) {
  const from = query ? name.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (from < 0) return name
  return (
    <>
      {name.slice(0, from)}
      <mark>{name.slice(from, from + query.length)}</mark>
      {name.slice(from + query.length)}
    </>
  )
}

// Typing @ in a group room lists the room's own participants above the
// composer. Arrow keys move, Enter or a click inserts "@이름 ", Esc closes.
// Direct rooms never open the list; the server also ignores mentions there.
export function MentionPicker({
  directory,
  room,
  text,
  setText,
  children,
}: {
  directory: Directory
  room: Room
  text: string
  setText: (value: string) => void
  children: ReactNode
}) {
  const host = useRef<HTMLDivElement>(null)
  const list = useId()
  const [caret, setCaret] = useState<number>()
  const [closedAt, close] = useState<number>()
  const [active, setActive] = useState(0)
  // 고른 직후 목록이 닫혀도 무엇을 넣었는지 화면 읽기로만 알린다.
  const [said, say] = useState('')
  const composing = useRef(false)
  const shown = useRef<Candidate[]>([])
  const group = room.kind === 'group'
  const typed = group && caret !== undefined ? typedMention(text, caret) : undefined
  const others = callable(directory, room)
  const query = typed?.query.toLowerCase() ?? ''
  const people: Candidate[] = others
    .map((member) => ({
      id: member.id,
      name: memberLabel(directory, member.id),
      detail: [groupsOf(directory, member), member.title].filter(Boolean).join(' · '),
      presence: isAwayFromTalk(member.presence) ? member.presence : undefined,
    }))
    .filter((person) => person.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const everyone = others.length > 1 && EVERYONE.startsWith(typed?.query ?? '')
  const found: Candidate[] = [
    ...(everyone
      ? [{ id: '', name: EVERYONE, detail: `이 대화방 참여자 ${others.length}명에게 알려요` }]
      : []),
    ...people,
  ]
  // A half-built Korean syllable ("바" on the way to "박") matches nobody for a
  // moment. Keep the last list until the syllable is done instead of blinking.
  const options = !found.length && composing.current && typed ? shown.current : found
  if (found.length) shown.current = found
  const open = !!typed && typed.at !== closedAt && options.length > 0
  const current = Math.min(active, options.length - 1)
  // The server calls everyone who has the picked name, so say so when two show.
  const named = options.filter((option) => option.id).map((option) => option.name)
  const twins = new Set(named).size < named.length
  // The footer scrolls, so the list floats above the composer instead of inside it.
  const [place, setPlace] = useState<CSSProperties>()
  useLayoutEffect(() => {
    if (!open) return
    function measure() {
      const box = host.current?.querySelector('.mg-composer')?.getBoundingClientRect()
      if (box)
        setPlace({
          left: box.left + 8,
          bottom: window.innerHeight - box.top + 8,
          width: Math.min(320, box.width - 16),
        })
    }
    measure()
    // The field grows with more lines and phones' keyboards shrink the view.
    const composer = host.current?.querySelector('.mg-composer')
    const watch = composer ? new ResizeObserver(measure) : undefined
    if (composer) watch?.observe(composer)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('scroll', measure)
    return () => {
      watch?.disconnect()
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('scroll', measure)
    }
  }, [open])

  // The shared composer owns the field, so the list attributes are set on it here.
  // A group field stays a combobox whether or not the list is open, so screen
  // readers do not re-announce a changed role while typing.
  useEffect(() => {
    const field = host.current?.querySelector('textarea')
    if (!field) return
    if (group) {
      field.setAttribute('role', 'combobox')
      field.setAttribute('aria-haspopup', 'listbox')
      field.setAttribute('aria-autocomplete', 'list')
      field.setAttribute('aria-expanded', String(open))
    } else {
      for (const name of ['role', 'aria-haspopup', 'aria-autocomplete', 'aria-expanded'])
        field.removeAttribute(name)
    }
    if (open) {
      field.setAttribute('aria-controls', list)
      field.setAttribute('aria-activedescendant', `${list}-${current}`)
    } else {
      field.removeAttribute('aria-controls')
      field.removeAttribute('aria-activedescendant')
    }
  }, [group, open, list, current])

  function track() {
    const field = host.current?.querySelector('textarea')
    if (field && document.activeElement === field) setCaret(field.selectionStart)
  }

  function pick(option: Candidate) {
    if (!typed) return
    const inserted = `@${option.name} `
    const next = text.slice(0, typed.at) + inserted + text.slice(caret)
    const position = typed.at + inserted.length
    setText(next)
    setActive(0)
    const same = others.filter((member) => memberLabel(directory, member.id) === option.name).length
    say(
      !option.id
        ? `@${EVERYONE} 넣음, 참여자 ${others.length}명에게 알려요`
        : same > 1
          ? `@${option.name} 넣음, 같은 이름 ${same}명에게 알려요`
          : `@${option.name} 넣음`,
    )
    placed.current = position
  }
  // Put the caret after the inserted name as soon as the new text is on screen.
  // Waiting for the next frame let quick typing land before the name and then
  // moved the caret back, closing the list under the next Enter.
  const placed = useRef<number>(undefined)
  useLayoutEffect(() => {
    const position = placed.current
    const field = host.current?.querySelector('textarea')
    if (position === undefined || !field) return
    placed.current = undefined
    field.focus()
    field.setSelectionRange(position, position)
    setCaret(position)
  })

  return (
    <div
      ref={host}
      className="msw-mention-host"
      onKeyDownCapture={(e) => {
        if (!open || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
        // Shift+Enter still breaks the line and Ctrl+Enter still sends.
        if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          e.stopPropagation()
          const step = e.key === 'ArrowDown' ? 1 : -1
          setActive((current + step + options.length) % options.length)
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
          pick(options[current])
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close(typed?.at)
        }
      }}
      // Bubble phase on purpose: React handles the capture phase as a separate
      // event and renders in between, which resets the field before onChange.
      onInput={() => {
        setActive(0)
        say('')
        requestAnimationFrame(track)
      }}
      onCompositionStartCapture={() => {
        composing.current = true
      }}
      onCompositionEndCapture={() => {
        composing.current = false
        requestAnimationFrame(track)
      }}
      onKeyUpCapture={track}
      onClickCapture={track}
      onFocusCapture={track}
      onBlurCapture={() => setCaret(undefined)}
    >
      <span className="msw-sr" aria-live="polite">
        {open
          ? `멘션할 참여자 ${options.length}명, 위아래 화살표로 고르고 Enter로 넣어요` +
            (twins ? '. 같은 이름이 있어 모두 함께 불려요' : '')
          : said}
      </span>
      {open && (
        <div className="msw-mention-list" style={place}>
          <b aria-hidden>이 대화방 참여자</b>
          <div role="listbox" id={list} aria-label="멘션할 참여자">
            {options.map((option, i) => (
              <div
                key={option.id || 'everyone'}
                id={`${list}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === current}
                // Keep the caret in the field while choosing with the pointer.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(option)}
                onKeyDown={() => undefined}
                onMouseEnter={() => setActive(i)}
              >
                {option.id ? (
                  <Avatar name={option.name} tone={avatarTone(option.id)} />
                ) : (
                  <span className="msw-mention-all" aria-hidden>
                    @
                  </span>
                )}
                <span>
                  <span className="msw-mention-name">
                    <b>{highlight(option.name, typed?.query ?? '')}</b>
                    <PresenceText
                      presence={option.presence}
                      timeZone={directory.session.timeZone}
                      message={false}
                    />
                  </span>
                  {option.detail && <small>{option.detail}</small>}
                </span>
              </div>
            ))}
          </div>
          {twins && <p className="msw-mention-note">이름이 같은 참여자는 함께 불려요.</p>}
        </div>
      )}
      {children}
    </div>
  )
}

// Draw only the calls the server confirmed. At each @ the longest confirmed
// name wins, the same rule the server used to resolve the body.
export function MentionText({
  directory,
  body,
  ids,
  all,
}: {
  directory: Directory
  body: string
  ids?: string[]
  all?: boolean
}) {
  const names = [
    ...new Set([...(ids ?? []).map((id) => memberLabel(directory, id)), ...(all ? [EVERYONE] : [])]),
  ]
  if (!names.length) return <>{body}</>
  names.sort((a, b) => b.length - a.length)
  const parts: ReactNode[] = []
  let from = 0
  for (let at = body.indexOf('@'); at >= 0; at = body.indexOf('@', at + 1)) {
    const name = names.find((candidate) => body.startsWith(candidate, at + 1))
    if (!name) continue
    parts.push(body.slice(from, at), <Mention key={at} name={name} />)
    from = at + 1 + name.length
    at = from - 1
  }
  parts.push(body.slice(from))
  return <>{parts}</>
}

export function mentionsMe(
  message: { senderId: string; mentionIds?: string[]; mentionAll?: boolean },
  me: string,
) {
  return message.senderId !== me && (!!message.mentionAll || !!message.mentionIds?.includes(me))
}
