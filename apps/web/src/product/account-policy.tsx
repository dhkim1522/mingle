import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconTile, Input, Modal, Notice, toast } from '@mingle/ui'
import {
  ChevronRight,
  ImageIcon,
  KeyRound,
  Network,
  PauseCircle,
  ShieldCheck,
  UserMinus,
  UserRound,
} from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import { MemberAvatar } from './photos'
import type { Client } from './api'
import { useAsking } from './company-logo'
import { alertFor, CopyButton, read, submitted, useAction } from './controls'
import { useFieldErrors } from './field-errors'
import { cleanDomain } from './field-rules'
import { asPerson, PeopleField } from './people-picker'

export function activeDomain(overview: Schema['AdminOverview']) {
  return overview.domainVerified && overview.customDomain ? overview.customDomain : overview.domain
}

/** The domain line of the company facts. Only the owner connects one, in a dialog that waits for DNS. */
export function DomainRow({
  overview,
  owner,
  client,
  reload,
  onAsking,
}: {
  overview: Schema['AdminOverview']
  owner: boolean
  client: Client
  reload: () => void
  onAsking: (open: boolean) => void
}) {
  const [connecting, connect] = useState(false)
  const { domain, customDomain, domainVerified } = overview
  useAsking(connecting, onAsking)
  return (
    <div>
      <dt>도메인</dt>
      <dd>
        {domainVerified && customDomain ? (
          <>
            {customDomain} <Badge tone="success">인증 완료</Badge>
          </>
        ) : (
          <>
            {domain}
            {customDomain && (
              <small>
                {customDomain} <Badge tone="warning">인증 대기</Badge>
              </small>
            )}
          </>
        )}
      </dd>
      {owner && !domainVerified && (
        <dd className="ma-row-actions">
          <Button variant="ghost" onClick={() => connect(true)}>
            {customDomain ? '이어서 연결' : '도메인 연결'}
          </Button>
          {connecting && (
            <DomainDialog overview={overview} client={client} reload={reload} close={() => connect(false)} />
          )}
        </dd>
      )}
    </div>
  )
}

function DomainDialog({
  overview,
  client,
  reload,
  close,
}: {
  overview: Schema['AdminOverview']
  client: Client
  reload: () => void
  close: () => void
}) {
  const { run, busy, error, setError } = useAction()
  const fields = useFieldErrors<'domain'>('ma-domain')
  // The answer to a request shows its record at once. The page behind reloads when the dialog closes.
  const [answer, setAnswer] = useState(overview)
  const [changing, change] = useState(false)
  const { customDomain, txtValue } = answer
  const waiting = !changing && customDomain && txtValue
  const request = (domain: string) =>
    void run(async () => {
      const next = await fields.guard(
        () => client.request<Schema['AdminOverview']>('/admin/domain', { method: 'POST', body: { domain } }),
        { INVALID_DOMAIN: ['domain', '회사 보유 도메인만 입력해 주세요. 예) example.org'] },
      )
      setAnswer(next)
      change(false)
    })
  const leave = () => {
    close()
    if (answer !== overview) reload()
  }
  const verify = () =>
    void run(async () => {
      await client.request('/admin/domain/verify', { method: 'POST' })
      close()
      toast.success('회사 설정을 변경했어요.')
      reload()
    })
  return (
    <Modal
      open
      title={waiting ? customDomain + ' 연결' : '회사 도메인 연결'}
      onOpenChange={(open) => {
        if (!open && !busy) leave()
      }}
    >
      {waiting ? (
        <div className="mx-form">
          <p>도메인 등록 업체의 DNS 설정에 아래 TXT 레코드를 추가해 주세요.</p>
          <dl className="ma-record">
            {[
              { label: '이름', value: '_mingle.' + customDomain },
              { label: '값', value: txtValue },
            ].map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
                <dd>
                  <CopyButton label={label} object={label + '을'} value={value} />
                </dd>
              </div>
            ))}
          </dl>
          {alertFor(error)}
          <div className="mx-actions">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setError('')
                change(true)
              }}
            >
              도메인 변경
            </Button>
            <Button loading={busy} onClick={verify}>
              인증 확인
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="mx-form"
          noValidate
          onSubmit={submitted((data) => {
            const value = cleanDomain(read(data, 'domain'))
            if (fields.check({ domain: !value && '도메인을 입력해 주세요.' })) request(value)
          })}
        >
          <label htmlFor="mx-domain">
            회사 보유 도메인
            <Input
              id="mx-domain"
              name="domain"
              autoComplete="off"
              placeholder="example.org"
              spellCheck={false}
              autoCapitalize="none"
              onBlur={(e) => {
                e.currentTarget.value = cleanDomain(e.currentTarget.value)
              }}
              {...fields.field('domain', { limit: 190 })}
            />
            {fields.message('domain')}
          </label>
          <p className="mx-muted">
            {changing ? '변경하면 이전 인증 값은 만료돼요.' : '인증한 도메인은 새 계정에만 적용돼요.'}
          </p>
          {alertFor(error)}
          <div className="mx-actions">
            <Button variant="secondary" disabled={busy} onClick={leave}>
              취소
            </Button>
            <Button type="submit" loading={busy}>
              인증 값 받기
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

