import type { Schema } from '@mingle/contracts'
import { Button, Checkbox, EmptyState, IconButton, SearchField, toast } from '@mingle/ui'
import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  Mail as Envelope,
  FilePen,
  FolderInput,
  Inbox,
  type LucideIcon,
  MailOpen,
  Paperclip,
  Pencil,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import {
  type MouseEvent as PressEvent,
  type PointerEvent as TouchEvent,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { type Client, isTransient } from './api'
import { alertFor, ConfirmDialog, errorMessage, Loading, useAction, useCommand } from './controls'
import { FilterChips, ListFilters, optionFilter } from './list-filters'
import { type Compose, MailCompose } from './mail-compose'
import { destinations, MoveMenu } from './mail-move'
import { MailReader } from './mail-reader'
import { blank } from './mail-start'
import { autoRoomName, type Directory, dayAt, dayLabel, todayIn, wallClock } from './workspace-data'
import './mail.css'

export type MailFolder = Schema['MailFolder']
type Item = Schema['MailItem']
type Change = Schema['MailChange']['action']
/** What the mail screen shows: a folder's list, a search over every folder, one mail opened from either, or one
 * being written over any of them. */
export type MailView = { folder: MailFolder; searching: boolean; id: string; compose?: Compose }
export const inboxView: MailView = { folder: 'inbox', searching: false, id: '' }

const folders: { id: MailFolder; name: string; icon: LucideIcon; empty: string }[] = [
  { id: 'inbox', name: '받은 메일', icon: Inbox, empty: '받은 메일이 없어요' },
  { id: 'sent', name: '보낸 메일', icon: Send, empty: '보낸 메일이 없어요' },
  { id: 'drafts', name: '임시 저장', icon: FilePen, empty: '임시 저장한 메일이 없어요' },
  { id: 'spam', name: '스팸', icon: ShieldAlert, empty: '스팸 메일이 없어요' },
  { id: 'trash', name: '휴지통', icon: Trash2, empty: '휴지통이 비어 있어요' },
]
type Only = '' | 'unread' | 'files'
const pageSize = 50
/** The server changes at most this many mails at once. */
const changeLimit = 100

export function mailTime(iso: string, zone: string) {
  const today = todayIn(zone)
  const day = wallClock(iso, zone).slice(0, 10)
  if (day === today) return wallClock(iso, zone).slice(11)
  return day === dayAt(today, -1) ? '어제' : dayLabel(day)
}

type Listed = {
  scope: string
  items: Item[]
  next: string | null
  total?: number
  pages: number
  error?: string
}
/** One folder or one search, newest first. A refresh reads every page already shown, so the place is kept. */
function useMails(
  client: Client,
  folder: MailFolder,
  only: Only,
  keyword: string | undefined,
  revision: number,
) {
  const scope = keyword === undefined ? `${folder}:${only}` : 'search:' + keyword
  const [wanted, want] = useState({ scope, pages: 1 })
  const pages = wanted.scope === scope ? wanted.pages : 1
  const [state, setState] = useState<Listed>()
  const [attempt, retry] = useState(0)
  const shown = state?.scope === scope ? state : undefined
  const settled = useEffectEvent(() => !!shown)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a live change or a retry reads the list again.
  useEffect(() => {
    if (keyword === '') return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const items: Item[] = []
      let next: string | null = null
      let total: number | undefined
      let count = 0
      do {
        const query = `limit=${pageSize}` + (next ? '&cursor=' + encodeURIComponent(next) : '')
        const page: Schema['MailPage'] & { total?: number } =
          keyword === undefined
            ? await client.request(`/mail?folder=${folder}${only && '&only=' + only}&${query}`, { signal })
            : await client.request(`/mail/search?${query}`, { method: 'POST', body: { keyword }, signal })
        items.push(...page.items)
        next = page.nextCursor
        total ??= page.total
        count++
      } while (next && count < pages)
      if (!signal.aborted) setState({ scope, items, next, total, pages })
    }
    const timer = window.setTimeout(
      () =>
        void load().catch((error) => {
          if (signal.aborted) return
          // A short loss of connection keeps the list that is already there.
          setState((old) =>
            old?.scope === scope && !old.error && isTransient(error)
              ? { ...old, pages }
              : { scope, items: [], next: null, pages, error: errorMessage(error) },
          )
        }),
      keyword === undefined || settled() ? 0 : 260,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [client, folder, only, keyword, scope, pages, revision, attempt])
  return {
    list: shown,
    growing: !!shown && shown.pages < pages,
    more: () => want({ scope, pages: pages + 1 }),
    reload: () => retry((n) => n + 1),
  }
}

const moved: Partial<Record<Change, string>> = {
  inbox: '받은 메일로 옮겼어요',
  spam: '스팸으로 옮겼어요',
  trash: '메일을 삭제했어요',
  restore: '원래 메일함으로 옮겼어요',
}

/** Unread and draft mails, for the menu and the folders. */
export function useMailCounts(client: Client, revision: number) {
  const [counts, setCounts] = useState<Schema['MailCounts']>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: a live change counts again.
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    client
      .request<Schema['MailCounts']>('/mail/counts', { signal })
      .then((next) => !signal.aborted && setCounts(next))
      // The numbers only help; the lists report their own failures.
      .catch(() => {})
    return () => controller.abort()
  }, [client, revision])
  return counts
}

