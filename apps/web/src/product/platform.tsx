import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Badge, Button, IconButton, Input, Modal, Notice, SearchField } from '@mingle/ui'
import { ManagementLayout } from '@mingle/ui/patterns/people'
import type { Schema } from '@mingle/contracts'
import { themes, type Theme } from '@mingle/themes'
import {
  Building2,
  ChevronRight,
  LayoutDashboard,
  ListChecks,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { ApiError, createClient, type Client } from './api'
import {
  alertFor,
  Gate,
  Header,
  Loading,
  Metrics,
  read,
  SettingsFields,
  stamp,
  submitted,
  useAction,
  useLoad,
} from './controls'
import { Credentials } from './credentials'
import { Activity, ScopedData } from './platform-data'

type Tenant = Schema['Tenant']
type Access = { tenant: Tenant; scope: Schema['Scope'] }
type Props = { message: string; announce: () => void }
type Dialog = 'new' | 'scope' | 'state' | 'reissue' | 'logout'
const titles = {
  new: '고객사 등록',
  scope: '고객사 선택',
  state: '운영 상태 변경',
  reissue: '첫 관리자 초대 재발급',
  logout: '플랫폼 운영 종료',
}
const states = { active: '운영 중', suspended: '정지', provisioning: '초대 대기' }
const menu = [
  { id: 'list', label: '고객사 목록', icon: <LayoutDashboard size={19} /> },
  { id: 'new', label: '고객사 등록', icon: <Plus size={19} /> },
  { id: 'audit', label: '운영 기록', icon: <ListChecks size={19} /> },
]

export function Platform({ message, announce }: Props) {
  const [logged, login] = useState(!message)
  const [note, inform] = useState(message)
  const [epoch, renew] = useState(0)
  const expired = useCallback(() => {
    login(false)
    renew((x) => x + 1)
  }, [])
  const client = useMemo(() => createClient('platform', undefined, expired), [expired, logged])
  useLayoutEffect(() => () => client.close(), [client])
  useEffect(() => {
    document.title = '플랫폼 운영 · 밍글'
  }, [])
  if (!logged)
    return (
      <Credentials
        client={client}
        owner
        message={note}
        onSuccess={() => {
          inform('')
          login(true)
          announce()
        }}
      />
    )
  return (
    <Console
      key={epoch}
      client={client}
      announce={announce}
      onLogout={() => {
        expired()
        announce()
      }}
    />
  )
}

function Console({
  client,
  announce,
  onLogout,
}: {
  client: Client
  announce: () => void
  onLogout: () => void
}) {
  const [section, navigate] = useState('list')
  const [panel, show] = useState<Dialog>()
  const [tenant, choose] = useState<Tenant>()
  const [access, activate] = useState<Access>()
  const [previous, remember] = useState<string>()
  const [feedback, notify] = useState('')
  const [theme, pick] = useState<Theme>('lilac')
  const [query, search] = useState('')
  const [state, filter] = useState<Tenant['state']>()
  const { run, busy, error, setError } = useAction()
  const {
    data: tenants,
    error: problem,
    reload,
  } = useLoad(
    useCallback((signal: AbortSignal) => client.list<Tenant>('/platform/tenants', { signal }), [client]),
  )
  const open = (dialog: Dialog, target?: Tenant) => {
    choose(target)
    show(dialog)
    setError('')
    pick('lilac')
    notify('')
  }
  const close = () => {
    show(undefined)
    setError('')
    choose(undefined)
  }
  const expired = useCallback(() => {
    activate(undefined)
    remember(undefined)
    show(undefined)
    choose(undefined)
    navigate('list')
    setError('열람 시간이 끝났어요. 필요하면 회사를 다시 선택하세요.')
    reload()
  }, [reload, setError])
  useEffect(() => {
    if (!access) return
    const time = Date.parse(access.scope.expiresAt) - Date.now()
    const id = window.setTimeout(expired, Math.max(0, time))
    return () => clearTimeout(id)
  }, [access, expired])
  const count = (s: Tenant['state']) => tenants?.filter((t) => t.state === s).length ?? 0
  const matches = tenants?.filter(
    (t) => (!state || state === t.state) && t.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const nextState = access?.tenant.state === 'suspended' ? 'active' : 'suspended'
  function go(id: string) {
    if (id === 'new') {
      open('new')
      return
    }
    navigate(id)
    filter(undefined)
    search('')
    notify('')
    setError('')
  }
  async function within<T>(job: () => Promise<T>) {
    try {
      return await job()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SCOPE_EXPIRED') expired()
      throw e
    }
  }
  function end() {
    if (!access) return
    const scope = access.scope.scopeId
    void run(async () => {
      await within(() => client.request('/platform/tenant-sessions/current', { method: 'DELETE', scope }))
      activate(undefined)
      remember(scope)
      go('recent')
      reload()
    })
  }
  const submit = submitted(
    (values) =>
      void run(async () => {
        const reason = read(values, 'reason')
        const password = String(values.get('password') ?? '')
        if (panel === 'logout') {
          await client.request('/platform/sessions/current', { method: 'DELETE' })
          onLogout()
          return
        }
        if (panel === 'new') {
          const body: Schema['Bootstrap'] = {
            name: read(values, 'name'),
            firstAdminEmail: read(values, 'firstAdminEmail'),
            timeZone: read(values, 'timeZone'),
            theme,
            reason,
            password,
          }
          await client.request<Tenant>('/platform/tenants', { method: 'POST', body })
          close()
          go('list')
          reload()
          notify('고객사를 등록하고 첫 관리자 초대 메일을 요청했어요.')
        } else if (panel === 'scope' && tenant) {
          const scope = await client.request<Schema['Scope']>('/platform/tenant-sessions', {
            method: 'POST',
            body: { tenantId: tenant.id, password, reason },
          })
          if (scope.tenantId !== tenant.id) {
            expired()
            return
          }
          close()
          remember(undefined)
          activate({ tenant, scope })
          navigate('data')
          announce()
        } else if (access) {
          const {
            tenant: t,
            scope: { scopeId: scope },
          } = access
          const path = '/platform/tenants/' + t.id
          if (panel === 'state') {
            const updated = await within(() =>
              client.request<Tenant>(path, {
                method: 'PATCH',
                scope,
                etag: t.etag,
                body: { state: nextState, reason },
              }),
            )
            activate({ ...access, tenant: updated })
            notify('회사 운영 상태를 변경했어요.')
          } else if (panel === 'reissue') {
            await within(() =>
              client.request(path + '/first-admin-invitation', {
                method: 'POST',
                scope,
                etag: t.etag,
                body: { reason },
              }),
            )
            const updated = (await client.list<Tenant>('/platform/tenants')).find(
              (company) => company.id === t.id,
            )
            if (updated) activate({ ...access, tenant: updated })
            notify('첫 관리자 초대를 재발급했어요.')
          }
          close()
        }
      }),
  )
  if (!tenants)
    return (
      <Gate owner title="플랫폼 운영">
        <Loading error={problem} reload={reload} />
      </Gate>
    )
  const nav = access
    ? [{ id: 'data', label: '회사 자료', icon: <ShieldCheck size={18} /> }]
    : previous
      ? [...menu, { id: 'recent', label: '직전 접근 기록', icon: <ShieldCheck size={18} /> }]
      : menu
  return (
    <ManagementLayout
      bodyElement="main"
      variant="platform"
      items={nav}
      activeId={section}
      onSelect={go}
      onExit={() => open('logout')}
      scope={access?.tenant.name ?? '플랫폼 운영자'}
    >
      <Header title="플랫폼 운영">
        <Badge tone="warning">슈퍼 관리자</Badge>
        {access ? (
          <Button variant="secondary" onClick={end} loading={busy}>
            접근 종료
          </Button>
        ) : (
          <IconButton label="새로고침" onClick={reload}>
            <RefreshCw size={18} />
          </IconButton>
        )}
      </Header>
      <div className="mx-body">
        {feedback && <Notice tone="success">{feedback}</Notice>}
        {!panel && alertFor(error)}
        {access ? (
          <>
            <div className="mx-row">
              <div>
                <h2>
                  {access.tenant.name} · {states[access.tenant.state]}
                </h2>
                <p className="mx-muted">
                  {stamp(access.scope.expiresAt)}까지 열람 · 회사 시간대 {access.tenant.timeZone}
                </p>
              </div>
              {access.tenant.state === 'provisioning' ? (
                <Button variant="secondary" onClick={() => open('reissue')}>
                  첫 관리자 초대 재발급
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => open('state')}>
                  {nextState === 'active' ? '회사 재개' : '회사 정지'}
                </Button>
              )}
            </div>
            <Notice tone="warning">
              선택한 회사의 자료만 표시합니다. 접근과 변경은 운영자 본인 이름으로 기록됩니다.
            </Notice>
            {access.tenant.state === 'active' ? (
              <ScopedData
                client={client}
                key={access.scope.scopeId}
                scope={access.scope.scopeId}
                expired={expired}
                zone={access.tenant.timeZone}
              />
            ) : (
              <p className="mx-empty">
                {access.tenant.state === 'provisioning'
                  ? '첫 관리자가 초대를 수락하면 자료를 열람할 수 있어요.'
                  : '정지된 회사의 자료는 열람할 수 없어요.'}
              </p>
            )}
          </>
        ) : section === 'list' ? (
          <>
            <div className="mx-row">
              <div>
                <h2>고객사 관리 현황</h2>
                <p className="mx-muted">한 번에 한 고객사를 선택해 지원합니다.</p>
              </div>
              <Button onClick={() => open('new')}>
                <Plus size={16} />
                고객사 등록
              </Button>
            </div>
            <Metrics
              items={[
                ['운영 중인 고객사', count('active') + '곳', () => filter('active')],
                ['첫 관리자 초대 대기', count('provisioning') + '곳', () => filter('provisioning')],
                ['정지된 고객사', count('suspended') + '곳', () => filter('suspended')],
              ]}
            />
            <div className="mx-row">
              <h3>
                {state ? states[state] : '고객사 목록'} · {matches?.length}곳
              </h3>
              <div className="mx-inline">
                {state && (
                  <Button size="sm" variant="ghost" onClick={() => filter(undefined)}>
                    전체 보기
                  </Button>
                )}
                <SearchField
                  label="고객사 검색"
                  placeholder="고객사 이름 검색"
                  value={query}
                  onChange={(event) => search(event.target.value)}
                />
              </div>
            </div>
            {matches?.length ? (
              <div className="mx-list">
                {matches.map((t) => (
                  <button type="button" key={t.id} onClick={() => open('scope', t)}>
                    <span className="mx-glyph">
                      <Building2 size={20} />
                    </span>
                    <div className="mx-grow">
                      <strong>{t.name}</strong>
                      <small>
                        {themes[t.theme].name} · {t.timeZone}
                      </small>
                    </div>
                    <Badge tone={t.state === 'active' ? 'success' : 'neutral'}>{states[t.state]}</Badge>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="mx-empty">
                {tenants.length ? '일치하는 고객사가 없어요.' : '등록한 고객사가 없습니다.'}
              </p>
            )}
            <Notice tone="warning">
              고객사 관리자의 별도 승인 없이 접근할 수 있어요. 회사 선택 시 비밀번호를 다시 확인하고 접근
              사유와 활동을 기록합니다.
            </Notice>
          </>
        ) : (
          <Activity
            key={section}
            client={client}
            tenants={tenants}
            scope={section === 'recent' ? previous : undefined}
          />
        )}
      </div>
      <Modal
        open={!!panel}
        title={panel ? titles[panel] : ''}
        onOpenChange={(v) => {
          if (!v && !busy) close()
        }}
      >
        {panel && (
          <form key={panel} onSubmit={submit} className="mx-form">
            {panel === 'logout' && <p>진행 중인 회사 접근과 운영자 로그인을 종료할까요?</p>}
            {panel === 'scope' && tenant && (
              <>
                <strong>
                  {tenant.name} · {states[tenant.state]}
                </strong>
                <p>개인 대화를 포함한 회사 자료에 접근합니다. 다른 회사의 이전 선택은 종료됩니다.</p>
              </>
            )}
            {panel === 'new' && (
              <>
                <label htmlFor="mx-tenant">
                  고객사 이름
                  <Input id="mx-tenant" name="name" required pattern=".*\S.*" maxLength={100} />
                </label>
                <label htmlFor="mx-first">
                  첫 관리자 이메일
                  <Input id="mx-first" name="firstAdminEmail" type="email" required maxLength={254} />
                </label>
                <SettingsFields theme={theme} onTheme={pick} zone="Asia/Seoul" />
              </>
            )}
            {panel === 'state' && access && (
              <Notice tone="warning">
                {access.tenant.name}의{' '}
                {nextState === 'active' ? '업무 공간을 다시 엽니다.' : '모든 구성원 접근을 중단합니다.'}
              </Notice>
            )}
            {panel === 'reissue' && access && (
              <p>{access.tenant.name}의 기존 초대 링크를 폐기하고 첫 관리자에게 새 링크를 보냅니다.</p>
            )}
            {panel !== 'logout' && (
              <label htmlFor="mx-reason">
                {panel === 'scope' ? '접근 사유' : '처리 사유'}
                <Input id="mx-reason" name="reason" required pattern=".*\S.*" maxLength={500} />
              </label>
            )}
            {(panel === 'new' || panel === 'scope') && (
              <label htmlFor="mx-check-password">
                운영자 비밀번호 재확인
                <Input
                  type="password"
                  id="mx-check-password"
                  name="password"
                  required
                  autoComplete="current-password"
                />
              </label>
            )}
            {alertFor(error)}
            <Button
              type="submit"
              loading={busy}
              variant={panel === 'state' && nextState === 'suspended' ? 'danger' : 'primary'}
            >
              {panel === 'new'
                ? '등록하고 초대 보내기'
                : panel === 'scope'
                  ? '운영 세션 열기'
                  : panel === 'state'
                    ? '운영 상태 변경'
                    : panel === 'reissue'
                      ? '재발급'
                      : '운영 종료'}
            </Button>
          </form>
        )}
      </Modal>
    </ManagementLayout>
  )
}
