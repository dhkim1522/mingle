import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice, Textarea } from '@mingle/ui'
import { ApiError } from './api'
import { type BusinessProps, leaveDuration, minutes, period, problem, useWrite } from './business-common'
import { alertFor, read, submitted, useAction, useDiscardGuard } from './controls'
import { useFieldErrors } from './field-errors'

type Props = BusinessProps & {
  leave: Schema['ScheduledLeave']
  managed?: { id: string; name: string }
  change?: boolean
  close: () => void
  done: () => void
}
export function LeaveCancellation({ client, session, leave, managed, change, close, done }: Props) {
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
            ? '이미 시작했거나 취소된 휴가입니다. 신청 내역을 확인하세요.'
            : e instanceof ApiError && e.code === 'LEDGER_CONFLICT'
              ? '휴가 차감 내역이 일치하지 않아 취소하지 못했어요. 원장 내역을 확인하세요.'
              : problem(e),
        )
      }
    })
  })
  return (
    <Modal
      open
      title={change ? '기존 휴가를 취소하고 다시 신청할까요?' : '승인된 휴가를 취소할까요?'}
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
            ? '부재 일정이 삭제되고 ' + minutes(leave.minutesToDebit) + '을 원래 사용 기간에 돌려줍니다.'
            : '부재 일정이 삭제됩니다. 잔액은 바뀌지 않습니다.'}
          {change &&
            ' 새 신청서를 제출하지 않아도 기존 휴가는 취소됩니다. 변경한 일정은 다시 승인을 받아야 합니다.'}
        </Notice>
        <label htmlFor="biz-cancel-reason">
          취소 사유
          <Textarea
            id="biz-cancel-reason"
            name="reason"
            maxLength={500}
            rows={3}
            disabled={action.busy}
            {...fields.field('reason')}
          />
          {fields.message('reason')}
        </label>
        {alertFor(action.error)}
        <div className="biz-actions">
          <Button variant="secondary" onClick={back} disabled={action.busy}>
            돌아가기
          </Button>
          <Button type="submit" variant="danger" loading={action.busy}>
            {change ? '취소 후 다시 신청' : '휴가 취소 확정'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
