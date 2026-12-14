import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Badge, Button, IconButton, Input, Modal, Notice, SearchField, Select } from '@mingle/ui'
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
  Settings,
  ShieldCheck,
} from 'lucide-react'
import { ApiError, createClient, type Client } from './api'
import {
  alertFor,
  Gate,
  Header,
  Loading,
  Starting,
  Metrics,
  read,
  SettingsFields,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
} from './controls'
import { AccountName, IssuedAccounts } from './issued-accounts'
import { AccountSecurity } from './account-security'
import { Activity, ScopedData } from './platform-data'
import { Preferences, usePreferences } from './preferences'

type Tenant = Schema['Tenant']
type Access = { tenant: Tenant; scope: Schema['Scope'] }
type Props = { onLeave: () => void; announce: () => void }
type Dialog = 'new' | 'scope' | 'state' | 'reissue' | 'logout'
const titles = {
  new: '고객사 등록',
  scope: '고객사 선택',
  state: '운영 상태 변경',
  reissue: '최고관리자 복구',
  logout: '플랫폼 운영 종료',
}
const states = { active: '운영 중', suspended: '정지', provisioning: '개설 중' }
const preferencesTab = { id: 'preferences', utility: true, label: '개인 설정', icon: <Settings size={20} /> }
const menu = [
  { id: 'list', label: '고객사 목록', icon: <LayoutDashboard size={20} /> },
  { id: 'audit', label: '운영 기록', icon: <ListChecks size={20} /> },
]

