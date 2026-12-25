import type { Schema } from '@mingle/contracts'
import {
  IconTile,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  Modal,
  Notice,
  Select,
  Textarea,
  toast,
} from '@mingle/ui'
import { SlidersHorizontal, Send, Check, ChevronRight, History, UsersRound } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import {
  type BusinessProps,
  fieldHint,
  loadPeople,
  type Person,
  type PersonLabel,
  problem,
  toggle,
  useWrite,
} from './business-common'
import { ApprovalForms } from './business-forms'
import { AttendanceNetworks } from './business-network'
import {
  ApprovalFields,
  completed,
  continued,
  initial,
  LeaveFields,
  type Rules,
  validation,
  WorkFields,
} from './business-rules'
import { alertFor, Loading, stamp, useAction, useLoad } from './controls'
import { useFieldErrors } from './field-errors'
import { sameRules } from './policy-changes'
import { PolicyReview } from './policy-review'
import { dayLabel, wallClock, zoneLabel } from './workspace-data'

type Kind = keyof Rules
const kinds: Kind[] = ['work', 'leave', 'approval']
const labels = { work: '근무 정책', leave: '휴가 정책', approval: '결재 정책' }
type Team = Schema['Team']
type Versions = {
  work: Schema['WorkSetup'][]
  leave: Schema['LeaveSetup'][]
  approval: Schema['ApprovalSetup'][]
  /** The company's own leave policy, read beside a team's. */
  company?: Schema['LeaveSetup']
}
const endpoint = '/admin/policies/'
async function fetchLatest(client: Client, targets: string[], signal?: AbortSignal): Promise<Versions> {
  const scopes = targets.length ? targets.map((id) => `?teamId=${encodeURIComponent(id)}`) : ['']
  const [work, leave, approval, company] = await Promise.all([
    Promise.all(
      scopes.map((scope) => client.request<Schema['WorkSetup']>(`${endpoint}work${scope}`, { signal })),
    ),
    Promise.all(
      scopes.map((scope) => client.request<Schema['LeaveSetup']>(`${endpoint}leave${scope}`, { signal })),
    ),
    client.request<Schema['ApprovalSetup']>(`${endpoint}approval`, { signal }),
    targets.length ? client.request<Schema['LeaveSetup']>(`${endpoint}leave`, { signal }) : undefined,
  ])
  return { work, leave, approval: [approval], company }
}
function mixed(versions: Versions, kind: Kind) {
  return versions[kind].some((row) => row.etag !== versions[kind][0].etag)
}
function formValues(versions: Versions, targets: string[]): Rules {
  return {
    work: { ...(versions.work[0].rules ?? initial.work), targetTeamIds: targets },
    leave: { ...(versions.leave[0].rules ?? initial.leave), targetTeamIds: targets },
    approval: versions.approval[0].rules ?? initial.approval,
  }
}
function scopeLabel(teams: Team[], ids: string[]) {
  return ids.length
    ? teams
        .filter((team) => ids.includes(team.id))
        .map((team) => team.name)
        .join(', ')
    : '회사 전체'
}
/** The rules as they are published, with what the form does not ask for filled in. */
const published = (rules: Rules, versions: Versions): Rules => ({
  ...rules,
  work: completed(rules.work),
  leave: continued(rules.leave, versions.leave[0].rules, versions.company?.rules),
})
/** Compares what would be published, so filled-in values never count as an edit without a row to show. */
function differs(before: Rules, after: Rules, versions: Versions) {
  const [old, next] = [published(before, versions), published(after, versions)]
  return kinds.filter((kind) => !sameRules(old[kind], next[kind]))
}

