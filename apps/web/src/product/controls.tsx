import { kit, wordmark } from '@mingle/assets'
import type { Schema } from '@mingle/contracts'
import { type Theme, themes } from '@mingle/themes'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  IconTile,
  Modal,
  Notice,
  Select,
  ThemePicker,
  Toaster,
  toast,
} from '@mingle/ui'
import { ChevronRight, CircleAlert, Copy, ExternalLink, Pencil, ShieldCheck } from 'lucide-react'
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import { type AdminSection, adminPath } from './admin-link'
import { ApiError, isTransient } from './api'
import { findUpdate, hasUnsaved, onAppLeave, openWindow } from './device'
import { type FieldControl, FieldRejected } from './field-errors'
import { watchForUpdate } from './quiet-update'
import { type StatusName, statusTone } from './status-tones'

const NARROW = '(max-width:700px)'
/** Whether the screen is laid out for a phone. */
export function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches)
  useEffect(() => {
    const query = window.matchMedia(NARROW)
    const update = () => setNarrow(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return narrow
}

/** A status label. Its colour comes from the name; pass children only to show the actual days or hours. */
export function StatusBadge({ name, children = name }: { name: StatusName; children?: ReactNode }) {
  return <Badge tone={statusTone(name)}>{children}</Badge>
}

export function errorMessage(error: unknown) {
  if (error instanceof FieldRejected) return ''
  return error instanceof ApiError
    ? error.message
    : '요청을 완료하지 못했어요. 연결 상태와 처리 결과를 확인해 주세요.'
}

// A lost response can be retried from the same form. A changed body,
// destination or version is a distinct user action.
export function useCommand() {
  const previous = useRef<{ signature: string; key: string }>(undefined)
  return (path: string, body: unknown, etag?: string) => {
    const signature = JSON.stringify([path, body, etag])
    if (previous.current?.signature !== signature) previous.current = { signature, key: crypto.randomUUID() }
    return previous.current.key
  }
}

export function useAction() {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (job: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [])
  return { run, busy, error, setError }
}

/**
 * Asks before unsaved input is given up: by a button or Escape through `request`, and by a reload, a closed
 * tab or an app update through `beforeunload`. Input that is compared instead of marked goes in `unsaved`.
 */
export function useDiscardGuard(
  kind: 'draft' | 'issued' | 'policy' = 'draft',
  /** What was marked comes back after a reload while `autosaved`, so only closing asks about it. */
  { unsaved = false, autosaved = false } = {},
) {
  const edited = useRef(false)
  const [pending, setPending] = useState<{ leave: () => void; stay?: () => void }>()
  const issued = kind === 'issued'
  const warn = useEffectEvent((event: BeforeUnloadEvent) => {
    if (!unsaved && (autosaved || !edited.current)) return
    event.preventDefault()
    event.returnValue = true
  })
  useEffect(() => {
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  const reset = () => {
    edited.current = false
  }
  const request = (leave: () => void, protect = edited.current || unsaved || issued, stay?: () => void) => {
    if (protect) setPending({ leave, stay })
    else leave()
  }
  const stay = () => {
    setPending(undefined)
    pending?.stay?.()
  }
  const dialog = pending && (
    <Modal
      open
      title={issued ? '발급 창을 닫을까요?' : '저장하지 않고 나갈까요?'}
      description={
        issued
          ? '창을 닫으면 임시 비밀번호를 다시 볼 수 없어요.'
          : kind === 'policy'
            ? '발행하지 않은 정책 변경 사항이 사라져요.'
            : '아직 저장하지 않은 내용이 사라져요.'
      }
      onOpenChange={stay}
    >
      <div className="mx-actions">
        <Button variant="secondary" onClick={stay}>
          {issued ? '돌아가기' : '계속 작성'}
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            setPending(undefined)
            pending.leave()
          }}
        >
          {issued ? '닫기' : '나가기'}
        </Button>
      </div>
    </Modal>
  )
  return {
    markEdited: (event?: FormEvent) => {
      // Looking for someone in a list changes nothing yet.
      if (event?.target instanceof HTMLInputElement && event.target.type === 'search') return
      edited.current = true
    },
    edited: () => edited.current,
    reset,
    request,
    dialog,
  }
}

/**
 * What a screen last showed, so that opening it again starts from there. It lives inside one workspace, which is
 * made anew for every sign-in, company and change of rights, and never in the browser's storage.
 */
export type Kept = Map<string, unknown>

export function useLoad<T>(
  load: (signal: AbortSignal) => Promise<T>,
  {
    keepOnReload = false,
    keepOnError = false,
    revision = '',
    kept,
  }: {
    keepOnReload?: boolean
    keepOnError?: boolean
    revision?: string
    /** Starts from what was kept under this key, as `reloading` until the first answer. Needs `keepOnReload`. */
    kept?: { views: Kept; key: string }
  } = {},
) {
  const [result, setResult] = useState<
    { load: typeof load; serial: number; data?: T; error?: string } | undefined
  >(() => {
    const data = kept?.views.get(kept.key) as T | undefined
    return data === undefined ? undefined : { load, serial: -1, data }
  })
  const [serial, setSerial] = useState(0)
  const reload = useCallback(() => setSerial((x) => x + 1), [])
  // Read when a load fails, so that a change of screen alone never loads again.
  const keepsOnError = useEffectEvent((error: unknown) => {
    if (!kept || isTransient(error)) return keepOnError
    // No longer mine to see, so neither the screen nor the next visit may show it.
    kept.views.delete(kept.key)
    return false
  })
  const keep = useEffectEvent((data: T) => void kept?.views.set(kept.key, data))
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setResult((previous) =>
      keepOnReload && previous?.load === load && !previous.error ? previous : undefined,
    )
    void load(signal)
      .then((data) => {
        if (signal.aborted) return
        keep(data)
        setResult({ load, serial, data })
      })
      .catch((e) => {
        if (signal.aborted) return
        // A failed background refresh keeps the shown list so open editors below it stay mounted.
        const stays = keepsOnError(e)
        setResult((previous) =>
          stays && previous?.load === load && previous.data !== undefined
            ? { ...previous, serial }
            : { load, serial, error: errorMessage(e) },
        )
      })
    return () => controller.abort()
  }, [load, serial, keepOnReload, revision])
  // Never retain the previous view for a new company, permission scope or query.
  const current = result?.load === load ? result : undefined
  return {
    data: current?.data,
    error: current?.error ?? '',
    reloading: !!current && current.serial !== serial,
    reload,
  }
}

