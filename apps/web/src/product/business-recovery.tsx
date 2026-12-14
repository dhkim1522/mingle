import type { Schema } from '@mingle/contracts'
import { Button, Input, Notice, Textarea } from '@mingle/ui'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { type Approval, type BusinessProps, problem, useBusinessData, useWrite } from './business-common'
import { alertFor, Loading, read, stamp, useAction } from './controls'

type Copy = Schema['DraftRecovery']
type InputValue = Schema['DraftRecoveryInput']
type Checkpoint = { key: string; etag: string; body: InputValue }
export type Discard = (finish: () => void) => void
type Props = BusinessProps & {
  item?: Approval
  template?: Approval
  lock: (busy: boolean) => void
  cancel?: () => void
  saved: (item: Approval, closeAfterSave?: boolean) => void
  discard: RefObject<Discard | null>
  markEdited: () => void
}

const pathFor = (slot: string) => '/approvals/recovery/' + slot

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
  recovery,
}: Props & { recovery: Copy }) {
  const action = useAction()
  const send = useWrite(client)
  const [base, reset] = useState(item)
  const initial = base ?? template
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

  function queue(form: HTMLFormElement) {
    const data = new FormData(form)
    pending.current = {
      title: String(data.get('title') ?? ''),
      body: String(data.get('body') ?? ''),
      amount: String(data.get('amount') ?? ''),
      baseEtag: base?.etag,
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
            action.setError('자동 저장한 내용을 지우지 못했어요. 다시 시도하세요.')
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

  function save(form: FormData, closeAfterSave: boolean) {
    const body: Schema['Draft'] = { title: read(form, 'title'), body: read(form, 'body') }
    const amount = read(form, 'amount')
    if (amount) body.amountKrw = Number(amount)
    if (!body.title) {
      action.setError('문서 제목을 입력하세요.')
      return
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
        const next = await send<Approval>(
          destination,
          body,
          separate ? undefined : base?.etag,
          base && !separate ? 'PATCH' : 'POST',
        )
        pending.current = undefined
        saved(next, closeAfterSave)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'DRAFT_RECOVERY_CHANGED') {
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
    >
      <fieldset className="biz-stack" disabled={action.busy}>
        {recovery.draft && (
          <Notice>
            자동 저장한 내용을 불러왔습니다.{' '}
            {template && '다시 기안할 문서를 복사하려면 먼저 이 내용을 저장하거나 버리세요.'}
          </Notice>
        )}
        <label htmlFor="biz-title">
          문서 제목
          <Input
            id="biz-title"
            name="title"
            required
            maxLength={500}
            defaultValue={recovery.draft?.title ?? initial?.title}
          />
        </label>
        <label htmlFor="biz-amount">
          금액 (원, 선택)
          <Input
            id="biz-amount"
            name="amount"
            type="number"
            min={0}
            max={Number.MAX_SAFE_INTEGER}
            defaultValue={recovery.draft?.amount ?? initial?.amountKrw}
          />
        </label>
        <label htmlFor="biz-body">
          본문
          <Textarea id="biz-body" name="body" rows={4} defaultValue={recovery.draft?.body ?? initial?.body} />
        </label>
      </fieldset>
      {status !== 'changed' && (
        <small role="status" className="biz-muted">
          {status === 'typing' || status === 'saving'
            ? '자동 저장 중…'
            : savedAt
              ? '자동 저장 · ' + stamp(savedAt, session.timeZone) + ' · 24시간 보관'
              : '입력한 내용은 24시간 동안 자동 저장됩니다.'}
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
          {filed ? '다른 창에서 이미 상신했습니다.' : '다른 곳에서 내용을 변경했거나 보관 기간이 끝났습니다.'}{' '}
          지금 작성한 내용은 별도 초안으로 저장할 수 있습니다.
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
                내가 작성한 내용 유지
              </Button>
            )}
          </div>
        </Notice>
      )}
      {alertFor(action.error)}
      <div className="mx-actions">
        {!cancel && status !== 'changed' && (
          <Button type="submit" value="draft" variant="secondary" disabled={action.busy || !!conflict}>
            임시 저장
          </Button>
        )}
        {cancel && (
          <Button variant="secondary" disabled={action.busy} onClick={cancel}>
            편집 취소
          </Button>
        )}
        <Button type="submit" disabled={!!conflict && status !== 'changed'} loading={action.busy}>
          {status === 'changed' ? '별도 초안으로 저장' : '결재선 확인'}
        </Button>
      </div>
    </form>
  )
}
