import type { Schema } from '@mingle/contracts'
import { Badge, Button, Checkbox, Input, Notice, Select } from '@mingle/ui'
import { useState } from 'react'
import { Globe2, KeyRound, ShieldCheck, PauseCircle, UserMinus } from 'lucide-react'
import { alertFor, read, submitted, useAction } from './controls'
import type { Client } from './api'

export function activeDomain(overview: Schema['AdminOverview']) {
  return overview.domainVerified && overview.customDomain ? overview.customDomain : overview.domain
}

export function CompanyDomain({
  overview,
  owner,
  client,
  reload,
}: {
  overview: Schema['AdminOverview']
  owner: boolean
  client: Client
  reload: () => void
}) {
  const { domain, customDomain, domainVerified, txtValue } = overview
  const { run, busy, error } = useAction()
  const save = (value?: string) =>
    void run(async () => {
      await client.request(value ? '/admin/domain' : '/admin/domain/verify', {
        method: 'POST',
        body: value ? { domain: value } : undefined,
      })
      reload()
    })
  return (
    <>
      <div className="mx-row">
        <div>
          <h2>회사 도메인</h2>
          <p className="mx-muted">회사가 발급한 로그인 아이디에 사용해요. 업무 이메일은 별도로 설정해요.</p>
        </div>
        <span className="mx-glyph">
          <Globe2 size={20} />
        </span>
      </div>
      <dl className="mx-facts">
        <div>
          <dt>기본 도메인</dt>
          <dd>{domain}</dd>
        </div>
        <div>
          <dt>신규 발급</dt>
          <dd>@{activeDomain(overview)}</dd>
        </div>
        {customDomain && (
          <div>
            <dt>회사 도메인</dt>
            <dd>
              {customDomain}{' '}
              <Badge tone={domainVerified ? 'success' : 'warning'}>
                {domainVerified ? '인증 완료' : '인증 대기'}
              </Badge>
            </dd>
          </div>
        )}
      </dl>
      {!owner ? (
        <Notice>도메인 등록과 인증은 최고관리자만 할 수 있어요.</Notice>
      ) : domainVerified ? (
        <Notice tone="success">인증된 도메인을 새 계정에 적용해요. 기존 아이디는 그대로 유지돼요.</Notice>
      ) : (
        <>
          {customDomain && txtValue && (
            <div className="mx-form">
              <h3>소유권 확인</h3>
              <p>도메인 등록 업체의 DNS 설정에 다음 TXT 레코드를 추가한 뒤 인증을 확인하세요.</p>
              <dl className="mx-facts">
                <div>
                  <dt>이름</dt>
                  <dd>_mingle.{customDomain}</dd>
                </div>
                <div>
                  <dt>값</dt>
                  <dd>{txtValue}</dd>
                </div>
              </dl>
              <div>
                <Button loading={busy} onClick={() => save()}>
                  인증 확인
                </Button>
              </div>
            </div>
          )}
          {alertFor(error)}
          <form
            className="mx-form mx-stack"
            onSubmit={submitted((data) => save(read(data, 'domain').toLowerCase()))}
          >
            <label htmlFor="mx-domain">
              {customDomain ? '인증할 도메인 변경' : '회사 보유 도메인'}
              <Input
                id="mx-domain"
                name="domain"
                required
                pattern=".*\S.*"
                maxLength={190}
                autoComplete="off"
                placeholder="example.org"
                spellCheck={false}
                autoCapitalize="none"
              />
            </label>
            <p className="mx-muted">
              소유권을 확인하기 전까지 기본 도메인을 사용해요.{' '}
              {customDomain ? '변경하면 이전 인증 값은 사용할 수 없어요.' : ''}
            </p>
            <div>
              <Button type="submit" variant={customDomain ? 'secondary' : 'primary'} disabled={busy}>
                인증 값 받기
              </Button>
            </div>
          </form>
        </>
      )}
    </>
  )
}