// Lists refresh when the person comes back to the tab instead of offering a refresh button.
export function useReturnRefresh(refresh: () => void, enabled = true) {
  const latest = useEffectEvent(refresh)
  useEffect(() => {
    if (!enabled) return
    const visible = () => {
      if (!document.hidden) latest()
    }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [enabled])
}

// The same HTML status stays visible before React, during session checks and lazy imports.
export function Starting() {
  return <span hidden data-starting="" />
}

export function Loading({ error, reload }: { error?: string; reload?: () => void }) {
  return error ? (
    <div role="alert">
      <EmptyState icon={CircleAlert} title="불러오지 못했어요" description={error}>
        {reload && (
          <Button variant="secondary" onClick={reload}>
            다시 시도
          </Button>
        )}
      </EmptyState>
    </div>
  ) : (
    <p className="mx-muted" role="status">
      불러오는 중…
    </p>
  )
}

export function Gate({
  title,
  children,
  icon: Icon = ShieldCheck,
  tone = 'peach',
}: {
  title: string
  children: ReactNode
  icon?: typeof ShieldCheck
  tone?: 'mint' | 'peach' | 'accent'
}) {
  return (
    <main className="mx-gate">
      <section className="mx-card">
        <div className="mx-brand">
          <img src={wordmark} className="mg-wordmark" width={119} alt="Mingle" />
          {title === '로그인' ? (
            <img className="mx-kit" src={kit} alt="" width={163} />
          ) : (
            <span className="mg-tile" data-tone={tone}>
              <Icon size={22} aria-hidden />
            </span>
          )}
          <h1>{title}</h1>
        </div>
        {children}
      </section>
    </main>
  )
}

/** Opens the settings where someone with the right can fix what is missing. */
function SettingsButton({ section }: { section: AdminSection }) {
  const guard = useDiscardGuard()
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => openWindow(adminPath(section), guard.request)}>
        <ExternalLink size={16} aria-hidden />
        설정하기
      </Button>
      {guard.dialog}
    </>
  )
}
type MissingProps = { session: Schema['Session']; section: AdminSection }
/** Nothing works until a policy is set: an administrator goes to set it, everyone else has to ask. */
export function Missing({ session, section, children }: MissingProps & { children: ReactNode }) {
  const admin = session.menus.includes('admin')
  return (
    <Notice tone="warning">
      <span>
        {children}
        {!admin && ' 관리자에게 설정을 요청해 주세요.'}
      </span>
      {admin && <SettingsButton section={section} />}
    </Notice>
  )
}
export function MissingTeam({ session, icon }: { session: Schema['Session']; icon: typeof ShieldCheck }) {
  const admin = session.menus.includes('admin')
  return (
    <EmptyState
      icon={icon}
      title="소속 팀이 없어요"
      description={admin ? undefined : '관리자에게 팀 배정을 요청해 주세요.'}
    >
      {admin && <SettingsButton section="home" />}
    </EmptyState>
  )
}

