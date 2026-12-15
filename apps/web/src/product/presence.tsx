import type { Schema } from '@mingle/contracts'
import { Badge, Button, Input, Modal, Notice, Select } from '@mingle/ui'
import { useEffect, useState } from 'react'
import type { Client } from './api'
import { alertFor, errorMessage, Loading, useAction } from './controls'
import { useCommand } from './workspace-editors'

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
const rows: [State, string][] = [
  ['working', '출근하면 근무 중, 퇴근하면 퇴근으로 바뀌어요'],
  ['meeting', '회사 캘린더 미팅 시간에 자동으로 바뀌어요'],
  ['leave', '승인된 휴가 기간에 자동으로 바뀌어요'],
  ['busy', '알림을 줄이고 싶을 때'],
  ['away', '잠시 자리를 비울 때'],
]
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
  close,
  saved,
}: {
  client: Client
  timeZone: string
  close: () => void
  saved: (value: Schema['MyPresence']) => void
}) {
  const [current, setCurrent] = useState<Schema['MyPresence']>()
  const [failure, setFailure] = useState('')
  const [choice, setChoice] = useState<Choice | null>(null)
  const [message, setMessage] = useState('')
  const [keep, setKeep] = useState<Keep>('1h')
  const action = useAction()
  const command = useCommand()
  useEffect(() => {
    const controller = new AbortController()
    client
      .request<Schema['MyPresence']>('/me/presence', { signal: controller.signal })
      .then((value) => {
        setCurrent(value)
        setChoice(value.choice)
        setMessage(value.message ?? '')
        if (value.until === null && (value.choice || value.message)) setKeep('manual')
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFailure(errorMessage(error))
      })
    return () => controller.abort()
  }, [client])
  const now = choice ?? current?.auto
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
        <Loading error={failure} />
      ) : (
        <form
          className="msw-form msw-status"
          onSubmit={(event) => {
            event.preventDefault()
            void action.run(async () => {
              const body: Schema['PresenceInput'] = { choice, message: message.trim() || null, keep }
              const result = await client.request<Schema['MyPresence']>('/me/presence', {
                method: 'PUT',
                body,
                key: command('/me/presence', body),
              })
              saved(result)
            })
          }}
        >
          <Notice tone="success">
            평소에는 근태 기록과 회사 캘린더를 보고 자동으로 바뀌어요. 필요할 때만 직접 골라요.
          </Notice>
          <fieldset className="msw-fields msw-pick msw-status-list" aria-label="상태">
            {rows.map(([state, description]) => {
              const manual = state === 'busy' || state === 'away'
              const copy = (
                <>
                  <span className="msw-presence-dot" data-state={state} aria-hidden />
                  <span>
                    <b>{presenceNames[state]}</b>
                    <small>{description}</small>
                  </span>
                  <span className="msw-status-mark">
                    {state === now ? <Badge tone="success">지금</Badge> : !manual && <small>자동</small>}
                  </span>
                </>
              )
              return manual ? (
                <label className="mg-check" key={state}>
                  {copy}
                  <input
                    type="radio"
                    name="choice"
                    value={state}
                    aria-label={`${presenceNames[state]} · ${description}`}
                    checked={choice === state}
                    onChange={() => setChoice(state)}
                  />
                </label>
              ) : (
                <div className="mg-check" key={state}>
                  {copy}
                </div>
              )
            })}
          </fieldset>
          {choice && (
            <Button variant="ghost" size="sm" onClick={() => setChoice(null)}>
              자동 상태로 돌아가기
            </Button>
          )}
          <label htmlFor="msw-status-message">
            상태 메시지
            <Input
              id="msw-status-message"
              name="message"
              maxLength={60}
              placeholder="예: 오후 3시까지 외근"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              aria-describedby="msw-status-message-help"
            />
            <small id="msw-status-message-help">선택 · 동료가 주소록과 대화에서 봐요</small>
          </label>
          <label htmlFor="msw-status-keep">
            직접 고른 상태 유지
            <Select
              id="msw-status-keep"
              name="keep"
              value={keep}
              disabled={!choice && !message.trim()}
              onChange={(e) => setKeep(e.target.value as Keep)}
            >
              {keeps.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Select>
          </label>
          {current.until && (
            <small role="status">지금 고른 상태는 {untilText(current.until, timeZone)} 유지돼요.</small>
          )}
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
