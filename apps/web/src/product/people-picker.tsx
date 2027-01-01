import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  IconButton,
  Notice,
  PersonName,
  PickField,
  type PickKind,
  PickPerson,
  SearchField,
} from '@mingle/ui'
import { ArrowDown, ArrowUp, Plus, UserRoundPlus, X } from 'lucide-react'
import { Popover } from 'radix-ui'
import { type ReactElement, type ReactNode, useState } from 'react'
import { modeLabels, nameOf, type PersonLabel } from './business-labels'
import type { FieldControl } from './field-errors'
import { statusTone } from './status-tones'

type Person = Schema['PublicMember']
type Team = Schema['Team']
type Stage = Schema['StageInput']
/** Everyone in the company, their teams, and who is choosing. */
export type PeopleDirectory = {
  people: Person[]
  /** Those who left included, to name someone chosen earlier. */
  names: PersonLabel[]
  teams: Team[]
  session: { membership: Pick<Schema['Session']['membership'], 'membershipId'> }
}

/** Me first, then the people who share a team with me, or with `near`, then everyone else by name. */
function inOrder({ people, session }: PeopleDirectory, candidates: Person[], near?: string) {
  const me = session.membership.membershipId
  const mine = new Set(people.find((person) => person.id === (near ?? me))?.teamIds)
  const rank = (person: Person) => (person.id === me ? 0 : person.teamIds.some((id) => mine.has(id)) ? 1 : 2)
  return candidates.toSorted((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName, 'ko'))
}

/** What tells someone apart from a member with the same name: the team, or the email when that is the same. */
function apart({ people, teams }: PeopleDirectory, id: string) {
  const person = people.find((one) => one.id === id)
  const twins = people.filter((one) => one.id !== id && one.displayName === person?.displayName)
  if (!person || !twins.length) return
  const team = teams.find((one) => one.id === person.teamIds[0])?.name
  // Teams under different parents may share a name, so the names are what is compared.
  const same = teams.filter((one) => one.name === team).map((one) => one.id)
  return team && !twins.some((one) => one.teamIds.some((id) => same.includes(id))) ? team : person.workEmail
}
/** A name that is read on its own, away from the list. */
function fullName(directory: PeopleDirectory, id: string) {
  const more = apart(directory, id)
  return nameOf(directory.names, id) + (more ? ` (${more})` : '')
}

/** Group rooms or teams offered above the people, for what may go to both. */
export type RoomChoices = {
  rooms: { id: string; name: string; tag?: string }[]
  /** What they are, at the right of each without one of its own. */
  tag?: string
  value: string[]
  max: number
  onChange: (ids: string[]) => void
}

type ListProps = {
  /** What is being chosen, read out as the name of the list. */
  name: string
  directory: PeopleDirectory
  /** Who can be chosen. Everyone unless given. */
  candidates?: Person[]
  kind: PickKind
  value: string[]
  max?: number
  /** The first row, which chooses nobody. Left out where someone has to be chosen. */
  none?: string
  rooms?: RoomChoices
  /** Whose teammates come first. Mine unless given. */
  near?: string
  /** Place in the order, for lists where it counts. */
  stepOf?: (id: string) => number | undefined
  onPick: (id: string, chosen: boolean) => void
  onNone?: () => void
  /** A command under the names. */
  footer?: ReactNode
}

