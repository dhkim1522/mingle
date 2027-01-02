import { Check, ChevronDown, ChevronUp } from 'lucide-react'
import { type ComponentProps, type KeyboardEvent, type ReactNode, useId } from 'react'

/** Several people, one person, or several people whose order counts. */
export type PickKind = 'many' | 'one' | 'order'

/** A field that stays folded: what is chosen on the left and an arrow at the right edge. */
export function PickField({
  label,
  value,
  placeholder,
  open,
  ...props
}: Omit<ComponentProps<'button'>, 'children' | 'value'> & {
  label: ReactNode
  value?: string
  placeholder: string
  open: boolean
}) {
  const id = useId()
  const Arrow = open ? ChevronUp : ChevronDown
  return (
    <div className="mg-pick-field">
      <span className="mg-pick-label" id={`${id}-label`}>
        {label}
      </span>
      <button
        type="button"
        className="mg-pick-open"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        {...props}
      >
        <span id={`${id}-value`} data-empty={value ? undefined : ''}>
          {value || placeholder}
        </span>
        <Arrow size={17} aria-hidden />
      </button>
    </div>
  )
}

/** The same field in a filter row: no label above it, so the name says what it filters. */
export function PickFilter({
  label,
  value,
  shown = value,
  className = '',
  ...props
}: Omit<ComponentProps<'button'>, 'children' | 'value'> & {
  label: string
  value: string
  /** Shown in place of the plain value, such as a status label. */
  shown?: ReactNode
}) {
  return (
    <button
      type="button"
      className={`mg-field mg-pick-compact ${className}`}
      aria-label={`${label}, ${value}`}
      {...props}
    >
      <span>{shown}</span>
      <ChevronDown size={16} aria-hidden />
    </button>
  )
}

const steps: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }
/** Choosing closes the list, so arrow keys only move and Enter chooses. Browsers choose while moving. */
function lookAround(event: KeyboardEvent<HTMLInputElement>) {
  const { currentTarget: here, key } = event
  if (event.nativeEvent.isComposing || !(key in steps || key === 'Enter')) return
  event.preventDefault()
  if (key === 'Enter') return here.click()
  const list = here.closest('.mg-pick-box') ?? here.closest('ul')
  const all = [...(list?.querySelectorAll<HTMLInputElement>('input[type="radio"]:enabled') ?? [])]
  all.at((all.indexOf(here) + steps[key]) % all.length)?.focus()
}

export function PickPerson({
  name,
  detail,
  tag,
  kind,
  step,
  checked,
  disabled,
  onPick,
}: {
  name: string
  detail?: string
  /** The team the person belongs to. */
  tag?: string
  kind: PickKind
  /** Place in the order, shown instead of the check mark. */
  step?: number
  checked: boolean
  disabled?: boolean
  onPick: (checked: boolean) => void
}) {
  return (
    <li>
      <label className="mg-pick-row">
        <input
          type={kind === 'one' ? 'radio' : 'checkbox'}
          aria-description={step ? `${step}번째` : undefined}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onPick(e.target.checked)}
          // Choosing the same person again changes nothing, but still ends the choice.
          onClick={() => kind === 'one' && checked && onPick(true)}
          onKeyDown={kind === 'one' ? lookAround : undefined}
        />
        <PersonName name={name} detail={detail} />
        {tag && <span className="mg-pick-tag">{tag}</span>}
        <span className="mg-pick-mark">
          {checked && (step ? <span className="mg-pick-step">{step}</span> : <Check size={18} aria-hidden />)}
        </span>
      </label>
    </li>
  )
}

export function PersonName({ name, detail }: { name: string; detail?: string }) {
  return (
    <span className="mg-check-name">
      <b>{name}</b>
      {detail && <span className="mg-pick-detail"> {detail}</span>}
    </span>
  )
}
