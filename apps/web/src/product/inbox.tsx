import type { Schema } from '@mingle/contracts'
import { Button, EmptyState, IconButton, IconTile, Modal, Select } from '@mingle/ui'
import {
  Bell,
  CalendarDays,
  CircleCheck,
  ClipboardCheck,
  Clock3,
  ListChecks,
  MailOpen,
  MessagesSquare,
  Settings2,
  SlidersHorizontal,
  SquareCheck,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { modeLabels, unitLabels, workLabels } from './business-common'
import { useGrantClock } from './business-document'
import { alertFor, Loading, useAction, useLoad } from './controls'
import { usePreferences } from './preferences'
import { RequestCard } from './staff-common'
import {
  type Directory,
  dayAt,
  memberLabel,
  type Schedule,
  type Task,
  useRows,
  wallClock,
} from './workspace-data'
import type { WorkDestination } from './workspace-tasks'

const kinds = {
  message: { label: '대화', icon: MessagesSquare },
  task: { label: '업무', icon: SquareCheck },
  approval: { label: '결재', icon: ClipboardCheck },
  correction: { label: '근태·휴가', icon: Clock3 },
  calendar: { label: '일정', icon: CalendarDays },
  policy: { label: '회사 정책', icon: SlidersHorizontal },
}
const descriptions: Record<Schema['NotificationCategory'], string> = {
  direct: '새 메시지',
  group: '새 메시지',
  assigned: '내 업무 배정',
  team: '팀 업무 변경',
  approvalRequest: '결재 요청',
  approvalResult: '결재 결과',
  attendance: '근태·휴가',
  calendar: '일정 변경',
  due: '업무 마감 전날',
  policy: '회사 정책 변경',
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
  data: ReturnType<typeof useInbox>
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

const noticeId = /^[A-Za-z0-9_-]{1,128}$/

export function useInbox(client: Client, revision: number) {
  const [panel, setPanel] = useState(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get('notification')
    return id && noticeId.test(id) ? { id } : undefined
  })
  const open = !!panel
  // The list unmounts when it closes. Keep the tab, kind and scroll position for the next opening.
  const [view, setView] = useState({ unread: false, filter: '' })
  const scroll = useRef(0)
  const [count, setCount] = useState(0)
  const [removed, setRemoved] = useState<string[]>([])
  const [confirmed, setConfirmed] = useState<Set<string>>()
  const close = useCallback(() => setPanel(undefined), [])
  const toggle = () => setPanel((current) => (current ? undefined : { id: '' }))
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!open) {
        const page = await client.request<Schema['NotificationPage']>('/notifications?limit=1', { signal })
        return { count: page.unreadCount }
      }
      return { rows: await client.list<Item>('/notifications?limit=100', { signal }) }
    },
    [client, open],
  )
  const { data, error, reload } = useLoad(load, { keepOnReload: true, revision: String(revision) })
  // Apply successful reads to the list and badge together, even if a previous GET is still in flight.
  const allowed = removed.length ? data?.rows?.filter((item) => !removed.includes(item.id)) : data?.rows
  const rows = confirmed
    ? allowed?.map((item) => (!item.read && confirmed.has(item.id) ? { ...item, read: true } : item))
    : allowed
  function confirmRead(ids: string[]) {
    setConfirmed((previous) => new Set([...(previous ?? []), ...ids]))
    reload()
  }
  const unreadCount = rows?.filter((item) => !item.read).length ?? data?.count
  useEffect(() => {
    if (unreadCount !== undefined || error) setCount(unreadCount ?? 0)
  }, [unreadCount, error])
  useEffect(() => {
    if (!open) {
      setRemoved([])
      setConfirmed(undefined)
    }
  }, [open])
  useEffect(() => {
    const visible = () => {
      if (!document.hidden) reload()
    }
    // Let an open editor finish before navigating from a system notification.
    let waiting: MutationObserver | undefined
    const receive = ({ data }: MessageEvent) => {
      const id = data?.notificationId
      if (data?.type !== 'mingle-open-notification' || typeof id !== 'string' || !noticeId.test(id)) return
      waiting?.disconnect()
      const openLink = () => {
        if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return
        waiting?.disconnect()
        setPanel({ id })
      }
      waiting = new MutationObserver(openLink)
      waiting.observe(document.body, { childList: true, subtree: true })
      openLink()
    }
    navigator.serviceWorker?.addEventListener('message', receive)
    document.addEventListener('visibilitychange', visible)
    const timer = window.setInterval(visible, 60000)
    return () => {
      waiting?.disconnect()
      navigator.serviceWorker?.removeEventListener('message', receive)
      document.removeEventListener('visibilitychange', visible)
      window.clearInterval(timer)
    }
  }, [reload])
  return {
    open,
    panel,
    toggle,
    close,
    view,
    setView,
    scroll,
    count: unreadCount ?? count,
    rows,
    hide: (id: string) => setRemoved((previous) => [...previous, id]),
    confirmRead,
    error,
    reload,
  }
}

