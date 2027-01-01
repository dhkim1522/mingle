import type { Schema } from '@mingle/contracts'
import {
  Badge,
  Button,
  Checkbox,
  IconTile,
  Input,
  Modal,
  Notice,
  PickFilter,
  PickPerson,
  Textarea,
  toast,
} from '@mingle/ui'
import { Check, ChevronRight, Send, SlidersHorizontal } from 'lucide-react'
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
import { alertFor, Loading, useAction, useLoad } from './controls'
import { type FieldControl, useFieldErrors } from './field-errors'
import { Floating } from './people-picker'
import { sameRules } from './policy-changes'
import { PolicyReview } from './policy-review'
import { dayLabel, wallClock } from './workspace-data'

type Kind = keyof Rules
type Extra = 'forms' | 'network'
/** Each admin menu edits, reviews, and publishes only its own policies. */
const areas: Record<'attendance' | 'approval', { label: string; kinds: Kind[]; extra: Extra }> = {
  attendance: { label: '근태 설정 메뉴', kinds: ['work', 'leave'], extra: 'network' },
  approval: { label: '결재 설정 메뉴', kinds: ['approval'], extra: 'forms' },
}
type Area = keyof typeof areas
const labels = { work: '근무 시간', leave: '휴가', approval: '결재선' }
const unpublished = {
  work: '정책을 발행해야 구성원이 출퇴근을 기록할 수 있어요.',
  leave: '정책을 발행해야 구성원이 휴가를 신청할 수 있어요.',
  approval: '정책을 발행해야 구성원이 결재를 요청할 수 있어요.',
}
/** Kept with the first release, which has nothing to explain a change from. */
const firstReason = '첫 발행'
const extras = { forms: '결재 양식', network: '출퇴근 제한' }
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
function differs(kinds: Kind[], before: Rules, after: Rules, versions: Versions) {
  const [old, next] = [published(before, versions), published(after, versions)]
  return kinds.filter((kind) => !sameRules(old[kind], next[kind]))
}

export function Policies({
  area,
  client,
  session,
  initialKind = areas[area].kinds[0],
  onDirtyChange,
}: BusinessProps & {
  area: Area
  initialKind?: Kind
  onDirtyChange: (dirty: boolean) => void
}) {
  const [kind, setKind] = useState<Kind>(initialKind)
  const [targets, select] = useState<string[]>([])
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
            area={area}
            onDirtyChange={onDirtyChange}
            kind={kind}
            setKind={setKind}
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
    </div>
  )
}

/** The teams whose policies are shown. Several are chosen one after another and read when the list closes. */
function ScopeField({
  teams,
  value,
  onChange,
  field,
}: {
  teams: Team[]
  value: string[]
  onChange: (ids: string[]) => void
  field?: FieldControl
}) {
  const [chosen, choose] = useState<string[]>()
  const name = '근무·휴가 적용 대상'
  const close = (ids = value) => {
    choose(undefined)
    if (ids.length !== value.length || ids.some((id) => !value.includes(id))) onChange(ids)
  }
  return (
    <Floating
      name={name}
      open={!!chosen}
      onOpenChange={(open) => (open ? choose(value) : close(chosen))}
      align="start"
      trigger={
        <PickFilter
          className="ma-scope-field"
          label={name}
          value={scopeLabel(teams, chosen ?? value)}
          {...field}
        />
      }
    >
      <div className="mg-pick-box">
        <ul className="mg-pick-scroll ma-scope-list">
          <PickPerson
            name="회사 전체"
            kind="one"
            checked={!(chosen ?? value).length}
            onPick={() => close([])}
          />
          {teams.map((team) => (
            <li key={team.id}>
              <Checkbox
                label={team.name}
                checked={(chosen ?? value).includes(team.id)}
                onChange={() => choose((ids = value) => toggle(ids, team.id))}
              />
            </li>
          ))}
          {!teams.length && <li className="mg-pick-empty">등록된 조직이 없어요.</li>}
        </ul>
      </div>
    </Floating>
  )
}

