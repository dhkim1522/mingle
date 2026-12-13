import type { Schema } from '@mingle/contracts'
import { Badge, Button, Drawer, EmptyState, IconButton, Input, Notice, Select, Textarea } from '@mingle/ui'
import { CalendarPlus, ChevronRight, RefreshCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { ApiError } from './api'
import {
  type BusinessProps,
  minutes,
  period,
  problem,
  type Readers,
  State,
  unitLabels,
  useBusinessData,
  useReaders,
  useWrite,
  workLabels,
} from './business-common'
import { DocumentDrawer } from './business-document'
import { alertFor, Loading, read, submitted, useAction } from './controls'
import { dayAt, instant, wallClock } from './workspace-data'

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
          id={approvalId}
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

type DetailProps = BusinessProps & { readers: Readers; close: () => void; created: (id: string) => void }
function LeaveForm({ client, session, readers: { policies }, close, created }: DetailProps) {
  const { work, leave } = policies
  const [unit, change] = useState(leave?.enabledUnits[0])
  const [preview, setPreview] = useState<{ summary: Schema['Preview']; input: Schema['LeaveInput'] }>()
  const send = useWrite(client)
  const action = useAction()
  if (!work || !leave || !unit) return null
  const full = unit === 'day'
  const fresh =
    preview &&
    preview.summary.leavePolicyVersion === leave.version &&
    preview.summary.workPolicyVersion === work.version
  function submit(values: FormData) {
    void action.run(async () => {
      try {
        if (fresh && preview) {
          const result = await send<Schema['Leave']>('/me/leaves', preview.input)
          created(result.approvalId)
          return
        }
        const from = read(values, 'start')
        const to = read(values, 'end')
        const startsAt = instant(full ? `${from}T00:00` : from, session.timeZone)
        const endsAt = instant(full ? `${dayAt(to, 1)}T00:00` : to, session.timeZone)
        if (!unit || !startsAt || !endsAt || startsAt >= endsAt) {
          action.setError('시작과 종료가 근무일 안에서 올바른 순서인지 확인해 주세요.')
          return
        }
        const period: Schema['LeavePeriod'] = { leaveType: read(values, 'type'), unit, startsAt, endsAt }
        const reason = read(values, 'reason')
        const summary = await send<Schema['Preview']>('/me/leave-preview', period)
        setPreview({
          summary,
          input: {
            period,
            ...(reason ? { reason } : {}),
            workPolicyVersion: summary.workPolicyVersion,
            leavePolicyVersion: summary.leavePolicyVersion,
          },
        })
      } catch (e) {
        action.setError(problem(e))
        if (e instanceof ApiError && [409, 412].includes(e.status)) {
          setPreview(undefined)
          window.dispatchEvent(new Event('mingle:business'))
        }
      }
    })
  }
  return (
    <Drawer
      title="휴가 신청"
      open
      onOpenChange={() => {
        if (!action.busy) close()
      }}
    >
      <form className="biz-form" onSubmit={submitted(submit)}>
        <fieldset disabled={!!fresh || action.busy} className="biz-stack">
          <label htmlFor="biz-leave-type">
            휴가 종류
            <Select id="biz-leave-type" name="type" required>
              {leave.leaveTypes.map((type) => (
                <option key={type.code} value={type.code}>
                  {type.name}
                </option>
              ))}
            </Select>
          </label>
          <label htmlFor="biz-leave-unit">
            신청 단위
            <Select
              id="biz-leave-unit"
              value={unit}
              onChange={(e) => {
                change(e.target.value as Schema['LeaveUnit'])
                setPreview(undefined)
              }}
            >
              {leave.enabledUnits.map((key) => (
                <option key={key} value={key}>
                  {unitLabels[key]}
                </option>
              ))}
            </Select>
          </label>
          <div className="biz-inset">
            <strong>{session.timeZone} 기준</strong>
            {work.schedules.map((s) => (
              <small key={s.mode}>
                {workLabels[s.mode]} · {s.window.start} – {s.window.endsNextDay ? '다음 날 ' : ''}
                {s.window.end}
                {s.breaks.length > 0 && ` · 휴게 ${s.breaks.map((b) => `${b.start}–${b.end}`).join(', ')}`}
              </small>
            ))}
          </div>
          <label htmlFor="biz-leave-start">
            {full ? '시작일' : '시작 시각'}
            <Input
              key={`from${full}`}
              type={full ? 'date' : 'datetime-local'}
              id="biz-leave-start"
              name="start"
              required
            />
          </label>
          <label htmlFor="biz-leave-end">
            {full ? '마지막 날' : '종료 시각'}
            <Input
              key={`to${full}`}
              type={full ? 'date' : 'datetime-local'}
              id="biz-leave-end"
              name="end"
              required
            />
          </label>
          <small>
            {full
              ? '마지막 날을 포함해 신청해요. 하루라면 두 날짜를 같게 입력하세요.'
              : '종료 시각은 포함하지 않고, 근무 중 휴게 시간을 빼서 계산해요.'}
          </small>
          <label htmlFor="biz-leave-reason">
            신청 사유 (선택)
            <Textarea id="biz-leave-reason" name="reason" rows={3} />
          </label>
        </fieldset>
        {fresh && preview && (
          <Notice>
            <div className="biz-stack">
              <strong>예상 차감 시간 · {minutes(preview.summary.minutesToDebit)}</strong>
              <p>
                {preview.summary.remainingAfter === null
                  ? '잔액을 차감하지 않는 휴가예요.'
                  : `승인 후 예상 잔액 · ${minutes(preview.summary.remainingAfter)}`}
              </p>
              <p>초안에서 결재선을 확인하고 상신해야 신청이 완료돼요.</p>
            </div>
          </Notice>
        )}
        {preview && !fresh && <Notice tone="warning">기준이 바뀌었어요. 예상 시간을 다시 확인하세요.</Notice>}
        {alertFor(action.error)}
        <div className="biz-actions">
          {fresh && (
            <Button
              variant="secondary"
              disabled={action.busy}
              onClick={() => {
                setPreview(undefined)
                action.setError('')
              }}
            >
              입력 수정
            </Button>
          )}
          <Button type="submit" loading={action.busy}>
            {fresh ? '결재 초안 만들기' : '예상 시간 확인'}
          </Button>
        </div>
      </form>
    </Drawer>
  )
}
