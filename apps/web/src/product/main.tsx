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
import { Building2, ChevronRight } from 'lucide-react'
import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice } from '@mingle/ui'
import '@fontsource-variable/noto-sans-kr'
import '@mingle/ui/styles.css'
const Admin = lazy(() => import('./admin').then(({ Admin }) => ({ default: Admin })))
import { ApiError, createClient } from './api'
import { alertFor, Gate, Loading, roleLabel, stamp, useAction } from './controls'
import { Credentials } from './credentials'
import { WaitingRoom } from './waiting-room'
const Platform = lazy(() => import('./platform').then(({ Platform }) => ({ default: Platform })))
const Workspace = lazy(() => import('./workspace').then(({ Workspace }) => ({ default: Workspace })))
import './product.css'

const owner = location.pathname === '/platform'
const lastKey = 'mingle.lastMembership'
const channel = new BroadcastChannel(owner ? 'mingle.platform' : 'mingle.app')
function announce() {
  channel.postMessage('invalidate')
}

function readToken() {
  const token = new URLSearchParams(location.hash.slice(1)).get('token') ?? ''
  history.replaceState(null, '', location.pathname)
  return token
}

function go(path: string) {
  history.replaceState(null, '', path)
}

type Session = Schema['Session']
type Member = Schema['Membership']
type Page = 'loading' | 'login' | 'memberships' | 'preview' | 'workspace' | 'problem'

