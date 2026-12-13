import { useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { Avatar, Badge, Button, IconButton, Input, Select, Modal, Notice, SearchField } from '@mingle/ui'
import { ManagementLayout, OrgTree, type OrgNode } from '@mingle/ui/patterns/people'
import {
  CalendarDays,
  ChevronRight,
  Clock3,
  Files,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Globe2,
  UserPlus,
  BookUser,
  SlidersHorizontal,
  FileSpreadsheet,
  Palette,
  Plus,
  RefreshCw,
  Settings,
  UsersRound,
} from 'lucide-react'
import type { Client } from './api'
import { Editor, editTitles, type AdminEdit } from './admin-edit'
import { Header, Loading, Metrics, roleLabel, stamp, useAction, useDiscardGuard, useLoad } from './controls'

import { IssuedAccounts } from './issued-accounts'
import { activeDomain, CompanyDomain } from './account-policy'
import { usePreferences } from './preferences'
import { HR } from './staff'
import { Policies } from './business'
const preferencesTab = { id: 'preferences', utility: true, label: '개인 설정', icon: <Settings size={19} /> }
const hrTab = { id: 'hr', label: '인사 관리', icon: <BookUser size={19} /> }
const adminTabs = [
  { id: 'home', label: '관리 홈', icon: <LayoutDashboard size={19} /> },
  { id: 'members', label: '조직·계정', icon: <UsersRound size={19} /> },
  { id: 'domain', label: '회사 도메인', icon: <Globe2 size={19} /> },
  { id: 'settings', label: '테마·시간대', icon: <Palette size={19} /> },
  { id: 'policies', label: '정책 설정', icon: <SlidersHorizontal size={19} /> },
  { id: 'changes', label: '변경 이력', icon: <ListChecks size={19} /> },
]
type PolicyKind = keyof Schema['AdminOverview']['policyVersions']
const policyLinks = [
  { id: 'work', title: '근무 형태', summary: '근무일 · 출퇴근 시간 · 근무 장소', icon: Clock3 },
  { id: 'leave', title: '휴가 기준', summary: '휴가 종류 · 사용 단위 · 이월 한도', icon: CalendarDays },
  { id: 'approval', title: '결재 정책', summary: '결재 방식 · 금액별 결재선 · 위임', icon: Files },
] as const
const categories: Record<Schema['ChangeCategory'], string> = {
  organization: '조직',
  invitation: '이전 초대',
  membership: '계정',
  role: '역할',
  theme: '테마',
  timeZone: '시간대',
  workPolicy: '근무 정책',
  leavePolicy: '휴가 정책',
  approvalPolicy: '결재 정책',
}
const actions = {
  created: '등록',
  updated: '변경',
  revoked: '취소',
  reissued: '재발급',
  suspended: '정지',
  departed: '퇴사',
  reactivated: '재활성화',
  published: '발행',
}
type AdminProps = {
  correctionId?: string
  session: Schema['Session']
  client: Client
  onExit: () => void
  onLogout: () => void
  onAccessChange: () => void
  onSettings: (settings: Schema['Settings']) => void
}

export function Admin(props: AdminProps) {
  const { openPreferences } = usePreferences()
  if (!props.session.menus.includes('admin'))
    return (
      <ManagementLayout
        bodyElement="main"
        variant="admin"
        scope={props.session.membership.tenantName}
        items={[hrTab, preferencesTab]}
        activeId="hr"
        onSelect={(id) => {
          if (id === preferencesTab.id) openPreferences()
        }}
        onExit={props.onExit}
      >
        <Header title="인사 관리">
          <IconButton label="로그아웃" onClick={props.onLogout}>
            <LogOut size={17} />
          </IconButton>
        </Header>
        <HR session={props.session} client={props.client} correctionId={props.correctionId} />
      </ManagementLayout>
    )
  return <CompanyAdmin {...props} />
}
function CompanyAdmin({
  session,
  client,
  correctionId,
  onExit,
  onLogout,
  onAccessChange,
  onSettings,
}: AdminProps) {
  const { openPreferences } = usePreferences()
  const sections = [...adminTabs, ...(session.menus.includes('hr') ? [hrTab] : []), preferencesTab]
  const [target, setTarget] = useState(
    correctionId && session.menus.includes('hr') && session.hrPermissions.includes('attendance')
      ? correctionId
      : undefined,
  )
  const [section, navigate] = useState(target ? 'hr' : 'home')
  const [unsaved, setUnsaved] = useState(false)
  const guard = useDiscardGuard('policy')
  const editorGuard = useDiscardGuard()
  const [historyRevision, refreshHistory] = useState(0)
  const [policy, setPolicy] = useState<PolicyKind>('work')
  const [teamId, team] = useState('')
  const [query, search] = useState('')
  const [memberFilter, filterMembers] = useState<'all' | 'active' | 'pending'>('all')
  const [edit, open] = useState<AdminEdit>()
  const [issued, share] = useState<Schema['IssuedBatch']>()
  const [feedback, notify] = useState('')
  const { run, busy, error, setError } = useAction()
  const selected = sections.find((item) => item.id === section)
  const go = (id: string, kind: PolicyKind = 'work') => {
    if (id === preferencesTab.id) return openPreferences()
    if (section === 'policies' && id === 'home') reload()
    setPolicy(kind)
    notify('')
    search('')
    team('')
    filterMembers('all')
    setTarget(undefined)
    navigate(id)
  }
  const {
    data,
    error: problem,
    reload,
  } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [overview, teams, members, settings, changes] = await Promise.all([
          client.request<Schema['AdminOverview']>('/admin/overview', { signal }),
          client.list<Schema['Team']>('/admin/teams', { signal }),
          client.list<Schema['AdminMember']>('/admin/members', { signal }),
          client.request<Schema['Settings']>('/admin/settings', { signal }),
          client.request<Schema['AdminChangePage']>('/admin/change-history?limit=4', { signal }),
        ])
        return { overview, teams, members, settings, changes: changes.items }
      },
      [client],
    ),
    { keepOnReload: true },
  )
  const close = () => {
    editorGuard.reset()
    open(undefined)
    setError('')
  }
  const save = (job: () => Promise<unknown>, message: string) =>
    void run(async () => {
      const result = await job()
      close()
      if (result && typeof result === 'object' && 'accounts' in result) share(result as Schema['IssuedBatch'])
      notify(message)
      reload()
    })
  const name = session.membership.tenantName
  const me = session.membership.membershipId
  const { teams = [], members = [], changes = [] } = data ?? {}
  const current = teams.find((t) => t.id === teamId)
  const filtered = members.filter(
    (m) =>
      (memberFilter === 'all' || (m.status === 'active' && m.firstLogin === (memberFilter === 'pending'))) &&
      (!current || m.teamIds.includes(current.id)) &&
      [m.email, m.displayName].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const editable = (m: Schema['AdminMember']) =>
    m.status !== 'departed' &&
    (m.id === me ||
      session.owner ||
      (!m.owner && !m.roles.admin && !m.roles.hrAll && !m.roles.hrTeamIds.length))
  const tree = (parentId: string | null): OrgNode[] =>
    teams
      .filter((t) => t.parentId === parentId)
      .map((t) => ({
        id: t.id,
        name: t.name,
        count: members.filter((m) => m.teamIds.includes(t.id)).length,
        children: tree(t.id),
      }))
  const names = (ids: string[]) =>
    teams
      .filter((t) => ids.includes(t.id))
      .map((t) => t.name)
      .join(' · ') || '소속 팀 없음'
  const ownProfile = members.find((m) => m.id === me)
  const issue = (
    <div className="mx-inline">
      <Button variant="secondary" onClick={() => open({ kind: 'bulk' })}>
        <FileSpreadsheet size={16} />
        일괄 발급
      </Button>
      <Button onClick={() => open({ kind: 'issue', teamId: current?.id ?? '' })}>
        <UserPlus size={17} />
        계정 발급
      </Button>
    </div>
  )
  return (
    <ManagementLayout
      bodyElement="main"
      variant="admin"
      scope={name}
      items={sections}
      activeId={section}
      onSelect={(id) => {
        if (id === section) return
        guard.request(() => go(id), unsaved && id !== preferencesTab.id)
      }}
      onExit={() => guard.request(onExit, unsaved)}
    >
      {guard.dialog}
      <Header title={selected?.label ?? '고객사 관리'}>
        {section !== 'policies' && section !== 'hr' && (
          <IconButton
            label="새로고침"
            onClick={() => {
              notify('')
              if (section === 'changes') refreshHistory((v) => v + 1)
              else reload()
            }}
          >
            <RefreshCw size={17} />
          </IconButton>
        )}

        <IconButton label="로그아웃" onClick={onLogout}>
          <LogOut size={17} />
        </IconButton>
      </Header>
      <div className={section === 'policies' || section === 'hr' ? 'msw-section' : 'mx-body'} key={section}>
        {section === 'policies' && (
          <Policies client={client} session={session} initialKind={policy} onDirtyChange={setUnsaved} />
        )}
        {section === 'hr' && session.menus.includes('hr') && (
          <HR client={client} session={session} correctionId={target} />
        )}
        {feedback && <Notice tone="success">{feedback}</Notice>}
        {!data ? (
          <Loading error={problem} reload={reload} />
        ) : (
          <>
            {section === 'home' && (
              <>
                <div className="mx-row">
                  <div>
                    <h2>{name} 관리</h2>
                    <button type="button" className="mx-domain-link" onClick={() => go('domain')}>
                      {activeDomain(data.overview)} <ChevronRight size={14} aria-hidden />
                    </button>
                  </div>
                  {issue}
                </div>
                <Metrics
                  items={[
                    [
                      '활성 구성원',
                      data.overview.activeMembers + '명',
                      () => {
                        go('members')
                        filterMembers('active')
                      },
                    ],
                    ['소속 팀', data.overview.teamCount + '개', () => go('members')],
                    [
                      '첫 로그인 대기',
                      data.overview.pendingAccounts + '명',
                      () => {
                        go('members')
                        filterMembers('pending')
                      },
                    ],
                    ['회사 테마', themes[data.overview.theme].name, () => go('settings')],
                  ]}
                />
                {teams.length === 0 ? (
                  <div className="mx-idcard">
                    <strong>아직 등록된 팀이 없습니다</strong>
                    <p className="mx-muted">팀별로 업무 보드와 캘린더가 만들어집니다.</p>
                    <div>
                      <Button onClick={() => open({ kind: 'create-team', parentId: '' })}>
                        첫 팀 만들기
                      </Button>
                    </div>
                  </div>
                ) : ownProfile && !ownProfile.teamIds.length && session.owner ? (
                  <div className="mx-idcard">
                    <strong>내 소속 팀을 선택하세요</strong>
                    <p className="mx-muted">소속을 변경하면 다시 로그인해야 합니다.</p>
                    <div>
                      <Button onClick={() => open({ kind: 'member', member: ownProfile })}>
                        내 소속 설정
                      </Button>
                    </div>
                  </div>
                ) : null}
                <h3>업무 정책</h3>
                <div className="mx-links-list">
                  {policyLinks.map(({ id, title, summary, icon: Icon }) => {
                    const version = data.overview.policyVersions[id]
                    return (
                      <button type="button" key={id} onClick={() => go('policies', id)}>
                        <span className="mx-glyph">
                          <Icon size={20} aria-hidden />
                        </span>
                        <span className="mx-grow">
                          <b>{title}</b>
                          <small>{summary}</small>
                        </span>
                        <Badge tone={version ? 'accent' : 'warning'}>
                          {version ? `최근 발행 v${version}` : '미설정'}
                        </Badge>
                        <ChevronRight size={18} aria-hidden />
                      </button>
                    )
                  })}
                </div>
                {changes.length > 0 && (
                  <>
                    <div className="mx-row">
                      <h3>최근 변경</h3>
                      <Button variant="ghost" size="sm" onClick={() => go('changes')}>
                        전체 보기
                        <ChevronRight size={15} />
                      </Button>
                    </div>
                    <History entries={changes} zone={session.timeZone} />
                  </>
                )}
              </>
            )}
            {section === 'members' && (
              <>
                <div className="mx-row">
                  <h2>조직과 구성원</h2>
                  <div className="mx-inline">
                    <Button
                      variant="secondary"
                      onClick={() => open({ kind: 'create-team', parentId: current?.id ?? '' })}
                    >
                      <Plus size={16} />팀 만들기
                    </Button>
                    {issue}
                  </div>
                </div>
                <div className="mx-organization">
                  <div className="mx-stack">
                    <OrgTree
                      nodes={[{ id: '', name, count: members.length, children: tree(null) }]}
                      selectedId={current?.id ?? ''}
                      onSelect={team}
                    />
                    {current && (
                      <Button variant="secondary" onClick={() => open({ kind: 'team', team: current })}>
                        팀 편집
                      </Button>
                    )}
                  </div>
                  <div className="mx-form">
                    {!session.owner && (
                      <p className="mx-muted">
                        관리자와 인사·근태·휴가 담당자의 계정은 최고관리자만 변경할 수 있어요.
                      </p>
                    )}
                    <SearchField
                      label="구성원 검색"
                      value={query}
                      placeholder="이름 또는 아이디 검색"
                      onChange={(e) => search(e.target.value)}
                    />
                    <div className="mx-row">
                      <h3>
                        {current?.name ?? '전체 구성원'} · {filtered.length}명
                      </h3>
                      <Select
                        aria-label="계정 상태"
                        className="mx-member-filter"
                        value={memberFilter}
                        onChange={(e) => filterMembers(e.target.value as typeof memberFilter)}
                      >
                        <option value="all">모든 상태</option>
                        <option value="active">활성 구성원</option>
                        <option value="pending">첫 로그인 대기</option>
                      </Select>
                    </div>
                    {filtered.length ? (
                      <div className="mx-list">
                        {filtered.map((m) => (
                          <div key={m.id}>
                            <Avatar name={m.displayName} />
                            <div className="mx-grow">
                              <b>{m.displayName}</b> {m.id === me && <Badge>나</Badge>}
                              {m.owner && <Badge>최고관리자</Badge>}
                              {m.status === 'suspended' && <Badge tone="warning">정지</Badge>}
                              {m.status === 'departed' && <Badge tone="neutral">퇴사</Badge>}
                              {m.status === 'active' && m.firstLogin && (
                                <Badge tone="warning">첫 로그인 대기</Badge>
                              )}
                              <small>{m.email}</small>
                              <small>
                                {names(m.teamIds)} · {roleLabel(m.roles)}
                              </small>
                            </div>
                            {editable(m) && (
                              <div className="mx-inline">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => open({ kind: 'member', member: m })}
                                >
                                  {m.id === me
                                    ? session.owner
                                      ? '내 정보·역할'
                                      : '내 정보'
                                    : m.status === 'active'
                                      ? '역할 관리'
                                      : '재활성화'}
                                </Button>
                                {m.id !== me && !m.owner && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => open({ kind: 'access', member: m })}
                                  >
                                    계정 관리
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mx-empty">해당하는 구성원이 없어요.</p>
                    )}
                  </div>
                </div>
              </>
            )}
            {section === 'domain' && (
              <CompanyDomain overview={data.overview} client={client} reload={reload} owner={session.owner} />
            )}
            {section === 'settings' && (
              <>
                <h2>회사 기본 설정</h2>
                <dl className="mx-facts">
                  <div>
                    <dt>회사 테마</dt>
                    <dd>{themes[data.settings.theme].name}</dd>
                  </div>
                  <div>
                    <dt>시간대</dt>
                    <dd>{data.settings.timeZone}</dd>
                  </div>
                </dl>
                <div>
                  <Button onClick={() => open({ kind: 'settings' })}>테마·시간대 변경</Button>
                </div>
              </>
            )}
            {section === 'changes' && (
              <>
                <h2>회사 변경 이력</h2>
                <p className="mx-muted">{session.timeZone} 기준</p>
                <ChangeHistory client={client} zone={session.timeZone} revision={historyRevision} />
              </>
            )}
          </>
        )}
      </div>
      {issued && <IssuedAccounts batch={issued} close={() => share(undefined)} />}
      <Modal
        open={!!edit}
        onOpenChange={(v) => {
          if (!v && !busy) editorGuard.request(close)
        }}
        title={edit ? editTitles[edit.kind] : ''}
      >
        {editorGuard.dialog}
        {edit && data && (
          <div
            onChangeCapture={
              edit.kind === 'issue' || edit.kind === 'create-team' || edit.kind === 'team'
                ? editorGuard.markEdited
                : undefined
            }
          >
            <Editor
              edit={edit}
              me={me}
              owner={session.owner}
              onAccessChange={onAccessChange}
              client={client}
              {...data}
              save={save}
              busy={busy}
              error={error}
              onSettings={onSettings}
              refresh={() => {
                close()
                reload()
              }}
            />
          </div>
        )}
      </Modal>
    </ManagementLayout>
  )
}

function History({ entries, zone }: { entries: Schema['AdminChange'][]; zone: string }) {
  return entries.length ? (
    <div className="mx-list">
      {entries.map((item) => (
        <div key={item.id}>
          <div className="mx-grow">
            <b>
              {categories[item.category]} {actions[item.action]}
            </b>
            <small>
              {item.actor.displayName} · {stamp(item.at, zone)}
              {item.effectiveFrom ? ' · ' + item.effectiveFrom + '부터' : ''}
            </small>
          </div>
          {item.version && <Badge tone="neutral">버전 {item.version}</Badge>}
        </div>
      ))}
    </div>
  ) : (
    <p className="mx-empty">표시할 변경 이력이 없어요.</p>
  )
}

function ChangeHistory({ client, zone, revision }: { client: Client; zone: string; revision: number }) {
  const [filters, filter] = useState('')
  const [cursors, move] = useState<string[]>([])
  const [issue, warn] = useState('')
  const cursor = cursors.at(-1)
  const load = useCallback(
    (signal: AbortSignal) => {
      const query = new URLSearchParams(filters)
      if (cursor) query.set('cursor', cursor)
      return client.request<Schema['AdminChangePage']>('/admin/change-history?' + query, { signal })
    },
    [filters, client, cursor],
  )
  const { data, error, reload } = useLoad(load, { revision: String(revision), keepOnReload: true })
  function apply(settings: string) {
    move([])
    filter(settings)
    warn('')
    if (filters === settings && !cursor) reload()
  }
  return (
    <>
      <form
        className="mx-change-filter"
        onReset={() => apply('')}
        onSubmit={(event) => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const category = String(values.get('category') || '')
          const from = String(values.get('from') || '')
          const last = String(values.get('last') || '')
          if (from && last && last < from) return warn('마지막 날은 시작일보다 빠를 수 없어요.')
          const next = new URLSearchParams()
          if (category) next.set('category', category)
          if (from) next.set('from', from)
          if (last) {
            const until = new Date(last + 'T00:00:00Z')
            until.setUTCDate(until.getUTCDate() + 1)
            next.set('to', until.toISOString().slice(0, 10))
          }
          apply(next.toString())
        }}
      >
        <label>
          변경 분류
          <Select name="category">
            <option value="">전체</option>
            {Object.entries(categories).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <label>
          시작일
          <Input name="from" type="date" min="0001-01-01" max="9999-12-30" />
        </label>
        <label>
          마지막 날<Input name="last" type="date" min="0001-01-01" max="9999-12-30" />
        </label>
        <div className="mx-inline">
          <Button type="submit" disabled={!data && !error}>
            조회
          </Button>
          <Button type="reset" variant="ghost">
            초기화
          </Button>
        </div>
      </form>
      {issue && <Notice tone="danger">{issue}</Notice>}
      {data ? (
        <>
          <History entries={data.items} zone={zone} />
          {(data.nextCursor || cursors.length > 0) && (
            <div className="mx-actions">
              <Button variant="secondary" disabled={!cursor} onClick={() => move(cursors.slice(0, -1))}>
                이전
              </Button>
              <span>{cursors.length + 1}쪽</span>
              <Button
                variant="secondary"
                disabled={!data.nextCursor}
                onClick={() => data.nextCursor && move([...cursors, data.nextCursor])}
              >
                다음
              </Button>
            </div>
          )}
        </>
      ) : (
        <Loading error={error} reload={reload} />
      )}
    </>
  )
}
