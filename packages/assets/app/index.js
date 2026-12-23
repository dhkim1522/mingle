const given = location.hash.slice(1)
const target = new URL(/^https?:/.test(given) ? given : document.documentElement.dataset.server)
// 주소에 경로가 있으면 쓰던 화면으로 돌아가고, 서버 주소뿐이면 첫 화면을 연다.
const path = target.pathname === '/' ? '/app' : target.pathname + target.search + target.hash
const card = document.querySelector('main')
const waiting = document.querySelector('p')
const failed = document.querySelector('section')
const button = document.querySelector('button')
let latest = 0
let lost = false

function show(part) {
  waiting.hidden = part !== waiting
  failed.hidden = part !== failed
  card.hidden = false
}

/** 서버가 정상으로 답하는지 본다. fetch는 다른 주소의 오류 응답을 알려 주지 않지만, 이미지는 그림이 오지 않으면 실패한다. */
function reach() {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = resolve
    image.onerror = reject
    image.src = `${target.origin}/mingle.svg?${Date.now()}`
  })
}

async function open() {
  const attempt = ++latest
  button.disabled = true
  // 넘어가면 이 화면과 함께 사라진다. 이미 안내가 떠 있으면 그대로 두고 버튼만 잠근다.
  setTimeout(() => card.hidden && show(waiting), 1000)
  try {
    await reach()
    sessionStorage.setItem('opened', Date.now())
    location.replace(target.origin + path)
  } catch {
    // 연결이 돌아와 새로 확인하는 동안 먼저 보낸 확인이 늦게 실패해도 화면을 덮지 않는다.
    if (attempt !== latest) return
    lost = true
    show(failed)
    button.disabled = false
  }
}

/** 안내를 보여 주는 동안 서버를 확인한다. 화면 하나만 오류일 때 되풀이하지 않도록, 서버가 실패했다가 돌아왔을 때만 연다. */
async function watch() {
  if (failed.hidden || button.disabled) return
  try {
    await reach()
    if (lost && !button.disabled) void open()
  } catch {
    lost = true
  }
}
button.addEventListener('click', open)
window.addEventListener('online', open)
// 서버 오류가 풀릴 때는 online 이벤트가 오지 않아 직접 확인한다.
setInterval(watch, 5000)
// 답을 기다리는 이미지는 이 화면의 load를 늦추므로 다 열린 뒤에 시작한다.
window.addEventListener('load', () => {
  // 방금 연 화면이 바로 실패해 돌아왔으면 저절로 되풀이하지 않고 [다시 시도]를 기다린다.
  if (Date.now() - sessionStorage.getItem('opened') < 10_000) {
    show(failed)
    void watch()
  } else void open()
})
