import { useCallback, useState } from 'react'
import type { Schema } from '@mingle/contracts'
import { ChevronRight, FileText, FolderOpen, Logs, Search } from 'lucide-react'
import { Tabs, Badge, Button, EmptyState, IconTile, Modal, SearchField, Select, toast } from '@mingle/ui'
import { ApiError, type Client } from './api'
import { downloadFile } from './files'
import { OwnerEditor } from './platform-edit'
import { type Collection, collections, facts, groups, results, summary } from './platform-records'
import { Loading, StatusBadge, stamp, useLoad, useReturnRefresh } from './controls'
import { dayAt, todayIn } from './workspace-data'

const activityLabels = {
  login: '로그인',
  logout: '로그아웃',
  passwordChanged: '비밀번호 변경',
  otherSessionsEnded: '다른 기기 로그아웃',
  otpRegistered: '인증 앱 등록',
  recoveryCodeUsed: '복구 코드 사용',
  otpReset: '인증 앱 초기화',
  tenantCreated: '고객사 등록',
  tenantEdited: '고객사 수정',
  tenantSuspended: '운영 정지',
  tenantResumed: '운영 재개',
  tenantRecovered: '최고관리자 복구',
  tenantSelectionDenied: '회사 자료 열람',
  accessStarted: '회사 자료 열람',
  modified: '변경',
  downloaded: '내려받기',
} satisfies Record<Schema['OwnerActivity']['action'], string>
const everyone = '모든 고객사'
// The operator belongs to no company, so the log keeps the service's own time zone.
const logZone = 'Asia/Seoul'

