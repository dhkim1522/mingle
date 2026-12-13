import { useState } from 'react'
import { Button, Input, Notice } from '@mingle/ui'
import { ArrowLeft, Eye, EyeOff, MailCheck, ShieldCheck } from 'lucide-react'
import type { Schema } from '@mingle/contracts'
import { ApiError, type Client } from './api'
import { Gate, alertFor, read, submitted, useAction } from './controls'

type Panel = 'login' | 'join' | 'request' | 'sent' | 'reset' | 'done' | 'choice'
const titles: Record<Panel, string> = {
  login: '밍글 로그인',
  join: '새 계정 만들기',
  choice: '초대 확인',
  request: '비밀번호 찾기',
  sent: '이메일을 확인하세요',
  reset: '새 비밀번호 설정',
  done: '비밀번호 변경 완료',
}

type CredentialsProps = {
  client: Client
  invitation?: string
  reset?: string
  owner?: boolean
  message?: string
  onSuccess: (email: string) => void
  onReset?: () => void
}
export function Credentials({
  client,
  invitation,
  reset,
  owner,
  message,
  onSuccess,
  onReset,
}: CredentialsProps) {
  const [panel, setPanel] = useState<Panel>(
    reset ? 'reset' : invitation ? 'choice' : !owner && location.pathname === '/signup' ? 'join' : 'login',
  )
  const [visible, show] = useState(false)
  const pilot = location.hostname.endsWith('.onrender.com')
  const { busy, error, setError, run } = useAction()
  const move = (id: Panel) => {
    setError('')
    show(false)
    setPanel(id)
  }
  const joining = panel === 'join'
  const choosing = panel === 'choice'
  const setting = joining || panel === 'reset'
  const submit = submitted(
    (values) =>
      void run(async () => {
        const email = read(values, 'email')
        const password = String(values.get('password') ?? '')
        if (setting && password !== values.get('confirm')) {
          setError('두 비밀번호가 일치하지 않아요.')
          return
        }
        if (panel === 'request') {
          await client.request('/auth/password-resets', { method: 'POST', body: { email } })
          move('sent')
        } else if (panel === 'reset') {
          await client.request('/auth/password-resets/confirm', {
            method: 'POST',
            body: { token: reset, newPassword: password },
          })
          onReset?.()
          move('done')
        } else if (owner) {
          await client.request<Schema['OwnerSession']>('/platform/sessions', {
            method: 'POST',
            body: { email, password },
          })
          onSuccess(email)
        } else {
          const body = joining
            ? {
                email,
                password,
                ...(invitation ? { token: invitation } : {}),
                displayName: read(values, 'displayName'),
              }
            : { email, password }
          try {
            const account = await client.request<Schema['Account']>(
              joining ? (invitation ? '/auth/register-with-invitation' : '/auth/register') : '/auth/login',
              { method: 'POST', body },
            )
            onSuccess(account.email)
          } catch (e) {
            if (!joining && e instanceof ApiError && e.code === 'INVALID_CREDENTIALS')
              setError(
                invitation
                  ? '초대받은 이메일과 비밀번호를 확인해 주세요.'
                  : '이메일과 비밀번호를 확인해 주세요. 운영자 전용 계정은 아래 운영자 로그인에서 이용할 수 있어요.',
              )
            else if (e instanceof ApiError && e.code === 'UNAUTHENTICATED')
              setError(
                '로그인 쿠키를 저장할 수 없어요. 브라우저의 사이트 쿠키 설정을 확인하고 새로고침해 주세요.',
              )
            else throw e
          }
        }
      }),
  )
  return (
    <Gate title={owner ? '플랫폼 운영자 로그인' : titles[panel]} owner={owner}>
      {pilot && (
        <p className="mx-pilot">
          {panel === 'request'
            ? '시범 환경의 비밀번호 재설정은 .test 주소에서만 가능해요.'
            : '시범 환경 · 가상 계정과 예시 자료만 사용하세요.'}
        </p>
      )}
      {message && (choosing || panel === 'login') && <Notice tone="warning">{message}</Notice>}
      {owner && (
        <p className="mx-lead">
          <ShieldCheck size={17} />
          플랫폼 운영자 전용 계정으로 로그인하세요.
        </p>
      )}
      {choosing ? (
        <>
          <p>초대받은 이메일로 본인 확인 후 회사와 초대 내용을 확인할 수 있어요.</p>
          <Button size="lg" onClick={() => move('join')}>
            새 계정 만들기
          </Button>
          <Button size="lg" variant="secondary" onClick={() => move('login')}>
            기존 계정으로 로그인
          </Button>
        </>
      ) : panel === 'sent' || panel === 'done' ? (
        <>
          {panel === 'sent' ? (
            <Notice>
              <MailCheck size={18} />{' '}
              {location.hostname.endsWith('.onrender.com')
                ? '가입한 가상 주소라면 시범 메일함에서 링크를 확인할 수 있어요.'
                : '가입된 주소라면 비밀번호 재설정 링크를 보냈어요. 스팸함도 확인해 주세요.'}
            </Notice>
          ) : (
            <Notice tone="success">새 비밀번호로 다시 로그인해 주세요.</Notice>
          )}
          <Button onClick={() => move('login')}>로그인으로 돌아가기</Button>
          {panel === 'sent' && (
            <Button variant="ghost" onClick={() => move('request')}>
              다른 이메일로 다시 요청
            </Button>
          )}
        </>
      ) : (
        <>
          {joining && (
            <p className="mx-auth-copy">
              {invitation
                ? '초대받은 이메일로 계정을 만든 뒤 조직 초대를 수락해 주세요.'
                : '초대 없이 가입할 수 있어요. 업무 공간은 조직 관리자의 초대를 수락하면 열려요.'}
            </p>
          )}
          <form className="mx-form" key={panel} data-joining={joining} onSubmit={submit}>
            {panel !== 'reset' && (
              <label htmlFor="mx-email">
                이메일
                <Input
                  id="mx-email"
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  maxLength={254}
                  placeholder="이메일 주소 입력"
                />
              </label>
            )}
            {joining && (
              <label htmlFor="mx-name">
                이름
                <Input
                  id="mx-name"
                  name="displayName"
                  autoComplete="name"
                  required
                  maxLength={100}
                  pattern=".*\S.*"
                />
              </label>
            )}
            {panel !== 'request' && (
              <div>
                <label htmlFor="mx-password">{setting ? '새 비밀번호' : '비밀번호'}</label>
                <span className="mx-password">
                  <Input
                    id="mx-password"
                    type={visible ? 'text' : 'password'}
                    name="password"
                    required
                    minLength={setting ? 15 : 1}
                    maxLength={setting ? 128 : undefined}
                    autoComplete={setting ? 'new-password' : 'current-password'}
                    aria-describedby={setting ? 'mx-rule' : undefined}
                  />
                  <button
                    type="button"
                    aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
                    onClick={() => show(!visible)}
                  >
                    {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </span>
              </div>
            )}
            {setting && (
              <>
                <p id="mx-rule" className="mx-muted">
                  15~128자로 설정하세요. 공백과 한글도 사용할 수 있어요.
                </p>
                <label htmlFor="mx-confirm">
                  새 비밀번호 확인
                  <Input
                    id="mx-confirm"
                    type="password"
                    name="confirm"
                    required
                    minLength={15}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </label>
              </>
            )}
            {alertFor(error)}
            <Button type="submit" size="lg" loading={busy}>
              {panel === 'login'
                ? '로그인'
                : joining
                  ? '계정 만들기'
                  : panel === 'request'
                    ? '재설정 링크 받기'
                    : '비밀번호 변경'}
            </Button>
          </form>
          {!owner && (
            <div className="mx-links">
              {!invitation && panel === 'login' && (
                <a className="mx-auth-link" href="/signup">
                  회원가입
                </a>
              )}
              {!invitation && joining && (
                <a className="mx-auth-link" href="/login">
                  로그인으로 돌아가기
                </a>
              )}
              {(panel === 'login' || panel === 'reset') && (
                <Button disabled={busy} variant="ghost" onClick={() => move('request')}>
                  {panel === 'reset' ? '새 링크 요청' : '비밀번호 찾기'}
                </Button>
              )}
              {invitation && panel !== 'request' && (
                <Button variant="ghost" disabled={busy} onClick={() => move('choice')}>
                  <ArrowLeft size={16} />
                  초대 확인
                </Button>
              )}
              {(panel === 'request' || panel === 'reset') && (
                <Button variant="ghost" disabled={busy} onClick={() => move('login')}>
                  로그인으로
                </Button>
              )}
            </div>
          )}
          {panel === 'login' && !invitation && (
            <a className="mx-account-path" href={owner ? '/login' : '/platform'}>
              {owner ? '일반 계정 로그인' : '플랫폼 운영자 로그인'}
            </a>
          )}
        </>
      )}
    </Gate>
  )
}
