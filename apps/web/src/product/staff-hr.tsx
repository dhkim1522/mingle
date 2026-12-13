import type { Schema } from '@mingle/contracts'
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Notice,
  SearchField,
  Select,
  Tabs,
} from '@mingle/ui'
import { BriefcaseBusiness, ChevronRight, Clock3, PencilLine, RefreshCw, UsersRound } from 'lucide-react'
import { useCallback, useRef, useState, type RefObject } from 'react'
import { Loading, read, stamp, submitted, useAction, useDiscardGuard, useLoad } from './controls'
import { Contracts } from './staff-contracts'
import { Ledger } from './staff-ledger'
import { useWrite } from './business-common'
import {
  type Correction,
  DateField,
  type MemberProps,
  type Person,
  problem,
  Readout,
  Reason,
  RequestCard,
  type StaffProps,
  Submit,
} from './staff-common'

const labels: Record<string, string> = {
  department: '부서',
  position: '직책',
  employeeNumber: '사번',
  joinedOn: '입사일',
  endedOn: '퇴사일',
}
function Editor({ person, client, saved, close }: MemberProps & { saved: () => void; close: () => void }) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const record = person.record
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const params = {
          employeeNumber: read(values, 'employeeNumber'),
          position: read(values, 'position'),
          department: read(values, 'department'),
          joinedOn: read(values, 'joinedOn'),
          endedOn: read(values, 'endedOn') || null,
          reason: read(values, 'reason'),
        }
        if (!params.employeeNumber || !params.position || !params.department || !params.reason) {
          action.setError('사번, 직책, 부서와 변경 사유를 모두 확인하세요.')
          return
        }
        if (params.endedOn && params.endedOn < params.joinedOn) {
          action.setError('퇴사일은 입사일보다 빠를 수 없어요.')
          return
        }
        try {
          if (record) {
            const body: Schema['HRPatch'] = { ...params, effectiveFrom: read(values, 'effectiveFrom') }
            await write('/hr/records/' + person.id, body, record.etag, 'PATCH')
          } else {
            const body: Schema['InitialHR'] = { ...params, memberId: person.id }
            await write('/hr/records', body)
          }
          saved()
        } catch (e) {
          action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title={record ? '발령·재직 정보 변경' : '인사 기록 등록'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" onChangeCapture={guard.markEdited} onSubmit={submit}>
        <p>
          <strong>{person.name}</strong> · {person.teams}
        </p>
        <label htmlFor="staff-number">
          사번
          <Input
            id="staff-number"
            name="employeeNumber"
            defaultValue={record?.employeeNumber}
            maxLength={100}
            required
          />
        </label>
        <div className="staff-pair">
          <label htmlFor="staff-dept">
            부서
            <Input
              id="staff-dept"
              name="department"
              defaultValue={record?.department}
              maxLength={100}
              required
            />
          </label>
          <label htmlFor="staff-position">
            직책
            <Input
              id="staff-position"
              name="position"
              defaultValue={record?.position}
              maxLength={100}
              required
            />
          </label>
        </div>
        <div className="staff-pair">
          <DateField name="joinedOn" label="입사일" value={record?.joinedOn} />
          <DateField name="endedOn" label="퇴사일 (선택)" value={record?.endedOn} required={false} />
        </div>
        {record && <DateField name="effectiveFrom" label="발령 적용일" />}
        <Reason label={record ? '변경 사유' : '등록 사유'} />
        <Notice>
          저장하면 인사 기록이 바로 바뀝니다. 팀 권한 변경과 계정 정지는 회사 관리자가 별도로 처리합니다.
        </Notice>
        <Submit label={record ? '변경 저장' : '인사 기록 등록'} {...action} refresh={close} />
      </form>
    </Modal>
  )
}