type Member = Schema['AdminMember']
type ChangeProps = {
  client: Client
  member: Member
  members: Member[]
  owner: boolean
  save: (job: () => Promise<unknown>, message: string) => void
  busy: boolean
  error: string
  onAccessChange: () => void
}
type Action = 'reissue' | 'suspend' | 'transfer' | 'depart'
const labels = {
  reissue: '임시 비밀번호 재발급',
  suspend: '정지',
  transfer: '최고관리자 이관',
  depart: '퇴사 처리',
}
export function AccountChange({
  client,
  member,
  members,
  owner,
  save,
  error,
  busy,
  onAccessChange,
}: ChangeProps) {
  const [action, choose] = useState<Action>()
  const active = member.status === 'active'
  const transfer = owner && member.roles.admin && active
  const sameTeam = (m: Member) => m.teamIds.some((id) => member.teamIds.includes(id))
  const handover = members
    .filter((m) => m.id !== member.id && !m.firstLogin && m.status === 'active')
    .sort((a, b) => Number(sameTeam(b)) - Number(sameTeam(a)))
  const desc = (
    <div className="mx-stack">
      <div className="mx-row">
        <strong>{member.displayName}</strong>
        <Badge tone={active ? 'accent' : 'warning'}>
          {!active ? '정지' : member.firstLogin ? '첫 로그인 대기' : '사용 중'}
        </Badge>
      </div>
      <span>{member.email}</span>
      <small className="mx-muted">{member.mfaEnabled ? '인증 앱 연결 완료' : '인증 앱 미연결'}</small>
    </div>
  )
  if (!action)
    return (
      <div className="mx-form">
        {desc}
        {active && (
          <>
            <Button variant="secondary" onClick={() => choose('reissue')}>
              <KeyRound size={17} />
              {labels.reissue}
            </Button>
            {transfer && (
              <>
                <Button
                  variant="secondary"
                  onClick={() => choose('transfer')}
                  disabled={!member.mfaEnabled || member.firstLogin}
                >
                  <ShieldCheck size={17} />
                  {labels.transfer}
                </Button>
                {(!member.mfaEnabled || member.firstLogin) && (
                  <small className="mx-muted">
                    후임 관리자가 첫 로그인과 2단계 인증을 완료해야 이관할 수 있어요.
                  </small>
                )}
              </>
            )}
            <Button variant="secondary" onClick={() => choose('suspend')}>
              <PauseCircle size={17} />
              {labels.suspend}
            </Button>
          </>
        )}
        <Button variant="danger" onClick={() => choose('depart')}>
          <UserMinus size={17} />
          {labels.depart}
        </Button>
      </div>
    )
  const submit = submitted((data) => {
    const path = '/admin/members/' + member.id
    const etag = member.etag
    const password = String(data.get('password') ?? '')
    if (action === 'reissue') {
      save(
        () =>
          client.request(path + '/temporary-password', {
            method: 'POST',
            etag,
            body: { password, resetMfa: data.has('resetMfa') },
          }),
        '임시 비밀번호를 재발급했어요.',
      )
    } else if (action === 'transfer') {
      save(async () => {
        await client.request(path + '/transfer', { method: 'POST', etag, body: { password } })
        onAccessChange()
      }, '최고관리자 권한을 이관했어요.')
    } else {
      const body: Schema['MemberPatch'] =
        action === 'suspend'
          ? { status: 'suspended' }
          : { status: 'departed', handoverId: read(data, 'handoverId') || undefined }
      save(
        () => client.request(path, { method: 'PATCH', etag, body }),
        action === 'suspend' ? '계정을 정지했어요.' : '퇴사 처리를 완료했어요.',
      )
    }
  })
  return (
    <form className="mx-form" onSubmit={submit}>
      {desc}
      {action === 'suspend' && (
        <Notice tone="warning">
          모든 기기에서 로그아웃하고 권한을 회수해요. 복직할 때 소속과 권한을 다시 지정해야 해요.
        </Notice>
      )}
      {action === 'depart' && (
        <>
          <Notice tone="warning">
            모든 기기에서 로그아웃하고 계정을 영구 비활성화해요. 이전 작성자 정보와 결재 이력은 유지돼요.
            퇴사는 되돌릴 수 없어요.
          </Notice>
          <label htmlFor="mx-handover">
            미완료 업무 인계 대상
            <Select id="mx-handover" name="handoverId">
              <option value="">인계할 업무 없음</option>
              {handover.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} · {m.email}
                  {sameTeam(m) ? ' · 같은 팀' : ''}
                </option>
              ))}
            </Select>
          </label>
          <p className="mx-muted">남은 업무가 있다면 모든 업무를 맡을 수 있는 팀 구성원을 지정하세요.</p>
        </>
      )}
      {action === 'transfer' && (
        <Notice tone="warning">
          이 구성원에게 회사 관리의 최종 권한을 넘깁니다. 두 관리자 모두 다시 로그인해야 해요.
        </Notice>
      )}
      {action === 'reissue' && (
        <>
          <Notice tone="warning">
            이전 비밀번호가 무효화되고 모든 기기에서 로그아웃돼요. 본인을 확인한 후에만 재발급하세요.
          </Notice>
          {owner && member.mfaEnabled && <Checkbox name="resetMfa" label="기존 인증 앱 연결도 해제" />}
        </>
      )}
      {(action === 'transfer' || action === 'reissue') && (
        <label htmlFor="mx-password">
          내 비밀번호 확인
          <Input id="mx-password" name="password" type="password" autoComplete="current-password" required />
        </label>
      )}
      {alertFor(error)}
      <Button type="submit" loading={busy} variant={action === 'reissue' ? 'primary' : 'danger'}>
        {action === 'suspend' ? '계정 정지' : labels[action]}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => choose(undefined)}>
        돌아가기
      </Button>
    </form>
  )
}
