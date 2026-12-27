import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice, Textarea } from '@mingle/ui'
import { ApiError } from './api'
import { type BusinessProps, leaveDebit, leaveDuration, period, problem, useWrite } from './business-common'
import { alertFor, read, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'

type Props = BusinessProps & {
  leave: Schema['ScheduledLeave']
  managed?: { id: string; name: string }
  /** A request to move this leave is waiting, and ends with it. */
  changing?: boolean
  close: () => void
  done: () => void
}
export function LeaveCancellation({ client, session, leave, managed, changing, close, done }: Props) {
  const guard = useDiscardGuard()
  const action = useAction()
  const send = useWrite(client)
  const fields = useFieldErrors<'reason'>('biz-cancel')
  const back = () => {
    if (!action.busy) guard.request(close)
  }
  const submit = submitted((values) => {
    const reason = read(values, 'reason')
    if (!fields.check({ reason: !reason && '취소 사유를 입력해 주세요.' })) return
    void action.run(async () => {
      const prefix = managed ? '/hr/records/' + managed.id + '/leave-requests' : '/me/leaves'
      try {
        await send<void>(prefix + '/' + leave.id + '/cancel', { reason }, leave.etag)
        done()
      } catch (e) {
        action.setError(
          e instanceof ApiError && e.code === 'LEAVE_NOT_CANCELLABLE'
            ? '이미 시작했거나 취소된 휴가예요. 신청 내역을 확인해 주세요.'
            : e instanceof ApiError && e.code === 'LEDGER_CONFLICT'
              ? '휴가 차감 내역이 일치하지 않아 취소하지 못했어요. 원장 내역을 확인해 주세요.'
              : problem(e),
        )
      }
    })
  })
  return (
    <Modal
      open
      title="승인된 휴가를 취소할까요?"
      onOpenChange={(open) => {
        if (!open) back()
      }}
    >
      {guard.dialog}
      <form className="biz-form" onChangeCapture={guard.markEdited} onSubmit={submit} noValidate>
        <div className="biz-grow">
          <b>
            {managed && managed.name + ' · '}
            {leave.leaveTypeName} · {leaveDuration(leave)}
          </b>
          <span>{period(leave.period.startsAt, leave.period.endsAt, session.timeZone)}</span>
        </div>
        <Notice tone="warning">
          {leave.minutesToDebit
            ? '부재 일정이 삭제되고 ' + leaveDebit(leave) + '을 원래 사용 기간에 돌려줘요.'
            : '부재 일정이 삭제돼요. 남은 휴가는 그대로예요.'}
          {changing && ' 결재 중인 날짜 변경 요청도 함께 종료돼요.'}
        </Notice>
        <label htmlFor="biz-cancel-reason">
          취소 사유
          <Textarea
            id="biz-cancel-reason"
            name="reason"
            rows={3}
            disabled={action.busy}
            {...fields.field('reason', { limit: 500 })}
          />
          {fields.message('reason')}
        </label>
        {alertFor(action.error)}
        <div className="biz-actions">
          <Button variant="secondary" onClick={back} disabled={action.busy}>
            돌아가기
          </Button>
          <Button type="submit" variant="danger" loading={action.busy}>
            휴가 취소 확정
          </Button>
        </div>
      </form>
    </Modal>
  )
}
