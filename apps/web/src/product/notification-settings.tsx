import { mark } from '@mingle/assets'
import type { Schema } from '@mingle/contracts'
import { Button, Input, Modal, Select, Switch } from '@mingle/ui'
import { Bell, ChevronDown, ChevronUp, LockKeyhole, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Client } from './api'
import { Loading, useAction, useLoad } from './controls'
import {
  clearPushNotifications,
  devicePath,
  pushPermission,
  sampleMessage,
  subscribeDevice,
  testNotification,
  unsubscribeDevice,
} from './push-client'
import './notification-settings.css'

type Options = Schema['NotificationOptions']
type Settings = Schema['NotificationSettings']
type Draft = Pick<Settings, 'options' | 'enabled'>
type Legacy = Record<'message' | 'task' | 'approval' | 'correction', boolean>
const categories = [
  '1:1 대화',
  '그룹 대화',
  '내 업무 배정',
  '팀 업무 변경',
  '결재 요청',
  '결재 결과',
  '근태·휴가',
  '일정 변경',
  '업무 마감 전날',
]
const defaults: Options = {
  modes: ['push', 'list', 'push', 'list', 'push', 'list', 'push', 'list', 'off'],
  preview: 'hidden',
  sound: true,
  quiet: false,
  days: [1, 2, 3, 4, 5, 6, 7],
  start: '22:00',
  end: '08:00',
}

// Import only old opt-outs and only until the first server-side preference is saved.
function initialOptions(settings: Settings, old: Legacy): Options {
  if (settings.configured) return settings.options
  const enabled = [old.message, old.message, old.task, old.task, old.approval, old.approval, old.correction]
  return {
    ...settings.options,
    modes: settings.options.modes.map((mode, i) => (enabled[i] === false ? 'off' : mode)),
  }
}

function validate(options: Options) {
  if (!options.quiet) return ''
  if (!options.days.length) return '시작 요일을 하나 이상 선택해 주세요.'
  if (!options.start || !options.end || options.start === options.end)
    return '시작과 종료 시간을 다르게 입력해 주세요.'
  return ''
}

// Keep the draft alive when another personal settings tab is selected.
export function useNotificationEditor(client: Client | undefined, active: boolean, old: Legacy) {
  const [edit, setEdit] = useState<Draft>()
  const [permission, setPermission] = useState(pushPermission)
  const [started, start] = useState(active)
  const action = useAction()
  const retry = useRef<{ input: string; key: string }>(undefined)
  useEffect(() => {
    if (active) start(true)
  }, [active])
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!client || !started) return
      const path = devicePath()
      const settings = await client.request<Settings>(path, { signal })
      return { ...settings, path }
    },
    [client, started],
  )
  const { data, error, reload } = useLoad(load)
  const value = data && (edit ?? { options: initialOptions(data, old), enabled: data.enabled })
  const supported = !!data?.publicKey
  const enabled = !!value?.enabled && supported && permission === 'granted'
  useEffect(() => {
    if (!started) return
    function refresh() {
      if (!document.hidden) setPermission(pushPermission())
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [started])
  function change(next: Partial<Options>) {
    if (!value) return
    action.setError('')
    setEdit({ enabled, options: { ...value.options, ...next } })
  }
  function toggle(next: boolean) {
    if (!value) return
    void action.run(async () => {
      if (next) {
        const status =
          Notification.permission === 'default'
            ? await Notification.requestPermission()
            : Notification.permission
        setPermission(status)
        if (status !== 'granted') return
      }
      const options =
        !next && validate(value.options)
          ? { ...value.options, quiet: false, days: defaults.days, start: defaults.start, end: defaults.end }
          : value.options
      setEdit({ enabled: next, options })
    })
  }
  async function save() {
    if (!value || !client || !data || (!edit && data.enabled === enabled && data.configured)) return true
    const options = { ...value.options }
    // A temporarily cleared time field must not trap a user who turned
    // quiet hours back off. Keep a valid schedule for next time.
    if (!options.quiet && validate({ ...options, quiet: true })) {
      const { days, start, end } = data.options
      Object.assign(options, { days, start, end })
    }
    const issue = validate(options)
    if (issue) {
      action.setError(issue)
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
        window.dispatchEvent(new Event('mingle-notifications-changed'))
        saved = true
      } catch {
        // A rejected opt-in must not leave a new push subscription behind.
        await created?.unsubscribe().catch(() => false)
        setPermission(pushPermission())
        action.setError('저장하지 못했어요. 연결을 확인하고 다시 저장해 주세요.')
      }
    })
    return saved
  }
  function reset() {
    action.setError('')
    setEdit({ enabled: false, options: defaults })
  }
  return {
    value,
    enabled,
    permission: supported ? permission : ('unsupported' as const),
    change,
    toggle,
    save,
    reset,
    error,
    reload,
    action,
    initial: data?.options ?? defaults,
  }
}
type Editor = ReturnType<typeof useNotificationEditor>
const messages = {
  denied: [
    '브라우저 알림이 차단됐어요',
    '주소창의 사이트 설정에서 알림을 허용해 주세요.',
    '주소창 왼쪽의 사이트 설정에서 알림을 허용한 뒤 밍글을 다시 열어 주세요.',
  ],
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
}

