const server = location.hash.slice(1) || document.documentElement.dataset.server
const card = document.querySelector('main')
const button = document.querySelector('button')

async function open() {
  button.disabled = true
  try {
    // 응답 내용은 읽지 않는다. 서버까지 닿는지만 본다.
    await fetch(server + '/login', { mode: 'no-cors', cache: 'no-store' })
    location.replace(server + '/app')
  } catch {
    card.hidden = false
    button.disabled = false
  }
}
button.addEventListener('click', open)
window.addEventListener('online', open)
void open()
