import { useId, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Clock3,
  ContactRound,
  FileText,
  Files,
  FolderClosed,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LockKeyhole,
  MailPlus,
  MessagesSquare,
  Palette,
  PanelsTopLeft,
  PencilLine,
  Plus,
  Send,
  ShieldCheck,
  UsersRound,
  WifiOff,
} from 'lucide-react'
import { themes, type Theme } from '@mingle/themes'
import { mark } from '@mingle/assets'
import {
  Avatar,
  Badge,
  Button,
  DataTable,
  IconButton,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  ThemePicker,
} from '@mingle/ui'
import { ApprovalLine, AttendanceCard, ManagementLayout, OrgTree } from '@mingle/ui/patterns/people'
import './people.css'

type PreviewProps = {
  selectedTheme?: Theme
  applyTheme?: (t: Theme) => void
  id: number
  go: (id: number) => void
}
const company = '스튜디오 봄'

function Notice({ children, warning = false }: { children: ReactNode; warning?: boolean }) {
  return (
    <p className="mg-pp-notice" data-warning={warning}>
      {warning ? <ShieldCheck size={19} aria-hidden /> : <CalendarCheck size={19} aria-hidden />}
      <span>{children}</span>
    </p>
  )
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="mg-pp-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const leave = {
  title: '윤하린님의 연차 신청',
  author: '윤하린',
  team: '프로덕트팀',
  ref: '042',
  detail: '2026년 12월 23일 (수) · 1일',
}
const purchase = {
  title: '신입 사원 키트 구매 요청',
  author: '한서윤',
  team: '프로덕트팀',
  ref: '043',
  detail: '환영 키트 3세트 · 150,000원',
}
const requests = [leave, purchase]
type Decision = { result: 'approved' | 'rejected'; reason: string }
const inbox = [
  { id: 'new', icon: PencilLine, label: '새 기안' },
  { id: 'pending', icon: Inbox, label: '내가 결재할 문서' },
  { id: 'sent', icon: Send, label: '내가 올린 문서' },
  { id: 'draft', icon: FileText, label: '임시 저장' },
  { id: 'history', icon: CircleCheck, label: '결재한 문서' },
]

