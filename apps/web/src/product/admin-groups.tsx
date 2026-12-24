import type { Schema } from '@mingle/contracts'
import { Avatar, Badge, Button, Checkbox, IconTile, Input, Notice, SearchField, Select } from '@mingle/ui'
import { ChevronRight, Pencil, Plus, UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { Client } from './api'
import { alertFor, read, submitted } from './controls'
import { useFieldErrors } from './field-errors'

type Group = Schema['MemberGroup']
type Member = Schema['AdminMember']
type Team = Schema['Team']
const tones = ['lilac', 'mint', 'blue', 'peach', 'rose'] as const
export const groupNotice = '팀과 상관없이 묶은 사람들이에요. 소속 팀과 권한은 바뀌지 않아요.'

// "제품팀 2 · 디자인팀 2 · 개발 1": the teams people come from, largest first.
function composition(ids: string[], primaryTeams: Map<string, string>) {
  const counts = new Map<string, number>()
  for (const id of ids) {
    const name = primaryTeams.get(id) ?? '소속 팀 없음'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  if (!counts.size) return '아직 구성원이 없어요'
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, count]) => (counts.size === 1 ? name : `${name} ${count}`))
    .join(' · ')
}
function teamNames(member: Member, names: Map<string, string>) {
  return (
    member.teamIds
      .map((id) => names.get(id))
      .filter(Boolean)
      .join(' · ') || '소속 팀 없음'
  )
}

