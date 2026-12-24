import type { Schema } from '@mingle/contracts'
import { Button, IconTile, toast } from '@mingle/ui'
import { Building2, GripVertical, Network, UsersRound } from 'lucide-react'
import { type PointerEvent as PointerInput, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ApiError, type Client } from './api'
import { alertFor, useAction, useCommand } from './controls'

type Team = Schema['Team']
type Draft = { base: Team[]; list: Team[] }

const branch = (list: Team[], parentId: string | null) => list.filter((team) => team.parentId === parentId)
const parents = (list: Team[]) => [...new Set(list.map((team) => team.parentId))]
/** Some parent has two organizations to put in order. */
export const orderable = (list: Team[]) => parents(list).some((id) => branch(list, id).length > 1)

/** Swaps an organization with its neighbour under the same parent. Undefined at either end. */
function moved(list: Team[], id: string, by: -1 | 1) {
  const team = list.find((item) => item.id === id)
  if (!team) return
  const peers = branch(list, team.parentId)
  const other = peers[peers.indexOf(team) + by]
  if (!other) return
  return list.map((item) => (item === team ? other : item === other ? team : item))
}
function changedGroups({ base, list }: Draft): Schema['TeamOrder']['groups'] {
  return parents(base)
    .map((parentId) => ({
      parentId,
      previousTeamIds: branch(base, parentId).map((team) => team.id),
      teamIds: branch(list, parentId).map((team) => team.id),
    }))
    .filter((group) => group.teamIds.some((id, i) => id !== group.previousTeamIds[i]))
}
function scroller(node: HTMLElement) {
  let parent = node.parentElement
  while (parent) {
    if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY))
      return parent
    parent = parent.parentElement
  }
  return document.scrollingElement ?? document.documentElement
}