export function Inbox({ directory, revision, openRoom, openApproval, showWork, onReview, data }: Props) {
  const { client, session, me } = directory
  const { openPreferences } = usePreferences()
  const grants = useRows<Schema['Delegation']>(
    client,
    data.rows?.some((item) => item.kind === 'approval') ? '/me/delegations' : '',
    revision,
  )
  useGrantClock(grants.rows ?? [], data.reload)
  const { unread, filter } = data.view
  const { setView } = data
  const setUnread = (next: boolean) => setView((view) => ({ ...view, unread: next }))
  const setFilter = (next: string) => setView((view) => ({ ...view, filter: next }))
  const [detail, setDetail] = useState<Info>()
  const [feedback, setFeedback] = useState('')
  const action = useAction()
  const opening = useRef<AbortController>(undefined)
  const panel = useRef<HTMLElement>(null)
  const { close } = data
  const dismiss = useCallback(() => {
    close()
    requestAnimationFrame(() => {
      const focus = Array.from(
        document.querySelectorAll<HTMLElement>('.msw-bell,.msw-conversation [aria-label="더보기"]'),
      ).find((el) => el.offsetWidth)
      focus?.focus({ preventScroll: true })
    })
  }, [close])
  useLayoutEffect(() => {
    panel.current
      ?.querySelector<HTMLButtonElement>('.mg-tabs [aria-pressed="true"]')
      ?.focus({ preventScroll: true })
  }, [])
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (restored.current || !data.rows || !panel.current) return
    restored.current = true
    panel.current.scrollTop = data.scroll.current
  }, [data.rows, data.scroll])
  // On PC the list overlaps the work area without blocking it, so a press or keyboard focus
  // anywhere else closes it. The bell toggles by itself and dialogs opened from the list keep it.
  // The full-screen mobile list keeps its own closing rules.
  useEffect(() => {
    const wide = matchMedia('(min-width: 701px)')
    const outside = (event: Event) => {
      const target = event.target
      if (!wide.matches || !(target instanceof Element) || panel.current?.contains(target)) return
      if (target.closest('.msw-bell') || document.querySelector('[role="dialog"],[role="alertdialog"]'))
        return
      close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [close])
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        dismiss()
    }
    document.addEventListener('keydown', handleEscape)
    return () => {
      opening.current?.abort()
      document.removeEventListener('keydown', handleEscape)
    }
  }, [dismiss])
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 3500)
    return () => window.clearTimeout(timer)
  }, [feedback])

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
          (await client.list<Schema['CorrectionRequest']>(`${base}/shift-corrections`, { signal })).find(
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
  function read(id: string, open = false) {
    void action.run(async () => {
      const controller = new AbortController()
      opening.current = controller
      const { signal } = controller
      setFeedback('')
      try {
        // Even an already read notification is reauthorized on every open.
        const fresh = await client.request<Item>(`/notifications/${id}/read`, { method: 'PUT', signal })
        if (signal.aborted) return
        data.confirmRead([id])
        if (unread || !open) {
          const current = panel.current
          const target = unread
            ? current?.querySelector<HTMLButtonElement>('.mg-tabs [aria-pressed="true"]')
            : current?.querySelector<HTMLButtonElement>(`[data-notice="${id}"]`)
          target?.focus({ preventScroll: true })
        }
        if (open) await follow(fresh, signal)
        else {
          setFeedback(
            fresh.kind === 'message' ? '알림만 읽었어요. 대화방은 그대로예요.' : '알림을 읽음 처리했어요.',
          )
        }
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof ApiError && [403, 404].includes(error.status)) {
          data.hide(id)
          data.reload()
          action.setError('삭제됐거나 열람 권한이 없는 알림이에요.')
        } else throw error
      }
    })
  }
  const followPush = useEffectEvent((id: string) => read(id, true))
  const handled = useRef<typeof data.panel>(undefined)
  useEffect(() => {
    const link = data.panel
    if (!link?.id || action.busy || handled.current === link) return
    const frame = requestAnimationFrame(() => {
      handled.current = link
      followPush(link.id)
    })
    return () => cancelAnimationFrame(frame)
  }, [data.panel, action.busy])
  function readAll() {
    void action.run(async () => {
      const controller = new AbortController()
      opening.current = controller
      const { signal } = controller
      setFeedback('')
      await client.request('/notifications/read', {
        method: 'PUT',
        body: filter ? { kind: filter } : {},
        signal,
      })
      if (signal.aborted) return
      data.confirmRead(visible.filter((item) => !item.read).map((item) => item.id))
      panel.current
        ?.querySelector<HTMLButtonElement>('.mg-tabs [aria-pressed="true"]')
        ?.focus({ preventScroll: true })
      setFeedback(filter ? '선택한 종류의 알림을 읽음 처리했어요.' : '알림을 모두 읽음 처리했어요.')
    })
  }
  const list = data.rows ?? []
  const showDetail = detail && list.some((item) => item.id === detail.id)
  const visible = list.filter(({ kind }) => !filter || filter === kind)
  const filtered = visible.filter((item) => !unread || !item.read)
  const unreadLabel = data.count ? `안 읽음 ${data.count}` : '안 읽음'
  const positions = messagePositions(list)
  const today = wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  const yesterday = dayAt(today, -1)
  const byDay = new Map<string, Item[]>()
  for (const item of filtered) {
    const day = wallClock(item.createdAt, session.timeZone).slice(0, 10)
    const group = byDay.get(day) ?? []
    group.push(item)
    byDay.set(day, group)
  }
  return (
    <section
      className="msw-inbox"
      aria-label="알림 목록"
      ref={panel}
      onScroll={(event) => {
        data.scroll.current = event.currentTarget.scrollTop
      }}
    >
      <header>
        <h1>알림</h1>
        <Button variant="ghost" onClick={() => openPreferences('알림')} aria-haspopup="dialog">
          <Settings2 size={17} />
          알림 설정
        </Button>
        <IconButton label="알림 닫기" onClick={dismiss}>
          <X size={19} />
        </IconButton>
      </header>
      <div className="msw-notice-filters">
        <fieldset className="mg-tabs" aria-label="알림 읽음 상태">
          <button type="button" aria-pressed={!unread} onClick={() => setUnread(false)}>
            전체
          </button>
          <button type="button" aria-pressed={unread} onClick={() => setUnread(true)}>
            {unreadLabel}
          </button>
        </fieldset>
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
      {feedback && (
        <div role="status" className="msw-notice-feedback">
          {feedback}
        </div>
      )}
      {!data.rows ? (
        <Loading {...data} />
      ) : !filtered.length ? (
        <EmptyState
          icon={unread ? CircleCheck : Bell}
          title={unread ? '안 읽은 알림이 없어요' : '표시할 알림이 없어요'}
        >
          {(filter || unread) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setUnread(false)
                setFilter('')
              }}
            >
              전체 알림 보기
            </Button>
          )}
        </EmptyState>
      ) : (
        <div aria-busy={action.busy}>
          {Array.from(byDay, ([date, items], index) => (
            <div key={date}>
              <div className="msw-notice-day">
                <strong>
                  {date === today ? '오늘' : date === yesterday ? '어제' : date.replaceAll('-', '.')}
                </strong>
                {index === 0 && (
                  <Button
                    variant="ghost"
                    disabled={!visible.some((item) => !item.read)}
                    aria-disabled={action.busy}
                    onClick={readAll}
                  >
                    <ListChecks size={17} />
                    {filter ? '선택한 종류 모두 읽음' : '모두 읽음'}
                  </Button>
                )}
              </div>
              {items.map((item) => {
                const { icon: Icon, label } = kinds[item.kind]
                const title = item.subject || label
                const subtitle = item.project
                  ? '프로젝트 변경'
                  : item.mention
                    ? '회원님을 멘션했어요'
                    : item.category
                      ? descriptions[item.category]
                      : label
                return (
                  <div className="msw-notice-row" key={item.id} data-read={item.read}>
                    <button
                      type="button"
                      className="msw-notification"
                      data-notice={item.id}
                      aria-description={item.read ? '읽음' : '안 읽음'}
                      aria-disabled={action.busy}
                      onClick={() => read(item.id, true)}
                    >
                      <IconTile icon={Icon} tone={item.read ? 'gray' : tones[item.kind]} />
                      <span>
                        <strong>{title}</strong>
                        <small>
                          {subtitle !== title && `${subtitle} · `}
                          <time dateTime={item.createdAt}>
                            {wallClock(item.createdAt, session.timeZone).slice(11)}
                          </time>
                          {positions.has(item.id) && ` · ${positions.get(item.id)}`}
                        </small>
                      </span>
                    </button>
                    {!item.read && (
                      <IconButton
                        className="msw-read"
                        label="읽음 처리"
                        aria-label={`${title} 알림만 읽음 처리`}
                        aria-disabled={action.busy}
                        onClick={() => read(item.id)}
                      >
                        <MailOpen size={18} />
                      </IconButton>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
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
