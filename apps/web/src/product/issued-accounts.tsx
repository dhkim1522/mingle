import { type ReactNode, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Button, IconButton, IconTile, Input, Modal, Notice } from '@mingle/ui'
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

type Account = Schema['IssuedBatch']['accounts'][number]

/** Shows and copies one temporary password. A copy the browser refuses shows it to be selected by hand. */
function useTemporaryPassword(value = '') {
  const [visible, show] = useState(false)
  const [copied, setCopied] = useState(false)
  const [feedback, tell] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      tell('임시 비밀번호를 복사했어요.')
    } catch {
      show(true)
      tell('임시 비밀번호를 선택해 직접 복사해 주세요.')
    }
  }
  return { visible, show, copied, copy, feedback }
}

/** Whose account it is. A company's own administrator is named with the company instead of a team. */
function Holder({ item, company }: { item: Account; company?: string }) {
  return (
    <div className="mx-inline">
      <IconTile icon={CircleCheck} tone="mint" />
      <span className="mx-grow">
        <strong>
          {item.displayName} · {company ?? item.team}
        </strong>
        <small>{item.role}</small>
      </span>
    </div>
  )
}

function Linked({ item }: { item: Account }) {
  return (
    <>
      <Holder item={item} />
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
}

function Issued({
  item,
  company,
  close,
  again,
}: {
  item: Account
  company?: string
  close: () => void
  /** Starts the next account. `copied` tells whether the password has been taken. */
  again?: (copied: boolean) => void
}) {
  const { visible, show, copied, copy, feedback } = useTemporaryPassword(item.temporaryPassword)
  return (
    <>
      <Holder item={item} company={company} />
      <div className="mx-stack">
        <dl className="mx-facts mx-delivery-facts">
          <div>
            <dt>아이디</dt>
            <dd>{item.email}</dd>
          </div>
        </dl>
        <div>
          <label htmlFor={'pw-' + item.id}>임시 비밀번호</label>
          <div className="ma-temporary">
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
            <Button variant="secondary" aria-label="비밀번호 복사" onClick={copy}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              복사
            </Button>
          </div>
        </div>
        <small className="mx-muted">유효 기간 · {stamp(item.expiresAt)}까지</small>
      </div>
      <span className="msw-sr" role="status">
        {feedback}
      </span>
      <DeliveryNote />
      <div className="mx-actions">
        {again && (
          <Button variant="secondary" onClick={() => again(copied)}>
            이어서 발급
          </Button>
        )}
        <Button onClick={close}>완료</Button>
      </div>
    </>
  )
}

/** One of several accounts on a single line, so a list of forty can be worked through from top to bottom. */
function IssuedRow({ item }: { item: Account }) {
  const { visible, show, copied, copy, feedback } = useTemporaryPassword(item.temporaryPassword)
  return (
    <li>
      <span className="mx-grow">
        <strong>
          {item.displayName} · {item.team}
        </strong>
        <small>{item.email}</small>
        {visible && <code>{item.temporaryPassword}</code>}
      </span>
      <IconButton
        label={`${item.displayName} 비밀번호 ${visible ? '숨기기' : '표시'}`}
        onClick={() => show(!visible)}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </IconButton>
      <Button size="sm" variant="secondary" aria-label={`${item.displayName} 비밀번호 복사`} onClick={copy}>
        {copied ? <Check size={16} /> : <Copy size={16} />}
        복사
      </Button>
      <span className="msw-sr" role="status">
        {feedback}
      </span>
    </li>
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
  title = '계정 발급 완료',
  company,
}: {
  title?: string
  /** The company these belong to, when the platform issues them. */
  company?: string
  again?: () => void
  batch: Schema['IssuedBatch']
  close: () => void
}) {
  const { accounts } = batch
  const mail = accounts.every((item) => !!item.maskedEmail)
  const guard = useDiscardGuard('issued', { unsaved: !mail })
  return (
    <Modal
      title={title}
      width="narrow"
      open
      onOpenChange={(v) => {
        if (!v) guard.request(close, !mail)
      }}
    >
      {guard.dialog}
      <div className="mx-form">
        {mail ? (
          <>
            {accounts.map((item) => (
              <Linked item={item} key={item.id} />
            ))}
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
        ) : accounts.length === 1 ? (
          <Issued
            item={accounts[0]}
            company={company}
            close={close}
            again={again && ((copied) => guard.request(again, !copied))}
          />
        ) : (
          <>
            <DeliveryNote />
            <small className="mx-muted">유효 기간 · {stamp(accounts[0].expiresAt)}까지</small>
            <ul className="ma-issued-list">
              {accounts.map((item) => (
                <IssuedRow item={item} key={item.id} />
              ))}
            </ul>
            <div className="mx-actions">
              <Button onClick={close}>완료</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
