import type { Schema } from '@mingle/contracts'
import { Button, Checkbox, IconButton, IconTile, Input, Notice, Select } from '@mingle/ui'
import {
  BriefcaseBusiness,
  ChevronDown,
  ChevronUp,
  Plus,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { AccountChange, activeDomain, MemberProfile } from './account-policy'
import { type CatalogKind, catalogLabels } from './admin-catalog'
import { GroupDelete, GroupEditor } from './admin-groups'
import type { Client } from './api'
import { BulkAccounts } from './bulk-accounts'
import { alertFor, read, SettingsFields, submitted, useCommand } from './controls'
import { type FieldControl, useFieldErrors } from './field-errors'
import { accountId, emailAddress } from './field-rules'
import { AccountName } from './issued-accounts'
import { orgScope } from './org-scope'
import { passwordLinksEnabled } from './password-link-mode'
import { dayLabel, todayIn } from './workspace-data'
import './account-forms.css'

type Team = Schema['Team']
type Member = Schema['AdminMember']
type Group = Schema['MemberGroup']
export type AdminEdit =
  | { kind: 'create-team'; parentId: string }
  | { kind: 'team'; team: Team }
  | { kind: 'issue'; teamIds: string[]; title?: string; userType?: string }
  | { kind: 'bulk' }
  | { kind: 'member'; member: Member }
  | { kind: 'access'; member: Member }
  | { kind: 'company-name' }
  | { kind: 'settings' }
  | { kind: 'catalog'; list: CatalogKind }
  | { kind: 'create-group' }
  | { kind: 'group'; group: Group }
  | { kind: 'delete-group'; group: Group }

export const editTitles: Record<AdminEdit['kind'], string> = {
  'create-team': '새 조직',
  team: '조직 편집',
  issue: '새 계정 발급',
  bulk: '일괄 발급',
  member: '소속·역할 관리',
  access: '계정 관리',
  'company-name': '회사 이름 변경',
  settings: '테마·시간대 변경',
  catalog: '목록 변경',
  'create-group': '새 그룹',
  group: '그룹 편집',
  'delete-group': '그룹 삭제',
}
type EditorProps = {
  edit: AdminEdit
  company: string
  client: Client
  teams: Team[]
  members: Member[]
  me: string
  owner: boolean
  onReviewTitle: (title?: string) => void
  onEdited: () => void
  onAccessChange: () => void
  overview: Schema['AdminOverview']
  settings: Schema['Settings']
  catalog: Schema['Catalog']
  onSettings: (settings: Schema['Settings']) => void
  /** `again` opens the same kind of form from the result, with what the next account shares. */
  save: (job: () => Promise<unknown>, message: string, again?: AdminEdit) => void
  busy: boolean
  error: string
  refresh: () => void
  cancel: () => void
}
// Server rejections that blame one field of the account form.
const accountCodes = {
  ACCOUNT_EXISTS: ['username', '이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.'],
  INVALID_TITLE: ['title', '목록에 없는 직책이에요. 다시 선택해 주세요.'],
  INVALID_USER_TYPE: ['userType', '목록에 없는 사용자 유형이에요. 다시 선택해 주세요.'],
  INVALID_RANK: ['rank', '목록에 없는 직급이에요. 다시 선택해 주세요.'],
} as const

export function ChoiceField({
  id,
  list,
  value,
  onChange,
  name,
  ...field
}: {
  id: string
  list: string[]
  value: string
  onChange?: (value: string) => void
  name?: string
} & FieldControl) {
  // Always a company list, so the same role is never spelled two ways.
  return (
    <Select
      {...field}
      id={id}
      disabled={!value && !list.length}
      name={name}
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    >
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
  const [primary = '', ...extra] = teamIds
  const left = free()
  function select(index: number, next: string) {
    if (index > 0) return set(teamIds.map((v, k) => (k === index ? next : v)))
    if (!next) return set(extra)
    // Promote an existing secondary membership by swapping, never by dropping the previous primary.
    return set([next, ...extra.map((v) => (v === next ? primary : v))])
  }
  return (
    <>
      {[primary, ...extra].map((id, index) => {
        const field = index ? 'mx-extra-' + index : 'mx-primary-team'
        return (
          <div className="ma-assignment" key={field}>
            <label htmlFor={field}>
              {index ? '겸직 팀' : '주 소속 팀'}
              <Select
                id={field}
                aria-label={index ? '겸직 팀' : '주 소속 팀'}
                value={id}
                onChange={(e) => select(index, e.target.value)}
              >
                {!index && <option value="">{extra.length ? '현재 주 소속 해제' : '선택 안 함'}</option>}
                {(index ? free(id) : teams).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </label>
            <label htmlFor={field + '-role'}>
              팀 내 역할
              <Select
                id={field + '-role'}
                aria-label={(name(id) || '주 소속 팀') + ' 팀 내 역할'}
                value={!id ? 'none' : leadTeamIds.includes(id) ? 'lead' : 'member'}
                disabled={!id}
                onChange={(event) =>
                  set(teamIds, [
                    ...leadTeamIds.filter((v) => v !== id),
                    ...(event.target.value === 'lead' ? [id] : []),
                  ])
                }
              >
                {!id && <option value="none">미소속</option>}
                <option value="member">일반 구성원</option>
                <option value="lead">조직장</option>
              </Select>
            </label>
            {index > 0 && (
              <IconButton
                label={name(id) + ' 겸직 해제'}
                onClick={() => set(teamIds.filter((v) => v !== id))}
              >
                <X size={17} />
              </IconButton>
            )}
          </div>
        )
      })}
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
type CatalogFields = ReturnType<typeof useFieldErrors<'draft'>>
function CatalogList({
  id,
  label,
  example,
  draft,
  setDraft,
  items,
  update,
  fields,
}: {
  id: string
  label: string
  example: string
  draft: string
  setDraft: (text: string) => void
  items: string[]
  update: (items: string[]) => void
  fields: CatalogFields
}) {
  const value = draft.trim()
  const add = () => {
    const valid = fields.check({
      draft: !value
        ? '추가할 이름을 입력해 주세요.'
        : items.includes(value)
          ? '이미 목록에 있어요.'
          : items.length >= 50 && '최대 50개까지 등록할 수 있어요. 쓰지 않는 항목을 삭제한 뒤 추가해 주세요.',
    })
    if (!valid) return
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
      <legend>새 {label}</legend>
      <div className="ma-catalog-add">
        <Input
          id={id}
          aria-label={'새 ' + label}
          placeholder={'예) ' + example}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
          }}
          {...fields.field('draft', { limit: 30 })}
        />
        <Button variant="secondary" onClick={add}>
          <Plus size={16} />
          추가
        </Button>
      </div>
      {fields.message('draft')}
      {items.length ? (
        <ol className="ma-catalog-list">
          {items.map((item, index) => (
            <li key={item}>
              <span>
                <small className="mx-muted">{index + 1}</small>　{item}
              </span>
              <IconButton
                label={item + ' 위로 이동'}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ChevronUp size={17} />
              </IconButton>
              <IconButton
                label={item + ' 아래로 이동'}
                disabled={index === items.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ChevronDown size={17} />
              </IconButton>
              <IconButton label={item + ' 삭제'} onClick={() => update(items.filter((v) => v !== item))}>
                <X size={17} />
              </IconButton>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mx-muted">항목이 없어요.</p>
      )}
    </fieldset>
  )
}
function CatalogEditor({
  edit,
  catalog,
  client,
  save,
  onEdited,
  submit,
}: EditorProps & { submit: (label: string) => React.ReactNode }) {
  const kind = edit.kind === 'catalog' ? edit.list : 'titles'
  const label = catalogLabels[kind]
  const [source] = useState(catalog)
  const [items, setItems] = useState(source[kind])
  const [draft, setDraft] = useState('')
  const [unchanged, showUnchanged] = useState(false)
  const fields = useFieldErrors<'draft'>('ma-catalog')
  const changed = items.length !== source[kind].length || items.some((v, i) => source[kind][i] !== v)
  return (
    <form
      className="mx-form ma-choice-editor"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (!fields.check({ draft: !!draft.trim() && '입력한 항목을 추가하거나 지운 뒤 저장해 주세요.' }))
          return
        if (!changed) return showUnchanged(true)
        save(
          () =>
            client.request('/admin/catalog', {
              method: 'PATCH',
              etag: source.etag,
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
        draft={draft}
        fields={fields}
        setDraft={(text) => {
          setDraft(text)
          showUnchanged(false)
          onEdited()
        }}
        update={(next) => {
          setItems(next)
          fields.clear('draft')
          showUnchanged(false)
          onEdited()
        }}
      />
      {unchanged && <Notice tone="warning">변경한 항목이 없어요.</Notice>}
      {submit('저장')}
    </form>
  )
}
// The chosen parent was removed or would put the team under itself.
const teamCodes = {
  INVALID_TEAM: ['parentId', '선택할 수 없는 상위 조직이에요. 다른 조직을 선택해 주세요.'],
} as const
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
  onReviewTitle,
  onEdited,
  catalog,
  settings,
}: EditorProps & { submit: (label: string, back?: () => void) => React.ReactNode }) {
  const member = edit.kind === 'member' ? edit.member : undefined
  const self = member?.id === me
  const selfRestricted = self && !owner
  const restoring = member?.status === 'suspended'
  const domain = activeDomain(overview)
  const initial = member && !restoring ? member.roles : undefined
  const like = edit.kind === 'issue' ? edit : undefined
  // A team removed while the member was away cannot be restored.
  const [teamIds, setTeams] = useState(() =>
    (member?.teamIds ?? like?.teamIds ?? []).filter((id) => teams.some((t) => t.id === id)),
  )
  const [noTeam, confirmNoTeam] = useState(false)
  const unassigned = restoring && teams.length > 0 && !teamIds.length && !noTeam
  const [leadTeamIds, setLeads] = useState(initial?.leadTeamIds ?? [])
  const [hrTeamIds, setHr] = useState(initial?.hrTeamIds ?? [])
  const [hrAll, setAll] = useState(initial?.hrAll ?? false)
  const [admin, setAdmin] = useState(initial?.admin ?? false)
  const [hrEnabled, setHrEnabled] = useState(!!(initial?.hrAll || initial?.hrTeamIds.length))
  const [review, confirm] = useState(false)
  const [card, editCard] = useState<Schema['DirectoryCard']>(
    member?.contact ?? (like?.title ? { title: like.title } : {}),
  )
  const [userType, setUserType] = useState(member?.userType ?? like?.userType ?? '')
  const today = todayIn(settings.timeZone)
  const [hr, editHr] = useState({ position: '', joinedOn: '' })
  // The first HR record can be written only by someone with HR records scope over the new member.
  const mine = members.find((m) => m.id === me)?.roles
  const canRecord =
    !member &&
    !!mine &&
    teamIds.length > 0 &&
    (!mine.hrPermissions || mine.hrPermissions.includes('records')) &&
    (mine.hrAll || mine.hrTeamIds.includes(teamIds[0]))
  const record = canRecord && hr.position && hr.joinedOn ? hr : undefined
  const partial = !!(hr.position || hr.joinedOn) && !record
  const contact = Object.fromEntries(
    Object.entries(card)
      .filter(([, v]) => v?.trim())
      .map(([k, v]) => [k, v.trim()]),
  )
  const [personalEmail, setPersonalEmail] = useState('')
  const [username, update] = useState('')
  const [displayName, setName] = useState(member?.displayName ?? '')
  const originalPermissions =
    initial?.hrAll || initial?.hrTeamIds.length ? (initial.hrPermissions ?? hrKeys) : []
  const [hrPermissions, setPermissions] = useState(originalPermissions)
  const email = member?.email ?? username + '@' + domain
  const duplicate = !member && members.some((m) => m.email.toLowerCase() === email.toLowerCase())
  const scoped = hrEnabled && (hrAll || hrTeamIds.length > 0)
  const incomplete = hrEnabled && (!scoped || !hrPermissions.length)
  const fields = useFieldErrors<
    | 'displayName'
    | 'username'
    | 'title'
    | 'userType'
    | 'personalEmail'
    | 'teams'
    | 'hr'
    | 'hrRecord'
    | 'workEmail'
    | 'workPhone'
    | 'rank'
  >('ma-account')
  const personal = personalEmail.trim()
  // Only the empty HR boxes are marked when the record is half filled.
  const recordField = (value: string) => (canRecord && !value.trim() ? fields.field('hrRecord') : {})
  const verify = () =>
    fields.check({
      displayName: !displayName.trim() && '이름을 입력해 주세요.',
      username:
        !member &&
        (!username
          ? '아이디를 입력해 주세요.'
          : duplicate && '이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.'),
      personalEmail: !member && passwordLinksEnabled && !personal && '개인 이메일을 입력해 주세요.',
      teams: unassigned && '복직할 팀을 선택하거나 소속 팀 없이 복직을 선택해 주세요.',
      hr: incomplete && (scoped ? '담당 기능을 한 가지 이상 선택해 주세요.' : '담당 범위를 선택해 주세요.'),
      hrRecord:
        partial &&
        (canRecord
          ? '직급과 입사일을 모두 입력하거나 모두 비워 주세요.'
          : '현재 주 소속에는 입력한 인사 정보를 등록할 수 없어요. 이전 팀을 다시 선택하거나 지워 주세요.'),
    })
  const names = (ids: string[]) => ids.map((id) => teams.find((t) => t.id === id)?.name).join(' · ') || '없음'
  const body = {
    displayName: displayName.trim(),
    contact,
    userType,
    teamIds,
    roles: {
      admin,
      leadTeamIds,
      hrAll: hrEnabled && hrAll,
      hrTeamIds: !hrEnabled || hrAll ? [] : hrTeamIds,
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
      member.roles.hrAll !== body.roles.hrAll ||
      !sameIds(member.roles.hrTeamIds, body.roles.hrTeamIds) ||
      !sameIds(originalPermissions, scoped ? hrPermissions : []))
  )
  async function apply() {
    if (!member)
      return client.request('/admin/accounts', {
        method: 'POST',
        body: {
          accounts: [
            {
              ...body,
              username,
              ...(record ? { record } : {}),
              ...(personal ? { personalEmail: personal } : {}),
            },
          ],
        },
      })
    const patch: Schema['MemberPatch'] =
      self && !reauth
        ? { displayName: displayName.trim(), contact, userType }
        : restoring
          ? { ...body, status: 'active' }
          : body
    await client.request('/admin/members/' + member.id, { method: 'PATCH', etag: member.etag, body: patch })
    if (reauth) onAccessChange()
  }
  const action = restoring ? '계정 재활성화' : member ? '저장' : '발급'
  const assignments = (ids: string[]) =>
    ids.map((id) => names([id]) + ' · ' + (leadTeamIds.includes(id) ? '조직장' : '일반 구성원')).join(', ') ||
    '없음'
  if (review)
    return (
      <div className="mx-form ma-account-review">
        <strong>
          {displayName.trim()} · {email}
        </strong>
        <dl className="mx-facts ma-account-facts">
          <div>
            <dt>직책</dt>
            <dd>{contact.title || '없음'}</dd>
          </div>
          <div>
            <dt>사용자 유형</dt>
            <dd>{userType || '없음'}</dd>
          </div>
          <div>
            <dt>주 소속</dt>
            <dd>{assignments(teamIds.slice(0, 1))}</dd>
          </div>
          <div>
            <dt>겸직</dt>
            <dd>{assignments(teamIds.slice(1))}</dd>
          </div>
          <div>
            <dt>회사 권한</dt>
            <dd>
              {[admin && '고객사 관리자', scoped && '인사 담당자'].filter(Boolean).join(' · ') || '없음'}
            </dd>
          </div>
          {scoped && (
            <>
              <div>
                <dt>담당 범위</dt>
                <dd>{hrAll ? '회사 전체' : names(hrTeamIds)}</dd>
              </div>
              <div>
                <dt>담당 기능</dt>
                <dd>{hrPermissions.map((p) => permissions[p]).join(' · ')}</dd>
              </div>
            </>
          )}
          {(contact.workEmail || contact.workPhone) && (
            <div>
              <dt>주소록 공개</dt>
              <dd>{[contact.workEmail, contact.workPhone].filter(Boolean).join(' · ')}</dd>
            </div>
          )}
        </dl>
        {record && (
          <dl className="mx-facts">
            <div>
              <dt>직급</dt>
              <dd>{record.position}</dd>
            </div>
            <div>
              <dt>입사일</dt>
              <dd>{dayLabel(record.joinedOn, true)}</dd>
            </div>
          </dl>
        )}
        {member && !self && !restoring && (
          <small className="mx-muted">저장하면 구성원이 다시 로그인해야 해요.</small>
        )}
        {!member && (
          <Notice>
            {passwordLinksEnabled
              ? personalEmail + '로 비밀번호 설정 링크를 보내요. 발송 후 72시간 안에 설정할 수 있어요.'
              : '임시 비밀번호는 발급 직후 한 번만 표시돼요. 발급 후 72시간 안에 새 비밀번호를 설정해야 해요.'}
          </Notice>
        )}
        {reauth && <Notice tone="warning">변경하면 현재 계정의 모든 기기에서 로그아웃돼요.</Notice>}
        {admin && !self && (
          <Notice tone="warning">관리자는 이 회사의 구성원과 역할, 테마를 변경할 수 있어요.</Notice>
        )}
        <form
          className="mx-form"
          onSubmit={submitted(() =>
            save(
              () =>
                fields.guard(apply, accountCodes, () => {
                  confirm(false)
                  onReviewTitle()
                }),
              member ? '구성원 정보를 저장했어요.' : '계정을 발급했어요.',
              like && { kind: 'issue', teamIds, title: contact.title, userType },
            ),
          )}
        >
          {submit(action, () => {
            confirm(false)
            onReviewTitle()
          })}
        </form>
      </div>
    )
  return (
    <form
      className="mx-form ma-account-editor"
      onChangeCapture={onEdited}
      noValidate
      onSubmit={submitted(() => {
        if (verify()) {
          confirm(true)
          onReviewTitle(member ? '변경 내용 확인' : '발급 내용 확인')
        }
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
            name="displayName"
            value={displayName}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            {...fields.field('displayName', { limit: 100 })}
          />
          {fields.message('displayName')}
        </label>
        {!member && (
          <AccountName
            username={username}
            update={update}
            domain={domain}
            field={fields.field('username', accountId(domain))}
            error={fields.message('username')}
          />
        )}
      </div>
      <div className="ma-fields">
        <label htmlFor="mx-title">
          직책
          <ChoiceField
            id="mx-title"
            list={catalog.titles}
            value={card.title ?? ''}
            onChange={(title) => editCard({ ...card, title })}
            {...fields.field('title')}
          />
          {fields.message('title')}
        </label>
        <label htmlFor="mx-user-type">
          사용자 유형
          <ChoiceField
            id="mx-user-type"
            list={catalog.userTypes}
            value={userType}
            onChange={setUserType}
            {...fields.field('userType')}
          />
          {fields.message('userType')}
        </label>
      </div>
      {!member && (
        <div className="mx-account-input">
          <label htmlFor="personal-email">
            개인 이메일 {passwordLinksEnabled ? <span className="ma-required">(필수)</span> : '(선택)'}
          </label>
          <Input
            id="personal-email"
            name="personalEmail"
            type="email"
            autoComplete="off"
            value={personalEmail}
            onChange={(e) => setPersonalEmail(e.target.value)}
            {...fields.field('personalEmail', {
              ...emailAddress,
              describedBy: passwordLinksEnabled ? 'personal-email-hint' : undefined,
            })}
          />
          {fields.message('personalEmail')}
          {passwordLinksEnabled && (
            <small className="mx-muted" id="personal-email-hint">
              최초 비밀번호 설정과 비밀번호 재설정 링크를 이 주소로 보내요.
            </small>
          )}
        </div>
      )}
      {member && (
        <details
          className="ma-optional"
          open={fields.has('workEmail') || fields.has('workPhone') || undefined}
        >
          <summary>주소록에 공개할 업무 연락처</summary>
          <fieldset className="mx-form">
            <legend>선택 정보</legend>
            {(
              [
                ['workEmail', '업무 이메일', { ...emailAddress, limit: 160 }],
                ['workPhone', '업무 전화', { limit: 40 }],
              ] as const
            ).map(([key, label, rule]) => (
              <label key={key} htmlFor={'mx-' + key}>
                {label}
                <Input
                  id={'mx-' + key}
                  type={key === 'workEmail' ? 'email' : 'text'}
                  value={card[key] ?? ''}
                  onChange={(e) => editCard({ ...card, [key]: e.target.value })}
                  {...fields.field(key, rule)}
                />
                {fields.message(key)}
              </label>
            ))}
          </fieldset>
        </details>
      )}
      {restoring && (
        <Notice>
          이전 소속 · {names(member.teamIds)}
          <br />
          {member.teamIds.some((id) => teams.some((t) => t.id === id)) && '이전 팀을 채웠어요. '}
          조직장과 관리 권한은 필요하면 다시 선택해 주세요.
        </Notice>
      )}
      {teams.length ? (
        <>
          <fieldset className="ma-membership" disabled={selfRestricted}>
            <legend>
              <span className="ma-title">
                <IconTile icon={UsersRound} size="section" tone="mint" />
                팀과 소속
              </span>
            </legend>
            <TeamPicker
              teams={teams}
              teamIds={teamIds}
              leadTeamIds={leadTeamIds}
              update={(ids, leads) => {
                onEdited()
                fields.clear('teams')
                confirmNoTeam(false)
                setTeams(ids)
                setLeads(leads)
              }}
            />
            {restoring && (
              <Checkbox
                label="소속 팀 없이 복직"
                {...fields.field('teams')}
                checked={noTeam}
                onChange={() => {
                  confirmNoTeam(!noTeam)
                  setTeams([])
                  setLeads([])
                }}
              />
            )}
            {fields.message('teams')}
          </fieldset>
        </>
      ) : (
        <Notice>등록된 팀이 없어요. 소속 팀은 나중에 지정할 수 있어요.</Notice>
      )}
      {!member && teams.length > 0 && canRecord && (
        <fieldset className="mx-form ma-hr" onChangeCapture={() => fields.clear('hrRecord')}>
          <legend>
            <span className="ma-title">
              <IconTile icon={BriefcaseBusiness} size="section" tone="blue" />
              인사 정보 · 선택
            </span>
          </legend>
          <div className="ma-fields">
            <label htmlFor="mx-rank">
              직급
              <ChoiceField
                id="mx-rank"
                list={catalog.ranks}
                value={hr.position}
                onChange={(position) => editHr({ position, joinedOn: position && (hr.joinedOn || today) })}
                {...(fields.has('rank') ? fields.field('rank') : recordField(hr.position))}
              />
              {fields.message('rank')}
            </label>
            <label htmlFor="mx-joined-on">
              입사일
              <Input
                id="mx-joined-on"
                type="date"
                value={hr.joinedOn}
                onChange={(e) => editHr({ ...hr, joinedOn: e.target.value })}
                {...recordField(hr.joinedOn)}
              />
            </label>
          </div>
          {fields.message('hrRecord')}
        </fieldset>
      )}
      {!member && teamIds.length > 0 && !canRecord && (
        <Notice>인사 정보 등록은 {names(teamIds.slice(0, 1))} 인사 담당자에게 요청해 주세요.</Notice>
      )}
      {!canRecord && partial && (
        <div>
          <Button
            variant="secondary"
            {...fields.field('hrRecord')}
            onClick={() => {
              fields.clear('hrRecord')
              editHr({ position: '', joinedOn: '' })
            }}
          >
            모두 지우기
          </Button>
          {fields.has('hrRecord') ? (
            fields.message('hrRecord')
          ) : (
            <small className="mx-muted">이전에 입력한 인사 정보는 현재 주 소속에 등록할 수 없어요.</small>
          )}
        </div>
      )}
      <fieldset className="mx-options ma-rights">
        <legend>
          <span className="ma-title">
            <IconTile icon={ShieldCheck} tone="peach" size="section" />
            회사 권한
          </span>
        </legend>
        <Checkbox
          label="고객사 관리자"
          checked={admin}
          onChange={() => setAdmin(!admin)}
          disabled={self || !owner}
        />
        <Checkbox
          label="인사 담당자"
          checked={hrEnabled}
          onChange={() => setHrEnabled(!hrEnabled)}
          disabled={!owner}
        />
        {!owner && (
          <span className="mx-muted">
            관리자 및 인사·근태·휴가 담당 권한은 최고관리자만 지정할 수 있어요.
          </span>
        )}
      </fieldset>
      {hrEnabled && (
        <fieldset className="mx-options" disabled={!owner} onChangeCapture={() => fields.clear('hr')}>
          <legend>인사·근태·휴가 담당 범위</legend>
          <Checkbox
            label="회사 전체"
            {...(!scoped ? fields.field('hr') : {})}
            checked={hrAll}
            onChange={() => setAll(!hrAll)}
          />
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
      )}
      {scoped && (
        <fieldset className="mx-options" disabled={!owner} onChangeCapture={() => fields.clear('hr')}>
          <legend>담당 기능</legend>
          {hrKeys.map((key, index) => (
            <Checkbox
              key={key}
              {...(index === 0 ? fields.field('hr') : {})}
              label={permissions[key]}
              checked={hrPermissions.includes(key)}
              onChange={() => setPermissions(toggle(hrPermissions, key))}
            />
          ))}
        </fieldset>
      )}
      {fields.message('hr')}
      {selfRestricted && <p className="mx-muted">본인의 팀과 권한은 직접 변경할 수 없어요.</p>}
      {self && owner && <p className="mx-muted">소속이나 담당 권한을 변경하면 다시 로그인해야 해요.</p>}
      <div className="mx-actions">
        <Button variant="secondary" onClick={cancel} disabled={busy}>
          취소
        </Button>
        <Button type="submit" disabled={busy}>
          {member ? '변경 내용 확인' : '발급 내용 확인'}
        </Button>
      </div>
    </form>
  )
}

export function Editor(props: EditorProps) {
  const { edit, client, teams, members, settings, onSettings, busy, error, save, refresh } = props
  const command = useCommand()
  const [theme, setTheme] = useState(settings.theme)
  const teamFields = useFieldErrors<'name' | 'parentId'>('ma-team')
  const settingsFields = useFieldErrors<'timeZone'>('ma-settings')
  const nameFields = useFieldErrors<'name'>('ma-company-name')
  const submit = (label: string, back?: () => void) => (
    <>
      {alertFor(error)}
      {error && (
        <Button variant="secondary" onClick={refresh}>
          최신 정보 보기
        </Button>
      )}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={back ?? props.cancel}>
          {back ? '이전' : '취소'}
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
        noValidate
        onSubmit={submitted((values) => {
          const name = read(values, 'name')
          if (!teamFields.check({ name: !name && '조직 이름을 입력해 주세요.' })) return
          const parentId = read(values, 'parentId')
          const organizationType = read(values, 'organizationType')
          const path = team ? '/admin/teams/' + team.id : '/admin/teams'
          const body = { name, organizationType, parentId: parentId || (team ? null : undefined) }
          save(
            () =>
              teamFields.guard(
                () =>
                  client.request(path, {
                    method: team ? 'PATCH' : 'POST',
                    etag: team?.etag,
                    body,
                    key: command(path, body, team?.etag),
                  }),
                teamCodes,
              ),
            '조직 정보를 저장했어요.',
          )
        })}
      >
        <label htmlFor="mx-team">
          조직 이름
          <Input
            id="mx-team"
            name="name"
            defaultValue={team?.name}
            {...teamFields.field('name', { limit: 100 })}
          />
          {teamFields.message('name')}
        </label>
        <label htmlFor="mx-organization-type">
          조직 유형
          <Select
            id="mx-organization-type"
            name="organizationType"
            defaultValue={team?.organizationType ?? 'team'}
          >
            <option value="team">팀</option>
            <option value="division">본부</option>
          </Select>
        </label>
        <label htmlFor="mx-parent">
          상위 조직
          <Select
            id="mx-parent"
            name="parentId"
            defaultValue={edit.kind === 'create-team' ? edit.parentId : (team?.parentId ?? '')}
            {...teamFields.field('parentId')}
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
          {teamFields.message('parentId')}
        </label>
        {team && (
          <p>
            팀장{' '}
            {members
              .filter((m) => m.roles.leadTeamIds.includes(team.id))
              .map((m) => m.displayName)
              .join(', ') || '없음'}{' '}
            · 구성원 {orgScope(teams, members).members(team.id).main.length}명
          </p>
        )}
        {submit(team ? '저장' : '만들기')}
      </form>
    )
  }
  if (edit.kind === 'company-name')
    return (
      <form
        className="mx-form"
        noValidate
        onSubmit={submitted((values) => {
          const name = read(values, 'name')
          if (!nameFields.check({ name: !name && '회사 이름을 입력해 주세요.' })) return
          save(async () => {
            onSettings(
              await client.request<Schema['Settings']>('/admin/settings', {
                method: 'PATCH',
                etag: settings.etag,
                body: { name },
              }),
            )
          }, '회사 설정을 변경했어요.')
        })}
      >
        <label htmlFor="mx-company-name">
          회사 이름
          <Input
            id="mx-company-name"
            name="name"
            autoComplete="off"
            defaultValue={props.company}
            {...nameFields.field('name', { limit: 100 })}
          />
          {nameFields.message('name')}
        </label>
        {submit('저장')}
      </form>
    )
  if (edit.kind === 'settings')
    return (
      <form
        className="mx-form"
        noValidate
        onSubmit={submitted((values) => {
          const timeZone = read(values, 'timeZone')
          if (!settingsFields.check({ timeZone: !timeZone && '시간대를 입력해 주세요.' })) return
          save(
            () =>
              settingsFields.guard(
                async () => {
                  const result = await client.request<Schema['Settings']>('/admin/settings', {
                    method: 'PATCH',
                    etag: settings.etag,
                    body: { theme, timeZone },
                  })
                  onSettings(result)
                },
                { INVALID_TIME_ZONE: ['timeZone', '시간대 목록에서 선택해 주세요. 예) Asia/Seoul'] },
              ),
            '회사 설정을 변경했어요.',
          )
        })}
      >
        <div className="ma-fields ma-settings">
          <SettingsFields
            theme={theme}
            onTheme={setTheme}
            zone={settings.timeZone}
            field={settingsFields.field('timeZone', { limit: 80 })}
            error={settingsFields.message('timeZone')}
          />
        </div>
        {submit('변경 적용')}
      </form>
    )
  return null
}
