import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  Moon,
  Sun,
  MessagesSquare,
  ClipboardCheck,
  Bell,
  Boxes,
  Download,
  Copy,
  Check,
  SendHorizontal,
  ChevronRight,
  BookOpen,
} from 'lucide-react'
import { assets, kit, mark } from '@mingle/assets'
import { icons } from '@mingle/icons'
import { themes, themeKeys } from '@mingle/themes'
import { tokens } from '@mingle/design-tokens'
import { coverage } from '@mingle/ui/coverage'
import {
  Badge,
  IconButton,
  ThemePicker,
  Tabs,
  SearchField,
  Select,
  EmptyState,
  Toast,
  Button,
  Pagination,
} from '@mingle/ui'
import { MessageBubble } from '@mingle/ui/patterns/work'
import { ApprovalLine } from '@mingle/ui/patterns/people'
import { Gallery, SettingsSample, names } from './examples'
import type { Preferences } from './main'
import './studio.css'

const nav = {
  home: '개요',
  tokens: '디자인 토큰',
  components: '컴포넌트',
  assets: '에셋',
  screens: '화면 미리보기',
  coverage: '화면 대조표',
}
const previewItems = coverage.filter((s) => s.status === 'preview')
const bookURL = import.meta.env.DEV ? 'http://127.0.0.1:49831/' : './storybook/'
const designFiles = { ...tokens, themes }
const label = (id: number) => String(id).padStart(2, '0')
const csvField = (v: string) => '"' + v.replaceAll('"', '""') + '"'
function save(filename: string, value: string, mime = 'text/plain') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([value], { type: mime }))
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function downloadTokens() {
  save('mingle-tokens.json', JSON.stringify(designFiles, null, 2), 'application/json')
}
function downloadMap() {
  const rows = coverage.map((s) =>
    [
      label(s.id),
      s.group,
      s.title,
      s.status === 'preview' ? '미리보기' : '설계 연결',
      s.components.join(', '),
    ]
      .map(csvField)
      .join(','),
  )
  save(
    'mingle-screens.csv',
    '\ufeff화면 번호,분류,제목,상태,컴포넌트\r\n' + rows.join('\r\n'),
    'text/csv;charset=utf-8',
  )
}
function Heading({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="ds-heading">
      <div>
        <h1>{title}</h1>
        <p>{body}</p>
      </div>
      {children}
    </div>
  )
}
function LiveChat() {
  const [text, set] = useState('')
  const [reply, send] = useState('네, 정리하고 있어요!')
  return (
    <div className="live-chat">
      <MessageBubble author="한서윤" tone="mint" time="오전 9:12">
        오늘 시안 공유 부탁해요.
      </MessageBubble>
      <MessageBubble author="김하린" time="오전 9:15" mine>
        {reply}
      </MessageBubble>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) {
            send(text.trim())
            set('')
          }
        }}
      >
        <input
          value={text}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault()
          }}
          aria-label="답장"
          placeholder="메시지 입력"
          maxLength={60}
        />
        <button type="submit" aria-label="답장 보내기" disabled={!text.trim()}>
          <SendHorizontal size={16} />
        </button>
      </form>
    </div>
  )
}
function LiveApproval() {
  const [accepted, set] = useState(false)
  return (
    <div className="live-approval">
      <ApprovalLine
        steps={[
          { name: '김하린', role: '프로덕트팀', status: 'submitted' },
          { name: '이준호', role: '팀장', status: accepted ? 'approved' : 'pending' },
        ]}
      />
      <Button size="sm" variant={accepted ? 'secondary' : 'primary'} onClick={() => set(!accepted)}>
        {accepted ? (
          '처음 상태로'
        ) : (
          <>
            <Check size={16} />
            승인하기
          </>
        )}
      </Button>
    </div>
  )
}
function Overview({ prefs }: { prefs: Preferences }) {
  return (
    <>
      <section className="ds-hero">
        <div>
          <div className="ds-kicker">
            <Boxes size={17} /> MINGLE UI KIT <span>v0.1</span>
          </div>
          <h1>밍글 디자인 시스템</h1>
          <p>
            대화부터 결재까지, 밍글을 구성하는 디자인 원칙과
            <br className="wide-only" /> {names.length}개의 컴포넌트를 직접 살펴보세요.
          </p>
          <div className="ds-actions">
            <a className="mg-btn" href="#screens">
              화면 미리보기 <ArrowRight size={17} />
            </a>
            <a className="mg-btn" data-variant="secondary" href="#components">
              컴포넌트 보기
            </a>
          </div>
        </div>
        <img src={kit} alt="" className="ds-illustration" />
      </section>
      <div className="ds-section-title">
        <h2>컴포넌트 체험</h2>
        <div>
          <span>테마</span>
          <ThemePicker value={prefs.theme} onChange={prefs.setTheme} />
          <small>{themes[prefs.theme].name}</small>
        </div>
      </div>
      <div className="ds-live">
        {(
          [
            ['MessageBubble', '메시지', MessagesSquare, LiveChat],
            ['ApprovalLine', '결재선', ClipboardCheck, LiveApproval],
            ['Switch', '알림 설정', Bell, SettingsSample],
          ] as const
        ).map(([component, title, Icon, Example]) => (
          <section className="paper" key={component}>
            <a className="ds-card-head" href={'#components/' + component}>
              <i>
                <Icon size={18} />
              </i>
              {title}
              <ArrowUpRight size={18} />
            </a>
            <div className="ds-play">
              <Example />
            </div>
          </section>
        ))}
      </div>
      <div className="ds-section-title">
        <h2>주요 화면</h2>
        <a href="#screens">
          전체 보기 <ChevronRight size={16} />
        </a>
      </div>
      <div className="ds-quick">
        {[1, 3, 4, 49].map((id) => (
          <a className="paper" key={id} href={'#preview/' + id}>
            <img loading="lazy" src={samples[id]} alt="" />
            <b>
              {coverage[id - 1].title}
              <ArrowUpRight size={16} />
            </b>
          </a>
        ))}
      </div>
    </>
  )
}
const sampleImages = import.meta.glob('../../../docs/design/phase-one/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>
const samples = Object.fromEntries(
  Object.entries(sampleImages).map(([k, v]) => [Number(k.split('/').at(-1)?.split('.')[0]), v]),
)
function Screens() {
  return (
    <>
      <Heading
        title="화면 미리보기"
        body="가상 데이터로 조작할 수 있는 11개 화면입니다. 바뀐 내용은 서버에 저장되지 않아요."
      >
        <a className="mg-btn" data-variant="secondary" href="#coverage">
          114개 화면 대조표 <ArrowRight size={16} />
        </a>
      </Heading>
      <div className="ds-screens">
        {previewItems.map((s) => {
          return (
            <article className="paper" key={s.id}>
              <a href={'#preview/' + s.id}>
                <div className="ds-thumb">
                  <img alt="" loading="lazy" src={samples[s.id]} />
                </div>
                <div className="ds-row">
                  <small>{label(s.id)}</small>
                  <strong>{s.title}</strong>
                  <ArrowRight size={17} />
                </div>
              </a>
              <a className="ds-original" href={'./reference.html#' + s.id} target="_blank" rel="noreferrer">
                <BookOpen size={14} />
                원본 시안 <ArrowUpRight size={13} />
              </a>
            </article>
          )
        })}
      </div>
    </>
  )
}
type Copier = { copy: (s: string) => void }
function Tokens({ prefs, copy }: Copier & { prefs: Preferences }) {
  return (
    <>
      <Heading title="디자인 토큰" body="강조색을 선택해 테마를 바꾸거나 색상 코드를 눌러 복사하세요.">
        <Button onClick={downloadTokens}>
          <Download size={16} />
          JSON 다운로드
        </Button>
      </Heading>
      <div className="ds-token-stack">
        <section className="paper">
          <h2>워크스페이스 테마</h2>
          <div className="ds-colors">
            {themeKeys.map((k) => (
              <div key={k}>
                <button
                  type="button"
                  className="ds-swatch"
                  aria-label={themes[k].name}
                  aria-pressed={k === prefs.theme}
                  onClick={() => prefs.setTheme(k)}
                  style={{ background: themes[k].accent }}
                >
                  {k === prefs.theme && <Check />}
                </button>
                <button type="button" className="ds-color-name" onClick={() => copy(themes[k].accent)}>
                  {themes[k].name}
                  <code>{themes[k].accent}</code>
                  <Copy size={14} />
                </button>
              </div>
            ))}
          </div>
          <h2>화면과 상태 색상</h2>
          <div className="ds-colors">
            {Object.entries(tokens.modes[prefs.mode])
              .filter(([k]) => k !== 'shadow')
              .map(([key, value]) => (
                <button type="button" key={key} onClick={() => copy(value)}>
                  <span className="ds-swatch small" style={{ background: value }} />
                  <span className="ds-color-name">
                    {key}
                    <code>{value}</code>
                    <Copy size={14} />
                  </span>
                </button>
              ))}
          </div>
        </section>
        <div className="ds-twin">
          <section className="paper">
            <h2>글꼴 · Noto Sans KR</h2>
            {tokens.typeScale.map((t) => (
              <div className="ds-type" key={t.size}>
                <span style={{ fontWeight: t.weight, fontSize: t.size, lineHeight: t.line + 'px' }}>
                  {t.name}
                </span>
                <code>
                  {t.size} / {t.line} · {t.weight}
                </code>
              </div>
            ))}
          </section>
          <section className="paper">
            <h2>간격과 모서리</h2>
            <div className="ds-scales">
              {tokens.space.map((n) => (
                <span key={n}>
                  <i style={{ height: n }} />
                  {n}
                </span>
              ))}
            </div>
            <div className="ds-scales round">
              {tokens.radii.map((n) => (
                <span key={n}>
                  <i style={{ borderRadius: n }} />
                  {n}
                </span>
              ))}
            </div>
          </section>
        </div>
        <section className="paper">
          <h2>레이아웃과 모션</h2>
          <div className="ds-layout min-w-0">
            {Object.entries(tokens.layout).map(([key, n], i) => (
              <span key={key}>
                {['탐색', '목록', '작성 패널', '관리 메뉴', '본문 우선', '목록 접기'][i]}
                <code>{n}px</code>
              </span>
            ))}
            {Object.entries(tokens.motion).map(([key, n], i) => (
              <span key={key}>
                {['피드백', '상태 전환', '패널 이동'][i]}
                <code>{n}ms</code>
              </span>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
function Assets() {
  const [query, search] = useState('')
  const filtered = Object.entries(icons).filter(([key]) =>
    key.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <>
      <Heading title="에셋 라이브러리" body="로고와 일러스트, 아이콘을 SVG 파일로 내려받을 수 있어요.">
        <a className="mg-btn" href="./mingle-assets.zip" download>
          <Download size={16} />
          전체 다운로드
        </a>
      </Heading>
      <div className="ds-assets">
        {assets.map((a) => (
          <a className="paper" key={a.file} href={a.src} download={a.file}>
            <div>
              <img alt="" src={a.src} />
            </div>
            <span>
              {a.name}
              <Download size={16} />
            </span>
          </a>
        ))}
      </div>
      <div className="ds-section-title">
        <h2>Lucide 아이콘 · {filtered.length}</h2>
        <SearchField label="영문 이름으로 검색" value={query} onChange={(e) => search(e.target.value)} />
      </div>
      {!filtered.length ? (
        <EmptyState title="일치하는 아이콘이 없어요" />
      ) : (
        <div className="ds-icons">
          {filtered.map(([key, Icon]) => (
            <button
              type="button"
              key={key}
              className="paper"
              onClick={(e) => {
                const svg = e.currentTarget.querySelector('svg')!.cloneNode(true) as SVGElement
                svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
                svg.removeAttribute('class')
                svg.removeAttribute('aria-hidden')
                save(key + '.svg', new XMLSerializer().serializeToString(svg), 'image/svg+xml')
              }}
            >
              <Icon size={24} strokeWidth={1.8} />
              {key}
            </button>
          ))}
        </div>
      )}
      <a href="./lucide-license.txt" target="_blank" rel="noreferrer" className="ds-license">
        Lucide 라이선스 <ArrowUpRight size={15} />
      </a>
    </>
  )
}
function Coverage() {
  const [query, search] = useState(''),
    [group, filter] = useState('전체 분류'),
    [status, change] = useState('전체'),
    [page, move] = useState(1)
  const groups = ['전체 분류', ...new Set(coverage.map((s) => s.group))]
  const filtered = coverage.filter(
    (s) =>
      (group === groups[0] || group === s.group) &&
      (status === '전체' || (s.status === 'preview' ? '미리보기' : '설계 연결') === status) &&
      [s.title, s.group, ...s.components].some(
        (v) =>
          v.toLowerCase().replaceAll(' ', '').includes(query.trim().toLowerCase().replaceAll(' ', '')) ||
          Number(query) === s.id,
      ),
  )
  return (
    <>
      <Heading
        title="화면 대조표"
        body="원본 114개 상태 중 11개는 직접 조작할 수 있고 103개는 필요한 컴포넌트를 연결했습니다."
      >
        <Button variant="secondary" onClick={downloadMap}>
          <Download size={16} />
          CSV 다운로드
        </Button>
      </Heading>
      <div className="ds-filters">
        <SearchField
          label="번호, 화면명, 컴포넌트 검색"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            move(1)
          }}
        />
        <Select
          value={group}
          aria-label="화면 분류"
          onChange={(e) => {
            filter(e.target.value)
            move(1)
          }}
        >
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </Select>
        <Tabs
          label="구현 상태"
          items={['전체', '미리보기', '설계 연결']}
          active={status}
          onChange={(s) => {
            change(s)
            move(1)
          }}
        />
      </div>
      <div className="ds-count" aria-live="polite">
        총 {filtered.length}개
      </div>
      <div className="paper ds-map">
        {filtered.slice((page - 1) * 12, page * 12).map((s) => (
          <section key={s.id}>
            <code>{label(s.id)}</code>
            <div>
              <small>{s.group}</small>
              <h3>{s.title}</h3>
            </div>
            <div>
              {s.components.map((c) => (
                <a href={'#components/' + c} key={c}>
                  {c}
                </a>
              ))}
            </div>
            <div>
              {s.status === 'preview' ? (
                <a href={'#preview/' + s.id}>
                  <Badge>
                    미리보기 <ArrowRight size={12} />
                  </Badge>
                </a>
              ) : (
                <Badge tone="neutral">설계 연결</Badge>
              )}
              <a
                rel="noreferrer"
                href={'./reference.html#' + s.id}
                target="_blank"
                aria-label={s.id + '번 원본 시안'}
              >
                원본 <ArrowUpRight size={14} />
              </a>
            </div>
          </section>
        ))}
        {!filtered.length && <EmptyState title="검색 조건에 맞는 화면이 없어요" />}
      </div>
      {filtered.length > 12 && (
        <div className="ds-center">
          <Pagination
            page={page}
            total={Math.ceil(filtered.length / 12)}
            onChange={(n) => {
              move(n)
              window.scrollTo(0, 0)
            }}
          />
        </div>
      )}
    </>
  )
}
export function Studio({ page: raw, arg, ...prefs }: Preferences & { page: string; arg?: string }) {
  const page = Object.hasOwn(nav, raw) ? (raw as keyof typeof nav) : 'home'
  const [toast, show] = useState('')
  const timer = useRef<number>(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const notify = (text: string) => {
    show(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(''), 2600)
  }
  function copy(s: string) {
    navigator.clipboard
      .writeText(s)
      .then(() => notify(s + ' 복사 완료'))
      .catch(() => notify('복사 권한을 확인해 주세요.'))
  }
  return (
    <div className="ds">
      <header className="ds-header">
        <div className="ds-container">
          <a className="ds-brand shrink-0" href="#home">
            <img src={mark} width={34} height={34} alt="" />
            Mingle
          </a>
          <nav aria-label="디자인 시스템">
            {Object.entries(nav).map(([key, title]) => (
              <a aria-current={page === key ? 'page' : undefined} href={'#' + key} key={key}>
                {title}
              </a>
            ))}
          </nav>
          <div className="ds-tools">
            <IconButton label={prefs.mode === 'dark' ? '라이트 모드' : '다크 모드'} onClick={prefs.toggle}>
              {prefs.mode === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </IconButton>
            <a href={bookURL} target="_blank" rel="noreferrer">
              <i aria-hidden="true">S</i>Storybook
              <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
      </header>
      <main className="ds-container min-w-0">
        {page === 'home' ? (
          <Overview prefs={prefs} />
        ) : page === 'tokens' ? (
          <Tokens prefs={prefs} copy={copy} />
        ) : page === 'components' ? (
          <>
            <Heading title="컴포넌트" body="입력과 상태를 바꿔보고, 각 요소가 사용되는 화면을 확인하세요." />
            <Gallery arg={arg} prefs={prefs} notify={notify} />
          </>
        ) : page === 'assets' ? (
          <Assets />
        ) : page === 'screens' ? (
          <Screens />
        ) : (
          <Coverage />
        )}
      </main>
      <footer className="ds-container">
        <span>Mingle Design System · 0.1</span>
        <a href="./reference.html#gallery" target="_blank" rel="noreferrer">
          원본 설계 보기 <ArrowUpRight size={14} />
        </a>
      </footer>
      {toast && (
        <div className="ds-flash">
          <Toast onClose={() => show('')}>{toast}</Toast>
        </div>
      )}
    </div>
  )
}
