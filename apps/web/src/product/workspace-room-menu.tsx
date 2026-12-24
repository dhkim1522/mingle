import { Button, IconTile, Input, Modal } from '@mingle/ui'
import { AtSign, Bell, BellOff, Check, EyeOff, Hash, LogOut, Pencil, Pin, PinOff } from 'lucide-react'
import { ContextMenu, Dialog } from 'radix-ui'
import { type ReactElement, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, useAction, useCommand } from './controls'
import { useFieldErrors } from './field-errors'
import type { Room } from './workspace-data'
import './workspace-room-menu.css'

type Alerts = Room['alerts']
export type RoomDialog = 'sheet' | 'leave' | 'rename'

const NARROW = '(max-width:700px)'
const LONG_PRESS = 500

const alertChoices: [Alerts, string, typeof Bell][] = [
  ['all', '모든 메시지', Bell],
  ['mentions', '멘션된 메시지만', AtSign],
  ['off', '알림 끄기', BellOff],
]
// A direct room has no mentions, so it offers only all messages or none.
const choicesFor = (room: Room) =>
  alertChoices.filter(([value]) => room.kind === 'group' || value !== 'mentions')

// The chat list asks once for every row whether phones' long press applies.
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

type Save = (room: Room, pinned: boolean, alerts: Alerts) => void

// Each click is a new request, so choosing a value again after another device
// changed it is not mistaken for a retry of the earlier click.
export function useRoomPreferences(client: Client, changed: () => void, report: (message: string) => void) {
  const busy = useRef(false)
  return async (room: Room, pinned: boolean, alerts: Alerts) => {
    if (busy.current) return
    busy.current = true
    const path = `/rooms/${room.id}/preferences`
    try {
      await client.request<Room>(path, { method: 'PUT', body: { pinned, alerts }, key: crypto.randomUUID() })
      changed()
    } catch (error) {
      report(error instanceof ApiError ? error.message : '설정을 저장하지 못했어요. 다시 시도해 주세요.')
    } finally {
      busy.current = false
    }
  }
}

// Hiding a direct room or bringing it back. Each click is a new request, like
// the preferences above. Returns whether the server took it.
export function useRoomHidden(client: Client, changed: () => void, report: (message: string) => void) {
  return async (room: Room, hidden: boolean) => {
    try {
      await client.request(`/rooms/${room.id}/hidden`, {
        method: 'PUT',
        body: { hidden },
        key: crypto.randomUUID(),
      })
      changed()
      return true
    } catch (error) {
      report(error instanceof ApiError ? error.message : '대화를 숨기지 못했어요. 다시 시도해 주세요.')
      return false
    }
  }
}

export type RoomMenuProps = {
  room: Room
  narrow: boolean
  save: Save
  open: (room: Room, dialog: RoomDialog) => void
  // A direct room is hidden at once, without a dialog; the list offers 되돌리기.
  hide: (room: Room) => void
  children: ReactElement
}