function RecordInfo({ client, session, person, actorName, edit }: MemberProps & { edit: () => void }) {
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const url = '/hr/records/' + person.id
        const [record, history] = await Promise.all([
          client.request<Schema['HRRecord']>(url, { signal }),
          client.list<Schema['History']>(url + '/history', { signal }),
        ])
        return { record, history }
      },
      [client, person.id],
    ),
  )
  if (!data) return <Loading error={error} reload={reload} />
  const { record, history } = data
  return (
    <>
      <section className="staff-panel">
        <div className="staff-row">
          <h3>인사 정보</h3>
          <Button variant="secondary" size="sm" onClick={edit}>
            <PencilLine size={16} />
            발령·재직 정보 변경
          </Button>
        </div>
        <Readout
          items={[
            ['사번', record.employeeNumber],
            ['부서', record.department],
            ['직책', record.position],
            ['입사일', record.joinedOn],
            ['퇴사일', record.endedOn ?? '미등록'],
          ]}
        />
      </section>
      <section className="staff-stack">
        <h3>인사 변경 이력</h3>
        {history.length ? (
          <div className="staff-list">
            {history.map((item) => (
              <article key={item.id} className="staff-stack staff-tight">
                <div className="staff-row">
                  <strong>{item.effectiveFrom} 적용</strong>
                  <small>
                    {stamp(item.at, session.timeZone)} · {actorName(item.actorId)}
                  </small>
                </div>
                <p>{item.reason}</p>
                <Readout
                  items={item.changes.map((c) => [
                    labels[c.field] ?? c.field,
                    (c.before ?? '미등록') + ' → ' + (c.after ?? '미등록'),
                  ])}
                />
              </article>
            ))}
          </div>
        ) : (
          <p className="staff-muted">변경 이력이 없습니다.</p>
        )}
      </section>
    </>
  )
}

function Profile(
  props: MemberProps & {
    reload: () => void
    saved: () => void
    heading: RefObject<HTMLHeadingElement | null>
    activeTab: string
    onTabChange: (value: string) => void
  },
) {
  const { person, reload, saved } = props
  const canRead = props.session.hrPermissions.includes('records')
  const canLeave = props.session.hrPermissions.includes('leave')
  const tabs = [...(canRead ? ['인사 정보', '계약 문서'] : []), ...(canLeave ? ['휴가 원장'] : [])]
  const tab = tabs.includes(props.activeTab) ? props.activeTab : tabs[0]
  const [editor, edit] = useState(false)
  const ready = !!person.record
  return (
    <div className="staff-stack">
      <div className="staff-inline">
        <Avatar name={person.name} size={44} />
        <div className="staff-grow">
          <h2 ref={props.heading} tabIndex={-1}>
            {person.name}
          </h2>
          <small>{person.teams}</small>
        </div>
        {canRead && (
          <Badge tone={ready ? 'neutral' : 'warning'}>{ready ? '등록 완료' : '인사 기록 미등록'}</Badge>
        )}
      </div>
      <Tabs label="구성원별 인사 메뉴" items={tabs} active={tab} onChange={props.onTabChange} />
      {tab === '휴가 원장' ? (
        <Ledger {...props} />
      ) : !ready ? (
        <EmptyState
          title="인사 기록을 먼저 등록하세요"
          description="등록 후 발령 이력과 계약 문서를 관리할 수 있습니다."
        >
          <Button onClick={() => edit(true)}>인사 기록 등록</Button>
        </EmptyState>
      ) : tab === '계약 문서' ? (
        <Contracts {...props} />
      ) : (
        <RecordInfo {...props} edit={() => edit(true)} />
      )}
      {editor && (
        <Editor
          {...props}
          close={() => {
            edit(false)
            reload()
          }}
          saved={() => {
            edit(false)
            saved()
          }}
        />
      )}
    </div>
  )
}

function Decision({
  client,
  session,
  request,
  name,
  approve,
  done,
}: StaffProps & {
  request: Correction
  name: string
  approve: boolean
  done: (message?: string) => void
}) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        if (!approve && !reason) {
          action.setError('반려 사유를 입력하세요.')
          return
        }
        const body: Schema['ReviewCorrection'] = approve
          ? { decision: 'approve', reason: reason || undefined }
          : { decision: 'reject', reason }
        try {
          await write('/hr/shift-corrections/' + request.id + '/decisions', body, request.etag)
          done(
            approve
              ? '정정을 승인했습니다. 기존 기록도 함께 보관합니다.'
              : '정정 요청을 반려했습니다. 기존 근무 시각이 유지됩니다.',
          )
        } catch (e) {
          action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title={approve ? '근태 정정 승인' : '근태 정정 반려'}
      onOpenChange={(v) => {
        if (!v && !action.busy) guard.request(() => done())
      }}
    >
      {guard.dialog}
      <form className="staff-form" onChangeCapture={guard.markEdited} onSubmit={submit}>
        <RequestCard request={request} zone={session.timeZone} person={name} />
        <Reason label={approve ? '처리 의견' : '반려 사유'} optional={approve} />
        <Submit
          label={approve ? '승인 확정' : '반려 확정'}
          {...action}
          danger={!approve}
          refresh={() => done()}
        />
      </form>
    </Modal>
  )
}

