import type { Schema } from '@mingle/contracts'
import { useCallback, useEffect, useState } from 'react'
import { ApiError, type Client } from './api'
import { errorMessage } from './controls'

export type Member = Schema['PublicMember']
export type Team = Schema['Team']
export type Room = Schema['Room']
export type Message = Schema['Message']
export type Task = Schema['Task']
export type Project = Schema['Project']
export type Schedule = Schema['Event']
export type Item = Schema['CalendarItem']
export type Directory = {
  client: Client
  session: Schema['Session']
  members: Member[]
  teams: Team[]
  myTeams: Team[]
  me: string
}

export function canEdit({ session, me }: Directory, item: Task | Schedule) {
  return (
    me === item.createdBy ||
    ('assigneeId' in item && me === item.assigneeId) ||
    session.leadTeamIds.includes(item.teamId)
  )
}

// A refresh of the same collection preserves scroll and focus. Switching
// companies, teams or rooms must never render the previous collection.
export function useRows<T>(
  client: Client,
  path: string,
  revision: number,
  background?: {
    scope: number
    onTransientError: (item: T) => T
  },
) {
  const { scope, onTransientError } = background ?? {}
  const [state, setState] = useState<{
    client: Client
    path: string
    rows?: T[]
    error?: string
    revision: number
    scope?: number
  }>()
  const [retry, setRetry] = useState(0)
  const reload = useCallback(() => setRetry((n) => n + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    void client
      .list<T>(path, { signal })
      .then((rows) => {
        if (!signal.aborted) setState({ client, path, rows, revision, scope })
      })
      .catch((e) => {
        if (signal.aborted) return
        const transient = e instanceof TypeError || (e instanceof ApiError && e.status >= 500)
        setState((previous) => {
          // A failed presence poll should not unmount the composer and discard
          // edits. Never retain data across a permission change or a denial.
          const rows =
            onTransientError &&
            transient &&
            previous?.client === client &&
            previous.path === path &&
            previous.scope === scope
              ? previous.rows?.map(onTransientError)
              : undefined
          return { client, path, revision, scope, rows, error: errorMessage(e) }
        })
      })
    return () => controller.abort()
  }, [client, path, revision, retry, scope, onTransientError])
  const result = state?.client === client && state.path === path ? state : undefined
  return {
    revision: result?.revision ?? 0,
    rows: path ? result?.rows : [],
    error: result?.error,
    reload,
  }
}

export function memberLabel(directory: Directory, id: string) {
  return directory.members.find((member) => member.id === id)?.displayName ?? '이전 구성원'
}
export function groupsOf(directory: Directory, member: Member) {
  return member.teamIds
    .map((id) => directory.teams.find((team) => team.id === id)?.name)
    .filter(Boolean)
    .join(' · ')
}
export function matches(directory: Directory, member: Member, query: string) {
  return [member.displayName, member.title, member.workEmail, groupsOf(directory, member)]
    .join(' ')
    .toLowerCase()
    .includes(query.trim().toLowerCase())
}

const formatters = new Map<string, Intl.DateTimeFormat>()
export function wallClock(iso: string, zone: string) {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(zone, formatter)
  }
  return formatter.format(new Date(iso)).replace(' ', 'T')
}

// datetime-local does not carry a time zone. Resolve the wall time in
// the company zone and reject a non-existent time during a DST gap.
export function instant(local: string, zone: string) {
  const wall = Date.parse(`${local}Z`)
  if (!Number.isFinite(wall)) return
  let guess = wall
  for (let i = 0; i < 4; i++) {
    const utc = new Date(guess).toISOString()
    const observed = wallClock(utc, zone)
    if (observed === local) return utc
    guess += wall - Date.parse(`${observed}Z`)
  }
}

export function dayAt(start: string, offset: number) {
  return new Date(Date.parse(`${start}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10)
}
export function monthAt(date: string, offset: number) {
  const first = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  first.setUTCMonth(first.getUTCMonth() + offset)
  return first.toISOString().slice(0, 10)
}
export function monthGrid(first: string) {
  const weekday = new Date(`${first}T00:00:00Z`).getUTCDay()
  const from = dayAt(first, -weekday)
  const next = monthAt(first, 1)
  const days = Math.ceil((Date.parse(next) - Date.parse(from)) / (7 * 86400000)) * 7
  return { from, to: dayAt(from, days), dates: Array.from({ length: days }, (_, i) => dayAt(from, i)) }
}

const profileTones = ['mint', 'blue', 'peach', 'rose', 'lilac'] as const

// Use the same swatch for a member across chats, tasks, the address book and profile.
export function avatarTone(memberId: string) {
  let index = 0
  for (const char of memberId) index = (index * 31 + char.charCodeAt(0)) % profileTones.length
  return profileTones[index]
}