export function alertFor(message: string) {
  return message && <Notice tone="danger">{message}</Notice>
}
export function read(form: FormData, name: string) {
  return String(form.get(name) ?? '').trim()
}
export function submitted(handler: (values: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    handler(new FormData(event.currentTarget))
  }
}
// "12월 14일 03:00". Another year adds the year.
export function stamp(iso: string, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const at = new Date(iso)
  const year = (date: Date) => date.toLocaleDateString('en', { year: 'numeric', timeZone })
  return at.toLocaleString('ko-KR', {
    year: year(at) === year(new Date()) ? undefined : 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  })
}

export function roleLabel(roles: Schema['Roles']) {
  const result = []
  if (roles.admin) result.push('관리자')
  if (roles.leadTeamIds.length) result.push('조직장')
  if (roles.hrAll || roles.hrTeamIds.length) {
    const labels = { records: '인사', attendance: '근태', leave: '휴가' }
    const functions = roles.hrPermissions?.map((permission) => labels[permission]) ?? Object.values(labels)
    result.push((roles.hrAll ? '전사 ' : '지정 조직 ') + functions.join('·') + ' 담당')
  }
  return result.join(' · ') || '구성원'
}

/** A zone kept from before stays in the list even when this browser does not know it. */
export function ZoneSelect({ defaultValue, ...props }: { defaultValue: string } & FieldControl) {
  return (
    <Select id="mx-zone" name="timeZone" defaultValue={defaultValue} {...props}>
      {[...new Set([defaultValue, ...Intl.supportedValuesOf('timeZone')])].sort().map((key) => (
        <option key={key} value={key}>
          {key}
        </option>
      ))}
    </Select>
  )
}

export function SettingsFields({
  theme,
  onTheme,
  zone,
  field,
  error,
}: {
  theme: Theme
  onTheme: (theme: Theme) => void
  zone: string
  /** Error props for the time zone input, from useFieldErrors().field. */
  field?: FieldControl
  error?: ReactNode
}) {
  return (
    <>
      <fieldset className="mx-options">
        <legend>회사 테마</legend>
        <ThemePicker value={theme} onChange={onTheme} />
        <div data-theme={theme} className="mx-preview">
          {themes[theme].name}
        </div>
      </fieldset>
      <label htmlFor="mx-zone">
        시간대
        <ZoneSelect defaultValue={zone} {...field} />
        {error}
      </label>
    </>
  )
}

