import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Input, Modal, Notice, Textarea } from '@mingle/ui'
import { FileText } from 'lucide-react'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { type Approval, type BusinessProps, problem, useBusinessData, useWrite } from './business-common'
import {
  carryValues,
  type FormDef,
  FormInputs,
  invalidValues,
  losesValues,
  missing,
  payload,
  snapshotOf,
  typedValues,
  type Values,
  withAuthor,
} from './business-form-fields'
import { formIcon } from './business-form-kinds'
import { leaderOf, useFormDirectory } from './business-form-picker'
import { alertFor, errorMessage, Loading, read, stamp, useAction } from './controls'
import { useFieldErrors } from './field-errors'
import { Files } from './files'
import { amountIssue, amountRule, groupNumber, NumberInput, plainNumber } from './number-input'

type Copy = Schema['DraftRecovery']
type InputValue = Schema['DraftRecoveryInput']
type Checkpoint = { key: string; etag: string; body: InputValue }
export type Discard = (finish: () => void) => void
export type FormSwitch = {
  /** Whether the next form would drop entered items or files that are not uploaded yet. */
  loses: (next?: FormDef) => boolean
  /** Saves the title and body for the next form. False when they could not be kept. */
  settle: () => Promise<boolean>
}
type Props = BusinessProps & {
  item?: Approval
  template?: Approval
  lock: (busy: boolean) => void
  cancel?: () => void
  saved: (item: Approval, closeAfterSave?: boolean) => void
  discard: RefObject<Discard | null>
  switcher: RefObject<FormSwitch | null>
  markEdited: () => void
  /** The latest active version of the chosen form, or the saved one when the form was retired. */
  form?: FormDef
  formInactive?: boolean
  changeForm?: (trigger: HTMLButtonElement) => void
}

const pathFor = (slot: string) => '/approvals/recovery/' + slot
/** Upload problems after the first save, keyed by document. Read once by the next step. */
export const uploadNotes = new Map<string, string>()
/** Items to fix after filing a saved draft was refused, keyed by document. The editor shows them once. */
export const staleNotes = new Map<string, { errors: Record<string, string>; notes: Record<string, string> }>()

// The editor and the list never persist document fields in browser storage.
export function useRecovery(client: Client, slot?: string) {
  return useBusinessData(
    useCallback(
      async (signal: AbortSignal) => (slot ? client.request<Copy>(pathFor(slot), { signal }) : undefined),
      [client, slot],
    ),
    { live: false },
  )
}

export function DraftForm(props: Props) {
  const record = useRecovery(props.client, props.item?.id ?? 'new')
  if (!record.data) return <Loading {...record} />
  return <DraftEditor {...props} recovery={record.data} />
}

