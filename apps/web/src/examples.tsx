import {
  AppShell,
  AttachmentRow,
  Avatar,
  Badge,
  Button,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  FilePicker,
  IconButton,
  Input,
  Modal,
  Notice,
  Pagination,
  SearchField,
  Select,
  Skeleton,
  Slider,
  Switch,
  Tabs,
  Textarea,
  ThemePicker,
  Tooltip,
  UpdateInfo,
} from '@mingle/ui'
import { coverage } from '@mingle/ui/coverage'
import { ApprovalLine, AttendanceCard, ManagementLayout, OrgTree } from '@mingle/ui/patterns/people'
import {
  Composer,
  Mention,
  MessageBubble,
  ScheduleItem,
  TaskCard,
  type TaskStatus,
  taskLabels,
} from '@mingle/ui/patterns/work'
import {
  ArrowUpRight,
  CalendarDays,
  ClipboardCheck,
  Mail,
  MessagesSquare,
  Plus,
  Send,
  Star,
  UsersRound,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { Preferences } from './main'

export const categories = {
  '기본 요소': ['Button', 'IconButton', 'Avatar', 'Badge', 'Tooltip'],
  '입력과 선택': [
    'Input',
    'Textarea',
    'Select',
    'Checkbox',
    'Switch',
    'Slider',
    'SearchField',
    'ThemePicker',
    'FilePicker',
  ],
  '탐색과 레이아웃': ['Tabs', 'Pagination', 'DataTable', 'Modal', 'Drawer', 'AppShell', 'ManagementLayout'],
  '상태와 안내': ['Toast', 'Notice', 'EmptyState', 'Skeleton'],
  '업무 패턴': [
    'MessageBubble',
    'Mention',
    'Composer',
    'TaskCard',
    'ScheduleItem',
    'UpdateInfo',
    'ApprovalLine',
    'OrgTree',
    'AttendanceCard',
  ],
}
const titles: Record<string, string> = {
  Button: '버튼',
  IconButton: '아이콘 버튼',
  Avatar: '프로필',
  Badge: '상태 배지',
  Input: '입력란',
  FilePicker: '파일 첨부',
  Textarea: '여러 줄 입력',
  Select: '선택 메뉴',
  Checkbox: '체크박스',
  Switch: '스위치',
  Slider: '확대 막대',
  Modal: '대화상자',
  MessageBubble: '메시지',
  Mention: '멘션',
  Composer: '메시지 작성',
  TaskCard: '업무 카드',
  ScheduleItem: '일정',
  UpdateInfo: '업데이트 정보',
  OrgTree: '조직도',
  ApprovalLine: '결재선',
  AttendanceCard: '출퇴근 카드',
  DataTable: '데이터 표',
  SearchField: '검색창',
  EmptyState: '빈 화면',
  Skeleton: '로딩 표시',
  Toast: '완료 알림',
  Tooltip: '도움말',
  Tabs: '탭',
  Pagination: '페이지 이동',
  Notice: '상태 안내',
  AppShell: '업무 공간',
  ManagementLayout: '관리 메뉴',
  Drawer: '옆 패널',
  ThemePicker: '테마 선택',
}
export const names = Object.values(categories).flat()
const members = ['김하린', '한서윤', '이준호', '정다은']
const teams = ['프로덕트팀', '디자인팀', '개발팀']
const steps = [
  { name: '김하린', role: '프로덕트팀', status: 'submitted' },
  { name: '한서윤', role: '팀장', status: 'pending' },
  { name: '이준호', role: '본부장', status: 'waiting' },
] as const
const org = [
  {
    id: 'all',
    name: '스튜디오 봄',
    count: 40,
    children: teams.map((name, i) => ({ id: name, name, count: [8, 12, 20][i] })),
  },
]
function Row({ children }: { children: ReactNode }) {
  return <div className="ex-row">{children}</div>
}
export function Demo({
  name,
  prefs,
  notify,
}: {
  name: string
  prefs: Preferences
  notify: (text: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [index, setIndex] = useState(1)
  const [checked, set] = useState(true)
  const [files, setFiles] = useState<File[]>([])
  const [status, move] = useState<TaskStatus>('doing')
  const say = () => notify('변경 사항을 저장했어요.')
  const selected = teams[index - 1]
  const filtered = members.filter((n) => n.includes(value))
  const Overlay = name === 'Drawer' ? Drawer : Modal
  switch (name) {
    case 'Button':
      return (
        <div className="ex-stack">
          <Row>
            <Button onClick={say}>
              <Plus size={17} />새 업무
            </Button>
            <Button variant="secondary" onClick={say}>
              저장하기
            </Button>
            <Button variant="ghost" onClick={() => setOpen(true)}>
              더 보기
            </Button>
            <Button variant="danger" onClick={() => notify('예시 항목을 삭제했어요.')}>
              삭제
            </Button>
          </Row>
          <Row>
            <Button size="sm" onClick={say}>
              작게
            </Button>
            <Button onClick={say}>기본</Button>
            <Button size="lg" onClick={say}>
              크게
            </Button>
            <Button disabled>비활성</Button>
            <Button loading>저장 중</Button>
          </Row>
          {open && <Notice>기본 높이는 40px이며, 작은 버튼은 32px, 큰 버튼은 48px입니다.</Notice>}
        </div>
      )
    case 'IconButton':
      return (
        <Row>
          <IconButton label="즐겨찾기" aria-pressed={checked} onClick={() => set(!checked)}>
            <Star size={20} fill={checked ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton label="보내기" onClick={say}>
            <Send size={19} />
          </IconButton>
          <IconButton label="추가 불가" disabled>
            <Plus size={18} />
          </IconButton>
        </Row>
      )
    case 'Avatar':
      return (
        <Row>
          {(['lilac', 'mint', 'blue', 'rose', 'peach'] as const).map((tone, i) => (
            <Avatar name={members[i] ?? '박서진'} size={32 + i * 6} tone={tone} key={tone} />
          ))}
        </Row>
      )
    case 'Badge':
      return (
        <Row>
          <Badge>진행 중</Badge>
          <Badge tone="success">승인 완료</Badge>
          <Badge tone="warning">검토 필요</Badge>
          <Badge tone="danger">반려</Badge>
          <Badge tone="neutral">대기</Badge>
        </Row>
      )
    case 'FilePicker':
      return (
        <div className="mg-attachment-list">
          <FilePicker
            accept=".pdf,.jpg,.jpeg,.png,.txt"
            hint="PDF · JPG · PNG · TXT · 파일당 최대 5MB"
            multiple
            onFiles={(picked) => setFiles((old) => [...old, ...picked])}
          />
          {files.map((file, index) => (
            <AttachmentRow
              key={file.name + index}
              name={file.name}
              sizeBytes={file.size}
              onRemove={() => setFiles((old) => old.filter((_, i) => i !== index))}
            />
          ))}
        </div>
      )
    case 'Input':
      return (
        <div className="ex-stack">
          <label>
            업무 제목
            <Input placeholder="제목을 입력하세요" />
          </label>
          <label>
            이메일
            <Input type="email" placeholder="name@example.com" aria-invalid aria-describedby="email-error" />
          </label>
          <small id="email-error" style={{ color: 'var(--danger)' }}>
            이메일 주소를 확인해 주세요.
          </small>
          <Input aria-label="읽기 전용 예시" value="변경할 수 없는 항목" disabled />
        </div>
      )
    case 'Textarea':
      return (
        <label>
          설명
          <Textarea
            rows={4}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={200}
            placeholder="업무 내용을 적어 주세요."
          />
          <small>{value.length} / 200</small>
        </label>
      )
    case 'Select':
      return (
        <label>
          담당 팀
          <Select>
            {teams.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </label>
      )
    case 'Checkbox':
      return (
        <Row>
          <Checkbox
            checked={checked}
            onChange={(e) => set(e.target.checked)}
            label="담당자에게 알림 보내기"
          />
          <Checkbox label="필수" checked disabled readOnly />
        </Row>
      )
    case 'Switch':
      return <SettingsSample />
    case 'Slider':
      return <SliderSample />
    case 'SearchField':
      return (
        <div className="ex-stack">
          <SearchField label="이름으로 검색" value={value} onChange={(e) => setValue(e.target.value)} />
          <Row>
            {filtered.length ? filtered.map((n) => <Badge key={n}>{n}</Badge>) : '일치하는 구성원이 없어요.'}
          </Row>
        </div>
      )
    case 'ThemePicker':
      return <ThemePicker value={prefs.theme} onChange={prefs.setTheme} />
    case 'Modal':
    case 'Drawer':
      return (
        <>
          <Button onClick={() => setOpen(true)}>{titles[name]} 열기</Button>
          <Overlay
            open={open}
            onOpenChange={setOpen}
            title="변경 사항을 저장할까요?"
            description="프로덕트팀의 알림 설정에 적용됩니다."
          >
            <Row>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                취소
              </Button>
              <Button
                onClick={() => {
                  say()
                  setOpen(false)
                }}
              >
                저장하기
              </Button>
            </Row>
          </Overlay>
        </>
      )
    case 'Toast':
      return <Button onClick={say}>저장 알림 보기</Button>
    case 'Notice':
      return (
        <div className="ex-stack">
          <Notice tone="success">출근 기록이 저장됐어요.</Notice>
          <Notice tone="warning">연결이 끊겨서 이전 기록을 표시하고 있어요.</Notice>
          <Notice tone="danger">메시지를 보내지 못했어요. 연결을 확인해 주세요.</Notice>
        </div>
      )
    case 'Tooltip':
      return (
        <Tooltip label="내가 받은 알림">
          <button className="mg-btn" type="button" onClick={() => notify('새 알림이 없어요.')}>
            알림에 마우스를 올려보세요
          </button>
        </Tooltip>
      )
    case 'EmptyState':
      return (
        <EmptyState title="아직 대화가 없어요" description="동료를 찾아 첫 대화를 시작하세요.">
          <a className="mg-btn" href="#preview/1">
            대화 보기
          </a>
        </EmptyState>
      )
    case 'Skeleton':
      return (
        <div className="ex-stack">
          <Skeleton height={32} width="54%" />
          <Skeleton />
          <Skeleton width="78%" />
        </div>
      )
    case 'Tabs':
      return (
        <div className="ex-stack">
          <Tabs label="팀" items={teams} active={selected} onChange={(v) => setIndex(teams.indexOf(v) + 1)} />
          <p>
            {selected} · {org[0].children[index - 1].count}명
          </p>
        </div>
      )
    case 'Pagination':
    case 'DataTable':
      return (
        <div className="ex-stack">
          <DataTable
            caption="팀별 멤버"
            columns={['이름', '소속', '상태']}
            rows={members.slice((index - 1) * 2, index * 2).map((m, i) => [
              m,
              teams[index - 1],
              <Badge key={m} tone={i ? 'neutral' : 'success'}>
                {i ? '부재' : '근무 중'}
              </Badge>,
            ])}
          />
          <Pagination page={index} total={2} onChange={setIndex} />
        </div>
      )
    case 'OrgTree':
      return <OrgTree nodes={org} onSelect={(id) => notify((id === 'all' ? '스튜디오 봄' : id) + ' 선택')} />
    case 'ApprovalLine':
      return <ApprovalLine steps={steps} />
    case 'Composer':
      return (
        <div className="ex-stack">
          {value && (
            <MessageBubble author="김하린" time="방금" mine>
              {value}
            </MessageBubble>
          )}
          <Composer onSend={setValue} />
        </div>
      )
    case 'MessageBubble':
    case 'Mention':
      return (
        <div className="ex-stack">
          <MessageBubble author="한서윤" tone="mint" time="오전 9:12">
            <Mention name="하린" /> 오늘 시안 공유 부탁해요.
          </MessageBubble>
          <MessageBubble author="김하린" time="오전 9:15" mine>
            네, 정리해서 보낼게요!
          </MessageBubble>
        </div>
      )
    case 'TaskCard':
      return (
        <div className="ex-stack">
          <TaskCard
            title="신입 온보딩 가이드 정리"
            project="온보딩"
            dueDate="2026-12-18"
            assignee="한서윤"
            tone="mint"
            status={status}
            onStatusChange={move}
            onOpen={() => setOpen(true)}
          />
          <Badge>{taskLabels[status]}</Badge>
          <Modal open={open} onOpenChange={setOpen} title="신입 온보딩 가이드 정리">
            <p>한서윤 · 12월 18일 · {taskLabels[status]}</p>
          </Modal>
        </div>
      )
    case 'ScheduleItem':
      return (
        <div className="ex-stack">
          <ScheduleItem title="온보딩 가이드 마감" done={checked} kind="task" onClick={() => set(!checked)} />
          <ScheduleItem title="10:30 디자인 리뷰" kind="event" />
          <ScheduleItem title="김하린 부재" kind="absence" />
          <ScheduleItem title="10:00 주간 전체 회의" kind="meeting" />
          <ScheduleItem title="창립기념일" kind="company" />
          <ScheduleItem title="제품팀 회고" kind="team" />
        </div>
      )
    case 'UpdateInfo':
      return (
        <UpdateInfo
          creator="김하린"
          updated={{ by: '한서윤', at: '2026-12-24T06:20:00Z' }}
          timeZone="Asia/Seoul"
        />
      )
    case 'AttendanceCard':
      return (
        <AttendanceCard
          state={(['before', 'working', 'done', 'checking'] as const)[index - 1]}
          onAction={() => setIndex(index === 4 ? 2 : (index % 3) + 1)}
          onAlternate={() => setIndex(index === 1 ? 4 : 1)}
        />
      )
    case 'AppShell':
      return (
        <div className="ex-shell">
          <AppShell nav={<MessagesSquare />} sidebar={<strong>프로덕트팀</strong>}>
            <a href="#preview/1">대화 열기 ↗</a>
          </AppShell>
        </div>
      )
    case 'ManagementLayout':
      return (
        <div className="ex-shell">
          <ManagementLayout
            variant={checked ? 'admin' : 'platform'}
            scope="스튜디오 봄"
            items={[
              { id: 'team', label: '팀 관리', icon: <UsersRound size={18} /> },
              { id: 'invite', label: '초대', icon: <Mail size={18} /> },
            ]}
            activeId={value || 'team'}
            onSelect={setValue}
            onExit={() => {
              location.hash = 'preview/1'
            }}
          >
            <div className="ex-stack">
              <b>{value === 'invite' ? '구성원 초대' : '팀 관리'}</b>
              <Button onClick={() => set(!checked)}>공간 전환</Button>
            </div>
          </ManagementLayout>
        </div>
      )
  }
}
function SliderSample() {
  const [value, setValue] = useState(40)
  return <Slider label="확대" value={value} onChange={(e) => setValue(e.currentTarget.valueAsNumber)} />
}
export function SettingsSample() {
  const [states, update] = useState([true, true, false])
  return (
    <div className="ex-settings">
      {[MessagesSquare, CalendarDays, ClipboardCheck].map((Icon, i) => {
        const label = ['새 메시지', '일정 알림', '결재 요청'][i]
        return (
          <div key={label}>
            <Icon size={18} />
            <span>{label}</span>
            <Switch
              label={label}
              checked={states[i]}
              onCheckedChange={(next) => update(states.map((v, n) => (n === i ? next : v)))}
            />
          </div>
        )
      })}
    </div>
  )
}
export function Gallery({
  arg,
  prefs,
  notify,
}: {
  arg?: string
  prefs: Preferences
  notify: (msg: string) => void
}) {
  const [query, find] = useState('')
  const name = arg && names.includes(arg) ? arg : 'Button'
  const matches = coverage.filter((s) => s.components.includes(name))
  const groups = Object.entries(categories)
    .map(([k, ns]) => ({
      k,
      ns: ns.filter((n) => (n + titles[n]).toLowerCase().includes(query.trim().toLowerCase())),
    }))
    .filter((g) => g.ns.length)
  return (
    <div className="g-layout">
      <aside className="paper">
        <SearchField label="컴포넌트 검색" value={query} onChange={(e) => find(e.target.value)} />
        {groups.map((g) => (
          <section key={g.k}>
            <h3>{g.k}</h3>
            {g.ns.map((n) => (
              <a aria-current={name === n ? 'page' : undefined} href={'#components/' + n} key={n}>
                {titles[n]} <small>{n}</small>
              </a>
            ))}
          </section>
        ))}
        {!groups.length && <EmptyState title="검색 결과가 없어요" />}
      </aside>
      <div className="g-detail">
        <div className="paper">
          <div className="g-top">
            <h2>
              {titles[name]} <span>{name}</span>
            </h2>
            <ThemePicker value={prefs.theme} onChange={prefs.setTheme} />
          </div>
          <div className="g-example">
            <div className={name.endsWith('Layout') || name === 'AppShell' ? 'ex-wide' : ''}>
              <Demo key={name} name={name} prefs={prefs} notify={notify} />
            </div>
          </div>
          <div className="g-bottom">
            <code>
              {name === 'OrgTree' ||
              name === 'ApprovalLine' ||
              name === 'AttendanceCard' ||
              name === 'ManagementLayout'
                ? '@mingle/ui/patterns/people'
                : ['TaskCard', 'ScheduleItem', 'Composer', 'MessageBubble', 'Mention'].includes(name)
                  ? '@mingle/ui/patterns/work'
                  : '@mingle/ui'}
            </code>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                navigator.clipboard
                  .writeText(name)
                  .then(() => notify('컴포넌트 이름을 복사했어요.'))
                  .catch(() => notify('브라우저의 복사 권한을 확인해 주세요.'))
              }
            >
              이름 복사
            </Button>
          </div>
        </div>
        <section className="paper used-in">
          <h3>사용 화면 · {matches.length}</h3>
          <div>
            {matches.map((s) => (
              <a
                key={s.id}
                href={s.status === 'preview' ? '#preview/' + s.id : './reference.html#' + s.id}
                target={s.status === 'mapped' ? '_blank' : undefined}
                rel="noreferrer"
              >
                <span>
                  {String(s.id).padStart(2, '0')}　{s.title}
                </span>
                <ArrowUpRight size={15} />
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
