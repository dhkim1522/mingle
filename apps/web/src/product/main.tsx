import { passwordLinksEnabled } from './password-link-mode'
import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice } from '@mingle/ui'
import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ArrowLeft, ArrowRight, Clock3, UserRound } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/noto-sans-kr'
import '@mingle/ui/styles.css'

import { AccountSecurity } from './account-security'
import { type AdminSection, linkedSection } from './admin-link'
import { ApiError, createClient, serverNow } from './api'
import { alertFor, Gate, Starting, Toasts, useAction } from './controls'
import { SetPassword, type Link } from './password-links'
import { Credentials } from './credentials'
import { leaveFor } from './device'
import { managementFonts, memberFonts, signInFonts } from './font-ranges'

import './product.css'
import { Preferences } from './preferences'
import { leavePush } from './push-client'
import { forgetArea, part } from './quiet-update'

// Load additional ranges alongside the corresponding screen, after authentication.
const Admin = lazy(async () => {
  const [{ Admin }] = await Promise.all([part(() => import('./admin')), prepareTypography(managementFonts)])
  return { default: Admin }
})
const Platform = lazy(async () => {
  const [{ Platform }] = await Promise.all([
    part(() => import('./platform')),
    prepareTypography(managementFonts),
  ])
  return { default: Platform }
})
const Workspace = lazy(async () => {
  const [{ Workspace }] = await Promise.all([
    part(() => import('./workspace')),
    prepareTypography(memberFonts),
  ])
  return { default: Workspace }
})

// Only known destinations survive authentication. Never navigate to a supplied URL.
function wantsAdmin() {
  return (
    ['/admin', '/platform'].includes(location.pathname) ||
    (location.pathname === '/login' && new URLSearchParams(location.search).get('next') === 'admin')
  )
}
function backToMingle() {
  leaveFor('/app')
}
const channel = new BroadcastChannel('mingle.identity')
function announce() {
  void leavePush()
  channel.postMessage('invalidate')
}

// A correction notification opens the management app on that request.
function linkedCorrection() {
  if (location.pathname !== '/admin') return
  return /^#correction=([A-Za-z0-9_-]{1,128})$/.exec(location.hash)?.[1]
}

function go(path: string) {
  const notification =
    path === '/app' &&
    location.pathname === '/app' &&
    /^#notification=[A-Za-z0-9_-]{1,128}$/.test(location.hash)
  history.replaceState(null, '', notification ? path + location.hash : path)
}

type Session = Schema['Session']
type WorkViews = import('./workspace-tasks').WorkViews
type Member = Schema['Membership']
// Company settings and people records are separate rights that share one app.
const manages = (session: Session) => session.menus.includes('admin') || session.menus.includes('hr')
type Page = 'loading' | 'workspace' | 'problem'

