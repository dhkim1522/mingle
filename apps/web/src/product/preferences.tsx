import { type Theme, themeKeys, themes } from '@mingle/themes'
import { Button, Modal, Notice, Select, Switch, Tabs } from '@mingle/ui'
import { Check, ExternalLink, Monitor, Moon, RotateCcw, Sun } from 'lucide-react'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { Client } from './api'
import { MenuOrder, type MenuSettings, useMenuEditor } from './menu-order'
import { NotificationSettings, useNotificationEditor } from './notification-settings'
import './preferences.css'

const modes = [
  { id: 'light', label: '라이트', Icon: Sun },
  { id: 'dark', label: '다크', Icon: Moon },
  { id: 'system', label: '기기 설정', Icon: Monitor },
] as const
const legacyDefaults = { message: true, task: true, approval: true, correction: true }
type DisplayOptions = {
  mode: (typeof modes)[number]['id']
  theme: Theme | 'default'
  larger: boolean
  reduced: boolean
  modifier: boolean
  compact: boolean
  calendar: boolean
}
type Options = typeof legacyDefaults & DisplayOptions
const displayDefaults: DisplayOptions = {
  mode: 'light',
  theme: 'default',
  larger: false,
  reduced: false,
  modifier: false,
  compact: false,
  calendar: false,
}
const defaults: Options = { ...displayDefaults, ...legacyDefaults }

const optionNames = Object.keys(defaults) as (keyof Options)[]
function readOptions(key: string): Options {
  try {
    // Read the original settings as defaults. Each new preference has its
    // own key, so simultaneous writes in other tabs cannot clobber it.
    const p = { ...JSON.parse(localStorage.getItem(key) ?? '{}') }
    for (const name of optionNames) {
      const stored = localStorage.getItem(key + '.' + name)
      if (stored !== null) p[name] = JSON.parse(stored)
    }
    return {
      mode: modes.find((m) => m.id === p.mode)?.id ?? 'light',
      theme: themeKeys.find((k) => k === p.theme) ?? 'default',
      larger: p.larger === true,
      reduced: p.reduced === true,
      modifier: p.modifier === true,
      compact: p.compact === true,
      calendar: p.calendar === true,
      message: p.message !== false,
      task: p.task !== false,
      approval: p.approval !== false,
      correction: p.correction !== false,
    }
  } catch {
    return defaults
  }
}

function mergeOptions(latest: Options, original: Options, edits: Options) {
  const merged = { ...latest }
  for (const name of optionNames) {
    if (original[name] !== edits[name]) Object.assign(merged, { [name]: edits[name] })
  }
  return merged
}

const PreferencesContext = createContext<{
  options: Options
  /** The caller passes openAdmin only for someone who may enter the management app. */
  openPreferences: (tab?: '알림', openAdmin?: () => void) => void
} | null>(null)
export function usePreferences() {
  const value = useContext(PreferencesContext)
  if (!value) throw new Error('Missing preferences context')
  return value
}

