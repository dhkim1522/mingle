import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  useId,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { Dialog, Switch as RadixSwitch, Tooltip as Tip } from 'radix-ui'
import {
  X,
  ArrowLeft,
  Check,
  Search,
  CircleCheck,
  Info,
  TriangleAlert,
  FolderOpen,
  type LucideIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { themeKeys, themes, type Theme } from '@mingle/themes'
type Btn = ComponentProps<'button'>
type Slot = { children: ReactNode }
type Tone = 'neutral' | 'accent' | 'danger' | 'success' | 'warning' | 'blue' | 'rose'
export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  disabled,
  children,
  className = '',
  type = 'button',
  ...props
}: Btn & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}) {
  return (
    <button
      type={type}
      {...props}
      className={'mg-btn ' + className}
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {children}
    </button>
  )
}
// Focus also returns to a button by itself, after a menu or window closes. Only someone moving through the page
// with Tab needs the name shown then.
let tabbing = false
if (typeof window !== 'undefined') {
  const note = (event: Event) => {
    tabbing = event instanceof KeyboardEvent && event.key === 'Tab'
  }
  window.addEventListener('keydown', note, true)
  window.addEventListener('pointerdown', note, true)
}
export function Tooltip({ label, children }: { label: string } & Slot) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    // Gone before anything else hears Escape, so the same press also closes the window below.
    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape') flushSync(() => setOpen(false))
    }
    window.addEventListener('keydown', leave, true)
    return () => window.removeEventListener('keydown', leave, true)
  }, [open])
  return (
    <Tip.Provider delayDuration={350} disableHoverableContent>
      <Tip.Root open={open} onOpenChange={setOpen}>
        <Tip.Trigger asChild onFocus={(event) => !tabbing && event.preventDefault()}>
          {children}
        </Tip.Trigger>
        <Tip.Portal>
          <Tip.Content className="mg-tip" sideOffset={6}>
            {label}
          </Tip.Content>
        </Tip.Portal>
      </Tip.Root>
    </Tip.Provider>
  )
}
export function IconButton({ label, className = '', ...props }: Btn & { label: string }) {
  return (
    <Tooltip label={label}>
      <button type="button" aria-label={label} className={'mg-icon ' + className} {...props} />
    </Tooltip>
  )
}
type TileTone = 'lilac' | 'mint' | 'peach' | 'blue' | 'rose' | 'gray'
export function IconTile({
  icon: Icon,
  tone = 'lilac',
  size,
}: {
  icon: LucideIcon
  tone?: TileTone
  size?: 'section' | 'default'
}) {
  return (
    <span className="mg-tile" aria-hidden data-tone={tone} data-size={size}>
      <Icon size={size === 'section' ? 17 : 19} />
    </span>
  )
}
export function Steps({ items, current }: { items: readonly string[]; current: number }) {
  return (
    <ol className="mg-steps" aria-label="진행 단계">
      {items.map((item, index) => (
        <li
          key={item}
          aria-current={index === current ? 'step' : undefined}
          data-complete={index < current || undefined}
        >
          <span aria-hidden>{index < current ? <Check size={13} /> : index + 1}</span>
          {item}
        </li>
      ))}
    </ol>
  )
}
export function Avatar({
  name,
  size = 36,
  tone = 'lilac',
  src,
  onDuty = false,
}: {
  name: string
  size?: number
  tone?: 'lilac' | 'mint' | 'peach' | 'blue' | 'rose'
  src?: string
  /** 근무 중이면 오른쪽 아래에 초록 점을 붙인다. 대화와 프로필에서만 넘긴다. */
  onDuty?: boolean
}) {
  return (
    <span
      role="img"
      aria-label={onDuty ? `${name} · 근무 중` : name}
      data-tone={tone}
      className="mg-avatar"
      style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.34)) }}
    >
      {src ? <img src={src} alt="" /> : Array.from(name).slice(-2).join('')}
      {onDuty && <i data-size={size < 32 ? 'small' : undefined} />}
    </span>
  )
}
export function Badge({ tone = 'accent', children }: Slot & { tone?: Tone }) {
  return (
    <span className="mg-badge" data-tone={tone}>
      {children}
    </span>
  )
}
const dateHints: Record<string, string | undefined> = {
  date: '날짜 선택',
  'datetime-local': '날짜·시간 선택',
}
export function Input({ className = '', ...p }: ComponentProps<'input'>) {
  const field = { className: 'mg-field ' + className, ...p }
  const hint = dateHints[p.type ?? '']
  return hint ? <DateInput hint={hint} {...field} /> : <input {...field} />
}
/** Browsers ignore `placeholder` on date fields, so ui.css draws `data-placeholder` until one is being edited. */
function DateInput({ hint, ref, ...p }: ComponentProps<'input'> & { hint: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [empty, setEmpty] = useState(false)
  useImperativeHandle(ref, () => input.current as HTMLInputElement, [])
  // A half-typed date also has an empty value, but badInput tells it apart.
  const check = useCallback(() => {
    if (input.current) setEmpty(!input.current.value && !input.current.validity.badInput)
  }, [])
  // Any render may bring a new value; before paint, so the browser's own format never flashes.
  useLayoutEffect(check)
  useEffect(() => {
    const field = input.current
    if (!field) return
    // The form restores its values only after the event has finished.
    const reset = (event: Event) => {
      if (event.target === field.form) setTimeout(check)
    }
    // Native events also cover autofill. Listening on the document lets onChange take the new value first;
    // a render before that would put the old one back.
    const typed = (event: Event) => {
      if (event.target === field) check()
    }
    document.addEventListener('input', typed)
    // Half-typed dates fire no input event, so look again on leaving.
    field.addEventListener('blur', check)
    document.addEventListener('reset', reset, true)
    return () => {
      document.removeEventListener('input', typed)
      field.removeEventListener('blur', check)
      document.removeEventListener('reset', reset, true)
    }
  }, [check])
  // Without a limit the year takes six digits.
  const max = p.type === 'date' ? '9999-12-31' : '9999-12-31T23:59'
  return <input max={max} {...p} ref={input} data-placeholder={empty ? hint : undefined} />
}
export function Textarea({ className = '', ...p }: ComponentProps<'textarea'>) {
  return <textarea className={'mg-field ' + className} {...p} />
}
/**
 * A browser quietly selects the first option when the saved value is not listed, or not listed yet.
 * Saving would then replace the value nobody touched, so the saved value is reapplied when a late list
 * arrives, and the control stays empty while the value is missing.
 */
export function Select({
  className = '',
  compact = false,
  ref,
  onChange,
  ...p
}: ComponentProps<'select'> & { compact?: boolean }) {
  const own = useRef<HTMLSelectElement>(null)
  const initial = useRef(p.defaultValue)
  const touched = useRef(false)
  useImperativeHandle(ref, () => own.current as HTMLSelectElement)
  useLayoutEffect(() => {
    const node = own.current
    const saved = p.value ?? (touched.current ? undefined : initial.current)
    if (!node || node.multiple || saved === undefined || node.value === String(saved)) return
    if ([...node.options].some((option) => option.value === String(saved))) node.value = String(saved)
    else if (node.value) node.selectedIndex = -1
  })
  return (
    <select
      ref={own}
      className={'mg-field ' + className}
      data-compact={compact || undefined}
      onChange={(event) => {
        touched.current = true
        onChange?.(event)
      }}
      {...p}
    />
  )
}
/** A collapsible field: the name on the left and an arrow at the right edge. */
export function Disclosure({
  label,
  className = '',
  children,
  ...p
}: ComponentProps<'details'> & { label: ReactNode }) {
  return (
    <details className={`mg-disclosure ${className}`} {...p}>
      <summary>
        <span>{label}</span>
        <ChevronDown size={16} aria-hidden />
      </summary>
      {children}
    </details>
  )
}
// One line under an invalid control. Point the control's aria-describedby at the same id.
/**
 * The reason under a field. The field points at it with aria-describedby, so it is read as the
 * field's description. It is hidden from the tree so that, placed inside a <label>, it does not
 * also become part of the field's name (and get read twice).
 */
export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null
  return (
    <small id={id} className="mg-field-error" aria-hidden="true">
      {children}
    </small>
  )
}
export function Checkbox({ label, ...p }: Omit<ComponentProps<'input'>, 'type'> & { label: string }) {
  return (
    <label className="mg-check">
      <input type="checkbox" {...p} />
      {label}
    </label>
  )
}
export function Radio({ label, ...p }: Omit<ComponentProps<'input'>, 'type'> & { label: string }) {
  return (
    <label className="mg-check">
      <input type="radio" {...p} />
      {label}
    </label>
  )
}
export function Switch({
  label,
  ...p
}: {
  label: string
  checked: boolean
  onCheckedChange: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <RadixSwitch.Root {...p} aria-label={label} className="mg-switch">
      <RadixSwitch.Thumb />
    </RadixSwitch.Root>
  )
}
/** A value on a line. The label is for screen readers, so show what changes beside it. */
export function Slider({
  label,
  className = '',
  style,
  ...p
}: Omit<ComponentProps<'input'>, 'type' | 'value'> & { label: string; value: number }) {
  const min = Number(p.min ?? 0)
  const filled = ((p.value - min) / (Number(p.max ?? 100) - min)) * 100
  return (
    <input
      {...p}
      type="range"
      aria-label={label}
      className={'mg-slider ' + className}
      style={{ ...style, '--filled': filled + '%' } as CSSProperties}
    />
  )
}
type OverlayProps = Slot & {
  open: boolean
  onOpenChange: (next: boolean) => void
  onAfterClose?: () => void
  title: string
  description?: string
  width?: 'default' | 'narrow' | 'account'
  steps?: ReactNode
  illustration?: ReactNode
  /** Returns to the previous step inside the same dialog. */
  back?: { label: string; onClick: () => void }
  /** One button beside the close button. */
  action?: ReactNode
}
function Overlay({
  open,
  onOpenChange,
  onAfterClose,
  title,
  description,
  children,
  side,
  width = 'default',
  steps,
  illustration,
  back,
  action,
}: OverlayProps & { side: boolean }) {
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="mg-overlay" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
            // A window for choosing people starts at the search. On a touch screen the keyboard would cover it.
            const search = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
              '.mg-pick-inline input',
            )
            if (search && !matchMedia('(pointer: coarse)').matches) {
              e.preventDefault()
              search.focus()
            } else if (opener.current === document.body) {
              // Opened by the page, as from a notification, or by a press that Safari gives no focus. Nobody chose
              // the close button, so the window itself takes the focus and the first Tab goes to what it holds.
              e.preventDefault()
              ;(e.currentTarget as HTMLElement).focus()
            }
          }}
          onCloseAutoFocus={(e) => {
            if (opener.current?.isConnected) {
              e.preventDefault()
              opener.current.focus()
            }
            onAfterClose?.()
          }}
          onInteractOutside={(e) => {
            // Reading or closing a toast must not close the dialog below it. Its button may already have removed it.
            if (e.target instanceof Element && e.target.closest('.mg-toast')) e.preventDefault()
            // The first press outside an open list closes only the list.
            if (document.querySelector('.mg-pick-menu[data-state="open"]')) e.preventDefault()
          }}
          data-width={width}
          className={side ? 'mg-modal mg-drawer' : 'mg-modal'}
          {...(!description ? { 'aria-describedby': undefined } : {})}
        >
          <div className="mg-modal-title">
            {back && (
              <button
                type="button"
                aria-label={back.label}
                className="mg-icon mg-modal-back"
                onClick={back.onClick}
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <div className="mg-modal-heading">
              <Dialog.Title>{title}</Dialog.Title>
              {steps}
            </div>
            {illustration && (
              <div className="mg-modal-art" aria-hidden>
                {illustration}
              </div>
            )}
            <Dialog.Close aria-label="닫기" className="mg-icon">
              <X size={20} />
            </Dialog.Close>
            {/* Follows the close button so that opening the dialog never focuses it. */}
            {action && <div className="mg-modal-action">{action}</div>}
          </div>
          {description && <Dialog.Description>{description}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export const Modal = (p: OverlayProps) => <Overlay {...p} side={false} />
export const Drawer = (p: OverlayProps) => <Overlay {...p} side />
export function SearchField({
  label,
  clear,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & {
  label: string
  /** Shows our own clear button inside the field while it has text. */
  clear?: () => void
}) {
  return (
    <div className="mg-search" data-clear={clear && !!props.value}>
      <Search size={17} aria-hidden />
      <Input type="search" aria-label={label} placeholder={label} {...props} />
      {clear && !!props.value && (
        <IconButton label="검색 지우기" onClick={clear}>
          <X size={19} />
        </IconButton>
      )}
    </div>
  )
}
export function Notice({ tone = 'accent', icon, children }: Slot & { tone?: Tone; icon?: LucideIcon }) {
  const StatusIcon =
    icon ??
    (tone === 'success' ? CircleCheck : tone === 'danger' || tone === 'warning' ? TriangleAlert : Info)
  return (
    <div className="mg-notice" role={tone === 'danger' ? 'alert' : 'status'} data-tone={tone}>
      <StatusIcon size={18} aria-hidden />
      {children}
    </div>
  )
}
/** Who last updated a record and who created it. Goes last in a detail, above its buttons. */
export function UpdateInfo({
  creator,
  updated,
  timeZone,
}: {
  creator: string
  updated?: { by: string; at: string }
  timeZone?: string
}) {
  return (
    <div className="mg-update-info">
      {updated && (
        <p>
          최근 업데이트: {updated.by} (
          {new Date(updated.at).toLocaleString('ko-KR', {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
            timeZone,
          })}
          )
        </p>
      )}
      <p>생성자: {creator}</p>
    </div>
  )
}
export function EmptyState({
  icon: Icon = FolderOpen,
  title,
  description,
  children,
}: {
  title: string
  description?: string
  icon?: LucideIcon
  children?: ReactNode
}) {
  return (
    <div className="mg-empty">
      <IconTile icon={Icon} />
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {children}
    </div>
  )
}
export function Skeleton({ width = '100%', height = 18 }: { width?: string | number; height?: number }) {
  return <div className="mg-skeleton" role="status" aria-label="불러오는 중" style={{ width, height }} />
}
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (key: Theme) => void }) {
  return (
    <fieldset className="mg-themes" aria-label="강조 색상">
      {themeKeys.map((k) => (
        <button
          type="button"
          key={k}
          title={themes[k].name}
          aria-label={themes[k].name}
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          style={{ color: themes[k].accent }}
        >
          <span>{value === k && <Check size={18} aria-hidden />}</span>
        </button>
      ))}
    </fieldset>
  )
}
/** How many there are, as written on tabs and menus. */
export const countText = (count: number) => (count > 99 ? '99+' : String(count))

export function Tabs({
  label,
  items,
  active,
  icons,
  counts,
  onChange,
}: {
  label: string
  items: readonly string[]
  active: string
  /** Icons by item, for tabs that name a device or a view. */
  icons?: Record<string, LucideIcon>
  /** How many an item holds, written after its name. Nothing for none. */
  counts?: Record<string, number>
  onChange: (item: string) => void
}) {
  return (
    <fieldset className="mg-tabs" aria-label={label}>
      {items.map((t) => {
        const Icon = icons?.[t]
        const count = counts?.[t]
        return (
          <button type="button" key={t} aria-pressed={t === active} onClick={() => onChange(t)}>
            {Icon && <Icon aria-hidden />}
            {t}
            {!!count && ` ${countText(count)}`}
          </button>
        )
      })}
    </fieldset>
  )
}
/** One choice out of a few, side by side and filling the width of the form. */
export function ChoiceTabs<T extends string>({
  label,
  items,
  value,
  long,
  onChange,
  error,
  ...first
}: Omit<ComponentProps<'button'>, 'onChange' | 'value'> & {
  label: string
  items: readonly (readonly [T, string])[]
  value?: T
  /** Long names sit two to a row, or one where two do not fit. */
  long?: boolean
  onChange: (value: T) => void
  /** The reason under it. The remaining props mark the first choice as the field to fix. */
  error?: ReactNode
}) {
  const id = useId()
  return (
    <div className="mg-pick-field">
      <span className="mg-pick-label" id={id}>
        {label}
      </span>
      <fieldset
        className="mg-tabs mg-choice-tabs"
        aria-labelledby={id}
        style={{
          gridTemplateColumns: long
            ? 'repeat(auto-fit, minmax(max(9em, 40%), 1fr))'
            : `repeat(${items.length}, minmax(0, 1fr))`,
        }}
      >
        {items.map(([key, name], index) => (
          <button
            {...(index ? undefined : first)}
            type="button"
            key={key}
            aria-pressed={key === value}
            onClick={() => onChange(key)}
          >
            {name}
          </button>
        ))}
      </fieldset>
      {error}
    </div>
  )
}
export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string
  columns: string[]
  rows: ReactNode[][]
}) {
  return (
    <div className="mg-table">
      <table aria-label={caption}>
        <thead>
          <tr>
            {columns.map((t) => (
              <th scope="col" key={t}>
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: This read-only table keeps no row state.
            <tr key={i}>
              {row.map((v, j) => (
                <td key={columns[j]}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Pagination({
  page,
  total,
  onChange,
}: {
  page: number
  total: number
  onChange: (page: number) => void
}) {
  return (
    <div className="mg-pages">
      <IconButton label="이전 페이지" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft size={17} />
      </IconButton>
      <span aria-live="polite">
        {page} / {total}
      </span>
      <IconButton label="다음 페이지" disabled={page >= total} onClick={() => onChange(page + 1)}>
        <ChevronRight size={17} />
      </IconButton>
    </div>
  )
}
export function AppShell({ nav, sidebar, children }: Slot & { nav: ReactNode; sidebar?: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="mg-shell">
      <nav>{nav}</nav>
      {sidebar && (
        <>
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            목록 {expanded ? '닫기' : '보기'}
          </Button>
          <aside data-expanded={expanded}>{sidebar}</aside>
        </>
      )}
      <div>{children}</div>
    </div>
  )
}
