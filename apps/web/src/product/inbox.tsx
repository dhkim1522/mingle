import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconTile, Modal, Select, Tabs } from '@mingle/ui'
import {
  Bell,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  MessagesSquare,
  RefreshCw,
  Search,
  SlidersHorizontal,
  SquareCheck,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { modeLabels, unitLabels, workLabels } from './business-common'
import { useGrantClock } from './business-document'
import { alertFor, Loading, stamp, useAction } from './controls'
import { usePreferences } from './preferences'
import { RequestCard } from './staff-common'
import { type Directory, memberLabel, type Schedule, type Task, useRows, wallClock } from './workspace-data'
import type { WorkDestination } from './workspace-tasks'

const kinds = {
  message: { label: '새 메시지', icon: MessagesSquare },
  approval: { label: '결재 진행 상황', icon: ClipboardCheck },
  calendar: { label: '팀 일정 변경', icon: CalendarDays },
  task: { label: '팀 업무 변경', icon: SquareCheck },
  policy: { label: '회사 정책 변경', icon: SlidersHorizontal },
  correction: { label: '근태 정정', icon: Clock3 },
}
const tones = {
  message: 'lilac',
  approval: 'mint',
  calendar: 'blue',
  task: 'blue',
  policy: 'gray',
  correction: 'peach',
} as const
type Item = Schema['Notification']
type Props = {
  directory: Directory
  revision: number
  openRoom: (id: string, seq: number) => void
  openApproval: (id: string) => void
  showWork: (destination: WorkDestination) => void
  onReview: (correctionId: string) => void
}
type Info = { id: string } & ({ policy: Schema['Policies'] } | { correction: Schema['CorrectionRequest'] })

// Multiple notices from the same sender can have the same minute stamp.
// Number them in delivery order without exposing any message content.
function messagePositions(items: Item[]) {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    if (item.kind !== 'message') continue
    const key = JSON.stringify([item.roomId, item.subject, Math.floor(Date.parse(item.createdAt) / 60000)])
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  }
  const positions = new Map<string, string>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    group.forEach((item, i) => {
      positions.set(item.id, `${i + 1}/${group.length}`)
    })
  }
  return positions
}

