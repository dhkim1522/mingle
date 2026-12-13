import { useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Button, Input, Modal, Notice } from '@mingle/ui'
import { KeyRound, MonitorSmartphone, ShieldCheck } from 'lucide-react'
import type { Client } from './api'
import { alertFor, Loading, submitted, useAction, useLoad } from './controls'

type Props = {
  client: Client
  company?: string
  onClose: () => void
  onChanged: () => void
}

export function AccountSecurity({ client, company, onClose, onChanged }: Props) {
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
  function change(next?: Schema['SecurityAction']['action']) {
    choose(next)
    setError('')
    show('')
  }
  const submit = submitted(
    (values) =>
      void run(async () => {
        if (!action) return
        const body: Schema['SecurityAction'] = { action, password: String(values.get('current') ?? '') }
        if (password) {
          body.newPassword = String(values.get('newPassword') ?? '')
          if (body.newPassword !== values.get('confirm')) return setError('두 비밀번호가 일치하지 않아요.')
          if (body.newPassword === body.password)
            return setError('현재 비밀번호와 다른 비밀번호를 입력하세요.')
        }
        await client.request<void>(path, { method: 'POST', body })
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
        <form className="mx-form" onSubmit={submit}>
          <input type="hidden" name="username" autoComplete="username" value={data.email} />
          <p className="mx-muted">
            {password
              ? '변경하면 이 기기를 포함해 모든 기기에서 로그아웃돼요. 새 비밀번호로 다시 로그인하세요.'
              : '현재 브라우저만 로그인 상태로 유지해요. 다른 기기에서 작성 중인 내용은 사라질 수 있어요.'}
          </p>
          <label>
            현재 비밀번호
            <Input type="password" name="current" autoComplete="current-password" required />
          </label>
          {password && (
            <>
              <label>
                새 비밀번호 · 15~128자
                <Input
                  type="password"
                  name="newPassword"
                  autoComplete="new-password"
                  minLength={15}
                  maxLength={128}
                  required
                />
              </label>
              <label>
                새 비밀번호 확인
                <Input
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  minLength={15}
                  maxLength={128}
                  required
                />
              </label>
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
          <div className="mx-idcard">
            <span className="mx-muted">{company ?? '플랫폼 운영자'}</span>
            <strong>{data.email}</strong>
            <span className="mx-inline">
              <ShieldCheck size={16} />
              {data.mfaEnabled ? '2단계 인증 사용 중' : '비밀번호로 로그인'}
            </span>
          </div>
          {message && <Notice tone="success">{message}</Notice>}
          <Button variant="secondary" onClick={() => change('password')}>
            <KeyRound size={17} />
            비밀번호 변경
          </Button>
          <div className="mx-row">
            <div className="mx-inline">
              <MonitorSmartphone size={18} />
              다른 로그인 {data.otherSessions}건
            </div>
            {data.otherSessions > 0 && (
              <Button variant="ghost" size="sm" onClick={() => change('signOutOthers')}>
                다른 기기 로그아웃
              </Button>
            )}
          </div>
          <p className="mx-muted">공용 기기에서 로그아웃을 잊었다면 여기서 다른 로그인을 종료할 수 있어요.</p>
        </div>
      )}
    </Modal>
  )
}