// PC opens this with a right click, Shift+F10 or the menu key; phones open the
// same items in a bottom sheet with a long press. Pinning and alerts only
// affect the caller. The sheet and dialogs belong to the list, so they stay
// open when the row moves or leaves the filtered list.
export function RoomMenu({ room, narrow, save, open, hide, children }: RoomMenuProps) {
  const timer = useRef<number>(undefined)
  const start = useRef<{ x: number; y: number }>(undefined)
  const pressed = useRef(false)
  const keyed = useRef(false)
  const group = room.kind === 'group'
  const show = (dialog: RoomDialog) => open(room, dialog)

  function cancelPress() {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }
  // A dialog opened from the menu waits for the menu to return focus first.
  const later = (next: RoomDialog) => () => queueMicrotask(() => show(next))

  const trigger = (
    <ContextMenu.Trigger
      asChild
      disabled={narrow}
      onKeyDown={(e) => {
        // Browsers place and repeat the keyboard context menu differently. Open
        // it once under the room instead, and ignore the browser's own event.
        if (narrow || !(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return
        e.preventDefault()
        // The browser's own event follows on key down or key up depending on the system.
        keyed.current = true
        window.setTimeout(() => {
          keyed.current = false
        }, 500)
        const box = e.currentTarget.getBoundingClientRect()
        e.currentTarget.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: box.left + 24,
            clientY: box.bottom - 8,
          }),
        )
      }}
      onContextMenu={(e) => {
        if (!narrow) {
          if (e.nativeEvent.isTrusted && keyed.current) e.preventDefault()
          return
        }
        e.preventDefault()
        show('sheet')
      }}
      onPointerDown={(e) => {
        pressed.current = false
        if (e.pointerType !== 'touch' || !narrow) return
        start.current = { x: e.clientX, y: e.clientY }
        cancelPress()
        timer.current = window.setTimeout(() => {
          pressed.current = true
          show('sheet')
        }, LONG_PRESS)
      }}
      onPointerMove={(e) => {
        const from = start.current
        if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) cancelPress()
      }}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onClickCapture={(e) => {
        // The finger lifting after a long press must not also open the room.
        if (pressed.current) {
          e.preventDefault()
          e.stopPropagation()
          pressed.current = false
        }
      }}
    >
      {children}
    </ContextMenu.Trigger>
  )

  return (
    <ContextMenu.Root modal={false}>
      {trigger}
      <ContextMenu.Portal>
        <ContextMenu.Content className="msw-message-menu msw-room-menu" collisionPadding={8}>
          <ContextMenu.Item onSelect={() => save(room, !room.pinned, room.alerts)}>
            {room.pinned ? <PinOff size={17} /> : <Pin size={17} />}
            {room.pinned ? '고정 해제' : '상단 고정'}
          </ContextMenu.Item>
          {group && (
            <ContextMenu.Item onSelect={later('rename')}>
              <Pencil size={17} />
              대화방 이름 변경
            </ContextMenu.Item>
          )}
          <ContextMenu.Separator className="msw-room-menu-line" />
          <ContextMenu.Label className="msw-room-menu-label">이 대화방 알림</ContextMenu.Label>
          <ContextMenu.RadioGroup
            value={room.alerts}
            onValueChange={(value) => save(room, room.pinned, value as Alerts)}
          >
            {choicesFor(room).map(([value, label, Icon]) => (
              <ContextMenu.RadioItem key={value} value={value}>
                <Icon size={17} />
                <span>{label}</span>
                <ContextMenu.ItemIndicator className="msw-room-menu-check">
                  <Check size={16} />
                </ContextMenu.ItemIndicator>
              </ContextMenu.RadioItem>
            ))}
          </ContextMenu.RadioGroup>
          {/* A hidden room found by search has nothing to hide again. */}
          {(group || !room.hidden) && <ContextMenu.Separator className="msw-room-menu-line" />}
          {group ? (
            <ContextMenu.Item className="msw-room-menu-leave" onSelect={later('leave')}>
              <LogOut size={17} />
              대화방 나가기
            </ContextMenu.Item>
          ) : (
            !room.hidden && (
              <ContextMenu.Item onSelect={() => hide(room)}>
                <EyeOff size={17} />
                대화 숨기기
              </ContextMenu.Item>
            )
          )}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

export type RoomDialogsProps = {
  client: Client
  // The room as the list shows it now, or as it was when the dialog opened.
  room: Room
  dialog: RoomDialog
  me: string
  // What an unnamed group would show, for the rename field when it is empty.
  autoName: string
  save: Save
  open: (room: Room, dialog: RoomDialog) => void
  hide: (room: Room) => void
  close: () => void
  // Reload the list after a change and leave the room view when the room is gone.
  changed: () => void
  left: (roomId: string) => void
}

export function RoomDialogs({
  client,
  room,
  dialog,
  me,
  autoName,
  save,
  open,
  hide,
  close,
  changed,
  left,
}: RoomDialogsProps) {
  if (dialog === 'sheet')
    return (
      <RoomSheet
        room={room}
        close={close}
        pin={() => save(room, !room.pinned, room.alerts)}
        alert={(value) => save(room, room.pinned, value)}
        rename={() => open(room, 'rename')}
        leave={() => (room.kind === 'group' ? open(room, 'leave') : hide(room))}
      />
    )
  if (dialog === 'leave')
    return (
      <LeaveRoom
        client={client}
        room={room}
        close={close}
        done={() => {
          close()
          left(room.id)
        }}
      />
    )
  return (
    <RenameRoom client={client} room={room} me={me} autoName={autoName} changed={changed} close={close} />
  )
}

function RoomSheet({
  room,
  close,
  pin,
  alert,
  rename,
  leave,
}: {
  room: Room
  close: () => void
  pin: () => void
  alert: (value: Alerts) => void
  rename: () => void
  leave: () => void
}) {
  const pick = (job: () => void) => () => {
    close()
    job()
  }
  return (
    <Dialog.Root open onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="mg-overlay" />
        <Dialog.Content className="msw-room-sheet" aria-describedby={undefined}>
          <span className="msw-room-sheet-grab" aria-hidden />
          <Dialog.Title className="msw-room-sheet-title">
            {room.kind === 'group' && <IconTile icon={Hash} />}
            <span>{room.name}</span>
          </Dialog.Title>
          <button type="button" onClick={pick(pin)}>
            {room.pinned ? <PinOff size={18} /> : <Pin size={18} />}
            {room.pinned ? '고정 해제' : '상단 고정'}
          </button>
          {room.kind === 'group' && (
            <button type="button" onClick={pick(rename)}>
              <Pencil size={18} />
              대화방 이름 변경
            </button>
          )}
          <hr />
          <fieldset className="msw-room-sheet-alerts">
            <legend>이 대화방 알림</legend>
            {choicesFor(room).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={room.alerts === value}
                onClick={pick(() => alert(value))}
              >
                <Icon size={18} />
                <span>{label}</span>
                {room.alerts === value && <Check size={17} aria-hidden />}
              </button>
            ))}
          </fieldset>
          {(room.kind === 'group' || !room.hidden) && <hr />}
          {room.kind === 'group' ? (
            <button type="button" className="msw-room-menu-leave" onClick={pick(leave)}>
              <LogOut size={18} />
              대화방 나가기
            </button>
          ) : (
            !room.hidden && (
              <button type="button" onClick={pick(leave)}>
                <EyeOff size={18} />
                대화 숨기기
              </button>
            )
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function LeaveRoom({
  client,
  room,
  close,
  done,
}: {
  client: Client
  room: Room
  close: () => void
  done: () => void
}) {
  const action = useAction()
  const command = useCommand()
  const path = `/rooms/${room.id}/membership`
  return (
    <Modal title="대화방을 나갈까요?" width="narrow" open onOpenChange={() => !action.busy && close()}>
      <p className="msw-room-leave-copy">나가면 이 대화를 다시 볼 수 없고, 참여자에게 나갔다고 표시돼요.</p>
      {alertFor(action.error)}
      <div className="mx-actions">
        <Button variant="secondary" disabled={action.busy} onClick={close}>
          취소
        </Button>
        <Button
          variant="danger"
          loading={action.busy}
          onClick={() =>
            action.run(async () => {
              await client.request(path, { method: 'DELETE', key: command(path, null) })
              done()
            })
          }
        >
          나가기
        </Button>
      </div>
    </Modal>
  )
}

function RenameRoom({
  client,
  room,
  me,
  autoName,
  changed,
  close,
}: {
  client: Client
  room: Room
  me: string
  autoName: string
  changed: () => void
  close: () => void
}) {
  const action = useAction()
  const command = useCommand()
  const fields = useFieldErrors<'name'>('msw-room-rename')
  const [value, setValue] = useState(room.named ? room.name : '')
  const [notice, setNotice] = useState('')
  const seen = useRef(room.nameVersion)
  // Someone else renamed it first: show their name and let the caller decide again.
  useEffect(() => {
    if (room.nameVersion === seen.current) return
    seen.current = room.nameVersion
    setValue(room.named ? room.name : '')
  }, [room.nameVersion, room.named, room.name])
  const path = `/rooms/${room.id}`
  return (
    <Modal title="대화방 이름 변경" width="narrow" open onOpenChange={() => !action.busy && close()}>
      <form
        className="msw-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!fields.check({})) return
          action.run(async () => {
            const body = { name: value.trim() || null, nameVersion: seen.current }
            try {
              await client.request<Room>(path, { method: 'PATCH', body, key: command(path, [me, body]) })
            } catch (error) {
              if (!(error instanceof ApiError) || error.code !== 'NAME_CHANGED') throw error
              setNotice(error.message)
              changed()
              return
            }
            changed()
            close()
          })
        }}
      >
        <label htmlFor="msw-room-rename">
          대화방 이름
          <Input
            id="msw-room-rename"
            name="name"
            value={value}
            autoComplete="off"
            placeholder={room.named ? autoName : room.name}
            onChange={(e) => {
              setValue(e.target.value)
              setNotice('')
            }}
            {...fields.field('name', { limit: 100, describedBy: 'msw-room-rename-help' })}
          />
          {fields.message('name')}
          <small id="msw-room-rename-help">모든 참여자에게 보여요.</small>
        </label>
        {alertFor(notice || action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            취소
          </Button>
          <Button type="submit" loading={action.busy}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  )
}