export function Mail({
  directory,
  counts,
  revision,
  refresh,
  view,
  show,
  saved,
  deliveries,
  back,
}: {
  directory: Directory
  counts?: Schema['MailCounts']
  revision: number
  refresh: (type: string) => void
  view: MailView
  show: (view: MailView) => void
  /** The step that shows a new mail opens its draft from now on, also after Back and Forward. */
  saved: (compose: Compose) => void
  deliveries: { wait: (id: string) => void; forget: (id: string) => void }
  back: () => void
}) {
  const { client } = directory
  const { folder, searching, compose } = view
  // A draft opened from the list counts as opened from it, like a mail that is read.
  const id = view.id || compose?.draft || (compose ? 'new' : '')
  const [text, setText] = useState('')
  const keyword = searching ? text.trim() : undefined
  const [narrowed, narrow] = useState<Only>('')
  // Only 받은 메일 fills up by itself, so only it can be narrowed.
  const only = folder === 'inbox' && !searching ? narrowed : ''
  const { list, growing, more, reload } = useMails(client, folder, only, keyword, revision)
  const [chosen, choose] = useState<ReadonlySet<string>>(new Set())
  const [emptying, confirmEmpty] = useState(false)
  const action = useAction()
  const search = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const scrolled = useRef(0)
  const opener = useRef('')
  const place = `${folder}:${only}:${keyword ?? ''}`

  // Another folder or search starts at its top with nothing chosen.
  const [at, move] = useState(place)
  if (at !== place) {
    move(place)
    choose(new Set())
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of place goes to the top.
  useLayoutEffect(() => {
    scrolled.current = 0
    if (scroller.current) scroller.current.scrollTop = 0
  }, [place])
  // Coming back from a mail shows the same part of the list, with the mail that was open in focus.
  useLayoutEffect(() => {
    if (id) {
      opener.current = id
      return
    }
    if (!scroller.current || !opener.current) return
    scroller.current.scrollTop = scrolled.current
    scroller.current
      .querySelector<HTMLElement>(`[data-mail="${CSS.escape(opener.current)}"]`)
      ?.focus({ preventScroll: true })
    opener.current = ''
  }, [id])
  // Leaving the search forgets its words.
  useEffect(() => {
    if (!searching) setText('')
  }, [searching])

  // A mail that left the list, here or in another tab, is no longer chosen.
  const items = list?.items ?? []
  const picked = items.filter((m) => chosen.has(m.id))
  const selecting = picked.length > 0
  const clear = useEffectEvent(() => choose(new Set()))
  useEffect(() => {
    if (!selecting || id) return
    // Android's back button arrives as Escape too, and leaves the choice before the screen.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) return
      event.preventDefault()
      clear()
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [selecting, id])

  // Changes go one after another, so a mail marked unread right after opening stays unread.
  const queue = useRef(Promise.resolve())
  function change(ids: string[], next: Change) {
    const sent = queue.current.then(async () => {
      for (let start = 0; start < ids.length; start += changeLimit)
        await client.request('/mail/changes', {
          method: 'POST',
          body: { ids: ids.slice(start, start + changeLimit), action: next },
        })
    })
    queue.current = sent.catch(() => {})
    return sent.finally(() => refresh('mail.changed'))
  }
  async function apply(ids: string[], next: Change) {
    await change(ids, next)
    const text = moved[next]
    if (!text) return
    toast.success(
      text,
      next === 'trash'
        ? {
            action: {
              label: '되돌리기',
              onClick: () => void change(ids, 'restore').catch((error) => toast.error(errorMessage(error))),
            },
          }
        : undefined,
    )
  }
  const applyPicked = (next: Change) =>
    void action.run(async () => {
      // What is in the trash already stays out of this deletion, so undoing it leaves that there.
      const ids = picked.filter((m) => next !== 'trash' || m.folder !== 'trash').map((m) => m.id)
      await apply(ids, next)
      choose(new Set())
    })
  function toggle(mail: string) {
    const next = new Set(picked.map((m) => m.id))
    if (!next.delete(mail)) next.add(mail)
    choose(next)
  }
  const write = (next: Omit<Compose, 'key'>) =>
    show({ ...view, compose: { ...next, key: crypto.randomUUID() } })
  async function takeBack(mail: string) {
    deliveries.forget(mail)
    try {
      await client.request(`/mail/drafts/${mail}/cancel`, { method: 'POST' })
      refresh('mail.changed')
      show({ folder: 'drafts', searching: false, id: '', compose: { key: mail, draft: mail } })
    } catch (error) {
      deliveries.wait(mail)
      refresh('mail.changed')
      toast.error(errorMessage(error))
    }
  }
  function openFolder(next: MailFolder) {
    narrow('')
    if (next !== folder || searching || id) show({ folder: next, searching: false, id: '' })
  }
  const here = folders.find((f) => f.id === folder) ?? folders[0]
  const count = (of: MailFolder) => (of === 'inbox' ? counts?.unread : of === 'drafts' ? counts?.drafts : 0)
  const allRead = picked.every((m) => m.read)
  const filters =
    folder === 'inbox' && !searching
      ? [
          optionFilter<Only>({
            label: '메일 보기',
            value: only,
            options: [
              { value: '', name: '모든 메일' },
              { value: 'unread', name: '안 읽음' },
              { value: 'files', name: '첨부 있음' },
            ],
            onChange: narrow,
          }),
        ]
      : []

  return (
    <div className="msw-mail" data-alone={!!id || searching}>
      <aside className="msw-side msw-mail-side">
        <h2>메일</h2>
        <Button onClick={() => write({ start: { content: blank } })}>
          <Pencil aria-hidden />
          메일 쓰기
        </Button>
        <nav aria-label="메일함">
          {folders.map(({ id: key, name, icon: Icon }) => (
            <Button
              key={key}
              variant="ghost"
              aria-current={key === folder && !compose ? 'page' : undefined}
              onClick={() => openFolder(key)}
            >
              <Icon aria-hidden />
              <span>{name}</span>
              {!!count(key) && (
                <em>
                  <span className="msw-sr">{key === 'inbox' ? '안 읽음 ' : ''}</span>
                  {count(key)}
                </em>
              )}
            </Button>
          ))}
        </nav>
      </aside>
      {compose && (
        <MailCompose
          key={compose.key}
          compose={compose}
          directory={directory}
          revision={revision}
          apply={apply}
          write={write}
          created={(draft) => saved({ key: compose.key, draft })}
          sent={(mail) => {
            deliveries.wait(mail)
            refresh('mail.changed')
            toast.success('메일을 전송했어요.', {
              action: { label: '전송 취소', onClick: () => void takeBack(mail) },
            })
          }}
          back={back}
        />
      )}
      {view.id && !compose && (
        <MailReader
          key={view.id}
          id={view.id}
          directory={directory}
          revision={revision}
          from={searching ? '검색 결과' : here.name}
          change={change}
          apply={apply}
          write={write}
          back={back}
        />
      )}
      <main className="msw-mail-pane" hidden={!!id}>
        <span className="msw-sr" role="status">
          {selecting && `${picked.length}개 선택`}
        </span>
        {selecting ? (
          <header className="msw-mail-bar">
            <IconButton label="선택 취소" onClick={() => choose(new Set())}>
              <X />
            </IconButton>
            <h1 className="msw-mail-chosen">{picked.length}개 선택</h1>
            <div className="msw-mail-tools">
              <Button
                variant="ghost"
                disabled={action.busy}
                onClick={() => applyPicked(allRead ? 'unread' : 'read')}
              >
                {allRead ? <Envelope aria-hidden /> : <MailOpen aria-hidden />}
                <span>{allRead ? '안 읽음' : '읽음'}</span>
              </Button>
              <MoveMenu items={picked} move={applyPicked}>
                <Button variant="ghost" disabled={action.busy || !destinations(picked).length}>
                  <FolderInput aria-hidden />
                  <span>이동</span>
                </Button>
              </MoveMenu>
              <Button
                variant="ghost"
                disabled={action.busy || picked.every((m) => m.folder === 'trash')}
                onClick={() => applyPicked('trash')}
              >
                <Trash2 aria-hidden />
                <span>삭제</span>
              </Button>
            </div>
          </header>
        ) : (
          <header className="msw-mail-bar" data-searching={searching}>
            {searching ? (
              <IconButton key="back" label="검색 닫기" onClick={back}>
                <ArrowLeft />
              </IconButton>
            ) : (
              <h1 key="title">
                <span>{here.name}</span>
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger asChild>
                    <Button
                      variant="ghost"
                      className="msw-mail-folder"
                      aria-label={`${here.name}, 메일함 선택`}
                    >
                      {here.name}
                      <ChevronDown aria-hidden />
                    </Button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="msw-message-menu msw-mail-folders"
                      sideOffset={4}
                      collisionPadding={8}
                      align="start"
                    >
                      {folders.map(({ id: key, name, icon: Icon }) => (
                        <DropdownMenu.Item
                          key={key}
                          aria-current={key === folder ? 'page' : undefined}
                          onSelect={() => openFolder(key)}
                        >
                          <Icon size={18} aria-hidden />
                          <span>{name}</span>
                          {!!count(key) && <em>{count(key)}</em>}
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </h1>
            )}
            {/* The same field stays in place when the search opens, so typing Korean is not interrupted. */}
            <SearchField
              key="search"
              ref={search}
              label="메일 검색"
              maxLength={100}
              value={text}
              clear={() => {
                setText('')
                search.current?.focus()
              }}
              onChange={(event) => {
                setText(event.target.value)
                if (!searching && event.target.value.trim()) show({ folder, searching: true, id: '' })
              }}
            />
            {searching ? (
              <span key="total" className="msw-mail-total" role="status">
                {list?.total !== undefined && `${list.total}건`}
              </span>
            ) : (
              <IconButton
                key="open"
                label="메일 검색"
                className="msw-mail-find"
                onClick={() => {
                  // iPhone opens the keyboard only for a field focused within the press itself.
                  flushSync(() => show({ folder, searching: true, id: '' }))
                  search.current?.focus()
                }}
              >
                <Search />
              </IconButton>
            )}
            {!!filters.length && <ListFilters key="filter" filters={filters} />}
            {folder === 'trash' && !searching && (
              <Button
                key="empty"
                variant="ghost"
                className="msw-mail-soft"
                disabled={!items.length}
                onClick={() => confirmEmpty(true)}
              >
                비우기
              </Button>
            )}
          </header>
        )}
        <div className="msw-mail-scroll" ref={scroller}>
          {action.error && <div className="msw-mail-alert">{alertFor(action.error)}</div>}
          <FilterChips filters={filters} />
          {keyword === '' ? null : !list || list.error ? (
            <Loading error={list?.error} reload={reload} />
          ) : items.length ? (
            <>
              <ul className="msw-mail-list" data-selecting={selecting}>
                {items.map((mail) => (
                  <Row
                    key={mail.id}
                    mail={mail}
                    zone={directory.session.timeZone}
                    recipients={!searching && (folder === 'sent' || folder === 'drafts')}
                    selecting={selecting}
                    selected={chosen.has(mail.id)}
                    busy={action.busy}
                    toggle={() => toggle(mail.id)}
                    open={() => {
                      scrolled.current = scroller.current?.scrollTop ?? 0
                      if (mail.folder === 'drafts') write({ draft: mail.id })
                      else show({ ...view, id: mail.id })
                    }}
                  />
                ))}
              </ul>
              {list.next && (
                <div className="msw-mail-more">
                  <Button variant="secondary" loading={growing} onClick={more}>
                    더 보기
                  </Button>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              icon={searching || only ? Search : here.icon}
              title={searching || only ? '검색 결과가 없어요' : here.empty}
            />
          )}
        </div>
        {!selecting && !searching && folder !== 'trash' && (
          <Button className="msw-mail-fab" onClick={() => write({ start: { content: blank } })}>
            <Pencil aria-hidden />
            쓰기
          </Button>
        )}
      </main>
      {emptying && (
        <EmptyTrash
          client={client}
          close={() => confirmEmpty(false)}
          done={() => {
            confirmEmpty(false)
            refresh('mail.changed')
            toast.success('휴지통을 비웠어요.')
          }}
        />
      )}
    </div>
  )
}

const pressTime = 450
/** On a phone the checkboxes appear after a long press on any mail. */
function useLongPress(run: () => void) {
  const timer = useRef(0)
  const from = useRef({ x: 0, y: 0 })
  const pressed = useRef(false)
  const stop = () => window.clearTimeout(timer.current)
  useEffect(() => stop, [])
  return {
    /** True once for the click that ends a long press. */
    consumed() {
      const was = pressed.current
      pressed.current = false
      return was
    },
    events: {
      onPointerDown(event: TouchEvent) {
        pressed.current = false
        if (event.pointerType !== 'touch') return
        from.current = { x: event.clientX, y: event.clientY }
        stop()
        timer.current = window.setTimeout(() => {
          pressed.current = true
          run()
        }, pressTime)
      },
      onPointerMove(event: TouchEvent) {
        if (Math.hypot(event.clientX - from.current.x, event.clientY - from.current.y) > 10) stop()
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      onContextMenu(event: PressEvent) {
        if (pressed.current) event.preventDefault()
      },
    },
  }
}

function Row({
  mail,
  zone,
  recipients,
  selecting,
  selected,
  busy,
  toggle,
  open,
}: {
  mail: Item
  zone: string
  recipients: boolean
  selecting: boolean
  selected: boolean
  busy: boolean
  toggle: () => void
  open: () => void
}) {
  const names = mail.to.map((p) => p.name)
  const others = mail.recipientCount - names.length
  const who = recipients
    ? others > 0
      ? `${names.join(', ')} 외 ${others}명`
      : autoRoomName(names) || '받는 사람 없음'
    : mail.from.name
  const subject = mail.subject || '제목 없음'
  const press = useLongPress(() => {
    if (!busy && !selecting) toggle()
  })
  return (
    <li data-unread={!mail.read} data-selected={selected}>
      <Checkbox
        label=""
        aria-label={`${who}, ${subject} 선택`}
        checked={selected}
        disabled={busy}
        onChange={toggle}
      />
      <Button
        variant="ghost"
        className="msw-mail-row"
        data-mail={mail.id}
        {...press.events}
        onClick={() => {
          if (press.consumed()) return
          open()
        }}
      >
        <span className="msw-mail-who">
          {!mail.read && <span className="msw-sr">안 읽음 </span>}
          <span>{who}</span>
        </span>
        <span className="msw-mail-subject">
          <span>{subject}</span>
          {mail.failed && <CircleAlert role="img" aria-label="전달하지 못한 주소 있음" />}
          {mail.hasFiles && <Paperclip role="img" aria-label="첨부파일 있음" />}
        </span>
        <time dateTime={mail.at}>{mailTime(mail.at, zone)}</time>
      </Button>
    </li>
  )
}

function EmptyTrash({ client, close, done }: { client: Client; close: () => void; done: () => void }) {
  const command = useCommand()
  return (
    <ConfirmDialog
      title="휴지통을 비울까요?"
      confirm="비우기"
      close={close}
      run={async () => {
        await client.request('/mail/trash', { method: 'DELETE', key: command('/mail/trash', null) })
        done()
      }}
    >
      <p className="msw-mail-warning">휴지통의 메일이 모두 영구 삭제되고 되돌릴 수 없어요.</p>
    </ConfirmDialog>
  )
}