export function GroupsPanel({
  groups,
  members,
  teams,
  selectedId,
  onSelect,
  onCreate,
  onEdit,
  onDelete,
}: {
  groups: Group[]
  members: Member[]
  teams: Team[]
  selectedId: string
  onSelect: (id: string) => void
  onCreate: () => void
  onEdit: (group: Group) => void
  onDelete: (group: Group) => void
}) {
  const [query, search] = useState('')
  const names = new Map(teams.map((t) => [t.id, t.name]))
  const primaryTeams = new Map(members.map((m) => [m.id, names.get(m.teamIds[0]) ?? '소속 팀 없음']))
  const shown = groups.filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()))
  const current = shown.find((g) => g.id === selectedId) ?? shown[0]
  const included = new Set(current?.memberIds)
  const people = members.filter((m) => included.has(m.id))
  return (
    <div className="mx-organization ma-organization ma-groups">
      <section className="ma-card" aria-label="그룹 목록">
        <div className="mx-row">
          <h2>그룹 · {groups.length}개</h2>
          <Button size="sm" onClick={onCreate}>
            <Plus size={16} />새 그룹
          </Button>
        </div>
        <SearchField
          label="그룹 검색"
          value={query}
          placeholder="그룹 검색"
          onChange={(e) => search(e.target.value)}
        />
        {shown.length ? (
          <div className="ma-shortcuts ma-group-list">
            {shown.map((g, index) => (
              <button
                type="button"
                key={g.id}
                aria-pressed={g.id === current?.id}
                onClick={() => onSelect(g.id)}
              >
                <IconTile icon={UsersRound} size="section" tone={tones[index % tones.length]} />
                <span className="mx-grow">
                  <strong>{g.name}</strong>
                  <small>{composition(g.memberIds, primaryTeams)}</small>
                </span>
                <Badge tone="neutral">{g.memberIds.length}명</Badge>
                <ChevronRight size={18} aria-hidden />
              </button>
            ))}
          </div>
        ) : (
          <p className="mx-empty">{groups.length ? '검색한 그룹이 없어요.' : '아직 만든 그룹이 없어요.'}</p>
        )}
      </section>
      <section className="ma-card" aria-label="그룹 상세">
        {current ? (
          <>
            <div className="ma-filters">
              <h2>
                <IconTile icon={UsersRound} size="section" />
                {current.name}
              </h2>
              <div className="mx-inline">
                <Button variant="secondary" onClick={() => onEdit(current)}>
                  <Pencil size={16} />
                  구성원 편집
                </Button>
                <Button variant="ghost" onClick={() => onDelete(current)}>
                  삭제
                </Button>
              </div>
            </div>
            {current.description && <p>{current.description}</p>}
            {people.length ? (
              <div className="mx-list ma-members">
                {people.map((m, index) => (
                  <div key={m.id}>
                    <Avatar
                      name={m.displayName}
                      size={39}
                      tone={(['lilac', 'blue', 'rose', 'mint', 'peach'] as const)[index % 5]}
                    />
                    <div className="mx-grow">
                      <b>{m.displayName}</b> {m.id === current.leaderId && <Badge>그룹장</Badge>}
                      {m.status === 'suspended' && <Badge tone="warning">정지</Badge>}
                      <small>{teamNames(m, names)}</small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mx-empty">아직 구성원이 없어요. 구성원 편집에서 사람을 추가해 주세요.</p>
            )}
          </>
        ) : (
          <div className="mx-idcard">
            <p className="mx-muted">{groups.length ? '검색한 그룹이 없어요.' : groupNotice}</p>
          </div>
        )}
      </section>
    </div>
  )
}

export function GroupEditor({
  group,
  members,
  teams,
  client,
  busy,
  error,
  save,
  cancel,
  refresh,
}: {
  group?: Group
  members: Member[]
  teams: Team[]
  client: Client
  busy: boolean
  error: string
  save: (job: () => Promise<unknown>, message: string) => void
  cancel: () => void
  refresh: () => void
}) {
  const [picked, pick] = useState(group?.memberIds ?? [])
  const [leaderId, lead] = useState(group?.leaderId ?? '')
  const [query, search] = useState('')
  const term = query.trim().toLowerCase()
  const names = new Map(teams.map((t) => [t.id, t.name]))
  const details = (m: Member) => [teamNames(m, names), m.contact?.title].filter(Boolean).join(' · ')
  const visible = members.filter(
    (m) =>
      m.status !== 'departed' &&
      (!term || [m.displayName, details(m)].join(' ').toLowerCase().includes(term)),
  )
  const chosen = members.filter((m) => picked.includes(m.id))
  const leader = picked.includes(leaderId) ? leaderId : ''
  const fields = useFieldErrors<'name' | 'description'>('ma-group')
  return (
    <form
      className="mx-form ma-group-form"
      noValidate
      onSubmit={submitted((values) => {
        const name = read(values, 'name')
        if (!fields.check({ name: !name && '그룹 이름을 입력해 주세요.' })) return
        const body = {
          name,
          description: read(values, 'description') || (group ? null : undefined),
          memberIds: picked,
          leaderId: leader || (group ? null : undefined),
        }
        save(
          () =>
            fields.guard(
              () =>
                group
                  ? client.request('/admin/groups/' + group.id, { method: 'PATCH', etag: group.etag, body })
                  : client.request('/admin/groups', { method: 'POST', body }),
              { GROUP_EXISTS: ['name', '같은 이름의 그룹이 있어요. 다른 이름을 입력해 주세요.'] },
            ),
          group ? '그룹을 저장했어요.' : '그룹을 만들었어요.',
        )
      })}
    >
      <label htmlFor="mx-group-name">
        그룹 이름
        <Input
          id="mx-group-name"
          name="name"
          defaultValue={group?.name}
          placeholder="예: 신제품 TF"
          {...fields.field('name', { limit: 100 })}
        />
        {fields.message('name')}
      </label>
      <label htmlFor="mx-group-description">
        설명
        <Input
          id="mx-group-description"
          name="description"
          defaultValue={group?.description ?? ''}
          placeholder="예: 신제품 출시 준비 · 2027년 3월까지"
          {...fields.field('description', { limit: 200 })}
        />
        {fields.message('description')}
      </label>
      <fieldset className="ma-membership ma-group-pick">
        <legend>구성원 · {picked.length}명 선택</legend>
        <SearchField
          label="구성원 검색"
          value={query}
          placeholder="이름 또는 팀 검색"
          onChange={(e) => search(e.target.value)}
        />
        {visible.length ? (
          <div className="ma-group-candidates">
            {visible.map((m) => (
              <Checkbox
                key={m.id}
                label={m.displayName + ' · ' + details(m)}
                checked={picked.includes(m.id)}
                onChange={(e) => {
                  if (!e.target.checked && leaderId === m.id) lead('')
                  pick(e.target.checked ? [...picked, m.id] : picked.filter((id) => id !== m.id))
                }}
              />
            ))}
          </div>
        ) : (
          <p className="mx-empty">검색한 구성원이 없어요.</p>
        )}
      </fieldset>
      <label htmlFor="mx-group-leader">
        그룹장
        <Select
          id="mx-group-leader"
          value={leader}
          onChange={(e) => lead(e.target.value)}
          disabled={!chosen.length}
        >
          <option value="">지정하지 않음</option>
          {chosen.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName} · {details(m)}
            </option>
          ))}
        </Select>
      </label>
      <Notice>모든 구성원이 주소록에서 이 그룹을 볼 수 있어요. 소속과 권한은 그대로 유지돼요.</Notice>
      {alertFor(error)}
      {error && (
        <Button variant="secondary" onClick={refresh}>
          닫고 최신 정보 확인
        </Button>
      )}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={cancel}>
          취소
        </Button>
        <Button type="submit" loading={busy}>
          {group ? '저장' : '만들기'}
        </Button>
      </div>
    </form>
  )
}

export function GroupDelete({
  group,
  client,
  busy,
  error,
  save,
  cancel,
  refresh,
}: {
  group: Group
  client: Client
  busy: boolean
  error: string
  save: (job: () => Promise<unknown>, message: string) => void
  cancel: () => void
  refresh: () => void
}) {
  return (
    <form
      className="mx-form"
      onSubmit={submitted(() =>
        save(
          () => client.request('/admin/groups/' + group.id, { method: 'DELETE', etag: group.etag }),
          '그룹을 삭제했어요.',
        ),
      )}
    >
      <p>
        <b>{group.name}</b> · 구성원 {group.memberIds.length}명
      </p>
      <p>주소록에서 그룹이 사라져요. 기존 대화방과 구성원의 소속, 권한은 유지돼요.</p>
      {alertFor(error)}
      {error && (
        <Button variant="secondary" onClick={refresh}>
          닫고 최신 정보 확인
        </Button>
      )}
      <div className="mx-actions">
        <Button variant="secondary" disabled={busy} onClick={cancel}>
          취소
        </Button>
        <Button type="submit" variant="danger" loading={busy}>
          삭제
        </Button>
      </div>
    </form>
  )
}
