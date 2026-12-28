import type { Schema } from '@mingle/contracts'
import { Inbox, type LucideIcon, ShieldAlert, Undo2 } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { ReactNode } from 'react'

type Item = Schema['MailItem']
type Change = Schema['MailChange']['action']

/** Mails move only where the server lets them: what I wrote never becomes a received mail or spam. */
export function destinations(items: Pick<Item, 'folder' | 'sent'>[]) {
  const actions: { action: Change; name: string; icon: LucideIcon }[] = []
  if (items.length && items.every((m) => m.folder === 'trash'))
    actions.push({ action: 'restore', name: '원래 메일함', icon: Undo2 })
  else if (items.length && !items.some((m) => m.sent)) {
    if (items.some((m) => m.folder !== 'inbox'))
      actions.push({ action: 'inbox', name: '받은 메일', icon: Inbox })
    if (items.some((m) => m.folder !== 'spam'))
      actions.push({ action: 'spam', name: '스팸', icon: ShieldAlert })
  }
  return actions
}
/** Opens the places to move to. `children` is the button that opens it. */
export function MoveMenu({
  items,
  move,
  children,
}: {
  items: Pick<Item, 'folder' | 'sent'>[]
  move: (action: Change) => void
  children: ReactNode
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild disabled={!destinations(items).length}>
        {children}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="msw-message-menu" sideOffset={4} collisionPadding={8} align="end">
          {destinations(items).map(({ action, name, icon: Icon }) => (
            <DropdownMenu.Item key={action} onSelect={() => move(action)}>
              <Icon size={16} aria-hidden />
              {name}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
