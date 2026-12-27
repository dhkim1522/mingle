import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, Modal, Notice, Select, toast } from '@mingle/ui'
import { ArrowDown, CalendarDays, Minus, Plus } from 'lucide-react'
import { type MouseEvent, useCallback, useState } from 'react'
import { MemberAvatar } from './photos'
import { LeaveCancellation } from './business-cancel'
import { leaveAmount, leaveDuration, period, useWrite } from './business-common'
import {
  alertFor,
  Loading,
  read,
  stamp,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
  useReturnRefresh,
} from './controls'
import { LengthInput, lengthMinutes, lengthRule, noLength } from './duration-input'
import { useFieldErrors } from './field-errors'
import { dates, type MemberProps, problem, Readout, Reason, Submit } from './staff-common'
import { dayAt, dayLabel, wallClock } from './workspace-data'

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
  const [length, setLength] = useState(noLength)
  const carrying = kind === 'carry'
  const adjusting = kind === 'adjustment'
  const minutes = lengthMinutes(length, target.dailyMinutes)
  const amountLabel = kind === 'grant' ? '부여할 시간' : '정정할 시간'
  // Server rejections that blame the length field.
  const balanceCodes = {
    INSUFFICIENT_BALANCE: ['minutes', '남은 휴가보다 많이 차감할 수 없어요. 최신 내용을 확인해 주세요.'],
  } as const
  function minutesIssue(sign: number) {
    if (carrying) return false
    if (minutes === undefined) return amountLabel + '을 입력해 주세요.'
    if (Number.isNaN(minutes) || minutes > 2147483647) return '숫자로 입력해 주세요. 예) 4'
    if (!minutes) return '0보다 큰 값으로 입력해 주세요.'
    if (sign < 0 && minutes > target.remainingMinutes)
      return `남은 휴가 ${leaveAmount(target.remainingMinutes, target.dailyMinutes)}까지만 차감할 수 있어요.`
    return false
  }
  const save = (values: FormData, sign = 1) =>
    void action.run(async () => {
      const reason = read(values, 'reason')
      const valid = fields.check({
        minutes: minutesIssue(sign),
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
        body = { ...base, kind, minutes: sign * (minutes ?? 0) }
      }
      try {
        saved(await write<Schema['LeaveEntry']>('/hr/records/' + person.id + '/leave-entries', body, etag))
      } catch (e) {
        if (!fields.fromApi(e, balanceCodes)) action.setError(problem(e))
      }
    })
  // An adjustment is confirmed by its two buttons only, so Enter never picks a direction.
  const submit = submitted((values) => {
    if (!adjusting) save(values)
  })
  const adjust = (sign: number) => (e: MouseEvent<HTMLButtonElement>) => {
    if (e.currentTarget.form) save(new FormData(e.currentTarget.form), sign)
  }
  const card = (row: Balance, balanceLabel: string, named: boolean) => (
    <div className="staff-balance">
      {named && (
        <div className="staff-balance-who">
          <MemberAvatar memberId={person.id} name={person.name} />
          <strong>{person.name}</strong>
          <Badge>{target.leaveTypeName ?? '이전 정책 휴가'}</Badge>
        </div>
      )}
      <dl>
        <div>
          <dt>적용 기간</dt>
          <dd>{dates(row.fromDate, row.untilDate)}</dd>
        </div>
        <div>
          <dt>{balanceLabel}</dt>
          <dd className="staff-balance-left">{leaveAmount(row.remainingMinutes, row.dailyMinutes)}</dd>
        </div>
      </dl>
    </div>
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
        {carrying && source ? (
          <div className="staff-balance-move">
            {card(source, '이월 전 남은 휴가', true)}
            <ArrowDown size={18} aria-hidden />
            {card(target, '이월할 기간의 남은 휴가', false)}
            <small>회사 한도까지만 이월돼요.</small>
          </div>
        ) : (
          card(target, '지금 남은 휴가', true)
        )}
        {!carrying && (
          <LengthInput
            id="staff-length"
            label={amountLabel}
            value={length}
            change={setLength}
            dailyMinutes={target.dailyMinutes}
            field={fields.field('minutes', lengthRule)}
            error={fields.message('minutes')}
          />
        )}
        <Reason
          label="처리 사유"
          field={fields.field('reason', { limit: 500 })}
          error={fields.message('reason')}
        />
        {adjusting ? (
          <>
            {!!minutes && (
              <p className="staff-balance-after" aria-live="polite">
                {minutes <= target.remainingMinutes && (
                  <>
                    차감하면{' '}
                    <b data-change="minus">
                      {leaveAmount(target.remainingMinutes - minutes, target.dailyMinutes)}
                    </b>{' '}
                    ·{' '}
                  </>
                )}
                추가하면{' '}
                <b data-change="plus">
                  {leaveAmount(target.remainingMinutes + minutes, target.dailyMinutes)}
                </b>
              </p>
            )}
            {alertFor(action.error)}
            {action.error && (
              <Button variant="secondary" onClick={close}>
                최신 정보 보기
              </Button>
            )}
            <div className="staff-balance-actions">
              <Button variant="secondary" data-change="minus" disabled={action.busy} onClick={adjust(-1)}>
                <Minus size={17} aria-hidden />
                차감
              </Button>
              <Button variant="secondary" data-change="plus" disabled={action.busy} onClick={adjust(1)}>
                <Plus size={17} aria-hidden />
                추가
              </Button>
            </div>
          </>
        ) : (
          <Submit
            label={labels[kind] + ' 확정'}
            {...action}
            cancel={() => guard.request(close)}
            refresh={close}
          />
        )}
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
              {leaveAmount(entry.minutes, target.dailyMinutes)}
            </Badge>
          </div>
        ))
      ) : (
        <EmptyState icon={CalendarDays} title="원장 내역이 없어요" />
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
    reload()
  }
  return (
    <section className="staff-stack">
      <div className="staff-row">
        <h3>휴가 원장</h3>
      </div>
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
            toast.success(person.name + '님의 휴가를 취소했어요.')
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
              <strong className="biz-total">
                {leaveAmount(target.remainingMinutes, target.dailyMinutes)}
              </strong>
            </div>
            <Readout
              items={[
                ['부여', leaveAmount(target.grantedMinutes, target.dailyMinutes)],
                ['사용', leaveAmount(target.usedMinutes, target.dailyMinutes)],
                ['조정', leaveAmount(target.adjustedMinutes, target.dailyMinutes)],
                ['이월받음', leaveAmount(target.carriedMinutes, target.dailyMinutes)],
                ['다음 기간 이월', leaveAmount(target.transferredOutMinutes, target.dailyMinutes)],
              ]}
            />
            {target.carryUntil && (
              <small>
                이월분 사용 기한 · {dayLabel(dayAt(target.carryUntil, -1), true)}까지 ·{' '}
                {target.expiredMinutes
                  ? `${leaveAmount(target.expiredMinutes, target.dailyMinutes)} 만료`
                  : `남은 이월분 ${leaveAmount(target.carryRemainingMinutes ?? 0, target.dailyMinutes)}`}
              </small>
            )}
            {own ? (
              <Notice>본인의 남은 휴가 변경은 다른 인사 담당자에게 요청해 주세요.</Notice>
            ) : (
              <>
                <div className="staff-inline">
                  <Button onClick={() => edit('grant')}>휴가 부여</Button>
                  <Button variant="secondary" onClick={() => edit('adjustment')}>
                    남은 휴가 정정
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
                toast.success(labels[entry.kind] + ' 내역을 기록했어요.', {
                  description: leaveAmount(entry.minutes, target.dailyMinutes),
                })
              }}
            />
          )}
        </>
      )}
    </section>
  )
}
