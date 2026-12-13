import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { Button, Modal, Notice, Select, Switch } from '@mingle/ui'
import { themes, themeKeys, type Theme } from '@mingle/themes'
import { Check, Moon, Monitor, Sun, RotateCcw } from 'lucide-react'
import './preferences.css'

const modes = [
  { id: 'light', label: '라이트', Icon: Sun },
  { id: 'dark', label: '다크', Icon: Moon },
  { id: 'system', label: '기기 설정', Icon: Monitor },
] as const
type Options = {
  mode: (typeof modes)[number]['id']
  theme: Theme | 'default'
  larger: boolean
  reduced: boolean
  modifier: boolean
  compact: boolean
  calendar: boolean
}
const defaults: Options = {
  mode: 'light',
  theme: 'default',
  larger: false,
  reduced: false,
  modifier: false,
  compact: false,
  calendar: false,
}

function readOptions(key: string): Options {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!p) return defaults
    return {
      mode: modes.find((m) => m.id === p.mode)?.id ?? 'light',
      theme: themeKeys.find((k) => k === p.theme) ?? 'default',
      larger: p.larger === true,
      reduced: p.reduced === true,
      modifier: p.modifier === true,
      compact: p.compact === true,
      calendar: p.calendar === true,
    }
  } catch {
    return defaults
  }
}

const PreferencesContext = createContext<{ options: Options; openPreferences: () => void } | null>(null)
export function usePreferences() {
  const value = useContext(PreferencesContext)
  if (!value) throw new Error('Missing preferences context')
  return value
}

export function Preferences({
  scope,
  companyTheme,
  children,
}: {
  scope: string
  companyTheme?: Theme
  children: ReactNode
}) {
  const key = 'mingle.preferences.v1.' + scope
  const [options, apply] = useState(() => readOptions(key))
  const [draft, preview] = useState<Options>()
  const [error, setError] = useState(false)
  const current = draft ?? options
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === key || e.key === null) apply(readOptions(key))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])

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

  function save() {
    if (!draft) return
    try {
      localStorage.setItem(key, JSON.stringify(draft))
      apply(draft)
      preview(undefined)
    } catch {
      setError(true)
    }
  }
  return (
    <PreferencesContext.Provider
      value={{
        options,
        openPreferences: () => {
          setError(false)
          preview(options)
        },
      }}
    >
      {children}
      {draft && (
        <PreferencesDialog
          draft={draft}
          preview={preview}
          companyTheme={companyTheme}
          failed={error}
          save={save}
          cancel={() => preview(undefined)}
        />
      )}
    </PreferencesContext.Provider>
  )
}

type DialogProps = {
  draft: Options
  companyTheme?: Theme
  preview: (value: Options) => void
  cancel: () => void
  save: () => void
  failed: boolean
}
function PreferencesDialog({ draft, companyTheme, preview, save, cancel, failed }: DialogProps) {
  const [screen, setScreen] = useState(true)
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
  return (
    <Modal
      title="개인 설정"
      open
      onOpenChange={(v) => {
        if (!v) cancel()
      }}
    >
      <div className="mp">
        {companyTheme && (
          <div className="mp-tabs">
            <button type="button" aria-pressed={screen} onClick={() => setScreen(true)}>
              화면
            </button>
            <button type="button" aria-pressed={!screen} onClick={() => setScreen(false)}>
              대화와 업무
            </button>
          </div>
        )}
        <div className="mp-content">
          {screen ? (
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
                        <Icon size={15} aria-hidden />
                        {label}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>강조색</legend>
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
              {toggle('larger', '본문 글자 크게')}
              {toggle('reduced', '화면 효과 줄이기')}
            </>
          ) : (
            <>
              <h3>대화</h3>
              {toggle(
                'modifier',
                'Ctrl 또는 ⌘ + Enter로 전송',
                draft.modifier ? 'Enter로 줄을 바꿉니다.' : 'Enter로 보내고 Shift + Enter로 줄을 바꿉니다.',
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
              <p>
                카드를 끌거나 상태를 선택해 옮기세요. 키보드에서는 카드를 선택한 뒤 Alt와 방향키를 함께
                누르세요.
              </p>
            </>
          )}
        </div>
        {failed && (
          <Notice tone="danger">
            이 브라우저에 설정을 저장하지 못했습니다. 사이트 데이터 저장을 허용해 주세요.
          </Notice>
        )}
        <p>
          {companyTheme
            ? '이 브라우저에서 내 계정에만 적용됩니다.'
            : '이 브라우저의 플랫폼 운영 화면에만 적용됩니다.'}
        </p>
        <div className="mp-actions">
          <Button variant="ghost" onClick={() => preview(defaults)}>
            <RotateCcw size={15} />
            기본값
          </Button>
          <Button variant="secondary" onClick={cancel}>
            취소
          </Button>
          <Button onClick={save}>저장</Button>
        </div>
      </div>
    </Modal>
  )
}
