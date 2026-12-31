import { type ReactNode, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Input, Modal, Notice } from '@mingle/ui'
import { Copy, Check, Eye, EyeOff, CircleCheck } from 'lucide-react'
import { stamp, useDiscardGuard } from './controls'
import type { FieldControl } from './field-errors'
import { cleanAccountId } from './field-rules'

export function AccountName({
  username,
  update,
  domain,
  field,
  error,
}: {
  username: string
  update: (value: string) => void
  domain: string
  /** Error state from useFieldErrors, with the accountId rule. */
  field?: FieldControl
  error?: ReactNode
}) {
  return (
    <div className="mx-account-input">
      <label htmlFor="mx-id">아이디</label>
      <div className="mx-id">
        <Input
          name="username"
          id="mx-id"
          type="text"
          value={username}
          onChange={(e) => update(cleanAccountId(e.target.value, domain))}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          placeholder="yun"
          {...field}
        />
        <span>@{domain}</span>
      </div>
      {error}
    </div>
  )
}

function Issued({
  item,
  close,
  again,
}: {
  item: Schema['IssuedBatch']['accounts'][number]
  close?: () => void
  /** Starts the next account. `copied` tells whether the password has been taken. */
  again?: (copied: boolean) => void
}) {
  const [visible, show] = useState(false)
  const [feedback, tell] = useState('')
  const [copied, setCopied] = useState(false)
  if (item.maskedEmail)
    return (
      <>
        <div className="mx-inline">
          <IconTile icon={CircleCheck} tone="mint" />
          <span className="mx-grow">
            <strong>
              {item.displayName} · {item.team}
            </strong>
            <small>{item.role}</small>
          </span>
        </div>
        <dl className="mx-facts mx-delivery-facts">
          <div>
            <dt>아이디</dt>
            <dd>{item.email}</dd>
          </div>
          <div>
            <dt>개인 이메일</dt>
            <dd>{item.maskedEmail}</dd>
          </div>
        </dl>
      </>
    )
  async function copy() {
    if (!item.temporaryPassword) return
    try {
      await navigator.clipboard.writeText(item.temporaryPassword)
      setCopied(true)
      tell('임시 비밀번호를 복사했어요.')
    } catch {
      show(true)
      tell('임시 비밀번호를 선택해 직접 복사해 주세요.')
    }
  }
  return (
    <>
      <div className="mx-inline">
        <IconTile icon={CircleCheck} tone="mint" />
        <span className="mx-grow">
          <strong>{item.email}</strong>
          <small>계정 아이디</small>
        </span>
      </div>
      <div className="mx-stack">
        <label htmlFor={'pw-' + item.id}>임시 비밀번호</label>
        <span className="mx-password">
          <Input
            id={'pw-' + item.id}
            name="temporaryPassword"
            type={visible ? 'text' : 'password'}
            value={item.temporaryPassword}
            autoComplete="off"
            readOnly
            onFocus={(e) => e.target.select()}
            spellCheck={false}
          />
          <button
            type="button"
            aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </span>
        <small className="mx-muted">유효 기간 · {stamp(item.expiresAt)}까지</small>
      </div>
      {feedback && <small role="status">{feedback}</small>}
      {close && <DeliveryNote />}
      <div className={close ? 'mx-actions' : 'mx-inline'}>
        <Button size={close ? 'md' : 'sm'} aria-label="비밀번호 복사" variant="secondary" onClick={copy}>
          <Copy size={16} />
          {close ? '복사' : '비밀번호 복사'}
        </Button>
        {again && (
          <Button variant="secondary" onClick={() => again(copied)}>
            이어서 발급
          </Button>
        )}
        {close && (
          <Button onClick={close}>
            <Check size={16} />
            완료
          </Button>
        )}
      </div>
    </>
  )
}

function DeliveryNote() {
  return (
    <Notice tone="warning">닫으면 임시 비밀번호를 다시 볼 수 없어요. 본인 확인 후 개별 전달해 주세요.</Notice>
  )
}

export function IssuedAccounts({
  batch,
  close,
  again,
  registration = false,
}: {
  registration?: boolean
  again?: () => void
  batch: Schema['IssuedBatch']
  close: () => void
}) {
  const mail = batch.accounts.every((item) => !!item.maskedEmail)
  const guard = useDiscardGuard('issued', { unsaved: !mail })
  return (
    <Modal
      title={registration ? '고객사 등록 완료' : '계정 발급 완료'}
      width="narrow"
      open
      onOpenChange={(v) => {
        if (!v) guard.request(close, !mail)
      }}
    >
      {guard.dialog}
      <div className="mx-form">
        {batch.accounts.map((item) => (
          <Issued
            item={item}
            key={item.id}
            close={batch.accounts.length === 1 ? close : undefined}
            again={again && ((copied) => guard.request(again, !copied))}
          />
        ))}
        {mail && (
          <>
            <Notice>
              개인 이메일로 비밀번호 설정 링크를 보냈어요.
              <br />
              발송 후 72시간 안에 설정할 수 있어요.
            </Notice>
            <div className="mx-actions">
              {again && (
                <Button variant="secondary" onClick={again}>
                  이어서 발급
                </Button>
              )}
              <Button onClick={close}>완료</Button>
            </div>
          </>
        )}
        {!mail && batch.accounts.length !== 1 && (
          <>
            <DeliveryNote />
            <div className="mx-actions">
              <Button onClick={close}>
                <Check size={16} />
                완료
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
