import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './management.css'
import { kit } from '@mingle/assets'
import type { Schema } from '@mingle/contracts'
import { type Theme, themes } from '@mingle/themes'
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
  Steps,
  Tabs,
  toast,
} from '@mingle/ui'
import { ManagementLayout } from '@mingle/ui/patterns/people'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronRight,
  CirclePause,
  Clock3,
  KeyRound,
  LogOut,
  Logs,
  Palette,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { AccountSecurity } from './account-security'
import { ApiError, type Client, createClient } from './api'
import { suggestedCode } from './company-code'
import {
  alertFor,
  Gate,
  Header,
  Loading,
  Metrics,
  read,
  SettingsFields,
  Starting,
  stamp,
  submitted,
  Toasts,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { FieldRejected, useFieldErrors } from './field-errors'
import { accountId, companyCode } from './field-rules'
import { AccountName, IssuedAccounts } from './issued-accounts'
import { Activity, ScopedData } from './platform-data'
import { OwnerEditor } from './platform-edit'
import { Preferences, usePreferences } from './preferences'
import { zoneLabel } from './workspace-data'

type Tenant = Schema['Tenant']
type Access = { tenant: Tenant; scope: Schema['Scope'] }
type Props = { onLeave: () => void; announce: () => void }
type Dialog = 'new' | 'scope' | 'state' | 'reissue' | 'logout'
const titles = {
  new: '고객사 등록',
  scope: '회사 자료 접근',
  state: '운영 상태 변경',
  reissue: '최고관리자 복구',
  logout: '로그아웃',
}
// Server rejections of a registration that blame a field on its first step.
const tenantCodes = {
  RESERVED_SLUG: ['slug', '서비스 주소로 쓰는 코드예요. 다른 회사 코드를 입력해 주세요.'],
  CONFLICT: ['slug', '이미 사용 중인 회사 코드예요. 다른 회사 코드를 입력해 주세요.'],
  INVALID_TIME_ZONE: ['timeZone', '시간대 목록에서 선택해 주세요. 예) Asia/Seoul'],
  ACCOUNT_EXISTS: ['username', '이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.'],
} as const
// The operator's own password, asked again before sensitive actions.
const ownerCheck = {
  INVALID_CREDENTIALS: ['password', '운영자 비밀번호가 맞지 않아요. 다시 입력해 주세요.'],
} as const
const states = { active: '운영 중', suspended: '정지', provisioning: '개설 중' }
const preferencesTab = { id: 'preferences', utility: true, label: '개인 설정', icon: <Settings size={20} /> }
const accountTab = { id: 'security', utility: true, label: '내 계정', icon: <UserRound size={20} /> }
const menu = [
  { id: 'list', label: '고객사 목록', icon: <Building2 size={20} /> },
  { id: 'audit', label: '운영 기록', icon: <Logs size={20} /> },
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
      <Toasts />
    </Preferences>
  )
}

