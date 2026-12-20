import { useCallback, useRef, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Avatar, Button, IconTile, Input, Modal, Notice } from '@mingle/ui'
import { KeyRound, MonitorSmartphone } from 'lucide-react'
import { usePreferences } from './preferences'
import type { Client } from './api'
import { alertFor, Loading, submitted, useAction, useLoad } from './controls'
import { checkNewPassword, fieldName, focusField, passwordIssue, type PasswordIssue } from './password-rules'

type Props = {
  client: Client
  name?: string
  company?: string
  onClose: () => void
  onChanged: () => void
}

export function AccountSecurity({ client, company, name, onClose, onChanged }: Props) {
  const { openPreferences } = usePreferences()
  const path = company ? '/auth/security' : '/platform/security'
  const load = useCallback(
    (signal: AbortSignal) => client.request<Schema['AccountSecurity']>(path, { signal }),
    [client, path],
  )
  const { data, error: loadError, reload } = useLoad(load)
  const [action, choose] = useState<Schema['SecurityAction']['action']>()
  const [message, show] = useState('')
  const { run, busy, error, setError } = useAction()
  const password = action === 'password'
  const [issue, setIssue] = useState<PasswordIssue>()
  const form = useRef<HTMLFormElement>(null)
  const flag = (problem: PasswordIssue) => {
    setIssue(problem)
    focusField(form.current, problem.field)
  }
  const reused = '현재 비밀번호와 다른 비밀번호를 입력해 주세요.'
  function change(next?: Schema['SecurityAction']['action']) {
    choose(next)
    setError('')
    setIssue(undefined)
    show('')
  }
  const submit = submitted(
    (values) =>
      void run(async () => {
        if (!action) return
        const body: Schema['SecurityAction'] = { action, password: String(values.get('current') ?? '') }
        if (password) {
          body.newPassword = String(values.get('newPassword') ?? '')
          const problem =
            checkNewPassword(body.newPassword, values.get('confirm')) ??
            (body.newPassword === body.password
              ? { field: 'newPassword' as const, message: reused }
              : undefined)
          if (problem) return flag(problem)
        }
        try {
          await client.request<void>(path, { method: 'POST', body })
        } catch (e) {
          const problem = password ? passwordIssue(e, reused) : undefined
          if (problem) return flag(problem)
          throw e
        }
        if (password) return onChanged()
        change()
        show('다른 기기의 로그인을 모두 종료했어요.')
        reload()
      }),
  )
  return (
    <Modal
      open
      title={password ? '비밀번호 변경' : action ? '다른 기기 로그아웃' : '내 계정'}
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      {!data ? (
        <Loading error={loadError} reload={reload} />
      ) : action ? (
        <form
          ref={form}
          className="mx-form"
          onSubmit={submit}
          onChange={(event) => {
            if (issue && fieldName(event.target) === issue.field) setIssue(undefined)
          }}
        >
          <input type="hidden" name="username" autoComplete="username" value={data.email} />
          <Notice tone="warning">
            {password
              ? '비밀번호를 바꾸면 이 기기를 포함해 모든 기기에서 로그아웃돼요.'
              : '이 브라우저에만 로그인 상태가 유지돼요. 다른 기기의 미저장 내용은 사라질 수 있어요.'}
          </Notice>
          <label>
            현재 비밀번호
            <Input type="password" name="current" autoComplete="current-password" required />
          </label>
          {password && (
            <>
              {(
                [
                  ['newPassword', '새 비밀번호'],
                  ['confirm', '새 비밀번호 확인'],
                ] as const
              ).map(([field, label]) => {
                const message = issue?.field === field ? issue.message : undefined
                return (
                  <div key={field} className={message ? 'mx-invalid' : undefined}>
                    <label htmlFor={'security-' + field}>{label}</label>
                    <Input
                      id={'security-' + field}
                      type="password"
                      name={field}
                      autoComplete="new-password"
                      maxLength={128}
                      aria-invalid={!!message || undefined}
                      aria-describedby={message ? 'security-' + field + '-error' : undefined}
                    />
                    {message && (
                      <small id={'security-' + field + '-error'} role="alert">
                        {message}
                      </small>
                    )}
                  </div>
                )
              })}
            </>
          )}
          {alertFor(error)}
          <div className="mx-actions">
            <Button type="button" variant="secondary" onClick={() => change()} disabled={busy}>
              취소
            </Button>
            <Button type="submit" loading={busy}>
              {password ? '변경하고 로그아웃' : '다른 기기 로그아웃'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mx-form">
          <div className="mx-inline">
            <Avatar name={name ?? '운영자'} />
            <div className="mx-grow">
              <strong>{name ?? '플랫폼 운영자'}</strong>
              <small>{data.email}</small>
            </div>
          </div>
          <dl className="mx-facts mx-security-facts">
            {company && (
              <div>
                <dt>회사</dt>
                <dd>{company}</dd>
              </div>
            )}
            <div>
              <dt>다른 기기 로그인</dt>
              <dd>{data.otherSessions}개</dd>
            </div>
          </dl>
          {message && <Notice tone="success">{message}</Notice>}
          <div className="mx-list">
            <button type="button" onClick={() => change('password')}>
              <IconTile icon={KeyRound} size="section" />
              <span className="mx-grow">
                <strong>비밀번호 변경</strong>
                <small>모든 기기에서 다시 로그인해야 해요.</small>
              </span>
            </button>
            <button type="button" disabled={!data.otherSessions} onClick={() => change('signOutOthers')}>
              <IconTile icon={MonitorSmartphone} tone="blue" size="section" />
              <span className="mx-grow">
                <strong>다른 기기 로그아웃</strong>
                <small>현재 기기만 로그인한 채로 유지해요.</small>
              </span>
            </button>
          </div>
          <div className="mx-actions">
            <Button variant="secondary" onClick={onClose}>
              닫기
            </Button>
            <Button
              onClick={() => {
                onClose()
                openPreferences()
              }}
            >
              개인 설정
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
