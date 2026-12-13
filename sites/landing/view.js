'use strict'
const $ = selector => document.querySelector(selector)
const all = selector => Array.from(document.querySelectorAll(selector))
const setPressed = (group, button) => group.forEach(el => el.setAttribute('aria-pressed', String(el === button)))
const menu = $('#menu')
function toggleNav(open) {
  menu.setAttribute('aria-expanded', String(open))
  menu.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기')
  $('#nav').classList.toggle('open', open)
}
menu.onclick = () => toggleNav(menu.getAttribute('aria-expanded') !== 'true')
document.addEventListener('click', e => { if (!menu.contains(e.target)) toggleNav(false) })
const path = id => 'screens/' + (typeof id === 'number' ? String(id).padStart(2, '0') + '.png' : id + '.svg')
const dialog = $('dialog')
let collection = [], cursor = 0
function zoom(on) {
  $('.pan').classList.toggle('big', on)
  $('#zoom').textContent = on ? '화면 맞춤' : '원본 크기'
  $('.pan').scrollTo(0, 0)
}
function move(step) {
  cursor = (cursor + step + collection.length) % collection.length
  const [id, title] = collection[cursor]
  $('#large').src = path(id)
  $('#large').alt = title + ' 디자인 시안'
  $('#shotName').textContent = title
  $('#count').textContent = (cursor + 1) + ' / ' + collection.length
  zoom(false)
}
function show(items, index) {
  collection = items
  cursor = index
  move(0)
  dialog.showModal()
}
$('#exit').onclick = () => dialog.close()
$('#zoom').onclick = () => zoom(!$('.pan').classList.contains('big'))
$('#back').onclick = () => move(-1)
$('#forward').onclick = () => move(1)
dialog.onclick = e => {
  if (e.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') toggleNav(false)
  if (!dialog.open || $('.pan').classList.contains('big')) return
  if (e.key === 'ArrowLeft') move(-1)
  if (e.key === 'ArrowRight') move(1)
})

const flows = [
  [[1, '대화에서 부탁을 발견해요', '메시지 아래에서 업무 만들기를 선택해요.'],
   [2, '공유할 내용을 정해요', '제목을 적고 함께 볼 팀, 담당자와 마감일을 정해요.'],
   [3, '보드로 진행 상황을 살펴요', '프로젝트의 할 일에 새 카드가 생겨요.'],
   [4, '달력에서 마감일을 확인해요', '같은 업무가 회의 일정과 나란히 보여요.']],
  [[6, '휴가를 신청해요', '쉬고 싶은 날과 차감 예정 시간을 확인해요.'],
   [7, '결재자가 검토해요', '지정된 결재자가 기간과 결재 순서를 확인한 뒤 승인해요.'],
   [15, '팀에 부재를 알려요', '승인이 끝나면 사유를 제외한 부재 일정이 팀 캘린더에 표시돼요.']],
  [[49, '관리 홈으로 들어가요', '조직과 초대 현황을 확인하고 회사 정책을 골라요.'],
   [51, '휴가 단위를 골라요', '하루부터 시간 단위까지 회사에서 쓸 기준을 선택해요.'],
   [52, '결재 방식을 설정해요', '순차 결재와 병렬 합의 등 업무에 필요한 방식을 정해요.']]
]
const choices = all('.choices button')
function selectStory(n) {
  const flow = flows[n]
  setPressed(choices, choices[n])
  const steps = flow.map(([id, title, text], i) => {
    const el = document.createElement('button')
    el.innerHTML = '<b><span>0' + (i + 1) + '</span>' + title + '</b><p>' + text + '</p>'
    el.onclick = () => {
      setPressed(steps, el)
      $('#demo').src = path(id)
      $('#demo').alt = title
      $('.stage').onclick = () => show(flow, i)
    }
    return el
  })
  $('#steps').replaceChildren(...steps)
  steps[0].click()
}
choices.forEach((el, n) => el.onclick = () => selectStory(n))
selectStory(0)
$('#again').onclick = $('#tour').onclick = () => show(flows[0], 0)
$('#board').onclick = () => show(flows[0], 2)
