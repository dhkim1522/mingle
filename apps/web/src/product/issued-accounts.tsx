import { useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Button, Input, Modal, Notice } from '@mingle/ui'
import { Copy, Check, Eye, EyeOff } from 'lucide-react'
import { stamp, useDiscardGuard } from './controls'

export const usernamePattern = '[a-zA-Z0-9](?:[a-zA-Z0-9_\\-]|\\.(?!\\.|$)){0,47}'
export function AccountName({
  username,
  update,
  domain,
}: {
  username: string
  update: (value: string) => void
  domain: string
}) {
  return (
    <div className="mx-account-input">
      <label htmlFor="mx-id">아이디</label>
      <div className="mx-id">
        <Input
          name="username"
          id="mx-id"
          type="text"
          pattern={usernamePattern}
          value={username}
          onChange={(e) => update(e.target.value.toLowerCase())}
          required
          maxLength={48}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          placeholder="예시  yun"
          aria-describedby="mx-id-format"
        />
        <span>@{domain}</span>
      </div>
      <small className="mx-muted" id="mx-id-format">
        영문 또는 숫자로 시작해 마침표, 밑줄, 하이픈을 쓸 수 있어요. 마침표를 연달아 쓰거나 맨 뒤에 붙일 수
        없어요.
      </small>
    </div>
  )
}

function Issued({ item }: { item: Schema['IssuedBatch']['accounts'][number] }) {
  const [visible, show] = useState(false)
  const [feedback, tell] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(item.temporaryPassword)
      tell('임시 비밀번호를 복사했어요.')
    } catch {
      show(true)
      tell('임시 비밀번호를 선택해 직접 복사해 주세요.')
    }
  }
  return (
    <div className="mx-stack">
      <strong>{item.email}</strong>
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
      <div className="mx-row">
        <small className="mx-muted">{stamp(item.expiresAt)}까지</small>
        <Button size="sm" variant="secondary" onClick={copy}>
          <Copy size={16} />
          비밀번호 복사
        </Button>
      </div>
      {feedback && <small role="status">{feedback}</small>}
    </div>
  )
}

export function IssuedAccounts({ batch, close }: { batch: Schema['IssuedBatch']; close: () => void }) {
  const guard = useDiscardGuard('issued')
  return (
    <Modal
      title="계정 발급 완료"
      open
      onOpenChange={(v) => {
        if (!v) guard.request(close)
      }}
    >
      {guard.dialog}
      <div className="mx-form">
        <Notice tone="warning">
          닫으면 임시 비밀번호를 다시 볼 수 없어요. 본인 확인 후 개별 전달하세요.
        </Notice>
        {batch.accounts.map((item) => (
          <Issued item={item} key={item.id} />
        ))}
        <Button onClick={close}>
          <Check size={16} />
          완료
        </Button>
      </div>
    </Modal>
  )
}
