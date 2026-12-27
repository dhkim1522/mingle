import type { Schema } from '@mingle/contracts'
import { Button, Input } from '@mingle/ui'
import {
  ArrowLeft,
  CircleCheck,
  Clock3,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  RefreshCw,
  UserRound,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { ApiError, type Client } from './api'
import { Gate, Loading, Starting, alertFor, submitted, useAction, useLoad } from './controls'
import { type FieldControl, useFieldErrors } from './field-errors'
import { checkNewPassword, passwordCodes, passwordFieldRules, type PasswordField } from './password-rules'

function Back({ back, disabled }: { back: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="mx-account-path" disabled={disabled} onClick={back}>
      <ArrowLeft size={17} aria-hidden />
      로그인으로 돌아가기
    </button>
  )
}

export function FindPassword({
  client,
  back,
  field,
  email,
  suffix,
}: {
  client: Client
  back: () => void
  // The login ID field, drawn with this form's error state.
  field: (state: FieldControl, error: ReactNode) => ReactNode
  email: string
  /** Added to an ID typed without a domain. */
  suffix: string
}) {
  const { busy, run, error } = useAction()
  // A new object starts the wait again. The server never says whether a mail was sent.
  const [result, setResult] = useState<object>()
  const [seconds, setSeconds] = useState(0)
  const fields = useFieldErrors<'email'>('mx-find')
  useEffect(() => {
    if (!result) return
    const until = Date.now() + 60000
    const interval = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setSeconds(left)
      if (!left) clearInterval(interval)
    }, 500)
    return () => clearInterval(interval)
  }, [result])
  const issue = (address: string) =>
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) && '회사 도메인까지 입력해 주세요. 예) yun@sand.mingle.test'
  function send() {
    const ready = fields.check({
      email: !email || email.startsWith('@') ? '아이디를 입력해 주세요.' : issue(email),
    })
    if (!ready) return
    void run(async () => {
      await client.request<Schema['PasswordLinkRequested']>('/auth/password-links/request', {
        method: 'POST',
        body: { email },
      })
      setSeconds(60)
      setResult({})
    })
  }
  if (result)
    return (
      <Gate title="메일을 확인해 주세요" icon={MailCheck} tone="mint">
        <div className="mx-form">
          <p className="mx-sent-copy" role="status">
            등록된 개인 이메일이 있으면 재설정 링크가 도착해요. 30분 안에 열어 주세요.
          </p>
          <Button variant="secondary" disabled={seconds > 0} loading={busy} onClick={send}>
            <RefreshCw size={17} aria-hidden />
            다시 보내기{seconds > 0 ? ' (' + seconds + '초)' : ''}
          </Button>
          {alertFor(error)}
        </div>
        <Back back={back} disabled={busy} />
      </Gate>
    )
  return (
    <Gate title="비밀번호 찾기" icon={KeyRound} tone="accent">
      <form className="mx-form" onSubmit={submitted(send)} noValidate>
        <p className="mx-gate-copy mx-link-copy">등록된 개인 이메일로 재설정 링크를 보내드려요.</p>
        {field(
          fields.field('email', {
            late: (value) => issue(value.includes('@') ? value.trim() : value.trim() + suffix),
          }),
          fields.message('email'),
        )}
        {alertFor(error)}
        <Button type="submit" size="lg" loading={busy}>
          링크 보내기
        </Button>
      </form>
      <Back back={back} disabled={busy} />
    </Gate>
  )
}

export function PasswordInput({
  name,
  label,
  placeholder,
  autoComplete,
  state,
  error,
}: {
  name: string
  label: string
  placeholder?: string
  autoComplete: 'new-password' | 'current-password'
  state: FieldControl
  error: ReactNode
}) {
  const [visible, show] = useState(false)
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <span className="mx-password">
        <Input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          placeholder={placeholder}
          autoComplete={autoComplete}
          {...state}
        />
        <button
          type="button"
          aria-label={label + (visible ? ' 숨기기' : ' 표시')}
          onClick={() => show(!visible)}
        >
          {visible ? <Eye size={18} /> : <EyeOff size={18} />}
        </button>
      </span>
      {error}
    </div>
  )
}

