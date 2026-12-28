import type { Schema } from '@mingle/contracts'
import { Button, IconButton, Input } from '@mingle/ui'
import { X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, type Ref, useId, useState } from 'react'
import { isAddress, type Recipient } from './mail-start'
import { MemberAvatar } from './photos'
import { avatarTone, type Directory } from './workspace-data'

export type MailPerson = Schema['MailPerson']
const shown = 6

/** Reads what was typed or pasted: addresses, "이름 <주소>", or the full name of one colleague. */
export function readRecipients(text: string, people: MailPerson[]): Recipient[] {
  return text.split(/[,;\n]/).flatMap((part) => {
    const typed = part.trim()
    if (!typed) return []
    const named = typed.match(/^"?([^"<]*?)"?\s*<([^<>]+)>$/)
    const address = (named?.[2] ?? typed).trim().toLowerCase()
    const known = people.filter((p) => p.address === address || p.name === typed)
    if (known.length === 1) return known
    return [{ address, name: named?.[1].trim() || address }]
  })
}

/** One line of recipients: the chosen ones as chips, and a field that finds colleagues by name. */
export function Recipients({
  label,
  value,
  taken,
  people,
  directory,
  text,
  problem,
  input,
  setText,
  onChange,
  children,
}: {
  label: string
  value: Recipient[]
  /** Everyone already on this mail, so nobody is offered twice. */
  taken: Recipient[]
  people: MailPerson[]
  directory: Directory
  text: string
  problem?: string
  input?: Ref<HTMLInputElement>
  setText: (text: string) => void
  onChange: (value: Recipient[]) => void
  children?: ReactNode
}) {
  const id = useId()
  const [active, setActive] = useState(0)
  const [closed, close] = useState(false)
  const teamOf = (person: MailPerson) => {
    const member = directory.members.find((m) => m.id === person.memberId)
    return directory.teams.find((team) => team.id === member?.teamIds[0])?.name
  }
  const term = text.trim().toLowerCase()
  const used = new Set(taken.map((p) => p.address))
  const found =
    term && !closed
      ? people
          .filter(
            (p) =>
              !used.has(p.address) &&
              [p.name, p.address, teamOf(p) ?? ''].some((field) => field.toLowerCase().includes(term)),
          )
          .slice(0, shown)
      : []
  const at = Math.min(active, found.length - 1)
  function add(next: Recipient[]) {
    const known = new Set(used)
    onChange([...value, ...next.filter((p) => !known.has(p.address) && known.add(p.address))])
    setText('')
    setActive(0)
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    const { key } = event
    if (key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
    else if (key === 'Escape' && found.length) close(true)
    else if ((key === 'ArrowDown' || key === 'ArrowUp') && found.length)
      setActive((at + (key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
    else if ((key === 'Enter' || key === ',' || key === ';') && term)
      add(key === 'Enter' && found.length && !isAddress(term) ? [found[at]] : readRecipients(text, people))
    else if (key !== 'Enter') return
    event.preventDefault()
  }
  return (
    <div className="msw-mail-field">
      <label htmlFor={id}>{label}</label>
      <div className="msw-mail-names">
        {value.map((person) => {
          const bad = !isAddress(person.address)
          return (
            <span key={person.address} title={person.address} data-bad={bad || undefined}>
              {person.name}
              {bad && <span className="msw-sr"> 주소 확인 필요</span>}
              <IconButton
                label={`${person.name} 빼기`}
                onClick={() => onChange(value.filter((p) => p !== person))}
              >
                <X size={14} />
              </IconButton>
            </span>
          )
        })}
        <Input
          ref={input}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={found.length > 0}
          aria-controls={found.length ? id + 'list' : undefined}
          aria-activedescendant={found.length ? `${id}-${at}` : undefined}
          aria-invalid={!!problem || undefined}
          aria-describedby={problem ? id + 'problem' : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={5000}
          value={text}
          onChange={(event) => {
            close(false)
            setActive(0)
            setText(event.target.value)
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text')
            if (text || !/[,;\n]/.test(pasted.trim())) return
            event.preventDefault()
            add(readRecipients(pasted, people))
          }}
          onKeyDown={onKeyDown}
          onBlur={() => term && add(readRecipients(text, people))}
        />
      </div>
      {children}
      {problem && (
        <small id={id + 'problem'} role="alert">
          {problem}
        </small>
      )}
      {found.length > 0 && (
        <div id={id + 'list'} role="listbox" aria-label={`${label} 추천`} className="msw-mail-suggest">
          {found.map((person, index) => (
            <Button
              key={person.address}
              id={`${id}-${index}`}
              role="option"
              variant="ghost"
              tabIndex={-1}
              aria-selected={index === at}
              // The field keeps the focus, so choosing does not first turn the typed letters into a chip.
              onPointerDown={(event) => event.preventDefault()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => add([person])}
            >
              <MemberAvatar
                memberId={person.memberId ?? ''}
                name={person.name}
                tone={avatarTone(person.memberId ?? person.address)}
                size={32}
              />
              <span>
                <b>{person.name}</b>
                <small>{[teamOf(person), person.address].filter(Boolean).join(' · ')}</small>
              </span>
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
