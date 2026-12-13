import { useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { Button, Checkbox, Input, Notice, Select } from '@mingle/ui'
import type { Client } from './api'
import { alertFor, read, SettingsFields, submitted } from './controls'

type Team = Schema['Team']
type Member = Schema['AdminMember']
type Invitation = Schema['Invitation']
export type AdminEdit =
  | { kind: 'create-team'; parentId: string }
  | { kind: 'team'; team: Team }
  | { kind: 'invite'; teamId: string }
  | { kind: 'member'; member: Member }
  | { kind: 'suspend'; member: Member }
  | { kind: 'reissue' | 'revoke'; invitation: Invitation }
  | { kind: 'settings' }

export const editTitles: Record<AdminEdit['kind'], string> = {
  'create-team': '팀 만들기',
  team: '팀 편집',
  invite: '구성원 초대',
  member: '소속·역할 관리',
  suspend: '계정 정지',
  reissue: '초대 재발급',
  revoke: '초대 취소',
  settings: '테마·시간대 변경',
}
type EditorProps = {
  edit: AdminEdit
  client: Client
  teams: Team[]
  members: Member[]
  me: string
  settings: Schema['Settings']
  onSettings: (settings: Schema['Settings']) => void
  save: (job: () => Promise<unknown>, message: string) => void
  busy: boolean
  error: string
  refresh: () => void
}
function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}
function descendants(teams: Team[], id: string) {
  const excluded = new Set([id])
  for (const current of excluded) {
    for (const team of teams) if (team.parentId === current) excluded.add(team.id)
  }
  return excluded
}
function MemberEditor({
  edit,
  me,
  teams,
  members,
  save,
  client,
  submit,
}: EditorProps & { submit: (label: string) => React.ReactNode }) {
  const member = edit.kind === 'member' ? edit.member : undefined
  const self = member?.id === me
  const restoring = member?.status === 'suspended'
  const last =
    member?.roles.admin &&
    members.filter((m) => m.status === 'active' && m.roles.admin).length === 1 &&
    !restoring
  const initial = member && !restoring ? member.roles : undefined
  const [teamIds, setTeams] = useState(
    member?.teamIds ?? (edit.kind === 'invite' && edit.teamId ? [edit.teamId] : []),
  )
  const [leadTeamIds, setLeads] = useState(initial?.leadTeamIds ?? [])
  const [hrTeamIds, setHr] = useState(initial?.hrTeamIds ?? [])
  const [hrAll, setAll] = useState(initial?.hrAll ?? false)
  const [admin, setAdmin] = useState(initial?.admin ?? false)
  const [review, confirm] = useState(false)
  const [card, editCard] = useState(member?.contact ?? {})
  const contact = Object.fromEntries(
    Object.entries(card)
      .filter(([, v]) => v?.trim())
      .map(([k, v]) => [k, v.trim()]),
  )
  const [email, setEmail] = useState(member?.email ?? '')
  const names = (ids: string[]) =>
    teams
      .filter((t) => ids.includes(t.id))
      .map((t) => t.name)
      .join(' · ') || '없음'
  const body = { teamIds, roles: { admin, leadTeamIds, hrAll, hrTeamIds: hrAll ? [] : hrTeamIds } }
  const action = restoring ? '계정 재활성화' : member ? '변경 적용' : '초대 링크 만들기'
  if (review)
    return (
      <div className="mx-form">
        <p>
          <b>{email}</b>에 적용할 소속과 역할을 확인하세요.
        </p>
        <dl className="mx-facts">
          <div>
            <dt>소속 팀</dt>
            <dd>{names(teamIds)}</dd>
          </div>
          <div>
            <dt>팀장</dt>
            <dd>{names(leadTeamIds)}</dd>
          </div>
          <div>
            <dt>인사 담당</dt>
            <dd>{hrAll ? '회사 전체' : names(hrTeamIds)}</dd>
          </div>
          <div>
            <dt>관리자</dt>
            <dd>{admin ? '부여' : '미부여'}</dd>
          </div>
          {member && (
            <div>
              <dt>주소록 공개</dt>
              <dd>{Object.values(contact).join(' · ') || '공개할 정보 없음'}</dd>
            </div>
          )}
        </dl>
        {admin && <Notice tone="warning">관리자는 이 회사의 구성원과 역할, 테마를 변경할 수 있어요.</Notice>}
        <form
          className="mx-form"
          onSubmit={submitted(() =>
            save(
              () =>
                member
                  ? client.request('/admin/members/' + member.id, {
                      method: 'PATCH',
                      etag: member.etag,
                      body: restoring ? { ...body, contact, status: 'active' } : { ...body, contact },
                    })
                  : client.request('/admin/invitations', {
                      method: 'POST',
                      body: { ...body, email: email.trim() },
                    }),
              member
                ? '구성원 정보를 저장했어요.'
                : '초대를 만들었어요. 초대받은 분에게 링크를 전달해 주세요.',
            ),
          )}
        >
          {submit(action)}
          <Button variant="ghost" onClick={() => confirm(false)}>
            다시 선택
          </Button>
        </form>
      </div>
    )
  return (
    <form className="mx-form" onSubmit={submitted(() => confirm(true))}>
      {member ? (
        <>
          <p>
            <strong>{member.displayName}</strong> · {member.email}
          </p>
          <fieldset className="mx-form">
            <legend>주소록에 공개할 업무 정보</legend>
            <small className="mx-muted">
              기입한 항목은 이 회사의 모든 구성원이 볼 수 있어요. 비워 두면 공개하지 않아요.
            </small>
            {(
              [
                ['title', '직책', 60],
                ['workEmail', '업무 이메일', 160],
                ['workPhone', '업무 전화', 40],
              ] as const
            ).map(([key, label, max]) => (
              <label key={key} htmlFor={'mx-' + key}>
                {label}
                <Input
                  id={'mx-' + key}
                  maxLength={max}
                  type={key === 'workEmail' ? 'email' : 'text'}
                  value={card[key] ?? ''}
                  onChange={(e) => editCard({ ...card, [key]: e.target.value })}
                />
              </label>
            ))}
          </fieldset>
        </>
      ) : (
        <label htmlFor="mx-invite">
          초대할 이메일
          <Input
            id="mx-invite"
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            maxLength={254}
          />
        </label>
      )}
      {restoring && (
        <Notice>소속과 권한을 다시 확인하세요. 관리자·인사 권한은 직접 선택해야 부여돼요.</Notice>
      )}
      {teams.length ? (
        <>
          <fieldset className="mx-options">
            <legend>소속 팀</legend>
            {teams.map((t) => (
              <Checkbox
                key={t.id}
                label={t.name}
                checked={teamIds.includes(t.id)}
                onChange={() => {
                  setTeams(toggle(teamIds, t.id))
                  setLeads(leadTeamIds.filter((id) => id !== t.id))
                }}
              />
            ))}
          </fieldset>
          {!!teamIds.length && (
            <fieldset className="mx-options">
              <legend>팀장으로 지정할 팀</legend>
              {teams
                .filter((t) => teamIds.includes(t.id))
                .map((t) => (
                  <Checkbox
                    key={t.id}
                    label={t.name}
                    checked={leadTeamIds.includes(t.id)}
                    onChange={() => setLeads(toggle(leadTeamIds, t.id))}
                  />
                ))}
            </fieldset>
          )}
        </>
      ) : (
        <Notice>등록된 팀이 없어요. 소속 팀은 나중에 지정할 수 있어요.</Notice>
      )}
      <fieldset className="mx-options">
        <legend>회사 관리</legend>
        <Checkbox
          label="고객사 관리자"
          checked={admin}
          onChange={() => setAdmin(!admin)}
          disabled={self || last}
        />
        {last && <span className="mx-muted">마지막 활성 관리자입니다. 다른 관리자를 먼저 지정하세요.</span>}
      </fieldset>
      <fieldset className="mx-options" disabled={self}>
        <legend>인사 담당 범위</legend>
        <Checkbox label="회사 전체" checked={hrAll} onChange={() => setAll(!hrAll)} />
        {!hrAll &&
          teams.map((t) => (
            <Checkbox
              key={t.id}
              label={t.name}
              checked={hrTeamIds.includes(t.id)}
              onChange={() => setHr(toggle(hrTeamIds, t.id))}
            />
          ))}
      </fieldset>
      {self && <p className="mx-muted">본인의 관리·인사 역할은 다른 관리자에게 변경을 요청하세요.</p>}
      <Button type="submit">{member ? '변경 내용 확인' : '초대 내용 확인'}</Button>
    </form>
  )
}

