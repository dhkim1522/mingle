import type { Schema } from '@mingle/contracts'
import { Button, Input, Notice, toast } from '@mingle/ui'
import { Mail } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Client } from './api'
import { alertFor, submitted, useAction } from './controls'
import { useFieldErrors } from './field-errors'
import { emailAddress } from './field-rules'
import { PasswordInput } from './password-links'

type Props = {
  client: Client
  /** The login ID, for password managers. */
  account: string
  onBusy: (busy: boolean) => void
  onClose: () => void
  onSaved: () => void
}
type Sent = { email: string; password: string; until: number }

const path = '/auth/recovery-email'
const digitsOf = (value: string) => value.replace(/\D/g, '').slice(0, 6)

/** Registers or corrects the address for password resets. It changes only once the mailed digits match. */
export function RecoveryEmail({ client, account, onBusy, onClose, onSaved }: Props) {
  // Kept in memory only, so that '다시 전송' does not ask for the password again.
  const [sent, setSent] = useState<Sent>()
  const [code, setCode] = useState('')
  const [left, setLeft] = useState(0)
  const { busy, error, run } = useAction()
  const fields = useFieldErrors<'email' | 'current' | 'code'>('recovery')
  useEffect(() => onBusy(busy), [busy, onBusy])
  const until = sent?.until
  useEffect(() => {
    if (!until) return
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)))
    tick()
    const timer = window.setInterval(tick, 500)
    return () => clearInterval(timer)
  }, [until])

  async function send(email: string, password: string) {
    const { expiresIn } = await client.request<Schema['RecoveryEmailSent']>(path, {
      method: 'POST',
      body: { email, password },
    })
    fields.clear()
    setCode('')
    setSent({ email, password, until: Date.now() + expiresIn * 1000 })
  }
  if (!sent)
    return (
      <form
        key="address"
        className="mx-form"
        noValidate
        onSubmit={submitted((values) => {
          const email = String(values.get('recoveryEmail') ?? '').trim()
          const password = String(values.get('current') ?? '')
          const ready = fields.check({
            email: !email && '개인 이메일을 입력해 주세요.',
            current: !password && '현재 비밀번호를 입력해 주세요.',
          })
          if (!ready) return
          void run(() =>
            fields.guard(() => send(email, password), {
              INVALID_CREDENTIALS: ['current', '현재 비밀번호가 맞지 않아요. 다시 입력해 주세요.'],
              INVALID_INPUT: ['email', '이메일 주소 형식으로 입력해 주세요. 예) name@example.com'],
              COMPANY_EMAIL: ['email', '회사 이메일은 로그인해야 볼 수 있어요. 개인 이메일을 입력해 주세요.'],
              SAME_EMAIL: ['email', '이미 등록된 이메일이에요.'],
            }),
          )
        })}
      >
        <input type="hidden" name="username" autoComplete="username" value={account} />
        <label>
          개인 이메일
          <Input
            type="email"
            name="recoveryEmail"
            autoComplete="email"
            {...fields.field('email', emailAddress)}
          />
          {fields.message('email')}
        </label>
        <PasswordInput
          name="current"
          label="현재 비밀번호"
          autoComplete="current-password"
          state={fields.field('current')}
          error={fields.message('current')}
        />
        {alertFor(error)}
        <div className="mx-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            취소
          </Button>
          <Button type="submit" loading={busy}>
            확인 메일 전송
          </Button>
        </div>
      </form>
    )
  return (
    <form
      key="code"
      className="mx-form"
      noValidate
      onSubmit={submitted(() => {
        const digits = digitsOf(code)
        if (!fields.check({ code: digits.length < 6 && '6자리 숫자를 모두 입력해 주세요.' })) return
        void run(async () => {
          await fields.guard(
            () => client.request<void>(path + '/confirm', { method: 'POST', body: { code: digits } }),
            {
              INVALID_CODE: ['code', '숫자가 맞지 않아요. 다시 확인해 주세요.'],
              CODE_EXPIRED: ['code', '입력 시간이 지났어요. ‘다시 전송’을 눌러 새 숫자를 받아 주세요.'],
              CODE_LIMIT: ['code', '여러 번 틀렸어요. ‘다시 전송’을 눌러 새 숫자를 받아 주세요.'],
            },
          )
          onSaved()
        })
      })}
    >
      <Notice icon={Mail}>{sent.email}</Notice>
      <label>
        메일로 받은 6자리 숫자
        <Input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={({ target }) => {
            const digits = digitsOf(target.value)
            // Spaced as in the mail. Left alone while editing in the middle, where it would move the cursor.
            const typing = target.selectionStart === target.value.length
            setCode(typing && digits.length > 3 ? digits.slice(0, 3) + ' ' + digits.slice(3) : digits)
          }}
          // biome-ignore lint/a11y/noAutofocus: the only field of a step the person just asked for
          autoFocus
          {...fields.field('code')}
        />
        {fields.message('code')}
      </label>
      <div className="mx-code-time">
        <span>{left ? `${Math.floor(left / 60)}분 ${left % 60}초 남음` : '만료됨'}</span>
        <Button
          type="button"
          variant="ghost"
          className="mx-second-link"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await send(sent.email, sent.password)
              toast.success('확인 메일을 다시 보냈어요.')
            })
          }
        >
          다시 전송
        </Button>
      </div>
      {alertFor(error)}
      <div className="mx-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          취소
        </Button>
        <Button type="submit" loading={busy}>
          등록
        </Button>
      </div>
    </form>
  )
}
