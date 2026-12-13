import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Button, Input, Notice } from '@mingle/ui'
import { ArrowLeft, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import type { Schema } from '@mingle/contracts'
import { ApiError, type Client } from './api'
import { Gate, alertFor, read, submitted, useAction } from './controls'

const titles = {
  login: '밍글 로그인',
  change: '새 비밀번호 설정',
  enroll: '인증 앱 연결',
  verify: '2단계 인증',
}
type CredentialsProps = {
  client: Client
  owner?: boolean
  message?: string
  onSuccess: () => void
}
type Challenge = Schema['LoginStep'] & { credentials: Schema['Credentials'] }
export function Credentials({ client, owner, message, onSuccess }: CredentialsProps) {
  const [challenge, setChallenge] = useState<Challenge>()
  const [visible, show] = useState(false)
  const panel = challenge?.step ?? 'login'
  const pilot = location.hostname.endsWith('.onrender.com')
  const { busy, error, setError, run } = useAction()
  const change = panel === 'change'
  const login = panel === 'login'
  const submit = submitted(
    (values) =>
      void run(async () => {
        const credentials: Schema['Credentials'] = challenge?.credentials ?? {
          email: read(values, 'email'),
          password: String(values.get('password') ?? ''),
        }
        const newPassword = change ? String(values.get('newPassword') ?? '') : credentials.newPassword
        if (change && newPassword !== values.get('confirm')) {
          setError('두 비밀번호가 일치하지 않아요.')
          return
        }
        if (change && newPassword === credentials.password) {
          setError('임시 비밀번호와 다른 비밀번호를 설정해 주세요.')
          return
        }
        const body = { ...credentials, newPassword }
        try {
          const result = await client.request<
            Schema['Account'] | Schema['OwnerSession'] | Schema['LoginStep']
          >(owner ? '/platform/sessions' : '/auth/login', {
            method: 'POST',
            body: { ...body, otp: read(values, 'otp') || undefined },
          })
          if ('step' in result) {
            show(false)
            setChallenge({ ...result, credentials: body })
            return
          }
          setChallenge(undefined)
          onSuccess()
        } catch (e) {
          if (e instanceof ApiError && ['TEMP_EXPIRED', 'INVALID_CREDENTIALS'].includes(e.code)) {
            setChallenge(undefined)
            show(false)
          }
          if (e instanceof ApiError && e.code === 'UNAUTHENTICATED')
            setError('브라우저의 사이트 쿠키 설정을 확인한 후 다시 로그인해 주세요.')
          else throw e
        }
      }),
  )
  return (
    <Gate title={owner && login ? '플랫폼 운영자 로그인' : titles[panel]} owner={owner}>
      {pilot && login && <p className="mx-pilot">시범 환경 · 가상 계정과 예시 자료만 사용하세요.</p>}
      {message && login && <Notice tone="warning">{message}</Notice>}
      {login ? (
        <p className="mx-auth-copy">
          {owner ? '플랫폼 운영자 전용 계정으로 로그인하세요.' : '회사에서 발급받은 아이디로 로그인하세요.'}
        </p>
      ) : (
        <div className="mx-lead">
          <ShieldCheck size={17} />
          <strong>{challenge?.credentials.email}</strong>
        </div>
      )}
      <form className="mx-form" key={panel} onSubmit={submit}>
        {login && (
          <label htmlFor="mx-email">
            {owner ? '운영자 아이디' : '회사 아이디'}
            <Input
              id="mx-email"
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              placeholder={owner ? '운영자 아이디 입력' : '아이디@회사도메인'}
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
        )}
        {(login || change) && (
          <div>
            <label htmlFor="mx-password">{change ? '새 비밀번호' : '비밀번호'}</label>
            <span className="mx-password">
              <Input
                id="mx-password"
                type={visible ? 'text' : 'password'}
                name={change ? 'newPassword' : 'password'}
                required
                minLength={change ? 15 : 1}
                maxLength={change ? 128 : undefined}
                autoComplete={change ? 'new-password' : 'current-password'}
                aria-describedby={change ? 'mx-rule' : undefined}
              />
              <button
                type="button"
                aria-label={visible ? '비밀번호 숨기기' : '비밀번호 표시'}
                onClick={() => show(!visible)}
              >
                {visible ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </span>
          </div>
        )}
        {change && (
          <>
            <p id="mx-rule" className="mx-muted">
              첫 로그인에는 비밀번호 변경이 필요해요. 15~128자로 입력하세요. 공백과 한글도 사용할 수 있어요.
            </p>
            <label htmlFor="mx-confirm">
              새 비밀번호 확인
              <Input
                id="mx-confirm"
                type="password"
                name="confirm"
                required
                minLength={15}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
          </>
        )}
        {challenge?.step === 'enroll' && challenge.secret && (
          <div className="mx-stack mx-enroll">
            <p>인증 앱에서 계정을 추가하고 아래 QR 코드를 스캔하세요.</p>
            <QRCodeSVG
              value={
                'otpauth://totp/Mingle:' +
                encodeURIComponent(challenge.credentials.email) +
                '?secret=' +
                challenge.secret +
                '&issuer=Mingle&algorithm=SHA1&digits=6&period=30'
              }
              title="인증 앱 등록용 QR 코드"
              marginSize={4}
              size={188}
              level="M"
            />
            <details>
              <summary>설정 키 직접 입력</summary>
              <label htmlFor="mx-secret">
                인증 앱 설정 키 · 시간 기반
                <Input
                  id="mx-secret"
                  name="secret"
                  className="mx-secret"
                  readOnly
                  value={challenge.secret}
                  autoComplete="off"
                  spellCheck={false}
                  onFocus={(e) => e.target.select()}
                />
              </label>
            </details>
            <small className="mx-muted">본인 기기에만 등록하세요. QR 코드와 키는 비공개로 보관하세요.</small>
          </div>
        )}
        {!login && !change && (
          <label htmlFor="mx-otp">
            인증 앱의 6자리 코드
            <Input
              id="mx-otp"
              className="mx-otp"
              required
              name="otp"
              type="text"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="000000"
            />
          </label>
        )}
        {alertFor(error)}
        <Button type="submit" size="lg" loading={busy}>
          {login ? '로그인' : change ? '비밀번호 설정' : '인증하기'}
        </Button>
      </form>
      {login ? (
        <>
          {!owner && (
            <p className="mx-auth-copy">
              아이디나 비밀번호를 잊었다면
              <br />
              회사 관리자에게 재발급을 요청하세요.
            </p>
          )}
          <a className="mx-account-path" href={owner ? '/login' : '/platform'}>
            {owner ? '일반 계정 로그인' : '플랫폼 운영자 로그인'}
          </a>
        </>
      ) : (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            show(false)
            setError('')
            setChallenge(undefined)
          }}
        >
          <ArrowLeft size={16} />
          로그인으로 돌아가기
        </Button>
      )}
    </Gate>
  )
}
