import { type ComponentProps, useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Avatar, Button, IconTile, Input, Modal, Notice, toast } from '@mingle/ui'
import { KeyRound, Mail, MonitorSmartphone } from 'lucide-react'
import { usePhoto } from './photos'
import { usePreferences } from './preferences'
import type { Client } from './api'
import { alertFor, Loading, StatusBadge, submitted, useAction, useLoad } from './controls'
import { useFieldErrors } from './field-errors'
import { checkNewPassword, passwordCodes, passwordFieldRules } from './password-rules'
import { RecoveryEmail } from './recovery-email'
import { type StatusName } from './status-tones'

type Props = {
  client: Client
  name?: string
  photoId?: string
  company?: string
  onClose: () => void
  onChanged: () => void
}

type Row = {
  label: string
  note?: string
  badge?: StatusName
  tile: Pick<ComponentProps<typeof IconTile>, 'icon' | 'tone'>
  disabled?: boolean
  onOpen: () => void
}

export function AccountSecurity({ client, company, name, photoId, onClose, onChanged }: Props) {
  const { openPreferences } = usePreferences()
  const photo = usePhoto(client, photoId)
  const path = company ? '/auth/security' : '/platform/security'
  const load = useCallback(
    (signal: AbortSignal) => client.request<Schema['AccountSecurity']>(path, { signal }),
    [client, path],
  )
  const { data, error: loadError, reload } = useLoad(load)
  const [action, choose] = useState<Schema['SecurityAction']['action']>()
  const [recovering, recover] = useState(false)
  const [saving, setSaving] = useState(false)
  const { run, busy, error, setError } = useAction()
  const password = action === 'password'
  const fields = useFieldErrors<'current' | 'newPassword' | 'confirm'>('security')
  const reused = '현재 비밀번호와 다른 비밀번호를 입력해 주세요.'
  function change(next?: Schema['SecurityAction']['action']) {
    choose(next)
    setError('')
    fields.clear()
  }
  const submit = submitted(
    (values) =>
      void run(async () => {
        if (!action) return
        const body: Schema['SecurityAction'] = { action, password: String(values.get('current') ?? '') }
        if (password) body.newPassword = String(values.get('newPassword') ?? '')
        const next = body.newPassword ?? ''
        const ready = fields.check({
          current: !body.password && '현재 비밀번호를 입력해 주세요.',
          ...(password
            ? checkNewPassword(
                next,
                values.get('confirm'),
                !!body.password && next === body.password && reused,
              )
            : {}),
        })
        if (!ready) return
        await fields.guard(() => client.request<void>(path, { method: 'POST', body }), {
          INVALID_CREDENTIALS: ['current', '현재 비밀번호가 맞지 않아요. 다시 입력해 주세요.'],
          ...(password ? passwordCodes(reused) : {}),
        })
        if (password) return onChanged()
        change()
        toast.success('다른 기기의 로그인을 모두 종료했어요.')
        reload()
      }),
  )
  const rows: Row[] = [
    {
      label: '비밀번호 변경',
      note: '모든 기기에서 다시 로그인해야 해요.',
      tile: { icon: KeyRound },
      onOpen: () => change('password'),
    },
    {
      label: '다른 기기 로그아웃',
      tile: { icon: MonitorSmartphone, tone: 'blue' },
      disabled: !data?.otherSessions,
      onOpen: () => change('signOutOthers'),
    },
  ]
  if (data?.recovery)
    rows.unshift({
      label: '복구 이메일',
      note: data.recovery.maskedEmail,
      badge: data.recovery.maskedEmail ? undefined : '등록 필요',
      tile: { icon: Mail, tone: 'peach' },
      onOpen: () => recover(true),
    })
  return (
    <Modal
      open
      title={
        recovering ? '복구 이메일' : password ? '비밀번호 변경' : action ? '다른 기기 로그아웃' : '계정 보안'
      }
      onOpenChange={(open) => {
        if (!open && !busy && !saving) onClose()
      }}
    >
      {!data ? (
        <Loading error={loadError} reload={reload} />
      ) : recovering ? (
        <RecoveryEmail
          client={client}
          account={data.email}
          onBusy={setSaving}
          onClose={() => recover(false)}
          onSaved={() => {
            recover(false)
            toast.success('복구 이메일을 등록했어요.')
            reload()
          }}
        />
      ) : action ? (
        <form className="mx-form" onSubmit={submit} noValidate>
          <input type="hidden" name="username" autoComplete="username" value={data.email} />
          <Notice tone="warning">
            {password
              ? '비밀번호를 변경하면 이 기기를 포함해 모든 기기에서 로그아웃돼요.'
              : '이 브라우저에만 로그인 상태가 유지돼요. 다른 기기의 미저장 내용은 사라질 수 있어요.'}
          </Notice>
          <label>
            현재 비밀번호
            <Input
              type="password"
              name="current"
              autoComplete="current-password"
              {...fields.field('current')}
            />
            {fields.message('current')}
          </label>
          {password && (
            <>
              {(
                [
                  ['newPassword', '새 비밀번호'],
                  ['confirm', '새 비밀번호 확인'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label htmlFor={'security-' + field}>{label}</label>
                  <Input
                    id={'security-' + field}
                    type="password"
                    name={field}
                    autoComplete="new-password"
                    {...fields.field(field, passwordFieldRules[field])}
                  />
                  {fields.message(field)}
                </div>
              ))}
            </>
          )}
          {alertFor(error)}
          <div className="mx-actions">
            <Button type="button" variant="secondary" onClick={() => change()} disabled={busy}>
              취소
            </Button>
            <Button type="submit" loading={busy}>
              {password ? '변경' : '다른 기기 로그아웃'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mx-form">
          <div className="mx-inline">
            <Avatar name={name ?? '운영자'} src={photo} />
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
          <div className="mx-list">
            {rows.map(({ label, note, badge, tile, disabled, onOpen }) => (
              <button key={label} type="button" disabled={disabled} onClick={onOpen}>
                <IconTile {...tile} size="section" />
                <span className="mx-grow">
                  <strong>{label}</strong>
                  {note && <small>{note}</small>}
                </span>
                {badge && <StatusBadge name={badge} />}
              </button>
            ))}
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