/** Copies a value shown beside it. `object` is the label with its particle: 이메일을, 전화번호를. */
export function CopyButton({ label, object, value }: { label: string; object: string; value: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`${object} 복사했어요.`)
    } catch {
      toast.error(`${object} 선택해 직접 복사해 주세요.`)
    }
  }
  return (
    <IconButton label={`${label} 복사`} onClick={copy}>
      <Copy size={16} />
    </IconButton>
  )
}

/** Changes the value shown beside it. The label says which value: 회사 이름 변경. */
export function EditButton({ label, className = '', ...props }: ComponentProps<typeof IconButton>) {
  return (
    <IconButton label={label} className={'mx-edit ' + className} {...props}>
      <Pencil size={16} aria-hidden />
    </IconButton>
  )
}

export function Header({
  title,
  badge,
  children,
}: {
  title: string
  badge?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="mx-header">
      {badge ? (
        <div className="mx-titled">
          <h1>{title}</h1>
          {badge}
        </div>
      ) : (
        <h1>{title}</h1>
      )}
      <div className="mx-inline">{children}</div>
    </header>
  )
}

export type Metric = Pick<ComponentProps<typeof IconTile>, 'icon' | 'tone'> & {
  label: string
  value: string
  note?: string
  onClick: () => void
}
export function Metrics({ items }: { items: Metric[] }) {
  return (
    <div className="mx-metrics">
      {items.map(({ label, value, note, icon, tone, onClick }) => (
        <button type="button" key={label} onClick={onClick}>
          <span className="mx-metric-icon">
            <IconTile icon={icon} tone={tone} />
            <ChevronRight size={16} aria-hidden />
          </span>
          <span>{label}</span>
          <strong>{value}</strong>
          {note && <small>{note}</small>}
        </button>
      ))}
    </div>
  )
}

// Controls fixed near the bottom edge. A toast always sits above them.
const fixedControls = [
  '.mg-management nav',
  '.msw-rail',
  '.msw-conversation footer',
  '.drive-float',
  '.drive-uploads',
  '.mg-modal :is(.mx-actions, .biz-actions, .mp-actions)',
].join()
export function Toasts() {
  const guard = useDiscardGuard()
  const ask = useEffectEvent(guard.request)
  useEffect(() => onAppLeave((leave) => ask(leave, true)), [])
  useEffect(watchForUpdate, [])
  useEffect(() => {
    let offered = false
    const look = async () => {
      const install = offered ? undefined : await findUpdate()
      if (!install || offered) return
      offered = true
      // The app closes to install, so whatever is being written is asked about first.
      const start = () =>
        ask(
          () =>
            void install().catch(() =>
              toast.error('업데이트하지 못했어요.', { action: { label: '다시 시도', onClick: start } }),
            ),
          hasUnsaved(),
          offer,
        )
      const offer = () =>
        toast.info('새 버전이 있어요.', { keep: true, action: { label: '업데이트', onClick: start } })
      offer()
    }
    void look()
    // The Windows app keeps running after its window closes, so one look at the start is not enough.
    const timer = window.setInterval(look, 86_400_000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <>
      <Toaster above={fixedControls} />
      {guard.dialog}
    </>
  )
}

/** Asks once before something that cannot be taken back. Stays open with the reason when it fails. */
export function ConfirmDialog({
  title,
  confirm,
  close,
  run,
  children,
}: {
  title: string
  confirm: string
  close: () => void
  run: () => Promise<void>
  children: ReactNode
}) {
  const action = useAction()
  return (
    <Modal title={title} width="narrow" open onOpenChange={() => !action.busy && close()}>
      {children}
      {alertFor(action.error)}
      <div className="mx-actions">
        <Button variant="secondary" disabled={action.busy} onClick={close}>
          취소
        </Button>
        <Button variant="danger" loading={action.busy} onClick={() => void action.run(run)}>
          {confirm}
        </Button>
      </div>
    </Modal>
  )
}