export function TeamOrder({
  client,
  teams,
  onDirtyChange,
  onClose,
  reload,
}: {
  client: Client
  teams: Team[]
  onDirtyChange: (dirty: boolean) => void
  onClose: (saved?: Team[]) => void
  reload: () => void
}) {
  // Nothing is copied until the first move, so the list keeps following other admins until then.
  const [draft, setDraft] = useState<Draft>()
  const [held, hold] = useState<string>()
  const [said, say] = useState('')
  const { run, busy, error } = useAction()
  const command = useCommand()
  const list = draft?.list ?? teams
  const latest = useRef(draft)
  latest.current = draft
  const root = useRef<HTMLUListElement>(null)
  const refocus = useRef<string>(undefined)
  const stop = useRef<() => void>(undefined)
  const dirty = !!draft && changedGroups(draft).length > 0
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(
    () => () => {
      stop.current?.()
      onDirtyChange(false)
    },
    [onDirtyChange],
  )
  const row = (id: string) => root.current?.querySelector<HTMLElement>(`[data-team="${CSS.escape(id)}"]`)
  // Moving a row in the page drops its focus. Give it back to the same grip.
  useLayoutEffect(() => {
    if (!refocus.current) return
    row(refocus.current)?.querySelector<HTMLElement>('.ma-order-grip')?.focus()
    refocus.current = undefined
  })
  function move(id: string, by: -1 | 1) {
    const now = latest.current ?? { base: teams, list: teams }
    const next = moved(now.list, id, by)
    if (!next) return false
    latest.current = { base: now.base, list: next }
    setDraft(latest.current)
    return true
  }
  function place(team: Team) {
    const peers = branch(latest.current?.list ?? teams, team.parentId)
    return `${team.name}, ${peers.length}개 중 ${peers.findIndex((peer) => peer.id === team.id) + 1}번째`
  }
  function step(team: Team, by: -1 | 1) {
    if (busy || !move(team.id, by)) return
    refocus.current = team.id
    say(place(team))
  }
  function start(event: PointerInput<HTMLElement>, team: Team) {
    if (busy || stop.current || !event.isPrimary || event.button !== 0 || !root.current) return
    const { pointerId } = event
    const { id } = team
    const from = place(team)
    const before = latest.current
    const area = scroller(root.current)
    const controller = new AbortController()
    const { signal } = controller
    let y = event.clientY
    let rest = y
    let frame = 0
    // The row moves as soon as the pointer passes the middle of its neighbour.
    function follow() {
      for (;;) {
        const node = row(id)
        const middle = (peer?: Element | null) => {
          const rect = peer?.getBoundingClientRect()
          return rect && rect.top + rect.height / 2
        }
        const above = middle(node?.previousElementSibling)
        const below = middle(node?.nextElementSibling)
        const by = above !== undefined && y < above ? -1 : below !== undefined && y > below ? 1 : 0
        if (!by) return
        let done = false
        flushSync(() => {
          done = move(id, by)
        })
        if (!done) return
      }
    }
    // Holding still at the edge scrolls nothing, and the page stops where the row can go no further.
    function scroll() {
      const page = area === document.scrollingElement
      const rect = area.getBoundingClientRect()
      const top = page ? 0 : Math.max(0, rect.top)
      const bottom = page ? innerHeight : Math.min(innerHeight, rect.bottom)
      const edge = y < top + 48 ? -1 : y > bottom - 48 ? 1 : 0
      // The least far the pointer has been towards this edge.
      rest = !edge ? y : edge > 0 ? Math.min(rest, y) : Math.max(rest, y)
      const peers = row(id)?.parentElement
      if (peers && (y - rest) * edge >= 8) {
        // At the top level the buttons below the list come into view too.
        const end = peers === root.current ? peers.parentElement : peers
        const left =
          edge > 0
            ? (end ?? peers).getBoundingClientRect().bottom - bottom
            : top - peers.getBoundingClientRect().top
        const was = area.scrollTop
        if (left > 0) area.scrollBy(0, edge * Math.min(10, left))
        if (area.scrollTop !== was) follow()
      }
      frame = requestAnimationFrame(scroll)
    }
    function finish(cancel = false) {
      controller.abort()
      cancelAnimationFrame(frame)
      stop.current = undefined
      hold(undefined)
      if (!cancel) return
      latest.current = before
      setDraft(before)
    }
    const cancel = () => finish(true)
    function drop() {
      finish()
      if (place(team) !== from) say(place(team))
    }
    stop.current = () => finish()
    hold(id)
    frame = requestAnimationFrame(scroll)
    document.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== pointerId) return
        e.preventDefault()
        y = e.clientY
        follow()
      },
      { signal },
    )
    document.addEventListener('pointerup', (e) => e.pointerId === pointerId && drop(), { signal })
    document.addEventListener('pointercancel', (e) => e.pointerId === pointerId && cancel(), { signal })
    window.addEventListener('blur', cancel, { signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        cancel()
      },
      { signal, capture: true },
    )
  }
  const save = () =>
    run(async () => {
      stop.current?.()
      const groups = latest.current ? changedGroups(latest.current) : []
      if (!groups.length) return onClose()
      try {
        // Pressing again after a lost response repeats the same command instead of conflicting with it.
        const path = '/admin/teams/order'
        await client.request(path, { method: 'PUT', body: { groups }, key: command(path, groups) })
      } catch (e) {
        // Someone changed the same level first. Start again from what they saved.
        if (e instanceof ApiError && e.status === 412) {
          setDraft(undefined)
          say('')
          reload()
        }
        throw e
      }
      toast.success('조직 순서를 저장했어요.')
      onClose(latest.current?.list)
      reload()
    })
  const rows = (parentId: string | null) =>
    branch(list, parentId).map((team) => {
      const Icon = team.organizationType === 'division' ? Building2 : UsersRound
      const below = branch(list, team.id).length > 0
      return (
        <li key={team.id} data-team={team.id} data-held={held === team.id || undefined}>
          <div className="ma-order-row">
            {/* No tooltip here: it would cover the names the row moves past. */}
            <Button
              variant="ghost"
              className="ma-order-grip"
              aria-label={team.name + ' 끌어서 옮기기'}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={(event) => start(event, team)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                if (!stop.current) step(team, event.key === 'ArrowUp' ? -1 : 1)
              }}
            >
              <GripVertical size={17} aria-hidden />
            </Button>
            <Icon size={18} aria-hidden />
            <span>{team.name}</span>
          </div>
          {below && <ul>{rows(team.id)}</ul>}
        </li>
      )
    })
  return (
    <>
      <div className="mx-row">
        <h2>
          <IconTile icon={Network} size="section" />
          조직
        </h2>
        <small className="mx-muted">같은 단계끼리 옮겨요</small>
      </div>
      <ul className="ma-order" aria-label="조직 순서" ref={root} data-dragging={!!held || undefined}>
        {rows(null)}
      </ul>
      <span className="msw-sr" role="status">
        {said}
      </span>
      {alertFor(error)}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={() => onClose()}>
          취소
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          완료
        </Button>
      </div>
    </>
  )
}
