import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/noto-sans-kr'
import '@mingle/ui/styles.css'
import { type Theme, type Mode, themeKeys } from '@mingle/themes'
import { IconButton, Select, ThemePicker } from '@mingle/ui'
import { coverage } from '@mingle/ui/coverage'
import { ArrowLeft, Moon, Sun, RotateCcw, Maximize2, Minimize2 } from 'lucide-react'
import { WorkPreview } from './previews/work'
import { PeoplePreview } from './previews/people'
import { Studio } from './studio'
import './base.css'

export const previews = coverage.filter((s) => s.status === 'preview')
export type Preferences = { theme: Theme; mode: Mode; setTheme: (t: Theme) => void; toggle: () => void }
function current() {
  return location.hash.slice(1) || 'home'
}
function go(id: number) {
  location.hash = 'preview/' + id
}
function App() {
  const [route, setRoute] = useState(current)
  const [theme, setTheme] = useState<Theme>(
    () => themeKeys.find((k) => k === localStorage.getItem('mingle.demo.theme')) ?? 'lilac',
  )
  const [mode, setMode] = useState<Mode>(() =>
    localStorage.getItem('mingle.demo.mode') === 'dark' ? 'dark' : 'light',
  )
  const [reset, update] = useState(0)
  const [full, expand] = useState(false)
  const [page, arg] = route.split('/')
  const screen = page === 'preview' ? previews.find((s) => s.id === Number(arg)) : undefined
  useEffect(() => {
    function change() {
      setRoute(current())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    const html = document.documentElement
    html.dataset.theme = theme
    html.dataset.mode = mode
    localStorage.setItem('mingle.demo.theme', theme)
    localStorage.setItem('mingle.demo.mode', mode)
  }, [theme, mode])
  useEffect(() => {
    document.title = screen ? screen.title + ' · 밍글 UI' : '밍글 디자인 시스템'
  }, [screen])
  const prefs = { theme, setTheme, mode, toggle: () => setMode(mode === 'dark' ? 'light' : 'dark') }
  if (!screen) return <Studio page={page} arg={arg} {...prefs} />
  return (
    <div className="preview-shell">
      <header className={full ? 'preview-head is-full' : 'preview-head'}>
        {!full && (
          <>
            <a className="mg-icon" href="#screens" aria-label="화면 목록으로">
              <ArrowLeft size={19} />
            </a>
            <strong>UI 미리보기</strong>
            <Select
              aria-label="화면 전환"
              value={screen.id}
              onChange={(e) => go(Number(e.currentTarget.value))}
            >
              {previews.map((s) => (
                <option key={s.id} value={s.id}>
                  {String(s.id).padStart(2, '0')} · {s.title}
                </option>
              ))}
            </Select>
            <div className="preview-spacer" />
            <span>가상 데이터</span>
            <ThemePicker value={theme} onChange={setTheme} />
            <IconButton label={mode === 'dark' ? '라이트 모드' : '다크 모드'} onClick={prefs.toggle}>
              {mode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </IconButton>
            <IconButton label="시연 초기화" onClick={() => update((n) => n + 1)}>
              <RotateCcw size={17} />
            </IconButton>
          </>
        )}
        <IconButton label={full ? '도구 모음 보이기' : '도구 모음 숨기기'} onClick={() => expand(!full)}>
          {full ? <Minimize2 size={16} /> : <Maximize2 size={17} />}
        </IconButton>
      </header>
      <div className="preview-zone" key={reset}>
        {screen.id <= 4 ? (
          <WorkPreview id={screen.id} go={go} />
        ) : (
          <PeoplePreview id={screen.id} go={go} selectedTheme={theme} applyTheme={setTheme} />
        )}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