function MemberApp({ message }: { message: string }) {
  const [link, setLink] = useState(() => ({ path: location.pathname, token: readToken() }))
  const [page, setPage] = useState<Page>('loading')
  const [info, setInfo] = useState(message)
  const [session, setSession] = useState<Session>()
  const [admin, setAdmin] = useState(link.path === '/admin')
  const [members, setMembers] = useState<Member[]>([])
  const [invite, setInvite] = useState<Schema['InvitePreview']>()
  const [email, setEmail] = useState('')
  const [confirm, setConfirm] = useState<'switch' | 'logout'>()
  const account = useMemo(() => createClient('app'), [])
  // A tab can be invalidated while its initial membership probe is in flight.
  const restore = useMemo(() => {
    const id = sessionStorage.getItem(lastKey)
    return id ? { id, client: createClient('app', id) } : undefined
  }, [])
  const { run, busy, error, setError } = useAction()
  const membership = session?.membership.membershipId
  const invitation = link.path === '/invite' ? link.token : ''
  const clearLink = () => setLink({ path: '', token: '' })
  const leave = useCallback(() => {
    setSession(undefined)
    sessionStorage.removeItem(lastKey)
    setMembers([])
    setEmail('')
    setInvite(undefined)
    setConfirm(undefined)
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
    setMembers([])
    setInvite(undefined)
    setInfo('')
    clearLink()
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

  async function choices(auto = false) {
    setPage('loading')
    setInvite(undefined)
    setMembers([])
    sessionStorage.removeItem(lastKey)
    try {
      const list = await account.list<Member>('/auth/memberships')
      if (!list.length) {
        const self = await account.request<Schema['Account']>('/auth/account')
        setEmail(self.email)
        setAdmin(false)
        go('/app')
      }
      setMembers(list)
      setPage('memberships')
      if (auto && list.length === 1) await select(list[0].membershipId)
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
  async function preview(token = invitation) {
    setPage('loading')
    try {
      const value = await account.request<Schema['InvitePreview']>('/invitations/preview', {
        method: 'POST',
        body: { token },
      })
      setInvite(value)
      setPage('preview')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setPage('login')
        return
      }
      setPage('problem')
      throw e
    }
  }
  const start = useEffectEvent(async () => {
    if (message || link.path === '/login' || link.path === '/signup' || link.path === '/reset') {
      if (link.path === '/reset' && !link.token) setInfo('비밀번호 재설정 링크를 다시 요청해 주세요.')
      setPage('login')
      return
    }
    if (link.path === '/invite') {
      if (!invitation) {
        setPage('login')
        setInfo('초대 링크를 확인하거나 관리자에게 새 초대를 요청하세요.')
        return
      }
      return preview()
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
      setInfo('이전 회사의 접근 권한을 다시 확인해 주세요.')
    }
    await choices(!restore)
  })
  useEffect(() => {
    void run(start)
  }, [run])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = session?.theme ?? 'lilac'
    document.title =
      (session
        ? admin
          ? '고객사 관리'
          : session.membership.tenantName
        : page === 'memberships' && !members.length
          ? '조직 초대 대기'
          : location.pathname === '/signup'
            ? '회원가입'
            : '로그인') + ' · 밍글'
  }, [session, admin, page, members.length])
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
    if (invitation) go('/invite')
  }

  function loginDone(address: string) {
    setEmail(address)
    setInfo('')
    announce()
    sessionStorage.removeItem(lastKey)
    void run(() => (invitation ? preview() : choices(true)))
  }
  function showAdmin(active: boolean) {
    setAdmin(active)
    go(active ? '/admin' : '/app')
  }
  if (page === 'workspace' && client && session) {
    const actions = {
      onLogout: () => {
        setError('')
        setConfirm('logout')
      },
      onSwitch: () => {
        setError('')
        setConfirm('switch')
      },
    }
    const key = membership + ':' + session.permissionVersion
    return (
      <Suspense fallback={<Loading />}>
        {admin ? (
          session.menus.includes('admin') || session.menus.includes('hr') ? (
            <Admin
              key={key}
              session={session}
              client={client}
              onExit={() => showAdmin(false)}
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
            session={session}
            client={client}
            onAdmin={() => showAdmin(true)}
            {...actions}
          />
        )}
        <Modal
          open={!!confirm}
          onOpenChange={(v) => {
            if (!v && !busy) setConfirm(undefined)
          }}
          title={confirm === 'logout' ? '로그아웃' : '회사 전환'}
        >
          <div className="mx-form">
            <p>
              {session.membership.tenantName}에서 작성 중인 내용과 보내지 않은 메시지는 사라집니다.
              계속할까요?
            </p>
            {alertFor(error)}
            <div className="mx-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setConfirm(undefined)}>
                취소
              </Button>
              <Button
                loading={busy}
                onClick={() =>
                  void run(async () => {
                    if (confirm === 'logout') return logout()
                    setConfirm(undefined)
                    setSession(undefined)
                    setAdmin(false)
                    go('/app')
                    await choices()
                  })
                }
              >
                {confirm === 'logout' ? '로그아웃' : '회사 선택'}
              </Button>
            </div>
          </div>
        </Modal>
      </Suspense>
    )
  }
  if (page === 'login')
    return (
      <Credentials
        client={account}
        invitation={invitation}
        reset={link.path === '/reset' ? link.token : undefined}
        onReset={() => {
          announce()
          sessionStorage.removeItem(lastKey)
          clearLink()
          go('/login')
        }}
        onSuccess={loginDone}
        message={info}
      />
    )
  if (page === 'loading')
    return (
      <Gate title="밍글">
        <Loading />
      </Gate>
    )
  if (page === 'preview' && invite)
    return (
      <Gate title="회사 초대 확인">
        <div className="mx-stack">
          <strong>{invite.tenantName}</strong>
          <span>
            {roleLabel(invite.roles)} ·{' '}
            {invite.teamIds.length ? invite.teamIds.length + '개 팀' : '소속 팀 미지정'}
          </span>
          <span className="mx-muted">{stamp(invite.expiresAt)}까지 수락 가능</span>
        </div>
        {email && <p>{email} 계정으로 참여합니다.</p>}
        {alertFor(error)}
        <Button
          loading={busy}
          onClick={() =>
            void run(async () => {
              const joined = await account.request<Member>('/invitations/accept', {
                method: 'POST',
                body: { token: invitation },
              })
              clearLink()
              setInvite(undefined)
              setPage('problem')
              go('/app')
              await select(joined.membershipId)
            })
          }
        >
          초대 수락
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(() => {
              clearLink()
              go('/app')
              return choices()
            })
          }
        >
          내 소속 확인
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void run(logout)}>
          다른 계정으로 로그인
        </Button>
      </Gate>
    )
  if (page === 'problem')
    return (
      <Gate title={invitation ? '초대를 확인할 수 없습니다' : '소속 확인이 필요합니다'}>
        {alertFor(error)}
        {invitation && (
          <p>초대받은 이메일이 맞는지 확인하세요. 만료된 링크라면 관리자에게 새 초대를 요청하세요.</p>
        )}
        <Button
          loading={busy}
          onClick={() =>
            void run(() => {
              clearLink()
              go('/app')
              return choices()
            })
          }
        >
          내 소속 다시 확인
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void run(logout)}>
          다른 계정으로 로그인
        </Button>
      </Gate>
    )
  if (!members.length)
    return (
      <WaitingRoom
        email={email}
        busy={busy}
        error={error}
        logout={() => void run(logout)}
        refresh={() => void run(() => choices(true))}
        check={(token) =>
          void run(async () => {
            setLink({ path: '/invite', token })
            await preview(token)
          })
        }
      />
    )
  return (
    <Gate title="회사 선택">
      {info && <Notice tone="warning">{info}</Notice>}
      {email && <p className="mx-muted">{email}</p>}
      <div className="mx-list">
        {members.map((m) => (
          <button
            type="button"
            key={m.membershipId}
            disabled={busy}
            onClick={() => void run(() => select(m.membershipId))}
          >
            <Building2 size={19} />
            <strong>{m.tenantName}</strong>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      {alertFor(error)}
      <Button variant="secondary" loading={busy} onClick={() => void run(() => choices())}>
        소속 새로고침
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => void run(logout)}>
        로그아웃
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

document.documentElement.dataset.theme = 'lilac'
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const setMode = () => {
  document.documentElement.dataset.mode = dark.matches ? 'dark' : 'light'
}
dark.addEventListener('change', setMode)
setMode()
const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <Suspense fallback={<Loading />}>
      <Root />
    </Suspense>,
  )
