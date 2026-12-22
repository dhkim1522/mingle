import type { Schema } from '@mingle/contracts'
import { Avatar, IconButton, Input } from '@mingle/ui'
import { Building2, X } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'
import type { Client } from './api'
import type { FieldProps, Person } from './business-common'
import type { FormField } from './business-form-kinds'
import { Loading, useLoad } from './controls'
import { avatarTone } from './workspace-data'

/** The company's own people and departments, which are all a form may point at. */
export type FormDirectory = { people: Person[]; teams: Schema['Team'][] }
export type DirectoryState = { data?: FormDirectory; error?: string; reload?: () => void }

/** Loads people and departments only for forms that have such an item. */
export async function loadDirectory(client: Client, signal?: AbortSignal): Promise<FormDirectory> {
  const [people, teams] = await Promise.all([
    client.list<Person>('/members', { signal }),
    client.list<Schema['Team']>('/teams', { signal }),
  ])
  return { people, teams }
}
export function useFormDirectory(client: Client, fields: FormField[] = []): DirectoryState {
  const needed = fields.some((f) => f.kind === 'member' || f.kind === 'department')
  return useLoad(
    useCallback(
      async (signal: AbortSignal) => (needed ? loadDirectory(client, signal) : undefined),
      [client, needed],
    ),
    { keepOnReload: true, keepOnError: true },
  )
}

type Option = { id: string; name: string; detail: string }
function optionsOf(kind: FormField['kind'], { people, teams }: FormDirectory): Option[] {
  if (kind === 'department') return teams.map(({ id, name }) => ({ id, name, detail: '' }))
  return people.map((person) => ({
    id: person.id,
    name: person.displayName,
    detail: person.teamIds
      .map((id) => teams.find((team) => team.id === id)?.name)
      .filter(Boolean)
      .join(' · '),
  }))
}
/** The first item that takes one person. Single department items follow whoever is chosen there. */
export const leaderOf = (fields: FormField[]) => fields.find((f) => f.kind === 'member' && !f.multiple)
export const follows = (field: FormField, fields: FormField[]) =>
  field.kind === 'department' && !field.multiple && !!leaderOf(fields)
/** The departments of a person, main one first. Undefined until the directory is loaded. */
export function departmentsOf(person: string | undefined, directory?: FormDirectory) {
  if (!directory) return undefined
  if (!person) return []
  const name = (id: string) => directory.teams.find((team) => team.id === id)?.name
  // The main department comes first; there is no other saved order, so the rest go by name.
  const [main, ...rest] = (directory.people.find((p) => p.id === person)?.teamIds ?? []).filter(name)
  return main ? [main, ...rest.sort((a, b) => (name(a) ?? '').localeCompare(name(b) ?? '', 'ko'))] : []
}
/**
 * What the following department items should hold: the person's only department, or the one already
 * chosen among several. Nothing while the directory is loading.
 */
export function followedValues(
  fields: FormField[],
  values: Record<string, unknown>,
  directory?: FormDirectory,
) {
  const leader = leaderOf(fields)
  const out: Record<string, string[]> = {}
  if (!leader || !directory) return out
  const person = Array.isArray(values[leader.id]) ? (values[leader.id] as string[])[0] : undefined
  const own = departmentsOf(person, directory) ?? []
  for (const field of fields) {
    if (!follows(field, fields)) continue
    const now = Array.isArray(values[field.id]) ? (values[field.id] as string[]) : []
    const next = own.length === 1 ? [own[0]] : now.length === 1 && own.includes(now[0]) ? now : []
    if (JSON.stringify(next) !== JSON.stringify(now)) out[field.id] = next
  }
  return out
}

export function referenceName(kind: FormField['kind'], id: string, directory?: FormDirectory) {
  const found = directory && optionsOf(kind, directory).find((option) => option.id === id)
  return found?.name ?? (directory ? (kind === 'member' ? '이전 구성원' : '없어진 부서') : '…')
}

/**
 * Search box with a list of people or departments under it. One person shows inside the box and is
 * replaced by the next choice. Several people sit inside the box as chips with their departments.
 * Chosen departments stay below as removable chips. People are found by name only.
 */