export function Policies({
  client,
  session,
  initialKind = 'work',
  onDirtyChange,
  onHistory,
}: BusinessProps & {
  initialKind?: Kind
  onDirtyChange: (dirty: boolean) => void
  onHistory: () => void
}) {
  const [kind, setKind] = useState<Kind>(initialKind)
  const [targets, select] = useState<string[]>([])
  const [history, showHistory] = useState(false)
  const state = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const [teams, { people, names }, versions] = await Promise.all([
          client.list<Team>('/admin/teams', { signal }),
          loadPeople(client, signal),
          fetchLatest(client, targets, signal),
        ])
        return { teams, people, names, versions, targets }
      },
      [client, targets],
    ),
  )
  return (
    <div className="biz-root">
      <div className="biz-body">
        {state.data?.targets === targets ? (
          <Editor
            {...state.data}
            onDirtyChange={onDirtyChange}
            kind={kind}
            setKind={setKind}
            history={() => showHistory(true)}
            onHistory={onHistory}
            client={client}
            session={session}
            select={(ids) => {
              select(ids)
            }}
            done={state.reload}
          />
        ) : (
          <Loading {...state} />
        )}
      </div>
      {history && <HistoryDialog client={client} session={session} close={() => showHistory(false)} />}
    </div>
  )
}

