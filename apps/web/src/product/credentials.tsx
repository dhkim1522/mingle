import { passwordLinksEnabled } from './password-link-mode'
import type { Schema } from '@mingle/contracts'
import { Button, Checkbox, Input, Notice, Steps } from '@mingle/ui'
import { ArrowLeft, Eye, EyeOff, KeyRound, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { FindPassword } from './password-links'
import { ApiError, type Client } from './api'
import { alertFor, Gate, read, submitted, useAction } from './controls'
import { checkNewPassword, fieldName, focusField, passwordIssue, type PasswordIssue } from './password-rules'

// Only a successful login can supply a new suffix. Never persist the credentials object.
const loginKey = 'mingle.login'
function savedLogin() {
  try {
    const value = localStorage.getItem(loginKey) ?? ''
    if (value.length <= 254 && /^[^@\s]*(?:@[^@\s]+)?$/.test(value)) {
      const [username, domain] = value.split('@')
      return { username, suffix: domain ? '@' + domain : '' }
    }
  } catch {
    // Private browsing may restrict storage.
  }
  return { username: '', suffix: '' }
}
function saveLogin(value: string) {
  try {
    if (value) localStorage.setItem(loginKey, value)
    else localStorage.removeItem(loginKey)
  } catch {
    // A storage failure must not interrupt sign-in.
  }
}

type CredentialsProps = {
  client: Client
  message?: string
  find?: boolean
  onSuccess: (identity: 'app' | 'platform', session?: Schema['Session']) => void
}
export function Credentials({ client, message, onSuccess, find = false }: CredentialsProps) {
  const [finding, setFinding] = useState(passwordLinksEnabled && find)
  const [saved, setSaved] = useState(savedLogin)
  const [remember, setRemember] = useState(!!saved.username)
  const [id, setId] = useState(saved.username)
  const input = useRef<HTMLInputElement>(null)
  const suffix = id.includes('@') ? '' : saved.suffix
  const [temporary, setTemporary] = useState<Pick<Schema['Credentials'], 'email' | 'password'>>()
  const [visible, show] = useState(false)
  const [issue, setIssue] = useState<PasswordIssue>()
  const form = useRef<HTMLFormElement>(null)
  const flag = (problem: PasswordIssue) => {
    setIssue(problem)
    focusField(form.current, problem.field)
  }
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
        const entered = read(values, 'email')
        const credentials = temporary ?? {
          email: entered.includes('@') ? entered : entered + saved.suffix,
          password: String(values.get('password') ?? ''),
        }
        const newPassword = change ? String(values.get('newPassword') ?? '') : undefined
        const reused = '임시 비밀번호와 다른 비밀번호를 입력해 주세요.'
        if (newPassword !== undefined) {
          const problem =
            checkNewPassword(newPassword, values.get('confirm')) ??
            (newPassword === credentials.password
              ? { field: 'newPassword' as const, message: reused }
              : undefined)
          if (problem) return flag(problem)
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
          const email = credentials.email.toLowerCase()
          const domain = 'ownerId' in result ? '' : email.slice(email.indexOf('@'))
          saveLogin(remember ? email : domain)
          if ('ownerId' in result) onSuccess('platform')
          else onSuccess('app', result)
        } catch (e) {
          const problem = change ? passwordIssue(e, reused) : undefined
          if (problem) return flag(problem)
          if (e instanceof ApiError && ['TEMP_EXPIRED', 'INVALID_CREDENTIALS'].includes(e.code)) {
            setTemporary(undefined)
            setIssue(undefined)
            show(false)
          }
          if (e instanceof ApiError && e.code === 'UNAUTHENTICATED')
            setError('브라우저의 사이트 쿠키 설정을 확인한 후 다시 로그인해 주세요.')
          else throw e
        }
      }),
  )
  const field = (
    <div>
      <label htmlFor="mx-email">아이디</label>
      <div className={suffix ? 'mx-id' : 'mx-login-field'}>
        <Input
          id="mx-email"
          ref={input}
          value={id}
          onChange={(event) => setId(event.target.value)}
          aria-describedby={suffix ? 'mx-domain-suffix' : undefined}
          type="text"
          name="email"
          autoComplete="username"
          required
          maxLength={254}
          placeholder={suffix ? '아이디 입력' : '예) yun@sand.mingle.test'}
          autoCapitalize="none"
          spellCheck={false}
        />
        {suffix && <span id="mx-domain-suffix">{suffix}</span>}
      </div>
    </div>
  )
  if (finding)
    return (
      <FindPassword
        client={client}
        field={field}
        email={id.trim() + suffix}
        back={() => {
          setFinding(false)
          requestAnimationFrame(() => input.current?.focus())
        }}
      />
    )
  return (
    <Gate title={title} icon={KeyRound} tone="mint">
      {message && !change && <Notice tone="warning">{message}</Notice>}
      <form
        ref={form}
        className="mx-form"
        key={change ? 'change' : 'login'}
        onSubmit={submit}
        noValidate={change}
        onChange={(event) => {
          if (issue && fieldName(event.target) === issue.field) setIssue(undefined)
        }}
      >
        {change && (
          <>
            <Steps items={['임시 로그인', '새 비밀번호']} current={1} />
            <div className="mx-lead">
              <UserRound size={17} aria-hidden />
              <span>{temporary.email}</span>
            </div>
          </>
        )}
        {!change && field}
        <div className={issue?.field === 'newPassword' ? 'mx-invalid' : undefined}>
          <label htmlFor="mx-password">{change ? '새 비밀번호' : '비밀번호'}</label>
          <span className="mx-password">
            <Input
              id="mx-password"
              type={visible ? 'text' : 'password'}
              name={change ? 'newPassword' : 'password'}
              required
              placeholder={change ? undefined : '비밀번호 입력'}
              maxLength={change ? 128 : undefined}
              autoComplete={change ? 'new-password' : 'current-password'}
              aria-invalid={issue?.field === 'newPassword' || undefined}
              aria-describedby={issue?.field === 'newPassword' ? 'mx-password-error' : undefined}
            />
            <button
              type="button"
              aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
          {issue?.field === 'newPassword' && (
            <small id="mx-password-error" role="alert">
              {issue.message}
            </small>
          )}
        </div>
        {change && (
          <div className={issue?.field === 'confirm' ? 'mx-invalid' : undefined}>
            <label htmlFor="mx-confirm">새 비밀번호 확인</label>
            <Input
              id="mx-confirm"
              type="password"
              name="confirm"
              maxLength={128}
              autoComplete="new-password"
              aria-invalid={issue?.field === 'confirm' || undefined}
              aria-describedby={issue?.field === 'confirm' ? 'mx-confirm-error' : undefined}
            />
            {issue?.field === 'confirm' && (
              <small id="mx-confirm-error" role="alert">
                {issue.message}
              </small>
            )}
          </div>
        )}
        {alertFor(error)}
        <Button type="submit" size="lg" loading={busy}>
          {change ? '설정하고 시작하기' : '로그인'}
        </Button>
        {!change &&
          (busy && waiting ? (
            <p className="mx-auth-copy" role="status">
              로그인 요청을 처리하고 있어요.
            </p>
          ) : (
            <div className={passwordLinksEnabled ? 'mx-login-actions' : undefined}>
              <Checkbox
                label="아이디 기억하기"
                checked={remember}
                disabled={busy}
                onChange={(event) => {
                  setRemember(event.target.checked)
                  if (!event.target.checked && saved.username) saveLogin(savedLogin().suffix)
                }}
              />
              {passwordLinksEnabled && (
                <button
                  className="mx-account-path"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    show(false)
                    setError('')
                    setFinding(true)
                    requestAnimationFrame(() => input.current?.focus())
                  }}
                >
                  비밀번호 찾기
                </button>
              )}
            </div>
          ))}
      </form>
      {!change && (saved.suffix || saved.username) && (
        <button
          className="mx-account-path"
          type="button"
          disabled={busy}
          onClick={() => {
            setSaved({ username: '', suffix: '' })
            setRemember(false)
            setId('')
            show(false)
            setError('')
            input.current?.form?.reset()
            input.current?.focus()
          }}
        >
          <ArrowLeft size={17} aria-hidden />
          다른 계정으로 로그인
        </button>
      )}
      {change && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            show(false)
            setError('')
            setTemporary(undefined)
            setIssue(undefined)
          }}
        >
          <ArrowLeft size={16} />
          로그인으로 돌아가기
        </Button>
      )}
    </Gate>
  )
}
