import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, Input, Modal, Notice, Select } from '@mingle/ui'
import { ArrowRightLeft, CalendarDays } from 'lucide-react'
import { useCallback, useState } from 'react'
import { LeaveCancellation } from './business-cancel'
import { leaveDuration, period, useWrite } from './business-common'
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
import { useFieldErrors } from './field-errors'
import { dates, duration, type MemberProps, problem, Readout, Reason, Submit } from './staff-common'
import { dayAt, wallClock } from './workspace-data'

type Balance = Schema['Balance']
type Mode = Schema['PostLeaveEntry']['kind']
const labels = { grant: '부여', adjustment: '정정', carry: '이월', debit: '사용', refund: '취소 복원' }
function key(row: Balance) {
  return [row.leaveType, row.fromDate, row.untilDate].join('|')
}

function EditBalance({
  client,
  person,
  target,
  source,
  kind,
  close,
  saved,
}: MemberProps & {
  kind: Mode
  target: Balance
  source?: Balance
  close: () => void
  saved: (result: Schema['LeaveEntry']) => void
}) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'minutes' | 'reason'>('staff-balance')
  const [input, setInput] = useState('')
  const carrying = kind === 'carry'
  const delta = Number(input)
  const amountLabel = kind === 'grant' ? '부여할 시간' : '증감 시간'
  // Server rejections that blame the minutes field.
  const balanceCodes = {
    INSUFFICIENT_BALANCE: ['minutes', '남은 휴가보다 많이 차감할 수 없어요. 최신 잔액을 확인해 주세요.'],
  } as const
  function minutesIssue() {
    if (carrying) return false
    if (!input) return amountLabel + '을 입력해 주세요.'
    if (!Number.isSafeInteger(delta) || Math.abs(delta) > 2147483647)
      return '분 단위 정수로 입력해 주세요. 예) 8시간은 480'
    if (kind === 'grant' && delta < 1) return '부여할 시간은 1분 이상으로 입력해 주세요.'
    if (!delta) return '0이 아닌 값으로 입력해 주세요. 차감하려면 음수로 입력해 주세요.'
    if (delta + target.remainingMinutes < 0)
      return `남은 휴가 ${duration(target.remainingMinutes)}까지만 차감할 수 있어요.`
    return false
  }
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        const valid = fields.check({
          minutes: minutesIssue(),
          reason: !reason && '처리 사유를 입력해 주세요.',
        })
        if (!valid) return
        const { leaveType, fromDate, untilDate, etag } = target
        const base = { leaveType, fromDate, untilDate, reason }
        let body: Schema['PostLeaveEntry']
        if (kind === 'carry') {
          if (!source) {
            action.setError('이월할 앞 기간이 없어요.')
            return
          }
          body = {
            ...base,
            kind,
            sourceETag: source.etag,
            sourceFromDate: source.fromDate,
            sourceUntilDate: source.untilDate,
          }
        } else {
          body = { ...base, kind, minutes: delta }
        }
        try {
          saved(await write<Schema['LeaveEntry']>('/hr/records/' + person.id + '/leave-entries', body, etag))
        } catch (e) {
          if (!fields.fromApi(e, balanceCodes)) action.setError(problem(e))
        }
      }),
  )
  return (
    <Modal
      open
      title={'휴가 ' + labels[kind]}
      onOpenChange={(v) => {
        if (!v && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <p>
          <strong>{person.name}</strong> · {target.leaveTypeName ?? '이전 정책 휴가'}
        </p>
        {carrying && source && (
          <>
            <p>
              이월 전 기간 · {dates(source.fromDate, source.untilDate)}
              <br />
              잔액 {duration(source.remainingMinutes)}
            </p>
            <ArrowRightLeft size={18} />
          </>
        )}
        <p>
          {carrying ? '이월할 기간' : '적용 기간'} · {dates(target.fromDate, target.untilDate)}
          <br />
          잔액 {duration(target.remainingMinutes)}
        </p>
        {carrying ? (
          <Notice>회사 한도 내에서 이월되며 두 기간의 잔액이 동시에 바뀌어요.</Notice>
        ) : (
          <>
            <label htmlFor="staff-minutes">
              {amountLabel} (분)
              <Input
                id="staff-minutes"
                name="minutes"
                type="number"
                step={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                {...fields.field('minutes', kind === 'adjustment' ? 'staff-minutes-hint' : undefined)}
              />
              {fields.message('minutes')}
            </label>
            {kind === 'adjustment' && (
              <small id="staff-minutes-hint">
                차감하려면 음수를 입력해 주세요. 기존 사용 기록은 유지돼요.
              </small>
            )}
            {input && Number.isSafeInteger(delta) && (
              <p className="staff-note">변경 후 잔액 · {duration(target.remainingMinutes + delta)}</p>
            )}
          </>
        )}
        <Reason
          label="처리 사유"
          limit={500}
          field={fields.field('reason')}
          error={fields.message('reason')}
        />
        <Submit
          label={labels[kind] + ' 확정'}
          {...action}
          cancel={() => guard.request(close)}
          refresh={close}
        />
      </form>
    </Modal>
  )
}

function Entries({ client, session, person, actorName, target }: MemberProps & { target: Balance }) {
  const { data, error, reload } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const entries = await client.list<Schema['LeaveEntry']>(
          '/hr/records/' + person.id + '/leave-entries?from=' + target.fromDate + '&to=' + target.untilDate,
          { signal },
        )
        return entries.filter(
          (r) =>
            r.leaveType === target.leaveType &&
            r.fromDate === target.fromDate &&
            r.untilDate === target.untilDate,
        )
      },
      [client, person.id, target],
    ),
  )
  if (!data) return <Loading error={error} reload={reload} />
  return (
    <div className="staff-list">
      {data.length ? (
        data.map((entry) => (
          <div className="staff-row" key={entry.id}>
            <div className="staff-grow">
              <b>
                {labels[entry.kind]}
                {entry.leaveTypeName &&
                  entry.leaveTypeName !== target.leaveTypeName &&
                  ' · ' + entry.leaveTypeName}
              </b>
              <small>
                {stamp(entry.at, session.timeZone)} · 처리자 {actorName(entry.actorId)}
              </small>
              {entry.reason && <p>{entry.reason}</p>}
              {entry.sourceFromDate && entry.sourceUntilDate && (
                <small>연결 기간 · {dates(entry.sourceFromDate, entry.sourceUntilDate)}</small>
              )}
            </div>
            <Badge tone={entry.minutes < 0 ? 'neutral' : 'success'}>
              {entry.minutes > 0 ? '+' : ''}
              {duration(entry.minutes)}
            </Badge>
          </div>
        ))
      ) : (
        <p className="staff-muted">선택한 기간의 원장 내역이 없어요.</p>
      )}
    </div>
  )
}

