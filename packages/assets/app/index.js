const given = location.hash.slice(1)
const target = new URL(/^https?:/.test(given) ? given : document.documentElement.dataset.server)
// 주소에 경로가 있으면 쓰던 화면으로 돌아가고, 서버 주소뿐이면 첫 화면을 연다.
const path = target.pathname === '/' ? '/app' : target.pathname + target.search + target.hash
const card = document.querySelector('main')
const waiting = document.querySelector('p')
const failed = document.querySelector('section')
const button = document.querySelector('button')
let latest = 0

function show(part) {
  waiting.hidden = part !== waiting
  failed.hidden = part !== failed
  card.hidden = false
}

async function open() {
  const attempt = ++latest
  button.disabled = true
  // 넘어가면 이 화면과 함께 사라진다. 이미 안내가 떠 있으면 그대로 두고 버튼만 잠근다.
  setTimeout(() => card.hidden && show(waiting), 1000)
  try {
    // 응답 내용은 읽지 않는다. 서버까지 닿는지만 본다.
    await fetch(target.origin + '/login', { mode: 'no-cors', cache: 'no-store' })
    sessionStorage.setItem('opened', Date.now())
    location.replace(target.origin + path)
  } catch {
    // 연결이 돌아와 새로 확인하는 동안 먼저 보낸 확인이 늦게 실패해도 화면을 덮지 않는다.
    if (attempt !== latest) return
    show(failed)
    button.disabled = false
  }
}
button.addEventListener('click', open)
window.addEventListener('online', open)
// 방금 연 화면이 바로 실패해 돌아왔으면 저절로 되풀이하지 않고 [다시 시도]를 기다린다.
if (Date.now() - sessionStorage.getItem('opened') < 10_000) show(failed)
else void open()
