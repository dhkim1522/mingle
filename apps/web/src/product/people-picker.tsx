import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  IconButton,
  Notice,
  PersonName,
  PickField,
  PickGroup,
  type PickKind,
  PickPerson,
  SearchField,
} from '@mingle/ui'
import { ArrowDown, ArrowUp, Check, Plus, UserRoundPlus, X } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { modeLabels, nameOf, type PersonLabel } from './business-labels'
import type { FieldControl } from './field-errors'

type Person = Schema['PublicMember']
type Team = Schema['Team']
type Stage = Schema['StageInput']
/** Everyone in the company, their teams, and who is choosing. */
export type PeopleDirectory = {
  people: Person[]
  /** Those who left included, to name someone chosen earlier. */
  names: PersonLabel[]
  teams: Team[]
  session: Schema['Session']
}

type Branch = { team: Team; people: Person[]; branches: Branch[]; members: Set<string> }
const recentShown = 3
const recentKept = 5

/** The visible part of the organization: teams nobody can be chosen from are left out. */
function organize(teams: Team[], people: Person[]) {
  const known = new Set(teams.map((team) => team.id))
  // A team whose parent is gone or hidden stands at the top.
  const above = ({ parentId }: Team) => (parentId && known.has(parentId) ? parentId : '')
  const grow = (parent: string): Branch[] =>
    teams
      .filter((team) => above(team) === parent)
      .flatMap((team) => {
        const own = people.filter((person) => person.teamIds.includes(team.id))
        const branches = grow(team.id)
        const members = new Set([...own.map((p) => p.id), ...branches.flatMap((b) => [...b.members])])
        return members.size ? [{ team, people: own, branches, members }] : []
      })
  const roots = grow('')
  const placed = new Set(roots.flatMap((root) => [...root.members]))
  return { roots, rest: people.filter((person) => !placed.has(person.id)) }
}

/** My teams and what is above them, or the top level when I have no team to show. */
function firstOpen({ people, teams, session }: PeopleDirectory, roots: Branch[]) {
  const mine = new Set(people.find((p) => p.id === session.membership.membershipId)?.teamIds)
  const open = new Set<string>()
  const visit = (branch: Branch): boolean => {
    const inside = branch.branches.map(visit).some(Boolean)
    if (inside || mine.has(branch.team.id)) open.add(branch.team.id)
    return open.has(branch.team.id)
  }
  for (const root of roots) visit(root)
  return open.size || !teams.length ? open : new Set(roots.map((root) => root.team.id))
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

const recentKey = ({ membership }: Schema['Session']) =>
  `mingle.people.recent.${membership.tenantId}.${membership.membershipId}`
function readRecent(session: Schema['Session']): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(recentKey(session)) ?? '[]')
    return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}
function remember(session: Schema['Session'], id: string) {
  const next = [id, ...readRecent(session).filter((one) => one !== id)].slice(0, recentKept)
  try {
    localStorage.setItem(recentKey(session), JSON.stringify(next))
  } catch {
    // Storage may be unavailable in a private browser window.
  }
}

type ListProps = {
  /** What is being chosen, read out as the name of the list. */
  label: string
  directory: PeopleDirectory
  /** Who can be chosen. Everyone unless given. */
  candidates?: Person[]
  kind: PickKind
  value: string[]
  max?: number
  /** Place in the order, for lists where it counts. */
  stepOf?: (id: string) => number | undefined
  onPick: (id: string, chosen: boolean) => void
  mark?: FieldControl
  children?: ReactNode
}