export function ReferencePicker({
  id,
  field,
  value,
  change,
  directory,
  mark,
}: {
  id: string
  field: FormField
  value: string[]
  change: (ids: string[]) => void
  directory: DirectoryState
  mark: FieldProps
}) {
  const [query, search] = useState('')
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const list = useId()
  const person = field.kind === 'member'
  const one = person && !field.multiple
  const many = person && !!field.multiple
  const term = query.trim().toLowerCase()
  const found = directory.data
    ? optionsOf(field.kind, directory.data).filter(
        (o) =>
          !value.includes(o.id) && (person ? o.name : `${o.name} ${o.detail}`).toLowerCase().includes(term),
      )
    : []
  const detailOf = (id: string) =>
    directory.data && optionsOf(field.kind, directory.data).find((o) => o.id === id)?.detail
  const current = Math.min(active, found.length - 1)
  useEffect(() => {
    if (!open) return
    // The dialog listens on the document, so the list has to take Escape before it gets there.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [open])
  useEffect(() => {
    if (open) document.getElementById(`${list}-${current}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, list, current])
  function pick(option: Option) {
    change(field.multiple ? [...value, option.id] : [option.id])
    search('')
    setEditing(false)
    setActive(0)
    setOpen(!!field.multiple)
  }
  if (directory.error) return <Loading error={directory.error} reload={directory.reload} />
  const chips = (
    <ul className="biz-chips" aria-label={`고른 ${field.label}`}>
      {value.map((item) => {
        const name = referenceName(field.kind, item, directory.data)
        const detail = many && detailOf(item)
        return (
          <li key={item} className="biz-chip">
            {name}
            {detail && <span className="biz-chip-detail"> · {detail}</span>}
            <IconButton
              label={`${name} 제거`}
              onClick={() => change(value.filter((other) => other !== item))}
            >
              <X size={14} />
            </IconButton>
          </li>
        )
      })}
    </ul>
  )
  const shown = one && !editing && value[0] ? referenceName(field.kind, value[0], directory.data) : query
  return (
    <div className="biz-reference">
      <div className={person ? 'biz-reference-box' : 'mg-search'} data-many={many || undefined}>
        {!person && <Building2 size={17} aria-hidden />}
        {many && value.length > 0 && chips}
        <Input
          id={id}
          role="combobox"
          aria-label={field.label}
          aria-required={field.required}
          aria-expanded={open}
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={open && found.length ? `${list}-${current}` : undefined}
          autoComplete="off"
          placeholder={person ? (many && value.length ? undefined : '이름으로 검색') : '부서 이름으로 검색'}
          value={shown}
          {...mark}
          onChange={(e) => {
            search(e.target.value)
            setEditing(true)
            setActive(0)
            setOpen(true)
          }}
          onClick={() => setOpen(true)}
          onFocus={(e) => {
            if (one) e.currentTarget.select()
            setOpen(true)
          }}
          onBlur={() => {
            // Emptying the one-person box and leaving it clears the choice.
            if (one && editing && !query.trim() && value.length) change([])
            setOpen(false)
            setEditing(false)
            search('')
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (open && found.length)
                setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
              setOpen(true)
            } else if (e.key === 'Enter') {
              // Never submits the form around it.
              e.preventDefault()
              if (open && found.length) pick(found[current])
            }
          }}
        />
        {open && (
          <div role="listbox" id={list} aria-label={field.label} className="biz-options">
            {found.map((option, i) => (
              <div
                key={option.id}
                id={`${list}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === current}
                // Keep focus in the field while choosing with the pointer.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(option)}
                onKeyDown={() => undefined}
                onMouseEnter={() => setActive(i)}
              >
                {person ? (
                  <Avatar name={option.name} size={28} tone={avatarTone(option.id)} />
                ) : (
                  <Building2 size={17} aria-hidden />
                )}
                <span>
                  <b>{option.name}</b>
                  {option.detail && <small>{option.detail}</small>}
                </span>
              </div>
            ))}
            {!found.length && (
              <div role="option" tabIndex={-1} aria-selected={false} aria-disabled>
                {directory.data ? '찾는 결과가 없어요.' : '불러오는 중…'}
              </div>
            )}
          </div>
        )}
      </div>
      {!person && value.length > 0 && chips}
    </div>
  )
}
