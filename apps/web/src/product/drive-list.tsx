import { Button, fileSize, IconButton, IconTile } from '@mingle/ui'
import { Ellipsis, type LucideIcon, Undo2 } from 'lucide-react'
import { Dialog, DropdownMenu } from 'radix-ui'
import { type ReactNode, useRef, useState } from 'react'
import type { Client } from './api'
import { dayText, type DriveItem, itemLook } from './drive-data'
import { useImage } from './photos'
import { useNarrow } from './workspace-room-menu'

export type ItemAction = { text: string; icon: LucideIcon; danger?: boolean; run: () => void }

/** The same commands in a menu on PC and in a bottom sheet on phones. */
export function ItemMenu({ item, actions }: { item: DriveItem; actions: ItemAction[] }) {
  const narrow = useNarrow()
  const [open, setOpen] = useState(false)
  const chosen = useRef<() => void>(undefined)
  if (!actions.length) return <span />
  const trigger = (
    <IconButton
      label={`${item.name} 메뉴`}
      className="drive-more"
      {...(narrow ? { 'aria-haspopup': 'dialog', onClick: () => setOpen(true) } : {})}
    >
      <Ellipsis size={19} aria-hidden />
    </IconButton>
  )
  // What opens next takes the focus after the menu has given it back.
  const after = () => {
    const run = chosen.current
    chosen.current = undefined
    if (run) queueMicrotask(run)
  }
  if (!narrow)
    return (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="msw-message-menu drive-menu"
            align="end"
            sideOffset={4}
            collisionPadding={8}
            onCloseAutoFocus={after}
          >
            {actions.map(({ text, icon: Icon, danger, run }) => (
              <DropdownMenu.Item
                key={text}
                className={danger ? 'msw-menu-danger' : undefined}
                onSelect={() => {
                  chosen.current = run
                }}
              >
                <Icon size={17} aria-hidden />
                {text}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    )
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger}
      <Dialog.Portal>
        <Dialog.Overlay className="mg-overlay" />
        <Dialog.Content
          className="msw-room-sheet drive-sheet"
          aria-describedby={undefined}
          onCloseAutoFocus={after}
        >
          <Dialog.Title className="msw-sr">{item.name}</Dialog.Title>
          {actions.map(({ text, icon: Icon, danger, run }) => (
            <Button
              key={text}
              variant="ghost"
              className={danger ? 'msw-room-menu-leave' : undefined}
              onClick={() => {
                chosen.current = run
                setOpen(false)
              }}
            >
              <Icon size={18} aria-hidden />
              {text}
            </Button>
          ))}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

type ListProps = {
  client: Client
  items: DriveItem[]
  timeZone: string
  /** The column that differs by screen: where it is, who uploaded it. */
  middle?: { title: string; of: (item: DriveItem) => string }
  open: (item: DriveItem) => void
  actions: (item: DriveItem) => ItemAction[]
  /** Set in the trash, where the only thing to do is to bring an item back. */
  restore?: (item: DriveItem) => void
}
export function DriveList({ items, timeZone, middle, open, actions, restore }: ListProps) {
  return (
    <div className="drive-table" data-middle={!!middle}>
      <div className="drive-row drive-head" aria-hidden>
        <span>이름</span>
        {middle && <span>{middle.title}</span>}
        <span>{restore ? '삭제' : '수정'}</span>
        <span className="drive-size">크기</span>
      </div>
      <ul>
        {items.map((item) => {
          const day = dayText(item.trashedAt ?? item.updatedAt, timeZone)
          const between = middle?.of(item)
          const name = (
            <>
              <IconTile {...itemLook(item)} />
              <span className="drive-name">
                <b>{item.name}</b>
                <small>{[between, day].filter(Boolean).join(' · ')}</small>
              </span>
            </>
          )
          return (
            <li key={item.id} className="drive-row">
              {restore ? (
                <span className="drive-open">{name}</span>
              ) : (
                <Button
                  variant="ghost"
                  className="drive-open"
                  title={item.kind === 'file' ? '내려받기' : undefined}
                  onClick={() => open(item)}
                >
                  {name}
                </Button>
              )}
              {middle && <span className="drive-cell">{between}</span>}
              <span className="drive-cell">{day}</span>
              <span className="drive-cell drive-size">
                {item.sizeBytes === null ? '—' : fileSize(item.sizeBytes)}
              </span>
              {restore ? (
                <IconButton label={`${item.name} 복원`} className="drive-more" onClick={() => restore(item)}>
                  <Undo2 size={18} aria-hidden />
                </IconButton>
              ) : (
                <ItemMenu item={item} actions={actions(item)} />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Picture({ client, item }: { client: Client; item: DriveItem }) {
  const src = useImage(client, item.hasPreview ? `/drive/files/${item.id}/preview` : undefined)
  const { icon: Icon, tone } = itemLook(item)
  return (
    <span className="drive-picture mg-tile" data-tone={tone} aria-hidden>
      {src ? <img src={src} alt="" /> : <Icon size={34} />}
    </span>
  )
}
export function DriveCards({ client, items, timeZone, middle, open, actions }: ListProps) {
  const card = (item: DriveItem, picture: ReactNode, small?: string) => (
    <li key={item.id} className="drive-card" data-kind={item.kind}>
      <Button
        variant="ghost"
        className="drive-open"
        title={item.kind === 'file' ? '내려받기' : undefined}
        onClick={() => open(item)}
      >
        {picture}
        <span className="drive-name">
          <b>{item.name}</b>
          {small && <small>{small}</small>}
        </span>
      </Button>
      <ItemMenu item={item} actions={actions(item)} />
    </li>
  )
  const folders = items.filter((item) => item.kind === 'folder')
  const files = items.filter((item) => item.kind === 'file')
  return (
    <div className="drive-cards">
      {folders.length > 0 && (
        <ul>{folders.map((item) => card(item, <IconTile {...itemLook(item)} />, middle?.of(item)))}</ul>
      )}
      {files.length > 0 && (
        <ul>
          {files.map((item) =>
            card(
              item,
              <Picture client={client} item={item} />,
              `${dayText(item.updatedAt, timeZone)} · ${fileSize(item.sizeBytes ?? 0)}`,
            ),
          )}
        </ul>
      )}
    </div>
  )
}