export function Preferences({
  scope,
  client,
  timeZone,
  companyTheme,
  menu,
  children,
}: {
  scope: string
  client?: Client
  /** Only the member's own workspace, whose menus the order changes. */
  menu?: MenuSettings
  timeZone?: string
  companyTheme?: Theme
  children: ReactNode
}) {
  const key = 'mingle.preferences.v1.' + scope
  const [options, apply] = useState(() => readOptions(key))
  const [start, setStart] = useState('화면')
  const [admin, setAdmin] = useState<{ open: () => void }>()
  const [draft, preview] = useState<Options>()
  const opened = useRef(options)
  const [error, setError] = useState(false)
  const current = draft ?? options
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key !== null && e.key !== key && !e.key.startsWith(key + '.')) return
      const next = readOptions(key)
      apply(next)
      if (draft) {
        const updated = mergeOptions(next, opened.current, draft)
        opened.current = next
        preview(updated)
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key, draft])

  useLayoutEffect(() => {
    const root = document.documentElement.dataset
    const dark = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      root.mode = current.mode === 'system' ? (dark.matches ? 'dark' : 'light') : current.mode
    }
    root.theme = current.theme === 'default' ? (companyTheme ?? 'lilac') : current.theme
    root.textSize = current.larger ? 'large' : 'normal'
    root.motion = current.reduced ? 'reduced' : 'normal'
    root.cards = current.compact ? 'compact' : 'normal'
    update()
    if (current.mode === 'system') dark.addEventListener('change', update)
    return () => {
      dark.removeEventListener('change', update)
      root.mode = 'light'
      root.theme = 'lilac'
      delete root.motion
      delete root.textSize
      delete root.cards
    }
  }, [companyTheme, current])

  function save(notificationsSaved: boolean) {
    if (!draft) return
    // Retire the legacy opt-outs after this device has saved its push settings.
    const next = notificationsSaved ? { ...draft, ...legacyDefaults } : draft
    try {
      for (const name of optionNames) {
        if (next[name] !== opened.current[name])
          localStorage.setItem(key + '.' + name, JSON.stringify(next[name]))
      }
      apply(readOptions(key))
      preview(undefined)
    } catch {
      setError(true)
    }
  }
  return (
    <PreferencesContext.Provider
      value={{
        options,
        openPreferences: (tab, openAdmin) => {
          setStart(tab ?? '화면')
          setAdmin(openAdmin && { open: openAdmin })
          setError(false)
          opened.current = options
          preview(options)
        },
      }}
    >
      {children}
      {draft && (
        <PreferencesDialog
          client={client}
          timeZone={timeZone ?? 'Asia/Seoul'}
          start={start}
          draft={draft}
          preview={preview}
          companyTheme={companyTheme}
          menu={menu}
          openAdmin={admin?.open}
          failed={error}
          save={save}
          cancel={() => preview(undefined)}
        />
      )}
    </PreferencesContext.Provider>
  )
}