function ApprovalPreview({ go }: Pick<PreviewProps, 'go'>) {
  const formId = useId()
  const [doc, setDoc] = useState(leave)
  const [decisions, decide] = useState<Record<string, Decision>>({})
  const [dialog, setDialog] = useState('')
  const [reason, setReason] = useState('')
  const [draft, setDraft] = useState('')
  const [subject, setSubject] = useState('')
  const decision = decisions[doc.ref]
  const pending = requests.filter((item) => !decisions[item.ref])
  const close = () => {
    setDialog('')
    setReason('')
  }
  const show = (id: string) => {
    if (id === 'new') setSubject('')
    if (id === 'draft') setSubject(draft)
    setDialog(id)
  }
  const choose = (item: typeof leave) => {
    setDoc(item)
    close()
  }
  const process = (result: Decision['result']) => {
    if (decision || (result === 'rejected' && !reason.trim())) return
    decide({ ...decisions, [doc.ref]: { result, reason: reason.trim() } })
    close()
  }
  const labels: Record<string, string> = {
    approve: '최종 승인',
    reject: '반려 사유',
    alert: '알림',
    team: '프로덕트팀 구성원',
    ...Object.fromEntries(inbox.map((item) => [item.id, item.label])),
  }
  const list = dialog === 'history' ? requests.filter((item) => decisions[item.ref]) : pending
  const note = doc === leave ? '승인하면 신청자의 연차 1일이 차감돼요.' : '승인하면 구매 요청이 완료돼요.'
  return (
    <div className="mg-pp-approval">
      <nav className="mg-pp-rail mg-sidebar mg-navigation" aria-label="업무 공간">
        <img src={mark} alt="밍글" width={40} height={40} />
        <button type="button" onClick={() => go(1)}>
          <MessagesSquare />
          대화
        </button>
        <button type="button" onClick={() => go(3)}>
          <PanelsTopLeft />
          업무
        </button>
        <button type="button" onClick={() => show('team')}>
          <UsersRound />
          구성원
        </button>
        <button type="button" aria-current="page" onClick={() => show('pending')}>
          <Files />
          결재
        </button>
        <button type="button" onClick={() => go(91)}>
          <Clock3 />
          근태·휴가
        </button>
        <IconButton label="알림" onClick={() => show('alert')}>
          <Bell size={20} />
        </IconButton>
        <Avatar name="김하늘" size={40} tone="peach" />
      </nav>
      <nav aria-label="결재함" className="mg-pp-mailboxes">
        <strong>{company}</strong>
        <h2>결재</h2>
        <Select
          aria-label="결재함 메뉴"
          className="mg-pp-mail-select"
          value=""
          onChange={(event) => show(event.target.value)}
        >
          <option value="" disabled>
            결재함 · 결재 대기 {pending.length}건
          </option>
          {inbox.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </Select>
        {inbox.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            onClick={() => show(id)}
            aria-current={id === (decision ? 'history' : 'pending') ? 'page' : undefined}
          >
            <Icon size={19} aria-hidden />
            {label}
            {id === 'pending' && <b>{pending.length}</b>}
          </button>
        ))}
      </nav>
      <section className="mg-pp-document" aria-label="결재 문서">
        <header className="mg-pp-head">
          <h1>{doc === leave ? '휴가 신청서' : '일반 기안'}</h1>
          <span>MG-2026-{doc.ref}</span>
          <div>
            <Avatar name="김하늘" size={34} tone="peach" />
            김하늘 · 결재자
          </div>
        </header>
        <div className="mg-pp-document-flow">
          <div className="mg-pp-section-title">
            <h2>{doc.title}</h2>
            <Badge tone={!decision ? 'accent' : decision.result === 'approved' ? 'success' : 'danger'}>
              {!decision ? '결재 중' : decision.result === 'approved' ? '승인 완료' : '반려'}
            </Badge>
          </div>
          <Facts
            rows={[
              ['기안자', doc.author + ' · ' + doc.team],
              ['신청 일시', '2026년 12월 14일 오전 9:32'],
              [doc === leave ? '휴가 기간' : '구매 내용', doc.detail],
              ['결재 순서', '1 / 1 김하늘 · 프로덕트팀 리드'],
            ]}
          />
          <h3>진행 이력</h3>
          <ApprovalLine
            steps={[
              { name: doc.author, role: '기안자', status: 'submitted', time: '오전 9:32' },
              {
                name: '김하늘',
                role: decision ? '최종 결재자' : '내 결재 차례',
                status: decision?.result ?? 'pending',
                time: decision ? '오전 10:14' : undefined,
              },
            ]}
          />
          <div role="status">
            <Notice>
              {!decision
                ? '최종 결재 단계예요. ' + note
                : decision.result === 'approved'
                  ? '최종 승인했어요. ' +
                    (doc === leave ? '신청자의 잔여 연차는 7일이에요.' : '구매 요청을 처리했어요.')
                  : '반려 사유 · ' + decision.reason}
            </Notice>
          </div>
        </div>
        <footer className="mg-pp-actions">
          {decision ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  decide({})
                  choose(leave)
                }}
              >
                시안 초기화
              </Button>
              <Button onClick={() => show('history')}>결재한 문서</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => show('reject')}>
                반려
              </Button>
              <Button onClick={() => show('approve')}>최종 승인</Button>
            </>
          )}
        </footer>
      </section>
      <Modal
        open={!!dialog}
        onOpenChange={(open) => {
          if (!open) close()
        }}
        title={labels[dialog] ?? '결재'}
      >
        <div className="mg-pp-modal">
          {dialog === 'approve' && (
            <>
              <p>{doc.title}을 승인할까요?</p>
              <Notice>{note}</Notice>
              <Button onClick={() => process('approved')}>승인 확정</Button>
            </>
          )}
          {dialog === 'reject' && (
            <>
              <label htmlFor={formId + '-0'}>
                기안자에게 보낼 사유
                <Textarea
                  id={formId + '-0'}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="반려 사유를 작성해 주세요"
                  rows={3}
                  maxLength={300}
                />
              </label>
              <Button variant="danger" disabled={!reason.trim()} onClick={() => process('rejected')}>
                반려 확정
              </Button>
            </>
          )}
          {['pending', 'history', 'alert'].includes(dialog) &&
            (list.length ? (
              list.map((item) => (
                <Button key={item.ref} variant="secondary" onClick={() => choose(item)}>
                  {item.title}
                  <ChevronRight size={16} />
                </Button>
              ))
            ) : (
              <p>표시할 문서가 없어요.</p>
            ))}
          {dialog === 'sent' && (
            <Facts
              rows={[
                ['팀 워크숍 신청', '승인 완료'],
                ['회의실 변경 안내', '결재 중'],
              ]}
            />
          )}
          {dialog === 'team' && (
            <OrgTree
              nodes={[
                {
                  id: 'team',
                  name: '프로덕트팀',
                  children: ['윤하린', '한서윤', '김하늘'].map((name) => ({ id: name, name })),
                },
              ]}
            />
          )}
          {(dialog === 'new' || dialog === 'draft') && (
            <>
              <label htmlFor={formId + '-1'}>
                기안 제목
                <Input
                  id={formId + '-1'}
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  maxLength={70}
                  placeholder="문서 제목"
                />
              </label>
              <p>시안에서 작성한 제목은 임시 저장함에서 확인할 수 있어요.</p>
              <Button
                disabled={!subject.trim()}
                onClick={() => {
                  setDraft(subject.trim())
                  close()
                }}
              >
                임시 저장
              </Button>
            </>
          )}
        </div>
      </Modal>
    </div>
  )
}

