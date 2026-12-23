/**
 * 기기 기능을 부르는 유일한 곳이다. 화면은 웹인지 설치형 앱인지 구분하지 않고 이 함수만 쓴다.
 * 앱마다 방식이 다른 기능은 여기서 나누고, 화면·업무 규칙은 넣지 않는다.
 */
export async function saveFile(bytes: Blob, name: string) {
  const url = URL.createObjectURL(bytes)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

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
