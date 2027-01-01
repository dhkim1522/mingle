import type { Schema } from '@mingle/contracts'
import { toast } from '@mingle/ui'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { type Client, isTransient } from './api'
import { nameOf, type PersonLabel } from './business-labels'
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
  /** The members and everyone suspended or gone, to name who is behind a record. */
  names: PersonLabel[]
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

type Refresh = (signal: AbortSignal) => Promise<void>

// A live event must not starve a slower in-flight read. Keep only the newest
// follow-up, but cancel immediately on scope, access or history-window changes.
export function useRefreshQueue(client: Client, scope: string, generation: number) {
  type Job = { controller: AbortController; next?: Refresh }
  const active = useRef<Job>(undefined)
  useEffect(
    () => () => {
      active.current?.controller.abort()
      active.current = undefined
    },
    [client, scope, generation],
  )
  return useCallback(async (load: Refresh) => {
    if (active.current) {
      active.current.next = load
      return
    }
    const job: Job = { controller: new AbortController() }
    active.current = job
    try {
      let task: Refresh | undefined = load
      while (task && !job.controller.signal.aborted) {
        job.next = undefined
        await task(job.controller.signal)
        task = job.next
      }
    } finally {
      if (active.current === job) active.current = undefined
    }
  }, [])
}

// A refresh of the same collection preserves scroll and focus. Switching
// companies, teams or rooms must never render the previous collection.
export function useRows<T>(
  client: Client,
  path: string,
  revision: number,
  liveGeneration?: number,
  background?: {
    scope?: number
    onTransientError?: (item: T) => T
    /** Reads less than the whole list when it knows what changed, and returns how to put it in. */
    read?: (signal: AbortSignal) => Promise<T[] | ((shown: T[]) => T[])>
  },
) {
  // `scope` drops reads begun before access changed. Rows already shown stay through a failure of the server
  // or the connection: taking them away would close whatever is being written over them.
  const { scope, onTransientError, read } = background ?? {}
  const [state, setState] = useState<{
    client: Client
    path: string
    rows?: T[]
    error?: string
    revision: number
    loading?: boolean
  }>()
  const [retry, setRetry] = useState(0)
  const reload = useCallback(() => setRetry((n) => n + 1), [])
  const keepOnTransientError = liveGeneration !== undefined || !!onTransientError
  const enqueue = useRefreshQueue(client, path, scope ?? liveGeneration ?? revision)
  useEffect(() => {
    if (!path) return
    if (keepOnTransientError)
      setState((previous) =>
        previous?.client === client && previous.path === path && previous.error
          ? { ...previous, loading: true }
          : previous,
      )
    let current = true
    let again: number | undefined
    void enqueue((signal) =>
      (read ? read(signal) : client.list<T>(path, { signal }))
        .then((found) => {
          if (signal.aborted) return
          setState((previous) => ({
            client,
            path,
            rows: typeof found === 'function' ? found(previous?.rows ?? []) : found,
            revision,
          }))
        })
        .catch((e) => {
          if (signal.aborted) return
          const keep = keepOnTransientError && isTransient(e)
          // What stays on screen may be out of date, so it is read again without waiting for a press.
          if (keep && current) again = window.setTimeout(reload, 15_000)
          setState((previous) => ({
            client,
            path,
            revision,
            error: errorMessage(e),
            rows:
              keep && previous?.client === client && previous.path === path
                ? onTransientError
                  ? previous.rows?.map(onTransientError)
                  : previous.rows
                : undefined,
          }))
        }),
    )
    return () => {
      current = false
      window.clearTimeout(again)
    }
  }, [
    client,
    path,
    revision,
    retry,
    keepOnTransientError,
    liveGeneration,
    scope,
    onTransientError,
    read,
    enqueue,
    reload,
  ])
  const result = state?.client === client && state.path === path ? state : undefined
  return {
    revision: result?.revision ?? 0,
    rows: path ? result?.rows : [],
    error: result?.error,
    loading: result?.loading ?? false,
    reload,
  }
}

/**
 * The newest version of the event open in a detail, taken from the list behind it. A list can miss it just
 * because it failed to load or the event moved to another month, so the event itself is read before the
 * detail is closed. A temporary failure keeps what is open until the next read of the list.
 */
export function useLatestEvent<T extends { id: string }>(
  client: Client,
  opened: T | undefined,
  {
    path,
    listed,
    read,
    ended = () => false,
    close,
  }: {
    path: string
    listed?: T
    /** Identifies the last finished read of the list. Empty while there is none for the current revision. */
    read: unknown
    ended?: (item: T) => boolean
    close: () => void
  },
) {
  const [seen, see] = useState<T>()
  useEffect(() => {
    if (listed) see(listed)
  }, [listed])
  const missing = read && !listed ? opened?.id : undefined
  const settle = useEffectEvent((item?: T) => {
    if (item && !ended(item)) {
      see(item)
      return
    }
    close()
    toast.info('일정이 변경되었거나 더 이상 볼 수 없어요.')
  })
  useEffect(() => {
    if (!missing || !read) return
    const controller = new AbortController()
    const { signal } = controller
    client
      .request<T>(`${path}/${missing}`, { signal })
      .then((item) => {
        if (!signal.aborted) settle(item)
      })
      .catch((error) => {
        if (!signal.aborted && !isTransient(error)) settle()
      })
    return () => controller.abort()
  }, [client, path, missing, read])
  return listed ?? (seen?.id === opened?.id ? seen : undefined) ?? opened
}

// An unnamed group shows up to three others by name, as the server lists it.
export function autoRoomName(names: string[]) {
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} 외 ${names.length - 3}명` : names.join(', ')
}
export function memberLabel(directory: Directory, id: string) {
  return nameOf(directory.names, id)
}
/** Whether the avatar of this member shows the on-duty dot. Used in chats and profiles only. */
export function isOnDuty(directory: Directory, id: string) {
  return !!directory.members.find((member) => member.id === id)?.presence?.onDuty
}
/** What UpdateInfo shows for a saved item. A cancelled one already says who cancelled it and when. */
export function updateInfo(
  directory: Directory,
  item: Pick<Task, 'createdBy' | 'updatedBy' | 'updatedAt'> & Pick<Schedule, 'cancelledAt'>,
) {
  const { createdBy, updatedBy, updatedAt, cancelledAt } = item
  return {
    creator: memberLabel(directory, createdBy),
    updated:
      updatedBy && updatedAt && !cancelledAt ? { by: updatedBy.displayName, at: updatedAt } : undefined,
  }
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
export const todayIn = (zone: string) => wallClock(new Date().toISOString(), zone).slice(0, 10)

// Dates read "12월 14일". Another year, or a validity period (`full`), adds the year.
export function dayLabel(date: string, full = false) {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number)
  return `${full || year !== new Date().getFullYear() ? `${year}년 ` : ''}${month}월 ${day}일`
}

// Wall times on one day read "09:00 ~ 18:00"; a longer period names both days.
export function periodLabel(start: string, end: string) {
  if (start.slice(0, 10) === end.slice(0, 10)) return `${start.slice(11)} ~ ${end.slice(11)}`
  const full = start.slice(0, 4) !== end.slice(0, 4)
  return `${dayLabel(start, full)} ${start.slice(11)} ~ ${dayLabel(end, full)} ${end.slice(11)}`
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
/** The day to select on moving `offset` months: today in its own month, otherwise the first. */
export function dayInMonth(date: string, offset: number, today: string) {
  const first = monthAt(date, offset)
  return first === monthAt(today, 0) ? today : first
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