export type Link = { token: string; first: boolean }
export function SetPassword({
  client,
  link,
  finish,
}: {
  client: Client
  link: Link
  finish: (find: boolean) => void
}) {
  const [done, complete] = useState(false)
  const [expired, expire] = useState(false)
  const fields = useFieldErrors<PasswordField>('mx-link')
  const check = useCallback(
    async (signal: AbortSignal) => {
      try {
        return await client.request<Schema['PasswordLinkInfo']>('/auth/password-links/check', {
          method: 'POST',
          signal,
          body: { token: link.token },
        })
      } catch (e) {
        if (e instanceof ApiError && (e.code === 'LINK_INVALID' || e.status === 422)) return null
        throw e
      }
    },
    [client, link],
  )
  const { data, error: loadError, reload } = useLoad(check)
  const { error, run, busy } = useAction()
  const first = data?.first ?? link.first
  const back = () => finish(false)
  if (data === null || expired)
    return (
      <Gate title="링크가 만료됐어요" icon={Clock3}>
        <div className="mx-form">
          <p className="mx-gate-copy mx-link-copy">
            {first
              ? '관리자에게 비밀번호 설정 메일을 다시 요청해 주세요.'
              : '비밀번호 찾기에서 새 링크를 받아 주세요.'}
          </p>
          <Button size="lg" onClick={() => finish(!first)}>
            {first ? '로그인으로 돌아가기' : '새 링크 요청'}
          </Button>
        </div>
        {!first && <Back back={back} />}
      </Gate>
    )
  if (loadError)
    return (
      <Gate title="링크 확인">
        <Loading error={loadError} reload={reload} />
        <Back back={back} />
      </Gate>
    )
  if (!data) return <Starting />
  if (done)
    return (
      <Gate
        title={first ? '비밀번호를 설정했어요' : '비밀번호를 재설정했어요'}
        icon={CircleCheck}
        tone="mint"
      >
        <div className="mx-form">
          <p className="mx-gate-copy mx-link-copy">
            {first ? (
              '아이디와 새 비밀번호로 로그인해 주세요.'
            ) : (
              <>
                모든 기기에서 로그아웃됐어요.
                <br />새 비밀번호로 다시 로그인해 주세요.
              </>
            )}
          </p>
          <Button size="lg" onClick={back}>
            로그인
          </Button>
        </div>
      </Gate>
    )
  const submit = submitted((values) => {
    const newPassword = String(values.get('newPassword') ?? '')
    if (!fields.check(checkNewPassword(newPassword, values.get('confirm')))) return
    void run(async () => {
      try {
        await client.request('/auth/password-links/complete', {
          method: 'POST',
          body: { token: link.token, newPassword },
        })
        complete(true)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'LINK_INVALID') return expire(true)
        if (fields.fromApi(e, passwordCodes('지금 쓰는 비밀번호와 다른 비밀번호를 입력해 주세요.'))) return
        throw e
      }
    })
  })
  return (
    <Gate title={first ? '최초 비밀번호 설정' : '비밀번호 재설정'} icon={KeyRound} tone="mint">
      <form className="mx-form" onSubmit={submit} noValidate>
        <div className="mx-lead">
          <UserRound size={17} aria-hidden />
          <span>{data.email}</span>
        </div>
        <input type="hidden" name="username" autoComplete="username" value={data.email} />
        {(
          [
            ['newPassword', '새 비밀번호'],
            ['confirm', '새 비밀번호 확인'],
          ] as const
        ).map(([name, label]) => (
          <PasswordInput
            key={name}
            name={name}
            label={label}
            placeholder={name === 'confirm' ? '새 비밀번호 다시 입력' : '새 비밀번호 입력'}
            autoComplete="new-password"
            state={fields.field(name, passwordFieldRules[name])}
            error={fields.message(name)}
          />
        ))}
        {!first && (
          <small className="mx-gate-copy mx-link-copy">비밀번호를 변경하면 모든 기기에서 로그아웃돼요.</small>
        )}
        {alertFor(error)}
        <Button size="lg" type="submit" loading={busy}>
          {first ? '설정 완료' : '재설정 완료'}
        </Button>
      </form>
    </Gate>
  )
}