const attendance = [
  { id: 91, title: '출근 전', state: 'before', time: '08:58', icon: Clock3, next: 92 },
  { id: 92, title: '근무 중', state: 'working', time: '18:08', icon: CalendarDays, next: 93 },
  { id: 93, title: '퇴근 완료', state: 'done', time: '18:08', icon: CircleCheck, next: 93 },
  { id: 94, title: '연결이 끊긴 경우', state: 'checking', time: '08:59', icon: WifiOff, next: 92 },
] as const

function MobilePreview({ id, go }: PreviewProps) {
  const item = attendance.find((entry) => entry.id === id) ?? attendance[0]
  const [history, setHistory] = useState(false)
  return (
    <div className="mg-pp-mobile">
      <section className="mg-pp-phone" aria-label="출퇴근 기록">
        <header>
          <img src={mark} alt="밍글" width={36} height={36} />
          <strong>{company}</strong>
          <Avatar name="윤하린" size={38} />
        </header>
        <AttendanceCard
          state={item.state}
          date="12월 14일 월요일 · 서울"
          time={item.time}
          location="고정 · 외근"
          start={id === 92 || id === 93 ? '08:58' : undefined}
          end={id === 93 ? item.time : undefined}
          onAction={() => (id === 93 ? setHistory(true) : go(item.next))}
          onAlternate={() => go(id === 91 ? 94 : 91)}
        />
      </section>
      <aside>
        <Badge>모바일 웹 제안 · 390 × 844</Badge>
        <h1>{id === 94 ? '연결 복구와 기록 확인' : '외근 ' + item.title}</h1>
        <p>
          휴대폰에서도 현재 회사와 근무 상태를 먼저 확인해요. 기록은 서버가 확인한 시각을 기준으로 표시해요.
        </p>
        <nav aria-label="근태 예시">
          {attendance.map(({ id: value, title, icon: Icon }) => (
            <button
              type="button"
              key={value}
              aria-current={value === id ? 'page' : undefined}
              onClick={() => go(value)}
              disabled={id === value}
            >
              <Icon size={19} aria-hidden />
              {title}
              {value === id ? <Badge>현재 시안</Badge> : <ChevronRight size={18} />}
            </button>
          ))}
        </nav>
      </aside>
      <Modal open={history} onOpenChange={setHistory} title="내 기록 확인">
        <div className="mg-pp-modal">
          <Facts
            rows={[
              ['근무일', '12월 14일 월요일'],
              ['근무 장소', '외근'],
              ['출근', '08:58'],
              ['퇴근', '18:08'],
            ]}
          />
          <Button onClick={() => setHistory(false)}>확인</Button>
        </div>
      </Modal>
    </div>
  )
}

