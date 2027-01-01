import type { Schema } from '@mingle/contracts'
import { Badge, Button, Modal, Notice, Steps, Textarea } from '@mingle/ui'
import { Check, FilePenLine, RotateCcw } from 'lucide-react'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { MemberAvatar } from './photos'
import { ApiError } from './api'
import {
  type Approval,
  type BusinessProps,
  type Delegation,
  decisionProblem,
  fieldHint,
  kindLabels,
  leaveDates,
  leaveDebit,
  leaveDuration,
  nameOf,
  problem,
  type Readers,
  RefreshNotice,
  Route,
  type Stage,
  State,
  useBusinessData,
  useWrite,
  workLabels,
} from './business-common'
import {
  type FormDef,
  FormPicker,
  FormValuesView,
  formSteps,
  snapshotOf,
  refusedValues,
} from './business-form-fields'
import type { ApprovalForm } from './business-form-kinds'
import { loadDirectory, useFormDirectory } from './business-form-picker'
import { PeopleField, RouteEditor, type StageIssue, stageProblem } from './people-picker'
import {
  type Discard,
  DraftForm,
  type FormSwitch,
  staleNotes,
  uploadNotes,
  useRecovery,
} from './business-recovery'
import { evidenceMissing, LeaveForm } from './business-request'
import {
  alertFor,
  Loading,
  Missing,
  read,
  StatusBadge,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
} from './controls'
import { useFieldErrors } from './field-errors'
import { Files } from './files'