export function Inbox({ directory, revision, openRoom, openApproval, showWork, onReview }: Props) {
  const { client, session, me } = directory
  const { options } = usePreferences()
  const data = useRows<Item>(client, '/notifications?limit=100', revision)
  const grants = useRows<Schema['Delegation']>(
    client,
    data.rows?.some((item) => item.kind === 'approval') ? '/me/delegations' : '',
    revision,
  )
  useGrantClock(grants.rows ?? [], data.reload)
  const [tab, select] = useState('전체')
  const [filter, setFilter] = useState('')
  const [detail, setDetail] = useState<Info>()
  const [removed, hide] = useState<string[]>([])
  const action = useAction()
  const opening = useRef<AbortController>(undefined)
  useEffect(() => () => opening.current?.abort(), [])
  useEffect(() => {
    const visible = () => {
      if (!document.hidden) data.reload()
    }
    document.addEventListener('visibilitychange', visible)
    const timer = window.setInterval(visible, 60000)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      window.clearInterval(timer)
    }
  }, [data.reload])

  async function follow(item: Item, signal: AbortSignal) {
    const { targetId, teamId, roomId, seq, id } = item
    switch (item.kind) {
      case 'message':
        if (roomId && seq && session.menus.includes('chat')) return openRoom(roomId, seq)
        break
      case 'task':
        if (!teamId || !session.menus.includes('tasks')) break
        if (item.project) return showWork({ teamId, projectId: targetId })
        return showWork({ teamId, task: await client.request<Task>(`/tasks/${targetId}`, { signal }) })
      case 'calendar': {
        if (!teamId || !session.menus.includes('tasks')) break
        if (teamId === targetId) return showWork({ teamId, calendar: true })
        const event = await client.request<Schedule>(`/events/${targetId}`, { signal })
        return showWork({
          teamId,
          event,
          calendar: true,
          day: wallClock(event.startsAt, session.timeZone).slice(0, 10),
        })
      }
      case 'approval':
        if (session.menus.includes('approvals')) return openApproval(targetId)
        break
      case 'policy':
        return setDetail({ id, policy: await client.request<Schema['Policies']>('/me/policies', { signal }) })
      case 'correction': {
        const find = async (base: string) =>
          (await client.list<Schema['CorrectionRequest']>(base + '/shift-corrections', { signal })).find(
            (row) => row.id === targetId,
          )
        const own = await find('/me')
        const assigned =
          session.menus.includes('hr') &&
          (!session.hrPermissions || session.hrPermissions.includes('attendance'))
        const correction = own ?? (assigned ? await find('/hr') : undefined)
        if (correction) return setDetail({ id, correction })
        break
      }
    }
    throw new ApiError(404, 'NOT_FOUND')
  }
  function read(item: Item, open = false) {
    void action.run(async () => {
      const controller = new AbortController()
      opening.current = controller
      const { signal } = controller
      try {
        // Even an already read notification is reauthorized on every open.
        const fresh = await client.request<Item>(`/notifications/${item.id}/read`, { method: 'PUT', signal })
        if (open) await follow(fresh, signal)
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof ApiError && [403, 404].includes(error.status)) {
          hide((current) => [...current, item.id])
          action.setError('삭제됐거나 열람 권한이 없는 알림입니다.')
        } else throw error
      } finally {
        if (!signal.aborted) data.reload()
      }
    })
  }
  const list = (data.rows ?? []).filter((item) => !removed.includes(item.id))
  const showDetail = detail && list.some((item) => item.id === detail.id)
  const visible = list.filter(({ kind }) =>
    filter ? filter === kind : kind === 'policy' || kind === 'calendar' || options[kind] !== false,
  )
  const filtered = visible.filter((item) => tab === '전체' || !item.read)
  const count = visible.filter((item) => !item.read).length
  const positions = messagePositions(list)
  return (
    <section className="msw-page msw-inbox">
      <header className="msw-top">
        <h1>알림 {count > 0 && <Badge>안 읽음 {count}</Badge>}</h1>
        <Button variant="secondary" onClick={data.reload}>
          <RefreshCw size={17} />
          새로고침
        </Button>
      </header>
      <div className="mx-row">
        <Tabs label="알림 읽음 상태" items={['전체', '안 읽음']} active={tab} onChange={select} />
        <Select compact aria-label="알림 종류" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">모든 종류</option>
          {Object.entries(kinds).map(([kind, { label }]) => (
            <option value={kind} key={kind}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {alertFor(action.error)}
      {!data.rows ? (
        <Loading {...data} />
      ) : !filtered.length ? (
        <EmptyState
          icon={list.length ? Search : Bell}
          title={list.length ? '조건에 맞는 알림이 없습니다' : '알림이 없습니다'}
        >
          {(filter || tab !== '전체') && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                select('전체')
                setFilter('')
              }}
            >
              전체 알림 보기
            </Button>
          )}
        </EmptyState>
      ) : (
        <div className="mx-list" aria-busy={action.busy}>
          {filtered.map((item) => {
            const { icon: Icon, label } = kinds[item.kind]
            const team = directory.myTeams.find((t) => t.id === item.teamId)
            const title = item.project ? '프로젝트 변경' : label
            const subtitle = [team?.name !== item.subject && team?.name, item.subject]
              .filter(Boolean)
              .join(' · ')
            return (
              <div key={item.id} data-read={item.read}>
                <button
                  type="button"
                  className="mx-grow msw-notification"
                  aria-disabled={action.busy}
                  onClick={() => read(item, true)}
                >
                  <IconTile icon={Icon} tone={tones[item.kind]} />
                  <span>
                    <strong>{subtitle || title}</strong>
                    <small>
                      {subtitle && title + ' · '}
                      {stamp(item.createdAt, session.timeZone)}
                      {positions.has(item.id) && ` · ${positions.get(item.id)}`}
                    </small>
                  </span>
                </button>
                <div className="msw-read">
                  {item.read ? (
                    <Badge tone="neutral">읽음</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-disabled={action.busy}
                      title={item.kind === 'message' ? '대화방의 읽음 상태는 바뀌지 않습니다' : undefined}
                      onClick={() => read(item)}
                    >
                      읽음 처리
                    </Button>
                  )}
                </div>
                <ChevronRight size={16} aria-hidden />
              </div>
            )
          })}
        </div>
      )}
      {showDetail && (
        <Modal
          open
          title={'policy' in detail ? '현재 적용 중인 정책' : '근태 정정 내역'}
          onOpenChange={() => setDetail(undefined)}
        >
          <div className="msw-form">
            {'policy' in detail ? (
              <PolicySummary current={detail.policy} />
            ) : (
              <RequestCard
                request={detail.correction}
                person={memberLabel(directory, detail.correction.memberId)}
                zone={session.timeZone}
              >
                {session.menus.includes('hr') &&
                  session.hrPermissions.includes('attendance') &&
                  detail.correction.memberId !== me &&
                  detail.correction.status === 'pending' && (
                    <Button variant="secondary" onClick={() => onReview(detail.correction.id)}>
                      인사 관리에서 검토하기
                    </Button>
                  )}
              </RequestCard>
            )}
          </div>
        </Modal>
      )}
    </section>
  )
}

function PolicySummary({ current }: { current: Schema['Policies'] }) {
  const { work, leave, approval } = current
  const locations = { office: '사무실', remote: '재택', field: '외근' }
  return (
    <>
      <div>
        <strong>근무</strong>
        <p>
          {work
            ? [
                ...work.enabledModes.map((m) => workLabels[m]),
                ...work.enabledLocations.map((l) => locations[l]),
              ].join(' · ')
            : '미설정'}
        </p>
      </div>
      <div>
        <strong>휴가</strong>
        <p>
          {leave
            ? [...leave.leaveTypes.map((t) => t.name), ...leave.enabledUnits.map((u) => unitLabels[u])].join(
                ' · ',
              )
            : '미설정'}
        </p>
      </div>
      <div>
        <strong>전자결재</strong>
        <p>{approval ? approval.enabledModes.map((m) => modeLabels[m]).join(' · ') : '미설정'}</p>
      </div>
      <small>예약한 정책은 시행일부터 표시됩니다.</small>
    </>
  )
}