const policyOptions = [
  {
    id: 'work',
    label: '근무 형태',
    icon: <Clock3 size={20} />,
    choices: ['고정 출퇴근', '시차·유연근무', '재택·외근', '교대·야간'],
  },
  {
    id: 'leave',
    label: '휴가 기준',
    icon: <CalendarDays size={20} />,
    choices: ['하루', '반차', '시간 단위', '반반차'],
  },
  {
    id: 'approval',
    label: '결재 정책',
    icon: <Files size={20} />,
    choices: ['순차 결재', '참조·열람', '금액별 결재선', '병렬 합의', '대결·위임'],
  },
]
const adminNav = [
  { id: 'home', label: '관리 홈', icon: <LayoutDashboard size={20} /> },
  { id: 'org', label: '조직·계정', icon: <UsersRound size={20} /> },
  { id: 'role', label: '역할 관리', icon: <ShieldCheck size={20} /> },
  ...policyOptions,
  { id: 'hr', label: '인사 기록', icon: <ContactRound size={20} /> },
  { id: 'contracts', label: '계약 문서', icon: <FolderClosed size={20} /> },
  { id: 'theme', label: '테마', icon: <Palette size={20} /> },
  { id: 'log', label: '변경 이력', icon: <ListChecks size={20} /> },
]
const teams = [
  { id: 'product', name: '프로덕트팀', count: 8 },
  { id: 'design', name: '디자인팀', count: 6 },
  { id: 'dev', name: '개발팀', count: 16 },
  { id: 'biz', name: '사업팀', count: 6 },
  { id: 'ops', name: '경영지원팀', count: 4 },
]
const rootOrg = [{ id: 'all', name: company, count: 40, children: teams }]
const initialPolicy = policyOptions.flatMap((option) => option.choices.slice(0, 3))
const activeLabels = (items: string[], active: string[]) => items.filter((value) => active.includes(value))

function Summary({ cards }: { cards: [string, string, () => void][] }) {
  return (
    <div className="mg-pp-summary">
      {cards.map(([label, value, onClick]) => (
        <button type="button" key={label} onClick={onClick}>
          <span>
            {label}
            <ChevronRight size={16} aria-hidden />
          </span>
          <strong>{value}</strong>
        </button>
      ))}
    </div>
  )
}

// Deterministic timestamps for the local review sequence.
function demoTime(index: number) {
  const minute = 9 * 60 + index
  return String(Math.floor(minute / 60) % 24).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
}

