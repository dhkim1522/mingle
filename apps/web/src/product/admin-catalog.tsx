import type { Schema } from '@mingle/contracts'
import { Avatar, Badge, Button, DataTable, IconTile, Modal, Tabs } from '@mingle/ui'
import { BriefcaseBusiness, ChevronRight, IdCard, Pencil, UserRoundCheck } from 'lucide-react'
import { useState } from 'react'

type Member = Schema['AdminMember']
type Team = Schema['Team']
export type CatalogKind = 'titles' | 'ranks' | 'userTypes'
export const catalogLabels: Record<CatalogKind, string> = {
  titles: '직책',
  ranks: '직급',
  userTypes: '사용자 유형',
}
const hints: Record<CatalogKind, string> = {
  titles: '주소록과 프로필에 공개돼요. 팀 안에서 맡은 역할이에요.',
  ranks: '인사 정보에만 기록돼요. 순서가 높낮이를 뜻해요.',
  userTypes: '인사 정보와 관리자 화면에만 보여요. 계정 권한은 바뀌지 않아요.',
}
const icons = { titles: UserRoundCheck, ranks: BriefcaseBusiness, userTypes: IdCard }
const kinds = Object.keys(catalogLabels) as CatalogKind[]

// 직급 belongs to HR records, so admins see only how many people use each entry.
function holders(kind: CatalogKind, value: string, members: Member[]) {
  if (kind === 'ranks') return []
  return members.filter(
    (m) => m.status !== 'departed' && (kind === 'titles' ? m.contact?.title : m.userType) === value,
  )
}

export function CatalogView({
  catalog,
  members,
  teams,
  onEdit,
  onMember,
}: {
  catalog: Schema['Catalog']
  members: Member[]
  teams: Team[]
  onEdit: (list: CatalogKind) => void
  onMember: (member: Member) => void
}) {
  const [kind, setKind] = useState<CatalogKind>('titles')
  const [open, setOpen] = useState<string>()
  const label = catalogLabels[kind]
  const list = catalog[kind]
  const count = (value: string) => catalog.usage?.[kind][value] ?? 0
  const people = open === undefined ? [] : holders(kind, open, members)
  const names = (ids: string[]) =>
    teams
      .filter((t) => ids.includes(t.id))
      .map((t) => t.name)
      .join(' · ') || '소속 없음'
  return (
    <section className="ma-card ma-catalog" aria-labelledby="ma-catalog-title">
      <div className="mx-row">
        <h2 id="ma-catalog-title">
          <IconTile icon={icons[kind]} size="section" />
          {label} 목록
          <Badge>{list.length}개</Badge>
        </h2>
        <Button variant="secondary" onClick={() => onEdit(kind)}>
          <Pencil size={16} />
          목록 변경
        </Button>
      </div>
      <Tabs
        label="목록 종류"
        items={kinds.map((k) => catalogLabels[k])}
        active={label}
        onChange={(next) => setKind(kinds.find((k) => catalogLabels[k] === next) ?? 'titles')}
      />
      <p className="mx-muted">{hints[kind]}</p>
      {list.length ? (
        <DataTable
          caption={label + ' 목록'}
          columns={['순서', label, '사용 중', '구성원']}
          rows={list.map((value, index) => [
            index + 1,
            <b key="name">{value}</b>,
            count(value) + '명',
            kind === 'ranks' ? (
              <span key="hr" className="mx-muted">
                인사 관리
              </span>
            ) : (
              <Button
                key="open"
                size="sm"
                variant="ghost"
                aria-label={value + ' 구성원 보기'}
                onClick={() => setOpen(value)}
              >
                보기
                <ChevronRight size={16} />
              </Button>
            ),
          ])}
        />
      ) : (
        <p className="mx-empty">
          아직 정한 {label}이 없어요. 목록을 만들면 계정을 관리할 때 목록에서 골라요.
        </p>
      )}
      {open !== undefined && (
        <Modal
          open
          title={`${open} · ${people.length}명`}
          onOpenChange={(next) => {
            if (!next) setOpen(undefined)
          }}
        >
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
                    <b>{m.displayName}</b>{' '}
                    {m.status === 'suspended' ? (
                      <Badge tone="warning">정지</Badge>
                    ) : m.firstLogin ? (
                      <Badge tone="warning">첫 로그인 대기</Badge>
                    ) : null}
                    <small>{names(m.teamIds)}</small>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setOpen(undefined)
                      onMember(m)
                    }}
                  >
                    계정 관리
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="mx-empty">이 {label}을 쓰는 구성원이 없어요.</p>
          )}
        </Modal>
      )}
    </section>
  )
}
