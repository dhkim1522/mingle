import { ChevronDown, type LucideIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { IconButton } from './primitives'

export type CheckListItem = {
  id: string
  label: string
  checked: boolean | 'mixed'
  disabled?: boolean
  children?: readonly CheckListItem[]
  expandLabel?: string
  description?: string
} & ({ icon: LucideIcon; dot?: never } | { dot: 'peach' | 'blue' | 'mint'; icon?: never })

type Selection = {
  disabled?: boolean
  /** Id of the reason the selection was rejected. Every box announces it and unchecked ones turn invalid. */
  errorId?: string
  onChange: (id: string, checked: boolean) => void
}

function CheckRow({
  item,
  depth,
  tree,
  disabled,
  errorId,
  onChange,
}: Selection & {
  item: CheckListItem
  depth: number
  tree: boolean
}) {
  const [expanded, setExpanded] = useState(true)
  const groupId = useId()
  const branch = Boolean(item.children?.length)
  const Icon = item.icon
  return (
    <li>
      <div
        className={tree ? 'mg-check-row' : undefined}
        style={depth ? { paddingInlineStart: Math.min(depth, 3) * 22 } : undefined}
      >
        {branch && (
          <IconButton
            className="mg-check-expand"
            label={item.expandLabel ?? item.label + ' 하위 항목'}
            aria-expanded={expanded}
            aria-controls={groupId}
            onClick={() => setExpanded((v) => !v)}
          >
            <ChevronDown size={17} aria-hidden />
          </IconButton>
        )}
        <label className="mg-check mg-check-item">
          {Icon ? (
            <Icon size={17} aria-hidden />
          ) : (
            <span className="mg-check-dot" data-tone={item.dot} aria-hidden />
          )}
          <span className="mg-check-name">{item.label}</span>
          <input
            type="checkbox"
            aria-description={item.description}
            aria-describedby={errorId}
            aria-invalid={(errorId && item.checked === false) || undefined}
            ref={(node) => {
              if (node) node.indeterminate = item.checked === 'mixed'
            }}
            checked={item.checked === true}
            disabled={disabled || item.disabled}
            onChange={(e) => onChange(item.id, e.target.checked)}
          />
        </label>
      </div>
      {branch && (
        <ul id={groupId} hidden={!expanded}>
          {item.children?.map((child) => (
            <CheckRow
              key={child.id}
              item={child}
              tree
              depth={depth + 1}
              disabled={disabled}
              errorId={errorId}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

// Only disclosure is local. Callers own selection, eligibility and how parent changes propagate.
export function CheckList({
  items,
  disabled,
  errorId,
  onChange,
}: Selection & { items: readonly CheckListItem[] }) {
  const tree = items.some((item) => item.children?.length)
  return (
    <ul className="mg-check-list">
      {items.map((item) => (
        <CheckRow
          key={item.id}
          item={item}
          tree={tree}
          depth={0}
          disabled={disabled}
          errorId={errorId}
          onChange={onChange}
        />
      ))}
    </ul>
  )
}
