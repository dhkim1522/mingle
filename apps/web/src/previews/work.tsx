import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Columns3,
  ContactRound,
  FileText,
  Files,
  Folder,
  Hash,
  LockKeyhole,
  Menu,
  MessagesSquare,
  PanelRight,
  Paperclip,
  Plus,
  Search,
  SlidersHorizontal,
  UsersRound,
  X,
} from 'lucide-react'
import { mark } from '@mingle/assets'
import { Avatar, Button, IconButton, Input, Modal, Select } from '@mingle/ui'
import {
  Composer,
  MessageBubble,
  ScheduleItem,
  TaskCard,
  taskLabels,
  type TaskStatus,
} from '@mingle/ui/patterns/work'
import './work.css'

type Tone = 'mint' | 'blue' | 'rose' | 'peach' | 'lilac'
type Task = {
  id: string
  title: string
  team: string
  project: string
  assignee: string
  status: TaskStatus
  dueDate: string
  source?: string
}
type EventItem = { id: string; title: string; date: string; time: string; team: string }
type ChatLine = { id: string; author: string; time: string; text: string; file?: string }
const me = '윤하린'
const people: Record<string, Tone> = {
  한서윤: 'mint',
  이준호: 'blue',
  김하늘: 'peach',
  최지우: 'rose',
  윤하린: 'lilac',
  강지안: 'rose',
  유서진: 'mint',
  박이든: 'blue',
}
const rooms = ['프로덕트팀', '온보딩 준비', '주간 리더 회의', '전사 소식', '디자인 리뷰', '커피 한 잔']
const teams = ['프로덕트팀', '디자인팀']
const projects = ['새 멤버 온보딩', '겨울 캠페인', '리서치']
const today = '2026-12-14'
const welcome: ChatLine[] = [
  {
    author: '한서윤',
    id: 'msg0',
    time: '오전 9:12',
    text: '다음 주에 합류할 동료들을 위한 온보딩 자료예요. 함께 확인해 주세요!',
    file: '신입 온보딩 가이드.pdf',
  },
  { author: me, id: 'msg1', time: '오전 9:24', text: '좋아요! 키트 구성도 같이 볼게요.' },
  {
    author: '이준호',
    id: 'msg2',
    time: '오전 9:26',
    text: '하린님, 이번 주 금요일까지 환영 키트 시안을 정리해 주실 수 있을까요?',
  },
  { author: '한서윤', id: 'msg3', time: '오전 9:28', text: '회의는 금요일 오후 두 시로 잡아둘게요.' },
]
function task(
  id: string,
  title: string,
  project: string,
  assignee: string,
  dueDate: string,
  status: TaskStatus = 'todo',
  team = '프로덕트팀',
): Task {
  return { id, title, project, assignee, status, team, dueDate }
}
const kit = { ...task('kit', '환영 키트 시안 정리', projects[0], me, '2026-12-18'), source: rooms[0] }
const sampleTasks = [
  task('interview', '신규 입사자 인터뷰 준비', projects[0], '한서윤', '2026-12-17'),
  task('files', '지난 분기 자료 모으기', projects[2], '최지우', ''),
  task('image', '캠페인 메인 이미지 제작', projects[1], '김하늘', '2026-12-16', 'doing'),
  task('research', '신규 기능 사용성 인터뷰', projects[2], '이준호', '2026-12-17', 'doing'),
  task('buddy', '버디 담당자 배정', projects[0], '한서윤', '2026-12-14', 'done'),
  task('winter', '겨울 프로모션 일정 확정', projects[1], '최지우', '2026-12-15', 'done'),
  task('design', '캠페인 배너 시안 검토', '브랜드 디자인', '김하늘', '2026-12-18', 'todo', teams[1]),
]
const boardStatuses: TaskStatus[] = ['todo', 'doing', 'done']
const roomMembers = (name: string) =>
  people[name] ? [name, me] : Object.keys(people).slice(0, name === teams[1] ? 6 : 8)
const idForDate = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')