type EditorProps = BusinessProps & {
  kind: Kind
  onDirtyChange: (dirty: boolean) => void
  setKind: (kind: Kind) => void
  versions: Versions
  people: Person[]
  names: PersonLabel[]
  teams: Team[]
  targets: string[]
  history: () => void
  onHistory: () => void
  select: (targets: string[]) => void
  done: () => void
}
function Editor({
  client,
  session,
  targets,
  versions,
  people,
  names,
  teams,
  select,
  done,
  history,
  onHistory,
  kind,
  setKind,
  onDirtyChange,
}: EditorProps) {
  const [base, rebase] = useState(versions)
  const [draft, setDraft] = useState<Rules>(() => formValues(base, targets))
  const [review, setReview] = useState(false)
  const [conflict, warn] = useState(false)
  const [scope, changeScope] = useState<string[]>()
  // These tabs save on their own and keep this editor mounted, so unpublished policy changes stay intact.
  const [extra, showExtra] = useState<'forms' | 'network'>()
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const save = useAction()
  const write = useWrite(client)
  // Keys: 'effective', 'reason', and the policy fields from validation, which start with their kind.
  const fields = useFieldErrors<string>('biz-policy')
  // A field the server blamed, shown once the review dialog has closed and returned its focus.
  const blamed = useRef<[string, string]>(undefined)
  const before = formValues(base, targets)
  const edited = differs(before, draft, base)
  // The first work policy starts filled in, so it can be published as it stands from its own tab.
  const dirty = kinds.filter(
    (key) => edited.includes(key) || (key === 'work' && key === kind && !base.work[0].rules),
  )
  const next = published(draft, base)
  const unsaved = !!(edited.length || date || reason)
  useEffect(() => {
    onDirtyChange(unsaved)
    return () => onDirtyChange(false)
  }, [unsaved, onDirtyChange])
  const current = base[kind][0]
  const today = wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  const label = scopeLabel(teams, targets)
  const disabled = mixed(base, kind)
  const split = dirty.filter((key) => mixed(base, key))
  const publishable = !!dirty.length && !split.length
  function openReview() {
    const found: Record<string, string | undefined> = {
      effective: !date
        ? '적용 시작일을 선택해 주세요.'
        : date < today
          ? '오늘 또는 이후 날짜를 선택해 주세요.'
          : undefined,
      reason: reason.trim() ? undefined : '변경 사유를 입력해 주세요.',
    }
    for (const key of dirty) Object.assign(found, validation(draft[key], people))
    if (!fields.check(found)) {
      // Problems in another policy show once its tab is open, so focus can reach them.
      const owners = dirty.filter((key) =>
        Object.keys(found).some((f) => found[f] && f.startsWith(key + '.')),
      )
      if (owners.length && !owners.includes(kind)) setKind(owners[0])
      return
    }
    save.setError('')
    setReview(true)
  }
  function publish() {
    if (!publishable) return
    void save.run(async () => {
      const attributes = { effectiveFrom: date, reason: reason.trim() }
      const payload: Schema['PublishBatch'] = {}
      if (dirty.includes('work'))
        payload.work = {
          expectedTag: base.work[0].etag,
          policy: { ...attributes, rules: next.work },
        }
      if (dirty.includes('leave'))
        payload.leave = { expectedTag: base.leave[0].etag, policy: { ...attributes, rules: next.leave } }
      if (dirty.includes('approval'))
        payload.approval = {
          expectedTag: base.approval[0].etag,
          policy: { ...attributes, rules: draft.approval },
        }
      const first = dirty[0]
      const one = payload[first]
      if (!one) return
      try {
        if (dirty.length === 1) await write(endpoint + first, one.policy, one.expectedTag, 'PUT')
        else await write(`${endpoint}publish`, payload)
        toast.success(`${dirty.map((key) => labels[key]).join(' · ')}을 발행했어요.`, {
          description: `${date}부터 적용돼요.`,
        })
        done()
      } catch (e) {
        if (e instanceof ApiError && e.status === 412) {
          const latest = await fetchLatest(client, targets)
          const saved = formValues(latest, targets)
          // Keep user changes for review, but never write an untouched policy.
          rebase(latest)
          setDraft({
            work: dirty.includes('work') ? draft.work : saved.work,
            leave: dirty.includes('leave') ? draft.leave : saved.leave,
            approval: dirty.includes('approval') ? draft.approval : saved.approval,
          })
          warn(true)
        } else if (
          e instanceof ApiError &&
          (e.code === 'POLICY_CONFLICT' || e.code === 'INVALID_SCHEDULE' || e.code === 'INVALID_ROUTE')
        ) {
          const schedule = draft.work.schedules[0]
          const key =
            e.code === 'POLICY_CONFLICT'
              ? 'effective'
              : e.code === 'INVALID_SCHEDULE'
                ? schedule
                  ? `work.schedule.${schedule.mode}`
                  : 'work.modes'
                : draft.approval.leaveDefaultStages
                  ? 'approval.leaveDefault'
                  : draft.approval.amountRoutes.length
                    ? 'approval.route.0.stages'
                    : 'approval.modes'
          blamed.current = [key, fieldHint[e.code]]
          if (e.code !== 'POLICY_CONFLICT') setKind(e.code === 'INVALID_SCHEDULE' ? 'work' : 'approval')
          setReview(false)
        } else save.setError(problem(e))
      }
    })
  }
  const target = kind === 'approval' ? '회사 전체' : label
  const inherited =
    kind !== 'approval' &&
    !!targets.length &&
    current.rules &&
    'targetTeamIds' in current.rules &&
    !current.rules.targetTeamIds.length
  return (
    <>
      <div className="mx-row ma-policy-heading">
        <fieldset className="mg-tabs biz-tabs biz-policy-tabs" aria-label="정책 종류">
          {kinds.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={!extra && key === kind}
              onClick={() => {
                showExtra(undefined)
                setKind(key)
              }}
            >
              {labels[key]}
              {edited.includes(key) && (
                <span className="biz-edited">
                  <span className="msw-sr">변경</span>
                </span>
              )}
            </button>
          ))}
          {(['forms', 'network'] as const).map((key) => (
            <button type="button" key={key} aria-pressed={extra === key} onClick={() => showExtra(key)}>
              {key === 'forms' ? '결재 양식' : '출근 확인'}
            </button>
          ))}
        </fieldset>
        <Button variant="secondary" onClick={extra === 'network' ? onHistory : history}>
          <History size={17} />
          {extra === 'network' ? '변경 이력' : '발행 이력'}
        </Button>
      </div>
      {extra === 'network' ? (
        <AttendanceNetworks client={client} />
      ) : extra === 'forms' ? (
        <ApprovalForms client={client} session={session} people={people} names={names} teams={teams} />
      ) : (
        <div className="ma-policy">
          <section className="biz-card ma-scope">
            <div className="biz-between">
              <div className="biz-grow">
                <h2 className="ma-title">
                  <IconTile icon={SlidersHorizontal} size="section" />
                  {kind === 'approval' ? '결재 적용 대상' : '근무·휴가 적용 대상'}
                </h2>
                <p>{target}</p>
              </div>
              {kind !== 'approval' && (
                <Button size="sm" variant="secondary" onClick={() => changeScope(targets)}>
                  <UsersRound size={16} />
                  적용 대상 변경
                </Button>
              )}
            </div>
          </section>
          <section className="biz-card ma-policy-editor">
            {!disabled && (current.rules || edited.includes(kind)) && (
              <div className="biz-between">
                {current.rules ? (
                  <Badge tone="neutral">
                    {inherited ? '회사 기본' : '최신 발행'} v{current.version} ·{' '}
                    {dayLabel(current.effectiveFrom, true)}부터
                  </Badge>
                ) : null}
                {edited.includes(kind) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDraft({ ...draft, [kind]: before[kind] })}
                  >
                    변경 취소
                  </Button>
                )}
              </div>
            )}
            {disabled ? (
              <Notice tone="warning">
                대상 팀의 기준 버전이 달라요. 같은 버전인 팀만 선택하거나 팀별로 설정해 주세요.
              </Notice>
            ) : (
              <>
                {!current.rules && <Notice tone="warning">정책을 발행해야 구성원이 신청할 수 있어요.</Notice>}
                {kind === 'work' ? (
                  <WorkFields
                    rules={draft.work}
                    fields={fields}
                    change={(work) => setDraft({ ...draft, work })}
                  />
                ) : kind === 'leave' ? (
                  <LeaveFields
                    rules={draft.leave}
                    dailyMinutes={next.work.dailyMinutes}
                    fields={fields}
                    change={(leave) => setDraft({ ...draft, leave })}
                  />
                ) : (
                  <ApprovalFields
                    rules={draft.approval}
                    directory={{ people, names, teams, session }}
                    fields={fields}
                    change={(approval) => setDraft({ ...draft, approval })}
                  />
                )}
              </>
            )}
          </section>
          <section className="biz-card ma-publish">
            <div className="biz-between">
              <h2 className="ma-title">
                <IconTile icon={Send} size="section" />
                정책 발행
              </h2>
              {dirty.length > 0 && <Badge tone="neutral">{dirty.length}개 변경</Badge>}
            </div>
            <small>
              {zoneLabel(session.timeZone)} 기준 · 이미 시작한 근무와 상신한 문서에는 기존 정책이 적용돼요.
            </small>
            <div className="biz-columns">
              <label htmlFor="biz-effective">
                적용 시작일
                <Input
                  id="biz-effective"
                  type="date"
                  value={date}
                  min={today}
                  onChange={(e) => setDate(e.target.value)}
                  {...fields.field('effective', {
                    late: (value) => value < today && '오늘 또는 이후 날짜를 선택해 주세요.',
                  })}
                />
                {fields.message('effective')}
              </label>
              <label htmlFor="biz-policy-reason">
                변경 사유
                <Textarea
                  id="biz-policy-reason"
                  value={reason}
                  rows={2}
                  onChange={(e) => setReason(e.target.value)}
                  {...fields.field('reason', { limit: 500 })}
                />
                {fields.message('reason')}
              </label>
            </div>
            {split.map((key) => (
              <Notice key={key} tone="warning">
                {labels[key]} · 팀마다 정책 버전이 달라요. 한 팀씩 선택해 발행해 주세요.
              </Notice>
            ))}
            {dirty.length > 0 && <p>발행 대상 · {dirty.map((key) => labels[key]).join(', ')}</p>}
            <div className="biz-actions">
              <Button disabled={!publishable} onClick={openReview}>
                변경 검토
                <ChevronRight size={16} />
              </Button>
            </div>
          </section>
        </div>
      )}
      {scope && (
        <Modal open title="근무·휴가 적용 대상" onOpenChange={() => changeScope(undefined)}>
          <div className="biz-form">
            <Button variant={scope.length ? 'secondary' : 'primary'} onClick={() => changeScope([])}>
              회사 전체 기본값
            </Button>
            <fieldset className="biz-picker">
              <legend>
                팀별 예외 <Badge>{scope.length}개 팀</Badge>
              </legend>
              <div>
                {teams.map((team) => (
                  <Checkbox
                    key={team.id}
                    label={team.name}
                    checked={scope.includes(team.id)}
                    onChange={() => changeScope(toggle(scope, team.id))}
                  />
                ))}
                {!teams.length && <p>등록된 팀이 없어요.</p>}
              </div>
            </fieldset>
            <p>팀을 선택하지 않으면 회사 전체에 적용돼요.</p>
            {unsaved && (
              <Notice tone="warning">대상을 다시 불러오면 발행하지 않은 변경 사항은 사라져요.</Notice>
            )}
            <div className="mx-actions">
              <Button variant="secondary" onClick={() => changeScope(undefined)}>
                취소
              </Button>
              <Button onClick={() => select([...scope])}>불러오기</Button>
            </div>
          </div>
        </Modal>
      )}
      {review && (
        <Modal
          open
          title="발행 전 확인"
          onOpenChange={() => {
            if (!save.busy) setReview(false)
          }}
          onAfterClose={() => {
            const field = blamed.current
            blamed.current = undefined
            if (field) fields.show(...field)
          }}
        >
          <div className="biz-form">
            <dl className="biz-facts">
              <dt>적용 시작일</dt>
              <dd>
                {dayLabel(date, true)} ({zoneLabel(session.timeZone)})
              </dd>
              <dt>변경 사유</dt>
              <dd className="biz-text">{reason}</dd>
            </dl>
            {conflict && (
              <Notice tone="warning">
                다른 관리자가 먼저 정책을 변경했어요. 최신 정책과 비교한 뒤 내 수정안으로 교체할지 결정해
                주세요.
              </Notice>
            )}
            {!dirty.length && <Notice>현재 정책과 달라진 내용이 없어요.</Notice>}
            {dirty.map((key) => (
              <PolicyReview
                key={key}
                title={`${labels[key]} · ${key === 'approval' ? '회사 전체' : label}`}
                original={base[key][0]}
                next={next[key]}
                names={names}
                split={mixed(base, key)}
              />
            ))}
            {alertFor(save.error)}
            <div className="mx-actions">
              <Button variant="secondary" disabled={save.busy} onClick={() => setReview(false)}>
                편집으로
              </Button>
              <Button loading={save.busy} onClick={publish} disabled={!publishable}>
                <Check size={16} />
                {conflict ? '다시 발행' : '정책 발행'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

function HistoryDialog({ client, session, close }: BusinessProps & { close: () => void }) {
  const [kind, choose] = useState('')
  const history = useLoad(
    useCallback(
      (signal: AbortSignal) => client.list<Schema['AdminChange']>('/admin/change-history', { signal }),
      [client],
    ),
  )
  const groups = new Map<string, Schema['AdminChange'][]>()
  for (const row of history.data ?? []) {
    if (!kinds.some((k) => row.category === `${k}Policy`) || (kind && row.category !== `${kind}Policy`))
      continue
    const id = row.releaseId ?? row.id
    groups.set(id, [...(groups.get(id) ?? []), row])
  }
  return (
    <Modal open width="narrow" title="정책 발행 이력" onOpenChange={close}>
      <div className="biz-form">
        <Select compact value={kind} onChange={(e) => choose(e.target.value)} aria-label="발행 종류">
          <option value="">모든 정책</option>
          {kinds.map((k) => (
            <option value={k} key={k}>
              {labels[k]}
            </option>
          ))}
        </Select>
        {!history.data ? (
          <Loading {...history} />
        ) : !groups.size ? (
          <EmptyState icon={History} title="발행 이력이 없어요" />
        ) : (
          Array.from(groups, ([id, rows]) => (
            <div key={id} className="biz-inset">
              <strong>
                {rows[0].actor.displayName} · {stamp(rows[0].at, session.timeZone)}
              </strong>
              {rows.map((row) => (
                <p key={row.id}>
                  {labels[row.category.replace('Policy', '') as Kind]} v{row.version}
                  {row.effectiveFrom && ` · ${dayLabel(row.effectiveFrom, true)}부터`}
                </p>
              ))}
            </div>
          ))
        )}
      </div>
    </Modal>
  )
}
