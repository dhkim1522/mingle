import { useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { Badge, Button } from '@mingle/ui'
import { ApiError, type Client } from './api'
import { Loading, roleLabel, stamp, useLoad } from './controls'

const collections = {
  members: '구성원',
  profiles: '프로필',
  teams: '팀',
  invitations: '초대',
  settings: '회사 설정',
  rooms: '대화방',
  messages: '메시지',
  projects: '프로젝트',
  tasks: '업무',
  events: '일정',
  audit: '회사 감사',
} satisfies Partial<Record<Schema['Collection'], string>>
type Collection = keyof typeof collections
const labels: Partial<Record<Schema['Collection'], string>> = collections
const activityLabels = {
  login: '로그인',
  logout: '로그아웃',
  tenantCreated: '고객사 등록',
  tenantSelectionDenied: '회사 선택 거부',
  accessStarted: '접근 시작',
  listed: '목록 조회',
  viewed: '열람',
  downloaded: '다운로드',
  modified: '변경',
  accessEnded: '접근 종료',
}
const results = { allowed: '성공', denied: '거부', failed: '실패' }
export function Activity({
  client,
  scope,
  tenants,
}: {
  client: Client
  scope?: string
  tenants: Schema['Tenant'][]
}) {
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => {
        const now = Date.now()
        const utc = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10)
        const params = new URLSearchParams({ from: utc(-29), to: utc(1) })
        if (scope) params.set('scopeId', scope)
        return client.list<Schema['OwnerActivity']>('/platform/audit?' + params.toString(), { signal })
      },
      [client, scope],
    ),
  )
  return (
    <>
      <h2>{scope ? '직전 회사 접근 기록' : '플랫폼 운영 기록'}</h2>
      <p className="mx-muted">최근 30일 · UTC 기준</p>
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : data.length ? (
        <div className="mx-list">
          {data.map((item) => (
            <div key={item.id}>
              <div className="mx-grow">
                <strong>
                  {activityLabels[item.action]}
                  {'collection' in item && item.collection
                    ? ' · ' + (labels[item.collection] ?? item.collection)
                    : ''}
                </strong>
                <small>
                  {stamp(item.at, 'UTC')} · {tenants.find((t) => t.id === item.tenantId)?.name ?? '플랫폼'}
                </small>
              </div>
              <Badge tone={item.result === 'allowed' ? 'success' : 'warning'}>{results[item.result]}</Badge>
            </div>
          ))}
        </div>
      ) : (
        <p className="mx-empty">운영 기록이 없습니다.</p>
      )}
    </>
  )
}

function project(row: Schema['OwnerRecord'], zone: string): [string, ...(string | undefined)[]] {
  const when = (value: string) => stamp(value, zone)
  switch (row.collection) {
    case 'members':
      return [
        row.value.displayName,
        row.value.email + ' · ' + roleLabel(row.value.roles),
        row.value.status === 'active' ? '활성' : '정지',
      ]
    case 'profiles':
      return [row.value.displayName, row.value.title, row.value.workEmail]
    case 'teams':
      return [row.value.name, row.value.parentId ? '상위 팀 ' + row.value.parentId : '회사 직속']
    case 'invitations':
      return [
        row.value.email,
        roleLabel(row.value.roles) +
          ' · ' +
          { pending: '대기', revoked: '취소', accepted: '수락', expired: '만료' }[row.value.status],
        '만료 ' + when(row.value.expiresAt),
      ]
    case 'settings':
      return [themes[row.value.theme].name, row.value.timeZone]
    case 'rooms':
      return [
        row.value.name,
        (row.value.kind === 'direct' ? '개인 대화' : '그룹 대화') + ' · ' + row.value.memberIds.length + '명',
      ]
    case 'messages':
      return row.value.deleted
        ? ['삭제된 메시지']
        : [row.value.body, when(row.value.createdAt) + ' · 작성자 ' + row.value.senderId]
    case 'projects':
      return [row.value.name, '팀 ' + row.value.teamId]
    case 'tasks':
      return [
        row.value.title,
        { todo: '할 일', doing: '진행 중', done: '완료' }[row.value.status] +
          (row.value.dueOn ? ' · 마감 ' + row.value.dueOn : ''),
        row.value.description,
      ]
    case 'events':
      return [row.value.title, when(row.value.startsAt) + ' – ' + when(row.value.endsAt)]
    case 'audit':
      return [
        row.value.action + ' · ' + results[row.value.result],
        when(row.value.at) +
          ' · ' +
          { member: '구성원', owner: '운영자', system: '시스템' }[row.value.actorType],
        row.value.reason,
      ]
    default:
      return ['표시할 수 없는 자료입니다.']
  }
}

type RecordsProps = { client: Client; scope: string; zone: string; expired: () => void }
function Records({
  client,
  scope,
  zone,
  expired,
  collection,
  roomId,
  openRoom,
}: RecordsProps & { collection: Collection; roomId?: string; openRoom: (id: string) => void }) {
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        try {
          const rows = await client.list<Schema['OwnerRecord']>(
            '/platform/data/' + collection + (roomId ? '?roomId=' + encodeURIComponent(roomId) : ''),
            { scope, signal },
          )
          return rows.filter((row) => row.collection === collection)
        } catch (e) {
          if (!signal.aborted && e instanceof ApiError && e.code === 'SCOPE_EXPIRED') expired()
          throw e
        }
      },
      [client, collection, scope, roomId, expired],
    ),
  )
  if (!data) return <Loading error={error} reload={reload} />
  return (
    <>
      <div className="mx-row">
        <h3>
          {collections[collection]} · {data.length}건
        </h3>
        <Button size="sm" variant="secondary" onClick={reload}>
          새로고침
        </Button>
      </div>
      {data.length ? (
        <div className="mx-list">
          {data.map((item) => {
            const [title, detail, extra] = project(item, zone)
            return (
              <div key={item.id}>
                <div className="mx-grow">
                  <strong>{title}</strong>
                  {detail && <small>{detail}</small>}
                  {extra && <small>{extra}</small>}
                  <details>
                    <summary>기록 상세</summary>
                    <pre>{JSON.stringify(item.value, null, 2)}</pre>
                  </details>
                </div>
                {collection === 'rooms' && (
                  <Button variant="secondary" size="sm" onClick={() => openRoom(item.id)}>
                    메시지 보기
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <p className="mx-empty">표시할 기록이 없습니다.</p>
      )}
    </>
  )
}
export function ScopedData(props: RecordsProps) {
  const [collection, choose] = useState<Collection>()
  const [roomId, select] = useState<string>()
  return (
    <>
      <div className="mx-inline">
        {(Object.keys(collections) as Collection[]).map((key) => (
          <Button
            key={key}
            variant={key === collection ? 'primary' : 'secondary'}
            aria-pressed={key === collection}
            onClick={() => {
              choose(key)
              select(undefined)
            }}
          >
            {collections[key]}
          </Button>
        ))}
      </div>
      {roomId && <p>선택한 대화방의 메시지만 표시합니다.</p>}
      {collection ? (
        <Records
          {...props}
          key={collection + (roomId ?? '')}
          roomId={roomId}
          collection={collection}
          openRoom={(id) => {
            select(id)
            choose('messages')
          }}
        />
      ) : (
        <p className="mx-empty">열람할 자료 유형을 선택하세요. 조회 내역은 운영 기록에 남습니다.</p>
      )}
    </>
  )
}
