import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconTile, Modal, SearchField, Tabs } from '@mingle/ui'
import { ChevronRight, Pencil, UserRoundCheck } from 'lucide-react'
import { useState } from 'react'
import { StatusBadge } from './controls'
import { MemberAvatar } from './photos'

type Member = Schema['AdminMember']
type Team = Schema['Team']
export type CatalogKind = 'titles' | 'ranks' | 'userTypes'
export const catalogLabels: Record<CatalogKind, string> = {
  titles: '직책',
  ranks: '직급',
  userTypes: '사용자 유형',
}
const hints: Record<CatalogKind, string> = {
  titles: '직책은 주소록과 프로필에서 모든 구성원에게 보여요.',
  ranks: '직급별 인원수만 표시해요. 개인별 직급은 권한이 있는 인사 담당자가 확인해요.',
  userTypes: '구성원별 유형은 관리자와 인사 담당자만 볼 수 있어요.',
}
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
  initialKind,
  members,
  teams,
  onEdit,
  editable,
  onMember,
}: {
  catalog: Schema['Catalog']
  initialKind: CatalogKind
  members: Member[]
  teams: Team[]
  onEdit: (list: CatalogKind) => void
  editable: (member: Member) => boolean
  onMember: (member: Member) => void
}) {
  const [kind, setKind] = useState(initialKind)
  const [open, setOpen] = useState<string>()
  const label = catalogLabels[kind]
  const list = catalog[kind]
  const count = (value: string) => {
    const usage = catalog.usage?.[kind]
    return usage && Object.hasOwn(usage, value) ? usage[value] : 0
  }
  const people = open === undefined ? [] : holders(kind, open, members)
  const teamMap = new Map(teams.map((team) => [team.id, team.name]))
  const names = (ids: string[]) =>
    ids
      .map((id) => teamMap.get(id))
      .filter(Boolean)
      .join(' · ') || '소속 없음'
  const [query, search] = useState('')
  const [limit, show] = useState(20)
  const filtered = people.filter((m) =>
    (m.displayName + ' ' + names(m.teamIds)).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const close = () => {
    setOpen(undefined)
    search('')
    show(20)
  }
  return (
    <section className="ma-card ma-catalog" aria-labelledby="ma-catalog-title">
      <div className="mx-row">
        <h2 id="ma-catalog-title">
          <IconTile icon={UserRoundCheck} size="section" />
          직책·직급·유형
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
        <div className="mx-list ma-catalog-rows">
          {list.map((value, index) => {
            const content = (
              <>
                <small className="mx-muted">{index + 1}</small>
                <strong className="mx-grow">{value}</strong>
                <Badge>{count(value)}명</Badge>
              </>
            )
            return kind === 'ranks' ? (
              <div key={value}>{content}</div>
            ) : (
              <button
                type="button"
                key={value}
                aria-label={value + ' 구성원 ' + count(value) + '명 보기'}
                onClick={() => setOpen(value)}
              >
                {content}
                <ChevronRight size={16} />
              </button>
            )
          })}
        </div>
      ) : (
        <EmptyState icon={UserRoundCheck} title={label + '이 없어요'} />
      )}
      {open !== undefined && (
        <Modal
          open
          title={`${open} · ${people.length}명`}
          onOpenChange={(next) => {
            if (!next) close()
          }}
        >
          <div className="mx-form">
            <SearchField
              label="구성원 검색"
              placeholder="이름 또는 조직 검색"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                show(20)
              }}
            />
            {filtered.length ? (
              <div className="mx-list ma-members">
                {filtered.slice(0, limit).map((m, index) => (
                  <div key={m.id}>
                    <MemberAvatar
                      memberId={m.id}
                      name={m.displayName}
                      size={39}
                      tone={(['lilac', 'blue', 'rose', 'mint', 'peach'] as const)[index % 5]}
                    />
                    <div className="mx-grow">
                      <b>{m.displayName}</b>{' '}
                      <StatusBadge
                        name={
                          m.status === 'suspended'
                            ? '정지'
                            : m.temporaryExpired
                              ? '재발급 필요'
                              : m.firstLogin
                                ? '첫 로그인 대기'
                                : '사용 중'
                        }
                      />
                      <small>{names(m.teamIds)}</small>
                    </div>
                    {editable(m) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          close()
                          onMember(m)
                        }}
                      >
                        구성원 관리
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={UserRoundCheck}
                title={query.trim() ? '검색 결과가 없어요' : '이 항목을 쓰는 구성원이 없어요'}
              />
            )}
            {filtered.length > limit && (
              <>
                <small className="mx-muted">
                  {filtered.length}명 중 {limit}명 표시
                </small>
                <Button variant="secondary" onClick={() => show(limit + 20)}>
                  더 보기
                </Button>
              </>
            )}
            <div className="mx-actions">
              <Button onClick={close}>닫기</Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
