import { mark } from '@mingle/assets'
import type { Schema } from '@mingle/contracts'
import { Button, Modal, Notice, Select, Switch, TimeInput } from '@mingle/ui'
import { ChevronDown, ChevronUp, LockKeyhole, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Client } from './api'
import { appPush, autoStart, setAutoStart } from './device'
import { Loading, useAction, useLoad } from './controls'
import { useFieldErrors } from './field-errors'
import {
  clearPushNotifications,
  devicePath,
  pushPermission,
  rememberPush,
  requestPermission,
  sampleMessage,
  subscribeDevice,
  testNotification,
  unsubscribeDevice,
} from './push-client'
import './notification-settings.css'

type Options = Schema['NotificationOptions']
type Settings = Schema['NotificationSettings']
/** Starting with Windows is a setting of the Windows app itself, so the server never sees it. */
type Draft = Pick<Settings, 'options' | 'enabled'> & { autoStart?: boolean }
type Legacy = Record<'message' | 'task' | 'approval' | 'correction', boolean>
type PushType = Options['pushTypes'][number]
const categories: Record<PushType, string> = {
  direct: '1:1 대화',
  group: '그룹 대화',
  mail: '메일',
  assigned: '내 업무 배정',
  team: '팀 업무 변경',
  approvalRequest: '결재 요청',
  approvalResult: '결재 결과',
  attendance: '근태',
  calendar: '일정 변경',
  due: '업무 마감 전날',
}
const types = Object.keys(categories) as PushType[]
const defaults: Options = {
  pushTypes: ['direct', 'mail', 'assigned', 'approvalRequest', 'attendance'],
  preview: 'hidden',
  sound: true,
  quiet: false,
  days: [1, 2, 3, 4, 5, 6, 7],
  start: '22:00',
  end: '08:00',
}

// Existing opt-outs only affect the first push configuration on this device.
function initialOptions(settings: Settings, old: Legacy): Options {
  if (settings.configured) return settings.options
  const enabled: Partial<Record<PushType, boolean>> = {
    direct: old.message,
    group: old.message,
    assigned: old.task,
    team: old.task,
    due: old.task,
    approvalRequest: old.approval,
    approvalResult: old.approval,
    attendance: old.correction,
  }
  return {
    ...settings.options,
    pushTypes: settings.options.pushTypes.filter((type) => enabled[type] !== false),
  }
}

type QuietField = 'days' | 'start' | 'end'
const sameTime = '종료 시간을 시작 시간과 다르게 선택해 주세요.'
function validate(options: Options): Partial<Record<QuietField, string>> | undefined {
  if (!options.quiet) return
  const found = {
    days: !options.days.length ? '시작 요일을 하나 이상 선택해 주세요.' : undefined,
    start: !options.start ? '시작 시간을 선택해 주세요.' : undefined,
    end: !options.end ? '종료 시간을 선택해 주세요.' : options.start === options.end ? sameTime : undefined,
  }
  return Object.values(found).some(Boolean) ? found : undefined
}

