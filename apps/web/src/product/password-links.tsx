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
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { Gate, Loading, Starting, alertFor, submitted, useAction, useLoad } from './controls'
import { checkNewPassword, fieldName, focusField, passwordIssue, type PasswordIssue } from './password-rules'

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
}: {
  client: Client
  back: () => void
  field: ReactNode
  email: string
}) {
  const { busy, run, error } = useAction()
  const [result, setResult] = useState<{ address: string; resent: boolean }>()
  const [seconds, setSeconds] = useState(0)
  const [missing, mark] = useState(false)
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
  useEffect(() => {
    mark(false)
  }, [email])
  function send() {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      mark(true)
      return
    }
    void run(async () => {
      const delivery = await client.request<Schema['PasswordDelivery']>('/auth/password-links/request', {
        method: 'POST',
        body: { email },
      })
      setSeconds(60)
      setResult({ address: delivery.maskedEmail, resent: !!result })
    })
  }
  if (result)
    return (
      <Gate
        title={result.resent ? '재설정 링크를 다시 보냈어요' : '재설정 링크를 보냈어요'}
        icon={MailCheck}
        tone="mint"
      >
        <div className="mx-form">
          <div className="mx-delivery" role="status">
            <strong>{result.address}</strong>
            <p className="mx-gate-copy mx-link-copy">메일을 열어 30분 안에 비밀번호를 재설정해 주세요.</p>
          </div>
          <Button variant="secondary" disabled={seconds > 0} loading={busy} onClick={send}>
            <RefreshCw size={17} aria-hidden />
            이메일 다시 보내기{seconds > 0 ? ' (' + seconds + '초)' : ''}
          </Button>
          {alertFor(error)}
        </div>
        <Back back={back} disabled={busy} />
      </Gate>
    )
  return (
    <Gate title="비밀번호 찾기" icon={KeyRound} tone="accent">
      <form className="mx-form" onSubmit={submitted(send)}>
        <p className="mx-gate-copy mx-link-copy">등록된 개인 이메일로 재설정 링크를 보내드려요.</p>
        <div className={missing ? 'mx-invalid' : ''}>
          {field}
          {missing && <small role="alert">회사 도메인까지 입력해 주세요.</small>}
        </div>
        {alertFor(error)}
        <Button type="submit" size="lg" loading={busy}>
          재설정 링크 보내기
        </Button>
      </form>
      <Back back={back} disabled={busy} />
    </Gate>
  )
}

function NewPassword({ name, label, issue }: { name: string; label: string; issue?: PasswordIssue }) {
  const [visible, show] = useState(false)
  const message = issue?.field === name ? issue.message : undefined
  return (
    <div className={message ? 'mx-invalid' : undefined}>
      <label htmlFor={name}>{label}</label>
      <span className="mx-password">
        <Input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          placeholder={name === 'confirm' ? '새 비밀번호 다시 입력' : '새 비밀번호 입력'}
          maxLength={128}
          autoComplete="new-password"
          aria-invalid={!!message || undefined}
          aria-describedby={message ? name + '-error' : undefined}
        />
        <button
          type="button"
          aria-label={label + (visible ? ' 숨기기' : ' 표시')}
          onClick={() => show(!visible)}
        >
          {visible ? <Eye size={18} /> : <EyeOff size={18} />}
        </button>
      </span>
      {message && (
        <small id={name + '-error'} role="alert">
          {message}
        </small>
      )}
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
  const [issue, setIssue] = useState<PasswordIssue>()
  const form = useRef<HTMLFormElement>(null)
  const flag = (problem: PasswordIssue) => {
    setIssue(problem)
    focusField(form.current, problem.field)
  }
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
              ? '회사 관리자에게 비밀번호 설정 메일을 다시 요청해 주세요.'
              : '비밀번호 찾기에서 새 링크를 받아 주세요.'}
          </p>
          <Button size="lg" onClick={() => finish(!first)}>
            {first ? '로그인으로 돌아가기' : '새 링크 요청하기'}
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
            로그인하기
          </Button>
        </div>
      </Gate>
    )
  const submit = submitted((values) => {
    const newPassword = String(values.get('newPassword') ?? '')
    const problem = checkNewPassword(newPassword, values.get('confirm'))
    if (problem) return flag(problem)
    void run(async () => {
      try {
        await client.request('/auth/password-links/complete', {
          method: 'POST',
          body: { token: link.token, newPassword },
        })
        complete(true)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'LINK_INVALID') return expire(true)
        const rejected = passwordIssue(e, '지금 쓰는 비밀번호와 다른 비밀번호를 입력해 주세요.')
        if (rejected) return flag(rejected)
        throw e
      }
    })
  })
  return (
    <Gate title={first ? '최초 비밀번호 설정' : '비밀번호 재설정'} icon={KeyRound} tone="mint">
      <form
        ref={form}
        className="mx-form"
        onSubmit={submit}
        noValidate
        onChange={(event) => {
          if (issue && fieldName(event.target) === issue.field) setIssue(undefined)
        }}
      >
        <div className="mx-lead">
          <UserRound size={17} aria-hidden />
          <span>{data.email}</span>
        </div>
        <input type="hidden" name="username" autoComplete="username" value={data.email} />
        <NewPassword name="newPassword" label="새 비밀번호" issue={issue} />
        <NewPassword name="confirm" label="새 비밀번호 확인" issue={issue} />
        {!first && (
          <small className="mx-gate-copy mx-link-copy">비밀번호를 바꾸면 모든 기기에서 로그아웃돼요.</small>
        )}
        {alertFor(error)}
        <Button size="lg" type="submit" loading={busy}>
          {first ? '비밀번호 설정하기' : '비밀번호 재설정하기'}
        </Button>
      </form>
    </Gate>
  )
}