type EditorProps = BusinessProps & {
  area: Area
  kind: Kind
  onDirtyChange: (dirty: boolean) => void
  setKind: (kind: Kind) => void
  versions: Versions
  people: Person[]
  names: PersonLabel[]
  teams: Team[]
  targets: string[]
  select: (targets: string[]) => void
  done: () => void
}
function Editor({
  area,
  client,
  session,
  targets,
  versions,
  people,
  names,
  teams,
  select,
  done,
  kind,
  setKind,
  onDirtyChange,
}: EditorProps) {
  const { kinds, extra: extraTab } = areas[area]
  const [base, rebase] = useState(versions)
  const [draft, setDraft] = useState<Rules>(() => formValues(base, targets))
  const [review, setReview] = useState(false)
  const [conflict, warn] = useState(false)
  // The teams chosen while unpublished changes would be lost by reading their policies.
  const [scope, changeScope] = useState<string[]>()
  // This tab saves on its own and keeps this editor mounted, so unpublished policy changes stay intact.
  const [extra, showExtra] = useState(false)
  const [picked, setDate] = useState<string>()
  const [reason, setReason] = useState('')
  const save = useAction()
  const write = useWrite(client)
  // Keys: 'effective', 'targets', 'reason', and the policy fields from validation, which start with their kind.
  const fields = useFieldErrors<string>('biz-policy')
  // A field the server blamed, shown once the review dialog has closed and returned its focus.
  const blamed = useRef<[string, string]>(undefined)
  const before = formValues(base, targets)
  const edited = differs(kinds, before, draft, base)
  // A first policy starts filled in, so it can be published as it stands from its own tab.
  const dirty = kinds.filter((key) => edited.includes(key) || (key === kind && !base[key][0].rules))
  // Nothing is replaced, so there is no change to explain and no reason to wait.
  const first = dirty.length > 0 && dirty.every((key) => !base[key][0].rules)
  const next = published(draft, base)
  const unsaved = !!(edited.length || picked || reason)
  useEffect(() => {
    onDirtyChange(unsaved)
    return () => onDirtyChange(false)
  }, [unsaved, onDirtyChange])
  const current = base[kind][0]
  const today = wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  const date = picked ?? (first ? today : '')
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
      reason: first || reason.trim() ? undefined : '변경 사유를 입력해 주세요.',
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
      const attributes = { effectiveFrom: date, reason: first ? firstReason : reason.trim() }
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
      const only = dirty[0]
      const one = payload[only]
      if (!one) return
      try {
        if (dirty.length === 1) await write(endpoint + only, one.policy, one.expectedTag, 'PUT')
        else await write(`${endpoint}publish`, payload)
        toast.success(`${dirty.map((key) => labels[key]).join(' · ')} 정책을 발행했어요.`, {
          description: `${dayLabel(date)}부터 적용돼요.`,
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
          // Someone published first, so this is a change now and the reason has not been asked for yet.
          if (first) setDate(date)
          if (first && !reason.trim()) {
            blamed.current = ['reason', '변경 사유를 입력해 주세요.']
            setReview(false)
          }
        } else if (
          e instanceof ApiError &&
          (e.code === 'POLICY_CONFLICT' ||
            e.code === 'POLICY_DATE_PAST' ||
            e.code === 'INVALID_SCHEDULE' ||
            e.code === 'INVALID_ROUTE')
        ) {
          const schedule = draft.work.schedules[0]
          const key =
            e.code === 'POLICY_CONFLICT'
              ? 'targets'
              : e.code === 'POLICY_DATE_PAST'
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
          if (e.code === 'INVALID_SCHEDULE') setKind('work')
          else if (e.code === 'INVALID_ROUTE') setKind('approval')
          setReview(false)
        } else save.setError(problem(e))
      }
    })
  }
  const inherited =
    kind !== 'approval' &&
    !!targets.length &&
    current.rules &&
    'targetTeamIds' in current.rules &&
    !current.rules.targetTeamIds.length
  return (
    <>
      <div className="ma-setting-tabs">
        <fieldset className="mg-tabs biz-tabs biz-policy-tabs" aria-label={areas[area].label}>
          {kinds.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={!extra && key === kind}
              onClick={() => {
                showExtra(false)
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
          <button type="button" aria-pressed={extra} onClick={() => showExtra(true)}>
            {extras[extraTab]}
          </button>
        </fieldset>
      </div>
      {extra && extraTab === 'network' ? (
        <AttendanceNetworks client={client} />
      ) : extra ? (
        <ApprovalForms client={client} session={session} people={people} names={names} teams={teams} />
      ) : (
        <div className="ma-policy" data-choose-scope={kind === 'approval' ? undefined : ''}>
          {kind !== 'approval' && (
            <section className="biz-card ma-scope">
              <h2 className="ma-title">
                <IconTile icon={SlidersHorizontal} size="section" />
                근무·휴가 적용 대상
              </h2>
              <ScopeField
                teams={teams}
                value={targets}
                onChange={(ids) => (unsaved ? changeScope(ids) : select(ids))}
                field={fields.field('targets')}
              />
              {fields.message('targets')}
            </section>
          )}
          <section className="biz-card ma-policy-editor">
            {!disabled && (current.rules || edited.includes(kind)) && (
              <div className="biz-between">
                {current.rules ? (
                  <div className="biz-inline">
                    {inherited && <Badge tone="neutral">회사 기본</Badge>}
                    <small>{dayLabel(current.effectiveFrom, true)}부터 적용</small>
                  </div>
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
                대상 조직의 기존 정책이 달라요. 정책이 같은 조직만 선택하거나 조직별로 설정해 주세요.
              </Notice>
            ) : (
              <>
                {!current.rules && <Notice tone="warning">{unpublished[kind]}</Notice>}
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
              {session.timeZone} 기준 · 이미 시작한 근무와 결재를 요청한 문서에는 기존 정책이 적용돼요.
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
              {!first && (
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
              )}
            </div>
            {split.map((key) => (
              <Notice key={key} tone="warning">
                {labels[key]} · 조직마다 정책이 달라요. 한 조직씩 선택해 발행해 주세요.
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
        <Modal
          open
          width="narrow"
          title="적용 대상을 변경할까요?"
          description="발행하지 않은 변경 사항이 사라져요."
          onOpenChange={() => changeScope(undefined)}
        >
          <div className="mx-actions">
            <Button variant="secondary" onClick={() => changeScope(undefined)}>
              계속 작성
            </Button>
            <Button onClick={() => select(scope)}>변경</Button>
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
            <dl className="mx-facts biz-inset">
              <div>
                <dt>적용 시작일</dt>
                <dd>
                  {dayLabel(date, true)} ({session.timeZone})
                </dd>
              </div>
              {!first && (
                <div>
                  <dt>변경 사유</dt>
                  <dd className="biz-text">{reason}</dd>
                </div>
              )}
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
                dailyMinutes={next.work.dailyMinutes}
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
                이전
              </Button>
              <Button loading={save.busy} onClick={publish} disabled={!publishable}>
                <Check size={16} />
                {conflict ? '재발행' : '정책 발행'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
