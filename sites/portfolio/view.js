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

const sets = [
  [[1, '팀 대화', '요청 메시지 아래에 업무 만들기를 둔다.'],
   [2, '공개 범위 확인', '대화를 보면서 공유할 내용과 팀을 고른다.'],
   [14, '업무 상세', '카드에서 생략한 설명과 원문 연결을 상세 화면에서 확인한다.'],
   [3, '팀 보드', '프로젝트, 담당자, 마감일을 중심으로 카드를 읽는다.'],
   [4, '팀 캘린더', '업무 마감일과 회의 일정을 서로 다른 항목으로 보여준다.']],
  [[5, '내 근태', '출근 상태와 잔여 휴가를 확인한다.'],
   [6, '휴가 신청', '신청 기간과 차감 예정량을 검토한다.'],
   [7, '결재자 시점', '결재 단계와 신청 내용을 읽고 판단한다.'],
   [8, '승인 결과', '처리 결과와 잔여량을 확인한다.'],
   [15, '팀의 부재 일정', '개인 사유는 일정에 포함하지 않는다.']],
  [[49, '관리 홈', '조직 현황과 정책의 진입점을 모은다.'],
   [50, '근무 형태', '고정 근무, 유연근무, 야간 근무, 재택 여부를 선택한다.'],
   [51, '휴가 단위', '회사별로 허용할 휴가 신청 단위를 정한다.'],
   [52, '결재 정책', '순차 결재, 병렬 합의, 대결 등 허용 범위를 구분한다.']],
  [[40, '메시지 전송 실패', '보내지 못한 내용을 남겨 다시 전송할 수 있게 한다.'],
   [31, '업무 수정 충돌', '다른 사람이 바꾼 내용과 내 변경 사항을 대조한다.']]
]
const filters = all('.filters button')
filters.forEach((button, index) => {
  button.onclick = () => {
    setPressed(filters, button)
    const cards = sets[index].map(([id, title, text], i) => {
      const shot = document.createElement('button')
      shot.className = 'shot'
      shot.innerHTML = '<img width="1440" height="900" loading="lazy" alt="" src="' + path(id) +
        '"><b><small>' + String(id).padStart(2, '0') + '</small>' + title + '</b><span>' + text + '</span>'
      shot.onclick = () => show(sets[index], i)
      return shot
    })
    $('#shots').replaceChildren(...cards)
  }
})
filters[0].click()
const palettes = [[11,'라일락','#eeebff'], [12,'포레스트','#dff5ed'], [17,'오션','#e6f0ff'], [18,'테라코타','#fcecd9']]
const colors = all('.swatches button')
colors.forEach((button, index) => {
  button.style.setProperty('--swatch', button.querySelector('small').textContent)
  button.onclick = () => {
    const [id, label, tint] = palettes[index]
    setPressed(colors, button)
    $('#theme').src = path(id)
    $('#theme').alt = label + ' 테마 예시'
    $('#themeOpen').style.setProperty('--sample', tint)
    $('#themeOpen').onclick = () => show(palettes, index)
  }
})
colors[0].click()
const diagrams = [
  ['relations', '대화·팀 업무 데이터 관계도', '업무는 팀에 속한다. 원문 메시지는 별도 참조로 연결하고, 독립 일정은 업무와 나눠 보관한다.'],
  ['work', '메시지에서 업무 만들기', '업무를 저장하는 순간 대화방과 팀 권한을 다시 확인한다. 원문이 삭제되면 업무 생성과 알림을 함께 중단한다.'],
  ['leave', '휴가 승인과 잔여량 차감', '최종 승인 직전에 잔액과 기간을 다시 확인한다. 잔액이 부족하면 결재 중 상태로 남기고 충돌을 알린다.']
]
const schematics = all('.schema button')
schematics.forEach((button, index) => {
  button.onclick = () => {
    const [id, title, description] = diagrams[index]
    setPressed(schematics, button)
    $('#diagram img').src = path(id)
    $('#diagram img').alt = title
    $('#description').textContent = description
    $('#diagram').onclick = () => show(diagrams, index)
  }
})
schematics[0].click()
