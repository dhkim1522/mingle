import type { Schema } from '@mingle/contracts'
import { Badge, Button, Drawer, Input, Notice, Textarea } from '@mingle/ui'
import { Check, ChevronRight, FilePenLine, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from './api'
import {
  type Approval,
  type BusinessProps,
  type Delegation,
  emptyStage,
  kindLabels,
  minutes,
  nameOf,
  PeoplePicker,
  period,
  problem,
  type Readers,
  RefreshNotice,
  Route,
  type Stage,
  StageBuilder,
  State,
  stageProblem,
  unitLabels,
  workLabels,
  useBusinessData,
  useWrite,
} from './business-common'
import { alertFor, Loading, read, stamp, submitted, useAction, useDiscardGuard } from './controls'
import { Files } from './files'
import { LeaveForm } from './business-request'

type DocumentProps = BusinessProps & {
  readers: Readers
  id: string
  openLeaveDraft: (id: string) => void
  close: () => void
  saved: (item: Approval) => void
}
type ContentProps = Omit<DocumentProps, 'id'> & { item: Approval; reload: () => void }
export function DocumentDrawer(props: DocumentProps) {
  const { client, id, close } = props
  const guard = useDiscardGuard()
  const creating = id === 'new'
  const doc = useBusinessData(
    useCallback(
      async (signal: AbortSignal) =>
        creating ? null : client.request<Approval>(`/approvals/${id}`, { signal }),
      [client, id, creating],
    ),
    { keepEditor: true },
  )
  const item = doc.data
  const [editing, edit] = useState(false)
  const [copying, copy] = useState(false)
  const [busy, setBusy] = useState(false)
  const canCopy =
    item?.authorId === props.session.membership.membershipId &&
    (['rejected', 'systemClosed', 'withdrawn'].includes(item.state) ||
      (item.state === 'draft' && !!item.leave))
  if (copying && canCopy && item?.leave) {
    return (
      <LeaveForm {...props} previous={item.leave} close={() => copy(false)} created={props.openLeaveDraft} />
    )
  }
  const title = copying
    ? '다시 기안'
    : creating
      ? '새 기안'
      : editing
        ? '초안 편집'
        : item?.state === 'draft'
          ? '초안 검토'
          : '결재 상세'
  function saved(next: Approval) {
    guard.reset()
    edit(false)
    copy(false)
    props.saved(next)
    if (!creating) doc.reload()
  }
  return (
    <Drawer
      title={title}
      open
      onOpenChange={() => {
        if (!busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <RefreshNotice retry={props.readers.retryRefresh} />
      <RefreshNotice retry={doc.retryRefresh} />
      <div
        className="biz-form"
        onChangeCapture={creating || editing || copying ? guard.markEdited : undefined}
      >
        {creating ? (
          <DraftForm {...props} lock={setBusy} saved={saved} />
        ) : !item ? (
          <Loading {...doc} />
        ) : copying && canCopy ? (
          <>
            <Notice>제목, 본문과 금액을 새 초안에 복사했어요. 첨부와 결재선은 다시 지정해 주세요.</Notice>
            <DraftForm
              {...props}
              lock={setBusy}
              template={item}
              saved={saved}
              cancel={() =>
                guard.request(() => {
                  guard.reset()
                  copy(false)
                })
              }
            />
          </>
        ) : editing && item.state === 'draft' ? (
          <DraftForm
            {...props}
            lock={setBusy}
            item={item}
            saved={saved}
            cancel={() =>
              guard.request(() => {
                guard.reset()
                edit(false)
              })
            }
          />
        ) : (
          <>
            <DocumentBody
              {...props}
              item={item}
              reload={doc.reload}
              edit={() => edit(true)}
              saved={saved}
              lock={setBusy}
            />
            {canCopy && (
              <Button
                disabled={busy}
                variant={item.state === 'draft' ? 'secondary' : 'primary'}
                onClick={() => copy(true)}
              >
                <RotateCcw size={16} />
                {item.state === 'draft'
                  ? '휴가를 다시 계산해 새 초안 작성'
                  : item.leave
                    ? '휴가 다시 신청'
                    : '다시 기안'}
              </Button>
            )}
          </>
        )}
      </div>
    </Drawer>
  )
}

type Lock = { lock: (busy: boolean) => void }
function DraftForm({
  client,
  item,
  template,
  saved,
  lock,
  cancel,
}: BusinessProps &
  Lock & { item?: Approval; template?: Approval; saved: (item: Approval) => void; cancel?: () => void }) {
  const action = useAction()
  const send = useWrite(client)
  const [base, reset] = useState(item)
  const initial = base ?? template
  const [conflict, setConflict] = useState<Approval>()
  function save(form: FormData) {
    const body: Schema['Draft'] = { title: read(form, 'title'), body: read(form, 'body') }
    const amount = read(form, 'amount')
    if (amount) body.amountKrw = Number(amount)
    if (!body.title) {
      action.setError('문서 제목을 입력하세요.')
      return
    }
    void action.run(async () => {
      lock(true)
      const path = base ? `/approvals/${base.id}` : '/approvals'
      try {
        saved(await send<Approval>(path, body, base?.etag, base ? 'PATCH' : 'POST'))
      } catch (e) {
        if (base && e instanceof ApiError && e.status === 412)
          setConflict(await client.request<Approval>(path))
        else action.setError(problem(e))
      } finally {
        lock(false)
      }
    })
  }
  return (
    <form className="biz-stack" onSubmit={submitted(save)}>
      <label htmlFor="biz-title">
        문서 제목
        <Input id="biz-title" name="title" required maxLength={500} defaultValue={initial?.title} />
      </label>
      <label htmlFor="biz-amount">
        금액 (원, 선택)
        <Input
          id="biz-amount"
          name="amount"
          type="number"
          min={0}
          max={Number.MAX_SAFE_INTEGER}
          defaultValue={initial?.amountKrw}
        />
      </label>
      <label htmlFor="biz-body">
        본문
        <Textarea id="biz-body" name="body" rows={7} defaultValue={initial?.body} />
      </label>
      <p className="biz-muted">초안은 나만 볼 수 있습니다. 저장 후 파일을 첨부하고 결재자를 지정하세요.</p>
      {conflict && (
        <Notice tone="warning">
          <div className="biz-stack">
            <b>다른 곳에서 문서를 변경했어요.</b>
            <p>최신 제목 · {conflict.title}</p>
            <p>금액 · {conflict.amountKrw?.toLocaleString('ko-KR') ?? '없음'}</p>
            <p className="biz-text">{conflict.body}</p>
            {conflict.state === 'draft' && (
              <Button
                variant="secondary"
                onClick={() => {
                  reset(conflict)
                  setConflict(undefined)
                }}
              >
                내가 작성한 내용 유지
              </Button>
            )}
          </div>
        </Notice>
      )}
      {alertFor(action.error)}
      <div className="biz-actions">
        {cancel && (
          <Button variant="secondary" disabled={action.busy} onClick={cancel}>
            편집 취소
          </Button>
        )}
        <Button type="submit" disabled={!!conflict} loading={action.busy}>
          초안 저장
        </Button>
      </div>
    </form>
  )
}

function DocumentBody(props: ContentProps & Lock & { edit: () => void }) {
  const {
    item,
    readers: { people },
    session,
    client,
    reload,
    edit,
  } = props
  const [uploading, setUploading] = useState(false)
  const author = item.authorId === session.membership.membershipId
  const draft = item.state === 'draft' && author
  const zone = session.timeZone
  const leave = item.leave
  return (
    <>
      <div className="biz-between">
        <State state={item.state} />
        <small>
          {kindLabels[item.kind]} · {nameOf(people, item.authorId)}
        </small>
      </div>
      <h3>{item.title}</h3>
      {leave ? (
        <div className="biz-inset">
          <strong>
            {unitLabels[leave.period.unit]}
            {leave.period.workMode && ' · ' + workLabels[leave.period.workMode]}
          </strong>
          <p>{period(leave.period.startsAt, leave.period.endsAt, zone)}</p>
          <small>
            {zone} · {leave.minutesToDebit ? `차감 기준 ${minutes(leave.minutesToDebit)}` : '잔액 차감 없음'}
          </small>
          {leave.reason && <p className="biz-text">사유 · {leave.reason}</p>}
        </div>
      ) : (
        <>
          {item.amountKrw !== undefined && <strong>금액 · {item.amountKrw.toLocaleString('ko-KR')}원</strong>}
          {item.body && <p className="biz-text">{item.body}</p>}
          {draft && (
            <Button size="sm" variant="secondary" disabled={uploading} onClick={edit}>
              <FilePenLine size={16} />
              초안 편집
            </Button>
          )}
        </>
      )}
      {(draft || item.attachmentIds.length > 0) && (
        <Files
          client={client}
          ids={item.attachmentIds}
          upload={draft ? { parentType: 'approval', parentId: item.id } : undefined}
          onBusy={(value) => {
            setUploading(value)
            props.lock(value)
          }}
          onUploaded={reload}
        />
      )}
      {draft ? (
        <SubmitRoute {...props} uploading={uploading} />
      ) : (
        <DecisionPanel {...props} key={item.etag} />
      )}
    </>
  )
}

function SubmitRoute({
  readers: { policies, people },
  item,
  client,
  reload,
  saved,
  lock,
  uploading,
}: ContentProps & Lock & { uploading: boolean }) {
  const policy = policies.approval
  const modes = policy?.enabledModes ?? []
  const auto = item.kind === 'general' && item.amountKrw !== undefined && modes.includes('amountRoute')
  const [stages, update] = useState<Stage[]>(() => [emptyStage(modes)])
  const [refs, setRefs] = useState<string[]>([])
  const [review, setPreview] = useState<{ signature: string; response: Schema['RoutePreview'] }>()
  const flow = useAction()
  const send = useWrite(client)
  if (!policy)
    return (
      <Notice tone="warning">결재 정책이 없어 상신할 수 없어요. 고객사 관리자에게 설정을 요청하세요.</Notice>
    )
  const candidates = people.filter((p) => p.id !== item.authorId)
  const blocked = new Set(auto ? [] : stages.flatMap((stage) => stage.approverIds))
  const available = candidates.filter((p) => !blocked.has(p.id))
  const references = modes.includes('reference')
    ? refs.filter((id) => available.some((person) => person.id === id))
    : []
  const body: Schema['Submit'] = {
    policyVersion: policy.version,
    ...(auto ? {} : { stages }),
    ...(references.length ? { referenceIds: references } : {}),
  }
  const signature = JSON.stringify([item.etag, body])
  const preview = review?.signature === signature ? review.response : undefined
  const path = `/approvals/${item.id}`
  function act() {
    void flow.run(async () => {
      if (!auto) {
        const invalid = stageProblem(stages, modes, candidates)
        if (invalid) {
          flow.setError(invalid)
          return
        }
      }
      lock(true)
      try {
        if (preview) saved(await send<Approval>(`${path}/submit`, body, item.etag))
        else
          setPreview({
            signature,
            response: await send<Schema['RoutePreview']>(`${path}/route-preview`, body, item.etag),
          })
      } catch (e) {
        flow.setError(problem(e))
        if (e instanceof ApiError && [409, 412].includes(e.status)) {
          setPreview(undefined)
          reload()
          window.dispatchEvent(new Event('mingle:business'))
        }
      } finally {
        lock(false)
      }
    })
  }
  return (
    <section className="biz-stack biz-separator">
      <div className="biz-between">
        <h3>{preview ? '상신 전 확인' : '결재선'}</h3>
        <Badge tone="neutral">정책 v{policy.version}</Badge>
      </div>
      {preview ? (
        <>
          <div className="biz-inset">
            <strong>
              {preview.source === 'policy' ? '금액 기준으로 지정된 결재선' : '직접 지정한 결재선'}
            </strong>
            <Route people={people} stages={preview.stages} refs={preview.referenceIds} />
          </div>
          <p>
            상신 후에는 본문과 결재선을 수정할 수 없습니다. 첫 결재자가 처리하기 전까지 회수할 수 있습니다.
          </p>
        </>
      ) : (
        <fieldset className="biz-stack" disabled={flow.busy}>
          {auto ? (
            <Notice>문서 금액에 맞는 결재선을 검토 단계에서 확인하세요.</Notice>
          ) : (
            <StageBuilder enabled={modes} people={candidates} stages={stages} onChange={update} />
          )}
          {modes.includes('reference') && (
            <PeoplePicker title="참조자" people={available} ids={references} onChange={setRefs} />
          )}
          {!auto && stages.some((step) => step.mode === 'parallel') && (
            <small>병렬 합의는 전원이 승인해야 완료됩니다.</small>
          )}
          {references.length > 0 && <small>참조자는 문서만 열람할 수 있습니다.</small>}
        </fieldset>
      )}
      {alertFor(flow.error)}
      <div className="biz-actions">
        {preview && (
          <Button
            variant="secondary"
            disabled={flow.busy}
            onClick={() => {
              setPreview(undefined)
              flow.setError('')
            }}
          >
            결재선 수정
          </Button>
        )}
        <Button onClick={act} loading={flow.busy} disabled={uploading}>
          {preview ? '상신하기' : '결재선 검토'}
          <ChevronRight size={16} />
        </Button>
      </div>
    </section>
  )
}

export function grantState(d: Delegation, now: number) {
  if (d.revoked) return '철회'
  if (now >= Date.parse(d.toTime)) return '종료'
  return now < Date.parse(d.fromTime) ? '예정' : '위임 중'
}
export function useGrantClock(delegations: Delegation[], reload: () => void) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const next = delegations
      .filter((d) => !d.revoked)
      .flatMap((d) => [Date.parse(d.fromTime), Date.parse(d.toTime)])
      .filter((v) => v > now)
    if (!next.length) return
    const timer = window.setTimeout(
      () => {
        setNow(Date.now())
        reload()
      },
      Math.min(2_147_000_000, Math.max(0, Math.min(...next) - Date.now() + 25)),
    )
    return () => window.clearTimeout(timer)
  }, [delegations, now, reload])
  return now
}

const verdicts = {
  waiting: '순서 대기',
  active: '결재 대기',
  approved: '승인',
  rejected: '반려',
  cancelled: '취소',
}
type ActionChoice = { type: 'approve' | 'reject'; stepId: string; grant?: Delegation } | { type: 'withdraw' }
function DecisionPanel({
  item,
  session,
  client,
  readers: { people, delegations },
  saved,
  reload,
  lock,
}: ContentProps & Lock) {
  const me = session.membership.membershipId
  const pending = item.state === 'pending'
  const author = item.authorId === me
  const reference = item.referenceIds.includes(me)
  const canWithdraw = author && pending && !item.steps.some((s) => ['approved', 'rejected'].includes(s.state))
  const now = useGrantClock(delegations, reload)
  const [choice, choose] = useState<ActionChoice>()
  const action = useAction()
  const send = useWrite(client)
  function currentActor(step: Schema['Step']) {
    if (!pending || author || reference || step.state !== 'active') return
    if (item.steps.some((s) => s.order === step.order && s.actualActorId === me)) return
    if (step.approverId === me) return { own: true }
    if (item.steps.some((s) => s.order === step.order && s.approverId === me)) return
    const grant = delegations.find(
      (d) =>
        d.grantorId === step.approverId &&
        d.delegateId === me &&
        (d.scope === item.kind || d.scope === 'all') &&
        grantState(d, now) === '위임 중',
    )
    if (grant) return { grant }
  }
  const actionable = item.steps.some((step) => currentActor(step))
  const confirmation =
    choice &&
    (choice.type === 'withdraw'
      ? canWithdraw
      : item.steps.some(
          (s) => s.id === choice.stepId && currentActor(s) && currentActor(s)?.grant?.id === choice.grant?.id,
        ))
  function decide(form: FormData) {
    if (!choice || !confirmation) return
    void action.run(async () => {
      const reason = read(form, 'reason')
      if (choice.type === 'reject' && !reason) {
        action.setError('반려 사유를 입력하세요.')
        return
      }
      const path = `/approvals/${item.id}`
      lock(true)
      try {
        if (choice.type === 'withdraw') saved(await send<Approval>(`${path}/withdraw`, undefined, item.etag))
        else {
          const base = { stepId: choice.stepId, ...(choice.grant ? { delegationId: choice.grant.id } : {}) }
          const body: Schema['Decision'] =
            choice.type === 'approve'
              ? { ...base, decision: 'approve' }
              : { ...base, decision: 'reject', reason }
          saved(await send<Approval>(`${path}/decisions`, body, item.etag))
        }
        choose(undefined)
      } catch (e) {
        action.setError(problem(e))
        if (e instanceof ApiError && [403, 404, 409, 412].includes(e.status)) {
          choose(undefined)
          reload()
          window.dispatchEvent(new Event('mingle:business'))
        }
      } finally {
        lock(false)
      }
    })
  }
  return (
    <section className="biz-stack biz-separator">
      <div className="biz-between">
        <h3>결재 순서</h3>
        {item.policyVersion && <Badge tone="neutral">정책 v{item.policyVersion}</Badge>}
      </div>
      {item.closedReason === 'approverSuspended' && (
        <Notice tone="warning">
          결재자의 계정이 정지돼 결재가 종료됐습니다.{author && ' 결재자를 바꿔 다시 기안하세요.'}
        </Notice>
      )}
      {reference && <Notice>참조자는 문서만 열람할 수 있습니다.</Notice>}
      {item.steps.map((step) => {
        const actor = currentActor(step)
        const grant = actor?.grant
        return (
          <div key={step.id} className="biz-inset">
            <div className="biz-between">
              <b>
                {step.order}단계 · {nameOf(people, step.approverId)}
              </b>
              <Badge
                tone={
                  step.state === 'approved'
                    ? 'success'
                    : step.state === 'rejected'
                      ? 'danger'
                      : step.state === 'active'
                        ? 'accent'
                        : 'neutral'
                }
              >
                {verdicts[step.state]}
              </Badge>
            </div>
            <small>
              {step.mode === 'parallel' ? '병렬 합의' : '순차 결재'}
              {step.decidedAt && ` · ${stamp(step.decidedAt, session.timeZone)}`}
            </small>
            {step.actualActorId && (
              <p>
                {step.delegationId ? '대결자' : '처리자'} · {nameOf(people, step.actualActorId)}
              </p>
            )}
            {step.reason && <p className="biz-text">반려 사유 · {step.reason}</p>}
            {grant && (
              <Notice>
                {nameOf(people, grant.grantorId)}님을 대신해 결재합니다.{' '}
                {stamp(grant.toTime, session.timeZone)}에 끝나요.
              </Notice>
            )}
            {actor && !confirmation && (
              <div className="biz-actions">
                <Button
                  variant="secondary"
                  onClick={() => choose({ type: 'reject', stepId: step.id, grant })}
                >
                  반려
                </Button>
                <Button onClick={() => choose({ type: 'approve', stepId: step.id, grant })}>
                  <Check size={16} />
                  {grant ? '대결 승인' : '승인'}
                </Button>
              </div>
            )}
          </div>
        )
      })}
      {!!item.referenceIds.length && (
        <p>참조 · {item.referenceIds.map((id) => nameOf(people, id)).join(', ')}</p>
      )}
      {pending && !actionable && !reference && !author && (
        <small>아직 내 결재 차례가 아니거나 이미 처리한 문서예요.</small>
      )}
      {canWithdraw && !confirmation && (
        <Button variant="secondary" onClick={() => choose({ type: 'withdraw' })}>
          <RotateCcw size={16} />
          회수
        </Button>
      )}
      {alertFor(action.error)}
      {confirmation && choice && (
        <form className="biz-stack biz-separator" onSubmit={submitted(decide)}>
          <b>
            {choice.type === 'withdraw'
              ? '상신한 문서를 회수할까요?'
              : choice.type === 'approve'
                ? '이 문서를 승인할까요?'
                : '문서를 반려할까요?'}
          </b>
          {choice.type !== 'withdraw' && choice.grant && (
            <p>
              원 결재자 · {nameOf(people, choice.grant.grantorId)} / 대결자 · {nameOf(people, me)}
            </p>
          )}
          {choice.type === 'reject' && (
            <label htmlFor="biz-reason">
              반려 사유
              <Textarea id="biz-reason" name="reason" required maxLength={2000} rows={3} />
            </label>
          )}
          <div className="biz-actions">
            <Button variant="secondary" disabled={action.busy} onClick={() => choose(undefined)}>
              취소
            </Button>
            <Button
              type="submit"
              variant={choice.type === 'approve' ? 'primary' : 'danger'}
              loading={action.busy}
            >
              {choice.type === 'withdraw'
                ? '회수 확정'
                : choice.type === 'approve'
                  ? '승인 확정'
                  : '반려 확정'}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
