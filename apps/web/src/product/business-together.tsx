import type { Schema } from '@mingle/contracts'
import { Button, IconButton, Modal, Textarea, toast } from '@mingle/ui'
import { Minus } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from './api'
import {
  type Approval,
  type BusinessProps,
  type Delegation,
  decisionProblem,
  nameOf,
  period,
  type Readers,
  useWrite,
} from './business-common'
import { actorOf, approval } from './business-document'
import { alertFor, read, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'

/** A document with the step this person may answer in it, and the grant used to answer for someone. */
export type Answerable = { item: Approval; stepId: string; grant?: Delegation }
export type Verdict = Schema['Decision']['decision']
type Refused = Answerable & { why: string }

export function answerables(items: Approval[], me: string, delegations: Delegation[], now: number) {
  return items.flatMap((item): Answerable[] => {
    for (const step of item.steps) {
      const actor = actorOf(item, step, me, delegations, now)
      if (actor) return [{ item, stepId: step.id, grant: actor.grant }]
    }
    return []
  })
}

/**
 * Asks once, then answers exactly the versions that were shown, one by one. A document someone
 * changed or answered in the meantime is refused by the server and listed at the end with the reason.
 */
export function AnswerTogether({
  client,
  session,
  names,
  documents,
  verdict,
  close,
  settled,
}: BusinessProps & {
  names: Readers['names']
  documents: Answerable[]
  verdict: Verdict
  close: () => void
  settled: () => void
}) {
  const [left, setLeft] = useState(documents)
  const [refused, setRefused] = useState<Refused[]>([])
  const [lost, setLost] = useState<string>()
  const action = useAction()
  const guard = useDiscardGuard()
  const send = useWrite(client)
  const fields = useFieldErrors<'reason'>('biz-together')
  const word = verdict === 'approve' ? '승인' : '반려'
  const finished = !left.length

  /** Why a document was refused, or nothing when the answer lost with the connection had been saved. */
  async function explain({ item, stepId }: Answerable, error: ApiError) {
    if (error.status === 412) {
      const latest = await client.request<Approval>(`/approvals/${item.id}`).catch(() => undefined)
      const step = latest?.steps.find(({ id }) => id === stepId)
      const mine = (step?.actualActorId ?? step?.approverId) === session.membership.membershipId
      if (lost === item.id && mine && step?.state === (verdict === 'approve' ? 'approved' : 'rejected'))
        return
      if (latest?.state === 'withdrawn') return '기안자가 문서를 회수했어요.'
      if (latest && latest.state !== 'pending') return '이미 처리된 결재예요.'
    }
    return decisionProblem(error)
  }
  function answer(form: FormData) {
    const reason = read(form, 'reason')
    if (!fields.check({ reason: verdict === 'reject' && !reason && '반려 사유를 입력해 주세요.' })) return
    void action.run(async () => {
      const kept = [...refused]
      let done = 0
      let rest: Answerable[] = []
      for (const [index, entry] of left.entries()) {
        const yes = approval(entry.stepId, entry.grant)
        const body: Schema['Decision'] = verdict === 'approve' ? yes : { ...yes, decision: 'reject', reason }
        try {
          await send<Approval>(`/approvals/${entry.item.id}/decisions`, body, entry.item.etag)
          done++
        } catch (e) {
          if (e instanceof ApiError && [403, 404, 409, 412, 422].includes(e.status)) {
            const why = await explain(entry, e)
            if (why) kept.push({ ...entry, why })
            else done++
            continue
          }
          // The connection failed, not this document. It goes first next time, with the same key, so
          // an answer that did arrive is not refused as a second one.
          rest = left.slice(index)
          setLost(entry.item.id)
          action.setError(decisionProblem(e))
          break
        }
      }
      if (done) toast.success(`${done}건을 ${word}했어요.`)
      setLeft(rest)
      setRefused(kept)
      settled()
      if (!rest.length && !kept.length) close()
    })
  }
  // Leaving after a lost connection still shows what was refused before it.
  const leave = () => (refused.length ? setLeft([]) : close())
  const detail = ({ item, grant }: Answerable) =>
    [
      nameOf(names, item.authorId),
      item.amountKrw !== undefined && `${item.amountKrw.toLocaleString('ko-KR')}원`,
      item.leave && period(item.leave.period.startsAt, item.leave.period.endsAt, session.timeZone),
      grant && `${nameOf(names, grant.grantorId)}님 대신 ${word}`,
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <Modal
      open
      title={finished ? `${refused.length}건을 ${word}하지 못했어요` : `${left.length}건을 ${word}할까요?`}
      onOpenChange={(open) => {
        if (open || action.busy) return
        if (finished) close()
        else guard.request(leave)
      }}
    >
      {guard.dialog}
      {finished ? (
        <div className="biz-form">
          <ul className="biz-together">
            {refused.map((entry) => (
              <li key={entry.item.id}>
                <div>
                  <b>{entry.item.title}</b>
                  <small>{detail({ ...entry, grant: undefined })}</small>
                  <small className="biz-refused">{entry.why}</small>
                </div>
              </li>
            ))}
          </ul>
          <div className="mx-actions">
            <Button onClick={close}>확인</Button>
          </div>
        </div>
      ) : (
        <form className="biz-form" onChangeCapture={guard.markEdited} onSubmit={submitted(answer)} noValidate>
          <ul className="biz-together">
            {left.map((entry) => (
              <li key={entry.item.id}>
                <div>
                  <b>{entry.item.title}</b>
                  <small>{detail(entry)}</small>
                </div>
                {left.length > 1 && (
                  <IconButton
                    label={`${entry.item.title} 빼기`}
                    disabled={action.busy}
                    onClick={() => setLeft(left.filter((other) => other !== entry))}
                  >
                    <Minus size={18} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
          {verdict === 'reject' && (
            <label htmlFor="biz-together-reason">
              반려 사유
              <Textarea
                id="biz-together-reason"
                name="reason"
                rows={3}
                {...fields.field('reason', { limit: 2000 })}
              />
              {fields.message('reason')}
            </label>
          )}
          {alertFor(action.error)}
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={() => guard.request(leave)}>
              취소
            </Button>
            <Button
              type="submit"
              variant={verdict === 'approve' ? 'primary' : 'danger'}
              loading={action.busy}
            >
              {word}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
