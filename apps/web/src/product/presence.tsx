import type { Schema } from '@mingle/contracts'
import { Badge, Button, IconTile, Input, Modal, Notice, Select } from '@mingle/ui'
import { Clock3 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { useCommand, alertFor, errorMessage, Loading, useAction } from './controls'
import { useFieldErrors } from './field-errors'

type State = Schema['PresenceState']
type Choice = 'busy' | 'away'
type Keep = Schema['PresenceInput']['keep']

export const presenceNames: Record<State, string> = {
  working: '근무 중',
  meeting: '회의 중',
  leave: '휴가',
  busy: '바쁨',
  away: '자리 비움',
  off: '퇴근',
}
const rows = [
  [null, '근태, 회의, 승인된 휴가에 따라 표시돼요.'],
  ['busy', '집중이 필요할 때'],
  ['away', '잠시 자리를 비울 때'],
] as const
const keeps: [Keep, string][] = [
  ['30m', '30분 뒤 자동으로 돌아가기'],
  ['1h', '1시간 뒤 자동으로 돌아가기'],
  ['today', '오늘 하루 유지'],
  ['manual', '직접 해제할 때까지'],
]

// "오후 3시까지", "오늘까지" or "12월 16일 오전 9시까지" in the company time zone.
export function untilText(iso: string, timeZone: string, now = new Date()) {
  const parts = (date: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('ko-KR', {
        timeZone,
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hourCycle: 'h12',
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    )
  const end = parts(new Date(iso))
  const today = parts(now)
  const tomorrow = parts(new Date(now.getTime() + 86_400_000))
  const sameDay = end.month === today.month && end.day === today.day
  if (end.hour === '12' && end.minute === '00' && end.dayPeriod === '오전' && !sameDay) {
    if (end.month === tomorrow.month && end.day === tomorrow.day) return '오늘까지'
  }
  const time = `${end.dayPeriod} ${end.hour}${end.minute === '00' ? '시' : `:${end.minute}`}`
  return `${sameDay ? '' : `${end.month}월 ${end.day}일 `}${time}까지`
}

function parts(presence: Schema['Presence'] | undefined, timeZone: string) {
  const state = presence?.state
  return {
    name: state ? presenceNames[state] : '',
    until:
      presence?.until && (state === 'busy' || state === 'away') ? untilText(presence.until, timeZone) : '',
    message: presence?.message ?? '',
  }
}
export function presenceSummary(presence: Schema['Presence'] | undefined, timeZone: string) {
  const { name, until, message } = parts(presence, timeZone)
  return [name, until, message].filter(Boolean).join(' · ')
}

// A coloured dot never carries meaning alone: the state name is always next to it.
// `message` hides the status message where space is short. The address book row
// also drops the end time on narrow screens; the profile shows everything.
export function PresenceText({
  presence,
  timeZone,
  message = true,
}: {
  presence?: Schema['Presence']
  timeZone: string
  message?: boolean
}) {
  const text = parts(presence, timeZone)
  if (!text.name && !(message && text.message)) return null
  const shown = message ? text : { ...text, message: '' }
  return (
    <span
      className="msw-presence"
      data-state={presence?.state}
      title={[shown.name, shown.until, shown.message].filter(Boolean).join(' · ')}
    >
      {text.name && <span className="msw-presence-dot" aria-hidden />}
      <span className="msw-presence-text">
        {text.name}
        {text.until && <span className="msw-presence-until">{(text.name ? ' · ' : '') + text.until}</span>}
        {shown.message && text.name && <span className="msw-presence-sep"> · </span>}
        {shown.message && <span className="msw-presence-message">{shown.message}</span>}
      </span>
    </span>
  )
}

export function MyStatus({
  client,
  timeZone,
  revision,
  close,
  saved,
}: {
  client: Client
  timeZone: string
  revision: number
  close: () => void
  saved: (value: Schema['MyPresence']) => void
}) {
  const [current, setCurrent] = useState<Schema['MyPresence']>()
  const [failure, setFailure] = useState('')
  const [choice, setChoice] = useState<Choice | null>(null)
  const [message, setMessage] = useState('')
  const [keep, setKeep] = useState<Keep>('1h')
  const [retry, setRetry] = useState(0)
  const edited = useRef(false)
  const action = useAction()
  const command = useCommand()
  const fields = useFieldErrors<'keep'>('msw-status')
  useEffect(() => {
    const controller = new AbortController()
    setFailure('')
    client
      .request<Schema['MyPresence']>('/me/presence', { signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return
        setCurrent(value)
        if (!edited.current) {
          setChoice(value.choice)
          setMessage(value.message ?? '')
          setKeep(value.until ? 'unchanged' : value.choice || value.message ? 'manual' : '1h')
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFailure(errorMessage(error))
      })
    return () => controller.abort()
  }, [client, revision, retry])
  const now = current?.presence.state
  const expired = keep === 'unchanged' && !current?.until && !!(choice || message.trim())
  return (
    <Modal
      open
      width="narrow"
      title="내 상태"
      onOpenChange={() => {
        if (!action.busy) close()
      }}
    >
      {!current ? (
        <Loading error={failure} reload={() => setRetry((n) => n + 1)} />
      ) : (
        <form
          className="msw-form msw-status"
          onChange={() => {
            edited.current = true
          }}
          onSubmit={(event) => {
            event.preventDefault()
            if (!fields.check({ keep: expired && '기존 상태가 만료됐어요. 유지 시간을 선택해 주세요.' }))
              return
            void action.run(async () => {
              const body: Schema['PresenceInput'] = { choice, message: message.trim() || null, keep }
              try {
                const result = await client.request<Schema['MyPresence']>('/me/presence', {
                  method: 'PUT',
                  body,
                  key: command('/me/presence', body),
                })
                saved(result)
              } catch (error) {
                if (!(error instanceof ApiError) || error.code !== 'PRESENCE_EXPIRED') throw error
                setRetry((n) => n + 1)
              }
            })
          }}
        >
          <div className="msw-between msw-status-current" role="status">
            <b>지금 동료에게 보이는 상태</b>
            <Badge
              tone={
                now === 'working'
                  ? 'success'
                  : now === 'leave'
                    ? 'warning'
                    : now === 'busy'
                      ? 'rose'
                      : now === 'meeting'
                        ? 'blue'
                        : 'neutral'
              }
            >
              {now ? presenceNames[now] : '표시 안 함'}
            </Badge>
          </div>
          {now === 'leave' && choice && (
            <Notice tone="warning">
              휴가 중에는 휴가가 먼저 표시돼요. 휴가가 끝나면 남은 시간 동안 {presenceNames[choice]}으로
              표시돼요.
            </Notice>
          )}
          <fieldset className="msw-fields msw-pick msw-status-list" aria-label="상태">
            {rows.map(([state, description]) => {
              const label = state ? presenceNames[state] : '자동 상태'
              return (
                <label className="mg-check" key={label}>
                  {state ? (
                    <span className="msw-presence-dot" data-state={state} aria-hidden />
                  ) : (
                    <IconTile icon={Clock3} tone="mint" size="section" />
                  )}
                  <span>
                    <b>{label}</b>
                    <small>{description}</small>
                  </span>
                  <input
                    type="radio"
                    name="choice"
                    value={state ?? 'auto'}
                    aria-label={label}
                    checked={choice === state}
                    onChange={() => setChoice(state)}
                  />
                </label>
              )
            })}
          </fieldset>
          <label htmlFor="msw-status-message">
            상태 메시지
            <Input
              id="msw-status-message"
              name="message"
              maxLength={60}
              placeholder="예) 오후 3시까지 외근"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              aria-describedby="msw-status-message-help"
            />
            <small id="msw-status-message-help">주소록과 대화에서 동료에게 보여요.</small>
          </label>
          {(choice || message.trim()) && (
            <label htmlFor="msw-status-keep">
              유지 시간
              <Select
                id="msw-status-keep"
                name="keep"
                value={keep}
                onChange={(e) => setKeep(e.target.value as Keep)}
                {...fields.field('keep')}
              >
                {current.until && (
                  <option value="unchanged">
                    기존 종료 시각 유지 · {untilText(current.until, timeZone)}
                  </option>
                )}
                {expired && (
                  <option value="unchanged" disabled>
                    유지 시간 선택
                  </option>
                )}
                {keeps.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </Select>
              {fields.message('keep')}
            </label>
          )}
          {failure && <Loading error={failure} reload={() => setRetry((n) => n + 1)} />}
          {alertFor(action.error)}
          <div className="mx-actions">
            <Button variant="secondary" disabled={action.busy} onClick={close}>
              취소
            </Button>
            <Button type="submit" loading={action.busy}>
              적용
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