export function Ledger(props: MemberProps) {
  const { client, person, session } = props
  const own = session.membership.membershipId === person.id
  const {
    data: loaded,
    error,
    reload,
  } = useLoad(
    useCallback(
      async (signal: AbortSignal) => {
        const base = '/hr/records/' + person.id
        const [balances, scheduled] = await Promise.all([
          client.list<Balance>(base + '/leave-balances', { signal }),
          own ? [] : client.list<Schema['ScheduledLeave']>(base + '/leave-requests', { signal }),
        ])
        return { balances, scheduled }
      },
      [client, person.id, own],
    ),
    { keepOnReload: true },
  )
  const data = loaded?.balances
  const [cancelling, selectCancellation] = useState<Schema['ScheduledLeave']>()
  const [selection, choose] = useState('')
  const [mode, edit] = useState<Mode>()
  const [feedback, notify] = useState('')
  const today = wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  const target =
    data?.find((b) => key(b) === selection) ??
    data?.find((b) => b.fromDate <= today && b.untilDate > today) ??
    data?.[0]
  const source = data?.find(
    (b) => target && b.leaveType === target.leaveType && b.untilDate === target.fromDate,
  )
  useReturnRefresh(reload, !mode && !cancelling)
  const refresh = () => {
    edit(undefined)
    selectCancellation(undefined)
    notify('')
    reload()
  }
  return (
    <section className="staff-stack">
      <div className="staff-row">
        <h3>휴가 원장</h3>
      </div>
      {feedback && <Notice tone="success">{feedback}</Notice>}
      {loaded && loaded.scheduled.length > 0 && (
        <div className="staff-list">
          <h3>승인된 휴가 일정</h3>
          {loaded.scheduled.map((leave) => (
            <div className="staff-row" key={leave.id}>
              <div className="staff-grow">
                <b>
                  {leave.leaveTypeName} · {leaveDuration(leave)}
                </b>
                <small>{period(leave.period.startsAt, leave.period.endsAt, session.timeZone)}</small>
              </div>
              <Button variant="secondary" size="sm" onClick={() => selectCancellation(leave)}>
                휴가 취소
              </Button>
            </div>
          ))}
        </div>
      )}
      {cancelling && !own && (
        <LeaveCancellation
          client={client}
          session={session}
          leave={cancelling}
          managed={person}
          close={refresh}
          done={() => {
            refresh()
            notify(person.name + '님의 휴가를 취소했어요.')
          }}
        />
      )}
      {!data ? (
        <Loading error={error} reload={reload} />
      ) : !target ? (
        <EmptyState
          icon={CalendarDays}
          title="사용 기간이 없어요"
          description="적용 중인 휴가 정책과 입사일 등록 여부를 확인해 주세요."
        />
      ) : (
        <>
          <label htmlFor="staff-period">
            휴가 종류와 사용 기간
            <Select
              id="staff-period"
              value={key(target)}
              onChange={(e) => {
                choose(e.target.value)
                notify('')
              }}
            >
              {data.map((row) => (
                <option key={key(row)} value={key(row)}>
                  {row.leaveTypeName ?? '이전 정책 휴가'} · {dates(row.fromDate, row.untilDate, true)}
                </option>
              ))}
            </Select>
          </label>
          <div className="staff-stack">
            <div className="biz-balance">
              <b>남은 {target.leaveTypeName ?? '휴가'}</b>
              <strong className="biz-total">{duration(target.remainingMinutes)}</strong>
            </div>
            <Readout
              items={[
                ['부여', duration(target.grantedMinutes)],
                ['사용', duration(target.usedMinutes)],
                ['조정', duration(target.adjustedMinutes)],
                ['이월받음', duration(target.carriedMinutes)],
                ['다음 기간 이월', duration(target.transferredOutMinutes)],
              ]}
            />
            {target.carryUntil && (
              <small>
                이월분 사용 기한 · {dayAt(target.carryUntil, -1)}까지 ·{' '}
                {target.expiredMinutes
                  ? `${duration(target.expiredMinutes)} 만료`
                  : `남은 이월분 ${duration(target.carryRemainingMinutes ?? 0)}`}
              </small>
            )}
            {own ? (
              <Notice>본인의 잔액 변경은 다른 인사 담당자에게 요청해 주세요.</Notice>
            ) : (
              <>
                <Notice>휴가 원장을 조정하면 사유와 처리자가 함께 기록돼요.</Notice>
                <div className="staff-inline">
                  <Button onClick={() => edit('grant')}>휴가 부여</Button>
                  <Button variant="secondary" onClick={() => edit('adjustment')}>
                    잔액 정정
                  </Button>
                  {source && source.remainingMinutes > 0 && !target.carriedMinutes && (
                    <Button variant="secondary" onClick={() => edit('carry')}>
                      휴가 이월
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
          <h3>원장 변경 내역</h3>
          <Entries key={key(target)} {...props} target={target} />
          {!own && mode && (
            <EditBalance
              {...props}
              source={source}
              target={target}
              kind={mode}
              close={refresh}
              saved={(entry) => {
                refresh()
                notify(labels[entry.kind] + ' 내역을 기록했어요. ' + duration(entry.minutes))
              }}
            />
          )}
        </>
      )}
    </section>
  )
}