export function Editor(props: EditorProps) {
  const { edit, client, teams, members, settings, onSettings, busy, error, save, refresh } = props
  const [theme, setTheme] = useState(settings.theme)
  const submit = (label: string, destructive = false) => (
    <>
      {alertFor(error)}
      {error && (
        <Button variant="secondary" onClick={refresh}>
          닫고 최신 정보 확인
        </Button>
      )}
      <Button type="submit" variant={destructive ? 'danger' : 'primary'} loading={busy}>
        {label}
      </Button>
    </>
  )
  if (edit.kind === 'member' || edit.kind === 'invite') return <MemberEditor {...props} submit={submit} />
  if (edit.kind === 'team' || edit.kind === 'create-team') {
    const team = edit.kind === 'team' ? edit.team : undefined
    const hidden = team ? descendants(teams, team.id) : new Set<string>()
    return (
      <form
        className="mx-form"
        onSubmit={submitted((values) => {
          const name = read(values, 'name')
          const parentId = read(values, 'parentId')
          save(
            () =>
              team
                ? client.request('/admin/teams/' + team.id, {
                    method: 'PATCH',
                    etag: team.etag,
                    body: { name, parentId: parentId || null },
                  })
                : client.request('/admin/teams', {
                    method: 'POST',
                    body: { name, parentId: parentId || undefined },
                  }),
            '팀 정보를 저장했어요.',
          )
        })}
      >
        <label htmlFor="mx-team">
          팀 이름
          <Input
            id="mx-team"
            name="name"
            required
            maxLength={100}
            pattern=".*\S.*"
            defaultValue={team?.name}
          />
        </label>
        <label htmlFor="mx-parent">
          상위 팀
          <Select
            id="mx-parent"
            name="parentId"
            defaultValue={edit.kind === 'create-team' ? edit.parentId : (team?.parentId ?? '')}
          >
            <option value="">없음 · 회사 직속</option>
            {teams
              .filter((t) => !hidden.has(t.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </Select>
        </label>
        {team && (
          <p>
            팀장{' '}
            {members
              .filter((m) => m.roles.leadTeamIds.includes(team.id))
              .map((m) => m.displayName)
              .join(', ') || '없음'}{' '}
            · 구성원 {members.filter((m) => m.teamIds.includes(team.id)).length}명
          </p>
        )}
        {submit(team ? '변경 저장' : '팀 만들기')}
      </form>
    )
  }
  if (edit.kind === 'settings')
    return (
      <form
        className="mx-form"
        onSubmit={submitted((values) =>
          save(async () => {
            const result = await client.request<Schema['Settings']>('/admin/settings', {
              method: 'PATCH',
              etag: settings.etag,
              body: { theme, timeZone: read(values, 'timeZone') },
            })
            onSettings(result)
          }, '회사 설정을 변경했어요.'),
        )}
      >
        <SettingsFields theme={theme} onTheme={setTheme} zone={settings.timeZone} />
        <Notice>이 회사 구성원의 업무 공간에 적용돼요.</Notice>
        {submit('변경 적용')}
      </form>
    )
  if (edit.kind === 'suspend')
    return (
      <form
        className="mx-form"
        onSubmit={submitted(() =>
          save(
            () =>
              client.request('/admin/members/' + edit.member.id, {
                method: 'PATCH',
                etag: edit.member.etag,
                body: { status: 'suspended' },
              }),
            '계정을 정지했어요.',
          ),
        )}
      >
        <p>
          <strong>{edit.member.displayName}</strong> · {edit.member.email}
        </p>
        <Notice tone="warning">
          현재 회사 접근을 즉시 중단합니다. 진행 중인 업무의 담당자를 먼저 확인하세요.
        </Notice>
        {submit('계정 정지', true)}
      </form>
    )
  const reissue = edit.kind === 'reissue'
  return (
    <form
      className="mx-form"
      onSubmit={submitted(() =>
        save(
          () =>
            client.request('/admin/invitations/' + edit.invitation.id + '/' + edit.kind, {
              method: 'POST',
              etag: edit.invitation.etag,
            }),
          reissue ? '초대 링크를 다시 발급했어요.' : '초대를 취소했어요.',
        ),
      )}
    >
      <strong>{edit.invitation.email}</strong>
      <p>
        {reissue ? '이전 링크를 폐기하고 새 링크를 만듭니다.' : '초대 링크를 더 이상 사용할 수 없게 됩니다.'}
      </p>
      {submit(reissue ? '새 링크 만들기' : '초대 취소', !reissue)}
    </form>
  )
}
