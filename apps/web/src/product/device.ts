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
  // Whatever holds unsent work already stops this event.
  const unsaved = !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  ask(() => {
    leaving = true
    location.assign(path)
  }, unsaved)
}

// The person has already answered, so Android must not ask again in its own words.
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

type AppCommands = { invoke: (command: 'check_update' | 'install_update') => Promise<unknown> }
/**
 * Windows 앱에 새 버전이 있으면 설치 함수를 돌려준다. 웹·모바일 앱이거나 확인하지 못했으면 아무것도 돌려주지 않는다.
 * 설치가 시작되면 앱이 닫혔다가 다시 열리고, 실패하면 오류를 던지며 지금 앱을 그대로 쓴다.
 */
export async function findUpdate(): Promise<(() => Promise<void>) | undefined> {
  const app = (window as { __TAURI_INTERNALS__?: AppCommands }).__TAURI_INTERNALS__
  if (!app || !(await app.invoke('check_update').catch(() => false))) return
  return async () => {
    await app.invoke('install_update')
  }
}
