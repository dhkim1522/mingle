import type { Schema } from '@mingle/contracts'
import { IconButton, Input } from '@mingle/ui'
import { Building2, X } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'
import { type BusinessProps, nameOf, type Person } from './business-common'
import type { FieldControl } from './field-errors'
import type { FormField } from './business-form-kinds'
import { Loading, useLoad } from './controls'
import type { PeopleDirectory } from './people-picker'

/** The company's own people and departments, which are all a form may point at. */
export type FormDirectory = PeopleDirectory
export type DirectoryState = { data?: FormDirectory; error?: string; reload?: () => void }

/** Loads people and departments only for forms that have such an item. */
export async function loadDirectory(
  { client, session }: BusinessProps,
  signal?: AbortSignal,
): Promise<FormDirectory> {
  const [people, teams] = await Promise.all([
    client.list<Person>('/members', { signal }),
    client.list<Schema['Team']>('/teams', { signal }),
  ])
  return { people, teams, session }
}
export function useFormDirectory(
  { client, session }: BusinessProps,
  fields: FormField[] = [],
): DirectoryState {
  const needed = fields.some((f) => f.kind === 'member' || f.kind === 'department')
  return useLoad(
    useCallback(
      async (signal: AbortSignal) => (needed ? loadDirectory({ client, session }, signal) : undefined),
      [client, session, needed],
    ),
    { keepOnReload: true, keepOnError: true },
  )
}

/** The first item that takes one person. Single department items follow whoever is chosen there. */
export const leaderOf = (fields: FormField[]) => fields.find((f) => f.kind === 'member' && !f.multiple)
export const follows = (field: FormField, fields: FormField[]) =>
  field.kind === 'department' && !field.multiple && !!leaderOf(fields)
/** The departments of a person, main one first. Undefined until the directory is loaded. */
export function departmentsOf(person: string | undefined, directory?: FormDirectory) {
  if (!directory) return undefined
  if (!person) return []
  // The server lists the main department first and the rest in the order admins chose.
  const known = new Set(directory.teams.map((team) => team.id))
  return (directory.people.find((p) => p.id === person)?.teamIds ?? []).filter((id) => known.has(id))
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
  if (!directory) return '…'
  if (kind === 'member') return nameOf(directory.people, id)
  return directory.teams.find((team) => team.id === id)?.name ?? '없어진 부서'
}

/** Search box with a list of departments under it. The chosen ones stay below as removable chips. */
export function DepartmentPicker({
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
  mark: FieldControl
}) {
  const [query, search] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const list = useId()
  const term = query.trim().toLowerCase()
  const found = (directory.data?.teams ?? []).filter(
    (team) => !value.includes(team.id) && team.name.toLowerCase().includes(term),
  )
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
  function pick(id: string) {
    change(field.multiple ? [...value, id] : [id])
    search('')
    setActive(0)
    setOpen(!!field.multiple)
  }
  if (directory.error) return <Loading error={directory.error} reload={directory.reload} />
  return (
    <div className="biz-reference">
      <div className="mg-search">
        <Building2 size={17} aria-hidden />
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
          placeholder="부서 이름으로 검색"
          value={query}
          {...mark}
          onChange={(e) => {
            search(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false)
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
              if (open && found.length) pick(found[current].id)
            }
          }}
        />
        {open && (
          <div role="listbox" id={list} aria-label={field.label} className="biz-options">
            {found.map((team, i) => (
              <div
                key={team.id}
                id={`${list}-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === current}
                // Keep focus in the field while choosing with the pointer.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(team.id)}
                onKeyDown={() => undefined}
                onMouseEnter={() => setActive(i)}
              >
                <Building2 size={17} aria-hidden />
                <b>{team.name}</b>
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
      {value.length > 0 && (
        <ul className="biz-chips" aria-label={`고른 ${field.label}`}>
          {value.map((item) => {
            const name = referenceName(field.kind, item, directory.data)
            return (
              <li key={item} className="biz-chip">
                {name}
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
      )}
    </div>
  )
}