/** The one list people are chosen from: a search and the names, each with a team at the right. */
function PeopleList({
  name,
  directory,
  candidates = directory.people,
  kind,
  value,
  max = Number.POSITIVE_INFINITY,
  none,
  rooms,
  near,
  stepOf,
  onPick,
  onNone,
  footer,
}: ListProps) {
  const { teams } = directory
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const known = new Set(candidates.map((person) => person.id))
  const teamNames = (person: Person) =>
    person.teamIds.flatMap((id) => teams.find((team) => team.id === id)?.name ?? [])
  // A team everyone here belongs to tells nobody apart.
  const oneTeam = teams.some((team) => candidates.every((person) => person.teamIds.includes(team.id)))
  const found = inOrder(directory, candidates, near).filter(
    (person) =>
      !term || [person.displayName, ...teamNames(person)].some((text) => text.toLowerCase().includes(term)),
  )
  const foundRooms = rooms?.rooms.filter((room) => !term || room.name.toLowerCase().includes(term)) ?? []
  const lost = term ? [] : value.filter((id) => !known.has(id))
  const row = (person: Person) => {
    const checked = value.includes(person.id)
    const names = teamNames(person)
    const tag = names.find((text) => term && text.toLowerCase().includes(term)) ?? names[0]
    const more = apart(directory, person.id)
    const email = more === person.workEmail
    return (
      <PickPerson
        key={person.id}
        name={person.displayName + (person.id === directory.session.membership.membershipId ? ' (나)' : '')}
        detail={email ? more : undefined}
        tag={oneTeam && (!more || email) ? undefined : tag}
        kind={kind}
        step={checked ? stepOf?.(person.id) : undefined}
        checked={checked}
        disabled={!checked && kind !== 'one' && value.length >= max}
        onPick={(chosen) => onPick(person.id, chosen)}
      />
    )
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would need a legend repeating the field's name
    <div role="group" aria-label={name} className="mg-pick-box">
      {/* Teams are searched too, though the field only asks for a name. */}
      <SearchField
        label={rooms ? `${rooms.tag ?? '대화방'}·이름 검색` : '이름 검색'}
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          // Never submits the form around it. The only match is chosen right away.
          e.preventDefault()
          const [only] = found
          if (found.length !== 1 || foundRooms.length || value.includes(only.id)) return
          if (kind === 'one' || value.length < max) onPick(only.id, true)
        }}
      />
      <ul className="mg-pick-scroll">
        {none && !term && (
          <PickPerson name={none} kind="one" checked={!value.length} onPick={() => onNone?.()} />
        )}
        {lost.map((id) => (
          <PickPerson
            key={id}
            name={nameOf(directory.names, id)}
            tag="선택 불가"
            kind={kind === 'one' ? 'many' : kind}
            step={stepOf?.(id)}
            checked
            onPick={() => onPick(id, false)}
          />
        ))}
        {rooms &&
          foundRooms.map((room) => {
            const checked = rooms.value.includes(room.id)
            return (
              <PickPerson
                key={room.id}
                name={room.name}
                tag={room.tag ?? rooms.tag ?? '대화방'}
                kind="many"
                checked={checked}
                disabled={!checked && rooms.value.length >= rooms.max}
                onPick={(chosen) =>
                  rooms.onChange(
                    chosen ? [...rooms.value, room.id] : rooms.value.filter((id) => id !== room.id),
                  )
                }
              />
            )
          })}
        {found.map(row)}
        {!found.length && !foundRooms.length && (
          <li className="mg-pick-empty">
            {term ? '검색 결과가 없어요.' : '선택할 수 있는 구성원이 없어요.'}
          </li>
        )}
      </ul>
      {footer}
    </div>
  )
}

