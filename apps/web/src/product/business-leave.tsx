import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconButton, Notice } from '@mingle/ui'
import { CalendarPlus, ChevronRight, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import {
  type BusinessProps,
  minutes,
  period,
  State,
  unitLabels,
  useBusinessData,
  useReaders,
} from './business-common'
import { DocumentDrawer } from './business-document'
import { LeaveForm } from './business-request'
import { Loading } from './controls'
import { dayAt, wallClock } from './workspace-data'

export function Leave(props: BusinessProps) {
  const { client, session } = props
  const readers = useReaders(client)
  const ledger = useBusinessData(
    useCallback(
      async (signal: AbortSignal) => {
        const [balances, leaves] = await Promise.all([
          client.list<Schema['Balance']>('/me/leave-balances', { signal }),
          client.list<Schema['Leave']>('/me/leaves', { signal }),
        ])
        return { balances, leaves }
      },
      [client],
    ),
  )
  const [apply, start] = useState(false)
  const [approvalId, show] = useState('')
  const [notice, notify] = useState('')
  const reload = () => {
    readers.reload()
    ledger.reload()
  }
  const policy = readers.data?.policies
  const today = wallClock(new Date().toISOString(), session.timeZone).slice(0, 10)
  const [includeOtherPeriods, togglePeriods] = useState(false)
  const balances = ledger.data?.balances ?? []
  const isCurrent = (entry: Schema['Balance']) => entry.fromDate <= today && today < entry.untilDate
  const active = balances.filter(isCurrent)
  const others = balances.filter((entry) => !isCurrent(entry))
  const visible = includeOtherPeriods ? [...active, ...others] : active
  const canApply = policy?.work && policy.leave && policy.approval
  const label = (code: string) => policy?.leave?.leaveTypes.find((type) => type.code === code)?.name ?? code
  return (
    <div className="biz-body">
      <div className="biz-between">
        <h2>내 휴가</h2>
        <div className="biz-inline">
          <IconButton label="휴가 새로고침" onClick={reload}>
            <RefreshCw size={17} />
          </IconButton>
          <Button
            disabled={!canApply}
            onClick={() => {
              start(true)
              notify('')
            }}
          >
            <CalendarPlus size={17} />
            휴가 신청
          </Button>
        </div>
      </div>
      {!readers.data ? (
        <Loading {...readers} />
      ) : (
        !canApply && (
          <Notice tone="warning">
            적용 중인{' '}
            {[!policy?.work && '근무', !policy?.leave && '휴가', !policy?.approval && '결재']
              .filter(Boolean)
              .join('·')}{' '}
            정책이 없어요. 고객사 관리자에게 설정을 요청하세요.
          </Notice>
        )
      )}
      {notice && <Notice tone="success">{notice}</Notice>}
      {!ledger.data ? (
        <Loading {...ledger} />
      ) : (
        <>
          <section className="biz-card">
            <div className="biz-between">
              <h3>휴가 잔액</h3>
              {!!others.length && (
                <Button
                  aria-pressed={includeOtherPeriods}
                  size="sm"
                  variant="secondary"
                  onClick={() => togglePeriods(!includeOtherPeriods)}
                >
                  {includeOtherPeriods ? '현재 기간만' : '다른 기간도 보기'}
                </Button>
              )}
            </div>
            <p className="biz-muted">
              최종 승인된 시간만 잔액에서 차감돼요. 각 기간에 표시한 마지막 날까지 사용할 수 있어요.
            </p>
            {visible.length ? (
              <div className="biz-cards">
                {visible.map((entry) => (
                  <div className="biz-inset" key={entry.leaveType + entry.fromDate}>
                    <div className="biz-between">
                      <b>{label(entry.leaveType)}</b>
                      {!isCurrent(entry) && (
                        <Badge tone="neutral">{entry.fromDate > today ? '예정' : '기간 종료'}</Badge>
                      )}
                    </div>
                    <small>
                      {entry.fromDate} – {dayAt(entry.untilDate, -1)}
                    </small>
                    <strong className="biz-total">{minutes(entry.remainingMinutes)}</strong>
                    {entry.carryUntil && (
                      <small>
                        {entry.expiredMinutes
                          ? `이월분 ${minutes(entry.expiredMinutes)} 만료`
                          : `남은 이월분 ${minutes(entry.carryRemainingMinutes ?? 0)}`}
                        {' · '}
                        {dayAt(entry.carryUntil, -1)}까지
                      </small>
                    )}
                    <small>
                      부여 {minutes(entry.grantedMinutes)} · 이월 {minutes(entry.carriedMinutes)} · 사용{' '}
                      {minutes(entry.usedMinutes)}
                    </small>
                    <small>
                      조정 {minutes(entry.adjustedMinutes)} · 다음 기간으로 이월{' '}
                      {minutes(entry.transferredOutMinutes)}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <p>현재 부여된 휴가가 없어요.</p>
            )}
            {policy?.leave?.leaveTypes
              .filter((t) => !t.usesBalance)
              .map((t) => (
                <p key={t.code}>
                  <Badge tone="neutral">{t.name}</Badge> 잔액 차감 없이 신청할 수 있어요.
                </p>
              ))}
          </section>
          <section className="biz-card">
            <h3>신청 내역</h3>
            {!ledger.data.leaves.length ? (
              <EmptyState title="신청한 휴가가 없어요" />
            ) : (
              <div className="biz-list">
                {ledger.data.leaves.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => {
                      notify('')
                      show(item.approvalId)
                    }}
                  >
                    <State state={item.state} />
                    <span className="biz-grow">
                      <b>
                        {label(item.period.leaveType)} · {unitLabels[item.period.unit]}
                      </b>
                      <small>
                        {period(item.period.startsAt, item.period.endsAt, session.timeZone)} ·{' '}
                        {item.minutesToDebit ? `차감 기준 ${minutes(item.minutesToDebit)}` : '잔액 차감 없음'}
                      </small>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {apply && readers.data && canApply && (
        <LeaveForm
          {...props}
          readers={readers.data}
          close={() => start(false)}
          created={(id) => {
            start(false)
            show(id)
            reload()
          }}
        />
      )}
      {approvalId && readers.data && (
        <DocumentDrawer
          {...props}
          readers={readers.data}
          key={approvalId}
          id={approvalId}
          openLeaveDraft={(id) => {
            show(id)
            reload()
          }}
          close={() => show('')}
          saved={(item) => {
            show('')
            notify(
              item.state === 'withdrawn'
                ? '휴가 신청을 회수했어요.'
                : '휴가 신청을 상신했어요. 최종 승인 후 캘린더에 부재가 표시돼요.',
            )
            reload()
          }}
        />
      )}
    </div>
  )
}
