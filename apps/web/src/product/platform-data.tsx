import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { themes } from '@mingle/themes'
import { ChevronRight, FileText, FolderOpen, Logs, Search } from 'lucide-react'
import { Tabs, Badge, Button, EmptyState, IconTile, Modal, SearchField, Select, toast } from '@mingle/ui'
import { ApiError, type Client } from './api'
import { dates, duration } from './staff-common'
import { downloadFile } from './files'
import { OwnerEditor } from './platform-edit'
import { Loading, roleLabel, stamp, useLoad, useReturnRefresh } from './controls'
import { dayLabel, zoneLabel } from './workspace-data'

const collections = {
  members: '구성원',
  profiles: '프로필',
  teams: '팀',
  invitations: '이전 초대 기록',
  settings: '회사 설정',
  rooms: '대화방',
  messages: '메시지',
  projects: '프로젝트',
  tasks: '업무',
  events: '일정',
  approvals: '결재 문서',
  delegations: '결재 위임',
  shifts: '근무 기록',
  correctionRequests: '정정 요청',
  corrections: '정정 이력',
  leaves: '휴가 신청',
  leaveEntries: '휴가 원장',
  records: '인사 정보',
  history: '발령 이력',
  contracts: '계약 문서',
  attachments: '첨부 파일',
  workPolicies: '근무 정책',
  leavePolicies: '휴가 정책',
  approvalPolicies: '결재 정책',
  notifications: '알림',
  audit: '회사 감사',
} satisfies Record<Schema['Collection'], string>
type Collection = keyof typeof collections
const labels: Partial<Record<Schema['Collection'], string>> = collections
const activityLabels = {
  login: '로그인',
  logout: '로그아웃',
  passwordChanged: '비밀번호 변경',
  otherSessionsEnded: '다른 기기 로그아웃',
  tenantCreated: '고객사 등록',
  tenantSelectionDenied: '회사 선택 거부',
  accessStarted: '접근 시작',
  listed: '목록 조회',
  viewed: '열람',
  downloaded: '내려받기',
  modified: '변경',
  tenantSuspended: '회사 정지',
  tenantResumed: '회사 재개',
  accessEnded: '접근 종료',
}
const results = { allowed: '성공', denied: '거부', failed: '실패' }
export function Activity({
  client,
  scope,
  tenants,
  revision,
}: {
  client: Client
  scope?: string
  tenants: Schema['Tenant'][]
  revision: number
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
    { keepOnReload: true, revision: String(revision) },
  )
  const [result, filter] = useState('전체')
  const visible = data?.filter((item) => result === '전체' || results[item.result] === result)

  const [selected, inspect] = useState<string>()
  const detail = visible?.find((item) => item.id === selected)
  const company = (item: Schema['OwnerActivity']) =>
    tenants.find((t) => t.id === item.tenantId)?.name ?? '플랫폼'
  const action = (item: Schema['OwnerActivity']) =>
    activityLabels[item.action] +
    ('collection' in item && item.collection ? ' · ' + (labels[item.collection] ?? item.collection) : '')
  const badge = (item: Schema['OwnerActivity']) => (
    <Badge tone={item.result === 'allowed' ? 'success' : 'rose'}>{results[item.result]}</Badge>
  )
  return (
    <div className="ma-card">
      <div className="mx-row">
        <p className="mx-muted">최근 30일 · UTC 기준</p>
        <Tabs
          label="처리 결과"
          items={['전체', ...Object.values(results)]}
          active={result}
          onChange={filter}
        />
      </div>
      {!visible ? (
        <Loading error={error} reload={reload} />
      ) : visible.length ? (
        <div className="ma-log">
          <div className="ma-log-head" aria-hidden>
            <span>처리 일시</span>
            <span>고객사</span>
            <span>처리 내용</span>
            <span>처리 결과</span>
          </div>
          {visible.map((item) => (
            <button type="button" className="ma-log-row" key={item.id} onClick={() => inspect(item.id)}>
              <span className="ma-log-source">
                <time dateTime={item.at}>{stamp(item.at, 'UTC')}</time>
                <span>{company(item)}</span>
              </span>
              <strong>{action(item)}</strong>
              {badge(item)}
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={result === '전체' ? Logs : Search}
          title={result === '전체' ? '운영 기록이 없어요' : '검색 결과가 없어요'}
        />
      )}
      <Modal title="운영 기록 상세" open={!!detail} width="narrow" onOpenChange={() => inspect(undefined)}>
        {detail && (
          <div className="mx-form">
            <div className="mx-row">
              <h3>{action(detail)}</h3>
              {badge(detail)}
            </div>
            <dl className="mx-facts">
              <div>
                <dt>처리 일시</dt>
                <dd>{stamp(detail.at, 'UTC')} · UTC</dd>
              </div>
              <div>
                <dt>고객사</dt>
                <dd>{company(detail)}</dd>
              </div>
              <div>
                <dt>처리자</dt>
                <dd>본인 · 플랫폼 운영자</dd>
              </div>
              <div>
                <dt>기록 번호</dt>
                <dd>{detail.id}</dd>
              </div>
            </dl>
            <div className="mx-actions">
              <Button onClick={() => inspect(undefined)}>확인</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

const phase = {
  draft: '임시 저장',
  pending: '검토 중',
  approved: '승인',
  rejected: '반려',
  withdrawn: '회수',
  systemClosed: '종료',
}
function project(row: Schema['OwnerRecord'], zone: string): [string, ...(string | undefined)[]] {
  const when = (value: string) => stamp(value, zone)
  switch (row.collection) {
    case 'members':
      return [
        row.value.displayName,
        row.value.email + ' · ' + roleLabel(row.value.roles),
        row.value.status === 'departed'
          ? '퇴사'
          : row.value.status === 'suspended'
            ? '정지'
            : row.value.firstLogin
              ? '첫 로그인 대기'
              : row.value.owner
                ? '최고관리자'
                : '활성',
      ]
    case 'profiles':
      return [row.value.displayName, row.value.title, row.value.workEmail]
    case 'teams':
      return [
        row.value.name,
        row.value.parentId ? '상위 팀 · ' + (row.parentName ?? '확인 불가') : '회사 직속',
      ]
    case 'invitations':
      return [
        row.value.email,
        roleLabel(row.value.roles) +
          ' · ' +
          { pending: '대기', revoked: '취소', accepted: '수락', expired: '만료' }[row.value.status],
        '만료 ' + when(row.value.expiresAt),
      ]
    case 'settings':
      return [themes[row.value.theme].name, zoneLabel(row.value.timeZone)]
    case 'rooms':
      return [
        row.value.name,
        (row.value.kind === 'direct' ? '1:1 대화' : '그룹 대화') + ' · ' + row.value.memberIds.length + '명',
      ]
    case 'messages':
      return row.value.deleted
        ? ['삭제된 메시지']
        : [row.value.body, when(row.value.createdAt) + ' · 작성자 ' + (row.senderName ?? '확인 불가')]
    case 'projects':
      return [row.value.name, row.teamName ?? '팀 확인 불가', row.value.archived ? '보관됨' : undefined]
    case 'tasks':
      return [
        row.value.title,
        { todo: '할 일', doing: '진행 중', done: '완료' }[row.value.status] +
          (row.value.dueOn ? ' · 마감 ' + dayLabel(row.value.dueOn) : ''),
        row.value.description,
      ]
    case 'events':
      return [
        row.value.title,
        when(row.value.startsAt) + ' ~ ' + when(row.value.endsAt),
        row.value.cancelledAt ? '일정 취소 · ' + when(row.value.cancelledAt) : undefined,
      ]
    case 'approvals':
      return [
        row.value.title,
        row.value.leave?.cancelledAt ? '휴가 취소' : phase[row.value.state],
        row.value.body,
      ]
    case 'delegations':
      return [
        row.value.revoked ? '철회된 위임' : '결재 위임',
        when(row.value.fromTime) + ' ~ ' + when(row.value.toTime),
      ]
    case 'shifts':
      return [
        '출근 ' + when(row.value.effectiveStartedAt ?? row.value.startedAt),
        row.value.endedAt
          ? '퇴근 ' + when(row.value.effectiveEndedAt ?? row.value.endedAt)
          : row.value.missed
            ? '퇴근 기록 없음'
            : '근무 중',
        row.memberName ?? '구성원 확인 불가',
      ]
    case 'corrections':
      return ['근태 정정 · ' + when(row.value.decidedAt), row.value.reason]
    case 'correctionRequests':
      return [phase[row.value.status] + ' · ' + when(row.value.requestedAt), row.value.reason]
    case 'leaves':
      return [
        (row.value.cancelledAt ? '휴가 취소' : phase[row.value.state]) +
          ' · ' +
          (row.value.leaveTypeName ?? '이전 정책 휴가'),
        when(row.value.period.startsAt) + ' ~ ' + when(row.value.period.endsAt),
        row.value.reason,
      ]
    case 'leaveEntries':
      return [
        (row.value.leaveTypeName ?? '이전 정책 휴가') +
          (row.value.kind === 'refund' ? ' 취소 복원' : '') +
          ' · ' +
          duration(row.value.minutes),
        dates(row.value.fromDate, row.value.untilDate),
        row.value.reason,
      ]
    case 'records':
      return [
        row.value.employeeNumber + ' · ' + row.value.department,
        row.value.position,
        '입사 ' + dayLabel(row.value.joinedOn, true),
      ]
    case 'history':
      return [
        dayLabel(row.value.effectiveFrom, true) + ' · ' + row.value.changes.length + '개 항목 변경',
        row.value.reason,
        when(row.value.at),
      ]
    case 'contracts':
      return [
        row.value.title + ' · v' + row.value.version,
        dayLabel(row.value.validFrom, true) +
          ' ~ ' +
          (row.value.validTo ? dayLabel(row.value.validTo, true) : '종료일 없음'),
        row.value.reason,
      ]
    case 'attachments':
      return [
        row.value.name,
        Math.ceil(row.value.sizeBytes / 1024) + ' KB',
        { clean: '내려받기 가능', quarantined: '확인 중', rejected: '차단됨' }[row.value.state],
      ]
    case 'workPolicies':
    case 'leavePolicies':
    case 'approvalPolicies':
      return [
        collections[row.collection] + ' · v' + row.value.version,
        '적용일 ' + dayLabel(row.value.effectiveFrom, true),
      ]
    case 'notifications':
      return [
        {
          message: '대화',
          task: '업무',
          approval: '전자결재',
          calendar: '일정',
          policy: '정책',
          correction: '근태 정정',
        }[row.value.kind],
        when(row.value.createdAt),
        row.value.read ? '읽음' : '읽지 않음',
      ]
    case 'audit':
      return [
        (row.value.action === 'tenantSuspended' || row.value.action === 'tenantResumed'
          ? activityLabels[row.value.action]
          : row.value.action) +
          ' · ' +
          results[row.value.result],
        when(row.value.at) +
          ' · ' +
          { member: '구성원', owner: '운영자', system: '시스템' }[row.value.actorType],
        row.value.reason,
      ]
    default:
      return ['표시할 수 없는 자료예요.']
  }
}

type RecordsProps = {
  settingsChanged: () => void
  client: Client
  scope: string
  zone: string
  expired: () => void
}
function Records({
  settingsChanged,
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
    { keepOnReload: true },
  )
  const [query, search] = useState('')
  const [edit, selectEdit] = useState<Schema['OwnerRecord']>()
  const [issue, report] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const focused = useRef(false)
  useLayoutEffect(() => {
    if (!heading.current || focused.current || !window.matchMedia('(max-width: 760px)').matches) return
    focused.current = true
    heading.current.focus({ preventScroll: true })
    heading.current.scrollIntoView({ block: 'center' })
  }, [data])
  useReturnRefresh(reload, !edit)
  if (!data) return <Loading error={error} reload={reload} />
  const filtered = query.trim()
    ? data.filter((item) => project(item, zone).join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    : data
  return (
    <>
      {edit && (
        <OwnerEditor
          row={edit}
          target={
            edit.collection === 'members'
              ? edit.value.displayName + ' · ' + edit.value.email
              : project(edit, zone)[0]
          }
          title={collections[collection]}
          client={client}
          scope={scope}
          expired={expired}
          close={() => selectEdit(undefined)}
          saved={() => {
            selectEdit(undefined)
            if (edit.collection === 'settings') settingsChanged()
            toast.success('변경을 반영하고 운영 기록에 남겼어요.')
            reload()
          }}
        />
      )}
      {issue && <p role="alert">{issue}</p>}
      <div className="mx-row">
        <h3 ref={heading} tabIndex={-1}>
          {roomId ? '선택한 대화방 메시지' : collections[collection]}{' '}
          <Badge tone="neutral">{filtered.length}건</Badge>
        </h3>
        <SearchField label="회사 자료 검색" value={query} onChange={(e) => search(e.target.value)} />
      </div>
      {filtered.length ? (
        <div className="mx-list">
          {filtered.map((item) => {
            const [title, detail, extra] = project(item, zone)
            return (
              <div key={item.id}>
                <IconTile icon={FileText} size="section" tone="blue" />
                <div className="mx-grow">
                  <strong>{title}</strong>
                  {detail && <small>{detail}</small>}
                  {extra && <small>{extra}</small>}
                  <details>
                    <summary>기록 상세</summary>
                    <pre>{JSON.stringify(item.value, null, 2)}</pre>
                  </details>
                </div>
                {item.collection === 'attachments' && item.value.state === 'clean' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      report('')
                      void downloadFile(client, item.value, scope).catch((e) => {
                        if (e instanceof ApiError && e.code === 'SCOPE_EXPIRED') expired()
                        else report(e.message)
                      })
                    }}
                  >
                    내려받기
                  </Button>
                )}
                {[
                  'members',
                  'teams',
                  'tasks',
                  'events',
                  'settings',
                  'records',
                  'contracts',
                  'workPolicies',
                  'leavePolicies',
                  'approvalPolicies',
                ].includes(collection) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      (collection.endsWith('Policies') && item.id !== data[0]?.id) ||
                      (item.collection === 'events' && Boolean(item.value.cancelledAt)) ||
                      (item.collection === 'members' &&
                        (item.value.owner || item.value.status === 'departed'))
                    }
                    onClick={() => {
                      selectEdit(item)
                    }}
                  >
                    수정
                  </Button>
                )}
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
        <EmptyState
          icon={query.trim() ? Search : FolderOpen}
          title={query.trim() ? '검색 결과가 없어요' : '기록이 없어요'}
        />
      )}
    </>
  )
}
export function ScopedData(props: RecordsProps) {
  const [collection, choose] = useState<Collection>()
  const [roomId, select] = useState<string>()
  function show(key: Collection) {
    choose(key)
    select(undefined)
  }
  const choices = Object.keys(collections) as Collection[]
  return (
    <>
      <div className="ma-scoped-select">
        <Select
          compact
          aria-label="자료 종류"
          value={roomId ? 'selectedRoom' : (collection ?? '')}
          onChange={(e) => show(e.target.value as Collection)}
        >
          <option value="" disabled>
            자료 종류 선택
          </option>
          {roomId && (
            <option value="selectedRoom" disabled>
              선택한 대화방 메시지
            </option>
          )}
          {choices.map((key) => (
            <option key={key} value={key}>
              {collections[key]}
            </option>
          ))}
        </Select>
      </div>
      <div className="mx-inline ma-data-tabs">
        {choices
          .filter((key) => ['rooms', 'tasks', 'teams', 'records', 'contracts'].includes(key))
          .map((key) => (
            <Button
              key={key}
              variant={key === collection ? 'primary' : 'secondary'}
              aria-pressed={key === collection}
              onClick={() => show(key)}
            >
              {collections[key]}
            </Button>
          ))}
      </div>
      {collection && (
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
      )}
    </>
  )
}