type DialogProps = {
  client?: Client
  timeZone: string
  start: string
  draft: Options
  companyTheme?: Theme
  menu?: MenuSettings
  openAdmin?: () => void
  preview: (value: Options) => void
  cancel: () => void
  save: (notificationsSaved: boolean) => void
  failed: boolean
}
function PreferencesDialog({
  client,
  timeZone,
  start,
  draft,
  companyTheme,
  menu,
  openAdmin,
  preview,
  save,
  cancel,
  failed,
}: DialogProps) {
  const [tab, setTab] = useState(start)
  const alerts = tab === '알림'
  const menus = tab === '메뉴'
  const editor = useNotificationEditor(client, alerts, draft)
  const menuEditor = useMenuEditor(client, menu)
  const busy = editor.action.busy || menuEditor.action.busy
  async function commit() {
    if (!(await editor.save(() => setTab('알림')))) setTab('알림')
    else if (await menuEditor.save()) save(!!editor.value)
    else setTab('메뉴')
  }
  function reset() {
    if (alerts) editor.reset()
    else if (menus) menuEditor.reset()
    else preview({ ...draft, ...displayDefaults })
  }
  function toggle(key: 'larger' | 'reduced' | 'modifier' | 'compact', label: string, help?: string) {
    return (
      <div className="mp-row">
        <div>
          <strong>{label}</strong>
          {help && <p>{help}</p>}
        </div>
        <Switch label={label} checked={draft[key]} onCheckedChange={(v) => preview({ ...draft, [key]: v })} />
      </div>
    )
  }
  const choices = ['default', ...themeKeys] as const
  // Phones and tablets have no physical keys, so shortcut settings would do nothing there.
  const keyboard = !matchMedia('(pointer: coarse)').matches
  return (
    <Modal
      title="개인 설정"
      open
      action={
        openAdmin && (
          <Button variant="ghost" className="mp-admin" onClick={openAdmin}>
            <ExternalLink size={17} />
            관리자 시스템
          </Button>
        )
      }
      onOpenChange={(v) => {
        if (!v && !busy) cancel()
      }}
    >
      <div className="mp" data-alerts={alerts || undefined}>
        {companyTheme && (
          <Tabs
            label="개인 설정 항목"
            items={['화면', ...(menu ? ['메뉴'] : []), '대화와 업무', '알림']}
            active={tab}
            onChange={(tab) => {
              if (!busy) setTab(tab)
            }}
          />
        )}
        <div className="mp-content" key={tab}>
          {tab === '화면' ? (
            <>
              <fieldset>
                <legend>화면 모드</legend>
                <div className="mp-modes">
                  {modes.map(({ id, label, Icon }) => (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={draft.mode === id}
                      onClick={() => preview({ ...draft, mode: id })}
                    >
                      <span className="mp-example" data-preview={id} aria-hidden>
                        <i />
                        <i />
                        <i />
                      </span>
                      <span>
                        <Icon size={16} aria-hidden />
                        {label}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>개인 강조색</legend>
                <div className="mp-colors">
                  {choices.map((id) => {
                    const theme = themes[id === 'default' ? (companyTheme ?? 'lilac') : id]
                    return (
                      <button
                        type="button"
                        key={id}
                        aria-pressed={draft.theme === id}
                        onClick={() => preview({ ...draft, theme: id })}
                      >
                        <span style={{ background: theme.accent }}>
                          {draft.theme === id && <Check size={16} aria-hidden />}
                        </span>
                        {id === 'default' ? (companyTheme ? '회사 기본' : '기본') : theme.name}
                      </button>
                    )
                  })}
                </div>
              </fieldset>
              {toggle('larger', '본문 글자 크게', companyTheme && '대화와 업무 본문을 크게 표시해요.')}
              {toggle('reduced', '화면 효과 줄이기', '전환할 때 움직임을 줄여요.')}
            </>
          ) : menus ? (
            <MenuOrder key={menuEditor.resets} editor={menuEditor} />
          ) : alerts ? (
            <NotificationSettings editor={editor} timeZone={timeZone} />
          ) : (
            <>
              {keyboard && (
                <>
                  <h3>대화</h3>
                  {toggle(
                    'modifier',
                    'Ctrl 또는 ⌘ + Enter로 전송',
                    draft.modifier ? '줄바꿈은 Enter' : '전송은 Enter, 줄바꿈은 Shift + Enter',
                  )}
                </>
              )}
              <h3>업무</h3>
              <label className="mp-row">
                <strong>업무를 열 때</strong>
                <Select
                  aria-label="업무를 열 때"
                  value={draft.calendar ? 'calendar' : 'board'}
                  onChange={(e) => preview({ ...draft, calendar: e.target.value === 'calendar' })}
                >
                  <option value="board">보드</option>
                  <option value="calendar">캘린더</option>
                </Select>
              </label>
              {toggle('compact', '업무 카드 간격 좁게')}
              {keyboard && <p>카드 이동 단축키 · Alt + 방향키</p>}
            </>
          )}
        </div>
        {alerts && editor.action.error && <Notice tone="danger">{editor.action.error}</Notice>}
        {menus && menuEditor.action.error && <Notice tone="danger">{menuEditor.action.error}</Notice>}
        {failed && (
          <Notice tone="danger">
            이 브라우저에 설정을 저장하지 못했어요. 사이트 데이터 저장을 허용해 주세요.
          </Notice>
        )}
        <div className="mn-footer">
          {!menus && (
            <p>
              {alerts
                ? '이 기기에서만 적용돼요.'
                : companyTheme
                  ? '이 브라우저에서 내 계정에만 적용돼요.'
                  : '이 브라우저의 플랫폼 운영 화면에만 적용돼요.'}
            </p>
          )}
          <Button size="sm" variant="ghost" disabled={busy || (alerts && !editor.value)} onClick={reset}>
            <RotateCcw size={15} aria-hidden />
            기본값으로
          </Button>
        </div>
        <div className="mp-actions">
          <Button variant="secondary" disabled={busy} onClick={cancel}>
            취소
          </Button>
          <Button onClick={() => void commit()} loading={busy} disabled={alerts && !editor.value}>
            저장
          </Button>
        </div>
      </div>
    </Modal>
  )
}
