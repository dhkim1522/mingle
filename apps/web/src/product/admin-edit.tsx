import { useState } from 'react'
import type { Schema } from '@mingle/contracts'
import {
  UsersRound,
  ShieldCheck,
  UserRound,
  ArrowUp,
  ArrowDown,
  Plus,
  X,
  BriefcaseBusiness,
} from 'lucide-react'
import { IconTile, Button, Checkbox, IconButton, Input, Notice, Select } from '@mingle/ui'
import type { Client } from './api'
import { type CatalogKind, catalogLabels } from './admin-catalog'
import { alertFor, read, SettingsFields, submitted } from './controls'

import { AccountName } from './issued-accounts'
import { BulkAccounts } from './bulk-accounts'
import { AccountChange, MemberProfile, activeDomain } from './account-policy'
import { GroupDelete, GroupEditor } from './admin-groups'

type Team = Schema['Team']
type Member = Schema['AdminMember']
type Group = Schema['MemberGroup']
export type AdminEdit =
  | { kind: 'create-team'; parentId: string }
  | { kind: 'team'; team: Team }
  | { kind: 'issue'; teamId: string }
  | { kind: 'bulk' }
  | { kind: 'member'; member: Member }
  | { kind: 'access'; member: Member }
  | { kind: 'settings' }
  | { kind: 'catalog'; list: CatalogKind }
  | { kind: 'create-group' }
  | { kind: 'group'; group: Group }
  | { kind: 'delete-group'; group: Group }