function DraftEditor({
  client,
  session,
  item,
  template,
  saved,
  lock,
  cancel,
  markEdited,
  discard,
  switcher,
  recovery,
  form: latestForm,
  formInactive: inactiveFromList,
  changeForm,
}: Props & { recovery: Copy }) {
  const action = useAction()
  const send = useWrite(client)
  const [base, reset] = useState(item)
  const initial = base ?? template
  const previousForm = recovery.draft?.form ?? initial?.form
  const [form, setForm] = useState(() =>
    previousForm && (latestForm?.id === previousForm.id || (!latestForm && inactiveFromList))
      ? previousForm
      : latestForm,
  )
  const [inactive, setInactive] = useState(false)
  const formInactive = inactive || inactiveFromList
  const [showUpdate, setShowUpdate] = useState(false)
  const latestAction = useAction()
  const [conflict, setConflict] = useState<Approval | undefined>(
    recovery.draft && item && item.etag !== recovery.draft.baseEtag ? item : undefined,
  )
  const path = pathFor(item?.id ?? 'new')
  const version = useRef(recovery.etag)
  const pending = useRef<InputValue | undefined>(undefined)
  const running = useRef(Promise.resolve())
  const paused = useRef(false)
  const timer = useRef<number>(undefined)
  const [status, setStatus] = useState<'ready' | 'typing' | 'saving' | 'saved' | 'error' | 'changed'>('ready')
  const [savedAt, setSavedAt] = useState(recovery.updatedAt)
  const changed = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const me = session.membership.membershipId
  const [values, setValues] = useState<Values>(() => {
    if (!form) return {}
    const kept = carryValues(form.fields, recovery.draft?.values ?? initial?.values, previousForm?.fields)
    // Only a document that is not saved yet starts with its writer filled in.
    return item ? kept : withAuthor(form.fields, kept, me)
  })
  const valuesRef = useRef(values)
  const [files, setFiles] = useState<File[]>([])
  // Keys are 'title', 'amount' and the ids of the form's own items.
  const fields = useFieldErrors<string>('biz-draft')
  const existingFiles = base?.attachmentIds.length ?? 0
  const directory = useFormDirectory(client, form?.fields)
  // Opened because filing was refused: point at what to fix once the items can be drawn.
  const [notes, setNotes] = useState<Record<string, string>>()
  useEffect(() => {
    // Shown once: a directory that cannot load drops it rather than showing it on a later visit.
    if (item && directory.error) staleNotes.delete(item.id)
    const waiting =
      !directory.data && form?.fields.some((f) => f.kind === 'member' || f.kind === 'department')
    const stale = item && !waiting && staleNotes.get(item.id)
    if (!item || !stale) return
    staleNotes.delete(item.id)
    setNotes(stale.notes)
    // With nothing to fix, the first item set right takes the focus instead.
    if (fields.check(stale.errors)) {
      const first = Object.keys(stale.notes)[0]
      if (first) requestAnimationFrame(() => document.getElementById('biz-value-' + first)?.focus())
    }
    // biome-ignore lint/correctness/useExhaustiveDependencies: shown once, when the directory arrives
  }, [item, directory.data, directory.error])

  const uncertain = useRef<Checkpoint | undefined>(undefined)
  const filed = !!item && item.state !== 'draft'
  useEffect(() => {
    if (filed) {
      changed.current = true
      window.clearTimeout(timer.current)
      setStatus('changed')
    }
  }, [filed])

  // Reconcile a missing response with the same command, never with the latest copy in another tab.
  const acknowledge = useCallback(
    async (checkpoint: Checkpoint) => {
      uncertain.current = checkpoint
      try {
        const next = await client.request<Copy>(path, { method: 'PUT', ...checkpoint })
        uncertain.current = undefined
        version.current = next.etag
        setSavedAt(next.updatedAt)
        if (pending.current === checkpoint.body) {
          pending.current = undefined
          setStatus('saved')
        }
      } catch (e) {
        if (e instanceof ApiError && e.status < 500 && ![408, 429].includes(e.status)) {
          uncertain.current = undefined
          if (e.status === 412 || e.status === 404 || e.code === 'DRAFT_RECOVERY_CHANGED') {
            changed.current = true
            setStatus('changed')
            return
          }
        }
        setStatus('error')
        throw e
      }
    },
    [client, path],
  )
  const checkpoint = useCallback(async () => {
    if (uncertain.current) await acknowledge(uncertain.current)
    if (!pending.current || changed.current) return
    setStatus('saving')
    await acknowledge({ key: crypto.randomUUID(), etag: version.current, body: pending.current })
  }, [acknowledge])
  // A single writer serializes edits. Manual save and discard wait for it to settle.
  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    running.current = running.current.then(async () => {
      if (paused.current || changed.current) return
      await checkpoint().catch(() => setStatus('error'))
    })
  }, [checkpoint])

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) flush()
    }
    const unloading = (event: BeforeUnloadEvent) => {
      if (!pending.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('online', flush)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('beforeunload', unloading)
    return () => {
      window.removeEventListener('online', flush)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('beforeunload', unloading)
      window.clearTimeout(timer.current)
    }
  }, [flush])
  useEffect(() => {
    if (recovery.draft) markEdited()
  }, [markEdited, recovery])

  function queue(element: HTMLFormElement, snapshot = form) {
    const data = new FormData(element)
    pending.current = {
      title: String(data.get('title') ?? ''),
      body: String(data.get('body') ?? ''),
      amount: plainNumber('amount', String(data.get('amount') ?? '')),
      baseEtag: base?.etag,
      ...(snapshot ? { formId: snapshot.id, form: snapshot, values: valuesRef.current } : {}),
    }
    if (changed.current || conflict) return
    setStatus('typing')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 700)
  }

  const finish = useCallback(
    (task: () => Promise<void>) => {
      void action.run(async () => {
        paused.current = true
        lock(true)
        window.clearTimeout(timer.current)
        try {
          await running.current
          await task()
        } finally {
          paused.current = false
          lock(false)
        }
      })
    },
    [action.run, lock],
  )

  useEffect(() => {
    discard.current = (done) =>
      finish(async () => {
        try {
          if (uncertain.current) await acknowledge(uncertain.current)
          if (version.current !== '"empty"') {
            await client.request(path, { method: 'DELETE', etag: version.current })
          }
        } catch (e) {
          // A competing edit or a filed document means this copy is already gone.
          if (!(e instanceof ApiError && [404, 412].includes(e.status))) {
            action.setError('자동 저장한 내용을 지우지 못했어요. 다시 시도해 주세요.')
            return
          }
        }
        pending.current = undefined
        done()
      })
    return () => {
      discard.current = null
    }
  }, [action.setError, client, discard, finish, path, acknowledge])

  useEffect(() => {
    switcher.current = {
      loses: (next) => {
        if (files.length) return true
        if (form)
          return losesValues(form.fields, typedValues(form.fields, valuesRef.current, me), next?.fields ?? [])
        return !!formRef.current && !!read(new FormData(formRef.current), 'amount')
      },
      settle: async () => {
        if (!conflict) flush()
        await running.current
        return !pending.current
      },
    }
    return () => {
      switcher.current = null
    }
  }, [conflict, files.length, flush, form, switcher])

  function setValue(id: string, value: Values[string]) {
    valuesRef.current = { ...valuesRef.current, [id]: value }
    setValues(valuesRef.current)
    markEdited()
    if (formRef.current) queue(formRef.current)
  }
  function useLatestForm() {
    void latestAction.run(async () => {
      if (!form) return
      const result = await client.request<Schema['ApprovalFormList']>('/approval-forms')
      const next = result.items.find((item) => item.id === form.id)
      if (!next) {
        setInactive(true)
        setShowUpdate(false)
        return
      }
      const snapshot = snapshotOf(next)
      valuesRef.current = carryValues(snapshot.fields, valuesRef.current, form.fields)
      setForm(snapshot)
      setValues(valuesRef.current)
      fields.clear()
      action.setError('')
      setShowUpdate(false)
      if (formRef.current) queue(formRef.current, snapshot)
    })
  }
  function save(data: FormData, closeAfterSave: boolean) {
    if (form && latestForm?.id === form.id && latestForm.version > form.version) {
      setShowUpdate(true)
      return
    }
    const body: Schema['Draft'] = { title: read(data, 'title'), body: read(data, 'body') }
    const amount = plainNumber('amount', read(data, 'amount'))
    if (amount && !form) body.amountKrw = Number(amount)
    // A draft saved for later may leave required items empty. Its title and number formats still matter.
    const found: Record<string, string | undefined> = {
      title: body.title ? undefined : '문서 제목을 입력해 주세요.',
      amount:
        body.amountKrw !== undefined && (!Number.isSafeInteger(body.amountKrw) || body.amountKrw < 0)
          ? amountIssue
          : undefined,
    }
    if (form) {
      if (!closeAfterSave)
        Object.assign(
          found,
          missing(form.fields, valuesRef.current, files.length + existingFiles, directory.data),
        )
      Object.assign(found, invalidValues(form.fields, valuesRef.current, directory.data))
    }
    if (!fields.check(found)) {
      action.setError('')
      return
    }
    if (form) {
      body.formId = form.id
      body.formVersion = form.version
      body.values = payload(form.fields, valuesRef.current)
    }
    const separate = status === 'changed' || filed
    finish(async () => {
      if (!separate) {
        // Ensure there is a recoverable version even when manual save races the debounce
        // and the subsequent POST/PATCH fails. Never reuse an unconfirmed version.
        try {
          await checkpoint()
        } catch (e) {
          action.setError(problem(e))
          return
        }
        if (changed.current) return
      }
      const destination = base && !separate ? '/approvals/' + base.id : '/approvals'
      try {
        if (!separate) body.recoveryEtag = version.current
        let next = await send<Approval>(
          destination,
          body,
          separate ? undefined : base?.etag,
          base && !separate ? 'PATCH' : 'POST',
        )
        pending.current = undefined
        // Files need the saved document. Upload them now and continue with the latest version.
        if (files.length) {
          const failed: string[] = []
          for (const file of files) {
            const upload = new FormData()
            upload.append('parentType', 'approval')
            upload.append('parentId', next.id)
            upload.append('file', file)
            try {
              const item = await client.request<Schema['Attachment']>('/attachments', {
                method: 'POST',
                body: upload,
              })
              if (item.state !== 'clean') failed.push(file.name)
            } catch (e) {
              failed.push(`${file.name} (${errorMessage(e)})`)
            }
          }
          next = await client.request<Approval>('/approvals/' + next.id)
          setFiles([])
          // The dialog reopens on the saved document. It shows this note next to the file list.
          if (failed.length) uploadNotes.set(next.id, `첨부하지 못한 파일이 있어요 · ${failed.join(', ')}`)
        }
        saved(next, closeAfterSave)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'FORM_CHANGED') {
          setShowUpdate(true)
        } else if (e instanceof ApiError && e.code === 'FORM_INACTIVE') {
          setInactive(true)
        } else if (e instanceof ApiError && e.code === 'DRAFT_RECOVERY_CHANGED') {
          changed.current = true
          setStatus('changed')
        } else if (base && e instanceof ApiError && e.status === 412) {
          const latest = await client.request<Approval>(destination)
          if (latest.state === 'draft') setConflict(latest)
          else {
            changed.current = true
            setStatus('changed')
          }
        } else action.setError(problem(e))
      }
    })
  }
  return (
    <form
      ref={formRef}
      className="biz-stack"
      onSubmit={(event) => {
        event.preventDefault()
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        save(
          new FormData(event.currentTarget),
          submitter instanceof HTMLButtonElement && submitter.value === 'draft',
        )
      }}
      onChange={(event) => queue(event.currentTarget)}
      noValidate
    >
      {showUpdate && (
        <Modal
          open
          width="narrow"
          title="양식이 변경됐어요"
          description="작성한 내용과 첨부는 그대로예요. 최신 양식에서도 같은 항목은 이어서 작성할 수 있어요."
          onOpenChange={() => {
            if (!latestAction.busy) setShowUpdate(false)
          }}
        >
          {alertFor(latestAction.error)}
          <div className="mx-actions">
            <Button variant="secondary" disabled={latestAction.busy} onClick={() => setShowUpdate(false)}>
              계속 작성
            </Button>
            <Button loading={latestAction.busy} onClick={useLatestForm}>
              최신 양식 확인
            </Button>
          </div>
        </Modal>
      )}
      <fieldset className="biz-stack" disabled={action.busy}>
        {formInactive && (
          <Notice tone="warning">
            이 양식은 사용이 중지됐어요. 결재를 요청하려면 다른 양식을 골라 주세요.
          </Notice>
        )}
        {changeForm && (
          <div className="biz-form-head">
            <IconTile icon={form ? formIcon(form) : FileText} tone={form ? 'mint' : undefined} />
            <strong>{form?.name ?? '일반 기안'}</strong>
            <Button size="sm" variant="ghost" onClick={(event) => changeForm(event.currentTarget)}>
              양식 변경
            </Button>
          </div>
        )}
        {recovery.draft && (
          <Notice>
            자동 저장한 내용을 불러왔어요.{' '}
            {template && '다시 기안할 문서를 복사하려면 먼저 이 내용을 저장하거나 버려 주세요.'}
          </Notice>
        )}
        <label htmlFor="biz-title">
          <span>
            문서 제목
            {form && (
              <span className="biz-required" aria-hidden>
                *
              </span>
            )}
          </span>
          <Input
            id="biz-title"
            name="title"
            defaultValue={recovery.draft?.title ?? initial?.title}
            {...fields.field('title', { limit: 500 })}
          />
          {fields.message('title')}
        </label>
        {form ? (
          <div className="biz-form-grid">
            <FormInputs
              form={form}
              values={values}
              set={(id, value) => {
                // Choosing someone else makes a note about the earlier person's department stale.
                if (notes && id === leaderOf(form.fields)?.id) setNotes(undefined)
                setValue(id, value)
              }}
              notes={notes}
              follow={(changes) => {
                // Filling in departments is not an edit of its own; the next save carries them.
                valuesRef.current = { ...valuesRef.current, ...changes }
                setValues(valuesRef.current)
              }}
              fields={fields}
              files={files}
              existingFiles={
                base?.attachmentIds.length ? <Files client={client} ids={base.attachmentIds} block /> : null
              }
              disabled={action.busy}
              directory={directory}
              addFiles={(picked) => {
                const valid = picked.filter((file) => file.size > 0 && file.size <= 5242880)
                const invalid = picked.find((file) => !valid.includes(file))
                action.setError(
                  invalid
                    ? invalid.size
                      ? '파일은 5MB까지 첨부할 수 있어요.'
                      : '빈 파일은 첨부할 수 없어요.'
                    : '',
                )
                if (!valid.length) return
                setFiles((previous) => [...previous, ...valid])
                for (const f of form.fields) if (f.kind === 'file') fields.clear(f.id)
                markEdited()
              }}
              removeFile={(index) => setFiles(files.filter((_, i) => i !== index))}
            />
          </div>
        ) : (
          <label htmlFor="biz-amount">
            금액 (원, 선택)
            <NumberInput
              id="biz-amount"
              name="amount"
              kind="amount"
              defaultValue={groupNumber('amount', String(recovery.draft?.amount ?? initial?.amountKrw ?? ''))}
              {...fields.field('amount', amountRule)}
            />
            {fields.message('amount')}
          </label>
        )}
        <label htmlFor="biz-body">
          {form ? '내용 (선택)' : '본문'}
          <Textarea id="biz-body" name="body" rows={4} defaultValue={recovery.draft?.body ?? initial?.body} />
        </label>
        {form && <small className="biz-muted">결재를 요청하기 전까지 나만 볼 수 있어요.</small>}
      </fieldset>
      {status !== 'changed' && (
        <small role="status" className="biz-muted">
          {status === 'typing' || status === 'saving'
            ? '자동 저장 중…'
            : savedAt
              ? '자동 저장 · ' + stamp(savedAt, session.timeZone) + ' · 24시간 보관'
              : '입력한 내용은 24시간 동안 자동 저장돼요.'}
        </small>
      )}
      {status === 'error' && (
        <Notice tone="warning">
          <div className="biz-between">
            자동 저장하지 못했어요.
            <Button variant="secondary" size="sm" onClick={flush} disabled={action.busy}>
              다시 저장
            </Button>
          </div>
        </Notice>
      )}
      {status === 'changed' && (
        <Notice tone="warning">
          {filed ? '다른 창에서 이미 상신했어요.' : '다른 곳에서 내용을 변경했거나 보관 기간이 끝났어요.'}{' '}
          지금 작성한 내용은 별도 초안으로 저장할 수 있어요.
        </Notice>
      )}
      {conflict && status !== 'changed' && (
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
                내 내용 유지
              </Button>
            )}
          </div>
        </Notice>
      )}
      {alertFor(action.error)}
      <div className="mx-actions">
        {!cancel && status !== 'changed' && (
          <Button
            type="submit"
            value="draft"
            variant="secondary"
            disabled={action.busy || !!conflict || formInactive}
          >
            임시 저장
          </Button>
        )}
        {cancel && (
          <Button variant="secondary" disabled={action.busy} onClick={cancel}>
            편집 취소
          </Button>
        )}
        {formInactive && changeForm ? (
          <Button onClick={(event) => changeForm(event.currentTarget)}>양식 변경</Button>
        ) : (
          <Button type="submit" disabled={!!conflict && status !== 'changed'} loading={action.busy}>
            {status === 'changed' ? '저장' : '결재선 확인'}
          </Button>
        )}
      </div>
    </form>
  )
}