type CalendarProps = {
  month: Date
  onMonth: (value: Date) => void
  tasks: Task[]
  team: string
  events: EventItem[]
  onTask: (value: Task) => void
  onEvent: (value: EventItem) => void
}
function Calendar({ month, onMonth, tasks, team, events, onTask, onEvent }: CalendarProps) {
  const y = month.getFullYear(),
    m = month.getMonth()
  const offset = (new Date(y, m, 1).getDay() + 6) % 7
  const weeks = Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7)
  return (
    <>
      <div className="mw-month">
        <strong>
          {y}년 {m + 1}월
        </strong>
        <IconButton label="이전 달" onClick={() => onMonth(new Date(y, m - 1, 1))}>
          <ChevronLeft size={17} />
        </IconButton>
        <IconButton label="다음 달" onClick={() => onMonth(new Date(y, m + 1, 1))}>
          <ChevronRight size={17} />
        </IconButton>
        <Button size="sm" variant="secondary" onClick={() => onMonth(new Date(2026, 11, 1))}>
          오늘
        </Button>
        <div className="mw-key">
          <span>업무</span>
          <span>일정</span>
          <span>부재</span>
        </div>
      </div>
      <div className="mw-calendar-scroll">
        <div
          className="mw-calendar"
          style={{ gridTemplateRows: '42px repeat(' + weeks + ', minmax(98px,auto))' }}
        >
          {Array.from('월화수목금토일').map((day) => (
            <b key={day}>{day}</b>
          ))}
          {Array.from({ length: weeks * 7 }, (_, i) => {
            const date = new Date(y, m, 1 + i - offset)
            const key = idForDate(date)
            return (
              <div key={key} className="mw-day" data-today={key === today} data-out={date.getMonth() !== m}>
                <time dateTime={key}>{date.getDate()}</time>
                <span className="mw-weekday">{'일월화수목금토'[date.getDay()]}요일</span>
                {tasks
                  .filter((t) => t.dueDate === key)
                  .map((t) => (
                    <ScheduleItem
                      key={t.id}
                      kind="task"
                      done={t.status === 'done'}
                      title={t.title}
                      onClick={() => onTask(t)}
                    />
                  ))}
                {events
                  .filter((event) => event.date === key && event.team === team)
                  .map((event) => (
                    <ScheduleItem
                      key={event.id}
                      kind="event"
                      title={event.time + ' ' + event.title}
                      onClick={() => onEvent(event)}
                    />
                  ))}
                {key === '2026-12-22' && team === teams[0] && (
                  <ScheduleItem kind="absence" title="한서윤 부재" />
                )}
              </div>
            )
          })}
          <p className="mw-month-empty">이 달에 등록된 업무와 일정이 없어요.</p>
        </div>
      </div>
    </>
  )
}

interface EditorProps {
  initial: Task
  projectList: Record<string, string[]>
  editing: boolean
  onClose: () => void
  onSave: (value: Task) => void
  onSource: (room: string) => void
}