function CompanyName({ tenant }: { tenant: Tenant }) {
  return (
    <div className="mx-inline ma-company-name">
      <span className="ma-mark">{Array.from(tenant.name)[0]}</span>
      <span className="mx-grow">
        <strong>{tenant.name}</strong>
        <small>{tenant.domain}</small>
      </span>
      <Badge tone={tenant.state === 'active' ? 'success' : tenant.state === 'suspended' ? 'rose' : 'warning'}>
        {states[tenant.state]}
      </Badge>
    </div>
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
      남은 시간 {Math.floor(seconds / 60)}분 {String(seconds % 60).padStart(2, '0')}초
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
  const [editing, setEditing] = useState<Schema['OwnerRecord']>()
  const [access, activate] = useState<Access>()
  const [previous, remember] = useState<string>()
  const [issued, share] = useState<Schema['IssuedBatch']>()
  const [review, confirm] = useState(false)
  const [company, nameCompany] = useState('')
  const [ownerName, nameOwner] = useState('')
  const [reasonDraft, setReasonDraft] = useState('')
  const [zone, setZone] = useState('Asia/Seoul')
  const focusStep = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (panel === 'new') focusStep.current?.focus()
  }, [review, panel])
  // Declared after the step focus so a field with a problem wins focus when a rejection returns to step one.
  const fields = useFieldErrors<
    'name' | 'slug' | 'displayName' | 'username' | 'timeZone' | 'reason' | 'password'
  >('ma-tenant')
  const [slug, setSlug] = useState('')
  // Once the code is typed by hand, the company name no longer changes it.
  const [ownCode, keepCode] = useState(false)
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
  useReturnRefresh(() => {
    if (access) return
    if (section === 'list') reload()
    else refreshActivity((v) => v + 1)
  })
  const open = (dialog: Dialog, target?: Tenant) => {
    if (busy) return
    confirm(false)
    fields.clear()
    nameCompany('')
    setReasonDraft('')
    nameOwner('')
    setZone('Asia/Seoul')
    setSlug('')
    keepCode(false)
    setUsername('')
    choose(target)
    show(dialog)
    setError('')
    pick('lilac')
  }
  const close = () => {
    registrationGuard.reset()
    setReasonDraft('')
    show(undefined)
    setError('')
    choose(undefined)
  }
  const expired = useCallback(() => {
    activate(undefined)
    setReasonDraft('')
    share(undefined)
    setEditing(undefined)
    remember(undefined)
    show(undefined)
    choose(undefined)
    navigate('list')
    setError('열람 시간이 끝났어요. 필요하면 회사를 다시 선택해 주세요.')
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
    (t) =>
      (!state || state === t.state) &&
      [t.name, t.domain].some((value) => value.toLowerCase().includes(query.trim().toLowerCase())),
  )
  const nextState = access?.tenant.state === 'suspended' ? 'active' : 'suspended'
  function go(id: string) {
    if (busy && access && id !== 'recent') return
    if (id === accountTab.id) return showSecurity(true)
    if (id === preferencesTab.id) return openPreferences()
    if (id === section) return
    navigate(id)
    filter(undefined)
    search('')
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
  const refreshTenant = async (context: Access) => {
    const updated = (await client.list<Tenant>('/platform/tenants')).find((t) => t.id === context.tenant.id)
    if (updated)
      activate((current) =>
        current?.scope.scopeId === context.scope.scopeId ? { ...current, tenant: updated } : current,
      )
  }
  function editSettings(context: Access) {
    void run(async () => {
      const rows = await within(() =>
        client.list<Schema['OwnerRecord']>('/platform/data/settings', { scope: context.scope.scopeId }),
      )
      const settings = rows.find((row) => row.collection === 'settings')
      if (!settings) {
        setError('회사 설정을 찾을 수 없어요.')
        return
      }
      if (Date.parse(context.scope.expiresAt) > Date.now()) setEditing(settings)
    })
  }
  function end() {
    if (!access) return
    const scope = access.scope.scopeId
    void run(async () => {
      await within(() => client.request('/platform/tenant-sessions/current', { method: 'DELETE', scope }))
      activate(undefined)
      setEditing(undefined)
      remember(scope)
      go('recent')
      reload()
    })
  }
  const asksReason = !!panel && panel !== 'logout' && (panel !== 'new' || review)
  const asksPassword = (panel === 'new' && review) || panel === 'scope'
  const submit = submitted((values) => {
    const reason = read(values, 'reason')
    const password = String(values.get('password') ?? '')
    const ready =
      panel === 'new' && !review
        ? fields.check({
            name: !company.trim() && '고객사 이름을 입력해 주세요.',
            slug: !slug && '회사 코드를 입력해 주세요.',
            displayName: !ownerName.trim() && '최고관리자 이름을 입력해 주세요.',
            username: !username && '아이디를 입력해 주세요.',
            timeZone: !read(values, 'timeZone') && '시간대를 입력해 주세요.',
          })
        : fields.check({
            reason:
              asksReason &&
              !reason &&
              (panel === 'scope' ? '접근 사유를 입력해 주세요.' : '처리 사유를 입력해 주세요.'),
            password: asksPassword && !password && '운영자 비밀번호를 입력해 주세요.',
          })
    if (ready)
      void run(async () => {
        if (panel === 'logout') {
          await client.request('/platform/sessions/current', { method: 'DELETE' })
          onLogout()
          return
        }
        if (panel === 'new') {
          if (!review) {
            setZone(read(values, 'timeZone'))
            confirm(true)
            return
          }
          const body: Schema['Bootstrap'] = {
            name: company.trim(),
            username,
            slug,
            displayName: ownerName.trim(),
            timeZone: zone,
            theme,
            reason,
            password,
          }
          const registered = await client
            .request<Tenant>('/platform/tenants', { method: 'POST', body })
            .catch((e: unknown) => {
              if (fields.fromApi(e, tenantCodes)) confirm(false)
              else if (!fields.fromApi(e, ownerCheck)) throw e
              throw new FieldRejected()
            })
          share(registered.issued)
          close()
          go('list')
          if (!registered.issued) reload()
          toast.success('고객사를 등록하고 계정을 발급했어요.')
        } else if (panel === 'scope' && tenant) {
          const scope = await fields.guard(
            () =>
              client.request<Schema['Scope']>('/platform/tenant-sessions', {
                method: 'POST',
                body: { tenantId: tenant.id, password, reason },
              }),
            ownerCheck,
          )
          if (scope.tenantId !== tenant.id) {
            expired()
            return
          }
          close()
          remember(undefined)
          activate({ tenant, scope })
          navigate('company')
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
            if (Date.parse(access.scope.expiresAt) <= Date.now()) return expired()
            activate((current) =>
              current?.scope.scopeId === scope ? { ...current, tenant: updated } : current,
            )
            toast.success('회사 운영 상태를 변경했어요.')
          } else if (panel === 'reissue') {
            const result = await within(() =>
              client.request<Schema['IssuedBatch']>(path + '/recover', {
                method: 'POST',
                scope,
                etag: t.etag,
                body: { reason },
              }),
            )
            if (Date.parse(access.scope.expiresAt) <= Date.now()) return expired()
            share(result)
            close()
            toast.success('최고관리자 계정의 임시 비밀번호를 발급했어요.')
            await refreshTenant(access)
          }
          close()
        }
      })
  })
  if (!tenants && !problem) return <Starting />
  if (!tenants)
    return (
      <Gate title="플랫폼 운영">
        <Loading error={problem} reload={reload} />
      </Gate>
    )
  const nav = access
    ? [{ id: 'company', label: '고객사 상세', icon: <ShieldCheck size={20} /> }]
    : previous
      ? [...menu, { id: 'recent', label: '직전 접근 기록', icon: <ShieldCheck size={20} /> }]
      : menu
  return (
    <ManagementLayout
      bodyElement="main"
      variant="platform"
      profile="운영자"
      items={access ? nav : [...nav, accountTab, preferencesTab]}
      activeId={access ? 'company' : section}
      onSelect={go}
      onExit={() => open('logout')}
      scope={access?.tenant.name ?? '플랫폼 운영자'}
    >
      <Header
        title={
          access
            ? section === 'data'
              ? '회사 자료'
              : '고객사 상세'
            : section === 'recent'
              ? '직전 접근 기록'
              : (nav.find((item) => item.id === section)?.label ?? '플랫폼 운영')
        }
      >
        {section === 'list' && (
          <Button onClick={() => open('new')}>
            <Plus size={17} />
            고객사 등록
          </Button>
        )}
        {access && (
          <Button variant="secondary" onClick={end} loading={busy}>
            <LogOut size={17} /> 나가기
          </Button>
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
        {!panel && alertFor(error)}
        {access ? (
          <>
            <Notice tone="warning">
              <span>
                플랫폼 운영자 · {access.tenant.name} 열람 중 ·{' '}
                <RemainingTime until={access.scope.expiresAt} /> ·{' '}
                {`${stamp(access.scope.expiresAt, access.tenant.timeZone)} (${zoneLabel(access.tenant.timeZone)})까지`}
              </span>
            </Notice>
            <div className="mx-row">
              <CompanyName tenant={access.tenant} />
              <Tabs
                label="고객사 보기"
                items={['기본 정보', '회사 자료']}
                active={section === 'data' ? '회사 자료' : '기본 정보'}
                onChange={(label) => go(label === '회사 자료' ? 'data' : 'company')}
              />
            </div>
            {section === 'company' ? (
              <div className="ma-pair ma-company">
                <section className="ma-card">
                  <div className="mx-row">
                    <h2>
                      <IconTile icon={Building2} size="section" />
                      회사 정보
                    </h2>
                    {access.tenant.state === 'active' && (
                      <Button variant="secondary" loading={busy} onClick={() => editSettings(access)}>
                        <Pencil size={17} />
                        수정
                      </Button>
                    )}
                  </div>
                  <dl className="mx-facts">
                    <div>
                      <dt>로그인 도메인</dt>
                      <dd>{access.tenant.domain}</dd>
                    </div>
                    <div>
                      <dt>시간대</dt>
                      <dd>{zoneLabel(access.tenant.timeZone)}</dd>
                    </div>
                    <div>
                      <dt>회사 테마</dt>
                      <dd>{themes[access.tenant.theme].name}</dd>
                    </div>
                  </dl>
                </section>
                <section className="ma-card">
                  <h2>
                    <IconTile icon={ShieldCheck} size="section" />
                    운영 관리
                  </h2>
                  <div className="ma-shortcuts">
                    {access.tenant.state === 'active' && (
                      <button type="button" disabled={busy} onClick={() => open('reissue')}>
                        <IconTile icon={KeyRound} size="section" tone="peach" />
                        <span className="mx-grow">
                          <strong>최고관리자 복구</strong>
                          <small>로그인 정보 재발급</small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    )}
                    {access.tenant.state !== 'provisioning' && (
                      <button type="button" disabled={busy} onClick={() => open('state')}>
                        <IconTile icon={CirclePause} size="section" tone="rose" />
                        <span className="mx-grow">
                          <strong>운영 상태 변경</strong>
                          <small>{nextState === 'active' ? '회사 재개' : '회사 정지'}</small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    )}
                    {access.tenant.state === 'provisioning' && (
                      <p className="mx-muted">개설 중에는 운영 상태를 변경할 수 없어요.</p>
                    )}
                  </div>
                </section>
              </div>
            ) : access.tenant.state === 'active' ? (
              <section className="ma-card">
                <p className="mx-muted">조회와 변경은 운영자 이름으로 기록돼요.</p>
                <ScopedData
                  client={client}
                  key={access.scope.scopeId}
                  scope={access.scope.scopeId}
                  expired={expired}
                  zone={access.tenant.timeZone}
                  settingsChanged={() => void run(() => refreshTenant(access))}
                />
              </section>
            ) : (
              <p className="mx-empty">
                {access.tenant.state === 'provisioning'
                  ? '개설이 완료되면 자료를 열람할 수 있어요.'
                  : '정지된 회사의 자료는 열람할 수 없어요.'}
              </p>
            )}
            {editing && (
              <OwnerEditor
                client={client}
                scope={access.scope.scopeId}
                row={editing}
                target={access.tenant.name + ' · ' + access.tenant.domain}
                title="고객사"
                expired={expired}
                close={() => setEditing(undefined)}
                saved={() => {
                  setEditing(undefined)
                  toast.success('회사 설정을 변경했어요.')
                  void run(() => refreshTenant(access))
                }}
              />
            )}
          </>
        ) : section === 'list' ? (
          <>
            <Metrics
              items={[
                {
                  label: '운영 중',
                  icon: Building2,
                  tone: 'mint',
                  value: count('active') + '곳',
                  onClick: () => toggleState('active'),
                },
                {
                  label: '개설 중',
                  icon: Clock3,
                  tone: 'peach',
                  value: count('provisioning') + '곳',
                  onClick: () => toggleState('provisioning'),
                },
                {
                  label: '정지',
                  icon: CirclePause,
                  tone: 'rose',
                  value: count('suspended') + '곳',
                  onClick: () => toggleState('suspended'),
                },
              ]}
            />
            <div className="ma-card">
              <div className="ma-filters">
                <h2>
                  {state || query.trim() ? '검색 결과' : '전체 고객사'} <Badge>{matches?.length}곳</Badge>
                </h2>
                <SearchField
                  label="고객사 검색"
                  placeholder="고객사명 또는 도메인"
                  value={query}
                  onChange={(event) => search(event.target.value)}
                />
                <Select
                  compact
                  aria-label="고객사 상태"
                  value={state ?? ''}
                  onChange={(event) =>
                    filter((event.target.value || undefined) as Tenant['state'] | undefined)
                  }
                >
                  <option value="">모든 상태</option>
                  <option value="active">운영 중</option>
                  <option value="provisioning">개설 중</option>
                  <option value="suspended">정지</option>
                </Select>
              </div>
              {matches?.length ? (
                <div className="ma-shortcuts ma-tenants">
                  {matches.map((t, index) => (
                    <button type="button" key={t.id} title="고객사 선택" onClick={() => open('scope', t)}>
                      <span className="ma-mark" data-mint={index % 2 === 0}>
                        {Array.from(t.name)[0]}
                      </span>
                      <span className="mx-grow">
                        <strong>{t.name}</strong>
                        <small>{t.domain}</small>
                      </span>
                      <span className="ma-tenant-meta">
                        {themes[t.theme].name} · {zoneLabel(t.timeZone)}
                      </span>
                      <Badge
                        tone={t.state === 'active' ? 'success' : t.state === 'suspended' ? 'rose' : 'warning'}
                      >
                        {states[t.state]}
                      </Badge>{' '}
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={tenants.length ? Search : Building2}
                  title={tenants.length ? '검색 결과가 없어요' : '고객사가 없어요'}
                />
              )}
            </div>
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
        width={panel === 'new' ? 'default' : 'narrow'}
        steps={
          panel === 'new' ? (
            <div ref={focusStep} tabIndex={-1} className="ma-steps">
              <Steps items={['정보 입력', '등록 확인']} current={review ? 1 : 0} />
            </div>
          ) : undefined
        }
        illustration={panel === 'new' ? <img src={kit} alt="" className="ma-kit" /> : undefined}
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
            noValidate
            onChangeCapture={
              panel === 'new'
                ? (event) => {
                    if (event.target instanceof HTMLInputElement && event.target.type !== 'password')
                      registrationGuard.markEdited()
                  }
                : undefined
            }
          >
            {panel === 'logout' && <p>{access ? '고객사에서 나가고 로그아웃할까요?' : '로그아웃할까요?'}</p>}

            {panel === 'scope' && tenant && (
              <>
                <CompanyName tenant={tenant} />
                <Notice tone="warning">
                  1:1 대화와 인사 기록을 포함한 회사 자료를 고객사 승인 없이 열람할 수 있어요. 사유와 모든
                  접근·변경을 기록해요.
                </Notice>
              </>
            )}
            {(panel === 'state' || panel === 'reissue') && access && <CompanyName tenant={access.tenant} />}
            {panel === 'new' && (
              <>
                {review ? (
                  <>
                    <div className="mx-stack">
                      <div className="mx-inline">
                        <span className="ma-mark">{Array.from(company.trim())[0]}</span>
                        <span className="mx-grow">
                          <strong>{company.trim()}</strong>
                          <small>{slug}.mingle.test</small>
                        </span>
                      </div>
                      <dl className="mx-facts">
                        <div>
                          <dt>최고관리자</dt>
                          <dd>{ownerName.trim()}</dd>
                        </div>
                        <div>
                          <dt>로그인 아이디</dt>
                          <dd>
                            {username}@{slug}.mingle.test
                          </dd>
                        </div>
                        <div>
                          <dt>회사 환경</dt>
                          <dd>
                            {themes[theme].name} · {zone}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <Notice tone="warning">
                      등록 직후 최고관리자의 임시 비밀번호를 한 번만 확인할 수 있어요.
                    </Notice>
                  </>
                ) : (
                  <div className="ma-blocks">
                    <section className="ma-block">
                      <h3>
                        <IconTile icon={Building2} size="section" />
                        회사 정보
                      </h3>
                      <div className="ma-fields">
                        <label htmlFor="mx-tenant">
                          고객사 이름
                          <Input
                            id="mx-tenant"
                            name="name"
                            value={company}
                            onChange={(e) => {
                              nameCompany(e.target.value)
                              if (ownCode) return
                              const used = tenants?.map((t) => t.domain.split('.')[0]) ?? []
                              setSlug(suggestedCode(e.target.value, used))
                              fields.clear('slug')
                            }}
                            {...fields.field('name', { limit: 100 })}
                          />
                          {fields.message('name')}
                        </label>
                        <div className="mx-account-input">
                          <label htmlFor="mx-code">회사 코드</label>
                          <div className="mx-id">
                            <Input
                              id="mx-code"
                              name="slug"
                              value={slug}
                              onChange={(e) => {
                                const code = e.target.value.replace(/\s/g, '').toLowerCase()
                                setSlug(code)
                                keepCode(!!code)
                              }}
                              autoCapitalize="none"
                              placeholder="sand"
                              {...fields.field('slug', companyCode)}
                            />
                            <span>.mingle.test</span>
                          </div>
                          {fields.message('slug')}
                        </div>
                      </div>
                    </section>
                    <section className="ma-block">
                      <h3>
                        <IconTile icon={UserRound} size="section" tone="mint" />
                        최고관리자
                      </h3>
                      <div className="ma-fields">
                        <label htmlFor="mx-name">
                          이름
                          <Input
                            id="mx-name"
                            name="displayName"
                            aria-label="최고관리자 이름"
                            value={ownerName}
                            onChange={(e) => nameOwner(e.target.value)}
                            {...fields.field('displayName', { limit: 100 })}
                          />
                          {fields.message('displayName')}
                        </label>
                        <AccountName
                          domain={(slug || '회사코드') + '.mingle.test'}
                          username={username}
                          update={setUsername}
                          field={fields.field('username', accountId((slug || '회사코드') + '.mingle.test'))}
                          error={fields.message('username')}
                        />
                      </div>
                    </section>
                    <section className="ma-block">
                      <h3>
                        <IconTile icon={Palette} size="section" tone="peach" />
                        회사 환경
                      </h3>
                      <div className="ma-fields ma-settings">
                        <SettingsFields
                          theme={theme}
                          onTheme={(value) => {
                            if (theme !== value) registrationGuard.markEdited()
                            pick(value)
                          }}
                          zone={zone}
                          field={fields.field('timeZone', { limit: 80 })}
                          error={fields.message('timeZone')}
                        />
                      </div>
                    </section>
                  </div>
                )}
              </>
            )}
            {panel === 'state' && access && (
              <Notice tone={nextState === 'active' ? 'warning' : 'danger'}>
                {nextState === 'active'
                  ? access.tenant.name + '의 업무 공간을 다시 열어요.'
                  : '이용을 정지하면 현재 모든 구성원의 접속이 종료되고 재개할 때까지 로그인할 수 없어요.'}
              </Notice>
            )}
            {panel === 'reissue' && access && (
              <Notice tone="warning">
                {access.tenant.name} 최고관리자의 비밀번호를 초기화하고 모든 기기에서 로그아웃해요. 본인임을
                확인한 뒤 진행해 주세요.
              </Notice>
            )}
            {asksReason && (
              <label htmlFor="mx-reason">
                {panel === 'scope' ? '접근 사유' : '처리 사유'}
                <Input
                  id="mx-reason"
                  name="reason"
                  value={reasonDraft}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  {...fields.field('reason', { limit: 500 })}
                />
                {fields.message('reason')}
              </label>
            )}
            {asksPassword && (
              <label htmlFor="mx-check-password">
                운영자 비밀번호 재확인
                <Input
                  type="password"
                  id="mx-check-password"
                  name="password"
                  autoComplete="current-password"
                  {...fields.field('password')}
                />
                {fields.message('password')}
              </label>
            )}
            {alertFor(error)}
            <div className="mx-actions">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  if (panel === 'new' && review) {
                    confirm(false)
                    fields.clear()
                    setError('')
                  } else registrationGuard.request(close)
                }}
              >
                {panel === 'new' && review ? (
                  <>
                    <ArrowLeft size={16} />
                    이전
                  </>
                ) : (
                  '취소'
                )}
              </Button>
              <Button
                type="submit"
                loading={busy}
                variant={panel === 'state' && nextState === 'suspended' ? 'danger' : 'primary'}
              >
                {panel === 'new' ? (
                  review ? (
                    '등록'
                  ) : (
                    <>
                      다음 <ArrowRight size={16} />
                    </>
                  )
                ) : panel === 'scope' ? (
                  '접근 시작'
                ) : panel === 'state' ? (
                  '변경'
                ) : panel === 'reissue' ? (
                  '최고관리자 복구'
                ) : (
                  '로그아웃'
                )}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      {issued && (
        <IssuedAccounts
          batch={issued}
          registration={!access}
          close={() => {
            share(undefined)
            if (!access) reload()
          }}
        />
      )}
    </ManagementLayout>
  )
}
