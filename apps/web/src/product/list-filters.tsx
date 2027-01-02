import { Badge, Button, IconButton, Modal, PickFilter } from '@mingle/ui'
import { Check, ListFilter as FilterIcon, X } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { type ComponentProps, Fragment, type ReactElement, type ReactNode, useState } from 'react'
import { StatusBadge, useNarrow } from './controls'
import type { StatusName } from './status-tones'
import './list-filters.css'

type Option<T extends string = string> = { value: T; name: string; status?: StatusName }
/** One condition of a list. Made by `optionFilter`, or by hand around another list such as PeopleMenu. */
export type Filter = {
  label: string
  /** A shorter name for the window on a phone, whose title already says 필터. */
  title?: string
  /** What is chosen now, by name. */
  name: string
  status?: StatusName
  /** False while the list shows what it shows at first. */
  on: boolean
  clear: () => void
  /** The list of choices, opened by the given button. */
  menu: (trigger: ReactElement) => ReactNode
  /** Statuses are few, so the window on a phone shows them all at once. */
  statuses?: { chosen: string; options: Option[]; choose: (value: string) => void }
}

const Mark = ({ status, children: chosen }: { status?: StatusName; children: ReactNode }) =>
  status ? <StatusBadge name={status}>{chosen}</StatusBadge> : <Badge>{chosen}</Badge>
const Name = ({ name, status }: { name: string; status?: StatusName }) =>
  status ? <Mark status={status}>{name}</Mark> : name

/** A condition with a fixed list. The first option is what the list shows at first, unless `base` says otherwise. */
export function optionFilter<T extends string>({
  label,
  title,
  value,
  options,
  base = options[0].value,
  onChange,
}: {
  label: string
  title?: string
  value: T
  options: Option<T>[]
  base?: T
  onChange: (value: T) => void
}): Filter {
  const chosen = options.find((option) => option.value === value) ?? options[0]
  const choose = (next: string) => onChange(next as T)
  return {
    label,
    title,
    name: chosen.name,
    status: chosen.status,
    on: value !== base,
    clear: () => onChange(base),
    statuses: options.some((option) => option.status) ? { chosen: value, options, choose } : undefined,
    menu: (trigger) => (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="list-filter-menu"
            aria-label={label}
            align="end"
            sideOffset={4}
            collisionPadding={8}
          >
            <DropdownMenu.RadioGroup value={value} onValueChange={choose}>
              {options.map((option) => (
                <DropdownMenu.RadioItem key={option.value} value={option.value}>
                  <Name {...option} />
                  {option.value === value && <Check size={16} aria-hidden />}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    ),
  }
}

const Field = ({
  filter,
  ...props
}: { filter: Filter } & Omit<ComponentProps<'button'>, 'value' | 'children'>) => (
  <PickFilter
    className="list-filter"
    label={filter.label}
    value={filter.name}
    shown={<Name name={filter.name} status={filter.status} />}
    {...props}
  />
)

/** The conditions of a list: a field each, or one icon on a phone. `FilterChips` shows there what is chosen. */
export function ListFilters({ filters }: { filters: Filter[] }) {
  const narrow = useNarrow()
  const [open, setOpen] = useState(false)
  if (!narrow)
    return filters.map((filter) => (
      <Fragment key={filter.label}>{filter.menu(<Field filter={filter} />)}</Fragment>
    ))
  const icon = (
    <IconButton
      label="필터"
      className="list-filter-icon"
      data-on={filters.some((filter) => filter.on) || undefined}
      onClick={filters.length > 1 ? () => setOpen(true) : undefined}
    >
      <FilterIcon size={19} aria-hidden />
    </IconButton>
  )
  if (filters.length === 1) return filters[0].menu(icon)
  return (
    <>
      {icon}
      <Modal title="필터" width="narrow" open={open} onOpenChange={setOpen}>
        <div className="list-filter-window">
          {filters.map((filter) => (
            <fieldset key={filter.label}>
              <legend>{filter.title ?? filter.label}</legend>
              {filter.statuses ? (
                <div className="list-filter-chips">
                  {filter.statuses.options
                    .filter((option) => option.status)
                    .map(({ value, name, status }) => {
                      const chosen = filter.statuses?.chosen === value
                      return (
                        <Button
                          key={value}
                          variant="ghost"
                          aria-pressed={chosen}
                          onClick={() => (chosen ? filter.clear() : filter.statuses?.choose(value))}
                        >
                          <Name name={name} status={status} />
                        </Button>
                      )
                    })}
                </div>
              ) : (
                filter.menu(<Field filter={filter} />)
              )}
            </fieldset>
          ))}
        </div>
      </Modal>
    </>
  )
}

/** On a phone, what the icon hides: the chosen conditions above the list, each pressed to take it back. */
export function FilterChips({ filters }: { filters: Filter[] }) {
  const narrow = useNarrow()
  const chosen = filters.filter((filter) => filter.on)
  if (!narrow || !chosen.length) return null
  return (
    <div className="list-filter-chips">
      {chosen.map(({ label, name, status, clear }) => (
        <Button key={label} variant="ghost" size="sm" aria-label={`${name} 필터 해제`} onClick={clear}>
          <Mark status={status}>
            {name}
            <X size={15} aria-hidden />
          </Mark>
        </Button>
      ))}
    </div>
  )
}