function TaskEditor({ initial, projectList, editing, onClose, onSave, onSource }: EditorProps) {
  const [value, setValue] = useState(initial)
  const patch = (change: Partial<Task>) => setValue((current) => ({ ...current, ...change }))
  const heading = editing ? '업무 상세' : '업무 만들기'
  return (
    <aside className="mw-editor" aria-label={heading}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (value.title.trim())
            onSave({ ...value, id: value.id || crypto.randomUUID(), title: value.title.trim() })
        }}
      >
        <div className="mw-editor-top">
          <div>
            <h2>{heading}</h2>
            <IconButton label="작성 패널 닫기" onClick={onClose} type="button">
              <X size={20} />
            </IconButton>
          </div>
          <p>직접 입력한 내용만 {value.team}에 공유해요.</p>
        </div>
        <section className="mw-fields">
          <label>
            제목
            <Input
              autoFocus
              required
              value={value.title}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder="업무 제목을 입력하세요"
            />
          </label>
          <label>
            공개할 팀
            <Select
              value={value.team}
              disabled={editing}
              onChange={(e) => patch({ team: e.target.value, project: '', assignee: '' })}
            >
              {teams.map((t) => (
                <option key={t} value={t}>
                  {t} · {roomMembers(t).length}명
                </option>
              ))}
            </Select>
          </label>
          <label>
            프로젝트
            <Select value={value.project} onChange={(e) => patch({ project: e.target.value })}>
              <option value="">프로젝트 없음</option>
              {projectList[value.team].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>
          </label>
          <label>
            담당자
            <Select value={value.assignee} onChange={(e) => patch({ assignee: e.target.value })}>
              <option value="">담당자 미정</option>
              {roomMembers(value.team).map((name) => (
                <option key={name} value={name}>
                  {name}
                  {name === me ? ' (나)' : ''}
                </option>
              ))}
            </Select>
          </label>
          <label>
            마감일
            <Input type="date" value={value.dueDate} onChange={(e) => patch({ dueDate: e.target.value })} />
          </label>
          {editing && (
            <label>
              상태
              <Select value={value.status} onChange={(e) => patch({ status: e.target.value as TaskStatus })}>
                {boardStatuses.map((s) => (
                  <option key={s} value={s}>
                    {taskLabels[s]}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {value.source && !editing && (
            <div className="mw-note">
              <LockKeyhole size={18} />
              원문과 첨부 파일은 복사하지 않아요. 원문 링크는 대화방 참여자에게만 보여요.
            </div>
          )}
          {value.source && editing && (
            <Button type="button" variant="secondary" onClick={() => onSource(value.source!)}>
              <MessagesSquare size={16} />
              원문 대화 보기
            </Button>
          )}
        </section>
        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" disabled={!value.title.trim()}>
            {editing ? '변경 저장' : '팀에 공유하고 만들기'}
          </Button>
        </footer>
      </form>
    </aside>
  )
}

export function WorkPreview({ id, go }: { id: number; go: (id: number) => void }) {
  const chat = id === 1 || id === 2
  const [tasks, setTasks] = useState(chat ? sampleTasks : [kit, ...sampleTasks])
  const [room, setRoom] = useState(rooms[0])
  const [team, setTeam] = useState(teams[0])
  const [projectList, setProjectList] = useState<Record<string, string[]>>({
    프로덕트팀: projects,
    디자인팀: ['브랜드 디자인'],
  })
  const [project, setProject] = useState('')
  const [person, setPerson] = useState('')
  const [roomSearch, setRoomSearch] = useState('')
  const [search, setSearch] = useState<string | null>(null)
  const [modal, setModal] = useState('')
  const [sidebar, setSidebar] = useState(false)
  const [messages, setMessages] = useState<Record<string, ChatLine[]>>({ 프로덕트팀: welcome })
  const [file, setFile] = useState('')
  const [draft, setDraft] = useState<Task | null>(null)
  const [over, setOver] = useState('')
  const [month, setMonth] = useState(new Date(2026, 11, 1))
  const [events, setEvents] = useState<EventItem[]>([
    { id: 'kit-meeting', team: teams[0], date: '2026-12-18', time: '14:00', title: '키트 회의' },
    { id: 'team-review', team: teams[0], date: '2026-12-24', time: '11:00', title: '팀 회고' },
  ])
  const [event, setEvent] = useState<EventItem | null>(null)
  const [projectName, setProjectName] = useState('')
  const [selected, setSelected] = useState('kit')
  const [announcement, setAnnouncement] = useState('')
  const thread = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLElement | null>(null)
  const example = tasks.some((t) => t.id === kit.id) ? { ...kit, id: '', title: '' } : kit
  const editor = id === 2 ? (draft ?? example) : chat ? null : draft
  const current = messages[room] ?? []
  const filtered = tasks.filter(
    (t) => t.team === team && (!project || project === t.project) && (!person || person === t.assignee),
  )

  function navigate(target: number) {
    setDraft(null)
    setModal('')
    setSidebar(false)
    go(target)
  }
  function selectTeam(next: string) {
    setTeam(next)
    setProject('')
    setPerson('')
    setSidebar(false)
    setDraft(null)
  }
  function openRoom(name: string) {
    setRoom(name)
    setFile('')
    setSearch(null)
    navigate(1)
  }
  function openEditor(next: Task) {
    back.current = document.activeElement as HTMLElement
    setDraft(next)
    if (chat) go(2)
  }
  function closeEditor() {
    setDraft(null)
    if (id === 2) go(1)
    requestAnimationFrame(() => back.current?.focus())
  }
  function newTask(status: TaskStatus = 'todo') {
    openEditor(task(crypto.randomUUID(), '', project, person, '', status, team))
  }
  function saveTask(next: Task) {
    const existing = tasks.some((t) => t.id === next.id)
    setTasks((prev) => (existing ? prev.map((t) => (t.id === next.id ? next : t)) : [next, ...prev]))
    if (!existing || next.team !== team) selectTeam(next.team)
    if (next.dueDate) setMonth(new Date(next.dueDate + 'T12:00:00'))
    setSelected(next.id)
    setDraft(null)
    setAnnouncement(next.title + (existing ? ' 변경 완료' : ' 업무 등록 완료'))
    if (chat) navigate(3)
  }
  function move(t: Task, status: TaskStatus) {
    setTasks((prev) => prev.map((row) => (row.id === t.id ? { ...row, status } : row)))
    setSelected(t.id)
    setAnnouncement(t.title + ' · ' + taskLabels[status] + ' 상태로 변경')
  }
  function attachTask(index: number) {
    openEditor(
      index === 2 && room === rooms[0]
        ? example
        : { ...task(crypto.randomUUID(), '', '', me, '', 'todo', team), source: room },
    )
  }
  function showEvent(item: EventItem | null) {
    setEvent(item)
    setModal(item ? '일정 상세' : '일정 등록')
  }
  function send(text: string) {
    const time = new Date().toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })
    setMessages((prev) => ({
      ...prev,
      [room]: [...current, { id: crypto.randomUUID(), author: me, text, time, file }],
    }))
    setFile('')
    setSearch(null)
    requestAnimationFrame(() => thread.current?.scrollTo({ top: thread.current.scrollHeight }))
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset panels when switching between conversations and the board.
  useEffect(() => {
    setDraft(null)
    setSidebar(false)
  }, [chat])
  const navigation = [
    { name: '대화', Icon: MessagesSquare, target: 1 },
    { name: '업무', Icon: Columns3, target: 3 },
    { name: '구성원', Icon: UsersRound },
    { name: '결재', Icon: Files, target: 7 },
    { name: '근태·휴가', Icon: Clock3, target: 91 },
    { name: '인사', Icon: ContactRound },
    { name: '관리', Icon: SlidersHorizontal, target: 49 },
  ]
  const groupedRooms = [
    ['즐겨찾기', ...rooms.slice(0, 3)],
    ['그룹 대화', ...rooms.slice(3)],
    [
      '개인 대화',
      ...Object.keys(people)
        .filter((name) => name !== me)
        .slice(0, 4),
    ],
  ]
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Delegate Esc from the nested editor and search inputs.
    <div
      className="mw"
      data-panel={!!editor}
      data-sidebar={sidebar}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !modal) {
          if (editor) closeEditor()
          else {
            setSearch(null)
            setSidebar(false)
          }
        }
      }}
    >
      <nav className="mw-rail mg-sidebar mg-navigation" aria-label="업무 공간">
        <img src={mark} width="42" height="42" alt="밍글" />
        {navigation.map(({ name, Icon, target }) => (
          <button
            type="button"
            key={name}
            aria-current={target === (chat ? 1 : 3) ? 'page' : undefined}
            onClick={() => (target ? navigate(target) : setModal(name))}
          >
            <Icon size={22} />
            <span>{name}</span>
          </button>
        ))}
        <div className="mw-profile">
          <IconButton label="알림" onClick={() => setModal('알림')}>
            <Bell size={20} />
          </IconButton>
          <button
            type="button"
            aria-label={me.slice(-2) + ' 내 프로필'}
            onClick={() => setModal('내 프로필')}
          >
            <Avatar name={me} size={42} />
          </button>
        </div>
      </nav>
      {sidebar && (
        <button type="button" className="mw-scrim" aria-label="목록 닫기" onClick={() => setSidebar(false)} />
      )}
      <aside className="mw-list">
        <button type="button" className="mw-company" onClick={() => setModal('스튜디오 봄')}>
          스튜디오 봄<ChevronDown size={17} />
        </button>
        <h2>{chat ? '대화' : '업무'}</h2>
        {chat ? (
          <>
            <label className="mw-search">
              <Search size={18} />
              <input
                aria-label="대화방 찾기"
                placeholder="대화방 찾기"
                value={roomSearch}
                onChange={(e) => setRoomSearch(e.target.value)}
              />
            </label>
            <div className="mw-list-scroll">
              {groupedRooms.map(([label, ...list]) => {
                const found = list.filter((name) => name.includes(roomSearch.trim()))
                return (
                  found.length > 0 && (
                    <section key={label}>
                      <h3>{label}</h3>
                      {found.map((name) => (
                        <button
                          type="button"
                          key={name}
                          aria-pressed={room === name}
                          onClick={() => openRoom(name)}
                        >
                          {people[name] ? (
                            <Avatar name={name} size={32} tone={people[name]} />
                          ) : name === rooms[2] ? (
                            <LockKeyhole size={18} />
                          ) : (
                            <Hash size={18} />
                          )}
                          {name}
                          {name === rooms[0] && <small>3</small>}
                          {name === '한서윤' && <i />}
                        </button>
                      ))}
                    </section>
                  )
                )
              })}
              {!groupedRooms.some(([, ...list]) => list.some((name) => name.includes(roomSearch.trim()))) && (
                <p>대화방이 없어요.</p>
              )}
            </div>
            <button type="button" className="mw-new" onClick={() => setModal('새 대화')}>
              <Plus size={14} />새 대화
            </button>
          </>
        ) : (
          <div className="mw-list-scroll">
            <section>
              <h3>내가 속한 팀</h3>
              {teams.map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={team === name}
                  onClick={() => selectTeam(name)}
                >
                  <UsersRound size={18} />
                  {name}
                  <small>{roomMembers(name).length}</small>
                </button>
              ))}
            </section>
            <section>
              <h3>프로젝트</h3>
              {projectList[team].map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={project === name}
                  onClick={() => {
                    setProject(project === name ? '' : name)
                    setSidebar(false)
                  }}
                >
                  <Folder size={18} />
                  {name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setProjectName('')
                  setModal('새 프로젝트')
                }}
              >
                <Plus size={17} />새 프로젝트
              </button>
            </section>
          </div>
        )}
      </aside>

      <main className="mw-main">
        <header className="mw-top">
          <IconButton className="mw-menu" label="목록 열기" onClick={() => setSidebar(true)}>
            <Menu size={19} />
          </IconButton>
          {chat && !people[room] ? <Hash size={23} /> : <UsersRound size={23} />}
          <h1>{chat ? room : team}</h1>
          {chat && <small>{roomMembers(room).length}명</small>}
          <div className="mw-actions">
            {chat ? (
              <>
                <IconButton label="메시지 검색" onClick={() => setSearch(search === null ? '' : null)}>
                  <Search size={19} />
                </IconButton>
                <IconButton label="참여자 보기" onClick={() => setModal('대화방 구성원')}>
                  <UsersRound size={19} />
                </IconButton>
                <IconButton label="대화방 정보" onClick={() => setModal('대화방 정보')}>
                  <PanelRight size={19} />
                </IconButton>
              </>
            ) : (
              <Button onClick={() => (id === 3 ? newTask() : showEvent(null))}>
                <Plus size={15} />
                {id === 3 ? '업무 만들기' : '일정 등록'}
              </Button>
            )}
          </div>
        </header>
        {chat ? (
          <>
            {search !== null && (
              <div className="mw-find">
                <Input
                  autoFocus
                  placeholder="메시지 검색"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <IconButton label="검색 닫기" onClick={() => setSearch(null)}>
                  <X size={18} />
                </IconButton>
              </div>
            )}
            <div className="mw-thread" ref={thread} key={room} role="log" aria-label="대화 내용">
              <div className="mw-date">2026년 12월 14일 월요일</div>
              {current.map(
                ({ id: messageId, author, time, text, file: attachment }, i) =>
                  text.includes(search ?? '') && (
                    <MessageBubble
                      key={messageId}
                      time={time}
                      author={author}
                      mine={author === me}
                      tone={people[author]}
                      actions={
                        <>
                          {attachment && (
                            <button type="button" className="mw-file" onClick={() => setModal(attachment)}>
                              <FileText size={22} />
                              <span>
                                {attachment}
                                <small>PDF · 2.4 MB</small>
                              </span>
                            </button>
                          )}
                          {i === 2 && room === rooms[0] && (
                            <button type="button" className="mw-task-link" onClick={() => attachTask(i)}>
                              업무 만들기
                            </button>
                          )}
                        </>
                      }
                    >
                      {text || '파일을 공유했어요.'}
                    </MessageBubble>
                  ),
              )}
              {!current.some((msg) => msg.text.includes(search ?? '')) && (
                <p>{search ? '검색 결과가 없어요.' : '첫 메시지를 보내보세요.'}</p>
              )}
            </div>
            <div className="mw-compose">
              {file && (
                <button type="button" onClick={() => setFile('')}>
                  {file} <X size={14} />
                </button>
              )}
              <Composer
                key={room}
                onSend={send}
                placeholder={room + '에 메시지 보내기'}
                canSendEmpty={!!file}
                tools={
                  <IconButton
                    label="예시 파일 첨부"
                    onClick={() => setFile(file ? '' : '신입 온보딩 가이드.pdf')}
                  >
                    <Paperclip size={19} />
                  </IconButton>
                }
              />
            </div>
          </>
        ) : (
          <div className="mw-work">
            <div className="mw-tools">
              <div>
                <button type="button" aria-pressed={id === 3} onClick={() => navigate(3)}>
                  <Columns3 size={17} />
                  보드
                </button>
                <button type="button" aria-pressed={id === 4} onClick={() => navigate(4)}>
                  <CalendarDays size={17} />
                  캘린더
                </button>
              </div>
              <div>
                <Select
                  aria-label="프로젝트 필터"
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                >
                  <option value="">프로젝트 전체</option>
                  {projectList[team].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </Select>
                <Select aria-label="담당자 필터" value={person} onChange={(e) => setPerson(e.target.value)}>
                  <option value="">담당자 전체</option>
                  {roomMembers(team).map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </Select>
              </div>
            </div>
            {id === 3 ? (
              // biome-ignore lint/a11y/noStaticElementInteractions: The drag highlight is cleared here. Keyboard users have a status selector on each card.
              <div className="mw-board" onDragEnd={() => setOver('')}>
                {boardStatuses.map((status) => {
                  const column = filtered.filter((t) => t.status === status)
                  return (
                    // biome-ignore lint/a11y/noStaticElementInteractions: Drop target with equivalent per-card native select.
                    <section
                      key={status}
                      data-state={status}
                      data-over={over === status}
                      onDragOver={(e) => {
                        e.preventDefault()
                        setOver(status)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        setOver('')
                        const t = filtered.find((row) => row.id === e.dataTransfer.getData('text/plain'))
                        if (t) move(t, status)
                      }}
                    >
                      <header>
                        <b>{taskLabels[status]}</b>
                        {column.length}
                        <IconButton
                          label={taskLabels[status] + '에 업무 추가'}
                          onClick={() => newTask(status)}
                        >
                          <Plus size={18} />
                        </IconButton>
                      </header>
                      {column.map((t) => (
                        <TaskCard
                          key={t.id}
                          {...t}
                          selected={t.id === selected}
                          projectTone={
                            t.project === projects[1] ? 'peach' : t.project === projects[2] ? 'blue' : 'lilac'
                          }
                          tone={people[t.assignee]}
                          onOpen={() => openEditor(t)}
                          onStatusChange={(s) => move(t, s)}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', t.id)
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                        />
                      ))}
                      <button type="button" onClick={() => newTask(status)}>
                        <Plus size={14} />
                        업무 추가
                      </button>
                    </section>
                  )
                })}
              </div>
            ) : (
              <Calendar
                month={month}
                onMonth={setMonth}
                tasks={filtered}
                events={events}
                team={team}
                onEvent={showEvent}
                onTask={openEditor}
              />
            )}
          </div>
        )}
        <span className="mw-announce" role="status">
          {announcement}
        </span>
      </main>
      {editor && (
        <TaskEditor
          key={editor.id}
          initial={editor}
          editing={tasks.some((t) => t.id === editor.id)}
          projectList={projectList}
          onClose={closeEditor}
          onSave={saveTask}
          onSource={openRoom}
        />
      )}
      <Modal
        open={!!modal}
        title={modal}
        onOpenChange={(next) => {
          if (!next) setModal('')
        }}
      >
        <div className="mw-pop">
          {['대화방 구성원', '구성원', '새 대화'].includes(modal) &&
            (modal === '대화방 구성원' ? roomMembers(room) : Object.keys(people)).map((name) =>
              name === me ? (
                <span key={name}>{name} (나)</span>
              ) : (
                <button type="button" key={name} onClick={() => openRoom(name)}>
                  <Avatar name={name} tone={people[name]} />
                  {name}
                  <MessagesSquare size={16} />
                </button>
              ),
            )}
          {modal === '대화방 정보' && (
            <>
              <strong>
                {room} · {roomMembers(room).length}명
              </strong>
              <Button onClick={() => setModal('대화방 구성원')}>구성원 보기</Button>
            </>
          )}
          {modal === '내 프로필' && (
            <>
              <Avatar name={me} />
              <b>{me}</b>
              <p>스튜디오 봄 · 프로덕트팀</p>
            </>
          )}
          {modal === '인사' && (
            <>
              <p>인사 담당자 전용 메뉴는 고객사 관리에서 열 수 있어요.</p>
              <Button onClick={() => navigate(49)}>고객사 관리로 이동</Button>
            </>
          )}
          {modal === '스튜디오 봄' && <Button onClick={() => navigate(49)}>고객사 관리</Button>}
          {modal === '알림' && (
            <Button variant="secondary" onClick={() => navigate(7)}>
              확인할 결재가 있어요
            </Button>
          )}
          {modal.endsWith('.pdf') && (
            <>
              <strong>신입 온보딩 가이드 · 예시</strong>
              <p>첫날은 팀 소개와 장비 수령 후 버디와 함께 업무 환경을 설정해요.</p>
            </>
          )}
          {modal === '새 프로젝트' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const name = projectName.trim()
                setProjectList({ ...projectList, [team]: [...projectList[team], name] })
                setProject(name)
                setModal('')
                setSidebar(false)
              }}
            >
              <Input
                required
                placeholder="프로젝트 이름"
                aria-label="프로젝트 이름"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
              />
              <Button
                type="submit"
                disabled={!projectName.trim() || projectList[team].includes(projectName.trim())}
              >
                프로젝트 만들기
              </Button>
            </form>
          )}
          {modal.startsWith('일정') && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const value = {
                  id: event?.id ?? crypto.randomUUID(),
                  title: String(data.get('title')).trim(),
                  date: String(data.get('date')),
                  time: String(data.get('time')),
                  team,
                }
                if (!value.title) return
                setEvents(event ? events.map((row) => (row === event ? value : row)) : [...events, value])
                setMonth(new Date(value.date + 'T12:00:00'))
                setModal('')
              }}
            >
              <label>
                일정 제목
                <Input required name="title" defaultValue={event?.title} />
              </label>
              <label>
                날짜
                <Input required name="date" type="date" defaultValue={event?.date ?? idForDate(month)} />
              </label>
              <label>
                시작 시각
                <Input required name="time" type="time" defaultValue={event?.time ?? '14:00'} />
              </label>
              <Button type="submit">{event ? '변경 저장' : '일정 저장'}</Button>
            </form>
          )}
        </div>
      </Modal>
    </div>
  )
}