/** The one list people are chosen from: search, recent choices, then the organization. */
function PeopleList({
  label,
  directory,
  candidates = directory.people,
  kind,
  value,
  max = Number.POSITIVE_INFINITY,
  stepOf,
  onPick,
  mark,
  children,
}: ListProps) {
  const { teams, session } = directory
  const [query, setQuery] = useState('')
  // Read once, so rows do not move while several people are being chosen.
  const [recent] = useState(() => readRecent(session))
  const { roots, rest } = useMemo(() => organize(teams, candidates), [teams, candidates])
  const [open, setOpen] = useState(() => firstOpen(directory, roots))
  const byId = new Map(candidates.map((person) => [person.id, person]))
  const seen = new Set<string>()
  const shared = new Set<string>()
  for (const { displayName } of candidates) (seen.has(displayName) ? shared : seen).add(displayName)
  const term = query.trim().toLowerCase()
  const teamNames = (person: Person) =>
    person.teamIds.flatMap((id) => teams.find((team) => team.id === id)?.name ?? [])
  const found = term
    ? candidates.filter((person) =>
        [person.displayName, person.title, person.workEmail, ...teamNames(person)].some((text) =>
          text?.toLowerCase().includes(term),
        ),
      )
    : []
  const latest = recent.flatMap((id) => byId.get(id) ?? []).slice(0, recentShown)
  const lost = value.filter((id) => !byId.has(id))

  function pick(id: string, chosen: boolean) {
    if (chosen) remember(session, id)
    onPick(id, chosen)
  }
  const row = (person: Person, depth = 0, tagged = false) => {
    const checked = value.includes(person.id)
    const names = tagged ? teamNames(person) : []
    return (
      <PickPerson
        key={person.id}
        name={person.displayName}
        detail={
          [person.title, shared.has(person.displayName) && person.workEmail]
            .filter(Boolean)
            .join('\u00a0· ') || undefined
        }
        tag={names.find((name) => term && name.toLowerCase().includes(term)) ?? names[0]}
        depth={depth}
        kind={kind}
        step={checked ? stepOf?.(person.id) : undefined}
        checked={checked}
        disabled={!checked && kind !== 'one' && value.length >= max}
        onPick={(chosen) => pick(person.id, chosen)}
      />
    )
  }
  const group = (id: string, name: string, count: number, depth: number, inside: () => ReactNode) => (
    <PickGroup
      key={id}
      name={name}
      count={count}
      depth={depth}
      open={open.has(id)}
      onToggle={() => {
        const next = new Set(open)
        if (!next.delete(id)) next.add(id)
        setOpen(next)
      }}
    >
      {open.has(id) && inside()}
    </PickGroup>
  )
  const branch = ({ team, people, branches, members }: Branch, depth = 0): ReactNode =>
    group(team.id, team.name, members.size, depth, () => (
      <>
        {people.map((person) => row(person, depth + 1))}
        {branches.map((child) => branch(child, depth + 1))}
      </>
    ))

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would need a legend repeating the field's name
    <div
      role="group"
      aria-label={label}
      className="mg-pick-box"
      tabIndex={-1}
      data-field={mark?.['data-field']}
      data-invalid={mark?.['aria-invalid']}
      aria-describedby={mark?.['aria-describedby']}
    >
      <SearchField
        label="이름·팀 검색"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          // Never submits the form around it. The only match is chosen right away.
          e.preventDefault()
          const [only] = found
          if (found.length !== 1 || value.includes(only.id)) return
          if (kind === 'one' || value.length < max) pick(only.id, true)
        }}
      />
      <div className="mg-pick-scroll">
        {lost.length > 0 && (
          <ul className="mg-check-list">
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
          </ul>
        )}
        {term ? (
          <ul className="mg-check-list" aria-label="검색 결과">
            {found.map((person) => row(person, 0, true))}
          </ul>
        ) : (
          <>
            {latest.length > 0 && (
              <>
                <h4>최근</h4>
                <ul className="mg-check-list" aria-label="최근">
                  {latest.map((person) => row(person, 0, true))}
                </ul>
                <h4>조직</h4>
              </>
            )}
            <ul className="mg-check-list" aria-label="조직">
              {roots.map((root) => branch(root))}
              {rest.length > 0 &&
                (roots.length
                  ? group('', '소속 팀 없음', rest.length, 0, () => rest.map((person) => row(person, 1)))
                  : rest.map((person) => row(person)))}
            </ul>
          </>
        )}
        {term && !found.length && <p>검색 결과가 없어요.</p>}
        {!candidates.length && !term && <p>선택할 수 있는 구성원이 없어요.</p>}
      </div>
      {children}
    </div>
  )
}

/**
 * A folded field that opens the list under it. Several people are checked one after another; choosing
 * one person closes the list right away.
 */
