import type { Schema } from '@mingle/contracts'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import './management.css'
import { kit } from '@mingle/assets'
import {
  Badge,
  Button,
  EmptyState,
  IconTile,
  Input,
  Modal,
  Notice,
  SearchField,
  Select,
  Tabs,
  toast,
} from '@mingle/ui'
import { ManagementLayout, OrgTree } from '@mingle/ui/patterns/people'
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  FileSpreadsheet,
  Files,
  FileText,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Network,
  Palette,
  Plus,
  Settings,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
  UserRoundCheck,
  UserRoundMinus,
  UsersRound,
} from 'lucide-react'
import { activeDomain, DomainRow } from './account-policy'
import { type CatalogKind, CatalogView, catalogLabels } from './admin-catalog'
import { type AdminEdit, Editor, editTitles } from './admin-edit'
import { GroupsPanel } from './admin-groups'
import { type Client, live } from './api'
import { Policies } from './business'
import { LogoRow, ShellLogo } from './company-logo'
import { CompanyHolidays } from './company-holidays'
import { NameRow, ThemeCard } from './company-settings'
import {
  Header,
  Loading,
  Metrics,
  roleLabel,
  Starting,
  stamp,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { useFieldErrors } from './field-errors'
import { endAfter, type FieldRule } from './field-rules'
import { IssuedAccounts } from './issued-accounts'
import { orgScope } from './org-scope'
import { MemberAvatar, PhotoProvider } from './photos'
import { usePreferences } from './preferences'
import { HR } from './staff-hr'
import { orderable, TeamOrder } from './team-order'
import { dayLabel } from './workspace-data'

const preferencesTab = { id: 'preferences', utility: true, label: '개인 설정', icon: <Settings size={20} /> }
const logoutTab = { id: 'logout', utility: true, label: '로그아웃', icon: <LogOut size={20} /> }
const catalogTab = '직책·직급·유형'
const memberTabs = ['전체 구성원', '조직', '권한', catalogTab, '그룹']
const compactTabs = ['구성원', '조직', '권한', '목록', '그룹']
const compactQuery = '(max-width: 700px)'
function MemberTabs({ active, onSelect }: { active: string; onSelect: (tab: string) => void }) {
  const [compact, setCompact] = useState(() => window.matchMedia(compactQuery).matches)
  useEffect(() => {
    const media = window.matchMedia(compactQuery)
    const resize = () => setCompact(media.matches)
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  const labels = compact ? compactTabs : memberTabs
  return (
    <Tabs
      label="구성원 보기"
      items={labels}
      active={labels[memberTabs.indexOf(active)]}
      onChange={(item) => onSelect(memberTabs[labels.indexOf(item)])}
    />
  )
}

const settingTabs = ['회사 정보', '휴일']
const adminTabs = [
  { id: 'home', label: '관리 홈', icon: <LayoutDashboard size={20} /> },
  { id: 'settings', label: '회사 설정', icon: <Palette size={20} /> },
  { id: 'members', label: '조직 관리', icon: <UsersRound size={20} /> },
  { id: 'hr', label: '인사 관리', icon: <BriefcaseBusiness size={20} /> },
  { id: 'attendance', label: '근태 설정', icon: <Clock3 size={20} /> },
  { id: 'approval', label: '결재 설정', icon: <ClipboardCheck size={20} /> },
  { id: 'security', label: '보안', icon: <ShieldCheck size={20} /> },
]
type PolicyKind = keyof Schema['AdminOverview']['policyVersions']
const policyLinks = [
  { id: 'work', section: 'attendance', title: '근무 시간', icon: Clock3 },
  { id: 'leave', section: 'attendance', title: '휴가', icon: CalendarDays },
  { id: 'approval', section: 'approval', title: '결재선', icon: Files },
] as const
type MemberState = 'active' | 'pending' | 'expired' | 'suspended' | 'departed'
const memberStates = [
  { id: 'active', label: '사용 중', icon: UserRoundCheck, tone: 'mint' },
  { id: 'pending', label: '첫 로그인 대기', icon: Clock3, tone: 'peach' },
  { id: 'expired', label: '재발급 필요', icon: TriangleAlert, tone: 'rose' },
  { id: 'suspended', label: '이용 정지', icon: LockKeyhole, tone: 'gray' },
  { id: 'departed', label: '퇴사', icon: UserRoundMinus, tone: 'gray' },
] as const
const memberState = (m: Schema['AdminMember']): MemberState =>
  m.status !== 'active' ? m.status : m.temporaryExpired ? 'expired' : m.firstLogin ? 'pending' : 'active'
const categories: Record<Schema['ChangeCategory'], string> = {
  organization: '조직',
  invitation: '이전 초대',
  membership: '계정',
  role: '역할',
  theme: '테마',
  timeZone: '시간대',
  workPolicy: '근무 시간',
  leavePolicy: '휴가',
  approvalPolicy: '결재선',
  titles: '직책·직급',
  logo: '회사 로고',
  photo: '프로필 사진',
  group: '그룹',
  calendar: '일정',
  attendanceNetwork: '출퇴근 제한',
  holiday: '휴일',
  name: '회사 이름',
}
const changeMark = (category: Schema['ChangeCategory']) =>
  ['organization', 'group', 'titles'].includes(category)
    ? ({ icon: UsersRound, tone: 'blue' } as const)
    : ['membership', 'invitation', 'role', 'photo'].includes(category)
      ? ({ icon: KeyRound, tone: 'lilac' } as const)
      : ({ icon: FileText, tone: 'peach' } as const)
const actions = {
  created: '등록',
  updated: '변경',
  revoked: '취소',
  reissued: '재발급',
  suspended: '정지',
  departed: '퇴사',
  reactivated: '재활성화',
  published: '발행',
  deleted: '삭제',
}
const label = ({ category, action, detail }: Schema['AdminChange']) => {
  if (detail?.kind === 'enabled') return `출퇴근 제한 ${detail.after}`
  if (detail?.kind === 'undo') return '직전 변경 되돌림'
  if (detail?.kind === 'holiday') return `${detail.name} 변경`
  if (detail)
    return `${detail.name} ${detail.kind === 'closure' ? '휴무일' : '인터넷'} ${!detail.before ? '추가' : detail.after ? '변경' : '삭제'}`
  return categories[category] + ' ' + actions[action]
}
const detailFields = {
  enabled: '회사 인터넷에서만 출근',
  network: '회사 인터넷',
  undo: '출퇴근 제한',
  holiday: '휴일',
  closure: '회사 휴무일',
}
type AdminProps = {
  session: Schema['Session']
  client: Client
  correctionId?: string
  onExit: () => void
  onLogout: () => void
  onAccessChange: () => void
  onSettings: (settings: Schema['Settings']) => void
}

/** Administrators and HR managers hold separate rights, so each person gets only the menus of theirs. */
export function Admin(props: AdminProps) {
  return props.session.menus.includes('admin') ? <CompanyAdmin {...props} /> : <PeopleAdmin {...props} />
}

const peopleRole = '인사 담당자'
function PeopleAdmin({ session, client, correctionId, onExit, onLogout, onAccessChange }: AdminProps) {
  const { openPreferences } = usePreferences()
  const me = session.membership.membershipId
  const name = session.membership.tenantName
  const { data: people } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Schema['PublicMember']>('/members', { signal }),
      [client],
    ),
  )
  const revoked = useEffectEvent(onAccessChange)
  useEffect(
    () =>
      live(
        client,
        () => {},
        () => revoked(),
      ),
    [client],
  )
  return (
    <ManagementLayout
      bodyElement="main"
      variant="admin"
      scope={name}
      logo={<ShellLogo client={client} logo={session.logo} company={name} />}
      profile={people?.find((person) => person.id === me)?.displayName ?? peopleRole}
      role={peopleRole}
      items={[...adminTabs.filter((tab) => tab.id === 'hr'), preferencesTab, logoutTab]}
      activeId="hr"
      onSelect={(id) => {
        if (id === logoutTab.id) onLogout()
        else if (id === preferencesTab.id) openPreferences()
      }}
      onExit={onExit}
    >
      <Header title="인사 관리" />
      <HR client={client} session={session} correctionId={correctionId} />
    </ManagementLayout>
  )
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
  // Even the owner sees people records only with the HR right.
  const hr = session.menus.includes('hr')
  const sections = [...adminTabs.filter((tab) => tab.id !== 'hr' || hr), preferencesTab, logoutTab]
  const [linked, link] = useState(hr ? correctionId : undefined)
  const [section, navigate] = useState(linked ? 'hr' : 'home')
  const [unsaved, setUnsaved] = useState(false)
  // How many company facts are being changed: an open dialog, such as the domain record someone copies to
  // another tab, or a value chosen but not saved.
  const [asking, count] = useState(0)
  const setAsking = useCallback((open: boolean) => count((n) => n + (open ? 1 : -1)), [])
  const policies = section === 'attendance' || section === 'approval'
  const guard = useDiscardGuard(policies ? 'policy' : 'draft')
  const editorGuard = useDiscardGuard()
  const [historyRevision, refreshHistory] = useState(0)
  const [policy, setPolicy] = useState<PolicyKind>()
  const [memberView, selectView] = useState('전체 구성원')
  const [settingsTab, selectSettings] = useState(settingTabs[0])
  const [catalogKind, setCatalogKind] = useState<CatalogKind>('titles')
  const [teamId, team] = useState('')
  const [groupId, pickGroup] = useState('')
  const [ordering, setOrdering] = useState(false)
  // The order just saved stands in for the loaded list until the next load arrives.
  const [ordered, setOrdered] = useState<{ loaded: Schema['Team'][]; teams: Schema['Team'][] }>()
  // Saved settings, for the same reason: without them the card would show the old value for a moment.
  const [saved, keep] = useState<{ loaded: Schema['Settings']; settings: Schema['Settings'] }>()
  const [query, search] = useState('')
  const [memberFilter, filterMembers] = useState<'all' | MemberState>('all')
  const [edit, setEdit] = useState<AdminEdit>()
  const [reviewTitle, setReviewTitle] = useState<string>()
  const open = (next?: AdminEdit) => {
    setReviewTitle(undefined)
    setEdit(next)
  }
  const [issued, share] = useState<{ batch: Schema['IssuedBatch']; again?: AdminEdit }>()
  const { run, busy, error, setError } = useAction()
  const selected = sections.find((item) => item.id === section)
  const go = (id: string, kind?: PolicyKind) => {
    if (id === logoutTab.id) return onLogout()
    if (id === preferencesTab.id) return openPreferences()
    if (id === 'home' || id === 'members') reload()
    setPolicy(kind)
    link(undefined)
    search('')
    team('')
    setOrdering(false)
    selectView('전체 구성원')
    selectSettings(settingTabs[0])
    setCatalogKind('titles')
    filterMembers('all')
    navigate(id)
  }
  const editing = !!edit || unsaved || asking > 0
  const pendingRefresh = useRef(false)
  const {
    data,
    error: problem,
    reload,
  } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [overview, teams, members, settings, changes, catalog, groups] = await Promise.all([
          client.request<Schema['AdminOverview']>('/admin/overview', { signal }),
          client.list<Schema['Team']>('/admin/teams', { signal }),
          client.list<Schema['AdminMember']>('/admin/members', { signal }),
          client.request<Schema['Settings']>('/admin/settings', { signal }),
          client.request<Schema['AdminChangePage']>('/admin/change-history?limit=4', { signal }),
          client.request<Schema['Catalog']>('/catalog', { signal }),
          client.list<Schema['MemberGroup']>('/admin/groups', { signal }),
        ]).catch((e) => {
          // Still owed, so closing an editor reads again.
          if (!signal.aborted) pendingRefresh.current = true
          throw e
        })
        return { overview, teams, members, settings, changes: changes.items, catalog, groups }
      },
      [client],
    ),
    // Company settings and open editors may hold a value someone is typing. Elsewhere an old list must not pass
    // for a new one.
    { keepOnReload: true, keepOnError: section === 'settings' || editing },
  )
  const revoked = useEffectEvent(onAccessChange)
  const refreshOverview = useEffectEvent(() => {
    // Defer background reads while editing. A transient failure in any of
    // the requests must not unmount the form or erase the draft.
    if (editing) pendingRefresh.current = true
    else reload()
  })
  useEffect(() => {
    if (!editing && pendingRefresh.current) {
      pendingRefresh.current = false
      reload()
    }
  }, [editing, reload])
  useEffect(() => {
    // Include reconnects so an activation during a dropped connection isn't missed.
    return live(
      client,
      (type) => {
        if (['ready', 'permissions.changed', 'groups.changed', 'organization.changed'].includes(type))
          refreshOverview()
      },
      () => revoked(),
    )
  }, [client, reload])
  useReturnRefresh(() => {
    if (section === 'security') refreshHistory((v) => v + 1)
    else if (!policies && section !== 'hr') refreshOverview()
  })
  const close = () => {
    editorGuard.reset()
    open(undefined)
    setError('')
  }
  const settings = data && saved?.loaded === data.settings ? saved.settings : data?.settings
  const changeSettings = (settings: Schema['Settings']) => {
    if (data) keep({ loaded: data.settings, settings })
    onSettings(settings)
    refreshHistory((n) => n + 1)
    reload()
  }
  const save = <T,>(job: () => Promise<T>, message: string | ((result: T) => string), again?: AdminEdit) =>
    void run(async () => {
      const result = await job()
      close()
      if (result && typeof result === 'object' && 'accounts' in result)
        share({ batch: result as unknown as Schema['IssuedBatch'], again })
      toast.success(typeof message === 'function' ? message(result) : message)
      reload()
    })
  const name = session.membership.tenantName
  const me = session.membership.membershipId
  const { members = [], changes = [], groups = [] } = data ?? {}
  const teams = (ordered && ordered.loaded === data?.teams ? ordered.teams : data?.teams) ?? []
  const counts = {
    active: data?.overview.activeMembers ?? 0,
    pending: data?.overview.pendingAccounts ?? 0,
    expired: data?.overview.expiredAccounts ?? 0,
    suspended: data?.overview.suspendedMembers ?? 0,
  }
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0)
  const current = teams.find((t) => t.id === teamId)
  const scope = orgScope(teams, members)
  const staff = current && scope.members(current.id)
  const inView = (m: Schema['AdminMember']) =>
    (memberFilter === 'all' || memberState(m) === memberFilter) &&
    (memberView !== '권한' ||
      m.owner ||
      m.roles.admin ||
      m.roles.hrAll ||
      m.roles.hrTeamIds.length > 0 ||
      m.roles.leadTeamIds.length > 0) &&
    [m.email, m.displayName].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const filtered = (staff?.main ?? members).filter(inView)
  const extra = staff?.extra.filter(inView) ?? []
  const editable = (m: Schema['AdminMember']) =>
    m.status !== 'departed' &&
    (m.id === me ||
      session.owner ||
      (!m.owner && !m.roles.admin && !m.roles.hrAll && !m.roles.hrTeamIds.length))
  const sortable = memberView === '조직' && orderable(teams)
  const teamNames = new Map(teams.map((t) => [t.id, t.name]))
  const names = (ids: string[]) =>
    ids
      .map((id) => teamNames.get(id))
      .filter(Boolean)
      .join(' · ') || '소속 조직 없음'
  const ownProfile = members.find((m) => m.id === me)
  const selectTeam = (id: string) => {
    team(id)
    if (!id) filterMembers('all')
    if (memberView !== '권한') selectView(id ? '조직' : '전체 구성원')
  }
  const issue = (
    <div className="mx-inline ma-issue">
      <Button variant="secondary" onClick={() => open({ kind: 'bulk' })}>
        <FileSpreadsheet size={16} />
        일괄 발급
      </Button>
      <Button
        variant={teams.length ? 'primary' : 'secondary'}
        onClick={() => open({ kind: 'issue', teamIds: current ? [current.id] : [] })}
      >
        <UserPlus size={16} />
        계정 발급
      </Button>
    </div>
  )
  if (!data && !problem) return <Starting />
  return (
    <PhotoProvider client={client} people={data?.members}>
      <ManagementLayout
        bodyElement="main"
        variant="admin"
        scope={name}
        logo={<ShellLogo client={client} logo={session.logo} company={name} />}
        profile={ownProfile?.displayName ?? '관리자'}
        role={session.owner ? '최고관리자' : '관리자'}
        items={sections}
        activeId={section}
        onSelect={(id) => {
          if (id === section) return
          guard.request(() => go(id), (unsaved || asking > 0) && id !== preferencesTab.id)
        }}
        onExit={() => guard.request(onExit, unsaved || asking > 0)}
      >
        {guard.dialog}
        <Header title={selected?.label ?? '관리자 시스템'}>
          {(section === 'home' || section === 'members') && data && issue}
        </Header>
        {section === 'hr' ? (
          <HR
            client={client}
            session={session}
            correctionId={linked}
            addRank={() => {
              go('members')
              selectView(catalogTab)
              setCatalogKind('ranks')
            }}
          />
        ) : (
          <div className={policies ? 'msw-section' : 'mx-body'} key={section}>
            {policies && (
              <Policies
                area={section}
                client={client}
                session={session}
                initialKind={policy}
                onDirtyChange={setUnsaved}
              />
            )}
            {!data ? (
              <Loading error={problem} reload={reload} />
            ) : (
              <>
                {section === 'home' && (
                  <>
                    <button type="button" className="mx-domain-link ma-domain" onClick={() => go('settings')}>
                      {name} · {activeDomain(data.overview)} <ChevronRight size={14} aria-hidden />
                    </button>
                    {teams.length === 0 ? (
                      <div className="mx-idcard ma-first-team">
                        <div>
                          <strong>등록된 조직이 없어요</strong>
                          <Button onClick={() => open({ kind: 'create-team', parentId: '' })}>
                            <Plus size={16} />첫 조직 만들기
                          </Button>
                        </div>
                        <img src={kit} alt="" />
                      </div>
                    ) : ownProfile && !ownProfile.teamIds.length && session.owner ? (
                      <div className="mx-idcard">
                        <strong>내 소속 조직을 선택해 주세요</strong>
                        <p className="mx-muted">소속을 변경하면 다시 로그인해야 해요.</p>
                        <div>
                          <Button onClick={() => open({ kind: 'member', member: ownProfile })}>
                            내 소속 설정
                          </Button>
                        </div>
                      </div>
                    ) : null}
                    <div className="ma-member-stats">
                      <div className="mx-row">
                        <h2>
                          구성원 {total}명 <small>퇴사 {data.overview.departedMembers}명</small>
                        </h2>
                        <Button size="sm" variant="ghost" onClick={() => go('members')}>
                          구성원 보기
                          <ArrowRight size={16} />
                        </Button>
                      </div>
                      <Metrics
                        items={memberStates.flatMap(({ id, label, icon, tone }) =>
                          id === 'departed'
                            ? []
                            : {
                                label,
                                icon,
                                tone,
                                value: counts[id] + '명',
                                note: id === 'expired' ? '임시 비밀번호 만료' : undefined,
                                onClick: () => {
                                  go('members')
                                  filterMembers(id)
                                },
                              },
                        )}
                      />
                    </div>
                    <div className="ma-pair">
                      <section className="ma-card">
                        <div className="mx-row">
                          <h2>최근 변경</h2>
                          <Button variant="ghost" size="sm" onClick={() => go('security')}>
                            전체 보기
                            <ArrowRight size={16} />
                          </Button>
                        </div>
                        <History entries={changes.slice(0, 3)} zone={session.timeZone} summary />
                      </section>
                      <section className="ma-card">
                        <h2>업무 정책</h2>
                        <div className="ma-shortcuts">
                          {policyLinks.map(({ id, section: page, title, icon: Icon }) => {
                            const version = data.overview.policyVersions[id]
                            return (
                              <button type="button" key={id} onClick={() => go(page, id)}>
                                <IconTile
                                  icon={Icon}
                                  size="section"
                                  tone={id === 'work' ? 'blue' : id === 'leave' ? 'mint' : 'peach'}
                                />
                                <span className="mx-grow">
                                  <strong>{title}</strong>
                                  {version && <small>최근 발행 v{version}</small>}
                                </span>
                                <Badge tone={version ? 'success' : 'warning'}>
                                  {version ? '발행됨' : '미설정'}
                                </Badge>
                                <ChevronRight size={18} aria-hidden />
                              </button>
                            )
                          })}
                        </div>
                      </section>
                    </div>
                  </>
                )}
                {section === 'members' && (
                  <>
                    <div className="ma-member-tabs">
                      <MemberTabs
                        active={memberView}
                        onSelect={(next) =>
                          guard.request(() => {
                            setOrdering(false)
                            selectView(next)
                            team(next === '조직' ? (current?.id ?? teams[0]?.id ?? '') : '')
                            search('')
                            filterMembers('all')
                          }, unsaved)
                        }
                      />
                    </div>
                    {memberView === catalogTab ? (
                      <CatalogView
                        catalog={data.catalog}
                        initialKind={catalogKind}
                        members={members}
                        teams={teams}
                        onEdit={(list) => open({ kind: 'catalog', list })}
                        editable={editable}
                        onMember={(member) => open({ kind: 'access', member })}
                      />
                    ) : memberView === '그룹' ? (
                      <GroupsPanel
                        groups={groups}
                        members={members}
                        teams={teams}
                        selectedId={groupId}
                        onSelect={pickGroup}
                        onCreate={() => open({ kind: 'create-group' })}
                        onEdit={(group) => open({ kind: 'group', group })}
                        onDelete={(group) => open({ kind: 'delete-group', group })}
                      />
                    ) : (
                      <div className="mx-organization ma-organization">
                        <div className="ma-card">
                          {ordering ? (
                            <TeamOrder
                              client={client}
                              teams={teams}
                              onDirtyChange={setUnsaved}
                              onClose={(saved) => {
                                if (saved && data) setOrdered({ loaded: data.teams, teams: saved })
                                setOrdering(false)
                              }}
                              reload={reload}
                            />
                          ) : (
                            <>
                              <div className="mx-row">
                                <h2>
                                  <IconTile icon={Network} size="section" />
                                  조직
                                </h2>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => open({ kind: 'create-team', parentId: current?.id ?? '' })}
                                >
                                  <Plus size={16} />새 조직
                                </Button>
                              </div>
                              <div className="ma-tree">
                                <OrgTree
                                  nodes={[
                                    { id: '', name, count: members.length, children: scope.nodes(null) },
                                  ]}
                                  selectedId={current?.id ?? ''}
                                  onSelect={selectTeam}
                                />
                              </div>
                              <div className="ma-team-list">
                                <button type="button" aria-pressed={!current} onClick={() => selectTeam('')}>
                                  {name} {members.length}
                                </button>
                                {teams.map((t) => (
                                  <button
                                    type="button"
                                    key={t.id}
                                    aria-pressed={t.id === current?.id}
                                    aria-description={t.organizationType === 'division' ? '본부' : '팀'}
                                    onClick={() => selectTeam(t.id)}
                                  >
                                    {t.name} {scope.members(t.id).main.length}
                                  </button>
                                ))}
                              </div>
                              {(current || sortable) && (
                                <div className="ma-tree-actions">
                                  {current && (
                                    <Button
                                      variant="secondary"
                                      onClick={() => open({ kind: 'team', team: current })}
                                    >
                                      조직 편집
                                    </Button>
                                  )}
                                  {sortable && (
                                    <Button variant="secondary" onClick={() => setOrdering(true)}>
                                      순서 바꾸기
                                    </Button>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                        <div className="ma-card">
                          {!session.owner && (
                            <p className="mx-muted">
                              관리자와 인사·근태·휴가 담당자 계정은 최고관리자만 수정할 수 있어요.
                            </p>
                          )}
                          <div className="ma-filters ma-filters-line">
                            <h2>
                              {current?.name ?? (memberView === '권한' ? '관리 권한' : '전체 구성원')}{' '}
                              <Badge>{filtered.length}명</Badge>
                            </h2>
                            <SearchField
                              label="구성원 검색"
                              value={query}
                              placeholder="이름·아이디 검색"
                              onChange={(e) => search(e.target.value)}
                            />
                            <Select
                              compact
                              aria-label="계정 상태"
                              className="mx-member-filter"
                              value={memberFilter}
                              onChange={(e) => filterMembers(e.target.value as typeof memberFilter)}
                            >
                              <option value="all">모든 상태</option>
                              {memberStates.map(({ id, label }) => (
                                <option key={id} value={id}>
                                  {label}
                                </option>
                              ))}
                            </Select>
                          </div>
                          {memberView === '조직' &&
                            (current ? (
                              <p className="mx-muted">
                                조직장{' '}
                                {members
                                  .filter((m) => m.roles.leadTeamIds.includes(current.id))
                                  .map((m) => m.displayName)
                                  .join(', ') || '미지정'}{' '}
                                · 상위 조직 {teams.find((t) => t.id === current.parentId)?.name ?? name}
                              </p>
                            ) : (
                              <Notice>조직을 먼저 만들어 주세요.</Notice>
                            ))}
                          {filtered.length || extra.length ? (
                            <div className="mx-list ma-members">
                              {[...filtered, ...extra].map((m, index) => {
                                const content = (
                                  <>
                                    <MemberAvatar
                                      memberId={m.id}
                                      name={m.displayName}
                                      size={39}
                                      tone={(['lilac', 'blue', 'rose', 'mint', 'peach'] as const)[index % 5]}
                                    />
                                    <span className="mx-grow">
                                      <b>{m.displayName}</b> {m.id === me && <Badge>나</Badge>}
                                      {extra.includes(m) && <Badge>겸직</Badge>}
                                      {m.owner && <Badge>최고관리자</Badge>}
                                      {memberState(m) !== 'active' && (
                                        <Badge tone={m.status === 'departed' ? 'neutral' : 'warning'}>
                                          {memberStates.find((state) => state.id === memberState(m))?.label}
                                        </Badge>
                                      )}
                                      <small>
                                        {memberView === '권한' ? (
                                          <>
                                            {roleLabel(m.roles)}
                                            {m.roles.leadTeamIds.length
                                              ? ' · ' + names(m.roles.leadTeamIds) + ' 조직장'
                                              : ''}
                                          </>
                                        ) : (
                                          <>
                                            <span>{m.email}</span> · {names(m.teamIds)}
                                          </>
                                        )}
                                      </small>
                                    </span>
                                  </>
                                )
                                // A row nobody here may change is plain text, without the arrow.
                                return editable(m) ? (
                                  <button
                                    type="button"
                                    key={m.id}
                                    onClick={() => open({ kind: 'access', member: m })}
                                  >
                                    {content}
                                    <ChevronRight size={16} aria-hidden />
                                  </button>
                                ) : (
                                  <div key={m.id}>{content}</div>
                                )
                              })}
                            </div>
                          ) : (
                            <EmptyState
                              icon={UsersRound}
                              title={
                                query.trim() || memberFilter !== 'all'
                                  ? '검색 결과가 없어요'
                                  : '구성원이 없어요'
                              }
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
                {section === 'settings' && (
                  <div className="ma-setting-tabs">
                    <Tabs
                      label="회사 설정 메뉴"
                      items={settingTabs}
                      active={settingsTab}
                      onChange={selectSettings}
                    />
                  </div>
                )}
                {section === 'settings' && settingsTab === settingTabs[1] && (
                  <CompanyHolidays client={client} />
                )}
                {section === 'settings' && settings && settingsTab === settingTabs[0] && (
                  <div className="ma-pair ma-company-settings">
                    <section className="ma-card">
                      <h2>
                        <IconTile icon={Building2} tone="peach" size="section" />
                        회사 정보
                      </h2>
                      <dl className="ma-rows">
                        <LogoRow
                          client={client}
                          company={name}
                          settings={settings}
                          onAsking={setAsking}
                          onChange={changeSettings}
                        />
                        <NameRow
                          client={client}
                          settings={settings}
                          onAsking={setAsking}
                          onChange={changeSettings}
                          reload={reload}
                          company={name}
                          owner={session.owner}
                        />
                        <DomainRow
                          overview={data.overview}
                          client={client}
                          reload={reload}
                          onAsking={setAsking}
                          owner={session.owner}
                        />
                      </dl>
                    </section>
                    <ThemeCard
                      client={client}
                      settings={settings}
                      onAsking={setAsking}
                      onChange={changeSettings}
                      reload={reload}
                    />
                  </div>
                )}
                {section === 'security' && (
                  <>
                    <div className="ma-setting-tabs">
                      <Tabs label="보안 메뉴" items={['변경 이력']} active="변경 이력" onChange={() => {}} />
                    </div>
                    <ChangeHistory client={client} zone={session.timeZone} revision={historyRevision} />
                  </>
                )}
              </>
            )}
          </div>
        )}
        {issued && (
          <IssuedAccounts
            batch={issued.batch}
            close={() => share(undefined)}
            again={
              issued.again &&
              (() => {
                share(undefined)
                open(issued.again)
              })
            }
          />
        )}
        <Modal
          open={!!edit}
          width={
            edit?.kind === 'access'
              ? 'account'
              : edit?.kind === 'team' || edit?.kind === 'create-team' || edit?.kind === 'delete-group'
                ? 'narrow'
                : 'default'
          }
          onOpenChange={(v) => {
            if (!v && !busy) editorGuard.request(close)
          }}
          title={
            reviewTitle ??
            (edit?.kind === 'catalog'
              ? catalogLabels[edit.list] + ' 목록 변경'
              : edit
                ? editTitles[edit.kind]
                : '')
          }
        >
          {editorGuard.dialog}
          {edit && data && (
            <div
              onChangeCapture={
                edit.kind === 'issue' ||
                edit.kind === 'create-team' ||
                edit.kind === 'team' ||
                edit.kind === 'create-group' ||
                edit.kind === 'group'
                  ? editorGuard.markEdited
                  : undefined
              }
            >
              <Editor
                onReviewTitle={setReviewTitle}
                onEdited={editorGuard.markEdited}
                edit={edit}
                cancel={() => {
                  if (!busy) editorGuard.request(close)
                }}
                me={me}
                owner={session.owner}
                onAccessChange={onAccessChange}
                onEdit={open}
                client={client}
                {...data}
                save={save}
                busy={busy}
                error={error}
                refresh={() => {
                  close()
                  reload()
                }}
              />
            </div>
          )}
        </Modal>
      </ManagementLayout>
    </PhotoProvider>
  )
}

function History({
  entries,
  zone,
  summary = false,
  filtered = false,
}: {
  entries: Schema['AdminChange'][]
  zone: string
  summary?: boolean
  filtered?: boolean
}) {
  const [selected, inspect] = useState<string>()
  const detail = entries.find((item) => item.id === selected)
  if (!entries.length) return <EmptyState title={filtered ? '검색 결과가 없어요' : '변경 이력이 없어요'} />
  return (
    <>
      <div className={summary ? 'ma-shortcuts' : 'ma-log'}>
        {!summary && (
          <div className="ma-log-head" aria-hidden>
            <span>변경 일시</span>
            <span>변경자</span>
            <span>변경 내용</span>
            <span>버전</span>
          </div>
        )}
        {entries.map((item) => (
          <button
            type="button"
            className={summary ? undefined : 'ma-log-row'}
            key={item.id}
            onClick={() => inspect(item.id)}
          >
            {summary ? (
              <>
                <IconTile size="section" {...changeMark(item.category)} />
                <span className="mx-grow">
                  <strong>{label(item)}</strong>
                  <small>
                    {item.actor.displayName} · {stamp(item.at, zone)}
                  </small>
                </span>
              </>
            ) : (
              <>
                <span className="ma-log-source">
                  <time dateTime={item.at}>{stamp(item.at, zone)}</time>
                  <span>{item.actor.displayName}</span>
                </span>
                <strong>{label(item)}</strong>
                <span className="ma-log-result">{item.version ? 'v' + item.version : '—'}</span>
              </>
            )}
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      <Modal open={!!detail} width="narrow" title="변경 이력 상세" onOpenChange={() => inspect(undefined)}>
        {detail && (
          <div className="mx-form">
            <h3>{label(detail)}</h3>
            <dl className="mx-facts">
              <div>
                <dt>변경 일시</dt>
                <dd>
                  {stamp(detail.at, zone)} · {zone}
                </dd>
              </div>
              <div>
                <dt>변경자</dt>
                <dd>{detail.actor.displayName}</dd>
              </div>
              {detail.detail && (
                <>
                  <div>
                    <dt>항목</dt>
                    <dd>{detailFields[detail.detail.kind]}</dd>
                  </div>
                  <div>
                    <dt>변경 전</dt>
                    <dd>{detail.detail.before ?? '없음'}</dd>
                  </div>
                  <div>
                    <dt>변경 후</dt>
                    <dd>{detail.detail.after ?? '없음'}</dd>
                  </div>
                </>
              )}
              {detail.version && (
                <div>
                  <dt>버전</dt>
                  <dd>v{detail.version}</dd>
                </div>
              )}
              {detail.effectiveFrom && (
                <div>
                  <dt>적용일</dt>
                  <dd>{dayLabel(detail.effectiveFrom, true)}부터</dd>
                </div>
              )}
              <div>
                <dt>기록 번호</dt>
                <dd>{detail.id}</dd>
              </div>
            </dl>
            <div className="mx-actions">
              <Button onClick={() => inspect(undefined)}>확인</Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}

// Dates the change history can be filtered by; the last day is sent as the next midnight.
const within: FieldRule<never> = {
  late: (date) =>
    (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '0001-01-01' || date > '9999-12-30') &&
    '0001-01-01부터 9999-12-30 사이 날짜로 입력해 주세요.',
}
const until = endAfter('from', '마지막 날은 시작일과 같거나 이후 날짜로 선택해 주세요.', true)
function ChangeHistory({ client, zone, revision }: { client: Client; zone: string; revision: number }) {
  const [filters, filter] = useState('')
  const [showDates, toggleDates] = useState(false)
  const [period, setPeriod] = useState('전체 기간')
  const [cursors, move] = useState<string[]>([])
  const fields = useFieldErrors<'from' | 'last'>('ma-history')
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
    fields.clear()
    if (filters === settings && !cursor) reload()
  }
  return (
    <div className="ma-card">
      <form
        className="ma-change-filter"
        noValidate
        onReset={() => {
          apply('')
          setPeriod('전체 기간')
          toggleDates(false)
        }}
        onSubmit={(event) => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const category = String(values.get('category') || '')
          const from = String(values.get('from') || '')
          const last = String(values.get('last') || '')
          if (!fields.check({})) return toggleDates(true)
          const next = new URLSearchParams()
          if (category) next.set('category', category)
          if (from) next.set('from', from)
          if (last) {
            const until = new Date(last + 'T00:00:00Z')
            until.setUTCDate(until.getUTCDate() + 1)
            next.set('to', until.toISOString().slice(0, 10))
          }
          apply(next.toString())
          // An open end can reach another year.
          const full = !from || !last || from.slice(0, 4) !== last.slice(0, 4)
          setPeriod(
            from || last
              ? (from ? dayLabel(from, full) : '처음') + ' ~ ' + (last ? dayLabel(last, full) : '현재')
              : '전체 기간',
          )
        }}
      >
        <div className="mx-row">
          <div className="mx-inline">
            <Select
              compact
              aria-label="변경 분류"
              name="category"
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
            >
              <option value="">전체</option>
              {Object.entries(categories).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
            <Button aria-expanded={showDates} variant="secondary" onClick={() => toggleDates((v) => !v)}>
              <CalendarDays size={17} />
              {period}
            </Button>
          </div>
          <div className="mx-inline">
            <small className="mx-muted">{zone}</small>
            <Button type="reset" variant="ghost">
              초기화
            </Button>
          </div>
        </div>
        <div hidden={!showDates}>
          <div className="mx-change-filter">
            <label>
              시작일
              <Input
                name="from"
                type="date"
                min="0001-01-01"
                max="9999-12-30"
                {...fields.field('from', within)}
              />
              {fields.message('from')}
            </label>
            <label>
              마지막 날
              <Input
                name="last"
                type="date"
                min="0001-01-01"
                max="9999-12-30"
                {...fields.field('last', {
                  ...until,
                  late: (date, other) => within.late?.(date, () => '') || until.late?.(date, other),
                })}
              />
              {fields.message('last')}
            </label>
            <div className="mx-inline">
              <Button type="submit" disabled={!data && !error}>
                조회
              </Button>
            </div>
          </div>
        </div>
      </form>
      {data ? (
        <>
          <History entries={data.items} zone={zone} filtered={!!filters} />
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
    </div>
  )
}
