import type { Schema } from '@mingle/contracts'
import { Button, IconTile, toast } from '@mingle/ui'
import { Building2, Network, UsersRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, useAction, useCommand } from './controls'
import { useRowOrder } from './row-order'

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
  const { run, busy, error } = useAction()
  const command = useCommand()
  const list = draft?.list ?? teams
  const latest = useRef(draft)
  latest.current = draft
  const dirty = !!draft && changedGroups(draft).length > 0
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])
  function move(id: string, by: -1 | 1) {
    const now = latest.current ?? { base: teams, list: teams }
    const next = moved(now.list, id, by)
    if (!next) return false
    latest.current = { base: now.base, list: next }
    setDraft(latest.current)
    return true
  }
  function place(id: string) {
    const list = latest.current?.list ?? teams
    const team = list.find((item) => item.id === id)
    if (!team) return ''
    const peers = branch(list, team.parentId)
    return `${team.name}, ${peers.length}개 중 ${peers.indexOf(team) + 1}번째`
  }
  const order = useRowOrder({
    busy,
    move,
    place,
    snapshot: () => {
      const before = latest.current
      return () => {
        latest.current = before
        setDraft(before)
      }
    },
  })
  const save = () =>
    run(async () => {
      order.settle()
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
          order.say('')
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
        <li key={team.id} {...order.row(team.id)}>
          <div className="ma-order-row">
            {order.grip(team.id, team.name)}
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
      <ul aria-label="조직 순서" {...order.list}>
        {rows(null)}
      </ul>
      {order.status}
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
