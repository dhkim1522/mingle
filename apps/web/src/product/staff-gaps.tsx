import type { Schema } from '@mingle/contracts'
import { Badge, Button, Input, Modal, Radio, toast } from '@mingle/ui'
import { ChevronRight } from 'lucide-react'
import { type ReactNode, useCallback, useState } from 'react'
import { useWrite } from './business-common'
import {
  alertFor,
  Loading,
  read,
  StatusBadge,
  submitted,
  useAction,
  useDiscardGuard,
  useLoad,
} from './controls'
import { useFieldErrors } from './field-errors'
import { MemberAvatar } from './photos'
import { WorkRow } from './staff-attendance'
import { dayName, problem, RequestTimes, type StaffProps, Submit } from './staff-common'
import { useWorkTimes } from './staff-times'
import { dayLabel, wallClock } from './workspace-data'
import { statusTile } from './status-tones'

type Gap = Schema['ShiftGap']

/** "12월 7일 ~ 13일", with the month again only when it changes. */
export const weekLabel = (from: string, through: string) =>
  `${dayLabel(from)} ~ ${from.slice(0, 7) === through.slice(0, 7) ? `${Number(through.slice(8))}일` : dayLabel(through)}`

function PersonHead({ id, name, note }: { id: string; name: string; note: string }) {
  return (
    <div className="staff-person-head">
      <MemberAvatar memberId={id} name={name} tone="blue" />
      <div>
        <strong>{name}</strong>
        <small>{note}</small>
      </div>
    </div>
  )
}

/** The request as its reviewer sees it, decided in place. */
export function ShiftReviewDialog({
  client,
  session,
  review,
  done,
}: StaffProps & { review: Schema['ShiftReview']; done: () => void }) {
  const { request, displayName, teamName } = review
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'reason'>('shift-review')
  const [reason, note] = useState('')
  const zone = session.timeZone
  const day = request.missingDate ?? wallClock(request.originalStart ?? request.requestedStart, zone)
  const decide = (approve: boolean) =>
    void action.run(async () => {
      const text = reason.trim()
      if (!fields.check({ reason: !approve && !text && '반려 사유를 입력해 주세요.' })) return
      const body: Schema['ReviewCorrection'] = approve
        ? { decision: 'approve', ...(text ? { reason: text } : {}) }
        : { decision: 'reject', reason: text }
      try {
        await write(`/me/shift-reviews/${request.id}/decisions`, body, request.etag)
        toast.success(
          request.overtime
            ? approve
              ? '연장근무를 승인했어요.'
              : '연장근무 신청을 반려했어요.'
            : approve
              ? '정정을 승인했어요.'
              : '정정 요청을 반려했어요.',
        )
        done()
      } catch (e) {
        action.setError(problem(e, request.overtime))
      }
    })
  return (
    <Modal
      open
      title={request.overtime ? '연장근무 신청' : '근태 정정 요청'}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(done)
      }}
    >
      {guard.dialog}
      <form
        className="staff-form"
        noValidate
        onChangeCapture={guard.markEdited}
        onSubmit={submitted(() => decide(true))}
      >
        <PersonHead
          id={request.memberId}
          name={displayName}
          note={[teamName, dayName(day)].filter(Boolean).join(' · ')}
        />
        <RequestTimes request={request} zone={zone} dated={false} />
        <div className="staff-summary">
          <strong>{request.overtime ? '사유' : '정정 사유'}</strong>
          <p className="staff-plain">{request.reason}</p>
        </div>
        <label htmlFor="shift-review-reason">
          처리 의견
          <Input
            id="shift-review-reason"
            placeholder="처리 사유 입력"
            value={reason}
            onChange={(event) => note(event.target.value)}
            {...fields.field('reason', { limit: 1000 })}
          />
          {fields.message('reason')}
        </label>
        {alertFor(action.error)}
        {action.error && (
          <Button variant="secondary" onClick={done}>
            최신 정보 보기
          </Button>
        )}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={() => decide(false)}>
            반려
          </Button>
          <Button type="submit" loading={action.busy}>
            승인
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const kinds = { clockIn: '출근 누락', clockOut: '퇴근 누락' } as const

const codes = {
  INVALID_SHIFT: ['end', '퇴근 시각은 출근 시각보다 늦고 지금보다 이른 시각으로 입력해 주세요.'],
  SHIFT_OVERLAP: ['end', '다른 근무 기록과 겹쳐요. 겹치지 않는 시각으로 입력해 주세요.'],
} as const