function MemberApp({
  admin,
  correctionId,
  section,
  initialId,
  initialSession,
  onLeave,
}: {
  admin: boolean
  correctionId?: string
  section?: AdminSection
  initialId?: string
  initialSession?: Session
  onLeave: (message?: string) => void
}) {
  const [page, setPage] = useState<Page>('loading')
  const [session, setSession] = useState<Session>()
  const [security, showSecurity] = useState<{ displayName: string; photoId?: string }>()
  const [confirm, setConfirm] = useState(false)
  const account = useMemo(() => createClient('app'), [])
  const restore = useMemo(() => (initialId ? createClient('app', initialId) : undefined), [initialId])
  const { run, busy, error, setError } = useAction()
  const membership = session?.membership.membershipId
  // Keep search terms in this tab's memory only. A new login, tenant or role invalidates the view.
  const scope = JSON.stringify([
    session?.membership.tenantId,
    membership,
    session?.permissionVersion,
    session?.expiresAt,
  ])
  const workViews = useMemo<WorkViews>(() => ({ scope, teams: new Map() }), [scope])
  // The first reason to leave wins. A later revocation must not replace it.
  const left = useRef(false)
  const quit = useCallback(
    (note?: string) => {
      if (left.current) return
      left.current = true
      if (!ended.has(note)) announce()
      onLeave(note)
    },
    [onLeave],
  )
  const leave = useCallback(() => quit(expired), [quit])
  const revoked = useCallback((byAdmin: boolean) => quit(byAdmin ? memberChanged : expired), [quit])
  const client = useMemo(
    () => (membership ? createClient('app', membership, leave) : undefined),
    [membership, leave],
  )
  useLayoutEffect(() => () => client?.close(), [client])
  useLayoutEffect(
    () => () => {
      account.close()
      restore?.close()
    },
    [account, restore],
  )

  async function enter(value: Session) {
    // A member without management rights never loads the management chunk.
    if (admin && !manages(value)) await prepareTypography(memberFonts)
    setSession(value)
    setPage('workspace')
    go(admin ? '/admin' : '/app')
  }
  async function select(id: string) {
    const value = await account.request<Session>('/auth/sessions', {
      method: 'POST',
      body: { membershipId: id },
    })
    if (value.membership.membershipId !== id) {
      leave()
      return
    }
    await enter(value)
  }

  async function openCompany() {
    setPage('loading')
    try {
      if (initialSession) return enter(initialSession)
      // A new tab must not rotate the session held by the original tab.
      if (restore) {
        const active = await restore.request<Session>('/me')
        if (active.membership.membershipId !== initialId) return leave()
        return enter(active)
      }
      const list = await account.list<Member>('/auth/memberships')
      if (list.length !== 1) {
        setPage('problem')
        setError('사용할 수 있는 소속을 확인하지 못했어요. 관리자에게 문의해 주세요.')
        return
      }
      const id = list[0].membershipId
      await select(id)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.code === 'MEMBERSHIP_CHANGED')) {
        leave()
        return
      }
      setPage('problem')
      throw e
    }
  }
  const start = useEffectEvent(openCompany)
  useEffect(() => {
    void run(start)
  }, [run])

  useLayoutEffect(() => {
    const company = session?.membership.tenantName
    document.title = admin ? [company, '관리자 시스템'].filter(Boolean).join(' · ') : (company ?? '그룹웨어')
  }, [session, admin, page])
  useEffect(() => {
    if (!client || !session) return
    let active = true
    let refreshing = false
    const verify = async () => {
      if (refreshing || document.hidden) return
      refreshing = true
      try {
        const next = await client.request<Session>('/me')
        if (!active) return
        if (next.membership.membershipId !== membership) {
          leave()
          return
        }
        setSession(next)
      } catch (e) {
        if (active && e instanceof ApiError && [401, 403].includes(e.status)) leave()
      } finally {
        refreshing = false
      }
    }
    const deadline = Date.parse(session.expiresAt)
    const timer = window.setTimeout(
      () => {
        if (serverNow() >= deadline) leave()
        else void verify()
      },
      Math.min(deadline - serverNow(), 2_000_000_000),
    )
    const poll = window.setInterval(verify, 60_000)
    document.addEventListener('visibilitychange', verify)
    return () => {
      active = false
      clearInterval(poll)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [client, session, membership, leave])

  async function logout() {
    try {
      await account.request('/auth/sessions/current', { method: 'DELETE' })
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e
    }
    quit()
  }
  if (page === 'workspace' && client && session) {
    const actions = {
      onLogout: () => {
        setError('')
        setConfirm(true)
      },
    }
    const key = membership + ':' + session.permissionVersion
    return (
      <Preferences
        key={membership}
        client={client}
        timeZone={session.timeZone}
        scope={JSON.stringify([session.membership.tenantId, membership])}
        companyTheme={session.theme}
        menu={
          admin
            ? undefined
            : { session, onSaved: (menuOrder) => setSession((now) => now && { ...now, menuOrder }) }
        }
      >
        <Suspense fallback={<Starting />}>
          {admin ? (
            manages(session) ? (
              <Admin
                key={key}
                correctionId={correctionId}
                start={section}
                session={session}
                client={client}
                onExit={backToMingle}
                onAccessChange={(byAdmin) => quit(byAdmin ? memberChanged : changed)}
                onSettings={(settings) =>
                  setSession({
                    ...session,
                    theme: settings.theme,
                    timeZone: settings.timeZone,
                    logo: settings.logo,
                    membership: {
                      ...session.membership,
                      tenantName: settings.name ?? session.membership.tenantName,
                    },
                  })
                }
                {...actions}
              />
            ) : (
              <Gate title="관리 권한이 필요해요">
                <div className="mx-form">
                  <p className="mx-gate-copy">관리 권한이 있는 구성원만 들어올 수 있어요.</p>
                  <Button size="lg" onClick={backToMingle}>
                    <ArrowLeft size={17} />
                    돌아가기
                  </Button>
                </div>
              </Gate>
            )
          ) : (
            <Workspace
              key={key}
              workViews={workViews}
              onRevoked={revoked}
              session={session}
              client={client}
              onAccount={(person) => showSecurity(person ?? { displayName: '내 계정' })}
              {...actions}
            />
          )}
          {security && (
            <AccountSecurity
              client={client}
              company={session.membership.tenantName}
              name={security.displayName}
              memberId={session.membership.membershipId}
              photoId={security.photoId}
              onClose={() => showSecurity(undefined)}
              onChanged={() => quit('비밀번호를 변경했어요. 새 비밀번호로 로그인해 주세요.')}
            />
          )}
          <Modal
            open={!!confirm}
            onOpenChange={(v) => {
              if (!v && !busy) setConfirm(false)
            }}
            title="로그아웃"
          >
            <div className="mx-form">
              <p>
                {session.membership.tenantName}에서 작성 중인 내용과 보내지 않은 메시지는 사라져요.
                계속할까요?
              </p>
              {alertFor(error)}
              <div className="mx-actions">
                <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
                  취소
                </Button>
                <Button loading={busy} onClick={() => void run(logout)}>
                  로그아웃
                </Button>
              </div>
            </div>
          </Modal>
        </Suspense>
        <Toasts />
      </Preferences>
    )
  }
  if (page === 'loading') return <Starting />
  return (
    <Gate title="계정 확인이 필요해요">
      {alertFor(error)}
      <Button loading={busy} onClick={() => void run(openCompany)}>
        다시 확인
      </Button>
      <Button variant="secondary" disabled={busy} onClick={() => void run(logout)}>
        다른 계정으로 로그인
      </Button>
    </Gate>
  )
}
const expired = '로그인 시간이 지났어요'
const memberChanged = '관리자가 내 정보를 변경했어요'
/** The session is over already, so there is nothing to tell the other tabs. They find out themselves. */
const ended = new Set<string | undefined>([expired, memberChanged])
const changed = '로그인 정보가 변경됐어요. 다시 로그인해 주세요.'
type Destination = Schema['Identity']['surface'] | 'login' | 'checking' | 'error'

// Race the initial Korean/Latin font ranges against a fixed budget in parallel
// with session discovery. Never replace visible system text on a slow connection.
async function prepareTypography(ranges: Record<string, string>) {
  if (document.documentElement.dataset.font === 'system') return
  let timer: number | undefined
  try {
    const text = Object.values(ranges).join('')
    const loaded = document.fonts.load('400 16px "Noto Sans KR Variable"', text)
    const ready = await Promise.race([
      loaded.then((fonts) => fonts.length >= Object.keys(ranges).length),
      new Promise<boolean>((resolve) => {
        timer = window.setTimeout(() => resolve(false), 1200)
      }),
    ])
    if (!ready) document.documentElement.dataset.font = 'system'
  } catch {
    document.documentElement.dataset.font = 'system'
  } finally {
    window.clearTimeout(timer)
  }
}

const typography = prepareTypography(signInFonts)

function readLink(): Link | undefined {
  if (location.pathname !== '/login') return
  const match = /^#(setup|reset)=(.*)$/.exec(location.hash)
  if (!match) return
  go('/login')
  if (!passwordLinksEnabled) return
  return { first: match[1] === 'setup', token: match[2] }
}
function Root() {
  const [link, setLink] = useState(readLink)
  const [find, setFind] = useState(false)
  useEffect(() => {
    const open = () => {
      const value = readLink()
      if (value) setLink(value)
    }
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [])
  const [fontsReady, setFontsReady] = useState(false)
  useEffect(() => {
    void typography.then(() => setFontsReady(true))
  }, [])
  const [admin] = useState(wantsAdmin)
  const [correctionId, setCorrection] = useState(linkedCorrection)
  const [section, setSection] = useState(linkedSection)
  const [destination, setDestination] = useState<Destination>('checking')
  const [message, setMessage] = useState('')
  const [initialId, setInitialId] = useState<string>()
  const [initialSession, setInitialSession] = useState<Session>()
  const account = useMemo(() => createClient('app'), [])
  useEffect(() => () => account.close(), [account])
  const leave = useCallback(
    (note = '') => {
      void leavePush()
      sessionStorage.removeItem('mingle.lastRoom')
      forgetArea()
      document.title = '로그인'
      go(admin ? '/login?next=admin' : '/login')
      setInitialId(undefined)
      setInitialSession(undefined)
      setCorrection(undefined)
      setSection(undefined)
      setMessage(note)
      setDestination('login')
    },
    [admin],
  )
  const enter = useCallback(
    (surface: Schema['Identity']['surface']) => {
      go(surface === 'platform' || admin ? '/admin' : '/app')
      setDestination(surface)
    },
    [admin],
  )

  useEffect(() => {
    if (destination !== 'login' && destination !== 'platform' && !admin) return
    const restorePath = () => {
      // Same-document email links fire popstate before hashchange.
      const incoming = readLink()
      if (incoming) return setLink(incoming)
      if (destination === 'login') go(admin ? '/login?next=admin' : '/login')
      else if (destination === 'platform' || admin) go('/admin')
    }
    window.addEventListener('popstate', restorePath)
    return () => window.removeEventListener('popstate', restorePath)
  }, [admin, destination])

  useEffect(() => {
    if (link) return
    const probe = new AbortController()
    const invalidate = () => {
      probe.abort()
      leave(changed)
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    channel.addEventListener('message', invalidate)
    window.addEventListener('pageshow', restore)
    void account
      .request<Schema['Identity'] | undefined>('/auth/session', { signal: probe.signal })
      .then((identity) => {
        if (probe.signal.aborted) return
        const incoming = readLink()
        if (incoming) return setLink(incoming)
        if (!identity) return leave()
        setInitialId(identity.membershipId)
        enter(identity.surface)
      })
      .catch((error) => {
        if (probe.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) leave()
        else setDestination('error')
      })
    return () => {
      probe.abort()
      channel.removeEventListener('message', invalidate)
      window.removeEventListener('pageshow', restore)
    }
  }, [account, enter, leave, link])

  // Fetch the workspace while the person types. A prefetch only fills the HTTP
  // cache, so a failure here cannot break the later import.
  const waiting = destination === 'login' && fontsReady && !admin
  useEffect(() => {
    if (!waiting) return
    for (const later of document.querySelectorAll<HTMLLinkElement>('link[data-later]')) later.rel = 'prefetch'
  }, [waiting])

  if (link && fontsReady)
    return (
      <SetPassword
        key={link.token}
        client={account}
        link={link}
        finish={(request) => {
          setFind(request)
          setLink(undefined)
          leave()
        }}
      />
    )
  if (destination === 'checking' || !fontsReady) return <Starting />
  if (destination === 'error')
    return (
      <Gate title="로그인 상태를 확인할 수 없어요">
        <Button onClick={() => location.reload()}>다시 시도</Button>
      </Gate>
    )
  if (destination === 'login' && ended.has(message))
    return (
      <Gate title={message} icon={message === expired ? Clock3 : UserRound}>
        <div className="mx-form">
          <p className="mx-gate-copy">계속하려면 다시 로그인해 주세요.</p>
          <Button size="lg" onClick={() => setMessage('')}>
            <ArrowRight size={17} />
            다시 로그인
          </Button>
        </div>
      </Gate>
    )
  if (destination === 'login')
    return (
      <Credentials
        find={find}
        client={account}
        message={message}
        onSuccess={(surface, session) => {
          setFind(false)
          setInitialSession(session)
          announce()
          enter(surface)
        }}
      />
    )
  if (destination === 'platform') return <Platform onLeave={leave} announce={announce} />
  return (
    <MemberApp
      correctionId={correctionId}
      section={section}
      onLeave={leave}
      initialId={initialId}
      initialSession={initialSession}
      admin={admin}
    />
  )
}

// A rejected lazy import stays rejected until the document fetches a fresh
// bundle manifest. Retry only on request so an outage cannot loop reloads.
class ScreenRecovery extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <Gate title="화면을 불러오지 못했어요">
        <Notice tone="warning">연결을 확인하고 화면을 다시 열어 주세요.</Notice>
        <Button onClick={() => location.reload()}>다시 시도</Button>
      </Gate>
    )
  }
}

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <Suspense fallback={<Starting />}>
      <ScreenRecovery>
        <Root />
      </ScreenRecovery>
    </Suspense>,
  )
