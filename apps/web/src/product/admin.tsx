import { useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { Avatar, Badge, Button, IconButton, Input, Modal, Notice, SearchField } from '@mingle/ui'
import { ManagementLayout, OrgTree, type OrgNode } from '@mingle/ui/patterns/people'
import {
  Building2,
  ChevronRight,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  MailPlus,
  Palette,
  Plus,
  RefreshCw,
  UsersRound,
} from 'lucide-react'
import type { Client } from './api'
import { Editor, editTitles, type AdminEdit } from './admin-edit'
import { Header, Loading, Metrics, roleLabel, stamp, useAction, useLoad } from './controls'

import { HR } from './staff'
import { Policies } from './business'
import { BookUser, SlidersHorizontal } from 'lucide-react'
const hrTab = { id: 'hr', label: '인사 관리', icon: <BookUser size={19} /> }
const adminTabs = [
  { id: 'home', label: '관리 홈', icon: <LayoutDashboard size={19} /> },
  { id: 'members', label: '조직·계정', icon: <UsersRound size={19} /> },
  { id: 'invitations', label: '초대 관리', icon: <Mail size={19} /> },
  { id: 'settings', label: '테마·시간대', icon: <Palette size={19} /> },
  { id: 'policies', label: '정책 설정', icon: <SlidersHorizontal size={19} /> },
  { id: 'changes', label: '변경 이력', icon: <ListChecks size={19} /> },
]
const categories: Record<Schema['ChangeCategory'], string> = {
  organization: '조직',
  invitation: '초대',
  membership: '회사 소속',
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
  reactivated: '재활성화',
  published: '적용',
}
const inviteStages = { pending: '대기 중', expired: '만료', accepted: '수락 완료', revoked: '취소' }
type AdminProps = {
  session: Schema['Session']
  client: Client
  onExit: () => void
  onLogout: () => void
  onSwitch: () => void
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
          <IconButton label="회사 전환" onClick={props.onSwitch}>
            <Building2 size={18} />
          </IconButton>
          <IconButton label="로그아웃" onClick={props.onLogout}>
            <LogOut size={17} />
          </IconButton>
        </Header>
        <HR session={props.session} client={props.client} />
      </ManagementLayout>
    )
  return <CompanyAdmin {...props} />
}
function ShareInvitation({
  email,
  url,
  expires,
  close,
}: {
  email: string
  url: string
  expires: string
  close: () => void
}) {
  const [status, report] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      report('초대 링크를 복사했어요.')
    } catch {
      report('링크를 선택해 직접 복사해 주세요.')
    }
  }
  return (
    <Modal
      open
      title="초대 링크 전달"
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <div className="mx-form">
        <p>
          <strong>{email}</strong> 계정으로 로그인한 사람이 초대를 수락할 수 있어요. 본인에게만 링크를
          전달하세요.
        </p>
        <label htmlFor="mx-issued">
          초대 링크
          <Input
            id="mx-issued"
            value={url}
            readOnly
            autoComplete="off"
            spellCheck={false}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <p className="mx-muted">
          {expires}까지 유효해요. 이 창을 닫으면 링크를 다시 발급해야 해요. 시범 환경에서는 외부 메일을
          발송하지 않아요.
        </p>
        {status && <p role="status">{status}</p>}
        <div className="mx-actions">
          <Button variant="secondary" onClick={close}>
            완료
          </Button>
          <Button onClick={copy}>초대 링크 복사</Button>
        </div>
      </div>
    </Modal>
  )
}
function CompanyAdmin({ session, client, onExit, onLogout, onSwitch, onSettings }: AdminProps) {
  const sections = session.menus.includes('hr') ? [...adminTabs, hrTab] : adminTabs
  const [section, navigate] = useState('home')
  const [teamId, team] = useState('')
  const [query, search] = useState('')
  const [edit, open] = useState<AdminEdit>()
  const [issued, share] = useState<Schema['Invitation']>()
  const [feedback, notify] = useState('')
  const { run, busy, error, setError } = useAction()
  const selected = sections.find((item) => item.id === section)
  const go = (id: string) => {
    notify('')
    search('')
    team('')
    navigate(id)
  }
  const {
    data,
    error: problem,
    reload,
  } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [overview, teams, members, invitations, settings, changes] = await Promise.all([
          client.request<Schema['AdminOverview']>('/admin/overview', { signal }),
          client.list<Schema['Team']>('/admin/teams', { signal }),
          client.list<Schema['AdminMember']>('/admin/members', { signal }),
          client.list<Schema['Invitation']>('/admin/invitations', { signal }),
          client.request<Schema['Settings']>('/admin/settings', { signal }),
          client.list<Schema['AdminChange']>('/admin/change-history', { signal }),
        ])
        return { overview, teams, members, invitations, settings, changes }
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
      if (edit?.kind === 'invite') go('invitations')
      if (
        (edit?.kind === 'invite' || edit?.kind === 'reissue') &&
        result &&
        typeof result === 'object' &&
        'inviteUrl' in result &&
        result.inviteUrl
      )
        share(result as Schema['Invitation'])
      notify(message)
      reload()
    })
  const name = session.membership.tenantName
  const me = session.membership.membershipId
  const { teams = [], members = [], changes = [], invitations = [] } = data ?? {}
  const current = teams.find((t) => t.id === teamId)
  const filtered = members.filter(
    (m) =>
      (!current || m.teamIds.includes(current.id)) &&
      [m.email, m.displayName].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const last = members.filter((m) => m.status === 'active' && m.roles.admin).length === 1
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
  const invite = (
    <Button onClick={() => open({ kind: 'invite', teamId: current?.id ?? '' })}>
      <MailPlus size={17} />
      구성원 초대
    </Button>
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
        <IconButton label="회사 전환" onClick={onSwitch}>
          <Building2 size={18} />
        </IconButton>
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
                  {invite}
                </div>
                <Metrics
                  items={[
                    ['활성 구성원', data.overview.activeMembers + '명', () => go('members')],
                    ['소속 팀', data.overview.teamCount + '개', () => go('members')],
                    ['초대 대기', data.overview.pendingInvitations + '건', () => go('invitations')],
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
                            : item.id === 'invitations'
                              ? '초대 상태 확인과 재발급'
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
                    {invite}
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
                    <SearchField
                      label="구성원 검색"
                      value={query}
                      placeholder="이름 또는 이메일 검색"
                      onChange={(e) => search(e.target.value)}
                    />
                    <h3>
                      {current?.name ?? '전체 구성원'} · {filtered.length}명
                    </h3>
                    {filtered.length ? (
                      <div className="mx-list">
                        {filtered.map((m) => (
                          <div key={m.id}>
                            <Avatar name={m.displayName} />
                            <div className="mx-grow">
                              <b>{m.displayName}</b> {m.id === me && <Badge>나</Badge>}
                              {m.status === 'suspended' && <Badge tone="warning">정지</Badge>}
                              <small>{m.email}</small>
                              <small>
                                {names(m.teamIds)} · {roleLabel(m.roles)}
                              </small>
                              {last && m.roles.admin && m.status === 'active' && (
                                <small>마지막 활성 관리자</small>
                              )}
                            </div>
                            <div className="mx-inline">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => open({ kind: 'member', member: m })}
                              >
                                {m.status === 'active' ? '역할 관리' : '재활성화'}
                              </Button>
                              {m.id !== me && m.status === 'active' && !(last && m.roles.admin) && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => open({ kind: 'suspend', member: m })}
                                >
                                  정지
                                </Button>
                              )}
                            </div>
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
            {section === 'invitations' && (
              <>
                <div className="mx-row">
                  <h2>초대 내역</h2>
                  {invite}
                </div>
                {invitations.length ? (
                  <div className="mx-list">
                    {invitations.map((item) => (
                      <div key={item.id}>
                        <div className="mx-grow">
                          <b>{item.email}</b>
                          <small>
                            {names(item.teamIds)} · {roleLabel(item.roles)}
                          </small>
                          <small>만료 {stamp(item.expiresAt, session.timeZone)}</small>
                        </div>
                        <Badge tone={item.status === 'pending' ? 'accent' : 'neutral'}>
                          {inviteStages[item.status]}
                        </Badge>
                        <div className="mx-inline">
                          {(item.status === 'pending' || item.status === 'expired') && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => open({ kind: 'reissue', invitation: item })}
                            >
                              재발급
                            </Button>
                          )}
                          {item.status === 'pending' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => open({ kind: 'revoke', invitation: item })}
                            >
                              초대 취소
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mx-empty">아직 초대 내역이 없어요.</p>
                )}
              </>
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
      {issued?.inviteUrl && (
        <ShareInvitation
          email={issued.email}
          url={issued.inviteUrl}
          expires={stamp(issued.expiresAt, session.timeZone)}
          close={() => share(undefined)}
        />
      )}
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
