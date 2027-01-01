import type { Schema } from '@mingle/contracts'
import { toast } from '@mingle/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { useWrite } from './business-common'
import { type Kept, stamp, useAction, useLoad } from './controls'
import { holdPage } from './quiet-update'
import { clockMoved } from './shift-times'
import { problem, type Shift, type StaffProps } from './staff-common'
import { wallClock } from './workspace-data'

type Snapshot = Schema['CurrentShift']
type Request = Schema['CorrectionRequest']
type Command = { key: string; shift?: Shift; body?: Schema['ClockIn']; previous?: string }
export function start(shift: Shift) {
  return shift.effectiveStartedAt ?? shift.startedAt
}
export function end(shift: Shift) {
  return shift.effectiveEndedAt ?? shift.endedAt
}

/** A day off work needs no state. One that ended without a clock-in says what is missing. */
export const closedState = (auto: Schema['CurrentShift']['auto']) =>
  auto?.missing && (auto.missing.state === 'requested' ? '정정 검토 중' : '출근 누락')

/** Today's shift and the clock-in and clock-out commands, shared by home and the attendance screen. */
export function useShiftClock({
  client,
  session,
  visible = true,
  editing = false,
  settledToo,
  kept,
}: StaffProps & {
  visible?: boolean
  editing?: boolean
  settledToo?: () => void
  kept?: { views: Kept; key: string }
}) {
  const { data, error, reload, reloading } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [policies, requests, snapshot] = await Promise.all([
          client.request<Schema['Policies']>('/me/policies', { signal }),
          client.list<Request>('/me/shift-corrections', { signal }),
          client.request<Snapshot>('/me/shifts/current', { signal }),
        ])
        return { work: policies.work, requests, snapshot, sync: Date.parse(snapshot.serverTime) - Date.now() }
      },
      [client],
    ),
    { keepOnReload: true, kept },
  )
  const action = useAction()
  const write = useWrite(client)
  const [uncertain, hold] = useState<Command>()
  // Only this page knows that a press may not have been saved.
  useEffect(() => (uncertain ? holdPage() : undefined), [uncertain])
  const [checked, verify] = useState(false)
  // The shift this screen just clocked in to. A second press of the same button would land on 퇴근하기.
  const [fresh, greet] = useState<string>()
  // The last press refused outside the allowed networks. `press` tells one refusal from the next.
  const [refused, refuse] = useState<{ leaving: boolean; press: string }>()
  // The hours panel stays mounted under the leave tab. Fetch a fresh snapshot on return.
  const previousVisible = useRef(visible)
  const latest = useRef(() => {})
  useEffect(() => {
    const refreshIfReady = () => {
      if (document.hidden || !visible || editing || uncertain || action.busy) return
      reload()
    }
    latest.current = refreshIfReady
    if (!previousVisible.current && visible) refreshIfReady()
    previousVisible.current = visible
    window.addEventListener('mingle:business', refreshIfReady)
    window.addEventListener('online', refreshIfReady)
    document.addEventListener('visibilitychange', refreshIfReady)
    return () => {
      window.removeEventListener('mingle:business', refreshIfReady)
      window.removeEventListener('online', refreshIfReady)
      document.removeEventListener('visibilitychange', refreshIfReady)
    }
  }, [reload, editing, uncertain, action.busy, visible])
  // The clock-out records itself, so the screen has to look again at that moment.
  const until = data && (data.snapshot.active?.autoEndsAt ?? data.snapshot.auto?.endsAt)
  const left = data && until ? Date.parse(until) - Date.parse(data.snapshot.serverTime) : 0
  const sync = data?.sync ?? 0
  useEffect(() => {
    if (left <= 0 || !until) return
    const timer = window.setTimeout(() => latest.current(), Date.parse(until) - Date.now() - sync + 1000)
    return () => clearTimeout(timer)
  }, [until, left, sync])
  const guarded = !!fresh && data?.snapshot.active?.id === fresh
  useEffect(() => {
    if (!guarded) return
    // Counted from the moment 퇴근하기 is there to press, however long the answer took.
    const timer = window.setTimeout(() => greet(undefined), 3000)
    return () => clearTimeout(timer)
  }, [guarded])
  // Yesterday's record says nothing about today, nor about the hours that open this evening. While something is
  // open or being sent this waits its turn.
  const zone = session.timeZone
  const shown = data && wallClock(data.snapshot.serverTime, zone)
  const next = data?.work?.schedules.find((s) => s.mode === data.work?.enabledModes[0])
  const opens = next?.mode === 'flexible' ? undefined : next?.window.start
  useEffect(() => {
    if (!shown) return
    const timer = window.setInterval(() => {
      if (clockMoved(shown, wallClock(new Date(Date.now() + sync).toISOString(), zone), opens))
        latest.current()
    }, 15_000)
    return () => clearInterval(timer)
  }, [shown, opens, sync, zone])
  const refresh = () => {
    action.setError('')
    reload()
  }
  const settled = () => {
    hold(undefined)
    verify(false)
    refuse(undefined)
    settledToo?.()
    reload()
  }
  function outside(e: unknown, leaving: boolean) {
    const found = e instanceof ApiError && e.code === 'OUTSIDE_OFFICE'
    refuse(found ? { leaving, press: crypto.randomUUID() } : undefined)
    return found
  }
  async function finishRequest(request: Request) {
    try {
      const result = await write<Request>(
        '/me/shift-corrections/' + request.id + '/end',
        undefined,
        request.etag,
      )
      refuse(undefined)
      toast.success('퇴근 시각도 요청에 담았어요. ' + wallClock(result.requestedEnd ?? '', zone).slice(11))
    } catch (e) {
      if (!outside(e, true)) action.setError(problem(e))
    }
    reload()
  }
  async function send(command: Command) {
    verify(false)
    const { key, shift, body } = command
    try {
      const result = await client.request<Shift>(shift ? '/me/shifts/' + shift.id + '/end' : '/me/shifts', {
        method: 'POST',
        key,
        body,
        etag: shift?.etag,
      })
      if (!shift) greet(result.id)
      settled()
      toast.success(
        (shift ? '퇴근' : '출근') +
          '을 기록했어요. ' +
          stamp(shift ? (end(result) ?? result.startedAt) : result.startedAt, zone),
      )
    } catch (e) {
      const blocked = outside(e, !!shift)
      if (!(e instanceof ApiError) || e.status >= 500) hold(command)
      else {
        hold(undefined)
        if (!blocked) action.setError(problem(e))
        reload()
      }
    }
  }
  async function reconcile(command: Command) {
    const result = await client.request<Snapshot>('/me/shifts/current')
    const resolved = command.shift
      ? !!end(await client.request<Shift>('/me/shifts/' + command.shift.id))
      : !!result.active || result.latestCompleted?.id !== command.previous
    if (resolved) {
      if (!command.shift) greet(result.active?.id)
      settled()
      toast.info('서버에 저장된 근무 기록을 확인했어요.')
    } else verify(true)
  }
  const shared = { action, error, reload, reloading, refresh, settled, checked }
  if (!data) return { ...shared, data: undefined }
  const { snapshot, requests, work } = data
  const active = snapshot.active
  const last = snapshot.latestCompleted
  const today = wallClock(snapshot.serverTime, zone).slice(0, 10)
  // A request without a clock-out stands for the shift in progress, until its work day is over.
  const waiting = active
    ? undefined
    : requests.find(
        (r) =>
          r.blockedAt &&
          r.status === 'pending' &&
          !r.missed &&
          (!r.requestedEnd || wallClock(r.requestedStart, zone).startsWith(today)),
      )
  // On a work day whose clock-out records itself there is nothing to press at the end.
  const leaving =
    (!!active && !active.autoEndsAt) || (!!waiting && !waiting.requestedEnd && !snapshot.auto?.endsAt)
  const finished = last && wallClock(end(last) ?? start(last), zone).startsWith(today) ? last : null
  const closed = active || waiting || finished ? undefined : snapshot.auto?.closed
  return {
    ...shared,
    data,
    today,
    waiting,
    /** The next press clocks out. */
    leaving,
    /** Just clocked in: 퇴근하기 stays off for a moment, so pressing 출근하기 twice does not clock out. */
    guarded,
    /** Whether another clock-in may follow: none is left once the day is closed or runs by itself. */
    entering: !!work && !active && !snapshot.auto?.closed,
    /** Why nobody can clock in any more today, when there is no record to show instead. */
    closed,
    refused: refused?.leaving === leaving ? refused : undefined,
    finished,
    // Set while a sent command has no answer: `retry` checks the server first, then sends it again.
    uncertain: !!uncertain,
    retry: () => uncertain && void action.run(() => (checked ? send(uncertain) : reconcile(uncertain))),
    abandon: () => {
      hold(undefined)
      refresh()
    },
    /** Drops the last refusal, when the person leaves the place it was shown. */
    dismiss: () => refuse(undefined),
    /** Clocks out of the shift in progress, or in under the company's work type. */
    record: () => {
      const key = crypto.randomUUID()
      const mode = work?.enabledModes[0]
      if (active && leaving) void action.run(() => send({ key, shift: active }))
      else if (waiting && leaving) void action.run(() => finishRequest(waiting))
      else if (work && mode)
        void action.run(() =>
          send({
            key,
            previous: last?.id,
            body: { mode, location: 'office', workPolicyVersion: work.version },
          }),
        )
    },
  }
}