export function Platform({ onLeave, announce }: Props) {
  const client = useMemo(() => createClient('platform', undefined, onLeave), [onLeave])
  useLayoutEffect(() => () => client.close(), [client])
  useEffect(() => {
    document.title = '관리자 시스템'
    const verify = async () => {
      if (document.hidden) return
      try {
        const identity = await client.request<Schema['Identity'] | undefined>('/auth/session')
        if (identity?.surface !== 'platform') onLeave()
      } catch {
        // A temporary network failure does not change the current principal.
      }
    }
    const timer = window.setInterval(verify, 60000)
    document.addEventListener('visibilitychange', verify)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [client, onLeave])
  return (
    <Preferences scope="platform">
      <Console
        client={client}
        announce={announce}
        onLogout={() => {
          announce()
          onLeave()
        }}
      />
    </Preferences>
  )
}

function RemainingTime({ until }: { until: string }) {
  const remaining = () => Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(remaining()), 1000)
    return () => clearInterval(timer)
  }, [until])
  return (
    <span role="timer" style={{ fontVariantNumeric: 'tabular-nums' }}>
      접근 종료까지 {Math.floor(seconds / 60)}분 {String(seconds % 60).padStart(2, '0')}초
    </span>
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
  const { openPreferences } = usePreferences()
  const [section, navigate] = useState('list')
  const [activityRevision, refreshActivity] = useState(0)
  const registrationGuard = useDiscardGuard()
  const [panel, show] = useState<Dialog>()
  const [tenant, choose] = useState<Tenant>()
  const [security, showSecurity] = useState(false)
  const [access, activate] = useState<Access>()
  const [previous, remember] = useState<string>()
  const [feedback, notify] = useState('')
  const [issued, share] = useState<Schema['IssuedBatch']>()
  const [slug, setSlug] = useState('')
  const [username, setUsername] = useState('')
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
    { keepOnReload: true },
  )
  const open = (dialog: Dialog, target?: Tenant) => {
    setSlug('')
    setUsername('')
    choose(target)
    show(dialog)
    setError('')
    pick('lilac')
    notify('')
  }
  const close = () => {
    registrationGuard.reset()
    show(undefined)
    setError('')
    choose(undefined)
  }
  const expired = useCallback(() => {
    activate(undefined)
    share(undefined)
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
  const toggleState = (value: Tenant['state']) => filter(state === value ? undefined : value)
  const count = (s: Tenant['state']) => tenants?.filter((t) => t.state === s).length ?? 0
  const matches = tenants?.filter(
    (t) => (!state || state === t.state) && t.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const nextState = access?.tenant.state === 'suspended' ? 'active' : 'suspended'
  function go(id: string) {
    if (id === preferencesTab.id) return openPreferences()
    if (id === section) return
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
            username,
            slug,
            displayName: read(values, 'displayName'),
            timeZone: read(values, 'timeZone'),
            theme,
            reason,
            password,
          }
          const company = await client.request<Tenant>('/platform/tenants', { method: 'POST', body })
          share(company.issued)
          close()
          go('list')
          if (!company.issued) reload()
          notify('고객사를 등록하고 최고관리자 계정을 발급했어요.')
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
            const result = await within(() =>
              client.request<Schema['IssuedBatch']>(path + '/recover', {
                method: 'POST',
                scope,
                etag: t.etag,
                body: { reason },
              }),
            )
            share(result)
            close()
            notify('최고관리자 계정의 임시 비밀번호를 발급했어요.')
            const updated = (await client.list<Tenant>('/platform/tenants')).find(
              (company) => company.id === t.id,
            )
            if (updated)
              activate((previous) =>
                previous?.scope.scopeId === scope ? { ...previous, tenant: updated } : previous,
              )
          }
          close()
        }
      }),
  )
  if (!tenants && !problem) return <Starting />
  if (!tenants)
    return (
      <Gate title="플랫폼 운영">
        <Loading error={problem} reload={reload} />
      </Gate>
    )
  const nav = access
    ? [{ id: 'data', label: '회사 자료', icon: <ShieldCheck size={20} /> }]
    : previous
      ? [...menu, { id: 'recent', label: '직전 접근 기록', icon: <ShieldCheck size={20} /> }]
      : menu
  return (
    <ManagementLayout
      bodyElement="main"
      variant="platform"
      items={access ? nav : [...nav, preferencesTab]}
      activeId={section}
      onSelect={go}
      onExit={() => open('logout')}
      scope={access?.tenant.name ?? '플랫폼 운영자'}
    >
      <Header
        title={
          section === 'recent'
            ? '직전 회사 접근 기록'
            : (nav.find((item) => item.id === section)?.label ?? '플랫폼 운영')
        }
      >
        <Badge tone="warning">슈퍼 관리자</Badge>
        {!access && (
          <Button variant="ghost" size="sm" onClick={() => showSecurity(true)}>
            내 계정
          </Button>
        )}
        {access ? (
          <Button variant="secondary" onClick={end} loading={busy}>
            접근 종료
          </Button>
        ) : (
          <IconButton
            label="새로고침"
            onClick={() => {
              if (section === 'list') reload()
              else refreshActivity((v) => v + 1)
            }}
          >
            <RefreshCw size={18} />
          </IconButton>
        )}
      </Header>
      {security && (
        <AccountSecurity client={client} onClose={() => showSecurity(false)} onChanged={onLogout} />
      )}
      <section
        className="mx-body"
        key={section}
        aria-label={access ? '고객사 자료' : section === 'list' ? '고객사 목록' : '운영 기록'}
      >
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
                  <RemainingTime until={access.scope.expiresAt} /> ·{' '}
                  {stamp(access.scope.expiresAt, access.tenant.timeZone)} ({access.tenant.timeZone})
                </p>
              </div>
              <div className="mx-inline">
                {access.tenant.state === 'active' && (
                  <Button variant="secondary" onClick={() => open('reissue')}>
                    최고관리자 복구
                  </Button>
                )}
                {access.tenant.state !== 'provisioning' && (
                  <Button variant="secondary" onClick={() => open('state')}>
                    {nextState === 'active' ? '회사 재개' : '회사 정지'}
                  </Button>
                )}
              </div>
            </div>
            <Notice tone="warning">조회와 변경 내역은 운영자 이름으로 기록됩니다.</Notice>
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
                  ? '개설이 완료되면 자료를 열람할 수 있어요.'
                  : '정지된 회사의 자료는 열람할 수 없어요.'}
              </p>
            )}
          </>
        ) : section === 'list' ? (
          <>
            <Metrics
              items={[
                ['운영 중인 고객사', count('active') + '곳', () => toggleState('active')],
                ['개설 중인 고객사', count('provisioning') + '곳', () => toggleState('provisioning')],
                ['정지된 고객사', count('suspended') + '곳', () => toggleState('suspended')],
              ]}
            />
            <div className="mx-tenants-heading">
              <h2>
                {state || query.trim() ? '검색 결과' : '전체'} {matches?.length}곳
              </h2>
              <Select
                aria-label="고객사 상태"
                value={state ?? ''}
                onChange={(event) => filter((event.target.value || undefined) as Tenant['state'] | undefined)}
              >
                <option value="">모든 상태</option>
                <option value="active">운영 중</option>
                <option value="provisioning">개설 중</option>
                <option value="suspended">정지</option>
              </Select>
              <SearchField
                label="고객사 검색"
                value={query}
                onChange={(event) => search(event.target.value)}
              />
              <Button onClick={() => open('new')}>
                <Plus size={16} />
                고객사 등록
              </Button>
            </div>
            {matches?.length ? (
              <div className="mx-links-list">
                {matches.map((t) => (
                  <button type="button" key={t.id} title="고객사 선택" onClick={() => open('scope', t)}>
                    <span className="mx-glyph">
                      <Building2 size={20} />
                    </span>
                    <span className="mx-grow">
                      <strong>{t.name}</strong>
                      <small>
                        {t.domain} · {themes[t.theme].name} · {t.timeZone}
                      </small>
                    </span>
                    <Badge tone={t.state === 'active' ? 'success' : 'neutral'}>{states[t.state]}</Badge>
                    <ChevronRight size={18} aria-hidden />
                  </button>
                ))}
              </div>
            ) : (
              <p className="mx-empty">
                {tenants.length ? '일치하는 고객사가 없어요.' : '등록한 고객사가 없습니다.'}
              </p>
            )}
            <Notice tone="warning">
              고객사 승인 없이 자료를 열람할 수 있습니다. 접근 사유와 조회·변경 내역을 운영 기록에 남깁니다.
            </Notice>
          </>
        ) : (
          <Activity
            key={section}
            client={client}
            tenants={tenants}
            revision={activityRevision}
            scope={section === 'recent' ? previous : undefined}
          />
        )}
      </section>
      <Modal
        open={!!panel}
        title={panel ? titles[panel] : ''}
        onOpenChange={(v) => {
          if (!v && !busy) registrationGuard.request(close)
        }}
      >
        {registrationGuard.dialog}
        {panel && (
          <form
            key={panel}
            onSubmit={submit}
            className="mx-form"
            onChangeCapture={
              panel === 'new'
                ? (event) => {
                    if (event.target instanceof HTMLInputElement && event.target.type !== 'password')
                      registrationGuard.markEdited()
                  }
                : undefined
            }
          >
            {panel === 'logout' && (
              <p>{access ? '고객사 접근을 종료하고 로그아웃할까요?' : '로그아웃할까요?'}</p>
            )}
            {panel === 'scope' && tenant && (
              <>
                <strong>
                  {tenant.name} · {states[tenant.state]}
                </strong>
                <p>개인 대화를 포함한 회사 자료를 열람할 수 있어요.</p>
              </>
            )}
            {panel === 'new' && (
              <>
                <label htmlFor="mx-tenant">
                  고객사 이름
                  <Input id="mx-tenant" name="name" required pattern=".*\S.*" maxLength={100} />
                </label>
                <label htmlFor="mx-code">
                  회사 코드
                  <Input
                    id="mx-code"
                    name="slug"
                    type="text"
                    required
                    minLength={3}
                    maxLength={32}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase())}
                    pattern={'[a-z][a-z0-9\\-]{1,30}[a-z0-9]'}
                    autoCapitalize="none"
                    placeholder="sand"
                    aria-describedby="mx-code-info"
                  />
                </label>
                <p id="mx-code-info" className="mx-muted">
                  영문 소문자와 숫자, 하이픈으로 3~32자. 영문으로 시작하고 하이픈으로 끝낼 수 없어요.
                </p>
                <label htmlFor="mx-name">
                  최고관리자 이름
                  <Input
                    id="mx-name"
                    name="displayName"
                    type="text"
                    required
                    pattern=".*\S.*"
                    maxLength={100}
                  />
                </label>
                <AccountName
                  domain={(slug || '회사코드') + '.mingle.test'}
                  username={username}
                  update={setUsername}
                />
                <Notice>최고관리자 임시 비밀번호는 회사 등록 직후 한 번만 표시됩니다.</Notice>
                <SettingsFields
                  theme={theme}
                  onTheme={(value) => {
                    if (theme !== value) registrationGuard.markEdited()
                    pick(value)
                  }}
                  zone="Asia/Seoul"
                />
              </>
            )}
            {panel === 'state' && access && (
              <Notice tone="warning">
                {access.tenant.name}의{' '}
                {nextState === 'active' ? '업무 공간을 다시 엽니다.' : '모든 구성원 접근을 중단합니다.'}
              </Notice>
            )}
            {panel === 'reissue' && access && (
              <Notice tone="warning">
                {access.tenant.name} 최고관리자의 비밀번호를 초기화하고 모든 기기에서 로그아웃해요. 본인임을
                확인한 뒤 진행하세요.
              </Notice>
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
                ? '회사와 계정 만들기'
                : panel === 'scope'
                  ? '운영 세션 열기'
                  : panel === 'state'
                    ? '운영 상태 변경'
                    : panel === 'reissue'
                      ? '최고관리자 복구'
                      : '운영 종료'}
            </Button>
          </form>
        )}
      </Modal>
      {issued && (
        <IssuedAccounts
          batch={issued}
          close={() => {
            share(undefined)
            if (!access) reload()
          }}
        />
      )}
    </ManagementLayout>
  )
}