function Facts({ items, start }: { items: ReturnType<typeof facts>; start?: boolean }) {
  return (
    <dl className={start ? 'mx-facts mx-facts-start' : 'mx-facts'}>
      {items.map(([label, value]) => {
        const lines = [value].flat().filter(Boolean)
        return (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="mx-wrap">{lines.length ? lines.join('\n') : '없음'}</dd>
          </div>
        )
      })}
    </dl>
  )
}
export function Activity({
  client,
  tenants,
  revision,
}: {
  client: Client
  tenants: Schema['Tenant'][]
  revision: number
}) {
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => {
        const today = todayIn(logZone)
        const params = new URLSearchParams({ from: dayAt(today, -29), to: dayAt(today, 1) })
        return client.list<Schema['OwnerActivity']>('/platform/audit?' + params.toString(), { signal })
      },
      [client],
    ),
    { keepOnReload: true, revision: String(revision) },
  )
  const [result, filter] = useState('전체')
  const [tenant, pick] = useState('')
  const visible = data?.filter(
    (item) => (result === '전체' || results[item.result] === result) && (!tenant || item.tenantId === tenant),
  )
  const filtered = result !== '전체' || !!tenant

  const [selected, inspect] = useState<string>()
  const detail = visible?.find((item) => item.id === selected)
  const company = (item: Schema['OwnerActivity']) =>
    tenants.find((t) => t.id === item.tenantId)?.name ?? '플랫폼'
  const kinds = (item: Schema['OwnerActivity']) => item.collections?.map((key) => collections[key]).join(', ')
  const action = (item: Schema['OwnerActivity']) =>
    activityLabels[item.action] +
    (item.action !== 'accessStarted' && item.collections ? ' · ' + kinds(item) : '')
  const badge = (item: Schema['OwnerActivity']) => <StatusBadge name={results[item.result]} />
  return (
    <div className="ma-card">
      <div className="mx-row">
        <p className="mx-muted">최근 30일 · {logZone}</p>
        <div className="mx-inline ma-log-filters">
          <Select compact aria-label="고객사" value={tenant} onChange={(e) => pick(e.target.value)}>
            <option value="">{everyone}</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Tabs
            label="처리 결과"
            items={['전체', ...Object.values(results)]}
            active={result}
            onChange={filter}
          />
        </div>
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
                <time dateTime={item.at}>{stamp(item.at, logZone)}</time>
                <span>{company(item)}</span>
              </span>
              <strong>
                {action(item)}
                {item.reason && <small>{item.reason}</small>}
              </strong>
              {badge(item)}
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={filtered ? Search : Logs}
          title={filtered ? '검색 결과가 없어요' : '운영 기록이 없어요'}
        />
      )}
      <Modal title="운영 기록 상세" open={!!detail} width="narrow" onOpenChange={() => inspect(undefined)}>
        {detail && (
          <div className="mx-form">
            <div className="mx-row">
              <h3>{action(detail)}</h3>
              {badge(detail)}
            </div>
            <Facts
              items={[
                ['처리 일시', `${stamp(detail.at, logZone)} (${logZone})`],
                ['고객사', company(detail)],
                ['처리자', '본인 · 플랫폼 운영자'],
                ...(detail.reason ? [['사유', detail.reason] as [string, string]] : []),
              ]}
            />
            <div className="mx-actions">
              <Button onClick={() => inspect(undefined)}>확인</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

const editable = ['members', 'teams', 'tasks', 'events', 'records', 'contracts']
type RecordsProps = {
  client: Client
  scope: string
  zone: string
  expired: () => void
}
export function ScopedData({ client, scope, zone, expired }: RecordsProps) {
  const [group, open] = useState('구성원')
  const [collection, choose] = useState<Collection>('members')
  const [roomId, select] = useState<string>()
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        try {
          const rows = await client.list<Schema['OwnerRecord']>(
            '/platform/data/' + collection + (roomId ? '?roomId=' + encodeURIComponent(roomId) : ''),
            { scope, signal },
          )
          // Looking at the audit adds to it, so the next page can begin with a row already listed.
          const seen = new Set<string>()
          return rows.filter(
            (row) => row.collection === collection && !seen.has(row.id) && Boolean(seen.add(row.id)),
          )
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
  useReturnRefresh(reload, !edit)
  function show(key: Collection, room?: string) {
    choose(key)
    select(room)
    search('')
    report('')
  }
  const words = query.trim().toLowerCase()
  const filtered = words
    ? data?.filter((item) => summary(item, zone).join(' ').toLowerCase().includes(words))
    : data
  return (
    <>
      {edit && (
        <OwnerEditor
          row={edit}
          target={
            edit.collection === 'members'
              ? edit.value.displayName + ' · ' + edit.value.email
              : summary(edit, zone)[0]
          }
          title={collections[collection]}
          client={client}
          scope={scope}
          zone={zone}
          expired={expired}
          close={() => selectEdit(undefined)}
          saved={() => {
            selectEdit(undefined)
            toast.success('변경을 반영하고 운영 기록에 남겼어요.')
            reload()
          }}
        />
      )}
      <div className="ma-data-bar">
        <div className="ma-data-tabs">
          <Tabs
            label="자료 묶음"
            items={Object.keys(groups)}
            active={group}
            onChange={(name) => {
              open(name)
              show(groups[name][0])
            }}
          />
        </div>
        <div className="ma-data-find">
          <Select
            compact
            aria-label="자료 종류"
            value={roomId ? 'selectedRoom' : collection}
            onChange={(e) => show(e.target.value as Collection)}
          >
            {roomId && (
              <option value="selectedRoom" disabled>
                선택한 대화방 메시지
              </option>
            )}
            {groups[group].map((key) => (
              <option key={key} value={key}>
                {collections[key]}
              </option>
            ))}
          </Select>
          {filtered && <Badge tone="neutral">{filtered.length}건</Badge>}
          <SearchField
            label="회사 자료 검색"
            placeholder="검색"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
      </div>
      {issue && <p role="alert">{issue}</p>}
      {!filtered ? (
        <Loading error={error} reload={reload} />
      ) : filtered.length ? (
        <div className="mx-list ma-records">
          {filtered.map((item) => {
            const [title, detail, extra] = summary(item, zone)
            return (
              <div key={item.id}>
                <IconTile icon={FileText} size="section" tone="blue" />
                <div className="mx-grow">
                  <strong>{title}</strong>
                  {detail && <small>{detail}</small>}
                  {extra && <small>{extra}</small>}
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
                {editable.includes(collection) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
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
                  <Button variant="secondary" size="sm" onClick={() => show('messages', item.id)}>
                    메시지 보기
                  </Button>
                )}
                <details>
                  <summary>기록 상세</summary>
                  <Facts start items={facts(item, zone)} />
                </details>
              </div>
            )
          })}
        </div>
      ) : (
        <EmptyState
          icon={words ? Search : FolderOpen}
          title={words ? '검색 결과가 없어요' : '기록이 없어요'}
        />
      )}
    </>
  )
}