function Reviews(
  props: StaffProps & { correctionId?: string; people: Person[]; actorName: MemberProps['actorName'] },
) {
  const { session, client, people } = props
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Correction>('/hr/shift-corrections', { signal }),
      [client],
    ),
  )
  const [filter, select] = useState(props.correctionId ? 'linked' : 'pending')
  const [editor, open] = useState<{ request: Correction; name: string; approve: boolean }>()
  const [feedback, notify] = useState('')
  function done(message = '') {
    open(undefined)
    notify(message)
    reload()
  }
  const list =
    data?.filter((r) =>
      filter === 'linked' ? r.id === props.correctionId : filter === 'all' || r.status === filter,
    ) ?? []
  return (
    <div className="staff-stack">
      <div className="staff-row">
        <h2>근태 정정 검토</h2>
        <div className="staff-inline">
          <Select
            aria-label="근태 정정 처리 상태"
            value={filter}
            onChange={(event) => select(event.target.value)}
          >
            {props.correctionId && <option value="linked">알림에서 연 요청</option>}
            <option value="pending">검토 대기</option>
            <option value="approved">승인</option>
            <option value="rejected">반려</option>
            <option value="all">전체</option>
          </Select>
          <IconButton label="정정 요청 새로고침" onClick={() => done()}>
            <RefreshCw size={17} />
          </IconButton>
        </div>
      </div>
      <p className="staff-muted">담당 범위에 있는 구성원의 신청만 표시합니다. {session.timeZone} 기준</p>
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : list.length ? (
        <div className="staff-cards">
          {list.map((request) => {
            const person = people.find((p) => p.id === request.memberId)
            const name = person?.name ?? '이전 구성원'
            return (
              <RequestCard
                key={request.id}
                request={request}
                zone={session.timeZone}
                person={name}
                actorName={props.actorName}
              >
                {request.status === 'pending' &&
                  (session.membership.membershipId === request.memberId ? (
                    <Notice>본인 요청은 다른 인사 담당자가 처리해야 합니다.</Notice>
                  ) : (
                    <div className="staff-inline">
                      <Button variant="secondary" onClick={() => open({ request, name, approve: false })}>
                        반려
                      </Button>
                      <Button onClick={() => open({ request, name, approve: true })}>승인</Button>
                    </div>
                  ))}
              </RequestCard>
            )
          })}
        </div>
      ) : (
        <EmptyState
          title={filter === 'linked' ? '이 요청을 더 이상 볼 수 없습니다' : '정정 요청이 없습니다'}
        />
      )}
      {editor && <Decision {...props} {...editor} done={done} />}
    </div>
  )
}