type Member = Schema['AdminMember']
export function MemberProfile({ member, teams }: { member: Member; teams: Schema['Team'][] }) {
  const names = member.teamIds
    .map((id) => teams.find((t) => t.id === id)?.name)
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="ma-profile">
      {member.photoId ? (
        <MemberAvatar memberId={member.id} name={member.displayName} size={54} />
      ) : (
        <span className="ma-person">
          <UserRound size={27} />
        </span>
      )}
      <div className="mx-grow">
        <div className="mx-inline">
          <strong>{member.displayName}</strong>
          <Badge tone={member.status === 'active' && !member.firstLogin ? 'success' : 'warning'}>
            {member.status === 'departed'
              ? '퇴사'
              : member.status === 'suspended'
                ? '이용 정지'
                : member.temporaryExpired
                  ? '재발급 필요'
                  : member.firstLogin
                    ? '첫 로그인 대기'
                    : '사용 중'}
          </Badge>
        </div>
        <span>
          {names || '소속 조직 없음'}
          {member.contact?.title ? ' · ' + member.contact.title : ''}
        </span>
        <small>{member.email}</small>
      </div>
    </div>
  )
}

type ChangeProps = {
  teams: Schema['Team'][]
  cancel: () => void
  client: Client
  member: Member
  members: Member[]
  me: string
  owner: boolean
  save: <T>(job: () => Promise<T>, message: string | ((result: T) => string)) => void
  editRoles: () => void
  busy: boolean
  error: string
  onAccessChange: () => void
}
type Action = 'photo' | 'reissue' | 'suspend' | 'transfer' | 'depart'
// Rejections caused by one field. Only the signed-in admin's own password is asked here, so naming it reveals nothing.
const accessCodes = {
  INVALID_CREDENTIALS: ['password', '비밀번호가 맞지 않아요. 다시 입력해 주세요.'],
  HANDOVER_REQUIRED: ['handoverId', '미완료 업무가 있어요. 인계할 구성원을 선택해 주세요.'],
  INVALID_HANDOVER: ['handoverId', '모든 미완료 업무를 맡을 수 있는 같은 팀 구성원을 선택해 주세요.'],
} as const
const labels = {
  photo: '프로필 사진 삭제',
  reissue: '임시 비밀번호 재발급',
  suspend: '정지',
  transfer: '최고관리자 이관',
  depart: '퇴사 처리',
}
function Shortcut({
  icon,
  tone,
  title,
  note,
  disabled,
  onClick,
}: Pick<ComponentProps<typeof IconTile>, 'icon' | 'tone'> & {
  title: string
  note?: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}>
      <IconTile icon={icon} size="section" tone={tone} />
      <span className="mx-grow">
        <strong>{title}</strong>
        {note && <small>{note}</small>}
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
export function AccountChange({
  cancel,
  teams,
  client,
  member,
  members,
  owner,
  save,
  error,
  busy,
  me,
  onAccessChange,
  editRoles,
}: ChangeProps) {
  const [action, setAction] = useState<Action>()
  const [handoverId, handTo] = useState('')
  const fields = useFieldErrors<'password' | 'handoverId'>('ma-access')
  const choose = (next?: Action) => {
    fields.clear()
    handTo('')
    setAction(next)
  }
  const reissue = member.emailDelivery ? '비밀번호 설정 링크 재발송' : labels.reissue
  const active = member.status === 'active'
  const self = member.id === me
  const roles =
    member.teamIds
      .map((id) => {
        const name = teams.find((t) => t.id === id)?.name
        return name && name + (member.roles.leadTeamIds.includes(id) ? ' 조직장' : '')
      })
      .filter(Boolean)
      .join(' · ') || '소속 조직 없음'
  const transfer = owner && member.roles.admin && active
  const handover = members.filter((m) => m.id !== member.id && !m.firstLogin && m.status === 'active')
  const desc = <MemberProfile member={member} teams={teams} />
  if (!action)
    return (
      <div className="mx-form">
        {desc}
        <div className="ma-shortcuts">
          <Shortcut
            icon={Network}
            tone="mint"
            title={!active ? '재활성화' : self && !owner ? '내 정보' : '소속·역할'}
            note={roles}
            onClick={editRoles}
          />
          {/* Nobody suspends or departs their own account, and the owner's is handed over instead. */}
          {!self && !member.owner && (
            <>
              {member.photoId && (
                <Shortcut icon={ImageIcon} tone="blue" title={labels.photo} onClick={() => choose('photo')} />
              )}
              {active && (
                <>
                  <Shortcut
                    icon={KeyRound}
                    title={reissue}
                    note={
                      member.emailDelivery
                        ? '기존 비밀번호와 로그인 세션이 만료돼요.'
                        : '로그인 정보를 다시 발급해요.'
                    }
                    onClick={() => choose('reissue')}
                  />
                  {transfer && (
                    <Shortcut
                      icon={ShieldCheck}
                      tone="blue"
                      title={labels.transfer}
                      note={
                        member.firstLogin
                          ? '후임 관리자가 첫 로그인을 마쳐야 이관할 수 있어요.'
                          : '회사 관리의 최종 권한을 넘겨요.'
                      }
                      disabled={member.firstLogin}
                      onClick={() => choose('transfer')}
                    />
                  )}
                  <Shortcut
                    icon={PauseCircle}
                    tone="peach"
                    title="계정 정지"
                    note="모든 기기에서 접속을 중단해요."
                    onClick={() => choose('suspend')}
                  />
                </>
              )}
              <Shortcut
                icon={UserMinus}
                tone="rose"
                title={labels.depart}
                note="계정을 영구 비활성화해요."
                onClick={() => choose('depart')}
              />
            </>
          )}
        </div>
        <div className="mx-actions">
          <Button variant="secondary" onClick={cancel}>
            닫기
          </Button>
        </div>
      </div>
    )
  const submit = submitted((data) => {
    const path = '/admin/members/' + member.id
    const etag = member.etag
    const password = String(data.get('password') ?? '')
    const reauth = action === 'transfer' || action === 'reissue'
    if (!fields.check({ password: reauth && !password && '내 비밀번호를 입력해 주세요.' })) return
    const guarded =
      <T,>(job: () => Promise<T>) =>
      () =>
        fields.guard(job, accessCodes)
    if (action === 'photo') {
      save(() => client.request(path + '/photo', { method: 'DELETE' }), '프로필 사진을 삭제했어요.')
    } else if (action === 'reissue') {
      save(
        guarded(() =>
          client.request<Schema['IssuedBatch']>(path + '/temporary-password', {
            method: 'POST',
            etag,
            body: { password },
          }),
        ),
        // The member may have registered an address since this window opened, so the reply decides.
        ({ accounts }) =>
          accounts[0]?.maskedEmail ? '비밀번호 설정 링크를 다시 보냈어요.' : '임시 비밀번호를 재발급했어요.',
      )
    } else if (action === 'transfer') {
      save(
        guarded(async () => {
          await client.request(path + '/transfer', { method: 'POST', etag, body: { password } })
          onAccessChange()
        }),
        '최고관리자 권한을 이관했어요.',
      )
    } else {
      const body: Schema['MemberPatch'] =
        action === 'suspend'
          ? { status: 'suspended' }
          : { status: 'departed', handoverId: handoverId || undefined }
      save(
        guarded(() => client.request(path, { method: 'PATCH', etag, body })),
        action === 'suspend' ? '계정을 정지했어요.' : '퇴사 처리를 완료했어요.',
      )
    }
  })
  return (
    <form className="mx-form" noValidate onSubmit={submit}>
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
          <div>
            <PeopleField
              label="미완료 업무 인계 대상"
              name="미완료 업무 인계 대상"
              none="인계할 업무 없음"
              directory={{
                people: members.map(asPerson),
                names: members,
                teams,
                session: { membership: { membershipId: me } },
              }}
              candidates={handover.map(asPerson)}
              near={member.id}
              value={handoverId ? [handoverId] : []}
              onChange={([id = '']) => {
                fields.clear('handoverId')
                handTo(id)
              }}
              mark={fields.field('handoverId')}
            />
            {fields.message('handoverId')}
          </div>
          <p className="mx-muted">모든 미완료 업무를 맡을 수 있는 팀원에게만 인계할 수 있어요.</p>
        </>
      )}
      {action === 'transfer' && (
        <Notice tone="warning">
          이 구성원에게 회사 관리의 최종 권한을 넘겨요. 두 관리자 모두 다시 로그인해야 해요.
        </Notice>
      )}
      {action === 'reissue' && (
        <Notice tone="warning">
          이전 비밀번호가 무효화되고 모든 기기에서 로그아웃돼요. 본인을 확인한 후에만 재발급해 주세요.
        </Notice>
      )}
      {(action === 'transfer' || action === 'reissue') && (
        <label htmlFor="mx-password">
          내 비밀번호 확인
          <Input
            id="mx-password"
            name="password"
            type="password"
            autoComplete="current-password"
            {...fields.field('password')}
          />
          {fields.message('password')}
        </label>
      )}
      {alertFor(error)}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={() => choose(undefined)}>
          돌아가기
        </Button>
        <Button type="submit" loading={busy} variant={action === 'reissue' ? 'primary' : 'danger'}>
          {action === 'suspend' ? '계정 정지' : action === 'reissue' ? reissue : labels[action]}
        </Button>
      </div>
    </form>
  )
}