function AdminPreview({ go, selectedTheme, applyTheme }: Omit<PreviewProps, 'id'>) {
  const formId = useId()
  const [panel, setPanel] = useState('')
  const [policies, setPolicies] = useState(initialPolicy)
  const [selected, setSelected] = useState(policies)
  const [review, setReview] = useState(false)
  const [team, setTeam] = useState('all')
  const [invites, setInvites] = useState(['sua@example.com', 'jimin@example.com'])
  const [localTheme, setLocalTheme] = useState<Theme>()
  const theme = selectedTheme ?? localTheme
  const setTheme = applyTheme ?? setLocalTheme
  const [candidate, setCandidate] = useState<Theme>('lilac')
  const [log, setLog] = useState(['근무 정책 변경', '테마 변경', '구성원 초대'])
  const [lead, setLead] = useState(true)
  const open = (id: string) => {
    setSelected(policies)
    setCandidate(theme ?? 'lilac')
    setReview(false)
    setPanel(id === 'home' ? '' : id)
  }
  const record = (event: string) => {
    setLog([event, ...log])
    setPanel('')
  }
  const policy = policyOptions.find((item) => item.id === panel)
  const changed = policy?.choices.filter((item) => selected.includes(item) !== policies.includes(item)) ?? []
  const currentTeam = teams.find((item) => item.id === team)
  const caption =
    panel === 'invite' ? '구성원 초대' : (adminNav.find((item) => item.id === panel)?.label ?? '고객사 관리')
  return (
    <div className="mg-pp-admin" data-theme={theme}>
      <ManagementLayout
        variant="admin"
        items={adminNav}
        activeId={panel || 'home'}
        scope={company}
        onSelect={open}
        onExit={() => go(1)}
      >
        <header className="mg-pp-head">
          <h1>관리 홈</h1>
          <span>{company}</span>
          <div>
            <Badge>인사·관리 권한 예시</Badge>
          </div>
        </header>
        <div className="mg-pp-console">
          <div>
            <h2>{company} 관리</h2>
            <p>멤버를 초대하거나 이 워크스페이스의 업무 규칙을 변경하세요.</p>
          </div>
          <Summary
            cards={[
              ['활성 구성원', '40명', () => open('org')],
              ['소속 팀', '5개', () => open('org')],
              ['초대 대기', invites.length + '건', () => open('invite')],
              ['현재 테마', themes[theme ?? 'lilac'].name, () => open('theme')],
            ]}
          />
          <div className="mg-pp-section-title">
            <h3>업무 정책</h3>
            <Button onClick={() => open('invite')}>
              <MailPlus size={17} />
              구성원 초대
            </Button>
          </div>
          <div className="mg-pp-rows">
            {policyOptions.map(({ id, label, choices, icon }) => {
              const active = activeLabels(choices, policies)
              return (
                <button type="button" key={id} onClick={() => open(id)}>
                  <span className="mg-pp-glyph">{icon}</span>
                  <span>
                    <b>{label}</b>
                    <small>{active.join(' · ')}</small>
                  </span>
                  <Badge>{active.length}개 사용</Badge>
                  <ChevronRight size={19} />
                </button>
              )
            })}
          </div>
          <Notice>변경 이력에서 적용한 사람과 적용 시점을 확인할 수 있어요.</Notice>
        </div>
      </ManagementLayout>
      <Modal
        open={!!panel}
        onOpenChange={(v) => {
          if (!v) setPanel('')
        }}
        title={review ? '정책 변경 검토' : caption}
      >
        <div className="mg-pp-modal">
          {policy &&
            (review ? (
              <>
                <Facts rows={changed.map((name) => [name, selected.includes(name) ? '사용' : '미사용'])} />
                <p>새로 등록하는 기록부터 적용해요. 기존 기록은 유지돼요.</p>
                <div className="mg-pp-actions">
                  <Button variant="secondary" onClick={() => setReview(false)}>
                    다시 선택
                  </Button>
                  <Button
                    onClick={() => {
                      setPolicies(selected)
                      record(policy.label + ' 변경')
                    }}
                  >
                    변경 적용
                  </Button>
                </div>
              </>
            ) : (
              <>
                {policy.choices.map((name) => (
                  <div key={name} className="mg-pp-toggle-row">
                    <span>{name}</span>
                    <Switch
                      label={name}
                      checked={selected.includes(name)}
                      onCheckedChange={(on) =>
                        setSelected(on ? [...selected, name] : selected.filter((item) => item !== name))
                      }
                    />
                  </div>
                ))}
                <Button
                  disabled={!changed.length || !activeLabels(policy.choices, selected).length}
                  onClick={() => setReview(true)}
                >
                  변경 내용 확인
                </Button>
              </>
            ))}
          {panel === 'org' && (
            <>
              <OrgTree nodes={rootOrg} selectedId={team} onSelect={setTeam} />
              <p role="status">
                {currentTeam?.name ?? company} · 활성 구성원 {currentTeam?.count ?? 40}명
              </p>
              <Button
                onClick={() => {
                  if (!currentTeam) setTeam('product')
                  open('invite')
                }}
              >
                구성원 초대
              </Button>
            </>
          )}
          {panel === 'invite' && (
            <>
              <p>대기 중인 초대 {invites.length}건 · 시안에서는 가상 주소만 사용해요.</p>
              {invites.map((email) => (
                <div key={email} className="mg-pp-toggle-row">
                  <span>{email}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={email + ' 초대 취소'}
                    onClick={() => {
                      setInvites(invites.filter((item) => item !== email))
                      setLog(['초대 취소', ...log])
                    }}
                  >
                    취소
                  </Button>
                </div>
              ))}
              <label htmlFor={formId + '-2'}>
                소속 팀
                <Select
                  id={formId + '-2'}
                  value={currentTeam?.id ?? 'product'}
                  onChange={(e) => setTeam(e.target.value)}
                >
                  {teams.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                onClick={() => {
                  setInvites([...invites, 'sample' + log.length + '@example.com'])
                  record((currentTeam?.name ?? '프로덕트팀') + ' 구성원 초대')
                }}
              >
                가상 구성원 초대
              </Button>
            </>
          )}
          {panel === 'role' && (
            <>
              <p>이준호 · 프로덕트팀</p>
              <div className="mg-pp-toggle-row">
                팀장
                <Switch
                  label="팀장"
                  checked={lead}
                  onCheckedChange={(on) => {
                    setLead(on)
                    setLog(['팀장 권한 ' + (on ? '부여' : '해제'), ...log])
                  }}
                />
              </div>
              <p>팀장 권한만 변경돼요. 인사 권한은 별도로 부여해요.</p>
            </>
          )}
          {panel === 'theme' && (
            <>
              <ThemePicker value={candidate} onChange={setCandidate} />
              <div data-theme={candidate}>
                <Notice>{themes[candidate].name} 테마 미리보기</Notice>
              </div>
              <Button
                onClick={() => {
                  setTheme(candidate)
                  record('테마 변경 · ' + themes[candidate].name)
                }}
              >
                테마 적용
              </Button>
            </>
          )}
          {panel === 'hr' && (
            <>
              <Facts
                rows={[
                  ['이름', '한서윤'],
                  ['소속', '프로덕트팀'],
                  ['재직 상태', '재직'],
                  ['입사일', '2025. 03. 04'],
                ]}
              />
              <Button onClick={() => open('contracts')}>계약 문서 보기</Button>
            </>
          )}
          {panel === 'contracts' && (
            <>
              <p>한서윤 · 인사 담당자 전용</p>
              <Facts
                rows={[
                  ['근로계약서.pdf', '확인 완료'],
                  ['계약 변경 부속서.pdf', '검사 중'],
                ]}
              />
              <Button variant="secondary" onClick={() => open('hr')}>
                인사 기록 보기
              </Button>
            </>
          )}
          {panel === 'log' && (
            <DataTable
              caption="회사 변경 이력"
              columns={['시각', '작업자', '확정한 변경']}
              rows={log.map((entry, i) => [demoTime(log.length - i - 1), '윤하린', entry])}
            />
          )}
        </div>
      </Modal>
    </div>
  )
}

const platformNav = [
  { id: 'list', label: '고객사 목록', icon: <LayoutDashboard size={20} /> },
  { id: 'new', label: '고객사 등록', icon: <Plus size={20} /> },
  { id: 'scope', label: '고객사 선택', icon: <UsersRound size={20} /> },
  { id: 'audit', label: '운영 기록', icon: <ListChecks size={20} /> },
]
function PlatformPreview({ go }: Pick<PreviewProps, 'go'>) {
  const formId = useId()
  const [panel, open] = useState('')
  const [tenant, select] = useState(company)
  const [tenants, add] = useState([company])
  const [name, setName] = useState('')
  const [reason, setReason] = useState('')
  const [log, setLog] = useState(['플랫폼 운영 시작'])
  const record = (action: string) => setLog([action, ...log])
  const close = () => {
    if (panel === 'data') record(tenant + ' · 접근 종료')
    setReason('')
    open('')
  }
  const titles: Record<string, string> = {
    data: '고객사 접근 중',
    exit: '플랫폼 운영 종료',
    ...Object.fromEntries(platformNav.map((item) => [item.id, item.label])),
  }
  return (
    <>
      <ManagementLayout
        variant="platform"
        items={platformNav}
        activeId={panel || 'list'}
        scope="슈퍼 관리자"
        onSelect={(id) => open(id === 'list' ? '' : id)}
        onExit={() => open('exit')}
      >
        <header className="mg-pp-head">
          <h1>플랫폼 운영</h1>
          <div>
            <Badge tone="warning">슈퍼 관리자</Badge>
          </div>
        </header>
        <div className="mg-pp-console">
          <div>
            <h2>고객사 관리 현황</h2>
            <p>모든 고객사를 관리하는 소유자 전용 화면입니다. 한 번에 한 고객사를 선택하세요.</p>
          </div>
          <Summary
            cards={[
              ['운영 중인 고객사', tenants.length + '곳', () => open('scope')],
              ['활성 구성원', '40명', () => open('scope')],
              ['초대 대기', tenants.length + 1 + '건', () => open('scope')],
            ]}
          />
          <div className="mg-pp-section-title">
            <h3>고객사 목록</h3>
            <Button onClick={() => open('new')}>
              <Plus size={16} />
              고객사 등록
            </Button>
          </div>
          <div className="mg-pp-tenants">
            {tenants.map((item, i) => (
              <button
                type="button"
                key={item}
                onClick={() => {
                  select(item)
                  open('scope')
                }}
              >
                <span>
                  <Building2 size={20} />
                  {item}
                </span>
                <span>{i === 0 ? 40 : 0}명</span>
                <Badge tone="success">운영 중</Badge>
                <span>
                  선택하고 접근하기 <ArrowRight size={16} />
                </span>
              </button>
            ))}
          </div>
          <Notice warning>
            고객사 관리자의 별도 승인 없이 접근할 수 있습니다. 대상과 사유, 열람·변경 내역을 운영 기록에
            남깁니다.
          </Notice>
          <div>
            <Button variant="secondary" onClick={() => open('audit')}>
              운영 기록 보기
            </Button>
          </div>
        </div>
      </ManagementLayout>
      <Modal
        open={!!panel}
        title={titles[panel] ?? '플랫폼 운영'}
        onOpenChange={(v) => {
          if (!v) close()
        }}
      >
        <div className="mg-pp-modal">
          {panel === 'scope' && (
            <>
              <label htmlFor={formId + '-3'}>
                접근 대상
                <Select id={formId + '-3'} value={tenant} onChange={(e) => select(e.target.value)}>
                  {tenants.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </Select>
              </label>
              <label htmlFor={formId + '-4'}>
                접근 사유
                <Input
                  id={formId + '-4'}
                  value={reason}
                  maxLength={100}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="지원 목적을 입력하세요"
                />
              </label>
              <p>
                시안에서는 소유자 비밀번호 재확인을 완료한 것으로 가정해요. 실제 비밀번호는 입력하지 마세요.
              </p>
              <Button
                disabled={!reason.trim()}
                onClick={() => {
                  setLog([tenant + ' · 자료 목록 열람', tenant + ' · 접근 시작 · ' + reason.trim(), ...log])
                  open('data')
                }}
              >
                운영 세션 열기
              </Button>
            </>
          )}
          {panel === 'data' && (
            <>
              <strong>{tenant} · 전체 접근</strong>
              <Notice warning>
                슈퍼 관리자 본인 이름으로 기록됩니다. 다른 사람의 결재나 서명은 대신할 수 없어요.
              </Notice>
              {tenant === company ? (
                <Facts
                  rows={[
                    ['대화', '1:1 업무 요청'],
                    ['업무', '환영 키트 시안 정리'],
                    ['결재', '휴가 신청서'],
                    ['인사·계약', '근로계약서.pdf'],
                  ]}
                />
              ) : (
                <p>등록된 업무 자료가 없습니다.</p>
              )}
              <Button
                onClick={() => {
                  close()
                  open('audit')
                }}
              >
                접근 종료 후 기록 확인
              </Button>
            </>
          )}
          {panel === 'audit' && (
            <DataTable
              caption="운영 기록"
              columns={['시각', '작업자', '작업']}
              rows={log.map((item, i) => [demoTime(log.length - i - 1), '플랫폼 소유자', item])}
            />
          )}
          {panel === 'new' && (
            <>
              <label htmlFor={formId + '-5'}>
                가상 고객사 이름
                <Input
                  id={formId + '-5'}
                  value={name}
                  maxLength={20}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="워크스페이스 이름"
                />
              </label>
              <p>
                {tenants.includes(name.trim())
                  ? '이미 등록한 이름입니다.'
                  : '첫 관리자 초대 예시도 함께 추가됩니다. 실제 메일은 보내지 않아요.'}
              </p>
              <Button
                disabled={!name.trim() || tenants.includes(name.trim())}
                onClick={() => {
                  add([...tenants, name.trim()])
                  record(name.trim() + ' · 고객사 등록')
                  setName('')
                  close()
                }}
              >
                등록 후 목록으로
              </Button>
            </>
          )}
          {panel === 'exit' && (
            <>
              <p>운영 시안을 닫고 구성원 업무 화면으로 돌아갈까요?</p>
              <Button onClick={() => go(1)}>
                <LockKeyhole size={16} />
                운영 종료
              </Button>
            </>
          )}
        </div>
      </Modal>
    </>
  )
}

export function PeoplePreview({ id, go, selectedTheme, applyTheme }: PreviewProps) {
  if (id === 7) return <ApprovalPreview go={go} />
  if (id === 49) return <AdminPreview go={go} selectedTheme={selectedTheme} applyTheme={applyTheme} />
  if (id === 55) return <PlatformPreview go={go} />
  return <MobilePreview id={id} go={go} />
}
