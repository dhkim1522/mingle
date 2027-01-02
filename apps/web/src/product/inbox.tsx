import type { Schema } from '@mingle/contracts'
import { Button, EmptyState, IconButton, IconTile, Modal, Select, toast } from '@mingle/ui'
import {
  Bell,
  CalendarDays,
  CircleCheck,
  ClipboardCheck,
  Clock3,
  ListChecks,
  Mail,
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
import { alertFor, errorMessage, Loading, useAction } from './controls'
import { appPush } from './device'
import { ListEnd } from './list-end'
import { RequestCard } from './staff-common'
import { ShiftReviewDialog } from './staff-gaps'
import { unreadText } from './unread'
import {
  type Directory,
  dayAt,
  dayLabel,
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
  correction: { label: '근태', icon: Clock3 },
  calendar: { label: '일정', icon: CalendarDays },
  policy: { label: '회사 정책', icon: SlidersHorizontal },
}
// New mail is only pushed and never listed, so it is no kind to filter by.
const mail = { label: '메일', icon: Mail }
const descriptions: Record<Schema['NotificationCategory'], string> = {
  direct: '새 메시지',
  group: '새 메시지',
  mail: '새 메일',
  assigned: '내 업무 배정',
  team: '팀 업무 변경',
  approvalRequest: '결재 요청',
  approvalResult: '결재 결과',
  attendance: '근태',
  calendar: '일정 변경',
  due: '업무 마감 전날',
  policy: '회사 정책 변경',
}
const results = { approved: '결재 승인', rejected: '결재 반려' }
const corrections = { requested: '근태 정정 요청', approved: '근태 정정 승인', rejected: '근태 정정 반려' }
const overtimes = { requested: '연장근무 신청', approved: '연장근무 승인', rejected: '연장근무 반려' }
const tones = {
  message: 'lilac',
  approval: 'mint',
  calendar: 'blue',
  task: 'blue',
  policy: 'gray',
  correction: 'peach',
  mail: 'lilac',
} as const
type Item = Schema['Notification']
type Page = Schema['NotificationPage']
type View = { unread: boolean; filter: string }
/** What has arrived for one tab and kind so far, and where its next page starts. */
type Loaded = { items: Item[]; next: string | null; kindUnread: number }
type Props = {
  directory: Directory
  data: ReturnType<typeof useInbox>
  revision: number
  openRoom: (id: string, seq: number) => void
  openApproval: (id: string) => void
  openMail: (id: string) => void
  showWork: (destination: WorkDestination) => void
  onReview: (correctionId: string) => void
  openAttendance: () => void
  onSettings: () => void
}
type Info = { item: Item; stamp: string } & (
  | { policy: Schema['Policies'] }
  | { correction: Schema['CorrectionRequest']; managed?: boolean }
  | { review: Schema['ShiftReview'] }
)

const listPath = ({ unread, filter }: View) =>
  `/notifications?limit=30${filter && `&kind=${filter}`}${unread ? '&unread=true' : ''}`
const after = (path: string, cursor: string) => `${path}&cursor=${encodeURIComponent(cursor)}`
const shows = ({ unread, filter }: View, item: Item) =>
  (!filter || filter === item.kind) && (!unread || !item.read)
// A notice that arrives between two pages moves the rest down by one.
const joined = (items: Item[], more: Item[]) => [
  ...items,
  ...more.filter(({ id }) => !items.some((item) => item.id === id)),
]

const noticeId = /^[A-Za-z0-9_-]{1,128}$/

export function useInbox(client: Client, revision: number) {
  const [panel, setPanel] = useState(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get('notification')
    return id && noticeId.test(id) ? { id } : undefined
  })
  const open = !!panel
  // The list unmounts when it closes. Keep the tab, kind and scroll position for the next opening.
  const [view, setView] = useState<View>({ unread: false, filter: '' })
  const scroll = useRef(0)
  const [count, setCount] = useState(0)
  const [held, setLists] = useState<{ client: Client; revision: number; of: Record<string, Loaded> }>()
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  // The tab whose next page failed. Only the retry button or another tab clears it, not a refresh.
  const [failed, setFailed] = useState('')
  const [announced, setAnnounced] = useState('')
  const [serial, setSerial] = useState(0)
  // How many rows each tab holds, so a refresh keeps them and a reopened list reaches the same place.
  const depth = useRef<Record<string, number>>({})
  const shown = useRef('')
  /** On closing: only the rows down to where the person stopped are needed again. */
  const reach = useCallback((count: number, top: number) => {
    // The last scroll event may still be waiting when the list closes.
    scroll.current = top
    depth.current = { [shown.current]: count }
  }, [])
  const current = useRef<AbortController>(undefined)
  const close = useCallback(() => setPanel(undefined), [])
  const toggle = () => setPanel((current) => (current ? undefined : { id: '' }))
  const reload = useCallback(() => setSerial((x) => x + 1), [])
  const path = listPath(view)
  // biome-ignore lint/correctness/useExhaustiveDependencies: serial asks for a refresh.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    current.current = controller
    shown.current = path
    setError('')
    setLoadingMore(false)
    setFailed((previous) => (open && previous === path ? previous : ''))
    const load = async () => {
      if (!open) {
        const page = await client.request<Page>('/notifications?limit=1', { signal })
        if (!signal.aborted) setCount(page.unreadCount)
        return
      }
      let page = await client.request<Page>(path, { signal })
      let items = page.items
      while (page.nextCursor && items.length < (depth.current[path] ?? 0)) {
        page = await client.request<Page>(after(path, page.nextCursor), { signal })
        items = joined(items, page.items)
      }
      if (signal.aborted) return
      depth.current[path] = items.length
      const loaded = { items, next: page.nextCursor, kindUnread: page.kindUnreadCount }
      // A change in the company may have taken access away, so other tabs keep nothing from before it.
      setLists((previous) => {
        const same = previous?.client === client && previous.revision === revision
        return { client, revision, of: { ...(same ? previous.of : {}), [path]: loaded } }
      })
      setCount(page.unreadCount)
      setError('')
    }
    void load().catch((e) => {
      if (signal.aborted) return
      setLists(undefined)
      setCount(0)
      setError(errorMessage(e))
    })
    return () => controller.abort()
  }, [client, open, path, revision, serial])
  useEffect(() => {
    if (open) return
    setLists(undefined)
    setError('')
    setAnnounced('')
  }, [open])
  const lists = held?.client === client ? held : undefined
  const list = lists?.of[path]
  async function loadMore() {
    const signal = current.current?.signal
    const cursor = list?.next
    if (!cursor || loadingMore || !signal || signal.aborted) return
    setLoadingMore(true)
    setFailed('')
    try {
      const page = await client.request<Page>(after(path, cursor), { signal })
      // Another tab or a newer refresh took over meanwhile; this page belongs to the old list.
      if (signal.aborted) return
      depth.current[path] = Math.max(depth.current[path] ?? 0, list.items.length + page.items.length)
      setLists((previous) => {
        const now = previous?.of[path]
        // A refresh that was already under way may have moved the end. Then the new end loads again.
        if (!previous || now?.next !== cursor) return previous
        const items = joined(now.items, page.items)
        const loaded = { items, next: page.nextCursor, kindUnread: page.kindUnreadCount }
        return { ...previous, of: { ...previous.of, [path]: loaded } }
      })
      setCount(page.unreadCount)
      setAnnounced(`알림 ${page.items.length}개를 더 불러왔어요.`)
      setLoadingMore(false)
    } catch {
      if (signal.aborted) return
      setLoadingMore(false)
      setFailed(path)
    }
  }
  // Until a tab has its own answer, what another tab already holds fills it.
  const whole = lists?.of[listPath({ unread: false, filter: '' })]?.items.filter((item) => shows(view, item))
  const arrived = list ? list.items.filter((item) => shows(view, item)) : whole
  // Nothing left of what arrived is only an empty list when no more is coming.
  const rows = arrived?.length || (list && !list.next) ? arrived : undefined
  /** Apply a change to every tab at once, before the refresh that follows it arrives. */
  function change(update: (item: Item) => Item | undefined, unreadLess: number) {
    setLists(
      (previous) =>
        previous && {
          ...previous,
          of: Object.fromEntries(
            Object.entries(previous.of).map(([key, value]) => {
              const items = value.items.flatMap((item) => update(item) ?? [])
              const unread = (of: Item[]) => of.filter((item) => !item.read).length
              const kindUnread = Math.max(0, value.kindUnread - unread(value.items) + unread(items))
              return [key, { ...value, items, kindUnread }]
            }),
          ),
        },
    )
    setCount((previous) => Math.max(0, previous - unreadLess))
    reload()
  }
  const isUnread = (id: string) =>
    Object.values(lists?.of ?? {}).some(({ items }) => items.some((item) => item.id === id && !item.read))
  useEffect(() => {
    const visible = () => {
      if (!document.hidden) reload()
    }
    // Let an open editor finish before navigating from a system notification.
    let waiting: MutationObserver | undefined
    const follow = (id: unknown) => {
      if (typeof id !== 'string' || !noticeId.test(id)) return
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
    const receive = ({ data }: MessageEvent) => {
      if (data?.type === 'mingle-open-notification') follow(data.notificationId)
    }
    // An app keeps the pressed notification until this screen is ready to ask for it.
    const pressed = () =>
      void appPush()
        ?.opened()
        .then(follow, () => undefined)
    pressed()
    window.addEventListener('mingle:notification', pressed)
    navigator.serviceWorker?.addEventListener('message', receive)
    document.addEventListener('visibilitychange', visible)
    const timer = window.setInterval(visible, 60000)
    return () => {
      waiting?.disconnect()
      window.removeEventListener('mingle:notification', pressed)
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
    count,
    rows,
    kindUnread: list?.kindUnread ?? rows?.filter((item) => !item.read).length ?? 0,
    end: list?.next
      ? { busy: loadingMore, error: failed === path, cursor: list.next, load: loadMore }
      : undefined,
    stamp: `${revision}:${serial}`,
    reach,
    announced,
    hide: (id: string) => change((item) => (item.id === id ? undefined : item), isUnread(id) ? 1 : 0),
    confirmRead: (id: string) =>
      change((item) => (item.id === id ? { ...item, read: true } : item), isUnread(id) ? 1 : 0),
    confirmAll: (kind: string, read: number) =>
      change((item) => (!kind || item.kind === kind ? { ...item, read: true } : item), read),
    error,
    reload,
  }
}

export function Inbox({
  directory,
  revision,
  openRoom,
  openApproval,
  openMail,
  showWork,
  onReview,
  openAttendance,
  onSettings,
  data,
}: Props) {
  const { client, session } = directory
  // HR continues in its own list. Anyone else decides in the window that opens.
  const grants = useRows<Schema['Delegation']>(
    client,
    data.rows?.some((item) => item.kind === 'approval') ? '/me/delegations' : '',
    revision,
  )
  useGrantClock(grants.rows ?? [], data.reload)
  const { unread, filter } = data.view
  const { stamp } = data
  const { setView } = data
  const setUnread = (next: boolean) => setView((view) => ({ ...view, unread: next }))
  const setFilter = (next: string) => setView((view) => ({ ...view, filter: next }))
  const [detail, setDetail] = useState<Info>()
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
  const { reach } = data
  useLayoutEffect(() => {
    const list = panel.current
    return () => {
      const end = list?.getBoundingClientRect().bottom ?? 0
      const above = [...(list?.querySelectorAll('.msw-notice-row') ?? [])].filter(
        (row) => row.getBoundingClientRect().top < end,
      )
      if (list && above.length) reach(above.length, list.scrollTop)
    }
  }, [reach])
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (restored.current || !data.rows || !panel.current) return
    restored.current = true
    panel.current.scrollTop = data.scroll.current
  }, [data.rows, data.scroll])
  // On PC the list overlaps the work area without blocking it, so a press or keyboard focus
  // anywhere else closes it. The bell toggles by itself; toasts and dialogs opened from the list keep it.
  // The full-screen mobile list keeps its own closing rules.
  useEffect(() => {
    const wide = matchMedia('(min-width: 701px)')
    const outside = (event: Event) => {
      const target = event.target
      if (!wide.matches || !(target instanceof Element) || panel.current?.contains(target)) return
      if (
        target.closest('.msw-bell, .mg-toaster') ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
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
      ) {
        event.preventDefault()
        dismiss()
      }
    }
    document.addEventListener('keydown', handleEscape)
    return () => {
      opening.current?.abort()
      document.removeEventListener('keydown', handleEscape)
    }
  }, [dismiss])

  async function follow(item: Item, signal: AbortSignal) {
    const { targetId, teamId, roomId, seq } = item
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
      case 'mail':
        return openMail(targetId)
      case 'policy':
        return setDetail({
          item,
          stamp,
          policy: await client.request<Schema['Policies']>('/me/policies', { signal }),
        })
      case 'correction': {
        // A forgotten record is corrected from the member's own list of days.
        if (item.subject) return openAttendance()
        const own = (
          await client.list<Schema['CorrectionRequest']>('/me/shift-corrections', { signal })
        ).find((row) => row.id === targetId)
        if (own) return setDetail({ item, stamp, correction: own })
        const review = await client.request<Schema['ShiftReview']>(`/me/shift-reviews/${targetId}`, {
          signal,
        })
        return setDetail(
          review.managed || review.request.status !== 'pending'
            ? { item, stamp, correction: review.request, managed: review.managed }
            : { item, stamp, review },
        )
      }
    }
    throw new ApiError(404, 'NOT_FOUND')
  }
  function read(id: string, open = false) {
    void action.run(async () => {
      const controller = new AbortController()
      opening.current = controller
      const { signal } = controller
      try {
        // Even an already read notification is reauthorized on every open.
        const fresh = await client.request<Item>(`/notifications/${id}/read`, { method: 'PUT', signal })
        if (signal.aborted) return
        data.confirmRead(id)
        if (unread || !open) {
          const current = panel.current
          const target = unread
            ? current?.querySelector<HTMLButtonElement>('.mg-tabs [aria-pressed="true"]')
            : current?.querySelector<HTMLButtonElement>(`[data-notice="${id}"]`)
          target?.focus({ preventScroll: true })
        }
        if (open) await follow(fresh, signal)
        else {
          toast.success(
            fresh.kind === 'message' ? '알림만 읽었어요. 대화방은 그대로예요.' : '알림을 읽음 처리했어요.',
          )
        }
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof ApiError && [403, 404].includes(error.status)) {
          data.hide(id)
          action.setError('삭제됐거나 열람 권한이 없는 알림이에요.')
        } else throw error
      }
    })
  }
  // An open detail closes once this person may no longer see it, even when its row is not in the list.
  // Every refresh asks again: a new team or lead changes who may see it without a notice of its own.
  useEffect(() => {
    if (!detail || detail.stamp === stamp) return
    const controller = new AbortController()
    const { targetId } = detail.item
    const allowed =
      'policy' in detail
        ? client.request('/me/policies', { signal: controller.signal })
        : 'review' in detail || detail.correction.memberId !== session.membership.membershipId
          ? client.request(`/me/shift-reviews/${targetId}`, { signal: controller.signal })
          : undefined
    allowed?.catch((error) => {
      if (error instanceof ApiError && [403, 404].includes(error.status)) setDetail(undefined)
    })
    return () => controller.abort()
  }, [client, detail, stamp, session])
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
      const { count } = await client.request<Schema['ReadCount']>('/notifications/read', {
        method: 'PUT',
        body: filter ? { kind: filter } : {},
        signal,
      })
      if (signal.aborted) return
      data.confirmAll(filter, count)
      panel.current
        ?.querySelector<HTMLButtonElement>('.mg-tabs [aria-pressed="true"]')
        ?.focus({ preventScroll: true })
      toast.success(filter ? '선택한 종류의 알림을 읽음 처리했어요.' : '알림을 모두 읽음 처리했어요.')
    })
  }
  const filtered = data.rows ?? []
  const chosen = Object.entries(kinds).find(([kind]) => kind === filter)?.[1]
  const unreadLabel = data.count ? `안 읽음 ${unreadText(data.count)}` : '안 읽음'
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
        <Button variant="ghost" onClick={onSettings} aria-haspopup="dialog">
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
      {!data.rows ? (
        <Loading {...data} />
      ) : !filtered.length ? (
        <EmptyState
          icon={unread ? CircleCheck : Bell}
          title={`${unread ? '안 읽은 ' : ''}${chosen ? chosen.label + ' ' : ''}알림이 없어요`}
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
          <div className="msw-notice-actions">
            <Button variant="ghost" disabled={!data.kindUnread} aria-disabled={action.busy} onClick={readAll}>
              <ListChecks size={17} />
              모두 읽음
            </Button>
          </div>
          {Array.from(byDay, ([date, items]) => (
            <div key={date}>
              <div className="msw-notice-day">
                <strong>{date === today ? '오늘' : date === yesterday ? '어제' : dayLabel(date)}</strong>
              </div>
              {items.map((item) => {
                const { icon: Icon, label } = item.kind === 'mail' ? mail : kinds[item.kind]
                const correction =
                  item.kind === 'correction' &&
                  item.person &&
                  (item.overtime ? overtimes : corrections)[item.result ?? 'requested']
                const title = item.subject || correction || label
                const subtitle = correction
                  ? title
                  : item.project
                    ? '프로젝트 변경'
                    : item.mention
                      ? '회원님을 멘션했어요'
                      : item.result
                        ? results[item.result]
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
                          {item.person && `${item.person} · `}
                          <time dateTime={item.createdAt}>
                            {wallClock(item.createdAt, session.timeZone).slice(11)}
                          </time>
                          {item.burst && ` · ${item.burst.index}/${item.burst.count}`}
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
          {data.end && <ListEnd {...data.end} load={() => void data.end?.load()} />}
          <span className="msw-sr" role="status">
            {data.announced}
          </span>
        </div>
      )}
      {detail && 'review' in detail && (
        <ShiftReviewDialog
          client={client}
          session={session}
          review={detail.review}
          done={() => setDetail(undefined)}
        />
      )}
      {detail && !('review' in detail) && (
        <Modal
          open
          title={
            'policy' in detail
              ? '적용 중인 정책'
              : detail.correction.overtime
                ? '연장근무 신청 내역'
                : '근태 정정 내역'
          }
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
                {detail.managed && detail.correction.status === 'pending' && (
                  <Button variant="secondary" onClick={() => onReview(detail.correction.id)}>
                    인사 관리 보기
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
  return (
    <>
      <div>
        <strong>근무</strong>
        <p>{work ? workLabels[work.enabledModes[0]] : '미설정'}</p>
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
        <strong>결재</strong>
        <p>{approval ? approval.enabledModes.map((m) => modeLabels[m]).join(' · ') : '미설정'}</p>
      </div>
    </>
  )
}
