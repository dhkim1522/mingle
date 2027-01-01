import { passwordLinksEnabled } from './password-link-mode'
import type { Schema } from '@mingle/contracts'
import { Button, Checkbox, Input, Notice, Steps } from '@mingle/ui'
import { ArrowLeft, Eye, EyeOff, KeyRound, UserRound } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { OperatorOtp, type SecondAnswer, type SecondStep } from './operator-otp'
import { FindPassword } from './password-links'
import { ApiError, type Client } from './api'
import { alertFor, Gate, read, submitted, useAction } from './controls'
import { type FieldControl, useFieldErrors } from './field-errors'
import { checkNewPassword, passwordCodes, passwordFieldRules } from './password-rules'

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
  // Only an operator gets here, after the password. It is sent again with every step and never stored.
  const [second, setSecond] = useState<{ credentials: Schema['Credentials']; step: SecondStep }>()
  const [visible, show] = useState(false)
  const fields = useFieldErrors<'email' | 'password' | 'newPassword' | 'confirm'>('mx-login')
  const { busy, error, setError, run } = useAction()
  const [waiting, setWaiting] = useState(false)
  // Why the last session ended is old news once a sign-in is attempted, and its own result follows.
  const [tried, setTried] = useState(false)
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
  const reused = '임시 비밀번호와 다른 비밀번호를 입력해 주세요.'
  async function signIn(credentials: Schema['Credentials'], answer?: SecondAnswer) {
    const result = await client.request<Schema['Session'] | Schema['OwnerSession'] | Schema['LoginStep']>(
      '/auth/login',
      { method: 'POST', body: { ...credentials, ...answer, startSession: true } },
    )
    if ('step' in result) {
      show(false)
      const { email, password, newPassword } = credentials
      if (result.step === 'change') setTemporary({ email, password })
      else {
        setTemporary(undefined)
        const step = { ...result, step: result.step }
        setSecond({ credentials: { email, password: newPassword ?? password }, step })
      }
      return
    }
    setTemporary(undefined)
    const email = credentials.email.toLowerCase()
    const domain = 'ownerId' in result ? '' : email.slice(email.indexOf('@'))
    saveLogin(remember ? email : domain)
    if ('ownerId' in result) onSuccess('platform')
    else onSuccess('app', result)
  }
  const submit = submitted((values) => {
    const entered = read(values, 'email')
    const credentials = temporary ?? {
      email: entered.includes('@') ? entered : entered + saved.suffix,
      password: String(values.get('password') ?? ''),
    }
    const newPassword = change ? String(values.get('newPassword') ?? '') : undefined
    // Only empty fields are named here; a failed login never says which field was wrong.
    const ready = fields.check(
      newPassword === undefined
        ? {
            email: !entered && '아이디를 입력해 주세요.',
            password: !credentials.password && '비밀번호를 입력해 주세요.',
          }
        : checkNewPassword(
            newPassword,
            values.get('confirm'),
            newPassword === credentials.password && reused,
          ),
    )
    if (!ready) return
    setTried(true)
    void run(async () => {
      try {
        await signIn({ ...credentials, newPassword })
      } catch (e) {
        if (change && fields.fromApi(e, passwordCodes(reused))) return
        if (e instanceof ApiError && ['TEMP_EXPIRED', 'INVALID_CREDENTIALS'].includes(e.code)) {
          setTemporary(undefined)
          fields.clear()
          show(false)
        }
        if (e instanceof ApiError && e.code === 'UNAUTHENTICATED')
          setError('브라우저의 사이트 쿠키 설정을 확인한 후 다시 로그인해 주세요.')
        else throw e
      }
    })
  })
  // Shared with password recovery, which checks the same field with its own errors.
  const idField = (state: FieldControl, error: ReactNode) => (
    <div>
      <label htmlFor="mx-email">아이디</label>
      <div className={suffix ? 'mx-id' : 'mx-login-field'}>
        <Input
          id="mx-email"
          ref={input}
          value={id}
          onChange={(event) => setId(event.target.value)}
          type="text"
          name="email"
          autoComplete="username"
          maxLength={254}
          placeholder={suffix ? '아이디 입력' : '예) yun@sand.mingle.test'}
          autoCapitalize="none"
          spellCheck={false}
          {...state}
          aria-describedby={
            [state['aria-describedby'], suffix && 'mx-domain-suffix'].filter(Boolean).join(' ') || undefined
          }
        />
        {suffix && <span id="mx-domain-suffix">{suffix}</span>}
      </div>
      {error}
    </div>
  )
  if (second)
    return (
      <OperatorOtp
        step={second.step}
        answer={(value) => signIn(second.credentials, value)}
        back={(text = '') => {
          setSecond(undefined)
          setError(text)
        }}
      />
    )
  if (finding)
    return (
      <FindPassword
        client={client}
        field={idField}
        email={id.trim() + suffix}
        suffix={saved.suffix}
        back={() => {
          setFinding(false)
          requestAnimationFrame(() => input.current?.focus())
        }}
      />
    )
  return (
    <Gate title={title} icon={KeyRound} tone="mint">
      {message && !tried && !change && <Notice tone="warning">{message}</Notice>}
      <form
        className="mx-form"
        key={change ? 'change' : 'login'}
        onChange={() => client.prepare()}
        onSubmit={submit}
        noValidate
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
        {!change && idField(fields.field('email'), fields.message('email'))}
        <div>
          <label htmlFor="mx-password">{change ? '새 비밀번호' : '비밀번호'}</label>
          <span className="mx-password">
            <Input
              id="mx-password"
              type={visible ? 'text' : 'password'}
              name={change ? 'newPassword' : 'password'}
              placeholder={change ? undefined : '비밀번호 입력'}
              autoComplete={change ? 'new-password' : 'current-password'}
              {...(change
                ? fields.field('newPassword', passwordFieldRules.newPassword)
                : fields.field('password'))}
            />
            <button
              type="button"
              aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
          {fields.message(change ? 'newPassword' : 'password')}
        </div>
        {change && (
          <div>
            <label htmlFor="mx-confirm">새 비밀번호 확인</label>
            <div className="mx-login-field">
              <Input
                id="mx-confirm"
                type="password"
                name="confirm"
                autoComplete="new-password"
                {...fields.field('confirm', passwordFieldRules.confirm)}
              />
            </div>
            {fields.message('confirm')}
          </div>
        )}
        {alertFor(error)}
        <Button type="submit" size="lg" loading={busy}>
          {change ? '비밀번호 설정' : '로그인'}
        </Button>
        {!change &&
          (busy && waiting ? (
            <p className="mx-auth-copy" role="status">
              로그인 요청을 처리하고 있어요.
            </p>
          ) : (
            <div className={passwordLinksEnabled ? 'mx-login-actions' : undefined}>
              <Checkbox
                label="아이디 저장"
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
                    fields.clear()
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
            fields.clear()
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
            fields.clear()
          }}
        >
          <ArrowLeft size={16} />
          로그인으로 돌아가기
        </Button>
      )}
    </Gate>
  )
}
