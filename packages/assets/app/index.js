const given = location.hash.slice(1)
const target = new URL(/^https?:/.test(given) ? given : document.documentElement.dataset.server)
// 주소에 경로가 있으면 쓰던 화면으로 돌아가고, 서버 주소뿐이면 첫 화면을 연다.
const path = target.pathname === '/' ? '/app' : target.pathname + target.search + target.hash
const card = document.querySelector('main')
const button = document.querySelector('button')

async function open() {
  button.disabled = true
  try {
    // 응답 내용은 읽지 않는다. 서버까지 닿는지만 본다.
    await fetch(target.origin + '/login', { mode: 'no-cors', cache: 'no-store' })
    sessionStorage.setItem('opened', Date.now())
    location.replace(target.origin + path)
  } catch {
    card.hidden = false
    button.disabled = false
  }
}
button.addEventListener('click', open)
window.addEventListener('online', open)
// 방금 연 화면이 바로 실패해 돌아왔으면 저절로 되풀이하지 않고 [다시 시도]를 기다린다.
if (Date.now() - sessionStorage.getItem('opened') < 10_000) card.hidden = false
else void open()