/** Floats the list over the page, so nothing under the field moves. */
export function Floating({
  name,
  open,
  onOpenChange,
  trigger,
  align = 'end',
  children,
}: {
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: ReactElement
  align?: 'start' | 'end'
  children: ReactNode
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="mg-pick-menu"
          aria-label={name}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          // A dialog stops scrolling outside itself, and the list is outside it in the document.
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onOpenAutoFocus={(e) => {
            const list = e.currentTarget as HTMLElement
            // On a touch screen the keyboard would cover the names right away.
            const touch = matchMedia('(pointer: coarse)').matches
            // A list without a search box starts on what is chosen now.
            const chosen = list.querySelector('[type="search"]')
              ? null
              : list.querySelector<HTMLInputElement>('input:checked')
            if (!touch && !chosen) return
            e.preventDefault()
            ;(touch ? list : chosen)?.focus()
          }}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** One thing out of a short list of names, in the same floating list people are chosen from. */
export function ChoiceField({
  label,
  name,
  options,
  value,
  placeholder,
  onChange,
  ...mark
}: {
  label: ReactNode
  name: string
  options: { id: string; name: string }[]
  value?: string
  placeholder: string
  onChange: (id: string) => void
} & Pick<FieldControl, 'data-field' | 'aria-invalid' | 'aria-describedby'>) {
  const [open, setOpen] = useState(false)
  return (
    <Floating
      name={name}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <PickField
          label={label}
          value={options.find((option) => option.id === value)?.name}
          placeholder={placeholder}
          open={open}
          {...mark}
        />
      }
    >
      <div className="mg-pick-box">
        <ul className="mg-pick-scroll">
          {options.map((option) => (
            <PickPerson
              key={option.id}
              name={option.name}
              kind="one"
              checked={option.id === value}
              onPick={() => {
                onChange(option.id)
                setOpen(false)
              }}
            />
          ))}
        </ul>
      </div>
    </Floating>
  )
}

type ChoiceProps = Omit<ListProps, 'kind' | 'stepOf' | 'onPick' | 'onNone' | 'footer' | 'directory'> & {
  /** Missing while it is still loading. */
  directory?: PeopleDirectory
  multiple?: boolean
  /** The order of choosing counts, as in an approval route. */
  ordered?: boolean
  onChange: (ids: string[]) => void
}
function Choices({
  directory,
  multiple,
  ordered,
  value,
  onChange,
  close,
  ...list
}: ChoiceProps & { close: () => void }) {
  if (!directory)
    return (
      <p role="status" className="mg-pick-empty">
        불러오는 중…
      </p>
    )
  return (
    <PeopleList
      {...list}
      directory={directory}
      kind={ordered ? 'order' : multiple ? 'many' : 'one'}
      value={value}
      stepOf={ordered ? (id) => value.indexOf(id) + 1 : undefined}
      onNone={() => {
        onChange([])
        close()
      }}
      onPick={(id, chosen) => {
        if (multiple) return onChange(chosen ? [...value, id] : value.filter((one) => one !== id))
        onChange(chosen ? [id] : [])
        if (chosen) close()
      }}
    />
  )
}

/** The list opened by any button, for a filter or a small command. */
export function PeopleMenu({
  trigger,
  align,
  ...choices
}: ChoiceProps & { trigger: ReactElement; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false)
  return (
    <Floating name={choices.name} open={open} onOpenChange={setOpen} trigger={trigger} align={align}>
      <Choices {...choices} close={() => setOpen(false)} />
    </Floating>
  )
}

/**
 * A field that opens the list. Choosing one person closes it; several are chosen one after another.
 * `inline` is for windows whose purpose is choosing people: the list is open from the start and takes
 * its own place, so it never covers the button that finishes.
 */
export function PeopleField({
  label,
  placeholder,
  inline,
  disabled,
  mark,
  display,
  ...choices
}: ChoiceProps & {
  label: ReactNode
  placeholder?: string
  inline?: boolean
  disabled?: boolean
  mark?: FieldControl
  /** Shown in the field instead of the chosen names. */
  display?: string
}) {
  const [open, setOpen] = useState(!!inline)
  const { directory, value, multiple, ordered, rooms, none } = choices
  const names = [
    ...(rooms?.value ?? []).map((id) => rooms?.rooms.find((room) => room.id === id)?.name ?? ''),
    ...value.map((id) => (directory ? fullName(directory, id) : '…')),
  ]
  const field = (
    <PickField
      label={
        <>
          {label}{' '}
          {multiple && display === undefined && names.length > 0 && (
            <Badge>{names.length + (rooms ? '곳' : '명')}</Badge>
          )}
        </>
      }
      value={display ?? names.join(ordered ? ' → ' : ', ')}
      placeholder={placeholder ?? none ?? '선택 안 함'}
      open={open}
      disabled={disabled}
      data-field={mark?.['data-field']}
      aria-invalid={mark?.['aria-invalid']}
      aria-describedby={mark?.['aria-describedby']}
      onClick={inline ? () => setOpen(!open) : undefined}
    />
  )
  const list = <Choices {...choices} close={() => setOpen(false)} />
  if (!inline)
    return (
      <Floating name={choices.name} open={open} onOpenChange={setOpen} trigger={field}>
        {list}
      </Floating>
    )
  return (
    <div className="mg-pick-inline">
      {field}
      {open && (
        <fieldset disabled={disabled} className="mg-pick-menu">
          {list}
        </fieldset>
      )}
    </div>
  )
}

/** An account as the list shows it, for the management screens. */
export const asPerson = (member: Schema['AdminMember']) =>
  ({
    id: member.id,
    displayName: member.displayName,
    teamIds: member.teamIds,
    title: member.contact?.title,
    workEmail: member.email,
  }) as Person

/** The first problem of a route. `stage` is missing when nobody was chosen yet. */
export type StageIssue = { stage?: number; message: string }
export function stageProblem(
  stages: Stage[],
  enabled: Schema['ApprovalMode'][],
  people: Person[],
): StageIssue | undefined {
  if (!stages.length) return { message: '결재자를 선택해 주세요.' }
  for (const [stage, { mode, approverIds }] of stages.entries()) {
    if (!enabled.includes(mode))
      return { stage, message: '지금은 쓸 수 없는 결재 방식이에요. 빼고 다시 선택해 주세요.' }
    if (approverIds.some((id) => !people.some((person) => person.id === id)))
      return { stage, message: '선택할 수 없는 구성원을 빼고 다시 선택해 주세요.' }
    if (mode === 'sequential' && !approverIds.length) return { stage, message: '결재자를 선택해 주세요.' }
    if (mode === 'parallel' && approverIds.length < 2)
      return { stage, message: '병렬 합의에는 합의자를 두 명 이상 선택해 주세요.' }
  }
}

/**
 * The approval route: a field that opens the list. One approver shows in the field; more of them make steps
 * under it, in the order chosen. A parallel step takes everyone chosen until the list closes.
 */
export function RouteEditor({
  directory,
  people,
  enabled,
  stages,
  onChange,
  invalid,
}: {
  directory: PeopleDirectory
  people: Person[]
  enabled: Schema['ApprovalMode'][]
  stages: Stage[]
  onChange: (stages: Stage[]) => void
  /** Marks the step the issue blames, or the list when it is about no step. */
  invalid?: { field: FieldControl; message: ReactNode; issue?: StageIssue }
}) {
  const [target, setTarget] = useState<number>()
  const [shown, show] = useState(false)
  const serial = enabled.includes('sequential')
  const parallel = enabled.includes('parallel')
  if (!serial && !parallel)
    return <Notice tone="warning">순차 결재 또는 병렬 합의를 허용해야 결재선을 작성할 수 있어요.</Notice>

  const open = (index: number | undefined) =>
    index !== undefined && parallel && stages[index]?.mode === 'parallel' ? index : undefined
  const blamed = invalid?.issue?.stage
  // Without sequential steps everyone checked joins the last parallel step.
  const aim =
    open(target) ??
    open(blamed) ??
    (serial ? undefined : open(stages.findLastIndex((stage) => stage.mode === 'parallel')))
  const empty = aim !== undefined && !stages[aim].approverIds.length
  const [first] = stages
  // One approver has no order to change, so the field itself holds the name.
  const alone = stages.length === 1 && serial && first.mode === 'sequential' && first.approverIds.length === 1
  const onField = invalid && (blamed === undefined || alone) ? invalid : undefined

  /** Applies the change and keeps aiming at the same step wherever it moved. */
  function put(next: Stage[], aimed?: Stage) {
    const at = aimed ? next.indexOf(aimed) : -1
    setTarget(at < 0 ? undefined : at)
    onChange(next)
  }
  const aimed = aim === undefined ? undefined : stages[aim]
  function pick(personId: string, chosen: boolean) {
    if (!chosen) {
      let kept = aimed
      const next = stages.flatMap((stage) => {
        if (!stage.approverIds.includes(personId)) return [stage]
        const left = { ...stage, approverIds: stage.approverIds.filter((one) => one !== personId) }
        if (stage === aimed) kept = left
        return left.approverIds.length || stage === aimed ? [left] : []
      })
      return put(next, kept)
    }
    if (aimed) {
      const more = { ...aimed, approverIds: [...aimed.approverIds, personId] }
      return put(
        stages.map((stage) => (stage === aimed ? more : stage)),
        more,
      )
    }
    const added: Stage = { mode: serial ? 'sequential' : 'parallel', approverIds: [personId] }
    put([...stages, added], serial ? undefined : added)
  }
  function move(index: number, offset: number) {
    const next = [...stages]
    next.splice(index + offset, 0, ...next.splice(index, 1))
    put(next, aimed)
  }
  function addParallel() {
    const added: Stage = { mode: 'parallel', approverIds: [] }
    put([...stages, added], added)
    show(true)
  }
  function toggle(next: boolean) {
    show(next)
    if (next) return
    // A parallel step nobody was chosen for goes away with the list.
    if (empty) put(stages.filter((stage) => stage !== aimed))
    else setTarget(undefined)
  }
  const chosen = [...new Set(stages.flatMap((stage) => stage.approverIds))]
  const count = aim === undefined ? chosen.length : (stages[aim]?.approverIds.length ?? 0)
  const naming = aim === undefined ? '결재자' : `${aim + 1}단계 합의자`
  return (
    <div className="mg-pick-stack">
      <Floating
        name={naming}
        open={shown}
        onOpenChange={toggle}
        trigger={
          <PickField
            label={
              <>
                {naming} {count > 0 && <Badge>{count}명</Badge>}
              </>
            }
            value={alone ? fullName(directory, first.approverIds[0]) : undefined}
            placeholder={aim !== undefined ? '합의자 추가' : count ? '결재자 추가' : '결재자를 선택해 주세요'}
            open={shown}
            data-field={onField?.field['data-field']}
            aria-invalid={onField?.field['aria-invalid']}
            aria-describedby={onField?.field['aria-describedby']}
          />
        }
      >
        <PeopleList
          name={naming}
          directory={directory}
          candidates={people}
          kind="order"
          value={chosen}
          stepOf={(one) => stages.findIndex((stage) => stage.approverIds.includes(one)) + 1}
          onPick={pick}
          footer={
            // Not while a parallel step is being filled, unless there is no other kind of step.
            parallel &&
            !empty &&
            (aim === undefined) === serial && (
              <Button
                variant="ghost"
                className="mg-pick-more"
                onClick={(e) => {
                  // The button goes away, so the search takes the focus.
                  e.currentTarget.closest('.mg-pick-box')?.querySelector('input')?.focus()
                  addParallel()
                }}
              >
                <Plus size={16} />
                병렬 합의 추가
              </Button>
            )
          }
        />
      </Floating>
      {onField?.message}
      {stages.length > 0 && !alone && (
        <ol className="mg-pick-lines">
          {stages.map((stage, index) => {
            const both = stage.mode === 'parallel'
            const full = stage.approverIds.map((one) => fullName(directory, one)).join(', ')
            const subject = full || `${index + 1}단계`
            const wrong = invalid && blamed === index ? invalid : undefined
            const only = both ? undefined : directory.people.find((p) => p.id === stage.approverIds[0])
            const team = directory.teams.find((one) => one.id === only?.teamIds[0])?.name
            const usable = enabled.includes(stage.mode)
            return (
              <li
                // A step has no identity of its own and may repeat a person, so its place is the key.
                // biome-ignore lint/suspicious/noArrayIndexKey: positional steps
                key={index}
                data-active={(both && aim === index) || undefined}
                tabIndex={wrong ? -1 : undefined}
                data-field={wrong?.field['data-field']}
                aria-describedby={wrong?.field['aria-describedby']}
              >
                <div className="mg-pick-line">
                  <span className="mg-pick-step">{index + 1}</span>
                  <span className="mg-pick-who">
                    <PersonName name={only?.displayName || full || '합의자를 선택해 주세요'} />
                    {team && <span className="mg-pick-tag">{team}</span>}
                    {(both || !usable) && (
                      <Badge tone={usable ? 'neutral' : statusTone('확인 필요')}>
                        {modeLabels[stage.mode]}
                      </Badge>
                    )}
                  </span>
                  <span className="mg-pick-moves">
                    {both && usable && aim !== index && (
                      <IconButton
                        label={`${subject} 합의자 선택`}
                        onClick={() => {
                          setTarget(index)
                          show(true)
                        }}
                      >
                        <UserRoundPlus size={16} />
                      </IconButton>
                    )}
                    {stages.length > 1 && (
                      <>
                        <IconButton
                          label={`${subject} 앞으로`}
                          disabled={!index}
                          onClick={() => move(index, -1)}
                        >
                          <ArrowUp size={16} />
                        </IconButton>
                        <IconButton
                          label={`${subject} 뒤로`}
                          disabled={index === stages.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          <ArrowDown size={16} />
                        </IconButton>
                      </>
                    )}
                    <IconButton
                      label={`${subject} 빼기`}
                      onClick={() =>
                        put(
                          stages.filter((one) => one !== stage),
                          aimed,
                        )
                      }
                    >
                      <X size={16} />
                    </IconButton>
                  </span>
                </div>
                {wrong?.message}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
