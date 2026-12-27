import type { Schema } from '@mingle/contracts'
import { Badge, Button, EmptyState, IconTile, Notice, Select, Tabs, toast } from '@mingle/ui'
import { CalendarDays, CalendarCheck, Plus, ChevronRight, Search } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useCallback, useState } from 'react'
import { LeaveCancellation } from './business-cancel'
import {
  type BusinessProps,
  leaveAmount,
  leaveDates,
  leaveDebit,
  leaveDuration,
  period,
  RefreshNotice,
  State,
  stateLabels,
  useBusinessData,
  useReaders,
} from './business-common'
import { DocumentDialog } from './business-document'
import { LeaveForm } from './business-request'
import { Loading, stamp } from './controls'
import { dayAt, dayLabel, wallClock } from './workspace-data'

const leaveGroups = ['전체', '진행 중', '완료'] as const
function groupFor(status: string) {
  if (!status) return '전체'
  return ['draft', 'pending', '진행 중'].includes(status) ? '진행 중' : '완료'
}

export function Leave(props: BusinessProps & { toolbar: HTMLElement | null }) {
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
  const [apply, start] = useState<true | { item: Schema['Leave']; change: boolean }>()
  const [cancellation, selectCancellation] = useState<Schema['Leave']>()
  const [approvalId, show] = useState('')
  const [status, filter] = useState('')
  const history = ledger.data?.leaves ?? []
  const group = groupFor(status)
  const detail = status === group ? '' : status
  const matches = history.filter((item) => {
    const state = item.cancelledAt ? 'cancelled' : item.state
    return detail ? state === detail : !status || groupFor(state) === group
  })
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
  const openRequest = () => {
    start(true)
  }
  function finished(item: Schema['Approval']) {
    show('')
    if (item.leave?.replaces)
      toast.success(
        item.state === 'withdrawn' ? '날짜 변경 요청을 회수했어요.' : '휴가 날짜 변경을 요청했어요.',
      )
    else if (item.state === 'withdrawn') toast.success('휴가 신청을 회수했어요.')
    else
      toast.success('휴가를 신청했어요.', {
        description: '최종 승인 후 캘린더에 부재로 표시돼요.',
      })
    filter('')
    reload()
  }
  const label = (code: string) =>
    policy?.leave?.leaveTypes.find((type) => type.code === code)?.name ?? '이전 정책 휴가'
  return (
    <div className="biz-body biz-leave">
      {props.toolbar &&
        createPortal(
          <>
            <Button disabled={!canApply} onClick={openRequest}>
              <Plus size={17} />
              휴가 신청
            </Button>
          </>,
          props.toolbar,
        )}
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
            정책이 없어요. 관리자에게 설정을 요청해 주세요.
          </Notice>
        )
      )}
      {!ledger.data ? (
        <Loading {...ledger} />
      ) : (
        <>
          <section className="biz-card">
            <div className="biz-between">
              <h2 className="biz-heading">
                <IconTile icon={CalendarCheck} tone="mint" size="section" />
                휴가 잔여량
              </h2>
              {!!others.length && (
                <Button
                  aria-pressed={includeOtherPeriods}
                  size="sm"
                  variant="secondary"
                  onClick={() => togglePeriods(!includeOtherPeriods)}
                >
                  {includeOtherPeriods ? '현재 기간' : '전체 기간'}
                </Button>
              )}
            </div>

            {visible.length ? (
              <div className="biz-cards biz-balances">
                {visible.map((entry) => (
                  <div className="biz-balance" key={entry.leaveType + entry.fromDate}>
                    <div className="biz-between">
                      <b>{entry.leaveTypeName ?? label(entry.leaveType)}</b>
                      {!isCurrent(entry) && (
                        <Badge tone="neutral">{entry.fromDate > today ? '예정' : '기간 종료'}</Badge>
                      )}
                    </div>
                    <strong className="biz-total">
                      {leaveAmount(entry.remainingMinutes, entry.dailyMinutes)}
                    </strong>
                    <div>
                      부여 {leaveAmount(entry.grantedMinutes, entry.dailyMinutes)} · 사용{' '}
                      {leaveAmount(entry.usedMinutes, entry.dailyMinutes)}
                    </div>
                    <small>
                      {dayLabel(entry.fromDate, true)} ~ {dayLabel(dayAt(entry.untilDate, -1), true)}
                    </small>
                    {entry.carryUntil && (
                      <small>
                        {entry.expiredMinutes
                          ? `이월분 ${leaveAmount(entry.expiredMinutes, entry.dailyMinutes)} 만료`
                          : `남은 이월분 ${leaveAmount(entry.carryRemainingMinutes ?? 0, entry.dailyMinutes)}`}
                        {' · '}
                        {dayLabel(dayAt(entry.carryUntil, -1), true)}까지
                      </small>
                    )}
                    {!!entry.carriedMinutes && (
                      <small>이월 {leaveAmount(entry.carriedMinutes, entry.dailyMinutes)}</small>
                    )}
                    {!!(entry.adjustedMinutes || entry.transferredOutMinutes) && (
                      <small>
                        조정 {leaveAmount(entry.adjustedMinutes, entry.dailyMinutes)} · 다음 기간으로 이월{' '}
                        {leaveAmount(entry.transferredOutMinutes, entry.dailyMinutes)}
                      </small>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p>이 기간에 부여된 휴가가 없어요.</p>
            )}
            {!!noDeduction?.length && <small>차감 없음 · {noDeduction.join(', ')}</small>}
          </section>
          <section className="biz-card">
            <div className="biz-history-filter">
              <h2 className="biz-heading">
                신청 내역 {!!matches.length && <Badge tone="neutral">{matches.length}건</Badge>}
              </h2>
              <div className="biz-filters">
                <Tabs
                  label="휴가 신청 분류"
                  items={leaveGroups}
                  active={group}
                  onChange={(value) => filter(value === '전체' ? '' : value)}
                />
                {(history.length > 0 || detail) && (
                  <Select
                    compact
                    aria-label="휴가 신청 상태"
                    value={detail}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">상세 상태</option>
                    <option value="cancelled">휴가 취소</option>
                    {Object.entries(stateLabels).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>
            {!matches.length ? (
              <EmptyState
                icon={status ? Search : CalendarDays}
                title={status ? '검색 결과가 없어요' : '신청한 휴가가 없어요'}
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
                        show(item.approvalId)
                      }}
                    >
                      <IconTile
                        icon={CalendarDays}
                        tone={item.cancelledAt ? 'gray' : item.state === 'approved' ? 'mint' : 'lilac'}
                      />
                      <span className="biz-grow">
                        <b>
                          {item.leaveTypeName ?? label(item.period.leaveType)} · {leaveDuration(item)}
                        </b>
                        <small>
                          {period(item.period.startsAt, item.period.endsAt, session.timeZone)} ·{' '}
                          {item.minutesToDebit
                            ? (item.cancelledAt ? '복원 ' : '차감 기준 ') + leaveDebit(item)
                            : '차감 없음'}
                        </small>
                        {item.replaces && item.state !== 'approved' && (
                          <small>기존 휴가 {leaveDates(item.replaces.period, session.timeZone)}</small>
                        )}
                        {item.cancelledAt && (
                          <small>
                            {stamp(item.cancelledAt, session.timeZone)} ·{' '}
                            {item.change
                              ? '날짜 변경 승인'
                              : `${item.cancelledBy === item.memberId ? '본인' : '휴가 담당자'} 취소`}
                          </small>
                        )}
                      </span>
                      {item.cancelledAt ? (
                        <Badge tone="neutral">{item.change ? '날짜 변경' : '휴가 취소'}</Badge>
                      ) : item.change ? (
                        <Badge tone="accent">변경 요청 중</Badge>
                      ) : (
                        <State state={item.state} />
                      )}
                      <ChevronRight size={16} />
                    </button>
                    {item.cancelledAt
                      ? canApply &&
                        !item.change && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              start({ item, change: false })
                            }}
                          >
                            다시 신청
                          </Button>
                        )
                      : item.state === 'approved' &&
                        item.etag &&
                        Date.parse(item.period.startsAt) > Date.now() && (
                          <div className="biz-actions">
                            {canApply && !item.change && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => start({ item, change: true })}
                              >
                                날짜 변경
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => selectCancellation(item)}>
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
      {cancellation?.etag && (
        <LeaveCancellation
          {...props}
          leave={{
            ...cancellation,
            etag: cancellation.etag,
            leaveTypeName: cancellation.leaveTypeName ?? label(cancellation.period.leaveType),
          }}
          changing={!!cancellation.change}
          close={() => {
            selectCancellation(undefined)
            ledger.reload()
          }}
          done={() => {
            selectCancellation(undefined)
            toast.success('승인된 휴가를 취소했어요.')
            filter('')
            reload()
          }}
        />
      )}
      {apply && readers.data && canApply && (
        <LeaveForm
          {...props}
          previous={
            apply === true ? undefined : (history.find(({ id }) => id === apply.item.id) ?? apply.item)
          }
          change={apply !== true && apply.change}
          readers={readers.data}
          close={() => {
            start(undefined)
            // A request that failed half way stays in the list as a draft.
            ledger.reload()
          }}
          requested={(item) => {
            start(undefined)
            finished(item)
          }}
        />
      )}
      {approvalId && readers.data && (
        <DocumentDialog
          {...props}
          readers={readers.data}
          key={approvalId}
          id={approvalId}
          close={() => show('')}
          saved={finished}
        />
      )}
    </div>
  )
}
