import type { Schema } from '@mingle/contracts'
import { Button, IconTile, Input, Modal, Notice, Select } from '@mingle/ui'
import { Clock3 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ApiError, type Client } from './api'
import { alertFor, errorMessage, Loading, useAction, useCommand } from './controls'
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
  ['30m', '30분'],
  ['1h', '1시간'],
  ['today', '오늘 하루'],
  ['manual', '해제할 때까지'],
]
// Fills the form only; everything can still be changed before 적용.
const shortcuts: { message: string; choice: Choice | null; keep: Keep }[] = [
  { message: '외근', choice: null, keep: 'today' },
  { message: '재택근무', choice: null, keep: 'today' },
  { message: '점심', choice: 'away', keep: '1h' },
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

// Short lists show only the states that change whether a colleague can answer now.
export const isAwayFromTalk = (presence?: Schema['Presence']) =>
  !!presence?.state && presence.state !== 'working' && presence.state !== 'off'

// A coloured dot never carries meaning alone: the state name is always next to it.
// `message` hides the status message where space is short. `until` shows when a
// chosen state ends, and only its owner sees that.
export function PresenceText({
  presence,
  timeZone,
  message = true,
  until = false,
}: {
  presence?: Schema['Presence']
  timeZone: string
  message?: boolean
  until?: boolean
}) {
  const text = parts(presence, timeZone)
  if (!text.name && !(message && text.message)) return null
  const shown = { ...text, message: message ? text.message : '', until: until ? text.until : '' }
  return (
    <span
      className="msw-presence"
      data-state={presence?.state}
      title={[shown.name, shown.until, shown.message].filter(Boolean).join(' · ')}
    >
      {text.name && <span className="msw-presence-dot" aria-hidden />}
      <span className="msw-presence-text">
        {text.name}
        {shown.until && ` · ${shown.until}`}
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
  const fields = useFieldErrors<'keep' | 'message'>('msw-status')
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
  const save = (body: Schema['PresenceInput']) =>
    void action.run(async () => {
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
            save({ choice, message: message.trim() || null, keep })
          }}
        >
          <div className="msw-status-current">
            <div role="status">
              <span className="msw-sr">지금 동료에게 보이는 상태</span>
              {now || current.presence.message ? (
                <PresenceText presence={current.presence} timeZone={timeZone} until />
              ) : (
                '표시 안 함'
              )}
            </div>
            {(current.choice || current.message) && (
              <Button
                size="sm"
                variant="secondary"
                disabled={action.busy}
                onClick={() => save({ choice: null, message: null, keep: 'manual' })}
              >
                상태 지우기
              </Button>
            )}
          </div>
          <div className="msw-status-shortcuts">
            {shortcuts.map((item) => (
              <Button
                key={item.message}
                variant="secondary"
                onClick={() => {
                  edited.current = true
                  setChoice(item.choice)
                  setMessage(item.message)
                  setKeep(item.keep)
                  fields.clear()
                }}
              >
                {item.message}
              </Button>
            ))}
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
              placeholder="예) 오후 3시까지 외근"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              {...fields.field('message', { limit: 60 })}
            />
            {fields.message('message')}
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
                  <option value="unchanged">그대로 · {untilText(current.until, timeZone)}</option>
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
