import { useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { Avatar, Badge, Button, IconButton, Modal, Notice, SearchField } from '@mingle/ui'
import { ManagementLayout, OrgTree, type OrgNode } from '@mingle/ui/patterns/people'
import {
  ChevronRight,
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
  UsersRound,
} from 'lucide-react'
import type { Client } from './api'
import { Editor, editTitles, type AdminEdit } from './admin-edit'
import { Header, Loading, Metrics, roleLabel, stamp, useAction, useLoad } from './controls'

import { IssuedAccounts } from './issued-accounts'
import { CompanyDomain } from './account-policy'
import { HR } from './staff'
import { Policies } from './business'
const hrTab = { id: 'hr', label: '인사 관리', icon: <BookUser size={19} /> }
const adminTabs = [
  { id: 'home', label: '관리 홈', icon: <LayoutDashboard size={19} /> },
  { id: 'members', label: '조직·계정', icon: <UsersRound size={19} /> },
  { id: 'domain', label: '회사 도메인', icon: <Globe2 size={19} /> },
  { id: 'settings', label: '테마·시간대', icon: <Palette size={19} /> },
  { id: 'policies', label: '정책 설정', icon: <SlidersHorizontal size={19} /> },
  { id: 'changes', label: '변경 이력', icon: <ListChecks size={19} /> },
]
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
  published: '적용',
}
type AdminProps = {
  session: Schema['Session']
  client: Client
  onExit: () => void
  onLogout: () => void
  onAccessChange: () => void
  onSettings: (settings: Schema['Settings']) => void
}

export function Admin(props: AdminProps) {
  if (!props.session.menus.includes('admin'))
    return (
      <ManagementLayout
        bodyElement="main"
        variant="admin"
        scope={props.session.membership.tenantName}
        items={[hrTab]}
        activeId="hr"
        onSelect={() => {}}
        onExit={props.onExit}
      >
        <Header title="인사 관리">
          <IconButton label="로그아웃" onClick={props.onLogout}>
            <LogOut size={17} />
          </IconButton>
        </Header>
        <HR session={props.session} client={props.client} />
      </ManagementLayout>
    )
  return <CompanyAdmin {...props} />
}
function CompanyAdmin({ session, client, onExit, onLogout, onAccessChange, onSettings }: AdminProps) {
  const sections = session.menus.includes('hr') ? [...adminTabs, hrTab] : adminTabs
  const [section, navigate] = useState('home')
  const [teamId, team] = useState('')
  const [query, search] = useState('')
  const [pending, showPending] = useState(false)
  const [edit, open] = useState<AdminEdit>()
  const [issued, share] = useState<Schema['IssuedBatch']>()
  const [feedback, notify] = useState('')
  const { run, busy, error, setError } = useAction()
  const selected = sections.find((item) => item.id === section)
  const go = (id: string) => {
    notify('')
    search('')
    team('')
    showPending(false)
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
          client.list<Schema['AdminChange']>('/admin/change-history', { signal }),
        ])
        return { overview, teams, members, settings, changes }
      },
      [client],
    ),
  )
  const close = () => {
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
      (!pending || (m.firstLogin && m.status === 'active')) &&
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
  const history = (entries: Schema['AdminChange'][]) =>
    entries.length ? (
      <div className="mx-list">
        {entries.map((item) => (
          <div key={item.id}>
            <div className="mx-grow">
              <b>
                {categories[item.category]} {actions[item.action]}
              </b>
              <small>
                {item.actor.displayName} · {stamp(item.at, session.timeZone)}
                {item.effectiveFrom ? ' · ' + item.effectiveFrom + '부터' : ''}
              </small>
            </div>
            {item.version && <Badge tone="neutral">버전 {item.version}</Badge>}
          </div>
        ))}
      </div>
    ) : (
      <p className="mx-empty">아직 변경 이력이 없어요.</p>
    )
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
      onSelect={go}
      onExit={onExit}
    >
      <Header title={selected?.label ?? '고객사 관리'}>
        {section !== 'policies' && section !== 'hr' && (
          <IconButton
            label="새로고침"
            onClick={() => {
              notify('')
              reload()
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
        {section === 'policies' && <Policies client={client} session={session} />}
        {section === 'hr' && session.menus.includes('hr') && <HR client={client} session={session} />}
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
                    <p className="mx-muted">구성원과 팀을 관리하고 회사 설정을 변경하세요.</p>
                  </div>
                  {issue}
                </div>
                <Metrics
                  items={[
                    ['활성 구성원', data.overview.activeMembers + '명', () => go('members')],
                    ['소속 팀', data.overview.teamCount + '개', () => go('members')],
                    [
                      '첫 로그인 대기',
                      data.overview.pendingAccounts + '명',
                      () => {
                        go('members')
                        showPending(true)
                      },
                    ],
                    ['현재 테마', themes[data.overview.theme].name, () => go('settings')],
                  ]}
                />
                <h3>빠른 관리</h3>
                <div className="mx-list">
                  {sections.slice(1, 4).map((item) => (
                    <button type="button" key={item.id} onClick={() => go(item.id)}>
                      <span className="mx-glyph">{item.icon}</span>
                      <div className="mx-grow">
                        <b>{item.label}</b>
                        <small>
                          {item.id === 'members'
                            ? '팀 편집과 역할 관리'
                            : item.id === 'domain'
                              ? (data.overview.customDomain ?? data.overview.domain)
                              : themes[data.settings.theme].name + ' · ' + data.settings.timeZone}
                        </small>
                      </div>
                      <ChevronRight size={17} />
                    </button>
                  ))}
                </div>
                <div className="mx-row">
                  <h3>최근 변경</h3>
                  <Button variant="ghost" size="sm" onClick={() => go('changes')}>
                    전체 보기
                    <ChevronRight size={15} />
                  </Button>
                </div>
                {history(changes.slice(0, 4))}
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
                      <Button
                        aria-pressed={pending}
                        size="sm"
                        variant={pending ? 'primary' : 'secondary'}
                        onClick={() => showPending(!pending)}
                      >
                        첫 로그인 대기만 보기
                      </Button>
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
                <p className="mx-muted">확정된 변경만 표시합니다. {session.timeZone} 기준</p>
                {history(changes)}
              </>
            )}
          </>
        )}
      </div>
      {issued && <IssuedAccounts batch={issued} close={() => share(undefined)} />}
      <Modal
        open={!!edit}
        onOpenChange={(v) => {
          if (!v && !busy) close()
        }}
        title={edit ? editTitles[edit.kind] : ''}
      >
        {edit && data && (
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
        )}
      </Modal>
    </ManagementLayout>
  )
}
