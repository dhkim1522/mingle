import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice } from '@mingle/ui'
import '@fontsource-variable/noto-sans-kr'
import '@mingle/ui/styles.css'
const Admin = lazy(() => import('./admin').then(({ Admin }) => ({ default: Admin })))
import { ApiError, createClient } from './api'
import { alertFor, Gate, Loading, useAction } from './controls'
import { AccountSecurity } from './account-security'
import { Credentials } from './credentials'
const Platform = lazy(() => import('./platform').then(({ Platform }) => ({ default: Platform })))
const Workspace = lazy(() => import('./workspace').then(({ Workspace }) => ({ default: Workspace })))
import './product.css'
import { Preferences } from './preferences'

const owner = location.pathname === '/platform'
const lastKey = 'mingle.lastMembership'
const channel = new BroadcastChannel(owner ? 'mingle.platform' : 'mingle.app')
function announce() {
  channel.postMessage('invalidate')
}

function go(path: string) {
  history.replaceState(null, '', path)
}

type Session = Schema['Session']
type WorkViews = import('./workspace-tasks').WorkViews
type Member = Schema['Membership']
type Page = 'loading' | 'login' | 'workspace' | 'problem'

function MemberApp({ message }: { message: string }) {
  const [page, setPage] = useState<Page>('loading')
  const [info, setInfo] = useState(message)
  const [session, setSession] = useState<Session>()
  const [admin, setAdmin] = useState(location.pathname === '/admin')
  const [correctionId, setCorrectionId] = useState<string>()
  const [security, showSecurity] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const account = useMemo(() => createClient('app'), [])
  // A tab can be invalidated while its initial membership probe is in flight.
  const restore = useMemo(() => {
    const id = sessionStorage.getItem(lastKey)
    return id ? { id, client: createClient('app', id) } : undefined
  }, [])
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
  const leave = useCallback(() => {
    setSession(undefined)
    setCorrectionId(undefined)
    sessionStorage.removeItem(lastKey)
    sessionStorage.removeItem('mingle.lastRoom')
    setConfirm(false)
    showSecurity(false)
    setPage('login')
    setInfo('접근이 종료되었어요. 다시 로그인해 주세요.')
    go('/login')
  }, [])
  const client = useMemo(
    () => (membership ? createClient('app', membership, leave) : undefined),
    [membership, leave],
  )
  useLayoutEffect(() => () => client?.close(), [client])
  useLayoutEffect(
    () => () => {
      account.close()
      restore?.client.close()
    },
    [account, restore],
  )

  function enter(value: Session) {
    sessionStorage.setItem(lastKey, value.membership.membershipId)
    setSession(value)
    setInfo('')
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
    announce()
    enter(value)
  }

  async function openCompany(afterLogin = false) {
    setPage('loading')
    sessionStorage.removeItem(lastKey)
    try {
      const list = await account.list<Member>('/auth/memberships')
      if (list.length !== 1) {
        setPage('problem')
        setError('사용할 수 있는 소속을 확인하지 못했어요. 회사 관리자에게 문의하세요.')
        return
      }
      const id = list[0].membershipId
      // Opening a fresh tab should not rotate an already active browser session.
      if (afterLogin) return await select(id)
      const probe = createClient('app', id)
      try {
        const active = await probe.request<Session>('/me')
        if (active.membership.membershipId === id) return enter(active)
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'MEMBERSHIP_CHANGED')) throw e
      } finally {
        probe.close()
      }
      await select(id)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setPage('login')
        go('/login')
        return
      }
      setPage('problem')
      throw e
    }
  }
  const start = useEffectEvent(async () => {
    if (location.hash) go(location.pathname)
    if (message || location.pathname === '/login') {
      setPage('login')
      return
    }
    if (restore) {
      try {
        const value = await restore.client.request<Session>('/me')
        if (value.membership.membershipId === restore.id) {
          enter(value)
          return
        }
      } catch (e) {
        if (!(e instanceof ApiError) || ![401, 403, 409].includes(e.status)) {
          setPage('problem')
          throw e
        }
      } finally {
        restore.client.close()
      }
      setInfo('계정의 접근 권한을 다시 확인해 주세요.')
    }
    await openCompany()
  })
  useEffect(() => {
    void run(start)
  }, [run])

  useLayoutEffect(() => {
    document.title =
      (session ? (admin ? '고객사 관리' : session.membership.tenantName) : '로그인') + ' · 밍글'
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
        if (Date.now() >= deadline) leave()
        else void verify()
      },
      Math.min(deadline - Date.now(), 2_000_000_000),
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
    announce()
    leave()
    setInfo('')
    setAdmin(false)
  }
  function loginDone() {
    setInfo('')
    announce()
    void run(() => openCompany(true))
  }
  function showAdmin(active: boolean, target?: string) {
    setCorrectionId(target)
    setAdmin(active)
    go(active ? '/admin' : '/app')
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
        scope={JSON.stringify([session.membership.tenantId, membership])}
        companyTheme={session.theme}
      >
        <Suspense fallback={<Loading />}>
          {admin ? (
            session.menus.includes('admin') || session.menus.includes('hr') ? (
              <Admin
                key={key}
                correctionId={correctionId}
                session={session}
                client={client}
                onExit={() => showAdmin(false)}
                onAccessChange={() => {
                  announce()
                  leave()
                  setInfo('계정 권한을 변경했어요. 다시 로그인해 주세요.')
                }}
                onSettings={(settings) =>
                  setSession({ ...session, theme: settings.theme, timeZone: settings.timeZone })
                }
                {...actions}
              />
            ) : (
              <Gate title="고객사 관리">
                <Notice tone="warning">이 회사의 관리자 권한이 필요합니다.</Notice>
                <Button onClick={() => showAdmin(false)}>업무 공간으로</Button>
              </Gate>
            )
          ) : (
            <Workspace
              key={key}
              workViews={workViews}
              session={session}
              client={client}
              onAdmin={(id) => showAdmin(true, id)}
              onAccount={() => showSecurity(true)}
              {...actions}
            />
          )}
          {security && (
            <AccountSecurity
              client={client}
              company={session.membership.tenantName}
              onClose={() => showSecurity(false)}
              onChanged={() => {
                announce()
                leave()
                setInfo('비밀번호를 변경했어요. 새 비밀번호로 로그인하세요.')
              }}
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
                {session.membership.tenantName}에서 작성 중인 내용과 보내지 않은 메시지는 사라집니다.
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
      </Preferences>
    )
  }
  if (page === 'login') return <Credentials client={account} onSuccess={loginDone} message={info} />
  if (page === 'loading')
    return (
      <Gate title="밍글">
        <Loading />
      </Gate>
    )
  return (
    <Gate title="계정 확인이 필요합니다">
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
function Root() {
  const [epoch, reset] = useState(0)
  useEffect(() => {
    const drop = () => {
      if (!owner) {
        sessionStorage.removeItem(lastKey)
        sessionStorage.removeItem('mingle.lastRoom')
        go('/login')
      }
      reset((n) => n + 1)
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) drop()
    }
    channel.addEventListener('message', drop)
    window.addEventListener('pageshow', restore)
    return () => {
      channel.removeEventListener('message', drop)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  const message = epoch ? '다른 탭에서 로그인 상태가 바뀌었어요. 다시 로그인해 주세요.' : ''
  return owner ? (
    <Platform key={epoch} message={message} announce={announce} />
  ) : (
    <MemberApp key={epoch} message={message} />
  )
}

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <Suspense fallback={<Loading />}>
      <Root />
    </Suspense>,
  )