export function HR(props: StaffProps & { correctionId?: string }) {
  const { client, session } = props
  const canRead = session.hrPermissions.includes('records')
  const canReview = session.hrPermissions.includes('attendance')
  const hasPeople = canRead || session.hrPermissions.includes('leave')
  const [tab, chooseTab] = useState(hasPeople && !(canReview && props.correctionId) ? '기록' : '정정')
  const [selection, select] = useState('')
  const [profileTab, setProfileTab] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const [query, search] = useState('')
  const [message, notify] = useState('')
  const teamScope = session.hrTeamIds.join('|')
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [members, teams, records] = await Promise.all([
          client.list<Schema['PublicMember']>('/members', { signal }),
          client.list<Schema['Team']>('/teams', { signal }),
          canRead ? client.list<Schema['HRRecord']>('/hr/records', { signal }) : [],
        ])
        const allowed = new Set(teamScope.split('|'))
        const rows: Person[] = members
          .filter((m) => session.hrAll || m.teamIds.some((id) => allowed.has(id)))
          .map((m) => ({
            id: m.id,
            name: m.displayName,
            teams:
              teams
                .filter((t) => m.teamIds.includes(t.id))
                .map((t) => t.name)
                .join(' · ') || '소속 팀 없음',
            record: records.find((r) => r.memberId === m.id),
          }))
        for (const record of records)
          if (!rows.some((person) => person.id === record.memberId)) {
            rows.push({
              id: record.memberId,
              name: '이전 구성원 · ' + record.employeeNumber,
              teams: record.department,
              record,
            })
          }
        const names = new Map(members.map((m) => [m.id, m.displayName]))
        return { rows, names }
      },
      [client, session.hrAll, teamScope, canRead],
    ),
  )
  const people = data?.rows
  const actorName = (id: string) => {
    if (id === 'platform') return '플랫폼 운영자'
    if (id === 'system') return '시스템'
    return data?.names.get(id) ?? people?.find((person) => person.id === id)?.name ?? '이전 구성원'
  }
  const list =
    people?.filter((p) =>
      [p.name, p.teams, p.record?.employeeNumber, p.record?.position]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ) ?? []
  const person = list.find((p) => p.id === selection) ?? list[0]
  const refresh = () => {
    notify('')
    reload()
  }
  return (
    <div className="staff-root">
      <div className="staff-content">
        <div className="staff-row">
          <div>
            <h2>{session.hrAll ? '회사 전체' : '담당 팀'} 인사</h2>
            <p className="staff-muted">담당하는 구성원의 정보만 표시됩니다.</p>
          </div>
          <div className="staff-inline">
            {hasPeople && (
              <Button
                aria-pressed={tab === '기록'}
                variant={tab === '기록' ? 'primary' : 'secondary'}
                onClick={() => chooseTab('기록')}
              >
                <UsersRound size={17} />
                {canRead ? '인사 기록' : '휴가 관리'}
              </Button>
            )}
            {canReview && (
              <Button
                aria-pressed={tab === '정정'}
                variant={tab === '정정' ? 'primary' : 'secondary'}
                onClick={() => chooseTab('정정')}
              >
                <Clock3 size={17} />
                근태 정정
              </Button>
            )}
          </div>
        </div>
        {!people ? (
          <Loading error={error} reload={reload} />
        ) : tab === '정정' ? (
          <Reviews {...props} people={people} actorName={actorName} />
        ) : (
          <>
            {message && <Notice tone="success">{message}</Notice>}
            <div className="staff-people">
              <section className="staff-directory">
                <div className="staff-row">
                  <h3>
                    <BriefcaseBusiness size={17} /> 구성원 {list.length}명
                  </h3>
                  <IconButton label="인사 기록 새로고침" onClick={refresh}>
                    <RefreshCw size={17} />
                  </IconButton>
                </div>
                <SearchField
                  label="담당 구성원 찾기"
                  placeholder={canRead ? '이름, 팀 또는 사번 검색' : '이름 또는 팀 검색'}
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    notify('')
                  }}
                />
                {!!list.length && (
                  <div className="staff-person-list">
                    {list.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        aria-pressed={person?.id === p.id}
                        onClick={() => {
                          select(p.id)
                          notify('')
                          if (window.matchMedia('(max-width: 870px)').matches) {
                            requestAnimationFrame(() => {
                              heading.current?.focus({ preventScroll: true })
                              heading.current?.scrollIntoView({ block: 'start' })
                            })
                          }
                        }}
                      >
                        <Avatar name={p.name} size={34} />
                        <div className="staff-grow">
                          <strong>{p.name}</strong>
                          <small>
                            {canRead && (p.record?.employeeNumber ?? '미등록') + ' · '}
                            {p.teams}
                          </small>
                        </div>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                )}
              </section>
              {person ? (
                <Profile
                  key={person.id}
                  heading={heading}
                  activeTab={profileTab}
                  onTabChange={setProfileTab}
                  {...props}
                  person={person}
                  actorName={actorName}
                  reload={refresh}
                  saved={() => {
                    select(person.id)
                    search('')
                    notify('인사 기록과 변경 이력을 저장했어요.')
                    reload()
                  }}
                />
              ) : (
                <EmptyState
                  title="검색 결과가 없습니다"
                  description={canRead ? '이름, 사번, 팀을 확인하세요.' : '이름이나 팀을 확인하세요.'}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
