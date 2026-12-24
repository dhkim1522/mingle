import type { Schema } from '@mingle/contracts'
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  IconTile,
  Input,
  Modal,
  Notice,
  SearchField,
  Select,
  Tabs,
  toast,
} from '@mingle/ui'
import { BookUser, ChevronRight, Clock3, History, PencilLine, Plus, Search, UsersRound } from 'lucide-react'
import { type RefObject, useCallback, useRef, useState } from 'react'
import { ApiError } from './api'
import { useWrite } from './business-common'
import {
  Loading,
  read,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { useEditConflict } from './edit-conflict'
import { type EditPart, part, type Versioned } from './edit-merge'
import { useFieldErrors } from './field-errors'
import {
  changeActor,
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
import { dayLabel, zoneLabel } from './workspace-data'
import './account-forms.css'

const labels: Record<string, string> = {
  department: '부서',
  position: '직급',
  employeeNumber: '사번',
  joinedOn: '입사일',
  endedOn: '퇴사일',
}
type RecordField =
  'employeeNumber' | 'department' | 'position' | 'joinedOn' | 'effectiveFrom' | 'endedOn' | 'reason'
const effectiveRange = '발령 적용일은 입사일부터 퇴사일 사이로 선택해 주세요.'
const endOrder = '퇴사일은 입사일과 같거나 이후로 선택해 주세요.'
// Server rejections that blame one field of the record form.
const recordCodes = {
  EMPLOYEE_NUMBER_TAKEN: ['employeeNumber', '이미 사용 중인 사번이에요. 다른 사번을 입력해 주세요.'],
  INVALID_RANK: ['position', '목록에 없는 직급이에요. 다시 선택해 주세요.'],
  INVALID_DATES: ['endedOn', endOrder],
  INVALID_EFFECTIVE_DATE: ['effectiveFrom', effectiveRange],
} as const
type EditedRecord = Schema['HRRecord'] & Versioned
const recordParts: EditPart<EditedRecord>[] = [
  part('employeeNumber', '사번', (item) => item.employeeNumber),
  part('department', '부서', (item) => item.department),
  part('position', '직급', (item) => item.position),
  part('joinedOn', '입사일', (item) => dayLabel(item.joinedOn)),
  part('endedOn', '퇴사일', (item) => (item.endedOn ? dayLabel(item.endedOn) : '미정')),
]

function Editor({
  person,
  client,
  actorName,
  saved,
  close,
}: MemberProps & { person: Person & { primaryTeam?: string }; saved: () => void; close: () => void }) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<RecordField>('staff-record')
  const record = person.record
  const [outdated, setOutdated] = useState(false)
  // Every save of an employment record goes into the HR history, so nothing is merged unseen.
  const conflict = useEditConflict<EditedRecord>('staff-record', record, {
    parts: recordParts,
    reload: async () => {
      const url = '/hr/records/' + person.id
      // History first: a save in between then counts as two, and nobody is named by mistake.
      const history = await client.list<Schema['History']>(url + '/history')
      const latest = await client.request<Schema['HRRecord']>(url)
      return { ...latest, updatedBy: changeActor(history[0]?.actorId, actorName) }
    },
  })
  const { base, values: shown } = conflict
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
  const [joined, setJoined] = useState('')
  const reasonLabel = record ? '변경 사유' : '등록 사유'
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        if (rankBlocked) return
        setOutdated(false)
        const params = {
          employeeNumber: read(values, 'employeeNumber'),
          position: read(values, 'position'),
          department: read(values, 'department'),
          joinedOn: read(values, 'joinedOn'),
          endedOn: read(values, 'endedOn') || null,
          reason: read(values, 'reason'),
        }
        const effectiveFrom = read(values, 'effectiveFrom')
        const { joinedOn, endedOn } = params
        const valid = fields.check({
          employeeNumber: !params.employeeNumber && '사번을 입력해 주세요.',
          department: !params.department && '부서를 입력해 주세요.',
          position: !params.position && '직급을 선택해 주세요.',
          joinedOn: !joinedOn && '입사일을 선택해 주세요.',
          effectiveFrom:
            !!record &&
            (!effectiveFrom
              ? '발령 적용일을 선택해 주세요.'
              : !!joinedOn &&
                (effectiveFrom < joinedOn || (!!endedOn && effectiveFrom > endedOn)) &&
                effectiveRange),
          endedOn: !!joinedOn && !!endedOn && endedOn < joinedOn && endOrder,
          reason: !params.reason && reasonLabel + '를 입력해 주세요.',
        })
        if (!valid) return
        try {
          if (record) {
            const body: Schema['HRPatch'] = { ...params, effectiveFrom }
            const result = await conflict.review({ ...record, ...params }, (etag) =>
              write('/hr/records/' + person.id, body, etag, 'PATCH'),
            )
            if (result === 'stopped') return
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
        onChangeCapture={(event) => {
          guard.markEdited()
          if (event.target instanceof HTMLInputElement && event.target.name === 'joinedOn')
            setJoined(event.target.value)
        }}
        onSubmit={submit}
      >
        {conflict.notice}
        <div className="staff-inline">
          <Avatar name={person.name} />
          <div className="staff-grow">
            <strong>{person.name}</strong>
            <small>{person.teams}</small>
          </div>
        </div>
        <div key={'job' + base?.etag} className="staff-pair">
          <label htmlFor="staff-number">
            사번
            <Input
              id="staff-number"
              name="employeeNumber"
              defaultValue={shown?.employeeNumber}
              maxLength={100}
              {...conflict.field('employeeNumber', fields.field('employeeNumber'))}
            />
            {fields.message('employeeNumber')}
            {conflict.note('employeeNumber')}
          </label>
          <label htmlFor="staff-dept">
            부서
            <Input
              id="staff-dept"
              name="department"
              defaultValue={shown?.department ?? person.primaryTeam}
              maxLength={100}
              {...conflict.field('department', fields.field('department'))}
            />
            {fields.message('department')}
            {conflict.note('department')}
          </label>
        </div>

        <div key={'term' + base?.etag} className="staff-pair">
          <label htmlFor="staff-position">
            직급
            <Select
              // The list arrives after the window opens. Remounting then reapplies the saved rank;
              // otherwise the browser falls back to the first one.
              key={ranks ? 'ready' : 'loading'}
              id="staff-position"
              name="position"
              defaultValue={shown?.position ?? ''}
              disabled={rankBlocked}
              {...conflict.field('position', fields.field('position'))}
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
            {conflict.note('position')}
          </label>
          <DateField
            name="joinedOn"
            label="입사일"
            value={shown?.joinedOn}
            field={conflict.field('joinedOn', fields.field('joinedOn'))}
            error={
              <>
                {fields.message('joinedOn')}
                {conflict.note('joinedOn')}
              </>
            }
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
            회사에 등록된 직급이 없어요. 조직 관리자에게 직급 등록을 요청해 주세요.
          </Notice>
        )}
        {record ? (
          <div className="staff-pair">
            <DateField
              name="effectiveFrom"
              label="발령 적용일"
              field={fields.field('effectiveFrom')}
              error={fields.message('effectiveFrom')}
            />
            <DateField
              key={base?.etag}
              name="endedOn"
              label="퇴사일 (선택)"
              value={shown?.endedOn}
              field={conflict.field('endedOn', fields.field('endedOn'))}
              error={
                <>
                  {fields.message('endedOn')}
                  {conflict.note('endedOn')}
                </>
              }
            />
          </div>
        ) : (
          <label htmlFor="staff-first-effective">
            적용 시작일
            <Input type="date" id="staff-first-effective" value={joined} readOnly />
          </label>
        )}
        <Reason label={reasonLabel} field={fields.field('reason')} error={fields.message('reason')} />
        {record ? (
          <small className="mx-muted">즉시 반영돼요. 권한과 계정 정지는 회사 관리자가 처리해요.</small>
        ) : (
          <small className="mx-muted">등록 사유와 처리자가 인사 이력에 남아요.</small>
        )}
        <Submit
          label={conflict.active ? '다시 저장' : record ? '저장' : '등록'}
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
  )
  if (!data) return <Loading error={error} reload={reload} />
  const { record, history } = data
  return (
    <>
      <section className="staff-stack">
        <div className="staff-row">
          <h3>재직 정보</h3>
          <Button variant="secondary" size="sm" onClick={edit}>
            <PencilLine size={16} />
            정보 변경
          </Button>
        </div>
        <Readout
          items={[
            ['입사일', dayLabel(record.joinedOn, true)],
            ['사번', record.employeeNumber],
            ['부서', record.department],
            ['소속 팀', person.teams],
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
        <Avatar name={person.name} />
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
              <Badge tone="warning">인사 정보 미등록</Badge>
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
          if (request.blockedAt)
            toast.success(approve ? '승인했어요. 출근이 기록됐어요.' : '정정 요청을 반려했어요.')
          else if (approve) toast.success('정정을 승인했어요.', { description: '기존 기록도 함께 보관해요.' })
          else toast.success('정정 요청을 반려했어요.', { description: '기존 근무 시각이 유지돼요.' })
          done()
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
        if (!v && !action.busy) guard.request(done)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <RequestCard request={request} zone={session.timeZone} person={name} />
        <Reason
          label={approve ? '처리 의견' : '반려 사유'}
          optional={approve}
          field={fields.field('reason')}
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

function Reviews(
  props: StaffProps & { correctionId?: string; people: Person[]; actorName: MemberProps['actorName'] },
) {
  const { session, client, people } = props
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
  const list =
    data?.filter((r) =>
      filter === 'linked' ? r.id === props.correctionId : filter === 'all' || r.status === filter,
    ) ?? []
  return (
    <section className="staff-panel staff-reviews">
      <div className="staff-row">
        <h2 className="staff-heading">정정 요청 {data && <Badge>{list.length}건</Badge>}</h2>
        <div className="staff-inline">
          <small>{zoneLabel(session.timeZone)}</small>
          <Select
            compact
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
        </div>
      </div>
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : list.length ? (
        <div className="staff-cards">
          {list.map((request) => {
            const person = people.find((p) => p.id === request.memberId)
            const name = person?.name ?? formerMember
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
            filter === 'linked'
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
                .join(' · ') || '소속 팀 없음',
            record: recordsByMember.get(m.id),
          }))
        const visible = new Set(rows.map((p) => p.id))
        for (const record of records)
          if (!visible.has(record.memberId)) {
            rows.push({
              id: record.memberId,
              // First-login accounts are also absent from the public directory.
              name: record.employeeNumber,
              teams: record.department,
              record,
            })
          }
        const names = new Map(members.map((m) => [m.id, m.displayName]))
        return { rows, names }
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
    <div className="msw-page staff-root">
      <header className="msw-top staff-header">
        <h1>{tab === '기록' ? '인사 관리' : '근태 정정'}</h1>
        <div className="staff-inline">
          {hasPeople &&
            canReview &&
            (tab === '기록' ? (
              <Button variant="secondary" onClick={() => chooseTab('정정')}>
                <Clock3 size={17} />
                근태 정정
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => chooseTab('기록')}>
                <UsersRound size={17} />
                {canRead ? '인사 정보' : '휴가 관리'}
              </Button>
            ))}
        </div>
      </header>
      <div className="staff-content">
        {!session.hrAll && <h2 className="staff-heading">담당 팀 인사</h2>}
        {!people ? (
          <Loading error={error} reload={reload} />
        ) : tab === '정정' ? (
          <Reviews {...props} people={people} actorName={actorName} />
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
                  placeholder={canRead ? '이름, 팀 또는 사번 검색' : '이름 또는 팀 검색'}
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
                        <Avatar name={p.name} tone={person?.id === p.id ? 'lilac' : 'blue'} />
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
  )
}
