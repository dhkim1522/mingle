import { ChevronDown, ChevronUp } from 'lucide-react'
import { type ComponentProps, type ReactNode, useId } from 'react'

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

export function PickPerson({
  name,
  detail,
  tag,
  depth = 0,
  kind,
  step,
  checked,
  disabled,
  onPick,
}: {
  name: string
  detail?: string
  /** Where the person belongs, for lists that are not grouped. */
  tag?: string
  depth?: number
  kind: PickKind
  /** Place in the order, shown instead of the check mark. */
  step?: number
  checked: boolean
  disabled?: boolean
  onPick: (checked: boolean) => void
}) {
  return (
    <li>
      <div className="mg-check-row" style={indent(depth)}>
        <label className="mg-check mg-check-item">
          <PersonName name={name} detail={detail} />
          {tag && <span className="mg-pick-tag">{tag}</span>}
          <span className="mg-pick-mark" data-kind={kind} data-step={step}>
            {/* Without a shared name, arrow keys cannot choose a person while only looking around. */}
            <input
              type={kind === 'one' ? 'radio' : 'checkbox'}
              aria-description={step ? `${step}번째` : undefined}
              checked={checked}
              disabled={disabled}
              onChange={(e) => onPick(e.target.checked)}
              // Choosing the same person again changes nothing, but still ends the choice.
              onClick={() => kind === 'one' && checked && onPick(true)}
            />
          </span>
        </label>
      </div>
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

/** A team or division that opens to show its people. */
export function PickGroup({
  name,
  count,
  depth = 0,
  open,
  onToggle,
  children,
}: {
  name: string
  count: number
  depth?: number
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <li>
      <button
        type="button"
        className="mg-check-row mg-pick-group"
        style={indent(depth)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
      >
        <ChevronDown size={17} aria-hidden />
        <span className="mg-check mg-check-item">
          <span className="mg-check-name">{name}</span>
          <span className="mg-pick-detail"> {count}명</span>
        </span>
      </button>
      {open && <ul id={id}>{children}</ul>}
    </li>
  )
}

const indent = (depth: number) => (depth ? { paddingInlineStart: Math.min(depth, 3) * 22 } : undefined)
