import type { Schema } from '@mingle/contracts'

/**
 * 기기 기능을 부르는 유일한 곳이다. 화면은 웹인지 설치형 앱인지 구분하지 않고 이 함수만 쓴다.
 * 앱마다 방식이 다른 기능은 여기서 나누고, 화면·업무 규칙은 넣지 않는다.
 */

/** iPhone·Android 앱(`apps/mobile`)이 화면을 열 때 넣어 준다. 웹에는 없다. */
type Phone = {
  getPlatform(): string
  nativePromise(plugin: string, method: string, options: object): Promise<unknown>
}
const phone = () => (window as { Capacitor?: Phone }).Capacitor

// The iPhone app draws under the status and home bars. Safari and the Android app keep their own margins.
if (phone()?.getPlatform() === 'ios')
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover')

/** 저장했으면 true, 사용자가 저장 화면을 닫았으면 false다. 저장하지 못하면 오류를 던진다. */
export async function saveFile(bytes: Blob, name: string): Promise<boolean> {
  const app = phone()
  if (app) {
    // A phone's web view ignores download links, so the app opens the system save screen.
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,?/, ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(bytes)
    })
    const result = await app.nativePromise('SaveFile', 'save', {
      name,
      type: bytes.type.replace(/;.*/, '') || 'application/octet-stream',
      data,
    })
    return (result as { saved: boolean }).saved
  }
  const url = URL.createObjectURL(bytes)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}

/** 저장하거나 보내지 않은 내용이 화면에 있는지. 그런 내용을 가진 화면은 새로고침을 막으려고 이미 이 이벤트를 멈춘다. */
export const hasUnsaved = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

/**
 * 지금 화면을 남겨 두고 새 창으로 연다. 창이 하나뿐인 휴대폰 앱에서는 같은 화면에서 옮겨 가므로,
 * `ask`에 옮겨 가는 함수와 보내지 않은 내용이 있는지를 넘겨 화면이 먼저 확인하게 한다.
 */
export function openWindow(path: string, ask: (leave: () => void, unsaved: boolean) => void) {
  // A new window on a phone is the default browser, which has no login.
  if (!phone()) {
    window.open(path, '_blank', 'noopener,noreferrer')
    return
  }
  ask(() => {
    leaving = true
    location.assign(path)
  }, hasUnsaved())
}

/** Replaces the page after the screen has asked about unsaved work, so that the browser does not ask again. */
export function leaveFor(path: string) {
  leaving = true
  location.replace(path)
}

// The person has already answered, so nothing may ask again in its own words.
// Listeners run in the order they were added: this one is added before any screen adds its own.
let leaving = false
window.addEventListener('beforeunload', (event) => {
  if (leaving) event.stopImmediatePropagation()
  leaving = false
})

// The Android back button asks here first. Cancelling the event means the screen used it.
// It acts as Escape, so whatever closes on Escape must cancel that key to keep the app on this screen.
window.addEventListener('mingle:back', (event) => {
  const dialog = Array.from(document.querySelectorAll('[role="dialog"],[role="alertdialog"]')).at(-1)
  const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  const used = !(dialog ?? document.activeElement ?? document.body).dispatchEvent(key)
  // A dialog that must stay open still keeps the app here.
  if (dialog || used) event.preventDefault()
})

/** Windows 앱(`apps/desktop`)의 명령이다. 새 창에는 알림 설정에 쓰는 명령만 허용한다. */
type AppCommands = { invoke: (command: string, args?: object) => Promise<unknown> }
const desktop = () => (window as { __TAURI_INTERNALS__?: AppCommands }).__TAURI_INTERNALS__

export type AppPush = {
  windows: boolean
  /** 앱이 알림을 지원하지 않는 예전 버전이면 오류를 던진다. */
  permission(): Promise<NotificationPermission>
  request(): Promise<NotificationPermission>
  register(): Promise<Schema['PushRegistration']>
  show(note: { id?: string; title: string; body: string; sound: boolean }): Promise<unknown>
  clear(): Promise<unknown>
  /** 누른 알림을 한 번만 돌려준다. 앱은 알림을 누를 때마다 `mingle:notification` 이벤트를 보낸다. */
  opened(): Promise<string | null>
  /** 창을 닫아도 알림을 받도록 계속 실행한다. 휴대폰은 앱을 닫아도 알림을 받으므로 할 일이 없다. */
  keepRunning(on: boolean): Promise<unknown>
}
/** 앱은 0.2.0부터 알림을 지원한다. */
export const appBeforePush = () => /\bMingleApp\/0\.[01]\./.test(navigator.userAgent)

/** 설치형 앱의 알림. 웹 브라우저에는 없다. */
export function appPush(): AppPush | undefined {
  const app = desktop()
  if (app) {
    const permission = () => app.invoke('push_permission') as Promise<NotificationPermission>
    return {
      windows: true,
      permission,
      // Windows allows a new app's notifications without asking.
      request: permission,
      register: async () => ({ platform: 'windows' }),
      show: (note) => app.invoke('push_show', { note }),
      clear: () => app.invoke('push_clear'),
      opened: () => app.invoke('push_opened') as Promise<string | null>,
      keepRunning: (on) => app.invoke('keep_running', { on }),
    }
  }
  const mobile = phone()
  if (!mobile) return
  const call = async <T>(method: string, options = {}) =>
    (await mobile.nativePromise('Push', method, options)) as T
  type Status = { status: NotificationPermission }
  return {
    windows: false,
    permission: async () => (await call<Status>('permission')).status,
    request: async () => (await call<Status>('request')).status,
    register: () => call('register'),
    show: (note) => call('show', note),
    clear: () => call('clear'),
    opened: async () => (await call<{ id?: string }>('opened')).id ?? null,
    keepRunning: async () => undefined,
  }
}

/** Windows를 켤 때 앱도 함께 실행할지. Windows 앱에만 있다. */
export const autoStart = async () => (await desktop()?.invoke('auto_start')) === true
export const setAutoStart = async (on: boolean) => {
  await desktop()?.invoke('set_auto_start', { on })
}

/**
 * Windows 앱은 창을 닫거나 끝내기 전에 `mingle:leave` 이벤트로 묻는다. 저장하지 않은 내용이 있으면 앱을 멈추고
 * `ask`에 이어서 끝내는 함수를 넘긴다. 아무도 멈추지 않으면 앱은 그대로 닫힌다.
 */
export function onAppLeave(ask: (leave: () => void) => void) {
  const asked = (event: Event) => {
    if (!hasUnsaved()) return
    event.preventDefault()
    const { detail: quit } = event as CustomEvent<boolean>
    ask(() => void desktop()?.invoke('leave', { quit }))
  }
  window.addEventListener('mingle:leave', asked)
  return () => window.removeEventListener('mingle:leave', asked)
}

/**
 * Windows 앱에 새 버전이 있으면 설치 함수를 돌려준다. 웹·모바일 앱이거나 확인하지 못했으면 아무것도 돌려주지 않는다.
 * 설치가 시작되면 앱이 닫혔다가 다시 열리고, 실패하면 오류를 던지며 지금 앱을 그대로 쓴다.
 */
export async function findUpdate(): Promise<(() => Promise<void>) | undefined> {
  const app = desktop()
  if (!app || !(await app.invoke('check_update').catch(() => false))) return
  return async () => {
    await app.invoke('install_update')
  }
}