export function PeopleField({
  label,
  name,
  directory,
  candidates,
  multiple,
  ordered,
  clearable,
  value,
  max,
  placeholder = '선택 안 함',
  onChange,
  mark,
}: {
  label: ReactNode
  /** The label as plain text. */
  name: string
  /** Missing while it is still loading. */
  directory?: PeopleDirectory
  candidates?: Person[]
  multiple?: boolean
  /** The order of choosing counts, as in an approval route. */
  ordered?: boolean
  /** Lets go of the one chosen person again. */
  clearable?: boolean
  value: string[]
  max?: number
  placeholder?: string
  onChange: (ids: string[]) => void
  mark?: FieldControl
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // The dialog listens on the document, so the list has to take Escape before it gets there.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !field.current?.contains(document.activeElement))
        return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [open])
  function finish(ids: string[]) {
    onChange(ids)
    setOpen(false)
    // The list goes away with the focus in it.
    button.current?.focus()
  }
  const names = value.map((id) => (directory ? fullName(directory, id) : '…'))
  return (
    <div className="mg-pick-stack" ref={field}>
      <PickField
        ref={button}
        label={
          <>
            {label} {multiple && value.length > 0 && <Badge>{value.length}명</Badge>}
          </>
        }
        value={names.join(ordered ? ' → ' : ', ')}
        placeholder={placeholder}
        open={open}
        data-field={mark?.['data-field']}
        aria-invalid={mark?.['aria-invalid']}
        aria-describedby={mark?.['aria-describedby']}
        onClick={(e) => {
          // Safari leaves the focus behind on a press, and Escape only works from inside this field.
          e.currentTarget.focus()
          setOpen(!open)
        }}
      />
      {open &&
        (directory ? (
          <PeopleList
            label={name}
            directory={directory}
            candidates={candidates}
            kind={ordered ? 'order' : multiple ? 'many' : 'one'}
            value={value}
            max={max}
            stepOf={ordered ? (id) => value.indexOf(id) + 1 : undefined}
            onPick={(id, chosen) => {
              if (!multiple) return chosen ? finish([id]) : onChange([])
              onChange(chosen ? [...value, id] : value.filter((one) => one !== id))
            }}
          >
            {clearable && !multiple && value.length > 0 && (
              <div>
                <Button size="sm" variant="ghost" onClick={() => finish([])}>
                  선택 해제
                </Button>
              </div>
            )}
          </PeopleList>
        ) : (
          <small role="status">불러오는 중…</small>
        ))}
    </div>
  )
}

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
 * The approval route: the chosen steps on top and the list always open under them. Each person checked
 * becomes the next step. A parallel step takes everyone checked until it is finished.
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
  }
  const finishing = serial && aim !== undefined
  return (
    <div className="mg-pick-stack">
      {stages.length > 0 && (
        <ol className="mg-pick-lines">
          {stages.map((stage, index) => {
            const both = stage.mode === 'parallel'
            const full = stage.approverIds.map((one) => fullName(directory, one)).join(', ')
            const subject = full || `${index + 1}단계`
            const wrong = invalid && blamed === index ? invalid : undefined
            const only = both ? undefined : directory.people.find((p) => p.id === stage.approverIds[0])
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
                    <PersonName
                      name={only?.displayName || full || '합의자를 선택해 주세요'}
                      detail={
                        only && [only.title, apart(directory, only.id)].filter(Boolean).join('\u00a0· ')
                      }
                    />
                    {(both || !usable) && (
                      <Badge tone={usable ? 'neutral' : 'warning'}>{modeLabels[stage.mode]}</Badge>
                    )}
                  </span>
                  <span className="mg-pick-moves">
                    {both && usable && aim !== index && (
                      <IconButton label={`${subject} 합의자 선택`} onClick={() => setTarget(index)}>
                        <UserRoundPlus size={16} />
                      </IconButton>
                    )}
                    <IconButton label={`${subject} 앞으로`} disabled={!index} onClick={() => move(index, -1)}>
                      <ArrowUp size={16} />
                    </IconButton>
                    <IconButton
                      label={`${subject} 뒤로`}
                      disabled={index === stages.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={16} />
                    </IconButton>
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
      <PeopleList
        label={aim === undefined ? '결재자' : `${aim + 1}단계 합의자`}
        directory={directory}
        candidates={people}
        kind="order"
        value={[...new Set(stages.flatMap((stage) => stage.approverIds))]}
        stepOf={(one) => stages.findIndex((stage) => stage.approverIds.includes(one)) + 1}
        onPick={pick}
        mark={invalid && blamed === undefined ? invalid.field : undefined}
      />
      {invalid && blamed === undefined && invalid.message}
      {parallel && (serial || stages.length > 0) && (
        <div>
          {finishing ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                // An unused step goes away. Going through `put` also settles an error on it.
                if (empty) put(stages.filter((stage) => stage !== aimed))
                else if (invalid) put(stages)
                else setTarget(undefined)
              }}
            >
              <Check size={16} />
              합의자 선택 완료
            </Button>
          ) : (
            <Button size="sm" variant="secondary" disabled={empty} onClick={addParallel}>
              <Plus size={16} />
              병렬 합의 추가
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
