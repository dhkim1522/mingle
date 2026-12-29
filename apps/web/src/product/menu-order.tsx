import type { Schema } from '@mingle/contracts'
import {
  CalendarDays,
  ClipboardCheck,
  Clock3,
  Columns3,
  ContactRound,
  HardDrive,
  House,
  Mail,
  MessagesSquare,
} from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import type { Client } from './api'
import { useAction, useCommand } from './controls'
import { useRowOrder } from './row-order'

type Session = Schema['Session']
type Order = Schema['MenuOrder']
type Device = keyof Order
type Menu = Schema['MenuList'][number]
export type Area = 'home' | Menu

export const areas = {
  home: { text: '홈', icon: House },
  chat: { text: '대화', icon: MessagesSquare },
  mail: { text: '메일', icon: Mail },
  tasks: { text: '업무', icon: Columns3 },
  calendar: { text: '일정', icon: CalendarDays },
  drive: { text: '드라이브', icon: HardDrive },
  directory: { text: '주소록', icon: ContactRound },
  approvals: { text: '결재', icon: ClipboardCheck },
  attendance: { text: '근태', icon: Clock3 },
} as const satisfies Record<Area, unknown>

// 홈 is always first and 더보기 last, so neither is part of an order.
const defaults: Record<Device, readonly Menu[]> = {
  pc: ['chat', 'mail', 'tasks', 'calendar', 'drive', 'directory', 'approvals', 'attendance'],
  phone: ['chat', 'tasks', 'approvals', 'mail', 'calendar', 'drive', 'directory', 'attendance'],
}
/** The phone's bottom bar has five places, two of them fixed. The rest are under 더보기. */
export const barMenus = 3

/** The menus this member may open, in the chosen order. A menu the order does not name goes last. */
export function menusFor(
  { menus, menuOrder }: Pick<Session, 'menus' | 'menuOrder'>,
  device: Device,
  chosen: Menu[] | null | undefined = menuOrder?.[device],
) {
  const open = defaults[device].filter((id) => menus.includes(id))
  return [...new Set([...(chosen ?? []).filter((id) => open.includes(id)), ...open])]
}

// The same width as the bottom bar in workspace.css.
const phoneQuery = window.matchMedia('(max-width: 700px)')
const watchPhone = (notify: () => void) => {
  phoneQuery.addEventListener('change', notify)
  return () => phoneQuery.removeEventListener('change', notify)
}
export const usePhone = () => useSyncExternalStore(watchPhone, () => phoneQuery.matches)

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export type MenuSettings = { session: Session; onSaved: (order: Order | undefined) => void }

// Keep the draft alive when another personal settings tab is selected.
export function useMenuEditor(client?: Client, menu?: MenuSettings) {
  const device = usePhone() ? 'phone' : 'pc'
  // A side that was not touched is absent. Null is the default order.
  const [edits, setEdits] = useState<Schema['MenuOrderInput']>({})
  const [resets, countReset] = useState(0)
  const action = useAction()
  const command = useCommand()
  function change(order: Menu[] | null) {
    action.setError('')
    setEdits((previous) => ({ ...previous, [device]: order }))
  }
  async function save() {
    if (!client || !menu) return true
    const { session, onSaved } = menu
    const body: Schema['MenuOrderInput'] = {}
    for (const side of ['pc', 'phone'] as const) {
      const edit = edits[side]
      if (edit === undefined) continue
      // Rows dragged back to where they started are the default again.
      const order = edit && !same(edit, menusFor(session, side, null)) ? edit : null
      if (!same(order, session.menuOrder?.[side] ?? null)) body[side] = order
    }
    if (!Object.keys(body).length) return true
    let saved = false
    await action.run(async () => {
      const path = '/me/menu-order'
      try {
        await client.request(path, { method: 'PUT', body, key: command(path, body) })
      } catch {
        action.setError('저장하지 못했어요. 연결을 확인하고 다시 저장해 주세요.')
        return
      }
      const next = { ...session.menuOrder, ...body }
      onSaved({ ...(next.pc && { pc: next.pc }), ...(next.phone && { phone: next.phone }) })
      saved = true
    })
    return saved
  }
  return {
    device,
    list: menu ? menusFor(menu.session, device, edits[device]) : [],
    change,
    reset() {
      change(null)
      countReset(resets + 1)
    },
    resets,
    save,
    action,
  }
}

export function MenuOrder({ editor }: { editor: ReturnType<typeof useMenuEditor> }) {
  const { device, list, change, action } = editor
  const phone = device === 'phone'
  // One drag can pass several rows before the next render.
  const latest = useRef(list)
  latest.current = list
  const set = (next: Menu[]) => {
    latest.current = next
    change(next)
  }
  const order = useRowOrder({
    busy: action.busy,
    move(id, by) {
      const next = [...latest.current]
      const at = next.findIndex((item) => item === id)
      const to = at + by
      if (at < 0 || to < 0 || to >= next.length) return false
      ;[next[at], next[to]] = [next[to], next[at]]
      set(next)
      return true
    },
    place(id) {
      const all = latest.current
      const at = all.findIndex((item) => item === id)
      if (at < 0) return ''
      const { text } = areas[all[at]]
      if (!phone) return `${text}, ${all.length}개 중 ${at + 1}번째`
      return at < barMenus
        ? `${text}, 하단 메뉴 ${Math.min(barMenus, all.length)}개 중 ${at + 1}번째`
        : `${text}, 더보기 ${all.length - barMenus}개 중 ${at - barMenus + 1}번째`
    },
    snapshot() {
      const before = latest.current
      return () => set(before)
    },
  })
  return (
    <>
      <ul aria-label="메뉴 순서" {...order.list}>
        {list.flatMap((id, index) => {
          const { text, icon: Icon } = areas[id]
          const row = (
            <li key={id} {...order.row(id)}>
              <div className="ma-order-row">
                {order.grip(id, text)}
                <Icon size={18} aria-hidden />
                <span>{text}</span>
              </div>
            </li>
          )
          const title = phone && (index === 0 ? '하단 메뉴' : index === barMenus && '더보기')
          if (!title) return row
          // Both parts stay in one list, so a row keeps its element while it is dragged across.
          return [
            <li key={title} className="ma-order-part">
              <h3>{title}</h3>
            </li>,
            row,
          ]
        })}
      </ul>
      {order.status}
    </>
  )
}
