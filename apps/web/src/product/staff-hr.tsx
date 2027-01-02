import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  EmptyState,
  IconTile,
  Modal,
  Notice,
  SearchField,
  Select,
  Tabs,
  toast,
} from '@mingle/ui'
import { BookUser, ChevronRight, Clock3, History, Plus, Search, UsersRound } from 'lucide-react'
import { type RefObject, useCallback, useRef, useState } from 'react'
import { ApiError } from './api'
import { loadPeople, useWrite } from './business-common'
import {
  EditButton,
  Loading,
  read,
  StatusBadge,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { useEditConflict } from './edit-conflict'
import { each, type Versioned } from './edit-merge'
import { useFieldErrors } from './field-errors'
import { FilterChips, ListFilters, optionFilter } from './list-filters'
import { MemberAvatar, PhotoProvider } from './photos'
import {
  type Correction,
  DateField,
  formerMember,
  type MemberProps,
  type Person,
  problem,
  Readout,
  Reason,
  RequestCard,
  type StaffProps,
  Submit,
} from './staff-common'
import { Contracts } from './staff-contracts'
import { Ledger } from './staff-ledger'
import { WorkLog } from './staff-worklog'
import { dayLabel, todayIn } from './workspace-data'
import './account-forms.css'
import './staff.css'

const labels: Record<string, string> = {
  department: '부서',
  position: '직급',
  employeeNumber: '사번',
  joinedOn: '입사일',
  endedOn: '퇴사일',
}
type RecordField = 'department' | 'position' | 'joinedOn' | 'effectiveFrom' | 'endedOn' | 'reason'
const effectiveRange = '발령 적용일은 입사일부터 퇴사일 사이로 선택해 주세요.'
const notYet = '오늘까지의 날짜를 선택해 주세요.'
const onJoining = '입사일과 같은 날짜를 선택해 주세요.'
const endOrder = '퇴사일은 입사일과 같거나 이후로 선택해 주세요.'
// Server rejections that blame one field of the record form.
const recordCodes = {
  INVALID_RANK: ['position', '목록에 없는 직급이에요. 다시 선택해 주세요.'],
  INVALID_DATES: ['endedOn', endOrder],
  INVALID_EFFECTIVE_DATE: ['effectiveFrom', effectiveRange],
  FUTURE_EFFECTIVE_DATE: ['effectiveFrom', notYet],
} as const
// The saved record has no reason or date for the next change, so those two always go along.
type EditedRecord = Schema['HRRecord'] &
  Versioned &
  Partial<Pick<Schema['HRPatch'], 'reason' | 'effectiveFrom'>>
const recordParts = each<EditedRecord>(
  'department',
  'position',
  'joinedOn',
  'endedOn',
  'reason',
  'effectiveFrom',
)

function Editor({
  person,
  client,
  session,
  departments,
  addRank,
  saved,
  close,
}: MemberProps & {
  person: Person & { primaryTeam?: string }
  departments: string[]
  addRank?: () => void
  saved: () => void
  close: () => void
}) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<RecordField>('staff-record')
  const today = todayIn(session.timeZone)
  const record = person.record
  const [outdated, setOutdated] = useState(false)
  // The HR history keeps both people's changes, each with only what that person changed.
  const conflict = useEditConflict<EditedRecord>(record, {
    parts: recordParts,
    reload: () => client.request<Schema['HRRecord']>('/hr/records/' + person.id),
  })
  const { base, values: shown } = conflict
  const department = shown?.department ?? person.primaryTeam ?? ''
  const {
    data: ranks,
    error: rankError,
    reload: retryRanks,
  } = useLoad(
    useCallback(
      async (signal: AbortSignal) => (await client.request<Schema['Catalog']>('/catalog', { signal })).ranks,
      [client],
    ),
  )
  const rankBlocked = !ranks || (!ranks.length && !record)
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        if (rankBlocked) return
        setOutdated(false)
        const params = {
          position: read(values, 'position'),
          department: read(values, 'department'),
          joinedOn: read(values, 'joinedOn'),
          endedOn: read(values, 'endedOn') || null,
          reason: record ? read(values, 'reason') : '인사 정보 등록',
        }
        const effectiveFrom = read(values, 'effectiveFrom')
        const valid = fields.check({
          department: !params.department && '부서를 선택해 주세요.',
          position: !params.position && '직급을 선택해 주세요.',
          joinedOn: !params.joinedOn && '입사일을 선택해 주세요.',
          effectiveFrom: !!record && !effectiveFrom && '발령 적용일을 선택해 주세요.',
          reason: !params.reason && '변경 사유를 입력해 주세요.',
        })
        if (!valid) return
        try {
          if (record) {
            await conflict.save({ ...record, ...params, effectiveFrom }, (body, etag) => {
              // Someone may have saved the same values first, which leaves only the reason and date.
              const { reason, effectiveFrom, ...edits } = body
              if (!Object.keys(edits).length) throw new ApiError(422, 'NO_CHANGES')
              return write('/hr/records/' + person.id, body, etag, 'PATCH')
            })
          } else {
            const body: Schema['InitialHR'] = { ...params, memberId: person.id }
            await write('/hr/records', body)
          }
          saved()
        } catch (e) {
          if (fields.fromApi(e, recordCodes)) return
          if (e instanceof ApiError && (e.status === 412 || e.code === 'CONFLICT')) setOutdated(true)
          action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title={record ? '발령·재직 정보 변경' : '인사 정보 등록'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form
        className="staff-form ma-staff-editor"
        noValidate
        onChangeCapture={guard.markEdited}
        onChange={({ target, currentTarget }) => {
          // Someone who joins later can only have changes from the joining day, so that date goes along.
          const from = currentTarget.elements.namedItem('effectiveFrom')
          if (
            target instanceof HTMLInputElement &&
            target.name === 'joinedOn' &&
            target.value > todayIn(session.timeZone) &&
            from instanceof HTMLInputElement
          ) {
            from.value = target.value
            // The empty hint of a date field listens to this.
            from.dispatchEvent(new Event('input', { bubbles: true }))
          }
        }}
        onSubmit={submit}
      >
        <div className="staff-inline">
          <MemberAvatar memberId={person.id} name={person.name} />
          <div className="staff-grow">
            <strong>{person.name}</strong>
            <small>{person.teams}</small>
          </div>
        </div>
        <div key={'job' + base?.etag} className="staff-pair">
          <label htmlFor="staff-dept">
            부서
            <Select
              id="staff-dept"
              name="department"
              defaultValue={department}
              {...fields.field('department')}
            >
              <option value="" disabled>
                부서 선택
              </option>
              {department && !departments.includes(department) && (
                <option value={department}>{department} · 목록에 없음</option>
              )}
              {departments.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
            {fields.message('department')}
          </label>
          <label htmlFor="staff-position">
            직급
            <Select
              id="staff-position"
              name="position"
              defaultValue={shown?.position ?? ''}
              disabled={rankBlocked}
              {...fields.field('position')}
            >
              <option value="" disabled>
                {rankError
                  ? '목록 조회 실패'
                  : !ranks
                    ? '목록 불러오는 중…'
                    : ranks.length
                      ? '직급 선택'
                      : '등록된 직급 없음'}
              </option>
              {shown?.position && !ranks?.includes(shown.position) && (
                <option value={shown.position}>
                  {shown.position}
                  {ranks ? ' · 목록에 없음' : ''}
                </option>
              )}
              {ranks?.map((rank) => (
                <option key={rank} value={rank}>
                  {rank}
                </option>
              ))}
            </Select>
            {fields.message('position')}
          </label>
        </div>
        <div key={'term' + base?.etag} className="staff-pair">
          <DateField
            name="joinedOn"
            label="입사일"
            value={record ? shown?.joinedOn : today}
            field={fields.field('joinedOn')}
            error={fields.message('joinedOn')}
          />
        </div>
        {rankError && (
          <>
            <Notice tone="danger">직급 목록을 불러오지 못했어요.</Notice>
            <Button variant="secondary" onClick={retryRanks}>
              다시 시도
            </Button>
          </>
        )}
        {ranks?.length === 0 && (
          <Notice tone="warning">
            {addRank ? (
              <div className="biz-between">
                <span>회사에 등록된 직급이 없어요.</span>
                <Button variant="secondary" size="sm" onClick={() => guard.request(addRank)}>
                  직급 등록
                </Button>
              </div>
            ) : (
              '회사에 등록된 직급이 없어요. 관리자에게 직급 등록을 요청해 주세요.'
            )}
          </Notice>
        )}
        {record && (
          <div className="staff-pair">
            <DateField
              name="effectiveFrom"
              label="발령 적용일"
              value={shown && shown.joinedOn > today ? shown.joinedOn : undefined}
              field={fields.field('effectiveFrom', {
                with: ['joinedOn', 'endedOn'],
                late: (from, other) =>
                  // Read again each time: the form may stay open past midnight.
                  (from > todayIn(session.timeZone) &&
                    from !== other('joinedOn') &&
                    (other('joinedOn') > todayIn(session.timeZone) ? onJoining : notYet)) ||
                  ((from < other('joinedOn') || (!!other('endedOn') && from > other('endedOn'))) &&
                    effectiveRange),
              })}
              error={fields.message('effectiveFrom')}
            />
            <DateField
              key={base?.etag}
              name="endedOn"
              label="퇴사일 (선택)"
              value={shown?.endedOn}
              field={fields.field('endedOn', {
                with: ['joinedOn'],
                late: (ended, other) => ended < other('joinedOn') && endOrder,
              })}
              error={fields.message('endedOn')}
            />
          </div>
        )}
        {record ? (
          <>
            <Reason field={fields.field('reason', { limit: 1000 })} error={fields.message('reason')} />
            <small className="mx-muted">권한과 이용 정지는 관리자가 처리해요.</small>
          </>
        ) : (
          <small className="mx-muted">입사일부터 적용돼요. 처리자가 인사 이력에 남아요.</small>
        )}
        <Submit
          label={record ? '저장' : '등록'}
          disabled={rankBlocked}
          {...action}
          cancel={() => guard.request(close)}
          refresh={outdated ? () => guard.request(close) : undefined}
        />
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
    { keepOnReload: true, revision: person.record?.etag },
  )
  if (!data) return <Loading error={error} reload={reload} />
  const { record, history } = data
  return (
    <>
      <section className="staff-stack">
        <div className="staff-row">
          <h3>재직 정보</h3>
          <EditButton label="재직 정보 변경" onClick={edit} />
        </div>
        <Readout
          items={[
            ['입사일', dayLabel(record.joinedOn, true)],
            ['사번', record.employeeNumber],
            ['부서', record.department],
            ['소속 조직', person.teams],
            ['직급', record.position],
            ['퇴사일', record.endedOn ? dayLabel(record.endedOn, true) : '미등록'],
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
                  <strong>{dayLabel(item.effectiveFrom, true)} 적용</strong>
                  <small>
                    {stamp(item.at, session.timeZone)} · {actorName(item.actorId)}
                  </small>
                </div>
                <p>{item.reason}</p>
                <Readout
                  items={item.changes.map((c) => [
                    labels[c.field] ?? c.field,
                    [c.before, c.after]
                      .map((value) =>
                        value && ['joinedOn', 'endedOn'].includes(c.field)
                          ? dayLabel(value, true)
                          : (value ?? '미등록'),
                      )
                      .join(' → '),
                  ])}
                />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={History} title="변경 이력이 없어요" />
        )}
      </section>
    </>
  )
}

function Profile(
  props: MemberProps & {
    departments: string[]
    addRank?: () => void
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
    <section className="staff-panel staff-profile">
      <div className="staff-inline">
        <MemberAvatar memberId={person.id} name={person.name} />
        <div className="staff-grow">
          <h2 ref={props.heading} tabIndex={-1}>
            {person.name}
          </h2>
          <small>
            {person.teams}
            {person.record?.position && ` · ${person.record.position}`}
          </small>
        </div>
      </div>
      <Tabs label="구성원별 인사 메뉴" items={tabs} active={tab} onChange={props.onTabChange} />
      {tab === '휴가 원장' ? (
        <>
          {canRead && !ready && (
            <div>
              <StatusBadge name="인사 정보 미등록" />
            </div>
          )}
          <Ledger {...props} />
        </>
      ) : !ready ? (
        <section className="staff-stack">
          <div className="staff-row">
            <h3>{tab === '계약 문서' ? '계약 문서' : '재직 정보'}</h3>
            <Button variant="secondary" size="sm" onClick={() => edit(true)}>
              <Plus size={16} />
              정보 등록
            </Button>
          </div>
          <EmptyState
            icon={BookUser}
            title={tab === '계약 문서' ? '계약을 등록하려면 인사 정보가 필요해요' : '인사 정보가 없어요'}
          />
        </section>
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
    </section>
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
  done: () => void
}) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'reason'>('staff-decision')
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        if (!fields.check({ reason: !approve && !reason && '반려 사유를 입력해 주세요.' })) return
        const body: Schema['ReviewCorrection'] = approve
          ? { decision: 'approve', reason: reason || undefined }
          : { decision: 'reject', reason }
        try {
          await write('/hr/shift-corrections/' + request.id + '/decisions', body, request.etag)
          if (request.overtime)
            toast.success(approve ? '연장근무를 승인했어요.' : '연장근무 신청을 반려했어요.')
          else if (request.blockedAt)
            toast.success(approve ? '승인했어요. 출근이 기록됐어요.' : '정정 요청을 반려했어요.')
          else if (approve) toast.success('정정을 승인했어요.')
          else toast.success('정정 요청을 반려했어요.')
          done()
        } catch (e) {
          action.setError(problem(e, request.overtime))
        }
      }),
  )
  return (
    <Modal
      open
      title={`${request.overtime ? '연장근무' : '근태 정정'} ${approve ? '승인' : '반려'}`}
      onOpenChange={(v) => {
        if (!v && !action.busy) guard.request(done)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <RequestCard request={request} zone={session.timeZone} person={name} />
        <Reason
          label={approve ? '처리 의견' : '반려 사유'}
          optional={approve}
          field={fields.field('reason', { limit: 1000 })}
          error={fields.message('reason')}
        />
        <Submit
          label={approve ? '승인 확정' : '반려 확정'}
          {...action}
          danger={!approve}
          cancel={() => guard.request(done)}
          refresh={done}
        />
      </form>
    </Modal>
  )
}

function Reviews(props: StaffProps & { correctionId?: string; actorName: MemberProps['actorName'] }) {
  const { session, client } = props
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Correction>('/hr/shift-corrections', { signal }),
      [client],
    ),
    { keepOnReload: true },
  )
  const [filter, select] = useState(props.correctionId ? 'linked' : 'pending')
  const [editor, open] = useState<{ request: Correction; name: string; approve: boolean }>()
  useReturnRefresh(reload, !editor)
  function done() {
    open(undefined)
    reload()
  }
  const [query, search] = useState('')
  const term = query.trim().toLowerCase()
  const list =
    data?.filter(
      (r) =>
        (filter === 'linked' ? r.id === props.correctionId : filter === 'all' || r.status === filter) &&
        props.actorName(r.memberId).toLowerCase().includes(term),
    ) ?? []
  const filters = [
    optionFilter({
      label: '근태 정정 처리 상태',
      value: filter,
      base: 'pending',
      options: [
        ...(props.correctionId ? [{ value: 'linked', name: '알림에서 연 요청' }] : []),
        { value: 'pending', name: '검토 대기', status: '검토 대기' },
        { value: 'approved', name: '승인', status: '승인' },
        { value: 'rejected', name: '반려', status: '반려' },
        { value: 'all', name: '전체' },
      ],
      onChange: select,
    }),
  ]
  return (
    <section className="staff-panel staff-reviews">
      <div className="staff-row">
        <h2 className="staff-heading">정정 요청 {data && <Badge>{list.length}건</Badge>}</h2>
        <div className="staff-inline">
          <SearchField
            label="구성원 검색"
            placeholder="이름 검색"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
          <ListFilters filters={filters} />
        </div>
      </div>
      <FilterChips filters={filters} />
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : list.length ? (
        <div className="staff-cards">
          {list.map((request) => {
            const name = props.actorName(request.memberId)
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
                    <Notice>본인 요청은 다른 인사 담당자가 처리해야 해요.</Notice>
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
          icon={Clock3}
          title={
            term
              ? '검색 결과가 없어요'
              : filter === 'linked'
                ? '이 요청을 더 이상 볼 수 없어요'
                : filter === 'approved' || filter === 'rejected'
                  ? '검색 결과가 없어요'
                  : '정정 요청이 없어요'
          }
        />
      )}
      {editor && <Decision {...props} {...editor} done={done} />}
    </section>
  )
}

/** `addRank` opens the company's rank list. Only administrators can change it, so only they get it. */
export function HR(props: StaffProps & { correctionId?: string; addRank?: () => void }) {
  const { client, session } = props
  const canRead = session.hrPermissions.includes('records')
  const canReview = session.hrPermissions.includes('attendance')
  const hasPeople = canRead || session.hrPermissions.includes('leave')
  const [tab, chooseTab] = useState(hasPeople && !(canReview && props.correctionId) ? '기록' : '정정')
  const [selection, select] = useState('')
  const [profileTab, setProfileTab] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const [query, search] = useState('')
  const teamScope = session.hrTeamIds.join('|')
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [{ people: members, names }, teams, records] = await Promise.all([
          loadPeople(client, signal),
          client.list<Schema['Team']>('/teams', { signal }),
          canRead ? client.list<Schema['HRRecord']>('/hr/records', { signal }) : [],
        ])
        const allowed = new Set(teamScope.split('|'))
        const teamNames = new Map(teams.map((t) => [t.id, t.name]))
        const recordsByMember = new Map(records.map((record) => [record.memberId, record]))
        const rows: (Person & { primaryTeam?: string })[] = members
          .filter((m) => session.hrAll || m.teamIds.some((id) => allowed.has(id)))
          .map((m) => ({
            id: m.id,
            name: m.displayName,
            primaryTeam: teamNames.get(m.teamIds[0]),
            teams:
              m.teamIds
                .map((id) => teamNames.get(id))
                .filter(Boolean)
                .join(' · ') || '소속 조직 없음',
            record: recordsByMember.get(m.id),
          }))
        const visible = new Set(rows.map((p) => p.id))
        for (const record of records)
          if (!visible.has(record.memberId)) {
            rows.push({
              id: record.memberId,
              // First-login accounts are also absent from the public directory.
              name: record.displayName,
              teams: record.department,
              record,
            })
          }
        return {
          rows,
          members,
          names: new Map(names.map((m) => [m.id, m.displayName])),
          departments: [...new Set(teams.map((team) => team.name))],
          teams: teams.filter(
            ({ id }) => (session.hrAll || allowed.has(id)) && members.some((m) => m.teamIds.includes(id)),
          ),
        }
      },
      [client, session.hrAll, teamScope, canRead],
    ),
    { keepOnReload: true, keepOnError: true },
  )
  const people = data?.rows
  const actorName = (id: string) => {
    if (id === 'platform') return '플랫폼 운영자'
    if (id === 'system') return '시스템'
    return data?.names.get(id) ?? people?.find((person) => person.id === id)?.name ?? formerMember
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
    reload()
  }
  useReturnRefresh(() => {
    if (tab === '기록') reload()
  })
  return (
    <PhotoProvider client={client} people={data?.members}>
      <div className="mx-body staff-root">
        {canReview && (
          <Tabs
            label="인사 관리 메뉴"
            items={[...(hasPeople ? ['구성원'] : []), '근무 조회', '근태 정정']}
            active={tab === '기록' ? '구성원' : tab === '조회' ? '근무 조회' : '근태 정정'}
            onChange={(item) =>
              chooseTab(item === '구성원' ? '기록' : item === '근무 조회' ? '조회' : '정정')
            }
          />
        )}
        <div className="staff-content">
          {!session.hrAll && <h2 className="staff-heading">담당 조직 인사</h2>}
          {!people ? (
            <Loading error={error} reload={reload} />
          ) : tab === '조회' ? (
            <WorkLog {...props} teams={data.teams} />
          ) : tab === '정정' ? (
            <Reviews {...props} actorName={actorName} />
          ) : (
            <>
              <div className="staff-people">
                <section className="staff-directory">
                  <div className="staff-row">
                    <h2 className="staff-heading">
                      <IconTile icon={UsersRound} size="section" />
                      구성원 <Badge>{list.length}명</Badge>
                    </h2>
                  </div>
                  <SearchField
                    label="담당 구성원 찾기"
                    placeholder={canRead ? '이름, 조직 또는 사번 검색' : '이름 또는 조직 검색'}
                    value={query}
                    onChange={(e) => {
                      search(e.target.value)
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
                            if (window.matchMedia('(max-width: 870px)').matches) {
                              requestAnimationFrame(() => {
                                heading.current?.focus({ preventScroll: true })
                                heading.current?.scrollIntoView({ block: 'start' })
                              })
                            }
                          }}
                        >
                          <MemberAvatar memberId={p.id} name={p.name} />
                          <div className="staff-grow">
                            <strong>{p.name}</strong>
                            <small>
                              {canRead &&
                                p.name !== p.record?.employeeNumber &&
                                (p.record?.employeeNumber ?? '미등록') + ' · '}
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
                    departments={data.departments}
                    actorName={actorName}
                    reload={refresh}
                    saved={() => {
                      select(person.id)
                      search('')
                      toast.success('인사 기록과 변경 이력을 저장했어요.')
                      reload()
                    }}
                  />
                ) : (
                  <EmptyState
                    icon={query.trim() ? Search : UsersRound}
                    title={query.trim() ? '검색 결과가 없어요' : '담당 구성원이 없어요'}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </PhotoProvider>
  )
}
