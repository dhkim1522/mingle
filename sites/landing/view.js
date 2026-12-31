'use strict'

const $ = selector => document.querySelector(selector)
const choices = [...document.querySelectorAll('[data-screen]')]
const gallery = $('#gallery')
const pan = $('.pan')
const info = $('#info')
let active = 0

const source = index => 'screens/' + choices[index].dataset.screen + '.png'
const title = index => choices[index].textContent.trim()

function select(index) {
  active = index
  choices.forEach((button, n) => button.setAttribute('aria-pressed', String(index === n)))
  $('.caption').textContent = choices[index].dataset.caption
  $('#demo').src = source(index)
  $('#demo').alt = title(index) + ' 예시 화면'
  $('.stage').setAttribute('aria-label', title(index) + ' 화면 크게 보기')
}

choices.forEach((button, index) => {
  button.onclick = () => select(index)
  button.onkeydown = event => {
    const next = {
      ArrowLeft: (index + choices.length - 1) % choices.length,
      ArrowRight: (index + 1) % choices.length,
      Home: 0,
      End: choices.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    select(next)
    choices[next].focus({ preventScroll: true })
  }
})

function zoom(on) {
  pan.classList.toggle('big', on)
  $('#zoom').setAttribute('aria-pressed', String(on))
  $('#zoom').setAttribute('aria-label', on ? '한 화면에 맞추기' : '화면 확대')
  // The left quarter of every product screenshot is navigation.
  const left = Math.min(360, pan.scrollWidth - pan.clientWidth)
  pan.scrollTo(on ? left : 0, 0)
}

// WebKit doesn't focus buttons on pointer clicks. Set the native dialog's return target.
function openDialog(dialog, trigger) {
  trigger.focus({ preventScroll: true })
  const gutter = window.innerWidth - document.documentElement.clientWidth
  if (gutter > 0) {
    document.body.style.paddingRight = gutter + 'px'
    dialog.addEventListener('close', () => document.body.style.removeProperty('padding-right'), { once: true })
  }
  dialog.showModal()
}

function show(index, trigger) {
  select(index)
  $('#large').src = source(index)
  $('#large').alt = title(index) + ' 예시 화면'
  $('#shotName').textContent = title(index)
  $('#count').textContent = (index + 1) + ' / ' + choices.length
  if (trigger) openDialog(gallery, trigger)
  zoom(false)
}

for (const button of document.querySelectorAll('[data-open]')) {
  button.onclick = () => show(choices.findIndex(el => el.dataset.screen === button.dataset.open), button)
}
$('.stage').onclick = event => show(active, event.currentTarget)
$('#zoom').onclick = () => zoom(!pan.classList.contains('big'))
$('#back').onclick = () => show((active + choices.length - 1) % choices.length)
$('#forward').onclick = () => show((active + 1) % choices.length)
gallery.onkeydown = event => {
  if (pan.classList.contains('big')) return
  if (event.key === 'ArrowLeft') $('#back').click()
  if (event.key === 'ArrowRight') $('#forward').click()
}

for (const button of document.querySelectorAll('[data-note]')) {
  button.onclick = () => {
    $('#info-title').textContent = button.textContent
    for (const item of info.querySelectorAll(':scope > [id]')) item.hidden = item.id !== button.dataset.note
    openDialog(info, button)
  }
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').onclick = () => dialog.close()
  dialog.onclick = event => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
      dialog.close()
  }
}

// Keep these numbers in step with the pricing table in index.html.
const price = { perPerson: 4900, minimum: 79000, people: 300 }
const people = $('#people')
const slide = $('#slide')

function estimate(count) {
  const valid = Number.isInteger(count) && count >= 1 && count <= price.people
  // An empty field is someone still typing, not a mistake.
  const wrong = !valid && (people.value !== '' || people.validity.badInput)
  $('#people-error').hidden = !wrong
  people.setAttribute('aria-invalid', String(wrong))
  if (!valid) {
    $('#fee').textContent = '-'
    return
  }
  const fee = count * price.perPerson
  slide.value = count
  $('#fee-name').textContent = fee < price.minimum ? '월 최소 요금' : '예상 월 요금'
  $('#fee').textContent = Math.max(price.minimum, fee).toLocaleString('ko-KR') + '원'
}
people.oninput = () => estimate(people.valueAsNumber)
slide.oninput = () => {
  people.value = slide.value
  estimate(slide.valueAsNumber)
}
estimate(people.valueAsNumber)

const ask = $('#ask')
ask.onsubmit = async event => {
  event.preventDefault()
  const send = ask.querySelector('button')
  if (send.disabled) return
  const inquiry = JSON.stringify(Object.fromEntries(new FormData(ask)))
  const problem = $('#ask-error')
  problem.hidden = true
  send.disabled = true
  // A failure leaves the form as it is, ready to be sent again.
  const response = await fetch('/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: inquiry,
  }).catch(() => null)
  send.disabled = false
  problem.hidden = !!response?.ok
  if (!response?.ok) return
  ask.hidden = true
  $('.sent').hidden = false
  $('.sent').focus({ preventScroll: true })
}
