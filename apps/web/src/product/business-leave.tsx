import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconButton, Notice, Select } from '@mingle/ui'
import { CalendarDays, CalendarPlus, ChevronRight, RefreshCw, Search } from 'lucide-react'
import { useCallback, useState } from 'react'
import { LeaveCancellation } from './business-cancel'
import {
  type BusinessProps,
  minutes,
  period,
  RefreshNotice,
  State,
  stateLabels,
  unitLabels,
  useBusinessData,
  useReaders,
} from './business-common'
import { DocumentDrawer } from './business-document'
import { LeaveForm } from './business-request'
import { Loading, stamp } from './controls'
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
  const [apply, start] = useState<true | Schema['Leave']>()
  const [cancellation, selectCancellation] = useState<{ item: Schema['Leave']; change: boolean }>()
  const [approvalId, show] = useState('')
  const [status, filter] = useState('')
  const history = ledger.data?.leaves ?? []
  const matches = status
    ? history.filter((item) => (item.cancelledAt ? 'cancelled' : item.state) === status)
    : history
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
  const noDeduction = policy?.leave?.leaveTypes.filter((type) => !type.usesBalance).map((type) => type.name)
  const canApply = policy?.work && policy.leave && policy.approval
  const label = (code: string) =>
    policy?.leave?.leaveTypes.find((type) => type.code === code)?.name ?? '이전 정책 휴가'
  return (
    <div className="biz-body">
      <div className="biz-between">
        <h2>내 휴가</h2>
        <div className="biz-inline">
          <IconButton label="휴가 새로고침" onClick={reload}>
            <RefreshCw size={18} />
          </IconButton>
          <Button
            disabled={!canApply}
            onClick={() => {
              start(true)
              notify('')
            }}
          >
            <CalendarPlus size={18} />
            휴가 신청
          </Button>
        </div>
      </div>
      <RefreshNotice retry={readers.retryRefresh} />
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
            {!!visible.length && <small>최종 승인 시 차감됩니다.</small>}
            {visible.length ? (
              <div className="biz-cards">
                {visible.map((entry) => (
                  <div className="biz-inset" key={entry.leaveType + entry.fromDate}>
                    <div className="biz-between">
                      <b>{entry.leaveTypeName ?? label(entry.leaveType)}</b>
                      {!isCurrent(entry) && (
                        <Badge tone="neutral">{entry.fromDate > today ? '예정' : '기간 종료'}</Badge>
                      )}
                    </div>
                    <small>
                      {entry.fromDate} – {dayAt(entry.untilDate, -1)}까지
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
                    {!!(entry.adjustedMinutes || entry.transferredOutMinutes) && (
                      <small>
                        조정 {minutes(entry.adjustedMinutes)} · 다음 기간으로 이월{' '}
                        {minutes(entry.transferredOutMinutes)}
                      </small>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p>이 기간에 부여된 휴가가 없습니다.</p>
            )}
            {!!noDeduction?.length && <small>잔액 차감 없음 · {noDeduction.join(', ')}</small>}
          </section>
          <section className="biz-card">
            <div className="biz-history-filter">
              <h3>
                신청 내역 <Badge tone="neutral">{matches.length}건</Badge>
              </h3>
              {(history.length > 0 || status) && (
                <Select aria-label="휴가 신청 상태" value={status} onChange={(e) => filter(e.target.value)}>
                  <option value="">모든 상태</option>
                  <option value="cancelled">휴가 취소</option>
                  {Object.entries(stateLabels).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            {!matches.length ? (
              <EmptyState
                icon={status ? Search : CalendarDays}
                title={status ? '해당하는 신청이 없습니다' : '신청한 휴가가 없습니다'}
              >
                {status && (
                  <Button variant="secondary" onClick={() => filter('')}>
                    전체 내역 보기
                  </Button>
                )}
              </EmptyState>
            ) : (
              <div className="biz-list">
                {matches.map((item) => (
                  <div key={item.id}>
                    <button
                      type="button"
                      className="biz-leave-detail"
                      onClick={() => {
                        notify('')
                        show(item.approvalId)
                      }}
                    >
                      {item.cancelledAt ? (
                        <Badge tone="neutral">휴가 취소</Badge>
                      ) : (
                        <State state={item.state} />
                      )}
                      <span className="biz-grow">
                        <b>
                          {item.leaveTypeName ?? label(item.period.leaveType)} ·{' '}
                          {unitLabels[item.period.unit]}
                        </b>
                        <small>
                          {period(item.period.startsAt, item.period.endsAt, session.timeZone)} ·{' '}
                          {item.minutesToDebit
                            ? (item.cancelledAt ? '복원 ' : '차감 기준 ') + minutes(item.minutesToDebit)
                            : '잔액 차감 없음'}
                        </small>
                        {item.cancelledAt && (
                          <small>
                            {stamp(item.cancelledAt, session.timeZone)} ·{' '}
                            {item.cancelledBy === item.memberId ? '본인' : '휴가 담당자'} 취소
                          </small>
                        )}
                      </span>
                      <ChevronRight size={18} />
                    </button>
                    {item.cancelledAt
                      ? canApply && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              notify('')
                              start(item)
                            }}
                          >
                            다시 신청
                          </Button>
                        )
                      : item.state === 'approved' &&
                        item.etag &&
                        Date.parse(item.period.startsAt) > Date.now() && (
                          <div className="biz-actions">
                            {canApply && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => selectCancellation({ item, change: true })}
                              >
                                일정 변경
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => selectCancellation({ item, change: false })}
                            >
                              휴가 취소
                            </Button>
                          </div>
                        )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {cancellation && cancellation.item.etag && (
        <LeaveCancellation
          {...props}
          leave={{
            ...cancellation.item,
            etag: cancellation.item.etag,
            leaveTypeName: cancellation.item.leaveTypeName ?? label(cancellation.item.period.leaveType),
          }}
          change={cancellation.change}
          close={() => {
            selectCancellation(undefined)
            ledger.reload()
          }}
          done={() => {
            const { item, change } = cancellation
            selectCancellation(undefined)
            notify('승인된 휴가를 취소했습니다.')
            filter('')
            reload()
            if (change) start(item)
          }}
        />
      )}
      {apply && readers.data && canApply && (
        <LeaveForm
          {...props}
          previous={apply === true ? undefined : (history.find((item) => item.id === apply.id) ?? apply)}
          readers={readers.data}
          close={() => start(undefined)}
          created={(id) => {
            start(undefined)
            show(id)
            filter('')
            notify('')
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
                ? '휴가 신청을 회수했습니다.'
                : '휴가를 신청했습니다. 최종 승인 후 캘린더에 부재로 표시됩니다.',
            )
            reload()
          }}
        />
      )}
    </div>
  )
}