function Resolve({
  client,
  session,
  gap,
  close,
  saved,
}: StaffProps & { gap: Gap; close: () => void; saved: () => void }) {
  const guard = useDiscardGuard()
  const action = useAction()
  const write = useWrite(client)
  const fields = useFieldErrors<'start' | 'end' | 'reason'>('shift-gap')
  const [absent, setAbsent] = useState(false)
  const zone = session.timeZone
  const missedIn = gap.kind === 'clockIn'
  const times = useWorkTimes({
    fields,
    zone,
    day: missedIn ? gap.date : wallClock(gap.startsAt, zone).slice(0, 10),
    startsAt: gap.startsAt,
    endsAt: gap.endsAt,
    ...(missedIn
      ? { planned: { start: gap.startsAt, end: gap.endsAt }, labels: { start: '출근', end: '퇴근' } }
      : { recordedAt: gap.startsAt, ask: 'end' }),
  })
  const submit = submitted(
    (values) =>
      void action.run(async () => {
        const reason = read(values, 'reason')
        const valid = fields.check({
          ...(absent ? {} : times.empty),
          reason: !reason && '사유를 입력해 주세요.',
        })
        if (!valid) return
        const body: Schema['ResolveShiftGap'] = absent
          ? { result: 'absent', reason }
          : {
              result: 'worked',
              ...(missedIn ? { startedAt: times.start } : {}),
              endedAt: times.end,
              reason,
            }
        try {
          await write(`/me/shift-gaps/${gap.id}/resolution`, body, gap.etag)
          toast.success(`${gap.displayName}님의 ${kinds[gap.kind]}을 처리했어요.`)
          saved()
        } catch (e) {
          if (!absent && fields.fromApi(e, codes)) return
          action.setError(problem(e))
        }
      }),
  )
  const choice = (label: string, value: boolean) => (
    <Radio
      name="shift-gap-result"
      label={label}
      checked={absent === value}
      onChange={() => {
        fields.clear()
        setAbsent(value)
      }}
    />
  )
  return (
    <Modal
      open
      title={`${kinds[gap.kind]} 처리`}
      onOpenChange={(open) => {
        if (!open && !action.busy) guard.request(close)
      }}
    >
      {guard.dialog}
      <form className="staff-form" noValidate onChangeCapture={guard.markEdited} onSubmit={submit}>
        <PersonHead
          id={gap.memberId}
          name={gap.displayName}
          note={dayName(gap.date) + (missedIn ? '' : ` · ${wallClock(gap.startsAt, zone).slice(11)} 출근`)}
        />
        {missedIn && (
          <fieldset className="staff-choices" aria-label="근무 여부">
            {choice('근무', false)}
            {choice('결근', true)}
          </fieldset>
        )}
        {!absent && times.inputs}
        <label htmlFor="shift-gap-reason">
          사유
          <Input id="shift-gap-reason" name="reason" {...fields.field('reason', { limit: 1000 })} />
          {fields.message('reason')}
        </label>
        <Submit label="저장" {...action} refresh={saved} cancel={() => guard.request(close)} />
      </form>
    </Modal>
  )
}

/** Last week's missing records. Asking everyone comes first; filling one in is for people who cannot ask. */
export function ShiftGapsDialog(props: StaffProps & { close: () => void }) {
  const { client, close } = props
  const action = useAction()
  const write = useWrite(client)
  const [gap, open] = useState<Gap>()
  const { data, error, reload } = useLoad(
    useCallback(
      (signal: AbortSignal) => client.request<Schema['ShiftGaps']>('/me/shift-gaps', { signal }),
      [client],
    ),
    { keepOnReload: true },
  )
  const remind = () =>
    void action.run(async () => {
      try {
        const { count } = await write<Schema['ShiftGapReminder']>('/me/shift-gaps/reminders')
        if (count) toast.success(`${count}명에게 정정 요청 알림을 보냈어요.`)
        else toast.info('오늘 이미 알림을 보냈어요.')
        close()
      } catch (e) {
        action.setError(problem(e))
      }
    })
  if (gap)
    return (
      <Resolve
        {...props}
        gap={gap}
        close={() => open(undefined)}
        saved={() => {
          open(undefined)
          // Nobody is left to ask, so the list goes with the last one.
          if (data?.items.length === 1) close()
          else reload()
        }}
      />
    )
  let body: ReactNode = <Loading error={error} reload={reload} />
  if (data)
    body = (
      <>
        <div className="staff-row">
          <b>{weekLabel(data.from, data.through)}</b>
          <Badge tone="neutral">{data.people}명</Badge>
        </div>
        <div className="staff-list staff-gaps">
          {data.items.map((item) => {
            const status = kinds[item.kind]
            return (
              <WorkRow
                key={item.id}
                tone={statusTile(status)}
                title={item.displayName}
                note={[item.teamName, dayLabel(item.date)].filter(Boolean).join(' · ')}
                end={
                  <>
                    <StatusBadge name={status} />
                    <ChevronRight size={16} />
                  </>
                }
                onClick={() => open(item)}
              />
            )
          })}
        </div>
      </>
    )
  return (
    <Modal open title="지난주 출퇴근 누락" onOpenChange={(next) => !next && !action.busy && close()}>
      <div className="staff-form">
        {body}
        {alertFor(action.error)}
        <div className="mx-actions">
          <Button variant="secondary" disabled={action.busy} onClick={close}>
            닫기
          </Button>
          <Button disabled={!data?.items.length} loading={action.busy} onClick={remind}>
            정정 요청 알림 전송
          </Button>
        </div>
      </div>
    </Modal>
  )
}
