import { useState } from 'react'
import { Button, Input, Notice } from '@mingle/ui'
import { ArrowLeft, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import type { Schema } from '@mingle/contracts'
import { ApiError, type Client } from './api'
import { Gate, alertFor, read, submitted, useAction } from './controls'

type CredentialsProps = {
  client: Client
  owner?: boolean
  message?: string
  onSuccess: () => void
}
export function Credentials({ client, owner, message, onSuccess }: CredentialsProps) {
  const [temporary, setTemporary] = useState<Pick<Schema['Credentials'], 'email' | 'password'>>()
  const [visible, show] = useState(false)
  const pilot = location.hostname.endsWith('.onrender.com')
  const { busy, error, setError, run } = useAction()
  const change = !!temporary
  const title = change ? '새 비밀번호 설정' : owner ? '플랫폼 운영자 로그인' : '밍글 로그인'
  const submit = submitted(
    (values) =>
      void run(async () => {
        const credentials = temporary ?? {
          email: read(values, 'email'),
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
            Schema['Account'] | Schema['OwnerSession'] | Schema['LoginStep']
          >(owner ? '/platform/sessions' : '/auth/login', {
            method: 'POST',
            body: { ...credentials, newPassword },
          })
          if ('step' in result) {
            show(false)
            setTemporary(credentials)
            return
          }
          setTemporary(undefined)
          onSuccess()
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
    <Gate title={title} owner={owner}>
      {pilot && !change && <p className="mx-pilot">시범 환경 · 가상 계정과 예시 자료만 사용하세요.</p>}
      {message && !change && <Notice tone="warning">{message}</Notice>}
      {!change ? (
        <p className="mx-auth-copy">
          {owner ? '플랫폼 운영자 전용 계정으로 로그인하세요.' : '회사에서 발급받은 아이디로 로그인하세요.'}
        </p>
      ) : (
        <div className="mx-lead">
          <ShieldCheck size={17} />
          <strong>{temporary.email}</strong>
        </div>
      )}
      <form className="mx-form" key={change ? 'change' : 'login'} onSubmit={submit}>
        {!change && (
          <label htmlFor="mx-email">
            {owner ? '운영자 아이디' : '회사 아이디'}
            <Input
              id="mx-email"
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              placeholder={owner ? '운영자 아이디 입력' : '아이디@회사도메인'}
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
              {visible ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </span>
        </div>
        {change && (
          <>
            <p id="mx-rule" className="mx-muted">
              첫 로그인에는 비밀번호 변경이 필요해요. 15~128자로 입력하세요. 공백과 한글도 사용할 수 있어요.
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
          {change ? '비밀번호 설정' : '로그인'}
        </Button>
      </form>
      {!change ? (
        <>
          {!owner && (
            <p className="mx-auth-copy">
              아이디나 비밀번호를 잊었다면
              <br />
              회사 관리자에게 재발급을 요청하세요.
            </p>
          )}
          <a className="mx-account-path" href={owner ? '/login' : '/platform'}>
            {owner ? '일반 계정 로그인' : '플랫폼 운영자 로그인'}
          </a>
        </>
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