type DocumentProps = BusinessProps & {
  readers: Readers
  id: string
  close: () => void
  saved: (item: Approval, closeAfterSave?: boolean) => void
  /** Who cancelled the leave of this document. Only the person's own list knows. */
  cancelledBy?: string
  footer?: ReactNode
}
/** Approvers and people in reference chosen for a draft, kept while the person goes back to edit it. */
type PickedRoute = { formId?: string; stages?: Stage[]; refs?: string[] }
type ContentProps = Omit<DocumentProps, 'id'> & {
  item: Approval
  guard: ReturnType<typeof useDiscardGuard>
  route: PickedRoute
  pickRoute: (route: PickedRoute) => void
  reload: () => void
  activeForms?: ApprovalForm[]
  /** Who approves this member's documents on forms that leave it to the leads. */
  leads?: string[]
  formsState: { error?: string; reload: () => void }
}
export function DocumentDialog(props: DocumentProps) {
  const { client, id, close } = props
  const discard = useRef<Discard | null>(null)
  const switcher = useRef<FormSwitch | null>(null)
  const [switching, askSwitch] = useState(false)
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
  const [picked, pickRoute] = useState<PickedRoute>({})
  // Another form has its own approvers.
  const route = picked.formId === item?.form?.id ? picked : {}
  // A draft saves itself, and the editor asks when that failed. Approvers and a reason for refusing do not.
  const guard = useDiscardGuard('draft', {
    autosaved: creating || editing || copying,
    unsaved: !!(route.stages || route.refs),
  })
  function leaveEditor(done: () => void, protect?: boolean) {
    guard.request(() => {
      if (discard.current) discard.current(done)
      else done()
    }, protect)
  }
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // Active forms of this company. A form document checks whether its form is still in use.
  const formList = useBusinessData(
    useCallback(
      (signal: AbortSignal) => client.request<Schema['ApprovalFormList']>('/approval-forms', { signal }),
      [client],
    ),
    { live: false },
  )
  const forms = { ...formList, data: formList.data?.items }
  const fresh = useRecovery(client, creating ? 'new' : undefined)
  const [picking, setPicking] = useState<boolean>()
  // '' is a general document. undefined keeps the form of the document or the saved copy.
  const [chosen, choose] = useState<string>()
  const [pickValue, setPickValue] = useState('')
  const pickerRef = useRef<HTMLFormElement>(null)
  const pickerTrigger = useRef<HTMLButtonElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (picking) {
      ;(
        pickerRef.current?.querySelector<HTMLInputElement>('input:checked') ??
        pickerRef.current?.querySelector<HTMLInputElement>('input')
      )?.focus()
    } else if (pickerTrigger.current) {
      const trigger = pickerTrigger.current
      pickerTrigger.current = null
      if (trigger.isConnected) trigger.focus()
      else editorRef.current?.querySelector<HTMLInputElement>('#biz-title')?.focus()
    }
  }, [picking])
  const canCopy =
    item?.authorId === props.session.membership.membershipId &&
    (['rejected', 'systemClosed', 'withdrawn'].includes(item.state) ||
      (item.state === 'draft' && !!item.leave))
  // Once the approved leave is gone there is nothing to move, so the dates are asked for as new leave.
  const moves = !!item?.leave?.replaces && !item.leave.replaces.cancelled
  if (copying && canCopy && item?.leave) {
    return (
      <LeaveForm
        {...props}
        previous={moves ? item.leave : { ...item.leave, replaces: undefined }}
        files={item.state === 'draft' ? item.attachmentIds : undefined}
        close={() => {
          copy(false)
          doc.reload()
        }}
        requested={(next) => {
          guard.reset()
          props.saved(next)
        }}
      />
    )
  }
  const resumedId = fresh.data?.draft ? (fresh.data.draft.formId ?? '') : undefined
  const showPicker = picking ?? (creating && fresh.data !== undefined && resumedId === undefined)
  const source = copying ? item : creating ? undefined : item
  const currentId = chosen ?? (creating ? resumedId : source?.form?.id) ?? ''
  const latest = forms.data?.find((f) => f.id === currentId)
  const form: FormDef | undefined = latest
    ? snapshotOf(latest)
    : currentId && source?.form?.id === currentId
      ? source.form
      : undefined
  const formInactive = !!currentId && !!forms.data && !latest
  const general = !item?.leave
  function openPicker(trigger: HTMLButtonElement) {
    pickerTrigger.current = trigger
    setPickValue(currentId)
    setPicking(true)
  }
  // The next form starts from the saved copy. If the last edit could not be saved,
  // the current form stays open and shows why.
  async function switchForm() {
    askSwitch(false)
    if (pickValue !== currentId && switcher.current) {
      setBusy(true)
      const kept = await switcher.current.settle().finally(() => setBusy(false))
      if (!kept) return setPicking(false)
    }
    choose(pickValue)
    setPicking(false)
  }
  const title =
    creating || editing || copying || (item?.state === 'draft' && general)
      ? '새 기안'
      : item?.state === 'draft'
        ? '결재선 확인'
        : (item?.title ?? '결재 상세')
  function saved(next: Approval, closeAfterSave = false) {
    guard.reset()
    edit(false)
    copy(false)
    props.saved(next, closeAfterSave)
    if (next.id === id) doc.replace(next)
  }
  return (
    <Modal
      title={title}
      open
      onOpenChange={() => {
        if (!busy) leaveEditor(close)
      }}
    >
      {guard.dialog}
      {switching && (
        <Modal
          open
          width="narrow"
          title="양식을 변경할까요?"
          description="문서 제목과 내용은 그대로 남아요. 지금 양식에 입력한 항목과 고른 파일은 사라져요."
          onOpenChange={() => askSwitch(false)}
        >
          <div className="mx-actions">
            <Button variant="secondary" onClick={() => askSwitch(false)}>
              취소
            </Button>
            <Button onClick={() => void switchForm()}>변경</Button>
          </div>
        </Modal>
      )}
      {(creating || editing || copying || (item?.state === 'draft' && general)) && (
        <Steps
          items={formSteps}
          current={showPicker ? 0 : creating || copying || editing ? 1 : confirming ? 3 : 2}
        />
      )}
      <RefreshNotice retry={props.readers.retryRefresh} />
      <RefreshNotice retry={doc.retryRefresh} />
      <div className="biz-form">
        {(creating || editing || copying) && (!forms.data || (creating && !fresh.data)) ? (
          <Loading {...(forms.data ? fresh : forms)} />
        ) : (
          <>
            {showPicker && (
              <form
                ref={pickerRef}
                className="biz-stack"
                onSubmit={(event) => {
                  event.preventDefault()
                  const next = forms.data?.find((f) => f.id === pickValue)
                  if (pickValue !== currentId && switcher.current?.loses(next && snapshotOf(next)))
                    askSwitch(true)
                  else void switchForm()
                }}
              >
                <FormPicker forms={forms.data ?? []} chosen={pickValue} choose={setPickValue} />
                <div className="mx-actions">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      creating && picking === undefined ? leaveEditor(close) : setPicking(false)
                    }
                  >
                    취소
                  </Button>
                  <Button type="submit" loading={busy}>
                    다음
                  </Button>
                </div>
              </form>
            )}
            {(!showPicker || picking === true) && (
              <div
                ref={editorRef}
                hidden={showPicker}
                className="biz-editor"
                onChangeCapture={creating || editing || copying ? guard.markEdited : undefined}
              >
                {creating ? (
                  <DraftForm
                    {...props}
                    key={currentId}
                    discard={discard}
                    switcher={switcher}
                    markEdited={guard.markEdited}
                    lock={setBusy}
                    saved={saved}
                    form={form}
                    formInactive={formInactive}
                    changeForm={openPicker}
                  />
                ) : !item ? (
                  <Loading {...doc} />
                ) : copying && canCopy ? (
                  <>
                    <Notice>새 기안에는 파일과 결재선을 다시 지정해 주세요.</Notice>
                    <DraftForm
                      {...props}
                      key={currentId}
                      lock={setBusy}
                      discard={discard}
                      switcher={switcher}
                      markEdited={guard.markEdited}
                      template={item}
                      saved={saved}
                      form={form}
                      formInactive={formInactive}
                      changeForm={openPicker}
                      cancel={() =>
                        leaveEditor(() => {
                          guard.reset()
                          copy(false)
                        })
                      }
                    />
                  </>
                ) : editing && item.authorId === props.session.membership.membershipId ? (
                  <DraftForm
                    {...props}
                    key={currentId}
                    lock={setBusy}
                    discard={discard}
                    switcher={switcher}
                    markEdited={guard.markEdited}
                    item={item}
                    saved={saved}
                    form={form}
                    formInactive={formInactive}
                    changeForm={openPicker}
                    cancel={() =>
                      // The approvers chosen for it stay, so only the edits are asked about.
                      leaveEditor(() => {
                        guard.reset()
                        edit(false)
                      }, guard.edited())
                    }
                  />
                ) : (
                  <>
                    <DocumentBody
                      {...props}
                      guard={guard}
                      route={route}
                      pickRoute={pickRoute}
                      item={item}
                      activeForms={forms.data}
                      leads={formList.data?.leadApproverIds}
                      formsState={formList}
                      reload={doc.reload}
                      edit={() => edit(true)}
                      saved={saved}
                      lock={setBusy}
                      confirming={setConfirming}
                    />
                    {canCopy && (
                      <Button
                        disabled={busy}
                        variant={item.state === 'draft' ? 'secondary' : 'primary'}
                        onClick={() => copy(true)}
                      >
                        <RotateCcw size={16} />
                        {item.state === 'draft'
                          ? '재계산'
                          : moves
                            ? '날짜 변경 재요청'
                            : item.leave
                              ? '휴가 재신청'
                              : '재기안'}
                      </Button>
                    )}
                    {props.footer}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

function LeaveFacts({
  leave,
  zone,
  cancelledBy,
}: {
  leave: NonNullable<Approval['leave']>
  zone: string
  cancelledBy?: string
}) {
  const used = leaveDuration(leave)
  const debit = leaveDebit(leave)
  const facts: [string, ReactNode][] = [
    ['기간', leaveDates(leave.period, zone)],
    ...(leave.period.workMode ? [['근무 형태', workLabels[leave.period.workMode]] as [string, string]] : []),
    // Half a day is taken as hours, and leave without a balance takes nothing.
    ...(used !== debit && (leave.duration || leave.period.unit !== 'day')
      ? [['사용', used] as [string, string]]
      : []),
    ...(leave.replaces ? [['기존 휴가', leaveDates(leave.replaces.period, zone)] as [string, string]] : []),
    [leave.cancelledAt ? '복원' : '차감', leave.minutesToDebit ? debit : '없음'],
    ...(leave.reason
      ? [
          [
            '사유',
            <span key="reason" className="biz-text">
              {leave.reason}
            </span>,
          ] as [string, ReactNode],
        ]
      : []),
    ...(leave.cancelledAt ? [['취소 시각', stamp(leave.cancelledAt, zone)] as [string, string]] : []),
    ...(cancelledBy
      ? [['취소한 사람', cancelledBy === leave.memberId ? '본인' : '휴가 담당자'] as [string, string]]
      : []),
  ]
  return (
    <dl className="mx-facts biz-inset">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

type Lock = { lock: (busy: boolean) => void }
type LastStep = { confirming: (on: boolean) => void }
/** Moves the step marker to the last step for as long as the final check is on the screen. */
function AtLastStep({ confirming }: LastStep) {
  useLayoutEffect(() => {
    confirming(true)
    return () => confirming(false)
  }, [confirming])
  return null
}
function DocumentBody(props: ContentProps & Lock & LastStep & { edit: () => void }) {
  const {
    item,
    readers: { names },
    session,
    client,
    reload,
    edit,
  } = props
  const [sending, setUploading] = useState(false)
  // An upload makes a new version. Nothing is sent with the old one while the new one is read.
  const [outdated, setOutdated] = useState<string>()
  const uploading = sending || outdated === item.etag
  const author = item.authorId === session.membership.membershipId
  const draft = item.state === 'draft' && author
  const zone = session.timeZone
  const leave = item.leave
  const recovery = useRecovery(client, draft && !leave ? item.id : undefined)
  const evidence = props.readers.policies.leave?.leaveTypes.find(
    (type) => type.code === leave?.period.leaveType,
  )?.evidence
  // A leave asks for files only when the company does for its type.
  const takesFiles = draft && (!leave || (!!evidence && evidence !== 'none'))
  const formRetired =
    !!item.form && !!props.activeForms && !props.activeForms.some((f) => f.id === item.form?.id)
  const directory = useFormDirectory({ client, session }, item.form?.fields)
  const [uploadNote] = useState(() => {
    const note = uploadNotes.get(item.id)
    uploadNotes.delete(item.id)
    return note
  })
  const files = (takesFiles || item.attachmentIds.length > 0) && (
    <Files
      client={client}
      ids={item.attachmentIds}
      upload={takesFiles ? { parentType: 'approval', parentId: item.id } : undefined}
      onBusy={(value) => {
        setUploading(value)
        props.lock(value)
      }}
      onUploaded={() => {
        setOutdated(item.etag)
        reload()
      }}
    />
  )
  if (draft && !leave && !formRetired && !recovery.data?.draft) {
    return (
      <>
        {uploadNote && <Notice tone="warning">{uploadNote}</Notice>}
        <SubmitRoute
          {...props}
          uploading={uploading}
          previous={edit}
          fix={edit}
          // A form asks for its files while writing. A general document takes them here.
          files={item.form ? undefined : files}
        />
      </>
    )
  }
  return (
    <>
      <div className="biz-between">
        <div className="biz-person">
          <MemberAvatar memberId={item.authorId} name={nameOf(names, item.authorId)} />
          <div className="biz-grow">
            <strong>{nameOf(names, item.authorId)}</strong>
            <small>{item.form?.name ?? kindLabels[item.kind]}</small>
          </div>
        </div>
        {leave?.cancelledAt ? (
          <StatusBadge name={leave.moved ? '날짜 변경' : '휴가 취소'} />
        ) : (
          <State state={item.state} />
        )}
      </div>
      {draft && <h3>{item.title}</h3>}
      {leave ? (
        <LeaveFacts leave={leave} zone={zone} cancelledBy={props.cancelledBy} />
      ) : (
        <>
          {draft && formRetired && (
            <Notice tone="warning">
              이 양식은 사용이 중지됐어요. 결재를 요청하려면 다른 양식을 골라 주세요.
            </Notice>
          )}
          {item.form ? (
            <>
              <FormValuesView
                form={item.form}
                values={item.values}
                directory={directory.data}
                draft={draft}
              />
              {directory.error && <Loading error={directory.error} reload={directory.reload} />}
            </>
          ) : (
            item.amountKrw !== undefined && <strong>금액 · {item.amountKrw.toLocaleString('ko-KR')}원</strong>
          )}
          {item.body && <p className="biz-text">{item.body}</p>}
          {draft && recovery.data?.draft && <Notice>자동 저장된 수정 내용이 있어요.</Notice>}
          {draft && (
            <Button size="sm" variant="secondary" disabled={uploading} onClick={edit}>
              <FilePenLine size={16} />
              초안 편집
            </Button>
          )}
        </>
      )}
      {uploadNote && <Notice tone="warning">{uploadNote}</Notice>}
      {files}
      {draft ? (
        !formRetired && !recovery.data?.draft && <SubmitRoute {...props} uploading={uploading} fix={edit} />
      ) : (
        <DecisionPanel {...props} />
      )}
    </>
  )
}

function SubmitRoute({
  readers: { policies, people, names, teams },
  session,
  item,
  client,
  reload,
  saved,
  lock,
  confirming,
  uploading,
  activeForms,
  leads,
  formsState,
  previous,
  fix,
  files,
  route: { stages: chosen, refs },
  pickRoute,
}: ContentProps &
  Lock &
  LastStep & { uploading: boolean; previous?: () => void; fix?: () => void; files?: ReactNode }) {
  const policy = policies.approval
  const modes = policy?.enabledModes ?? []
  const amount = item.amountKrw
  const byAmount = item.kind === 'general' && amount !== undefined && modes.includes('amountRoute')
  const path = `/approvals/${item.id}`
  const policyVersion = policy?.version
  const policyRoute = useBusinessData(
    useCallback(
      async (signal: AbortSignal) => {
        if (!byAmount || policyVersion === undefined) return undefined
        return client.request<Schema['RoutePreview']>(`${path}/route-preview`, {
          method: 'POST',
          body: { policyVersion },
          etag: item.etag,
          signal,
        })
      },
      [byAmount, client, item.etag, path, policyVersion],
    ),
    { live: false },
  )
  // The author was the only one on the amount route, so they choose. The leads do not step in either.
  const alone = policyRoute.data?.source === 'author'
  const auto = byAmount && !alone
  const usedForm = activeForms?.find((f) => f.id === item.form?.id)
  const byLeads = !auto && !!usedForm?.leadRoute
  // Without a settled lead the author chooses, as on a form without default approvers.
  const approverIds = (byLeads ? !alone && leads : usedForm?.approverIds) || []
  const formRoute =
    approverIds.length && modes.includes('sequential')
      ? {
          source: byLeads ? ('lead' as const) : ('form' as const),
          stages: approverIds.map((id) => ({ mode: 'sequential' as const, approverIds: [id] })),
        }
      : undefined
  const suggestion = item.leave ? policy?.leaveDefault : formRoute
  const lead = suggestion?.source === 'lead'
  // The company decides these approvers. Only the people in reference can be changed.
  const fixed = auto || lead
  const pick = (next: PickedRoute) => pickRoute({ formId: item.form?.id, stages: chosen, refs, ...next })
  const manual = fixed ? undefined : chosen
  const stages = manual ?? suggestion?.stages ?? []
  const defaultLabel =
    suggestion &&
    {
      company: '회사 기본 결재선',
      teamLead: '소속 조직장 추천',
      hr: '휴가 담당자 추천',
      form: '양식 기본 결재선',
      lead: '조직장 자동 지정',
    }[suggestion.source]
  const [editingRoute, setEditingRoute] = useState(false)
  const [review, setPreview] = useState<{ signature: string; response: Schema['RoutePreview'] }>()
  const flow = useAction()
  const send = useWrite(client)
  const fields = useFieldErrors<'route'>('biz-route')
  const [routeIssue, setRouteIssue] = useState<StageIssue>()
  const summary = (last: boolean) =>
    previous && (
      <>
        <div className="biz-inset">
          <strong>{item.title}</strong>
          <small>
            {[
              item.form?.name,
              nameOf(names, item.authorId),
              amount !== undefined ? `${amount.toLocaleString('ko-KR')}원` : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        {!last && files
          ? files
          : item.attachmentIds.length > 0 && <Files client={client} ids={item.attachmentIds} block />}
      </>
    )
  // The draft can still be read and changed while nobody can be asked to approve it.
  if (!policy)
    return (
      <section className="biz-stack">
        {summary(false)}
        <Missing session={session} section="approval">
          결재 정책이 없어 결재를 요청할 수 없어요.
        </Missing>
        {previous && (
          <div className="mx-actions">
            <Button variant="secondary" disabled={uploading} onClick={previous}>
              이전
            </Button>
          </div>
        )}
      </section>
    )
  // Who approves depends on the form, so nothing is chosen or sent before it is known.
  if (item.form && !activeForms) return <Loading {...formsState} />
  const directory = { people, names, teams, session }
  const candidates = people.filter((p) => p.id !== item.authorId)
  const shownStages = auto ? (policyRoute.data?.stages ?? []) : stages
  const blocked = new Set(shownStages.flatMap((stage) => stage.approverIds))
  const available = candidates.filter((p) => !blocked.has(p.id))
  const references = modes.includes('reference')
    ? (refs ?? usedForm?.referenceIds ?? []).filter((id) => available.some((person) => person.id === id))
    : []
  const body: Schema['Submit'] = {
    policyVersion: policy.version,
    ...(auto ? {} : { stages }),
    ...(references.length ? { referenceIds: references } : {}),
  }
  const signature = JSON.stringify([item.etag, body])
  const preview = review?.signature === signature ? review.response : undefined
  // Without a route to start from there is nothing to sum up, so the author chooses right away.
  const summed = !!previous && (fixed || !!suggestion?.stages.length)
  const collapsed = summed && !editingRoute && !preview
  const head = summary(!!preview)
  function back() {
    flow.setError('')
    if (preview) setPreview(undefined)
    else if (summed && editingRoute) setEditingRoute(false)
    else previous?.()
  }
  const actions = (
    <div className="mx-actions">
      {(previous || preview) && (
        <Button variant="secondary" disabled={flow.busy || uploading} onClick={back}>
          이전
        </Button>
      )}
      <Button
        onClick={act}
        loading={flow.busy}
        disabled={uploading || (auto && !policyRoute.data && !policyRoute.error)}
      >
        {preview ? '결재 요청' : '다음'}
      </Button>
    </div>
  )
  function blame(issue: StageIssue) {
    setRouteIssue(issue)
    fields.show('route', issue.message)
    if (previous) setEditingRoute(true)
  }
  function act() {
    const invalid = fixed ? undefined : stageProblem(stages, modes, candidates)
    if (invalid) {
      flow.setError('')
      return blame(invalid)
    }
    void flow.run(async () => {
      lock(true)
      try {
        if (preview)
          saved(await send<Approval>(`${path}/submit`, { ...body, source: preview.source }, item.etag))
        else {
          const response = await send<Schema['RoutePreview']>(`${path}/route-preview`, body, item.etag)
          // The leads can no longer be settled, or now can. Show the route again before sending it.
          if ((response.source === 'lead') !== lead) throw new ApiError(409, 'ROUTE_CHANGED')
          setPreview({ signature, response })
        }
      } catch (e) {
        const code = e instanceof ApiError ? e.code : ''
        // A value saved earlier may no longer hold: open the draft at the item to fix.
        if ((code === 'INVALID_INPUT' || code === 'REQUIRED_MISSING') && item.form && fix) {
          const directory = await loadDirectory({ client, session }).catch(() => undefined)
          const stale = refusedValues(
            item.form.fields,
            item.values ?? {},
            item.attachmentIds.length,
            directory,
          )
          if (Object.keys({ ...stale.errors, ...stale.notes }).length) {
            staleNotes.set(item.id, stale)
            setPreview(undefined)
            return fix()
          }
        }
        if (item.leave && code === 'REQUIRED_MISSING') flow.setError(evidenceMissing)
        else if (!fixed && (code === 'INVALID_ROUTE' || code === 'APPROVER_UNAVAILABLE')) {
          setPreview(undefined)
          blame({ message: fieldHint[code] })
        } else flow.setError(problem(e))
        if (e instanceof ApiError && [409, 412].includes(e.status)) {
          setPreview(undefined)
          reload()
          formsState.reload()
          window.dispatchEvent(new Event('mingle:business'))
        }
      } finally {
        lock(false)
      }
    })
  }
  if (collapsed)
    return (
      <section className="biz-stack">
        {head}
        <div className="biz-between">
          <h3>
            {shownStages.length && shownStages.every((stage) => stage.mode === 'sequential')
              ? '순차 결재'
              : '결재선'}
          </h3>
          {auto ? (
            <small>금액 기준으로 지정된 결재선</small>
          ) : (
            defaultLabel && !manual && <Badge>{defaultLabel}</Badge>
          )}
        </div>
        {shownStages.flatMap((stage, index) =>
          stage.approverIds.map((id) => (
            <div className="biz-person" key={`${index}-${id}`}>
              <MemberAvatar memberId={id} name={nameOf(names, id)} />
              <div className="biz-grow">
                <strong>{nameOf(names, id)}</strong>
                <small>
                  {index + 1}단계{stage.mode === 'parallel' ? ' · 병렬 합의' : ''}
                </small>
              </div>
            </div>
          )),
        )}
        {auto && !policyRoute.data && <Loading {...policyRoute} />}
        {!auto && blocked.size === 0 && (
          <small>{auto ? '적용되는 결재선을 찾을 수 없어요.' : '결재자를 지정해 주세요.'}</small>
        )}
        {modes.includes('reference') && (
          <div className="biz-grow">
            <strong>참조자</strong>
            <small>
              {references.length
                ? references.map((id) => nameOf(names, id)).join(', ')
                : '지정된 참조자가 없어요.'}
            </small>
          </div>
        )}
        {(!fixed || (modes.includes('reference') && (lead || policyRoute.data))) && (
          <div>
            <Button size="sm" variant="secondary" disabled={flow.busy} onClick={() => setEditingRoute(true)}>
              {fixed ? '참조자 수정' : '결재선 수정'}
            </Button>
          </div>
        )}
        {alertFor(flow.error)}
        {actions}
      </section>
    )
  return (
    <section className={previous ? 'biz-stack' : 'biz-stack biz-separator'}>
      {head}
      <h3>{preview ? '요청 전 확인' : '결재선'}</h3>
      {preview ? (
        <>
          <AtLastStep confirming={confirming} />
          <Route names={names} stages={preview.stages} refs={preview.referenceIds} />
          <Notice>
            요청 후에는 본문과 결재선을 수정할 수 없어요. 첫 결재자가 처리하기 전까지 회수할 수 있어요.
          </Notice>
        </>
      ) : (
        <fieldset className="biz-stack" disabled={flow.busy}>
          {suggestion && !auto && (
            <div className="biz-between">
              {(lead || suggestion.source === 'form') && !manual ? (
                <Badge>{defaultLabel}</Badge>
              ) : (
                <small>{manual ? '직접 지정한 결재선' : defaultLabel}</small>
              )}
              {manual && (
                <Button size="sm" variant="secondary" onClick={() => pick({ stages: undefined })}>
                  추천 결재선 복원
                </Button>
              )}
            </div>
          )}
          {auto ? (
            policyRoute.data ? (
              <small>금액에 따라 결재선이 자동으로 정해져요.</small>
            ) : (
              <Loading {...policyRoute} />
            )
          ) : lead ? (
            <Route names={names} stages={stages} />
          ) : (
            <RouteEditor
              directory={directory}
              enabled={modes}
              people={candidates}
              stages={stages}
              onChange={(next) => {
                fields.clear('route')
                pick({ stages: next })
              }}
              invalid={
                fields.has('route')
                  ? { field: fields.field('route'), message: fields.message('route'), issue: routeIssue }
                  : undefined
              }
            />
          )}
          {modes.includes('reference') && (!auto || policyRoute.data) && (
            <PeopleField
              label="참조자 (선택)"
              name="참조자"
              multiple
              directory={directory}
              candidates={available}
              value={references}
              onChange={(ids) => pick({ refs: ids })}
            />
          )}
        </fieldset>
      )}
      {alertFor(flow.error)}
      {actions}
    </section>
  )
}

export function grantState(d: Delegation, now: number) {
  if (d.revoked) return '철회'
  if (now >= Date.parse(d.toTime)) return '종료'
  return now < Date.parse(d.fromTime) ? '위임 예정' : '위임 중'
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
} as const
/** Whether this person may answer a step now, and the grant they would use to answer for someone else. */
export function actorOf(
  item: Approval,
  step: Schema['Step'],
  me: string,
  delegations: Delegation[],
  now: number,
): { grant?: Delegation } | undefined {
  if (item.state !== 'pending' || item.authorId === me || item.referenceIds.includes(me)) return
  if (step.state !== 'active') return
  const stage = item.steps.filter((s) => s.order === step.order)
  if (stage.some((s) => s.actualActorId === me)) return
  if (step.approverId === me) return {}
  if (stage.some((s) => s.approverId === me)) return
  const grant = delegations.find(
    (d) =>
      d.grantorId === step.approverId &&
      d.delegateId === me &&
      (d.scope === item.kind || d.scope === 'all') &&
      grantState(d, now) === '위임 중',
  )
  return grant && { grant }
}
export const approval = (stepId: string, grant?: Delegation): Schema['Decision'] => ({
  stepId,
  ...(grant ? { delegationId: grant.id } : {}),
  decision: 'approve',
})
type ActionChoice = { type: 'approve' | 'reject'; stepId: string; grant?: Delegation } | { type: 'withdraw' }
function DecisionPanel({
  item,
  session,
  client,
  readers: { names, delegations },
  saved,
  reload,
  lock,
  guard,
}: ContentProps & Lock) {
  const me = session.membership.membershipId
  const pending = item.state === 'pending'
  const author = item.authorId === me
  const reference = item.referenceIds.includes(me)
  const canWithdraw = author && pending && !item.steps.some((s) => ['approved', 'rejected'].includes(s.state))
  const now = useGrantClock(delegations, reload)
  const [choice, pick] = useState<ActionChoice>()
  const action = useAction()
  const send = useWrite(client)
  const fields = useFieldErrors<'reason'>('biz-decision')
  function choose(next?: ActionChoice) {
    fields.clear()
    guard.reset()
    pick(next)
  }
  const currentActor = (step: Schema['Step']) => actorOf(item, step, me, delegations, now)
  const actionable = item.steps.some((step) => currentActor(step))
  const confirmation =
    choice &&
    (choice.type === 'withdraw'
      ? canWithdraw
      : item.steps.some(
          (s) => s.id === choice.stepId && currentActor(s) && currentActor(s)?.grant?.id === choice.grant?.id,
        ))
  // Someone else settled it first, or the delegation ended, so there is nothing left to answer.
  const settled = !!choice && !confirmation && !action.busy
  const drop = useEffectEvent(() => {
    const step = choice && choice.type !== 'withdraw' && item.steps.find((s) => s.id === choice.stepId)
    const ended = step && choice.grant && item.state === 'pending' && step.state === 'active'
    if (guard.edited())
      action.setError(problem(new ApiError(409, ended ? 'DELEGATION_EXPIRED' : 'ALREADY_DECIDED')))
    choose(undefined)
  })
  useEffect(() => {
    if (settled) drop()
  }, [settled])
  function decide(form: FormData) {
    if (!choice || !confirmation) return
    const reason = read(form, 'reason')
    if (!fields.check({ reason: choice.type === 'reject' && !reason && '반려 사유를 입력해 주세요.' })) return
    void action.run(async () => {
      const path = `/approvals/${item.id}`
      lock(true)
      try {
        if (choice.type === 'withdraw') saved(await send<Approval>(`${path}/withdraw`, undefined, item.etag))
        else {
          const yes = approval(choice.stepId, choice.grant)
          const body: Schema['Decision'] =
            choice.type === 'approve' ? yes : { ...yes, decision: 'reject', reason }
          saved(await send<Approval>(`${path}/decisions`, body, item.etag))
        }
        choose(undefined)
      } catch (e) {
        action.setError(choice.type === 'withdraw' ? problem(e) : decisionProblem(e))
        if (e instanceof ApiError && [403, 404, 409, 412].includes(e.status)) {
          // A reason already written stays for as long as it is still my turn.
          if (choice.type !== 'reject') choose(undefined)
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
      <h3>결재 순서</h3>
      {item.closedReason === 'approverSuspended' && (
        <Notice tone="warning">
          결재자의 계정이 정지돼 결재가 종료됐어요.{author && ' 결재자를 변경해 재기안해 주세요.'}
        </Notice>
      )}
      {item.closedReason === 'leaveCancelled' && (
        <Notice tone="warning">기존 휴가가 취소돼 날짜 변경 요청이 종료됐어요.</Notice>
      )}
      {item.steps.map((step) => {
        const actor = currentActor(step)
        const grant = actor?.grant
        return (
          <div key={step.id} className="biz-inset">
            <div className="biz-between">
              <b>
                {step.order}단계 · {nameOf(names, step.approverId)}
              </b>
              <StatusBadge name={verdicts[step.state]} />
            </div>
            <small>
              {step.mode === 'parallel' ? '병렬 합의' : '순차 결재'}
              {step.decidedAt && ` · ${stamp(step.decidedAt, session.timeZone)}`}
            </small>
            {step.actualActorId && (
              <p>
                {step.delegationId ? '대결자' : '처리자'} · {nameOf(names, step.actualActorId)}
              </p>
            )}
            {step.reason && <p className="biz-text">반려 사유 · {step.reason}</p>}
            {grant && (
              <Notice>
                {nameOf(names, grant.grantorId)}님을 대신해 결재해요. {stamp(grant.toTime, session.timeZone)}
                에 끝나요.
              </Notice>
            )}
            {actor && !confirmation && (
              <div className="mx-actions">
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
        <p>참조 · {item.referenceIds.map((id) => nameOf(names, id)).join(', ')}</p>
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
        <form
          className="biz-stack biz-separator"
          onChangeCapture={guard.markEdited}
          onSubmit={submitted(decide)}
          noValidate
        >
          <b>
            {choice.type === 'withdraw'
              ? '결재를 요청한 문서를 회수할까요?'
              : choice.type === 'approve'
                ? '이 문서를 승인할까요?'
                : '문서를 반려할까요?'}
          </b>
          {choice.type !== 'withdraw' && choice.grant && (
            <p>
              원 결재자 · {nameOf(names, choice.grant.grantorId)} / 대결자 · {nameOf(names, me)}
            </p>
          )}
          {choice.type === 'reject' && (
            <label htmlFor="biz-reason">
              반려 사유
              <Textarea id="biz-reason" name="reason" rows={3} {...fields.field('reason', { limit: 2000 })} />
              {fields.message('reason')}
            </label>
          )}
          <div className="mx-actions">
            <Button
              variant="secondary"
              disabled={action.busy}
              onClick={() => guard.request(() => choose(undefined))}
            >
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
