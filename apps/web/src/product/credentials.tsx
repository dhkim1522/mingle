import type { Schema } from '@mingle/contracts'
import { Button, Input, Notice, Steps } from '@mingle/ui'
import { ArrowLeft, ArrowUpRight, Eye, EyeOff, KeyRound, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, Gate, read, submitted, useAction } from './controls'

type CredentialsProps = {
  client: Client
  message?: string
  onSuccess: (identity: 'app' | 'platform', session?: Schema['Session']) => void
}
export function Credentials({ client, message, onSuccess }: CredentialsProps) {
  const [temporary, setTemporary] = useState<Pick<Schema['Credentials'], 'email' | 'password'>>()
  const [visible, show] = useState(false)
  const { busy, error, setError, run } = useAction()
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    if (!busy) {
      setWaiting(false)
      return
    }
    const timer = window.setTimeout(() => setWaiting(true), 1400)
    return () => window.clearTimeout(timer)
  }, [busy])
  const change = !!temporary
  const title = change ? '최초 비밀번호 설정' : '로그인'
  const submit = submitted(
    (values) =>
      void run(async () => {
        const id = read(values, 'email')
        const credentials = temporary ?? {
          email: id,
          password: String(values.get('password') ?? ''),
        }
        const newPassword = change ? String(values.get('newPassword') ?? '') : undefined
        if (change && newPassword !== values.get('confirm')) {
          setError('두 비밀번호가 일치하지 않아요.')
          return
        }
        if (change && newPassword === credentials.password) {
          setError('임시 비밀번호와 다른 비밀번호를 설정해 주세요.')
          return
        }
        try {
          const result = await client.request<
            Schema['Session'] | Schema['OwnerSession'] | Schema['LoginStep']
          >('/auth/login', {
            method: 'POST',
            body: { ...credentials, newPassword, startSession: true },
          })
          if ('step' in result) {
            show(false)
            setTemporary(credentials)
            return
          }
          setTemporary(undefined)
          if ('ownerId' in result) onSuccess('platform')
          else onSuccess('app', result)
        } catch (e) {
          if (e instanceof ApiError && ['TEMP_EXPIRED', 'INVALID_CREDENTIALS'].includes(e.code)) {
            setTemporary(undefined)
            show(false)
          }
          if (e instanceof ApiError && e.code === 'UNAUTHENTICATED')
            setError('브라우저의 사이트 쿠키 설정을 확인한 후 다시 로그인해 주세요.')
          else throw e
        }
      }),
  )
  return (
    <Gate title={title} icon={KeyRound} tone="mint">
      {message && !change && <Notice tone="warning">{message}</Notice>}
      <form className="mx-form" key={change ? 'change' : 'login'} onSubmit={submit}>
        {change && (
          <>
            <Steps items={['임시 로그인', '새 비밀번호']} current={1} />
            <div className="mx-lead">
              <UserRound size={17} aria-hidden />
              <span>{temporary.email}</span>
            </div>
          </>
        )}
        {!change && (
          <label htmlFor="mx-email">
            아이디
            <Input
              id="mx-email"
              type="text"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              placeholder="예) yun@sand.mingle.test"
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
        )}
        <div>
          <label htmlFor="mx-password">{change ? '새 비밀번호' : '비밀번호'}</label>
          <span className="mx-password">
            <Input
              id="mx-password"
              type={visible ? 'text' : 'password'}
              name={change ? 'newPassword' : 'password'}
              required
              placeholder={change ? undefined : '비밀번호 입력'}
              minLength={change ? 15 : 1}
              maxLength={change ? 128 : undefined}
              autoComplete={change ? 'new-password' : 'current-password'}
              aria-describedby={change ? 'mx-rule' : undefined}
            />
            <button
              type="button"
              aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </div>
        {change && (
          <>
            <p id="mx-rule" className="mx-muted">
              15~128자 · 한글과 공백도 사용할 수 있어요.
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
          {change ? '설정하고 시작하기' : '로그인'}
        </Button>
        {!change && (
          <p className="mx-auth-copy" role="status">
            {busy && waiting
              ? '로그인 요청을 처리하고 있어요. 잠시만 기다려 주세요.'
              : '아이디나 비밀번호를 잊었다면 회사 담당자에게 문의하세요.'}
          </p>
        )}
      </form>
      {!change ? (
        <a className="mx-account-path" href="/">
          <ArrowUpRight size={17} aria-hidden />
          서비스 소개
        </a>
      ) : (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            show(false)
            setError('')
            setTemporary(undefined)
          }}
        >
          <ArrowLeft size={16} />
          로그인으로 돌아가기
        </Button>
      )}
    </Gate>
  )
}
