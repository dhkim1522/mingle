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