function Device({ editor }: { editor: Editor }) {
  const { permission, enabled, toggle } = editor
  const [help, show] = useState(false)
  const label = '이 기기에서 푸시 받기'
  if (permission === 'granted' || permission === 'default')
    return (
      <div className="mn-device">
        <Bell size={20} aria-hidden />
        <div>
          <strong>{label}</strong>
          {!enabled && (
            <p>
              {permission === 'default' ? '켜면 알림 권한을 요청해요.' : '푸시를 꺼도 알림 목록에 남아요.'}
            </p>
          )}
        </div>
        <Switch label={label} checked={enabled} onCheckedChange={toggle} />
      </div>
    )
  const [title, hint, body] = messages[permission]
  return (
    <div className="mn-device mn-unavailable">
      <TriangleAlert size={20} aria-hidden />
      <div>
        <strong>{title}</strong>
        <p>{hint}</p>
      </div>
      <Button size="sm" variant="ghost" onClick={() => show(true)}>
        {permission === 'denied' ? '설정 방법' : '자세히'}
      </Button>
      <Modal open={help} onOpenChange={show} title="알림 권한 확인" width="narrow">
        <div className="mx-form">
          <p>{body}</p>
          <Button onClick={() => show(false)}>확인</Button>
        </div>
      </Modal>
    </div>
  )
}

function QuietHours({
  options,
  change,
  timeZone,
}: {
  options: Options
  change: Editor['change']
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
              onClick={() => change({ days: on ? days.filter((v) => v !== day) : [...days, day].sort() })}
            >
              {name}
            </button>
          )
        })}
      </div>
      <div className="mn-times">
        <label>
          시작
          <Input
            type="time"
            aria-label="시작 시간"
            value={start}
            onChange={(e) => change({ start: e.target.value })}
          />
        </label>
        <label>
          종료
          <Input
            type="time"
            aria-label="종료 시간"
            value={end}
            onChange={(e) => change({ end: e.target.value })}
          />
        </label>
      </div>
      {!validate(options) && (
        <p>
          {timeZone === 'Asia/Seoul' ? '서울' : timeZone} 시간 기준으로 {end < start ? '다음 날 ' : ''}
          {end}에 푸시를 다시 받아요.
        </p>
      )}
    </fieldset>
  )
}

function Delivery({
  options,
  change,
  action,
  timeZone,
}: {
  options: Options
  change: Editor['change']
  action: Editor['action']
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
        <p>
          <LockKeyhole size={14} aria-hidden />
          {preview === 'hidden'
            ? '이름과 내용을 숨겨요.'
            : preview === 'sender'
              ? '잠금 화면에 이름이 보일 수 있어요.'
              : '잠금 화면에 이름과 내용이 보일 수 있어요.'}
        </p>
        <Button variant="ghost" size="sm" onClick={() => void action.run(() => testNotification(options))}>
          테스트 알림
        </Button>
      </div>
      <div className="mp-row">
        <strong>알림음</strong>
        <Switch label="알림음" checked={sound} onCheckedChange={(sound) => change({ sound })} />
      </div>
      <div className="mp-row" ref={row}>
        <div>
          <strong>방해 금지</strong>
          {quiet && <p>푸시와 알림음을 멈춰요.</p>}
        </div>
        <Switch label="방해 금지" checked={quiet} onCheckedChange={(quiet) => change({ quiet })} />
      </div>
      {quiet && <QuietHours options={options} change={change} timeZone={timeZone} />}
    </>
  )
}

export function NotificationSettings({ editor, timeZone }: { editor: Editor; timeZone: string }) {
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (expanded) trigger.current?.scrollIntoView({ block: 'start' })
  }, [expanded])
  const { value, enabled, change, action } = editor
  if (!value) return <Loading error={editor.error} reload={editor.reload} />
  const { options } = value
  const { modes } = options
  const common = modes.every((mode, i) => mode === defaults.modes[i])
  const update = (index: number, mode: Options['modes'][number]) =>
    change({ modes: modes.map((prev, i) => (i === index ? mode : prev)) })
  return (
    <fieldset className="mn-options" aria-label="알림 수신 설정" disabled={action.busy}>
      <Device editor={editor} />
      {enabled && <Delivery options={options} change={change} action={action} timeZone={timeZone} />}
      <button
        type="button"
        className="mp-row mn-expand"
        ref={trigger}
        aria-expanded={expanded}
        aria-controls="mn-types"
        onClick={() => setExpanded(!expanded)}
      >
        <strong>종류별 수신 설정</strong>
        <span>{common ? '기본값' : '직접 설정'}</span>
        {expanded ? <ChevronUp size={17} aria-hidden /> : <ChevronDown size={17} aria-hidden />}
      </button>
      <div id="mn-types" hidden={!expanded}>
        <p>알림을 꺼도 결재 대기와 업무 목록에는 남아요.</p>
        {categories.map((name, index) => (
          <div key={name} className="mp-row">
            <div>
              <strong>{name}</strong>
              {index === 8 && <p>오전 9시</p>}
            </div>
            {enabled ? (
              <Select
                aria-label={name}
                value={modes[index]}
                onChange={(e) => update(index, e.target.value as Options['modes'][number])}
              >
                <option value="off">끄기</option>
                <option value="list">목록만</option>
                <option value="push">목록과 푸시</option>
              </Select>
            ) : (
              <Switch
                label={name + ' 목록에 표시'}
                checked={modes[index] !== 'off'}
                onCheckedChange={(on) =>
                  update(index, on ? (editor.initial.modes[index] === 'push' ? 'push' : 'list') : 'off')
                }
              />
            )}
          </div>
        ))}
      </div>
    </fieldset>
  )
}
