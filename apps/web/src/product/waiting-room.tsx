import { useState } from 'react'
import { mark } from '@mingle/assets'
import { Button, Input } from '@mingle/ui'
import {
  ArrowRight,
  Bell,
  ClipboardCheck,
  Clock3,
  Columns3,
  ContactRound,
  Copy,
  LockKeyhole,
  Mail,
  MessageCircle,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { alertFor, read, submitted } from './controls'
import './waiting-room.css'

// Deliberately static shapes. This preview never mounts the workspace or fetches tenant data.
function Backdrop() {
  return (
    <div aria-hidden="true" inert className="mw-back">
      <div className="mw-nav">
        <img src={mark} alt="" width={46} height={46} />
        {[MessageCircle, Columns3, ClipboardCheck, Clock3, ContactRound, Bell, Settings].map((Icon, i) => (
          <span key={Icon.displayName}>
            <Icon size={24} />
            <i style={{ width: i % 2 ? 28 : 38 }} />
          </span>
        ))}
      </div>
      <div className="mw-side">
        <b>대화</b>
        <div className="mw-search" />
        {['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => (
          <div className="mw-thread" key={id}>
            <em />
            <div>
              <i style={{ width: i % 2 ? 98 : 70 }} />
              <i />
            </div>
          </div>
        ))}
      </div>
      <div className="mw-conversation">
        <strong>업무 공간</strong>
        <div className="mw-clouds">
          {[42, 30, 36, 24, 38, 26].map((w) => (
            <span key={w} style={{ width: w + '%' }}>
              <i />
              <i />
            </span>
          ))}
        </div>
        <div className="mw-compose" />
      </div>
    </div>
  )
}

export function invitationToken(value: string) {
  try {
    const url = new URL(value)
    if (
      url.origin !== location.origin ||
      url.pathname !== '/invite' ||
      url.username ||
      url.password ||
      url.search
    )
      return ''
    const parts = new URLSearchParams(url.hash.slice(1))
    const token = parts.get('token') ?? ''
    return parts.size === 1 && /^[\w-]{1,128}\.[\w-]{43}$/.test(token) ? token : ''
  } catch {
    return ''
  }
}
type Props = {
  email: string
  busy: boolean
  error: string
  check: (token: string) => void
  refresh: () => void
  logout: () => void
}
export function WaitingRoom({ email, busy, error, check, refresh, logout }: Props) {
  const [feedback, tell] = useState('')
  const [issue, warn] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(email)
      tell('이메일을 복사했어요.')
    } catch {
      tell('위 이메일을 선택해서 복사해 주세요.')
    }
  }
  return (
    <main className="mx-gate mw-wait">
      <Backdrop />
      <section className="mx-card mw-card" aria-labelledby="mw-title">
        <div className="mw-symbol">
          <Mail size={35} strokeWidth={1.65} />
          <span>
            <LockKeyhole size={16} />
          </span>
        </div>
        <div>
          <h1 id="mw-title">조직 초대가 필요해요</h1>
          <p>
            조직 관리자의 초대를 수락하면
            <br />
            밍글 업무 공간을 사용할 수 있어요.
          </p>
        </div>
        <div className="mw-email">
          <div>
            <small>로그인한 계정</small>
            <b>{email}</b>
          </div>
          <button aria-label="이메일 복사" type="button" onClick={copy}>
            <Copy size={17} />
          </button>
        </div>
        {feedback && <small role="status">{feedback}</small>}
        <form
          className="mx-form"
          onSubmit={submitted((data) => {
            const token = invitationToken(read(data, 'link'))
            if (!token) {
              warn('이 밍글에서 발급한 초대 링크 전체를 붙여 넣어 주세요.')
              return
            }
            warn('')
            check(token)
          })}
        >
          <label htmlFor="mw-link">
            초대 링크
            <Input
              name="link"
              id="mw-link"
              autoComplete="off"
              spellCheck={false}
              type="text"
              required
              placeholder="관리자에게 받은 링크 붙여넣기"
              maxLength={512}
              onChange={() => warn('')}
            />
          </label>
          {alertFor(issue || error)}
          <Button type="submit" size="lg" loading={busy}>
            초대 확인
            <ArrowRight size={18} />
          </Button>
        </form>
        <div className="mx-links">
          <Button variant="ghost" size="sm" disabled={busy} onClick={refresh}>
            <RefreshCw size={14} />
            소속 새로고침
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={logout}>
            로그아웃
          </Button>
        </div>
      </section>
    </main>
  )
}
