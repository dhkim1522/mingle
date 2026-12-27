import type { Schema } from '@mingle/contracts'
import { Button, Input, toast } from '@mingle/ui'
import { ArrowLeft, Copy, Download, KeyRound, Smartphone } from 'lucide-react'
import { useMemo, useState } from 'react'
import { renderSVG } from 'uqr'
import { ApiError } from './api'
import { alertFor, CopyButton, Gate, read, submitted, useAction } from './controls'
import { saveFile } from './device'
import { type FieldControl, useFieldErrors } from './field-errors'

export type SecondStep = Schema['LoginStep'] & { step: 'otp' | 'enroll' | 'codes' }
export type SecondAnswer = Pick<Schema['Credentials'], 'otp' | 'recoveryCode' | 'ticket'>

type Props = {
  step: SecondStep
  /** Sends the password again with the answer. The next step arrives as a new `step`. */
  answer: (value: SecondAnswer) => Promise<void>
  back: (message?: string) => void
}

function Qr({ text }: { text: string }) {
  // Dark squares on a light background in every theme, which is what cameras expect.
  const src = useMemo(
    () => 'data:image/svg+xml,' + encodeURIComponent(renderSVG(text, { ecc: 'M', border: 4 })),
    [text],
  )
  return <img className="mx-qr" src={src} alt="인증 앱 등록 QR 코드" width={172} height={172} />
}

/** Six boxes drawn over one real field, so pasting and the phone's own number suggestions keep working. */
function Digits({
  value,
  onChange,
  label,
  ...field
}: {
  value: string
  onChange: (value: string) => void
  label: string
} & FieldControl) {
  return (
    <span className="mx-digits">
      <Input
        {...field}
        name="otp"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
        aria-label={label}
        inputMode="numeric"
        autoComplete="one-time-code"
        // biome-ignore lint/a11y/noAutofocus: the only field of a step the person just asked for
        autoFocus
      />
      {Array.from({ length: 6 }, (_, at) => (
        <span key={at} aria-hidden data-now={at === Math.min(value.length, 5) || undefined}>
          {value[at]}
        </span>
      ))}
    </span>
  )
}

export function OperatorOtp({ step, answer, back }: Props) {
  const [lost, setLost] = useState(false)
  const [typed, setTyped] = useState(false)
  const [otp, setOtp] = useState('')
  const fields = useFieldErrors<'otp' | 'recoveryCode'>('mx-second')
  const { busy, error, run } = useAction()
  const send = (value: SecondAnswer, refused: () => void) =>
    run(async () => {
      try {
        await answer(value)
        setLost(false)
        setOtp('')
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        if (e.code === 'INVALID_CODE') return refused()
        if (e.code === 'OTP_EXPIRED') return back('등록 시간이 지났어요. 다시 로그인해 주세요.')
        if (e.code === 'INVALID_CREDENTIALS') return back('다시 로그인해 주세요.')
        throw e
      }
    })
  const home = (
    <Button variant="ghost" className="mx-account-path mx-second-link" disabled={busy} onClick={() => back()}>
      <ArrowLeft size={16} />
      로그인으로 돌아가기
    </Button>
  )

  if (step.step === 'codes') {
    const codes = step.recoveryCodes ?? []
    const text = codes.join('\n')
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(text)
        toast.success('복구 코드를 복사했어요')
      } catch {
        toast.error('복구 코드를 선택해 직접 복사해 주세요.')
      }
    }
    return (
      <Gate title="복구 코드 저장" icon={KeyRound} tone="accent">
        <div className="mx-form">
          <p className="mx-gate-copy">기기를 잃어버렸을 때 한 번씩 쓸 수 있어요.</p>
          <ul className="mx-codes">
            {codes.map((value) => (
              <li key={value}>{value}</li>
            ))}
          </ul>
          <div className="mx-code-actions">
            <Button
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  await saveFile(new Blob([text + '\n'], { type: 'text/plain' }), '밍글 복구 코드.txt')
                })
              }
            >
              <Download size={16} />
              내려받기
            </Button>
            <Button variant="secondary" onClick={() => void copy()}>
              <Copy size={16} />
              복사
            </Button>
          </div>
          {alertFor(error)}
          <Button size="lg" loading={busy} onClick={() => void send({ ticket: step.ticket }, () => back())}>
            저장했어요
          </Button>
        </div>
      </Gate>
    )
  }

  if (lost)
    return (
      <Gate title="복구 코드 입력" icon={KeyRound} tone="accent">
        <form
          className="mx-form"
          noValidate
          onSubmit={submitted((values) => {
            const recoveryCode = read(values, 'recoveryCode')
            const short = recoveryCode.replace(/[^A-Za-z2-7]/g, '').length !== 8
            if (
              fields.check({
                recoveryCode:
                  (!recoveryCode && '복구 코드를 입력해 주세요.') ||
                  (short && '저장해 둔 복구 코드 8자리를 입력해 주세요.'),
              })
            )
              void send({ recoveryCode }, () =>
                fields.show('recoveryCode', '복구 코드가 맞지 않아요. 이미 쓴 코드는 다시 쓸 수 없어요.'),
              )
          })}
        >
          <label>
            복구 코드
            <Input
              name="recoveryCode"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={20}
              autoFocus
              {...fields.field('recoveryCode')}
            />
            {fields.message('recoveryCode')}
          </label>
          {alertFor(error)}
          <Button type="submit" size="lg" loading={busy}>
            확인하고 다시 등록
          </Button>
          <p className="mx-gate-copy">복구 코드도 없으면 다른 플랫폼 운영자에게 초기화를 요청해 주세요.</p>
        </form>
        {home}
      </Gate>
    )

  const enroll = step.step === 'enroll'
  const submit = submitted(() => {
    if (!fields.check({ otp: otp.length < 6 && '6자리 숫자를 모두 입력해 주세요.' })) return
    void send(enroll ? { otp, ticket: step.ticket } : { otp }, () => {
      setOtp('')
      fields.show('otp', '숫자가 맞지 않아요. 인증 앱에 새로 나온 숫자를 입력해 주세요.')
    })
  })
  const label = '인증 앱의 6자리 숫자'
  return (
    <Gate title={enroll ? '인증 앱 등록' : '인증 번호 입력'} icon={Smartphone} tone="accent">
      <form className="mx-form" noValidate onSubmit={submit}>
        {enroll ? (
          <>
            <p className="mx-gate-copy">인증 앱으로 스캔한 뒤 6자리 숫자를 입력해 주세요.</p>
            {typed ? (
              <div className="mx-setup-key">
                <code>{step.secret?.match(/.{1,4}/g)?.join(' ')}</code>
                <CopyButton label="설정 키" object="설정 키를" value={step.secret ?? ''} />
              </div>
            ) : (
              <Qr text={step.uri ?? ''} />
            )}
          </>
        ) : (
          <strong className="mx-digits-label" aria-hidden>
            {label}
          </strong>
        )}
        <div>
          <Digits label={label} value={otp} onChange={setOtp} {...fields.field('otp')} />
          {fields.message('otp')}
        </div>
        {alertFor(error)}
        <Button type="submit" size="lg" loading={busy}>
          {enroll ? '등록' : '확인'}
        </Button>
      </form>
      <Button
        variant="ghost"
        className="mx-account-path mx-second-link"
        disabled={busy}
        onClick={() => (enroll ? setTyped(!typed) : setLost(true))}
      >
        {enroll ? (typed ? 'QR 코드로 등록' : '설정 키 직접 입력') : '기기 분실'}
      </Button>
    </Gate>
  )
}