export const editTitles: Record<AdminEdit['kind'], string> = {
  'create-team': '팀 만들기',
  team: '팀 편집',
  issue: '새 계정 발급',
  bulk: '일괄 발급',
  member: '소속·역할 관리',
  access: '계정 관리',
  settings: '테마·시간대 변경',
  catalog: '목록 변경',
  'create-group': '그룹 만들기',
  group: '그룹 편집',
  'delete-group': '그룹 삭제',
}
type EditorProps = {
  edit: AdminEdit
  client: Client
  teams: Team[]
  members: Member[]
  me: string
  owner: boolean
  onAccessChange: () => void
  overview: Schema['AdminOverview']
  settings: Schema['Settings']
  catalog: Schema['Catalog']
  onSettings: (settings: Schema['Settings']) => void
  save: (job: () => Promise<unknown>, message: string) => void
  busy: boolean
  error: string
  refresh: () => void
  cancel: () => void
}
// Fixed company choices when the list exists; free text keeps working until then.
export function ChoiceField({
  id,
  list,
  value,
  onChange,
  name,
}: {
  id: string
  list: string[]
  value: string
  onChange?: (value: string) => void
  name?: string
}) {
  // Always a company list, so the same role is never spelled two ways.
  return (
    <Select id={id} name={name} value={value} onChange={(e) => onChange?.(e.target.value)}>
      <option value="">{list.length ? '선택 안 함' : '목록을 먼저 만들어 주세요'}</option>
      {value && !list.includes(value) && <option value={value}>{value} · 목록에 없음</option>}
      {list.map((item) => (
        <option key={item} value={item}>
          {item}
        </option>
      ))}
    </Select>
  )
}
// The first team is the main one; the rest are concurrent posts. Each has its own role.
function TeamPicker({
  teams,
  teamIds,
  leadTeamIds,
  update,
}: {
  teams: Team[]
  teamIds: string[]
  leadTeamIds: string[]
  update: (teamIds: string[], leadTeamIds: string[]) => void
}) {
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? ''
  const set = (ids: string[], leads = leadTeamIds) =>
    update(
      ids,
      leads.filter((id) => ids.includes(id)),
    )
  const free = (keep?: string) => teams.filter((t) => t.id === keep || !teamIds.includes(t.id))
  const role = (id: string) => (
    <Select
      compact
      aria-label={(name(id) || '주 소속 팀') + ' 팀 내 역할'}
      value={!id ? 'none' : leadTeamIds.includes(id) ? 'lead' : 'member'}
      disabled={!id}
      onChange={(event) =>
        set(teamIds, [...leadTeamIds.filter((v) => v !== id), ...(event.target.value === 'lead' ? [id] : [])])
      }
    >
      {!id && <option value="none">미소속</option>}
      <option value="member">일반 구성원</option>
      <option value="lead">조직장</option>
    </Select>
  )
  const [primary = '', ...extra] = teamIds
  const left = free()
  return (
    <>
      <div className="ma-team-pick">
        <label htmlFor="mx-primary-team">주 소속 팀</label>
        <Select
          id="mx-primary-team"
          compact
          value={primary}
          onChange={(e) =>
            set(e.target.value ? [e.target.value, ...extra.filter((v) => v !== e.target.value)] : extra)
          }
        >
          <option value="">선택 안 함</option>
          {free(primary).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        {role(primary)}
      </div>
      {extra.map((id, index) => (
        <div className="ma-team-pick" key={id}>
          <label htmlFor={'mx-extra-' + index}>겸직 팀</label>
          <Select
            id={'mx-extra-' + index}
            compact
            value={id}
            onChange={(e) => set(teamIds.map((v) => (v === id ? e.target.value : v)))}
          >
            {free(id).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          {role(id)}
          <IconButton label={name(id) + ' 겸직 해제'} onClick={() => set(teamIds.filter((v) => v !== id))}>
            <X size={17} />
          </IconButton>
        </div>
      ))}
      {primary && left.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="ma-team-add"
          onClick={() => set([...teamIds, left[0].id])}
        >
          <Plus size={16} />
          겸직 팀 추가
        </Button>
      )}
    </>
  )
}
function CatalogList({
  id,
  label,
  example,
  items,
  update,
}: {
  id: string
  label: string
  example: string
  items: string[]
  update: (items: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  const value = draft.trim()
  const duplicate = items.includes(value)
  const add = () => {
    if (!value || duplicate || items.length >= 50) return
    update([...items, value])
    setDraft('')
  }
  const move = (from: number, to: number) => {
    const next = [...items]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    update(next)
  }
  return (
    <fieldset className="mx-form ma-catalog">
      <legend>{label}</legend>
      <div className="ma-catalog-add">
        <Input
          id={id}
          aria-label={label + ' 추가'}
          maxLength={30}
          placeholder={'예) ' + example}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
          }}
        />
        <Button variant="secondary" disabled={!value || duplicate || items.length >= 50} onClick={add}>
          <Plus size={16} />
          추가
        </Button>
      </div>
      {duplicate && <small className="mx-error">이미 목록에 있어요.</small>}
      {items.length ? (
        <ol className="ma-catalog-list">
          {items.map((item, index) => (
            <li key={item}>
              <span>{item}</span>
              <IconButton
                label={item + ' 위로 이동'}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUp size={17} />
              </IconButton>
              <IconButton
                label={item + ' 아래로 이동'}
                disabled={index === items.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDown size={17} />
              </IconButton>
              <IconButton label={item + ' 삭제'} onClick={() => update(items.filter((v) => v !== item))}>
                <X size={17} />
              </IconButton>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mx-muted">목록이 비어 있으면 직접 입력해요.</p>
      )}
    </fieldset>
  )
}
function CatalogEditor({
  edit,
  catalog,
  client,
  save,
  submit,
}: EditorProps & { submit: (label: string) => React.ReactNode }) {
  const kind = edit.kind === 'catalog' ? edit.list : 'titles'
  const label = catalogLabels[kind]
  const [items, setItems] = useState(catalog[kind])
  return (
    <form
      className="mx-form"
      onSubmit={(e) => {
        e.preventDefault()
        save(
          () =>
            client.request('/admin/catalog', {
              method: 'PATCH',
              etag: catalog.etag,
              body: { [kind]: items },
            }),
          label + ' 목록을 저장했어요.',
        )
      }}
    >
      <CatalogList
        id={'ma-' + kind + '-add'}
        label={label}
        example={examples[kind]}
        items={items}
        update={setItems}
      />
      <Notice>이미 입력된 값은 그대로 유지돼요. 사용 중인 항목을 지워도 기존 기록은 바뀌지 않아요.</Notice>
      {submit('변경 저장')}
    </form>
  )
}
const examples: Record<CatalogKind, string> = { titles: '팀장', ranks: '대리', userTypes: '계약직' }
function toggle<T extends string>(ids: T[], id: T) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}
function descendants(teams: Team[], id: string) {
  const excluded = new Set([id])
  for (const current of excluded) {
    for (const team of teams) if (team.parentId === current) excluded.add(team.id)
  }
  return excluded
}
const permissions = { records: '인사 기록', attendance: '근태 정정', leave: '휴가 원장' }
const hrKeys = Object.keys(permissions) as (keyof typeof permissions)[]
function MemberEditor({
  edit,
  me,
  cancel,
  busy,
  owner,
  overview,
  teams,
  members,
  save,
  client,
  submit,
  onAccessChange,
  catalog,
}: EditorProps & { submit: (label: string, back?: () => void) => React.ReactNode }) {
  const member = edit.kind === 'member' ? edit.member : undefined
  const self = member?.id === me
  const selfRestricted = self && !owner
  const restoring = member?.status === 'suspended'
  const domain = activeDomain(overview)
  const initial = member && !restoring ? member.roles : undefined
  const [teamIds, setTeams] = useState(
    restoring ? [] : (member?.teamIds ?? (edit.kind === 'issue' && edit.teamId ? [edit.teamId] : [])),
  )
  const [noTeam, confirmNoTeam] = useState(false)
  const unassigned = restoring && teams.length > 0 && !teamIds.length && !noTeam
  const [leadTeamIds, setLeads] = useState(initial?.leadTeamIds ?? [])
  const [hrTeamIds, setHr] = useState(initial?.hrTeamIds ?? [])
  const [hrAll, setAll] = useState(initial?.hrAll ?? false)
  const [admin, setAdmin] = useState(initial?.admin ?? false)
  const [review, confirm] = useState(false)
  const [card, editCard] = useState(member?.contact ?? {})
  const [userType, setUserType] = useState(member?.userType ?? '')
  const [hr, editHr] = useState({ employeeNumber: '', position: '', joinedOn: '' })
  // The first HR record can be written only by someone with HR records scope over the new member.
  const mine = members.find((m) => m.id === me)?.roles
  const canRecord =
    !member &&
    !!mine &&
    teamIds.length > 0 &&
    (!mine.hrPermissions || mine.hrPermissions.includes('records')) &&
    (mine.hrAll || teamIds.some((id) => mine.hrTeamIds.includes(id)))
  const hrValues = Object.values(hr).map((v) => v.trim())
  const record =
    canRecord && hrValues.every(Boolean) ? { ...hr, employeeNumber: hr.employeeNumber.trim() } : undefined
  const partial = canRecord && hrValues.some(Boolean) && !record
  const contact = Object.fromEntries(
    Object.entries(card)
      .filter(([, v]) => v?.trim())
      .map(([k, v]) => [k, v.trim()]),
  )
  const [username, update] = useState('')
  const [displayName, setName] = useState(member?.displayName ?? '')
  const originalPermissions =
    initial?.hrAll || initial?.hrTeamIds.length ? (initial.hrPermissions ?? hrKeys) : []
  const [hrPermissions, setPermissions] = useState(originalPermissions)
  const email = member?.email ?? username + '@' + domain
  const duplicate = !member && members.some((m) => m.email === email)
  const scoped = hrAll || hrTeamIds.length > 0
  const incomplete = scoped && !hrPermissions.length
  const names = (ids: string[]) =>
    teams
      .filter((t) => ids.includes(t.id))
      .map((t) => t.name)
      .join(' · ') || '없음'
  const body = {
    displayName: displayName.trim(),
    contact,
    userType,
    teamIds,
    roles: {
      admin,
      leadTeamIds,
      hrAll,
      hrTeamIds: hrAll ? [] : hrTeamIds,
      hrPermissions: scoped ? hrPermissions : undefined,
    },
  }
  const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))
  const reauth = !!(
    member &&
    self &&
    owner &&
    (!sameIds(member.teamIds, teamIds) ||
      member.teamIds[0] !== teamIds[0] ||
      !sameIds(member.roles.leadTeamIds, leadTeamIds) ||
      member.roles.hrAll !== hrAll ||
      !sameIds(member.roles.hrTeamIds, body.roles.hrTeamIds) ||
      !sameIds(originalPermissions, scoped ? hrPermissions : []))
  )
  async function apply() {
    if (!member)
      return client.request('/admin/accounts', {
        method: 'POST',
        body: { accounts: [{ ...body, username, ...(record ? { record } : {}) }] },
      })
    const patch: Schema['MemberPatch'] =
      self && !reauth
        ? { displayName: displayName.trim(), contact }
        : restoring
          ? { ...body, status: 'active' }
          : body
    await client.request('/admin/members/' + member.id, { method: 'PATCH', etag: member.etag, body: patch })
    if (reauth) onAccessChange()
  }
  const action = restoring ? '계정 재활성화' : member ? '변경 적용' : '계정 발급'
  if (review)
    return (
      <div className="mx-form">
        <strong>
          {displayName.trim()} · {email}
        </strong>
        <dl className="mx-facts">
          <div>
            <dt>주 소속 팀</dt>
            <dd>{names(teamIds.slice(0, 1))}</dd>
          </div>
          {teamIds.length > 1 && (
            <div>
              <dt>겸직 팀</dt>
              <dd>{names(teamIds.slice(1))}</dd>
            </div>
          )}
          <div>
            <dt>팀장</dt>
            <dd>{names(leadTeamIds)}</dd>
          </div>
          <div>
            <dt>담당 범위</dt>
            <dd>{hrAll ? '회사 전체' : names(hrTeamIds)}</dd>
          </div>
          {scoped && (
            <div>
              <dt>담당 기능</dt>
              <dd>{hrPermissions.map((p) => permissions[p]).join(' · ')}</dd>
            </div>
          )}
          <div>
            <dt>관리자</dt>
            <dd>{admin ? '부여' : '미부여'}</dd>
          </div>
          {userType && (
            <div>
              <dt>사용자 유형</dt>
              <dd>{userType}</dd>
            </div>
          )}
          {record && (
            <div>
              <dt>인사 정보</dt>
              <dd>
                {record.employeeNumber} · {record.position} · {record.joinedOn} 입사
              </dd>
            </div>
          )}
          {Object.values(contact).length > 0 && (
            <div>
              <dt>주소록 공개</dt>
              <dd>{Object.values(contact).join(' · ') || '공개할 정보 없음'}</dd>
            </div>
          )}
        </dl>
        {!member && (
          <Notice>
            임시 비밀번호는 발급 직후 한 번만 표시돼요. 발급 후 72시간 안에 새 비밀번호를 설정해야 해요.
          </Notice>
        )}
        {reauth && <Notice tone="warning">변경하면 현재 계정의 모든 기기에서 로그아웃됩니다.</Notice>}
        {admin && !self && (
          <Notice tone="warning">관리자는 이 회사의 구성원과 역할, 테마를 변경할 수 있어요.</Notice>
        )}
        <form
          className="mx-form"
          onSubmit={submitted(() => save(apply, member ? '구성원 정보를 저장했어요.' : '계정을 발급했어요.'))}
        >
          {submit(action, () => confirm(false))}
        </form>
      </div>
    )
  return (
    <form
      className="mx-form"
      onSubmit={submitted(() => {
        if (!duplicate && !incomplete && !unassigned && !partial) confirm(true)
      })}
    >
      {member ? (
        <MemberProfile member={member} teams={teams} />
      ) : (
        <h3 className="ma-title">
          <IconTile icon={UserRound} size="section" />
          구성원 정보
        </h3>
      )}
      <div className="ma-fields">
        <label htmlFor="mx-name">
          이름
          <Input
            id="mx-name"
            required
            name="displayName"
            value={displayName}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            pattern=".*\S.*"
            autoComplete="off"
          />
        </label>
        {member ? (
          <label htmlFor="mx-title">
            직책
            <ChoiceField
              id="mx-title"
              list={catalog.titles}
              value={card.title ?? ''}
              onChange={(title) => editCard({ ...card, title })}
            />
          </label>
        ) : (
          <AccountName username={username} update={update} domain={domain} />
        )}
      </div>
      <div className="ma-fields">
        <label htmlFor="mx-user-type">
          사용자 유형
          <ChoiceField id="mx-user-type" list={catalog.userTypes} value={userType} onChange={setUserType} />
        </label>
        {!member && (
          <label htmlFor="mx-title">
            직책
            <ChoiceField
              id="mx-title"
              list={catalog.titles}
              value={card.title ?? ''}
              onChange={(title) => editCard({ ...card, title })}
            />
          </label>
        )}
      </div>
      {duplicate && <Notice tone="danger">이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.</Notice>}
      <details className="ma-optional">
        <summary>주소록에 공개할 업무 연락처</summary>
        <fieldset className="mx-form">
          <legend>선택 정보</legend>
          <small className="mx-muted">입력한 항목만 모든 구성원에게 공개돼요.</small>
          {(
            [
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
      </details>
      {restoring && (
        <Notice>
          이전 소속 · {names(member.teamIds)}
          <br />
          복직할 팀과 권한을 다시 선택하세요.
        </Notice>
      )}
      {teams.length ? (
        <>
          <fieldset className="ma-membership" disabled={selfRestricted}>
            <legend>
              <span className="ma-title">
                <IconTile icon={UsersRound} size="section" tone="mint" />
                소속 팀
              </span>
            </legend>
            <TeamPicker
              teams={teams}
              teamIds={teamIds}
              leadTeamIds={leadTeamIds}
              update={(ids, leads) => {
                confirmNoTeam(false)
                setTeams(ids)
                setLeads(leads)
              }}
            />
            {restoring && (
              <Checkbox
                label="소속 팀 없이 복직"
                checked={noTeam}
                onChange={() => {
                  confirmNoTeam(!noTeam)
                  setTeams([])
                  setLeads([])
                }}
              />
            )}
          </fieldset>
        </>
      ) : (
        <Notice>등록된 팀이 없어요. 소속 팀은 나중에 지정할 수 있어요.</Notice>
      )}
      {!member && teams.length > 0 && (
        <fieldset className="mx-form ma-hr">
          <legend>
            <span className="ma-title">
              <IconTile icon={BriefcaseBusiness} size="section" tone="blue" />
              인사 정보
            </span>
          </legend>
          {canRecord ? (
            <>
              <div className="ma-fields">
                <label htmlFor="mx-employee-number">
                  사번
                  <Input
                    id="mx-employee-number"
                    maxLength={100}
                    value={hr.employeeNumber}
                    onChange={(e) => editHr({ ...hr, employeeNumber: e.target.value })}
                  />
                </label>
                <label htmlFor="mx-rank">
                  직급
                  <ChoiceField
                    id="mx-rank"
                    list={catalog.ranks}
                    value={hr.position}
                    onChange={(position) => editHr({ ...hr, position })}
                  />
                </label>
              </div>
              <div className="ma-fields">
                <label htmlFor="mx-joined-on">
                  입사일
                  <Input
                    id="mx-joined-on"
                    type="date"
                    value={hr.joinedOn}
                    onChange={(e) => editHr({ ...hr, joinedOn: e.target.value })}
                  />
                </label>
              </div>
              {partial ? (
                <Notice tone="warning">사번, 직급, 입사일을 모두 입력하거나 모두 비워 두세요.</Notice>
              ) : (
                <small className="mx-muted">
                  인사 관리에 첫 인사 기록으로 저장돼요. 인사 담당 권한이 있는 사람만 볼 수 있어요.
                </small>
              )}
            </>
          ) : (
            <Notice>
              {teamIds.length
                ? '사번·직급·입사일은 인사 담당자만 입력할 수 있어요. 발급 후 인사 담당자에게 등록을 요청하세요.'
                : '소속 팀을 고르면 인사 정보를 함께 입력할 수 있어요.'}
            </Notice>
          )}
        </fieldset>
      )}
      <fieldset className="mx-options ma-rights">
        <legend>
          <span className="ma-title">
            <IconTile icon={ShieldCheck} tone="peach" size="section" />
            회사 관리
          </span>
        </legend>
        <Checkbox
          label="고객사 관리자"
          checked={admin}
          onChange={() => setAdmin(!admin)}
          disabled={self || !owner}
        />
        {!owner && (
          <span className="mx-muted">
            관리자 및 인사·근태·휴가 담당 권한은 최고관리자만 지정할 수 있어요.
          </span>
        )}
      </fieldset>
      <fieldset className="mx-options" disabled={!owner}>
        <legend>인사·근태·휴가 담당 범위</legend>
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
      {scoped && (
        <fieldset className="mx-options" disabled={!owner}>
          <legend>담당 기능</legend>
          {hrKeys.map((key) => (
            <Checkbox
              key={key}
              label={permissions[key]}
              checked={hrPermissions.includes(key)}
              onChange={() => setPermissions(toggle(hrPermissions, key))}
            />
          ))}
        </fieldset>
      )}
      {incomplete && <Notice tone="warning">담당 기능을 한 가지 이상 선택하세요.</Notice>}
      {selfRestricted && <p className="mx-muted">본인의 팀과 권한은 직접 변경할 수 없어요.</p>}
      {self && owner && <p className="mx-muted">소속이나 담당 권한을 바꾸면 다시 로그인해야 해요.</p>}
      <div className="mx-actions">
        <Button variant="secondary" onClick={cancel} disabled={busy}>
          취소
        </Button>
        <Button type="submit" disabled={duplicate || incomplete || unassigned}>
          {member ? '변경 내용 확인' : '발급 내용 확인'}
        </Button>
      </div>
    </form>
  )
}

export function Editor(props: EditorProps) {
  const { edit, client, teams, members, settings, onSettings, busy, error, save, refresh } = props
  const [theme, setTheme] = useState(settings.theme)
  const submit = (label: string, back?: () => void) => (
    <>
      {alertFor(error)}
      {error && (
        <Button variant="secondary" onClick={refresh}>
          닫고 최신 정보 확인
        </Button>
      )}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={back ?? props.cancel}>
          {back ? '다시 선택' : '취소'}
        </Button>
        <Button type="submit" loading={busy}>
          {label}
        </Button>
      </div>
    </>
  )
  if (edit.kind === 'catalog') return <CatalogEditor {...props} submit={submit} />
  if (edit.kind === 'create-group' || edit.kind === 'group')
    return (
      <GroupEditor {...props} cancel={props.cancel} group={edit.kind === 'group' ? edit.group : undefined} />
    )
  if (edit.kind === 'delete-group') return <GroupDelete {...props} group={edit.group} />
  if (edit.kind === 'bulk') return <BulkAccounts {...props} domain={activeDomain(props.overview)} />
  if (edit.kind === 'access') return <AccountChange {...props} member={edit.member} />
  if (edit.kind === 'member' || edit.kind === 'issue') return <MemberEditor {...props} submit={submit} />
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
        <div className="ma-fields ma-settings">
          <SettingsFields theme={theme} onTheme={setTheme} zone={settings.timeZone} />
        </div>
        <p className="mx-muted">개인이 선택한 강조색이 회사 기본색보다 우선해요.</p>
        {submit('변경 적용')}
      </form>
    )
  return null
}