// Keep the draft alive when another personal settings tab is selected.
export function useNotificationEditor(client: Client | undefined, active: boolean, old: Legacy) {
  const [edit, setEdit] = useState<Draft>()
  const [checked, setPermission] = useState<Awaited<ReturnType<typeof pushPermission>>>()
  const [started, start] = useState(active)
  const action = useAction()
  const fields = useFieldErrors<QuietField>('mn-quiet')
  const turnedOff = useRef(false)
  const retry = useRef<{ input: string; key: string }>(undefined)
  useEffect(() => {
    if (active) start(true)
  }, [active])
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!client || !started) return
      const path = devicePath()
      const settings = await client.request<Settings>(path, { signal })
      const permission = await pushPermission(settings)
      const windows = appPush()?.windows && !(permission in messages)
      return { ...settings, path, permission, autoStart: windows ? await autoStart() : undefined }
    },
    [client, started],
  )
  const { data, error, reload } = useLoad(load)
  const value =
    data && (edit ?? { options: initialOptions(data, old), enabled: data.enabled, autoStart: data.autoStart })
  const permission = checked ?? data?.permission ?? 'unsupported'
  const enabled = !!value?.enabled && permission === 'granted'
  useEffect(() => {
    if (!data) return
    const settings = data
    function refresh() {
      if (!document.hidden) void pushPermission(settings).then(setPermission)
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [data])
  function change(next: Partial<Options>, autoStart = value?.autoStart) {
    if (!value) return
    action.setError('')
    if (next.quiet !== undefined) fields.clear()
    if (next.days) fields.clear('days')
    // Blocked push only looks off. It must not become off because something else changed.
    setEdit({ ...value, options: { ...value.options, ...next }, autoStart })
  }
  function toggle(next: boolean) {
    if (!value) return
    void action.run(async () => {
      if (next) {
        const status = await requestPermission()
        setPermission(status)
        if (status !== 'granted') return
      }
      fields.clear()
      turnedOff.current = !next
      setEdit({ ...value, enabled: next })
    })
  }
  /** Shows quiet-hour problems under their fields; reveal opens the alerts tab first so focus can land. */
  async function save(reveal?: () => void) {
    // An app window without the commands for push shows no settings and must not end this device's push.
    if (permission in messages && appPush()) return true
    if (!value || !client || !data || (!edit && data.enabled === enabled && data.configured)) return true
    const options = { ...value.options }
    // An incomplete schedule cannot be corrected while its controls are hidden.
    if ((!enabled || !options.quiet) && validate({ ...options, quiet: true })) {
      const { quiet, days, start, end } = data.options
      Object.assign(options, { quiet: options.quiet && quiet, days, start, end })
    }
    const issue = validate(options)
    if (issue) {
      reveal?.()
      fields.check(issue)
      return false
    }
    let saved = false
    await action.run(async () => {
      let created: PushSubscription | undefined
      try {
        const device = enabled ? await subscribeDevice(data.publicKey) : undefined
        created = device?.created
        const body: Schema['NotificationInput'] = { options, subscription: device?.subscription ?? null }
        const input = JSON.stringify(body)
        if (retry.current?.input !== input) retry.current = { input, key: crypto.randomUUID() }
        await client.request<Settings>(data.path, { method: 'PUT', body, key: retry.current.key })
        created = undefined
        if (!enabled && data.enabled) await unsubscribeDevice()
        await clearPushNotifications()
        // Blocked push is not the person's choice. It comes back by itself once it is allowed again.
        if (enabled || turnedOff.current) await rememberPush(enabled, body.subscription)
        if (value.autoStart !== undefined && value.autoStart !== data.autoStart)
          await setAutoStart(value.autoStart)
        saved = true
      } catch {
        // A rejected opt-in must not leave a new push subscription behind.
        await created?.unsubscribe().catch(() => false)
        setPermission(await pushPermission(data))
        action.setError('저장하지 못했어요. 연결을 확인하고 다시 저장해 주세요.')
      }
    })
    return saved
  }
  function reset() {
    action.setError('')
    fields.clear()
    // Going back to the defaults never turns off the push this person opened the tab to adjust.
    setEdit({
      enabled: !!value?.enabled,
      options: defaults,
      autoStart: data?.autoStart === undefined ? undefined : false,
    })
  }
  return {
    value,
    enabled,
    permission,
    change,
    toggle,
    save,
    reset,
    error,
    reload,
    action,
    fields,
  }
}
type Editor = ReturnType<typeof useNotificationEditor>
/** Why this device has no push switch: a title, and for browsers what to do about it. */
const messages: Record<'ios' | 'unsupported' | 'waiting' | 'update', [string, string?, string?]> = {
  ios: [
    '홈 화면에서 푸시를 켤 수 있어요',
    'Safari 공유 메뉴에서 홈 화면에 추가한 뒤 밍글을 열어 주세요.',
    'iPhone에서는 Safari의 공유 메뉴에서 홈 화면에 추가한 뒤 앱을 열어 주세요.',
  ],
  unsupported: [
    '웹 푸시를 지원하지 않아요',
    '다른 브라우저에서 밍글을 열어 주세요.',
    '웹 푸시를 지원하는 브라우저에서 열어 주세요.',
  ],
  waiting: ['아직 모바일 기기 푸시를 지원하지 않아요'],
  update: ['푸시를 받으려면 앱을 업데이트해 주세요'],
}

// A page cannot ask again once blocked, and each browser keeps the setting somewhere else.
function blockedHelp() {
  const agent = navigator.userAgent
  if (
    appPush() ||
    /iPhone|iPad|iPod/.test(agent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
    return '알림이 막혀 있어요. 기기 설정의 알림에서 밍글을 허용해 주세요.'
  if (/Safari\//.test(agent) && !/Chrome|Chromium|Android/.test(agent))
    return '브라우저에서 알림이 막혀 있어요. Safari 설정의 웹사이트에서 알림을 허용해 주세요.'
  return '브라우저에서 알림이 막혀 있어요. 주소창 왼쪽의 아이콘을 눌러 알림을 허용해 주세요.'
}

function Device({ editor }: { editor: Editor }) {
  const { permission, enabled, toggle } = editor
  const [help, show] = useState(false)
  const label = '이 기기 푸시 알림'
  if (permission === 'default' || permission === 'granted' || permission === 'denied')
    return (
      <>
        <div className="mn-device">
          <div>
            <strong>{label}</strong>
            {!enabled && permission === 'default' && <p>켜면 알림 권한을 요청해요.</p>}
          </div>
          <Switch label={label} checked={enabled} onCheckedChange={toggle} />
        </div>
        {permission === 'denied' && (
          <Notice tone="warning">
            <span>{blockedHelp()}</span>
          </Notice>
        )}
      </>
    )
  const [title, hint, body] = messages[permission]
  return (
    <div className="mn-device mn-unavailable">
      <TriangleAlert size={20} aria-hidden />
      <div>
        <strong>{title}</strong>
        {hint && <p>{hint}</p>}
      </div>
      {body && (
        <>
          <Button size="sm" variant="ghost" onClick={() => show(true)}>
            자세히
          </Button>
          <Modal open={help} onOpenChange={show} title="알림 권한 확인" width="narrow">
            <div className="mx-form">
              <p>{body}</p>
              <Button onClick={() => show(false)}>확인</Button>
            </div>
          </Modal>
        </>
      )}
    </div>
  )
}

function QuietHours({
  options,
  change,
  fields,
  timeZone,
}: {
  options: Options
  change: Editor['change']
  fields: Editor['fields']
  timeZone: string
}) {
  const { days, start, end } = options
  return (
    <fieldset className="mn-quiet">
      <legend>시작 요일</legend>
      <div className="mn-week">
        {[...'월화수목금토일'].map((name, index) => {
          const day = index + 1
          const on = days.includes(day)
          return (
            <button
              key={name}
              type="button"
              aria-label={name + '요일'}
              aria-pressed={on}
              {...(index === 0 ? fields.field('days') : {})}
              onClick={() => change({ days: on ? days.filter((v) => v !== day) : [...days, day].sort() })}
            >
              {name}
            </button>
          )
        })}
      </div>
      {fields.message('days')}
      <div className="mn-times">
        <label>
          시작
          <TimeInput
            aria-label="시작 시간"
            value={start}
            onChange={(start) => change({ start })}
            {...fields.field('start')}
          />
          {fields.message('start')}
        </label>
        <label>
          종료
          <TimeInput
            aria-label="종료 시간"
            value={end}
            onChange={(end) => change({ end })}
            {...fields.field('end', {
              with: ['start'],
              late: (value, other) => value === other('start') && sameTime,
            })}
          />
          {fields.message('end')}
        </label>
      </div>
      {!validate(options) && (
        <p>
          {timeZone} 기준으로 {end < start ? '다음 날 ' : ''}
          {end}에 푸시를 다시 받아요.
        </p>
      )}
    </fieldset>
  )
}

function Delivery({
  options,
  autoStart,
  change,
  action,
  fields,
  timeZone,
}: {
  options: Options
  autoStart?: boolean
  change: Editor['change']
  action: Editor['action']
  fields: Editor['fields']
  timeZone: string
}) {
  const { preview, sound, quiet } = options
  const sample = sampleMessage(preview)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (quiet) row.current?.scrollIntoView({ block: 'start' })
  }, [quiet])
  return (
    <>
      <label className="mp-row mn-preview">
        <strong>메시지 미리보기</strong>
        <Select
          aria-label="메시지 미리보기"
          value={preview}
          onChange={(e) => change({ preview: e.target.value as Options['preview'] })}
        >
          <option value="hidden">모두 숨김</option>
          <option value="sender">보낸 사람만</option>
          <option value="full">이름과 내용</option>
        </Select>
      </label>
      <div className="mn-sample" aria-live="polite">
        <img src={mark} alt="" width={34} height={34} />
        <div>
          <strong>{sample.title}</strong>
          <p>{sample.body}</p>
        </div>
        <span>지금</span>
      </div>
      <div className="mn-privacy">
        {preview !== 'hidden' && (
          <p>
            <LockKeyhole size={14} aria-hidden />
            {preview === 'sender'
              ? '잠금 화면에 이름이 보일 수 있어요.'
              : '잠금 화면에 이름과 내용이 보일 수 있어요.'}
          </p>
        )}
        <Button variant="ghost" size="sm" onClick={() => void action.run(() => testNotification(options))}>
          테스트 알림
        </Button>
      </div>
      <div className="mp-row">
        <strong>알림음</strong>
        <Switch label="알림음" checked={sound} onCheckedChange={(sound) => change({ sound })} />
      </div>
      <div className="mp-row" ref={row}>
        <strong>방해 금지</strong>
        <Switch label="방해 금지" checked={quiet} onCheckedChange={(quiet) => change({ quiet })} />
      </div>
      {quiet && <QuietHours options={options} change={change} fields={fields} timeZone={timeZone} />}
      <AutoStart on={autoStart} change={change} />
      <PushTypes pushTypes={options.pushTypes} change={change} />
    </>
  )
}

/** Only the Windows app has this. It does not depend on push, so it stays when push is off. */
function AutoStart({ on, change }: { on?: boolean; change: Editor['change'] }) {
  if (on === undefined) return null
  return (
    <div className="mp-row">
      <strong>Windows 시작 시 자동 실행</strong>
      <Switch label="Windows 시작 시 자동 실행" checked={on} onCheckedChange={(next) => change({}, next)} />
    </div>
  )
}

function PushTypes({ pushTypes, change }: { pushTypes: PushType[]; change: Editor['change'] }) {
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (expanded) trigger.current?.scrollIntoView({ block: 'start' })
  }, [expanded])
  const common = types.every((type) => pushTypes.includes(type) === defaults.pushTypes.includes(type))
  function update(type: PushType, on: boolean) {
    change({ pushTypes: types.filter((item) => (item === type ? on : pushTypes.includes(item))) })
  }
  return (
    <>
      <button
        type="button"
        className="mp-row mn-expand"
        ref={trigger}
        aria-expanded={expanded}
        aria-controls="mn-types"
        onClick={() => setExpanded(!expanded)}
      >
        <strong>종류별 푸시 설정</strong>
        {!common && <span>직접 설정</span>}
        {expanded ? <ChevronUp size={17} aria-hidden /> : <ChevronDown size={17} aria-hidden />}
      </button>
      <div id="mn-types" hidden={!expanded}>
        {types.map((type) => (
          <div key={type} className="mp-row">
            <strong>{categories[type]}</strong>
            <Switch
              label={categories[type]}
              checked={pushTypes.includes(type)}
              onCheckedChange={(on) => update(type, on)}
            />
          </div>
        ))}
      </div>
    </>
  )
}

export function NotificationSettings({ editor, timeZone }: { editor: Editor; timeZone: string }) {
  const { value, enabled, change, action } = editor
  if (!value) return <Loading error={editor.error} reload={editor.reload} />
  return (
    <fieldset className="mn-options" aria-label="알림 수신 설정" disabled={action.busy}>
      <Device editor={editor} />
      {enabled ? (
        <Delivery
          options={value.options}
          autoStart={value.autoStart}
          change={change}
          action={action}
          fields={editor.fields}
          timeZone={timeZone}
        />
      ) : (
        <AutoStart on={value.autoStart} change={change} />
      )}
    </fieldset>
  )
}
